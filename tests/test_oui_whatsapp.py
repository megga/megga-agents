"""Sur WhatsApp, chaque tour dit à ses outils ce que la personne avait lu en écrivant : metadata["vu"], l'heure de la
dernière réponse de l'agent partie avant son message (Conversations._vu, noyau/tour.py). Un oui confirme un envoi, une action
ou un brouillon dont elle avait lu l'aperçu (oui_trop_tot). Du webhook au geste, numéros et noms d'essai seulement."""

import asyncio
import json
import threading
import time

import httpx
import pytest
from fastapi.testclient import TestClient
from test_app import attendre
from test_lot2 import FausseVoie
from test_lot6_api import base_neuve  # noqa: F401, F811 (la base d'essai, SQLite et Postgres)
from test_lot7_4 import GREG, MARC, message, poster
from test_panneau_envois_retenus import GESTES, VISITEUR, AgentAuxOutils, Panneau, TourNoyau, outils_de, poser

from noyau import phrases, stockage
from noyau.tour import tour_du_message
from noyau.whatsapp import Entrant, entrant_de_json, entrant_en_json

BROUILLON = {"categorie": "Villa", "transaction": "vente", "adresse": "1223 Cologny", "commune": "Cologny", "titre": "Villa au bord du lac",
             "accroche": "Face au lac.", "description": "Une villa.", "prix": {"montant": 9500000, "devise": "CHF"},
             "titre_en": "Lakeside villa", "accroche_en": "Facing the lake.", "description_en": "A villa."}


def brouillon_pret(p):
    async def preparer(rc):
        """L'état que range preparer_annonce, sans la rédaction."""
        p.m.etats.ecrire(GREG, "brouillon", {"champs": BROUILLON, "tour": rc.metadata["tour"], "pret": True, "quand": time.time()})
        return "Brouillon prêt."
    return preparer


GESTES_WA = {**GESTES, "brouillon": (brouillon_pret, lambda p: lambda rc: outils_de(p.m)["creer_annonce"](rc),
                                     lambda p: [a for a in p.m.site.appels if a[:2] == ("POST", "/annonces")])}


class AgentPose(AgentAuxOutils):
    """Le geste du dernier mot reconnu du message. Celui de « Prépare » fait, il attend `suite` avant de répondre : la
    personne a le temps d'écrire. `panne` : il échoue alors au lieu de répondre."""

    panne = False

    def __init__(self, gestes):
        super().__init__(gestes)
        self.prepare, self.suite, self.vus = threading.Event(), threading.Event(), []

    async def arun(self, texte, user_id=None, session_id=None, metadata=None):
        self.vus.append(metadata["vu"])
        mot = next((m for m in ("Oui", "Prépare") if m in texte), "")
        try:
            self.reponse = str(await self.gestes[mot](TourNoyau(user_id, "run", metadata))) if mot else "Bonjour."
        except ValueError as e:
            self.reponse = f"Refus : {e}."
        if mot == "Prépare":
            self.prepare.set()
            while not self.suite.is_set():
                await asyncio.sleep(0.005)
            if self.panne:
                raise RuntimeError("modèle en panne")
        self.appels.append((texte, user_id, session_id))
        return type("Sortie", (), {"content": self.reponse, "status": "COMPLETED"})()


class WhatsApp(Panneau):
    """Le même serveur, par le webhook de Meta."""

    def __init__(self, tmp_path, quoi="envoi"):
        super().__init__(tmp_path)
        preparer, confirmer, fait = GESTES_WA[quoi]
        self.agent = AgentPose({"Prépare": preparer(self), "Oui": confirmer(self)})
        self.c = self.app.state.conversations
        self.c.agents["gestionnaire"] = self.agent
        self.faits = lambda: fait(self)

    def ecrit(self, t, texte, ident, quand=None, *avec):
        """Un message de Greg, à l'heure de Meta : à la seconde, tronquée. `avec` : d'autres messages du même webhook."""
        m = {**message(GREG, texte, ident), "timestamp": str(int(time.time() if quand is None else quand))}
        assert poster(t, m, *avec).status_code == 200

    def finir(self, t):
        t.portal.call(attendre(self.app))

    def dits(self):
        return [e[2] for e in self.exp.envois if e[1] == GREG]

    def apercu(self, t, avant=lambda: None):
        """« Prépare », et sa réponse partie ; `avant` : ce qui arrive pendant le tour. Rend l'heure de l'aperçu au fil."""
        self.ecrit(t, "Prépare", "wamid.1", time.time() - 8)
        assert self.agent.prepare.wait(10)
        avant()
        self.agent.suite.set()
        self.finir(t)
        return next(m["quand"] for m in self.c.fil.messages(GREG) if m["sens"] == "envoye" and m["genre"] == "texte")


@pytest.fixture(params=list(GESTES_WA))
def w(tmp_path, request):
    return WhatsApp(tmp_path, request.param)


@pytest.fixture
def envoi(tmp_path):
    return WhatsApp(tmp_path)


def jusqua(condition, secondes=10):
    fin = time.monotonic() + secondes
    while not condition() and time.monotonic() < fin:
        time.sleep(0.005)
    return bool(condition())


def refuse(w):
    return w.dits()[-1].startswith("Refus : la personne n'a pas encore") and w.faits() == []


def test_un_oui_recu_pendant_le_tour_ne_confirme_pas(w):
    with TestClient(w.app) as t:
        w.apercu(t, lambda: w.ecrit(t, "Oui", "wamid.2"))
        assert len(w.agent.appels) == 2 and refuse(w)
        # L'aperçu lu, le oui suivant confirme.
        w.ecrit(t, "Oui", "wamid.3")
        w.finir(t)
        assert len(w.faits()) == 1


def test_un_oui_ecrit_pendant_le_tour_et_livre_apres(w):
    with TestClient(w.app) as t:
        apercu = w.apercu(t)
        w.ecrit(t, "Oui", "wamid.2", apercu - 5)
        w.finir(t)
        assert refuse(w)


@pytest.mark.parametrize("ecart", [0, -1], ids=["à la seconde de l'aperçu", "l'horloge de Meta une seconde en retard"])
def test_un_oui_ecrit_juste_apres_l_apercu_confirme_du_premier_coup(w, ecart):
    with TestClient(w.app) as t:
        apercu = w.apercu(t)
        w.ecrit(t, "Oui", "wamid.2", apercu + ecart)
        w.finir(t)
        assert len(w.faits()) == 1 and not any(d.startswith("Refus : la personne") for d in w.dits())


def test_l_excuse_d_un_tour_en_echec_n_est_pas_l_apercu(w):
    w.agent.panne = True
    with TestClient(w.app) as t:
        w.apercu(t)
        assert len(w.dits()) == 1 and w.dits()[0] in phrases.EXCUSE
        w.ecrit(t, "Oui", "wamid.2")
        w.finir(t)
        assert refuse(w)
        # Ce qui était préparé vient d'être redit : le oui suivant confirme.
        w.ecrit(t, "Oui", "wamid.3")
        w.finir(t)
        assert len(w.faits()) == 1


def test_le_fil_encore_en_ecriture_quand_le_oui_arrive(envoi):
    """La réponse part, puis s'écrit au fil en arrière-plan : le oui venu entre les deux l'attend."""
    w, noter, vu, libre = envoi, envoi.c.fil.noter, envoi.c._vu, threading.Event()

    def retenu(personne, sens, *a, **k):
        if sens == "envoye":
            libre.wait(20)
        noter(personne, sens, *a, **k)

    async def vu_avant_l_ecriture(*a):
        asyncio.get_running_loop().call_later(0.2, libre.set)
        return await vu(*a)

    w.c.fil.noter = retenu
    with TestClient(w.app) as t:
        w.ecrit(t, "Prépare", "wamid.1", time.time() - 8)
        assert w.agent.prepare.wait(10)
        w.agent.suite.set()
        assert jusqua(w.dits) and not [m for m in w.c.fil.messages(GREG) if m["sens"] == "envoye"]
        w.c._vu = vu_avant_l_ecriture
        w.ecrit(t, "Oui", "wamid.2")
        w.finir(t)
        assert len(w.faits()) == 1


def test_un_tour_n_attend_que_les_reponses_a_cette_personne(envoi, monkeypatch):
    """Ni l'écriture du message qu'il traite, ni celle d'une réponse à quelqu'un d'autre."""
    w, noter, libre = envoi, envoi.c.fil.noter, threading.Event()
    monkeypatch.setattr("noyau.tour.ATTENTE_FIL", 60)

    def retenu(personne, sens, *a, **k):
        if (personne, sens) != (GREG, "envoye"):
            libre.wait(30)
        noter(personne, sens, *a, **k)

    w.c.fil.noter = retenu
    with TestClient(w.app) as t:
        t.portal.call(w.c.noter_envoi, MARC, "texte", "Bonjour Marc.")
        w.ecrit(t, "Quoi de neuf ?", "wamid.1")
        repondu = jusqua(lambda: w.agent.vus)
        libre.set()
        w.finir(t)
        assert repondu


def test_des_messages_regroupes_valent_a_l_heure_du_plus_ancien(envoi):
    with TestClient(envoi.app) as t:
        apercu = envoi.apercu(t)
        merci = {**message(GREG, "Merci", "wamid.3"), "timestamp": str(int(apercu + 1))}
        envoi.ecrit(t, "Oui", "wamid.2", apercu - 5, merci)
        envoi.finir(t)
        assert envoi.agent.appels[-1][0].splitlines()[:2] == ["Oui", "Merci"] and refuse(envoi)


def test_un_vocal_regroupe_compte_a_son_heure(envoi):
    async def telecharger(media_id):
        return b"OggS"

    envoi.c.voie, envoi.exp.telecharger = FausseVoie("Oui", parle=False), telecharger
    with TestClient(envoi.app) as t:
        apercu = envoi.apercu(t)
        vocal = {"from": GREG[1:], "id": "wamid.2", "type": "audio", "timestamp": str(int(apercu - 5)),
                 "audio": {"id": "v1", "mime_type": "audio/ogg", "voice": True}}
        assert poster(t, vocal, {**message(GREG, "Merci", "wamid.3"), "timestamp": str(int(apercu + 1))}).status_code == 200
        envoi.finir(t)
        assert "Oui" in envoi.agent.appels[-1][0] and "Merci" in envoi.agent.appels[-1][0] and refuse(envoi)


def test_une_photo_sans_legende_ne_date_pas_le_oui_qui_la_suit(envoi):
    with TestClient(envoi.app) as t:
        apercu = envoi.apercu(t)
        photo = {"from": GREG[1:], "id": "wamid.2", "type": "image", "timestamp": str(int(apercu - 5)),
                 "image": {"id": "m1", "mime_type": "image/jpeg"}}
        oui = {**message(GREG, "Oui", "wamid.3"), "timestamp": str(int(apercu + 1))}
        assert poster(t, photo, oui).status_code == 200
        envoi.finir(t)
        assert len(envoi.agent.appels) == 2 and len(envoi.faits()) == 1


def test_ce_qui_part_de_soi_meme_pendant_le_tour_n_est_pas_l_apercu(envoi):
    """Une demande de visiteur, une fiche envoyée par un outil : parties après la préparation, avant la réponse."""
    w = envoi
    w.contacts.noter(GREG, time.time() - 60)

    def pendant():
        # Avec TestClient, la boucle du serveur est dans un autre fil d'exécution : portal y joue la coroutine.
        async def partent():
            await w.c.envoyer_de_soi_meme(GREG, [{"texte": "Un visiteur a écrit."}], "demande")
            w.c.noter_envoi(GREG, "document", "Fiche.pdf")
        w.portail.call(partent)
        w.ecrit(w.client, "Oui", "wamid.2")

    with TestClient(w.app) as t:
        w.client, w.portail = t, t.portal
        w.apercu(t, pendant)
        assert "Un visiteur a écrit." in w.dits() and len(w.agent.appels) == 2 and refuse(w)


def test_un_second_oui_ecrit_pendant_l_essai_du_premier(envoi):
    """Une réponse à un visiteur, préparée dans le panneau, reste préparée si son envoi est coupé : le second oui, écrit avant
    de savoir ce que le premier avait donné, ne la fait pas repartir."""
    w, texte, essais, ecrit = envoi, envoi.exp.texte, [], threading.Event()
    poser(w.m)

    async def coupe(qui, *a, **k):
        if qui == VISITEUR:
            essais.append(qui)
            if len(essais) == 1:
                while not ecrit.is_set():
                    await asyncio.sleep(0.005)
                raise httpx.ReadTimeout("coupé après le départ")
        return await texte(qui, *a, **k)

    w.exp.texte = coupe
    with TestClient(w.app) as t:
        w.repondre(t)
        w.c.fil.noter(GREG, "envoye", "texte", "À confirmer (réponse à Anna Essai).", time.time())
        w.ecrit(t, "Oui", "wamid.1")
        assert jusqua(lambda: essais)
        w.ecrit(t, "Oui", "wamid.2")
        ecrit.set()
        w.finir(t)
        assert len(w.agent.vus) == 2 and len(essais) == 1
        assert w.dits()[-1].startswith("Refus : la personne n'a pas encore répondu") and "peut-être déjà parti" in w.dits()[-1]
        # Ce qui s'est passé vient d'être dit : le oui suivant le fait repartir.
        w.ecrit(t, "Oui", "wamid.3")
        w.finir(t)
        assert len(essais) == 2 and len(w.recus(VISITEUR)) == 1


# Les messages repris de la boîte durable après un arrêt


def reprendre(w, *messages):
    vus = stockage.Vus(w.url)
    for m in messages:
        assert vus.nouveau(m.id, garder=(m.de, entrant_en_json(m)))
    with TestClient(w.app) as t:
        w.finir(t)


def greg(texte, ident, envoye):
    return Entrant(id=ident, de=GREG, texte=texte, envoye=float(int(envoye)), genre="text", recu=envoye)


def range_l_envoi(w, quand, tour):
    w.m.etats.ecrire(GREG, "envoi_a_confirmer", {"numero": MARC, "nom": "Marc Essai", "langue": "fr", "texte": "Bonjour.", "sujet": "un message",
                                                 "document": None, "secret": "", "slug": "", "titre": "", "quand": quand, "tour": tour})


def test_au_rejeu_un_oui_ecrit_avant_l_apercu_ne_confirme_pas(envoi):
    """L'arrêt est venu entre la préparation et la réponse : les deux messages sont repris ensemble, sous l'identifiant du oui."""
    maintenant = time.time()
    range_l_envoi(envoi, maintenant - 10, tour_du_message("wamid.b"))
    reprendre(envoi, greg("Prépare", "wamid.b", maintenant - 20), greg("Oui", "wamid.a", maintenant - 5))
    assert len(envoi.agent.appels) == 1 and refuse(envoi) and envoi.recus(MARC) == []


def test_au_rejeu_un_oui_ecrit_apres_l_apercu_confirme(envoi):
    maintenant = time.time()
    range_l_envoi(envoi, maintenant - 30, tour_du_message("wamid.1"))
    stockage.Fil(envoi.url).noter(GREG, "envoye", "texte", "À confirmer (envoi à Marc Essai).", maintenant - 25)
    reprendre(envoi, greg("Oui", "wamid.2", maintenant - 20))
    assert envoi.recus(MARC) == [("texte", MARC, "Bonjour.")]


# L'heure du message, et le fil


def test_l_heure_avant_laquelle_un_message_est_ecrit():
    def heure(envoye, recu):
        return Entrant(id="w", de=GREG, texte="Oui", envoye=envoye, genre="text", recu=recu).ecrit_avant()

    assert heure(100.0, 100.4) == 100.4  # arrivé aussitôt : l'horloge du noyau
    assert heure(100.0, 160.0) == 102.0  # livré tard : l'heure de Meta, à la seconde et à l'écart des horloges près
    assert heure(100.0, 0.0) == 102.0 and heure(0.0, 100.4) == 100.4
    # Rangé dans la boîte durable avant ce champ : relu quand même.
    m = greg("Oui", "w", 100.7)
    ancien = {k: v for k, v in json.loads(entrant_en_json(m)).items() if k != "recu"}
    assert entrant_de_json(json.dumps(ancien)).ecrit_avant() == 102.0 and entrant_de_json(entrant_en_json(m)).recu == 100.7


def test_la_derniere_reponse_du_fil(base_neuve):  # noqa: F811
    fil = stockage.Fil(base_neuve)
    assert fil.derniere_reponse(GREG, 1000.0) == 0
    for quand, qui, sens, genre in ((10.0, GREG, "envoye", "texte"), (20.0, GREG, "envoye", "vocal"), (21.0, GREG, "envoye", "document"),
                                    (22.0, GREG, "envoye", "demande"), (23.0, GREG, "envoye", "trace"), (24.0, GREG, "recu", "texte"),
                                    (25.0, MARC, "envoye", "texte"), (30.0, GREG, "envoye", "texte")):
        fil.noter(qui, sens, genre, "x", quand)
    assert [fil.derniere_reponse(GREG, a) for a in (9.0, 10.0, 29.0, 30.0, float("inf"))] == [0, 10.0, 20.0, 30.0, 30.0]
    fil.noter(GREG, "envoye", "texte", phrases.EXCUSE[1], 40.0)
    assert [fil.derniere_reponse(GREG, 50.0, sauf) for sauf in ((), phrases.EXCUSE)] == [40.0, 30.0]


def test_un_fil_illisible_redemande_le_oui(envoi):
    with TestClient(envoi.app) as t:
        envoi.apercu(t)

        def en_panne(*a):
            raise RuntimeError("base muette")

        envoi.c.fil.derniere_reponse = en_panne
        envoi.ecrit(t, "Oui", "wamid.2")
        envoi.finir(t)
        assert envoi.agent.vus[-1] == 0 and refuse(envoi)
