"""Les outils appelés dans un tour qui ne va pas au bout : notés avant l'appel (megga_etats), dits une fois au tour suivant de la
même personne, puis effacés (noyau/autour.py). Sur l'application telle qu'elle se construit, par API et par WhatsApp."""

import asyncio
import contextlib
import json
import time
from dataclasses import dataclass, field

import pytest
from agno.exceptions import ModelProviderError
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.exc import OperationalError

import test_composio
from noyau import app as module_app
from noyau import composio, effacement, stockage
from noyau.agent import CONTEXTE_DU_TOUR, TOOL_CALL_LIMIT
from noyau.phrases import EXCUSE
from noyau.rappels import date_longue
from noyau.whatsapp import Entrant, entrant_en_json
from test_composio import (CALENDRIER, OUVERTE, PAR_API, ROLES, FauxComposio, ModeleOutille, executions, relus,  # noqa: F401 (fixture)
                           servir)
from test_effacement import porteurs, valeurs
from test_lot6_api import nouvelle_cle, par_whatsapp
from test_portabilite import MOTEURS, nouvelle  # noqa: F401 (fixture)

CLE = "outils_sans_suite"
PAR_WHATSAPP = "+41790000000"
VOIES = {"api": PAR_API, "whatsapp": PAR_WHATSAPP}
GMAIL = {"gmail_send_email": {"to": "anne@exemple.ch", "body": "Le bleuet"}}
AGENDA = {CALENDRIER: {"to": "anne@exemple.ch"}}
PANNE = RuntimeError("panne")
DOUTE = ("Une lecture peut se refaire. Un envoi ou une modification a pu se faire ou non : dis-le, et ne recommence pas avant "
         "d'avoir vérifié ou demandé à la personne.")


async def sans_fin():
    await asyncio.Event().wait()


@dataclass
class ModeleEcrit(ModeleOutille):
    """ModeleOutille, dont l'essai écrit chaque réponse (`suite`) : un texte, des outils à appeler ({nom: arguments}), une
    erreur à lever, ou une attente (async f()). Au bout de la suite, « Bonjour. »."""

    suite: list = field(default_factory=list)

    async def ainvoke(self, messages=None, tools=None, **kw):
        etape = self.suite.pop(0) if self.suite else "Bonjour."
        self.appelle = etape if isinstance(etape, dict) else {}
        reponse = await super().ainvoke(messages, tools if self.appelle else None, **kw)
        if isinstance(etape, Exception):
            raise etape
        if callable(etape):
            await etape()
        if isinstance(etape, str):
            reponse.content = etape
        return reponse


class ServiceEcrit(FauxComposio):
    """FauxComposio, qui joue `pendant` (async f()) avant de rendre le résultat d'un outil."""

    pendant = None

    def __call__(self, requete):
        rendu = super().__call__(requete)
        if self.pendant is None or "/tools/execute/" not in requete.url.path:
            return rendu

        async def attendre():
            await self.pendant()
            return rendu

        return attendre()


@pytest.fixture(autouse=True)
def ecrits(monkeypatch):
    monkeypatch.setattr(test_composio, "ModeleOutille", ModeleEcrit)
    monkeypatch.setattr(test_composio, "FauxComposio", ServiceEcrit)


@pytest.fixture
def client(servir, nouvelle):  # noqa: F811
    """L'agent, ses connecteurs ouverts à l'API, servi sur une base neuve : f(moteur, **réglages) -> (client HTTP, agent)."""
    with contextlib.ExitStack() as pile:
        def lancer(genre="sqlite", **conf):
            url = nouvelle(genre)
            s = servir({"DATABASE_URL": url, "INTERNE_TOKEN": "interne"}, **OUVERTE, **conf)
            s.url, s.entete = url, nouvelle_cle(url)[1]
            return pile.enter_context(TestClient(s.app)), s

        yield lancer


def ecrit(t, s, voie: str, *suite) -> bool:
    """Un message de la personne, et ce que le modèle y répond (ModeleEcrit.suite) ; vrai si elle a reçu l'excuse."""
    s.modele.suite[:] = suite
    s.modele.recus.clear()
    if voie == "api":
        r = t.post("/api/messages", headers=s.entete, json={"personne": "patient-42", "texte": "Bonjour"})
        assert (r.status_code, EXCUSE[0] in r.json()["reponse"]) in ((200, False), (503, True))
        return r.status_code == 503
    avant = len(s.c.exp.envois)
    par_whatsapp(t, s.app)
    (vers, texte), = s.c.exp.envois[avant:]
    assert vers == PAR_WHATSAPP
    return texte == EXCUSE[0]


def notes(s, personne: str):
    return stockage.Etats(s.url).lire(personne, CLE)


def noms(s, personne: str) -> list[str]:
    return [n["nom"] for n in notes(s, personne) or []]


def dit(recu, demande: str = "Bonjour") -> str:
    """Ce que le modèle lit après le message de la personne, sans le Contexte du tour."""
    role, texte = next((r, t) for r, t in reversed(recu.messages) if r != "tool" and t)
    assert role == "user"
    texte = texte.split(CONTEXTE_DU_TOUR)[0]
    assert texte.startswith(demande)
    return texte.removeprefix(demande).strip()


def est_la_consigne(texte: str, lignes: list[dict]) -> bool:
    """Une consigne du système, seule : chaque outil noté, dans l'ordre, à l'heure du client, puis la phrase du doute."""
    dits = " ; ".join(f"{n['nom']}, {date_longue(n['quand'], 'Europe/Zurich')}" for n in lignes)
    return texte.startswith("[Consigne du système : ") and texte.endswith(f" : {dits}. {DOUTE}]") and texte.count("[") == 1


def consignes_lues(recu) -> int:
    """Combien de fois le modèle lit la phrase du doute, historique compris."""
    return sum(str(texte).count(DOUTE) for _, texte in recu.messages)


def test_la_phrase_du_doute_est_celle_des_connecteurs():
    assert composio.INCERTAIN == f"Le service n'a pas confirmé. {DOUTE}"


@pytest.mark.parametrize("genre", MOTEURS)
@pytest.mark.parametrize("voie, personne", VOIES.items(), ids=VOIES)
def test_un_outil_appele_se_dit_au_tour_suivant_une_fois(client, voie, personne, genre):
    t, s = client(genre)
    debut = time.time()
    assert ecrit(t, s, voie, GMAIL, PANNE)
    assert len(executions(s.service)) == 1 and dit(s.modele.recus[0]) == ""
    lignes = notes(s, personne)
    assert lignes == [{"nom": "gmail_send_email", "quand": lignes[0]["quand"]}] and debut <= lignes[0]["quand"] <= time.time()
    # Le tour suivant la lit, et rien d'autre du tour d'avant ne revient
    assert not ecrit(t, s, voie, "Je vérifie.")
    recu, = s.modele.recus
    assert est_la_consigne(dit(recu), lignes) and relus(recu) == []
    assert notes(s, personne) is None
    # Au tour d'après, elle n'est plus que dans l'historique
    assert not ecrit(t, s, voie)
    recu, = s.modele.recus
    assert dit(recu) == "" and consignes_lues(recu) == 1
    assert len(executions(s.service)) == 1 and porteurs(s.app, "gmail_send_email") == set()


@pytest.mark.parametrize("role", ["public", *ROLES])
def test_l_agent_de_chaque_role_note_ses_outils(client, role):
    t, s = client(roles=ROLES)

    async def tour(*suite):
        s.modele.suite[:] = suite
        return await s.c._executer(PAR_WHATSAPP, "Bonjour", role)

    assert t.portal.call(tour, GMAIL, PANNE)[1] and noms(s, PAR_WHATSAPP) == ["gmail_send_email"]
    assert t.portal.call(tour) == ("Bonjour.", False) and notes(s, PAR_WHATSAPP) is None


def test_ni_argument_ni_resultat_ne_sont_notes(client):
    t, s = client()
    assert ecrit(t, s, "api", GMAIL, PANNE)
    lignes = notes(s, PAR_API)
    assert [set(n) for n in lignes] == [{"nom", "quand"}]
    assert not ecrit(t, s, "api")
    for texte in (json.dumps(lignes), dit(s.modele.recus[0])):
        assert not any(mot in texte for mot in ("anne@exemple.ch", "bleuet", "m1", "envoye", "resultat-"))


@pytest.mark.parametrize("pendant_l_outil", [True, False], ids=["pendant l'outil", "pendant la réponse"])
def test_un_delai_depasse_garde_la_note(client, pendant_l_outil):
    t, s = client()
    s.c.delai_api, s.service.pendant = 1.0, sans_fin if pendant_l_outil else None
    assert ecrit(t, s, "api", GMAIL, sans_fin)
    assert len(s.modele.recus) == (1 if pendant_l_outil else 2) and noms(s, PAR_API) == ["gmail_send_email"]
    s.c.delai_api, s.service.pendant = 60.0, None
    lignes = notes(s, PAR_API)
    assert not ecrit(t, s, "api")
    assert est_la_consigne(dit(s.modele.recus[0]), lignes) and notes(s, PAR_API) is None


def test_un_tour_arrete_par_le_panneau_garde_la_note(client):
    """Le tour annulé, puis celui d'un bien choisi : « Bien choisi » reste la première ligne, la consigne est la dernière."""
    t, s = client()
    s.modele.suite[:] = [GMAIL, sans_fin]

    async def arreter():
        tour = asyncio.create_task(s.c.repondre_api(PAR_WHATSAPP, "Bonjour", trace={}))
        async with asyncio.timeout(20):
            while len(s.modele.recus) < 2:
                await asyncio.sleep(0.005)
        tour.cancel()
        with pytest.raises(asyncio.CancelledError):
            await tour

    t.portal.call(arreter)
    lignes = notes(s, PAR_WHATSAPP)
    s.modele.recus.clear()

    async def suivant():
        return await s.c.repondre_api(PAR_WHATSAPP, "Et le prix ?", trace={}, bien="villa-du-lac")

    assert t.portal.call(suivant) == ("Bonjour.", False)
    assert est_la_consigne(dit(s.modele.recus[0], "Bien choisi\u00a0: villa-du-lac\nEt le prix ?"), lignes)


@pytest.mark.parametrize("voie, personne", VOIES.items(), ids=VOIES)
def test_deux_tours_inacheves_se_disent_ensemble(client, voie, personne):
    t, s = client()
    assert ecrit(t, s, voie, GMAIL, PANNE)
    premiere = notes(s, personne)
    assert ecrit(t, s, voie, AGENDA, PANNE)
    assert est_la_consigne(dit(s.modele.recus[0]), premiere)
    assert ecrit(t, s, voie, PANNE)  # un tour sans outil n'y change rien
    lignes = notes(s, personne)
    assert noms(s, personne) == ["gmail_send_email", CALENDRIER] and lignes[:1] == premiere
    assert not ecrit(t, s, voie)
    recu, = s.modele.recus
    assert est_la_consigne(dit(recu), lignes) and consignes_lues(recu) == 1
    assert notes(s, personne) is None


def test_un_message_repris_apres_un_arret_lit_la_note(servir):  # noqa: F811
    """Le noyau s'arrête pendant l'outil ; le suivant, sur la même base, reprend le message de la boîte durable."""
    s = servir(**OUVERTE)
    m = Entrant(id="wamid.repris", de=PAR_WHATSAPP, texte="Bonjour", envoye=time.time(), genre="text")
    assert stockage.Vus(s.url).nouveau(m.id, garder=(m.de, entrant_en_json(m)))

    async def s_arreter():
        en_route = asyncio.Event()

        async def pendant():
            en_route.set()
            await sans_fin()

        s.service.pendant = pendant
        s.c.recevoir(m)
        await asyncio.wait_for(en_route.wait(), 20)

    s.modele.suite[:] = [GMAIL]
    asyncio.run(s_arreter())
    lignes = notes(s, PAR_WHATSAPP)
    assert [n["nom"] for n in lignes] == ["gmail_send_email"] and s.c.exp.envois == []
    s.modele.recus.clear()
    s.service.pendant = None
    suivant = servir(**OUVERTE)
    with TestClient(suivant.app):
        fin = time.monotonic() + 20
        while not suivant.c.exp.envois and time.monotonic() < fin:
            time.sleep(0.01)
    assert suivant.c.exp.envois == [(PAR_WHATSAPP, "Bonjour.")]
    assert est_la_consigne(dit(s.modele.recus[0]), lignes) and notes(s, PAR_WHATSAPP) is None
    assert len(executions(s.service)) == 1


@contextlib.contextmanager
def ecritures(s):
    """Les écritures de cet état pendant le bloc, sur toute la base."""
    vues = []

    def noter(connexion, curseur, ordre, valeurs, contexte, plusieurs):
        if not ordre.lstrip().upper().startswith("SELECT") and CLE in str(valeurs):
            vues.append(ordre)

    moteur = stockage.moteur(s.url)
    event.listen(moteur, "before_cursor_execute", noter)
    try:
        yield vues
    finally:
        event.remove(moteur, "before_cursor_execute", noter)


@pytest.mark.parametrize("voie, personne", VOIES.items(), ids=VOIES)
def test_un_tour_qui_aboutit_ne_laisse_rien(client, voie, personne):
    t, s = client()
    with ecritures(s) as vues:
        assert not ecrit(t, s, voie)
        assert vues == []  # sans outil, rien ne s'écrit
        assert not ecrit(t, s, voie, GMAIL)
        assert vues != [] and notes(s, personne) is None
        vues.clear()
        assert not ecrit(t, s, voie)
        assert vues == [] and consignes_lues(s.modele.recus[0]) == 0


def test_le_modele_de_secours_finit_le_tour(client):
    """Le modèle principal tombe après l'outil, le secours relit le résultat et répond : le tour a abouti."""
    t, s = client()
    assert not ecrit(t, s, "api", GMAIL, ModelProviderError("panne", status_code=503))
    assert len(executions(s.service)) == 1 and notes(s, PAR_API) is None


@pytest.mark.parametrize("genre", MOTEURS)
def test_les_outils_d_un_meme_message_sont_tous_notes(client, genre):
    """Agno les lance ensemble : chacun attend l'autre ici."""
    t, s = client(genre)

    async def ensemble():
        barriere = asyncio.Barrier(2)

        async def pendant():
            await asyncio.wait_for(barriere.wait(), 20)

        s.service.pendant = pendant

    t.portal.call(ensemble)
    assert ecrit(t, s, "api", {**GMAIL, **AGENDA}, PANNE)
    assert sorted(noms(s, PAR_API)) == ["gmail_send_email", CALENDRIER] and len(executions(s.service)) == 2
    assert not ecrit(t, s, "api")
    assert notes(s, PAR_API) is None


@pytest.mark.parametrize("genre", MOTEURS)
def test_des_notes_ecrites_ensemble_restent_toutes(client, genre):
    t, s = client(genre)
    attendus = {f"outil_{i}" for i in range(TOOL_CALL_LIMIT)}

    async def noter():
        await asyncio.gather(*(s.c.noter_outil(PAR_API, nom) for nom in attendus))

    t.portal.call(noter)
    assert len(noms(s, PAR_API)) == len(attendus) and set(noms(s, PAR_API)) == attendus


def test_la_liste_garde_les_derniers(client):
    t, s = client()

    async def noter():
        for i in range(2 * TOOL_CALL_LIMIT + 5):
            await s.c.noter_outil(PAR_API, f"outil_{i}")

    t.portal.call(noter)
    assert noms(s, PAR_API) == [f"outil_{i}" for i in range(5, 2 * TOOL_CALL_LIMIT + 5)]


@pytest.mark.parametrize("voie, personne", VOIES.items(), ids=VOIES)
def test_un_dernier_appel_inacheve_garde_sa_note(client, voie, personne):
    """La première réponse est vide : le dernier appel se sert d'un outil, puis tombe."""
    t, s = client()
    assert ecrit(t, s, voie, AGENDA, "", GMAIL, PANNE)
    assert noms(s, personne) == ["gmail_send_email"]  # l'agenda est dans l'historique, avec son résultat
    lignes = notes(s, personne)
    assert not ecrit(t, s, voie)
    recu, = s.modele.recus
    assert est_la_consigne(dit(recu), lignes) and [m.tool_name for m in recu.bruts if m.role == "tool"] == [CALENDRIER]
    assert notes(s, personne) is None


def test_un_dernier_appel_qui_aboutit_ne_laisse_rien(client):
    t, s = client()
    assert not ecrit(t, s, "api", "", GMAIL, "C'est fait.")
    assert len(executions(s.service)) == 1 and notes(s, PAR_API) is None


def test_un_appel_qui_aboutit_ne_retire_que_ses_outils(client):
    """La seconde passe d'un pack se sert d'un outil, puis tombe ; la reprise de la réponse coupée, ensuite, aboutit."""
    t, s = client(reprendre_coupees=True)

    async def seconde_passe(role, personne, reponse, debut):
        return "Transmets la demande." if reponse == "Oui je transmets votre" else None

    s.c.seconde_passe = seconde_passe
    assert not ecrit(t, s, "api", "Oui je transmets votre", GMAIL, PANNE, AGENDA, "Oui, je transmets.")
    assert len(executions(s.service)) == 2 and noms(s, PAR_API) == ["gmail_send_email"]
    lignes = notes(s, PAR_API)
    assert not ecrit(t, s, "api")
    assert est_la_consigne(dit(s.modele.recus[0]), lignes) and notes(s, PAR_API) is None


def refuser(monkeypatch, s, methode: str, fois: int) -> list:
    """La base refuse les `fois` premiers appels de cette méthode des états, pour cette clé ; rend les refus."""
    refus, origine = [], getattr(s.c.etats, methode)

    def appeler(personne, *a, **k):
        if len(refus) < fois and CLE in str((a, k)):
            refus.append(personne)
            raise OperationalError("UPDATE", {"personne": personne}, Exception("base occupée"))
        return origine(personne, *a, **k)

    monkeypatch.setattr(s.c.etats, methode, appeler)
    return refus


def test_un_outil_passe_meme_sans_sa_note(client, monkeypatch, caplog):
    t, s = client()
    refus = refuser(monkeypatch, s, "ensemble", 1)
    assert not ecrit(t, s, "api", GMAIL)
    assert refus == [PAR_API] and len(executions(s.service)) == 1 and notes(s, PAR_API) is None
    lignes = [r.getMessage() for r in caplog.records if r.name == "megga" and "outil" in r.getMessage()]
    assert lignes == ["outil non noté : OperationalError (Exception)"]


def test_une_note_qui_n_a_pas_ete_lue_attend_la_suite(client, monkeypatch, caplog):
    t, s = client()
    assert ecrit(t, s, "api", GMAIL, PANNE)
    lignes = notes(s, PAR_API)
    refus = refuser(monkeypatch, s, "lire", 1)
    assert not ecrit(t, s, "api", AGENDA)  # le tour répond, et ne retire que ce qu'il a fait
    assert refus == [PAR_API] and dit(s.modele.recus[0]) == "" and notes(s, PAR_API) == lignes
    assert not any(PAR_API in r.getMessage() for r in caplog.records if r.name == "megga")
    assert not ecrit(t, s, "api")
    assert est_la_consigne(dit(s.modele.recus[0]), lignes) and notes(s, PAR_API) is None


@pytest.mark.parametrize("genre", MOTEURS)
@pytest.mark.parametrize("voie, personne", VOIES.items(), ids=VOIES)
def test_l_effacement_de_la_personne_emporte_la_note(client, monkeypatch, voie, personne, genre):
    monkeypatch.setattr(module_app, "EFFACEMENT_REPASSE_S", ())
    t, s = client(genre)
    for v in VOIES:
        assert ecrit(t, s, v, GMAIL, PANNE)
    autre, = set(VOIES.values()) - {personne}
    r = t.post("/interne/effacer", headers={"x-megga-interne": "interne"}, json={"personne": personne})
    assert r.json()["tables"]["megga_etats"] >= 1
    assert notes(s, personne) is None and personne not in valeurs(s.url) and noms(s, autre) == ["gmail_send_email"]
    assert not ecrit(t, s, voie)
    assert dit(s.modele.recus[0]) == ""


@pytest.mark.parametrize("genre", MOTEURS)
def test_le_registre_rejoue_emporte_la_note(nouvelle, genre):  # noqa: F811
    url, cle = nouvelle(genre), "ab" * 32
    stockage.preparer(url)
    stockage.Etats(url).ecrire(PAR_API, CLE, [{"nom": "gmail_send_email", "quand": 1.0}])
    assert effacement.rejouer(url, cle, [effacement.empreinte(cle, PAR_API)])["lignes"] == 1
    assert stockage.Etats(url).lire(PAR_API, CLE) is None
