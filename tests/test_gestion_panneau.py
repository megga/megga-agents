"""Le tour du panneau d'Alix marque ses appels à la gestion (lot 2 du panneau, 18.12.2026) : pendant un tour de
/site/conversation, Gestion.appel et Gestion.octets portent l'en-tête x-alix-tour, et les chemins d'annonces et de
recherches notés deviennent des cartes. Hors de ce tour (WhatsApp, /api/messages), la requête est celle d'avant.
Adresses, comptes et clés d'essai seulement."""

import asyncio

import httpx
import pytest

from noyau import panneau
from noyau.config import Gestion as ReglageGestion
from packs.immobilier.gestion import Gestion

TOUR = "0123456789abcdef0123456789abcdef"


def gestion_espionne():
    recues: list[httpx.Request] = []

    def repondre(requete: httpx.Request) -> httpx.Response:
        recues.append(requete)
        if requete.url.path.startswith("/gestion/"):
            return httpx.Response(200, content=b"octets")
        return httpx.Response(200, json={"ok": True})

    g = Gestion(ReglageGestion(url="https://gestion.essai.test"), "cle-essai", transport=httpx.MockTransport(repondre))
    return g, recues


def entetes_propres(requete: httpx.Request) -> dict:
    """Les en-têtes posés par Gestion, sans ceux que httpx ajoute de lui-même."""
    de_httpx = {*httpx.AsyncClient().headers.keys(), "host", "content-length"}
    return {k: v for k, v in requete.headers.items() if k not in de_httpx}


def test_whatsapp_sans_entete():
    g, recues = gestion_espionne()

    async def hors_tour():
        await g.appel("compte-essai", "GET", "/annonces/villa-a")
        await g.octets("compte-essai", "/gestion/images/a.jpg")

    asyncio.run(hors_tour())
    for r in recues:
        assert entetes_propres(r) == {"authorization": "Bearer cle-essai", "x-gestion-compte": "compte-essai"}
        assert "x-alix-tour" not in r.headers
    assert panneau.TOUR.get() is None


def test_entete_pendant_le_tour():
    g, recues = gestion_espionne()

    async def dans_le_tour():
        with panneau.dans_le_tour(TOUR):
            await g.appel("compte-essai", "PUT", "/annonces/villa-a", corps={"sha": "x", "champs": {"prix": 1}})
            await g.octets("compte-essai", "/gestion/images/a.jpg")
            return panneau.cartes()

    cartes = asyncio.run(dans_le_tour())
    assert [r.headers.get("x-alix-tour") for r in recues] == [TOUR, TOUR]
    assert entetes_propres(recues[0]) == {"authorization": "Bearer cle-essai", "x-gestion-compte": "compte-essai",
                                          "x-alix-tour": TOUR, "content-type": "application/json"}
    # octets lit un fichier : l'en-tête, pas de carte.
    assert cartes == [{"genre": "bien", "ref": "villa-a"}]


def test_outil_synchrone_par_to_thread():
    """Agno lance un outil synchrone par asyncio.to_thread et les appels d'un même tour par asyncio.gather : la
    ContextVar s'y lit, et ce qu'ils notent revient au tour."""
    def outil_synchrone():
        assert panneau.TOUR.get()["tour"] == TOUR
        panneau.noter_chemin("/annonces/villa-b")
        return panneau.TOUR.get()["tour"]

    async def outil_asynchrone():
        panneau.noter_chemin("/clients/recherches/r9")

    async def tour():
        with panneau.dans_le_tour(TOUR):
            lu = await asyncio.to_thread(outil_synchrone)
            await asyncio.gather(outil_asynchrone())
            return lu, panneau.cartes()

    lu, cartes = asyncio.run(tour())
    assert lu == TOUR
    assert cartes == [{"genre": "bien", "ref": "villa-b"}, {"genre": "client", "ref": "r9"}]


def test_cartes_tirees_des_chemins():
    async def tour():
        with panneau.dans_le_tour(TOUR):
            for chemin in ("/resume", "/annonces", "/annonces/villa-a", "/annonces/villa-a/visibilite", "/clients",
                           "/clients/recherches", "/clients/recherches/r1/biens", "/clients/recherches/r1", "/vitrine",
                           "/notes/n0123456789ab", "/annonces/villa-a/photos"):
                panneau.noter_chemin(chemin)
            return panneau.cartes()

    assert asyncio.run(tour()) == [{"genre": "bien", "ref": "villa-a"}, {"genre": "client", "ref": "r1"}]


def test_cinq_biens_quatre_cartes():
    async def tour():
        with panneau.dans_le_tour(TOUR):
            for i in range(5):
                panneau.noter_chemin(f"/annonces/villa-{i}")
            return panneau.cartes()

    assert asyncio.run(tour()) == [{"genre": "bien", "ref": f"villa-{i}"} for i in range(4)]


def test_hors_tour_rien_ne_se_note():
    panneau.noter_chemin("/annonces/villa-a")
    assert panneau.TOUR.get() is None and panneau.cartes() == []


def test_rien_ne_fuit():
    async def tour_qui_leve():
        with panneau.dans_le_tour(TOUR):
            panneau.noter_chemin("/annonces/villa-a")
            raise RuntimeError("panne")

    with pytest.raises(RuntimeError):
        asyncio.run(tour_qui_leve())
    assert panneau.TOUR.get() is None

    async def tour_et_apres():
        with panneau.dans_le_tour(TOUR):
            pass
        return panneau.TOUR.get()

    assert asyncio.run(tour_et_apres()) is None


def test_tache_lancee_pendant_le_tour_sans_entete():
    """Une tâche que Conversations._lancer met en arrière-plan pendant le tour (fil tenu, après le tour) n'en hérite pas :
    elle peut finir après la réponse du panneau, ses appels à la gestion ne portent pas le tour."""
    from noyau.tour import Conversations

    g, recues = gestion_espionne()
    hote = Conversations.__new__(Conversations)
    hote.taches = set()

    async def tour():
        with panneau.dans_le_tour(TOUR):
            t = hote._lancer(g.appel("compte-essai", "GET", "/annonces/villa-a"))
            lu_dans_le_tour = panneau.TOUR.get()["tour"]
        await t
        return lu_dans_le_tour

    assert asyncio.run(tour()) == TOUR
    assert len(recues) == 1 and "x-alix-tour" not in recues[0].headers
