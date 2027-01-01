import asyncio
import contextlib
import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor, wait
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event

from noyau import config as configuration
from noyau import garde, stockage
from noyau import tour as module_tour
from noyau.agent import construire
from noyau.app import creer
from noyau.garde import MASQUE, SUSPENDU, TROP, TROP_JOUR, Debit, Plafond, masquer_secrets
from noyau.rappels import lire_quand, outils
from noyau.tour import Conversations
from noyau.whatsapp import Entrant, PanneMeta
from attente import finir

FUSEAU = "Europe/Zurich"
MOI = "+41790000000"
AUTRE = "+41790000001"


def conf(**autres):
    d = configuration.lire("clients/exemple.yaml").model_dump()
    d.update(autres)
    return configuration.lire(d)


def ctx(personne):
    return SimpleNamespace(user_id=personne)


def demain():
    return time.strftime("%Y-%m-%dT%H:%M", time.localtime(time.time() + 86400))


@pytest.fixture(params=["sqlite"] + (["postgres"] if os.environ.get("TEST_POSTGRES_URL") else []))
def rappels(request, tmp_path):
    url = f"sqlite:///{tmp_path}/r.db" if request.param == "sqlite" else os.environ["TEST_POSTGRES_URL"]
    r = stockage.Rappels(url)
    if request.param == "postgres":  # base partagée : on repart d'une table vide
        with r._e.begin() as c:
            c.execute(r._t.delete())
    return r


# Les rappels


def test_quand():
    maintenant = time.time()
    assert lire_quand(demain(), FUSEAU) > maintenant
    for mauvais in ("hier", "2020-01-01T09:00", "2099-01-01T09:00"):
        with pytest.raises(ValueError):
            lire_quand(mauvais, FUSEAU)


def test_outils_par_personne(rappels):
    def synchrone(f):  # les outils sont asynchrones : la base se lit hors de la boucle (relecture du 16.11.2026)
        return lambda *a, **k: asyncio.run(f(*a, **k))

    rappeler, mes_rappels, annuler = map(synchrone, outils(rappels, FUSEAU))
    reponse = rappeler(demain(), "relancer M. Exemple", run_context=ctx(MOI))
    ident = reponse.split()[1]
    assert "relancer M. Exemple" in mes_rappels(run_context=ctx(MOI))
    assert mes_rappels(run_context=ctx(AUTRE)) == "Aucun rappel en attente."
    assert annuler(ident, run_context=ctx(AUTRE)).startswith("Aucun")  # pas le rappel d'un autre
    assert annuler(ident, run_context=ctx(MOI)) == "Rappel annulé."
    with pytest.raises(ValueError):
        rappeler(demain(), "x", run_context=ctx(None))


def test_echus_differes_et_prochain(rappels):
    a = rappels.ajouter(MOI, time.time() - 5, "passé")
    rappels.ajouter(MOI, time.time() + 3600, "plus tard")
    assert [r["id"] for r in rappels.echus(time.time())] == [a]
    assert rappels.prochain() == pytest.approx(time.time() - 5, abs=2)
    rappels.marquer(a, "differe")
    assert [r["id"] for r in rappels.differes(MOI)] == [a]
    assert rappels.prochain() > time.time()


# Les garde-fous


def test_secrets_masques():
    t = "base postgresql://u:p@hote/db, clé sk-ant-api03-abcdefghijklmnopqrstuv, jeton EAAB" + "x1" * 20
    assert "postgresql" not in masquer_secrets(t) and "sk-ant" not in masquer_secrets(t) and "EAAB" not in masquer_secrets(t)
    sain = "Votre rendez-vous du 20.11.2026 à 09:00, au +41 22 567 04 07, réf 1476827312177165."
    assert masquer_secrets(sain) == sain
    assert MASQUE in masquer_secrets("a1" * 25)


def test_un_lien_d_annonce_n_est_pas_un_secret():
    """Relecture du 16.11.2026 (C1) : un identifiant d'annonce long et chiffré, dans un lien, partait en « [masqué] »."""
    for lien in ("https://fspdubai.com/property/dubai-high-floor-2-br-apartment-bright-unit-with-canal-pool-view",
                 "https://www.jamesedition.com/real_estate/marbella-spain/villa-with-sea-views-in-sierra-blanca-12345678",
                 "http://fspdubai.com/en/property/dubai-premium-4-br-townhouse-high-potential-investment."):
        texte = f"La fiche : {lien} (à voir)"
        assert masquer_secrets(texte) == texte
    # Hors d'un lien, ou dans ses paramètres, le jeton reste masqué ; les clés connues, partout.
    jeton = "a1" * 25
    assert masquer_secrets(f"jeton {jeton}") == f"jeton {MASQUE}"
    assert masquer_secrets(f"https://site.ch/x?jeton={jeton}") == f"https://site.ch/x?jeton={MASQUE}"
    assert MASQUE in masquer_secrets("https://site.ch/sk-ant-api03-abcdefghijklmnopqrstuv")
    assert MASQUE in masquer_secrets("https://u:p@h/postgresql://u:motdepasse@hote/db")


def test_debit():
    d = Debit(maximum=2, fenetre=60)
    assert d.permis("p", 0) and d.permis("p", 1) and not d.permis("p", 2)
    assert d.permis("p", 70)
    assert d.prevenir("p", 0) and not d.prevenir("p", 10)


# La conversation


class Agent:
    def __init__(self, reponse="Bien reçu."):
        self.appels, self.reponse = [], reponse

    async def arun(self, texte, user_id=None, session_id=None, metadata=None):
        self.appels.append(texte)
        return SimpleNamespace(content=self.reponse, status="COMPLETED")


class Exp:
    def __init__(self):
        self.journal = []

    async def texte(self, vers, texte):
        self.journal.append(("texte", vers, texte))

    async def lu(self, i):
        pass

    async def reaction(self, *a):
        pass

    async def modele(self, vers, nom, langue, variables):
        self.journal.append(("modele", vers, nom))


class Contacts:
    def __init__(self, dernier):
        self._d = dernier

    def noter(self, *a):
        pass

    def dernier(self, personne):
        return self._d


def entrant(texte="Bonjour", ident="w1"):
    return Entrant(id=ident, de=MOI, texte=texte, envoye=time.time(), genre="text")


async def tourner(c, *messages):
    for m in messages:
        c.recevoir(m)
    await finir(c.taches)


@pytest.mark.parametrize("dernier,modeles,attendu,etat", [
    (time.time() - 60, {}, "libre", None),
    (time.time() - 30 * 3600, {"rappel": {"nom": "rappel_client"}}, "modele", None),
    (time.time() - 30 * 3600, {}, "attente", "differe"),
])
def test_rappels_echus_selon_la_fenetre(rappels, dernier, modeles, attendu, etat):
    rappels.ajouter(MOI, time.time() - 1, "relancer M. Exemple")
    exp = Exp()
    c = Conversations(conf(modeles_meta=modeles), Agent(), exp, contacts=Contacts(dernier), rappels=rappels, attente=0.01)
    bilan = asyncio.run(c.envoyer_rappels_echus(time.time()))
    assert bilan[attendu] == 1
    if etat:
        assert rappels.differes(MOI) and exp.journal == []
        # Au prochain message de la personne, le rappel part avant la réponse.
        asyncio.run(tourner(c, entrant()))
        assert exp.journal[0] == ("texte", MOI, "Rappel : relancer M. Exemple") and not rappels.differes(MOI)


def test_debit_dans_la_conversation():
    exp, agent = Exp(), Agent()
    c = Conversations(conf(), agent, exp, attente=0.01, debit=Debit(maximum=1, fenetre=600))
    asyncio.run(tourner(c, entrant("un", "w1")))
    asyncio.run(tourner(c, entrant("deux", "w2")))
    asyncio.run(tourner(c, entrant("trois", "w3")))
    assert agent.appels == ["un"]
    assert [e[2] for e in exp.journal].count(TROP) == 1


def test_reponse_jamais_avec_un_secret():
    exp = Exp()
    c = Conversations(conf(), Agent("La base est postgresql://u:p@hote/db"), exp, attente=0.01)
    asyncio.run(tourner(c, entrant()))
    assert "postgresql" not in exp.journal[-1][2]


def test_route_interne_protegee(rappels):
    app = creer({"CLIENT_CONFIG": json.dumps(conf().model_dump()), "META_APP_SECRET": "s", "INTERNE_TOKEN": "jeton"},
                agent=Agent(), expediteur=Exp(), contacts=Contacts(time.time()), rappels=rappels)
    t = TestClient(app)
    assert t.post("/interne/rappels").status_code == 401
    assert t.post("/interne/rappels", headers={"x-megga-interne": "faux"}).status_code == 401
    rappels.ajouter(MOI, time.time() + 600, "plus tard")
    r = t.post("/interne/rappels", headers={"x-megga-interne": "jeton"}).json()
    assert r["prochain"] > time.time() and r["libre"] == 0


def test_agent_a_ses_outils_et_sa_memoire(tmp_path):
    url = f"sqlite:///{tmp_path}/a.db"
    agent = construire(conf(), stockage.base_agno(url), {"ANTHROPIC_API_KEY": "x", "DEEPSEEK_API_KEY": "y"},
                       outils=outils(stockage.Rappels(url), FUSEAU))
    noms = [getattr(o, "__name__", "") for o in agent.tools]
    assert noms == ["rappeler", "mes_rappels", "annuler_rappel"]
    assert agent.enable_agentic_memory is True


def test_un_modele_rappel_refuse_ne_boucle_pas(rappels):
    """Relecture du 16.11.2026 (I10) : un modèle « rappel » suspendu par Meta ne fait plus échouer le rappel toutes les
    5 minutes ; il attend le prochain message, et le modèle « message » l'annonce s'il est réglé."""
    class Refuse(Exp):
        async def modele(self, vers, nom, langue, variables):
            if nom == "rappel_client":
                raise RuntimeError("Meta 400 : modèle en pause")
            self.journal.append(("modele", vers, nom))

    rappels.ajouter(MOI, time.time() - 1, "relancer M. Exemple")
    exp = Refuse()
    c = Conversations(conf(modeles_meta={"rappel": {"nom": "rappel_client"}, "message": {"nom": "attente_client"}}), Agent(), exp,
                      contacts=Contacts(time.time() - 30 * 3600), rappels=rappels, attente=0.01)
    bilan = asyncio.run(c.envoyer_rappels_echus(time.time()))
    assert bilan["echec"] == 0 and bilan["attente"] == 1 and rappels.differes(MOI)
    assert exp.journal == [("modele", MOI, "attente_client")]


def bouton(texte="Afficher", ident="b1"):
    return Entrant(id=ident, de=MOI, texte=texte, envoye=time.time(), genre="button", choix=texte)


def test_le_bouton_d_un_modele_ne_lance_pas_de_tour(tmp_path):
    """Relecture du 16.11.2026 (I11) : toucher « Afficher » fait partir ce qui attendait, et c'est tout ; sans rien qui
    attende, le modèle répond comme à un message."""
    url = f"sqlite:///{tmp_path}/b.db"
    differes = stockage.Differes(url)
    differes.garder(MOI, [{"texte": "La demande de Marc attendait."}])
    agent, exp = Agent(), Exp()
    c = Conversations(conf(), agent, exp, contacts=Contacts(time.time() - 60), differes=differes, attente=0.01)
    asyncio.run(tourner(c, bouton()))
    assert agent.appels == [] and exp.journal == [("texte", MOI, "La demande de Marc attendait.")]
    asyncio.run(tourner(c, bouton(ident="b2")))
    assert agent.appels == ["Afficher"]


def test_l_annonce_survit_au_sommeil_du_conteneur(tmp_path):
    """Relecture du 16.11.2026 (I13) : l'annonce « un message vous attend » est gardée en base ; un conteneur réveillé ne
    la renvoie pas tant que la personne n'a pas répondu."""
    url = f"sqlite:///{tmp_path}/a.db"
    etats, differes = stockage.Etats(url), stockage.Differes(url)

    def conversations():
        exp = Exp()
        return Conversations(conf(modeles_meta={"message": {"nom": "attente_client"}}), Agent(), exp,
                             contacts=Contacts(time.time() - 30 * 3600), differes=differes, etats=etats), exp

    c1, exp1 = conversations()
    assert asyncio.run(c1.envoyer_de_soi_meme(MOI, [{"texte": "Demande 1"}], "demande")) == "modele"
    c2, exp2 = conversations()  # le conteneur s'est endormi, puis réveillé
    assert asyncio.run(c2.envoyer_de_soi_meme(MOI, [{"texte": "Demande 2"}], "demande")) == "modele"
    assert exp1.journal == [("modele", MOI, "attente_client")] and exp2.journal == []


def test_le_plafond_du_jour():
    """Relecture du 16.11.2026 (I7) : au-delà de son plafond du jour, un visiteur reçoit une phrase, une fois, et plus de
    tour de modèle ; un gestionnaire n'est jamais arrêté ; le journal le note une fois."""
    p = Plafond(par_personne=2, client=3)
    for _ in range(2):
        assert p.libre("a", "visiteur") is None
        p.compter("a", "visiteur")
    assert p.libre("a", "visiteur") == "personne" and p.libre("b", "visiteur") is None
    p.compter("b", "visiteur")
    assert p.libre("c", "partenaire") == "client" and p.libre("g", "gestionnaire") is None
    assert p.libre("a", "visiteur", maintenant=time.time() + 86400) is None  # le lendemain

    journal = []

    class Journal:
        def noter(self, genre, quantite=1, detail="", quand=None):
            journal.append((genre, detail))

    agent, exp = Agent(), Exp()
    c = Conversations(conf(), agent, exp, contacts=Contacts(time.time()), journal=Journal(), attente=0.01)
    c.plafond = Plafond(par_personne=1, client=100)
    asyncio.run(tourner(c, entrant("Bonjour", "w1")))
    asyncio.run(tourner(c, entrant("Encore", "w2")))
    asyncio.run(tourner(c, entrant("Et encore", "w3")))
    assert agent.appels == ["Bonjour"]
    assert [e[2] for e in exp.journal if e[0] == "texte"].count(TROP_JOUR) == 1
    assert journal.count(("plafond", "personne")) == 1


@pytest.fixture(params=["sqlite"] + (["postgres"] if os.environ.get("TEST_POSTGRES_URL") else []))
def etats(request, tmp_path):
    e = stockage.Etats(f"sqlite:///{tmp_path}/e.db" if request.param == "sqlite" else os.environ["TEST_POSTGRES_URL"])
    if request.param == "postgres":  # base partagée : on repart d'une table vide
        with e._e.begin() as c:
            c.execute(e._t.delete())
    return e


def un_tour(p, personne, role="visiteur", maintenant=None, **options):
    p.compter(personne, role, maintenant, **options)
    p.ecrire()


def test_le_plafond_survit_au_redemarrage(etats):
    avant = Plafond(par_personne=2, client=3, etats=etats)
    for personne in (MOI, MOI, AUTRE):
        un_tour(avant, personne)
    jour = time.strftime("%Y-%m-%d", time.gmtime())
    assert etats.lire(MOI, "tours_jour") == {"jour": jour, "n": 2} and etats.lire("", "plafond:client") == {"jour": jour, "n": 3}
    apres = Plafond(par_personne=2, client=4, etats=etats)
    apres.charger()
    assert apres.libre(MOI, "visiteur") == "personne" and apres.libre("+41790000099", "visiteur") is None
    un_tour(apres, "+41790000099")  # inconnue de la base : son compte part d'un
    assert etats.lire("+41790000099", "tours_jour")["n"] == 1 and apres.libre(AUTRE, "visiteur") == "client"


def test_le_plafond_repart_le_lendemain(etats):
    """À minuit (UTC), les comptes repartent, l'agent en marche ou relancé ; un compte écrit après minuit reste à son jour."""
    minuit = 1_800_057_600.0
    p = Plafond(par_personne=2, client=2, etats=etats)
    for _ in range(2):
        p.compter(MOI, "visiteur", minuit - 1)
    assert p.libre(MOI, "visiteur", minuit - 1) == "personne" and p.libre(MOI, "visiteur", minuit) is None
    p.ecrire()
    assert etats.lire(MOI, "tours_jour") == {"jour": "2027-01-15", "n": 2} and p.libre(MOI, "visiteur", minuit) is None
    veille = Plafond(etats=etats)
    veille.compter(MOI, "visiteur", minuit - 1)
    un_tour(p, MOI, maintenant=minuit)
    veille.ecrire()
    assert etats.lire(MOI, "tours_jour") == {"jour": "2027-01-16", "n": 1} == etats.lire("", "plafond:client")
    un_tour(p, MOI, maintenant=minuit)
    for maintenant, attendu in ((minuit, "personne"), (minuit + 86400, None)):
        relance = Plafond(par_personne=2, client=2, etats=etats)
        relance.charger(maintenant)
        assert relance.libre(MOI, "visiteur", maintenant) == attendu


def test_deux_conteneurs_comptent_ensemble(etats):
    a, b = (Plafond(par_personne=3, client=100, etats=etats) for _ in range(2))
    for p in (a, b, a):
        un_tour(p, MOI)
    assert etats.lire(MOI, "tours_jour")["n"] == 3 and a.libre(MOI, "visiteur") == "personne"


def test_des_tours_comptes_en_meme_temps(etats):
    a, b = (Plafond(etats=etats) for _ in range(2))
    ensemble = threading.Barrier(8, timeout=10)

    def tour(p):
        p.compter(MOI, "visiteur")
        ensemble.wait()
        p.ecrire()

    with ThreadPoolExecutor(8) as fils:
        list(fils.map(tour, (a, b) * 4, timeout=30))
    assert etats.lire(MOI, "tours_jour")["n"] == etats.lire("", "plafond:client")["n"] == 8


def test_un_gestionnaire_ne_compte_que_pour_lui(etats):
    un_tour(Plafond(etats=etats), AUTRE, "gestionnaire")
    un_tour(Plafond(par_role={"gestionnaire": 3}, etats=etats), MOI, "gestionnaire")
    assert etats.lire(AUTRE, "tours_jour") is None and etats.lire(MOI, "tours_jour")["n"] == 1
    assert etats.lire("", "plafond:client") is None


def test_l_ordre_des_plafonds():
    """Deux plafonds atteints ensemble : l'enveloppe, la personne, la clé, l'API, son budget de jetons, puis le client."""
    cle, libre = {"id": "0123456789ab", "par_jour": 1}, {"id": "0123456789ac", "par_jour": None}
    p = Plafond(par_personne=1, client=1, api=1, jetons_api=10)
    p.compter("api:site:a", "visiteur", cle=cle)
    p.mesurer(10, time.time())
    assert p.libre("api:site:a", "visiteur", cle=cle) == "personne"
    assert p.libre("api:site:b", "visiteur", cle=cle) == "cle"
    assert p.libre("api:site:b", "visiteur", cle=libre) == "api"
    p.api = 2
    assert p.libre("api:site:b", "visiteur", cle=libre) == "jetons"
    assert p.libre(MOI, "visiteur") == "client"
    p.suspendu = True
    assert p.libre("api:site:a", "visiteur", cle=cle) == "enveloppe"


def test_une_base_muette_ne_retient_ni_le_tour_ni_son_compte(etats, monkeypatch):
    agent, exp = Agent(), Exp()
    c = Conversations(conf(), agent, exp, contacts=Contacts(time.time()), etats=etats, attente=0.01)
    c.plafond.par_personne = 2

    def muette(*_, **__):
        raise OSError("base muette")

    with monkeypatch.context() as m:
        m.setattr(etats, "ensemble", muette)
        asyncio.run(tourner(c, entrant("un", "w1")))
    assert len(exp.journal) == 1 and etats.lire(MOI, "tours_jour") is None
    asyncio.run(tourner(c, entrant("deux", "w2")))  # la base répond : elle reçoit les deux tours
    assert etats.lire(MOI, "tours_jour")["n"] == 2 and c.plafond.libre(MOI, "public") == "personne"
    asyncio.run(tourner(c, entrant("trois", "w3")))
    assert agent.appels == ["un", "deux"]


def test_la_reponse_n_attend_pas_le_compte(etats, monkeypatch):
    """La base ne répond qu'une fois la réponse partie."""
    exp, partie, vues = Exp(), threading.Event(), []
    c, origine = Conversations(conf(), Agent(), exp, contacts=Contacts(time.time()), etats=etats, attente=0.01), etats.ensemble

    def lente(*a, **k):
        vues.append(partie.wait(3))
        return origine(*a, **k)

    async def un():
        c.recevoir(entrant("un", "w1"))
        while not exp.journal:
            await asyncio.sleep(0.01)
        partie.set()
        await finir(c.taches)

    monkeypatch.setattr(etats, "ensemble", lente)
    asyncio.run(asyncio.wait_for(un(), 20))
    assert vues == [True] and etats.lire(MOI, "tours_jour")["n"] == 1


@pytest.mark.parametrize("plafond", ["personne", "client", "enveloppe"])
def test_la_phrase_et_le_journal_une_fois_par_jour_reveils_compris(etats, plafond):
    """Une personne arrêtée, qu'elle ait eu un tour ce jour-là ou non."""
    agent, exp, lignes = Agent(), Exp(), []
    journal = SimpleNamespace(noter=lambda genre, quantite=1, detail="", quand=None: lignes.append((genre, detail)))
    for i in range(3):  # trois réveils, deux messages à chacun
        c = Conversations(conf(), agent, exp, contacts=Contacts(time.time()), etats=etats, journal=journal, attente=0.01)
        c.plafond.par_personne, c.plafond.client = (1, 9) if plafond == "personne" else (9, 0)
        c.plafond.suspendu = plafond == "enveloppe"
        c.plafond.charger()
        for j in range(2):
            asyncio.run(tourner(c, entrant("x", f"w{i}-{j}")))
    assert [e[2] for e in exp.journal].count(SUSPENDU if plafond == "enveloppe" else TROP_JOUR) == 1
    assert [detail for genre, detail in lignes if genre == "plafond"] == ([] if plafond == "enveloppe" else [plafond])
    assert len(agent.appels) == (plafond == "personne")


class Horloge:
    """Le module `time` d'un module du noyau, arrêté à `t`."""

    def __init__(self, t=1_800_000_000.0):
        self.t = t

    def __getattr__(self, nom):
        return getattr(time, nom)

    def time(self):
        return self.t

    monotonic = time


@pytest.mark.parametrize("relance", [False, True], ids=["éveillé", "relancé"])
@pytest.mark.parametrize("refus", [RuntimeError("Meta 400"), httpx.ConnectError("connexion fermée")], ids=["refus", "jamais parti"])
def test_un_avis_en_echec_se_reprend_dix_minutes_apres(etats, monkeypatch, relance, refus):
    """Le premier envoi de la phrase échoue, le suivant passe. Un agent relancé reprend au message suivant."""
    horloge, essais = Horloge(), []
    monkeypatch.setattr(garde, "time", horloge)

    class Refuse(Exp):
        async def texte(self, vers, texte, apercu=False):
            essais.append(texte)
            if len(essais) == 1:
                raise refus
            return await super().texte(vers, texte)

    c, exp, vus = None, Refuse(), []
    for i, avance in enumerate((0, 599, 1, 3600)):
        horloge.t += avance
        if c is None or relance:
            c = Conversations(conf(), Agent(), exp, contacts=Contacts(time.time()), etats=etats, attente=0.01)
            c.plafond.par_personne = 0
            c.plafond.charger()
        asyncio.run(tourner(c, entrant("x", f"w{i}")))
        vus.append(len(essais))
        assert (etats.lire(MOI, "tours_jour") is None) == (len(essais) == 1)
    assert vus == ([1, 2, 2, 2] if relance else [1, 1, 2, 2]) and [e[2] for e in exp.journal] == [TROP_JOUR]


@pytest.mark.parametrize("panne", [httpx.ReadTimeout("trop long"), PanneMeta("Meta 502")], ids=["sans réponse", "panne"])
def test_un_envoi_incertain_vaut_un_envoi(etats, monkeypatch, panne):
    """La personne a pu recevoir la phrase : elle ne repart pas de la journée, l'agent éveillé ou relancé."""
    horloge, essais = Horloge(), []
    monkeypatch.setattr(garde, "time", horloge)

    class Incertain(Exp):
        async def texte(self, vers, texte, apercu=False):
            essais.append(texte)
            raise panne

    for i in range(2):
        c = Conversations(conf(), Agent(), Incertain(), contacts=Contacts(time.time()), etats=etats, attente=0.01)
        c.plafond.par_personne = 0
        c.plafond.charger()
        for j in range(2):
            asyncio.run(tourner(c, entrant("x", f"w{i}-{j}")))
            horloge.t += 3600
    assert essais == [TROP_JOUR] and etats.lire(MOI, "tours_jour")["avis"] == ["plafond"]


def test_la_ligne_du_journal_porte_l_heure_du_refus(monkeypatch):
    horloge, lignes = Horloge(), []
    monkeypatch.setattr(module_tour, "time", horloge)
    c = Conversations(conf(), Agent(), Exp(), journal=SimpleNamespace(noter=lambda *ligne: lignes.append(ligne)))

    async def refuser():
        c.noter_plafond("client")
        horloge.t += 60  # la ligne s'écrit après
        await finir(c.taches)

    asyncio.run(refuser())
    assert lignes == [("plafond", 1, "client", 1_800_000_000.0)]


def test_la_ligne_du_journal_se_rejoue_seule(etats, monkeypatch, caplog):
    """La base la refuse quatre fois, et personne d'autre n'est arrêté ensuite : écrite une fois, à l'heure du refus, et l'avis
    gardé avec elle. Un refus pendant les reprises n'en ajoute pas."""
    horloge, essais, gardes, lignes, delais, sleep = Horloge(), [], [], [], [], asyncio.sleep
    monkeypatch.setattr(module_tour, "time", horloge)
    monkeypatch.setattr(module_tour, "REPRISES_S", (0.001, 0.002))

    def noter(*ligne):
        essais.append(ligne)
        c.plafond.ecrire()  # l'écriture d'un tour, au même moment
        gardes.append(etats.lire("", "plafond:client"))
        if len(essais) <= 4:
            raise OSError("base muette")
        lignes.append(ligne)

    async def dormir(delai, *a):
        delais.append(delai)
        await sleep(delai, *a)

    monkeypatch.setattr(asyncio, "sleep", dormir)
    c = Conversations(conf(), Agent(), Exp(), etats=etats, journal=SimpleNamespace(noter=noter))

    async def refuser():
        c.noter_plafond("client")
        horloge.t += 60
        while len(essais) < 2:
            await sleep(0.001)
        c.noter_plafond("client")
        while c.reprises or c.taches:
            await sleep(0.001)

    asyncio.run(asyncio.wait_for(refuser(), 20))
    assert lignes == [("plafond", 1, "client", 1_800_000_000.0)] and delais == [0.001, 0.002, 0.002, 0.002]
    assert [r.getMessage() for r in caplog.records if "OSError" in r.getMessage()] == ["plafond du jour non noté : OSError"] * 4
    assert gardes == [None] * 5 and etats.lire("", "plafond:client")["avis"] == ["client"]


def test_une_ligne_ecrite_ne_se_rejoue_pas(etats, monkeypatch):
    """La base prend la ligne du journal et refuse les comptes : l'avis part avec l'écriture suivante."""
    lignes = []
    c = Conversations(conf(), Agent(), Exp(), etats=etats, journal=SimpleNamespace(noter=lambda *ligne: lignes.append(ligne)))

    def muette(*_, **__):
        raise OSError("base muette")

    async def refuser():
        c.noter_plafond("client")
        await finir(c.taches)
        return len(c.reprises)

    with monkeypatch.context() as m:
        m.setattr(etats, "ensemble", muette)
        assert asyncio.run(refuser()) == 0 and len(lignes) == 1
    c.plafond.ecrire()
    assert etats.lire("", "plafond:client")["avis"] == ["client"]


def test_un_envoi_coupe_ne_laisse_pas_d_avis(etats, monkeypatch):
    """Le conteneur s'arrête pendant l'envoi : la base ne dit pas la phrase envoyée, et le réveil l'envoie. Le même agent la
    redonnerait aussi, dix minutes après."""
    exp, horloge = Exp(), Horloge()
    monkeypatch.setattr(garde, "time", horloge)

    def conversations(expediteur):
        c = Conversations(conf(), Agent(), expediteur, contacts=Contacts(time.time()), etats=etats, attente=0.01)
        c.plafond.par_personne = 0
        c.plafond.charger()
        return c

    async def coupe():
        en_route = asyncio.Event()

        class Lent(Exp):
            async def texte(self, vers, texte, apercu=False):
                en_route.set()
                await asyncio.Event().wait()

        c = conversations(Lent())
        c.recevoir(entrant("x", "w1"))
        await en_route.wait()
        while len(c.taches) > 1:  # tout ce qui s'écrit à côté de l'envoi est écrit
            await asyncio.sleep(0.01)
        for t in c.taches:
            t.cancel()
        await finir(c.taches)
        assert etats.lire(MOI, "tours_jour") is None and etats.lire("", "plafond:client")["avis"] == ["personne"]
        assert c.plafond.prevenir(MOI, "plafond") is None
        horloge.t += 600
        assert c.plafond.prevenir(MOI, "plafond") is not None

    asyncio.run(asyncio.wait_for(coupe(), 20))
    asyncio.run(tourner(conversations(exp), entrant("x", "w1")))
    assert [e[2] for e in exp.journal] == [TROP_JOUR]


@pytest.mark.parametrize("relance", [False, True], ids=["éveillé", "relancé"])
def test_chaque_phrase_une_fois_par_jour(etats, relance):
    c, exp = None, Exp()
    for i, etat in enumerate(("suspendu", "repris", "suspendu", "plafond", "suspendu", "plafond")):
        if c is None or relance:
            c = Conversations(conf(), Agent(), exp, contacts=Contacts(time.time()), etats=etats, attente=0.01)
            c.plafond.charger()
        c.plafond.suspendu, c.plafond.par_personne = etat == "suspendu", 1 if etat == "plafond" else 9
        asyncio.run(tourner(c, entrant("x", f"w{i}")))
    assert [e[2] for e in exp.journal] == [SUSPENDU, "Bien reçu.", TROP_JOUR]


def donne(p, avis):
    """L'avis réservé part et réussit ; faux s'il n'y en avait pas à donner."""
    if avis is not None:
        p.clore(avis, True)
    return avis is not None


@pytest.mark.parametrize("personne", [MOI, ""], ids=["phrase", "journal"])
def test_un_avis_ne_vaut_qu_une_fois_donne(etats, monkeypatch, personne):
    """Pendant qu'un avis part, personne d'autre ne le donne ; en échec, il est de nouveau à donner dix minutes après, sans
    retarder les autres. Fini après minuit, il reste au jour où il a été donné."""
    minuit, ligne, horloge = 1_800_057_600.0, "tours_jour" if personne else "plafond:client", Horloge()
    monkeypatch.setattr(garde, "time", horloge)
    p = Plafond(etats=etats)

    def demander():
        return p.prevenir(personne, "plafond") if personne else p.signaler("client")

    p.charger(minuit - 1)
    avis = demander()
    assert avis is not None and demander() is None
    p.clore(avis, False)
    p.ecrire()
    assert etats.lire(personne, ligne) is None
    horloge.t += 599
    assert demander() is None
    for autre in (p.prevenir(AUTRE, "plafond"), p.prevenir(MOI, "enveloppe"), p.signaler("api")):
        p.clore(autre, False)
    horloge.t += 1
    avis = demander()
    assert avis is not None and p.libre(AUTRE, "visiteur", minuit) is None  # minuit passe pendant l'envoi
    p.clore(avis, True)
    p.ecrire()
    assert etats.lire(personne, ligne) == {"jour": "2027-01-15", "n": 0, "avis": ["plafond" if personne else "client"]}
    p.clore(demander(), False)  # celui du lendemain, en échec
    p.libre(AUTRE, "visiteur", minuit + 86400)
    assert p._attentes == {} and donne(p, demander()) and demander() is None  # celui du surlendemain, sans attendre


@pytest.mark.parametrize("donne", [True, False], ids=["donné", "en échec"])
def test_une_personne_oubliee_pendant_l_envoi(etats, donne):
    p = Plafond(etats=etats)
    p.charger()
    avis = p.prevenir(MOI, "plafond")
    p.effacer(MOI, lambda: None)
    p.clore(avis, donne)
    p.ecrire()
    assert etats.lire(MOI, "tours_jour") is None and p.prevenir(MOI, "plafond") is not None


def test_un_avis_suit_les_comptes_et_repart_le_lendemain(etats):
    minuit = 1_800_057_600.0

    def relance(maintenant):
        p = Plafond(etats=etats)
        p.charger(maintenant)
        return p

    p = relance(minuit - 2)
    assert donne(p, p.prevenir(MOI, "plafond")) and donne(p, p.signaler("personne"))
    p.ecrire()
    un_tour(p, MOI, maintenant=minuit - 1)
    p = relance(minuit - 1)
    assert p._compte(MOI, "tours_jour") == 1 and p.prevenir(MOI, "plafond") is p.signaler("personne") is None
    assert donne(p, p.prevenir(MOI, "enveloppe")) and donne(p, p.signaler("client"))
    p.ecrire()
    p = relance(minuit - 1)
    assert p.prevenir(MOI, "plafond") is p.prevenir(MOI, "enveloppe") is p.signaler("personne") is p.signaler("client") is None
    un_tour(p, MOI, maintenant=minuit)
    for lendemain in (p, relance(minuit)):  # l'agent en marche, ou relancé
        assert lendemain.prevenir(MOI, "plafond") and lendemain.signaler("personne")


def test_la_phrase_n_attend_pas_la_base(etats, monkeypatch):
    """La base ne répond qu'une fois la phrase partie, puis refuse : l'avis part avec l'écriture suivante."""
    exp, partie, vues = Exp(), threading.Event(), []
    c = Conversations(conf(), Agent(), exp, contacts=Contacts(time.time()), etats=etats, attente=0.01)
    c.plafond.par_personne = 0

    def muette(*_, **__):
        vues.append(partie.wait(3))
        raise OSError("base muette")

    async def un():
        c.recevoir(entrant("un", "w1"))
        while not exp.journal:
            await asyncio.sleep(0.01)
        partie.set()
        await finir(c.taches)

    with monkeypatch.context() as m:
        m.setattr(etats, "ensemble", muette)
        asyncio.run(asyncio.wait_for(un(), 20))
    assert [e[2] for e in exp.journal] == [TROP_JOUR] and vues and all(vues)
    c.plafond.ecrire()
    p = Plafond(etats=etats)
    p.charger()
    assert p.prevenir(MOI, "plafond") is p.signaler("personne") is None


def test_une_ligne_recrite_pendant_la_purge_reste(etats):
    """Récrite entre le choix des lignes et leur effacement : par une autre connexion sous Postgres ; dans la même sous SQLite,
    où la base n'a qu'un écrivain à la fois."""
    for personne in (MOI, AUTRE):
        etats.ecrire(personne, "tours_jour", {"jour": "2027-01-15", "n": 9})
    avant, recrites = time.time(), []

    def recrire(conn, curseur, ordre, *_):
        if ordre.startswith("DELETE") and not recrites:
            recrites.append(MOI)
            if conn.dialect.name == "sqlite":
                stockage._ecrire_etat(conn, etats._t, MOI, "tours_jour", {"jour": "2027-01-16", "n": 1})
            else:
                etats.ecrire(MOI, "tours_jour", {"jour": "2027-01-16", "n": 1})

    event.listen(etats._e, "before_cursor_execute", recrire)
    try:
        etats.purger("tours_jour", avant)
    finally:
        event.remove(etats._e, "before_cursor_execute", recrire)
    assert recrites and etats.par_prefixe("tours_jour") == [(MOI, "tours_jour", {"jour": "2027-01-16", "n": 1})]


def test_les_comptes_de_la_veille_s_effacent(etats):
    """Une ligne par personne : le passage du jour ôte celles des jours passés, toutes, et laisse les autres états."""
    hier = time.strftime("%Y-%m-%d", time.gmtime(time.time() - 86400))
    for i in range(250):
        etats.ecrire(f"+4178{i:07}", "tours_jour", {"jour": hier, "n": 1})
    etats.ecrire(MOI, "brouillon", "x")
    c = Conversations(conf(), Agent(), Exp(), etats=etats)
    c.plafond.charger()
    un_tour(c.plafond, MOI, cle={"id": "0123456789ab"})
    assert donne(c.plafond, c.plafond.prevenir(AUTRE, "plafond"))  # prévenue sans un tour
    c.plafond.ecrire()
    asyncio.run(c.envoyer_rappels_echus(time.time()))
    assert {personne for personne, _, _ in etats.par_prefixe("tours_jour")} == {MOI, AUTRE}
    asyncio.run(c.envoyer_rappels_echus(time.time() + 86400))
    assert etats.par_prefixe("tours_jour") == [] and etats.lire(MOI, "brouillon") == "x"
    assert {cle for _, cle, _ in etats.par_prefixe("plafond:")} == {"plafond:client", "plafond:api", "plafond:cle:0123456789ab"}


def test_la_purge_suit_le_jour_compte(etats, monkeypatch):
    """Une ligne récrite le jour même reste ; un passage que la base refuse se rejoue ; un tour de 23 h 59 gardé après minuit part
    au passage suivant."""
    minuit = 1_800_057_600.0
    p = Plafond(etats=etats)
    for personne in (MOI, AUTRE):
        un_tour(p, personne, maintenant=minuit - 1)
    un_tour(p, MOI, maintenant=minuit)
    assert p._perimes == {MOI, AUTRE}  # le compte du client se récrit

    def muette(*_, **__):
        raise OSError("base muette")

    with monkeypatch.context() as m:
        m.setattr(etats, "ensemble", muette)
        with pytest.raises(OSError):
            p.purger(minuit)
    p.purger(minuit)
    assert etats.par_prefixe("tours_jour") == [(MOI, "tours_jour", {"jour": "2027-01-16", "n": 1})]
    p = Plafond(etats=etats)
    p.compter(AUTRE, "visiteur", minuit - 1)
    p.purger(minuit)
    p.ecrire()
    assert etats.lire(AUTRE, "tours_jour")["jour"] == "2027-01-15"
    p.purger(minuit)
    assert etats.lire(AUTRE, "tours_jour") is None and p._perimes == set()


def test_la_purge_efface_ce_que_la_memoire_connait(etats, monkeypatch):
    """Sans lire par préfixe, que la lecture du démarrage ait réussi ou non."""
    minuit, origine = 1_800_057_600.0, etats.par_prefixe
    etats.ecrire(AUTRE, "tours_jour", {"jour": "2027-01-14", "n": 1})
    p = Plafond(etats=etats)

    def refusee(_):
        raise OSError("base muette")

    monkeypatch.setattr(etats, "par_prefixe", refusee)
    with pytest.raises(OSError):
        p.charger(minuit - 2)
    un_tour(p, MOI, maintenant=minuit - 1)
    p.purger(minuit)
    assert [personne for personne, _, _ in origine("tours_jour")] == [AUTRE]


MINUIT, TIERS = 1_800_057_600.0, "+41790000002"


def lecture_ratee(etats, monkeypatch, maintenant):
    """Trois tours du 15.01.2027 dans la base, que le démarrage n'a pas lus ; deux comptés depuis, à `maintenant` : l'un refusé par
    la base, l'autre pas encore écrit."""
    etats.ecrire(AUTRE, "tours_jour", {"jour": "2027-01-14", "n": 1})
    for personne, ligne in ((MOI, "tours_jour"), (TIERS, "tours_jour"), ("", "plafond:client")):
        etats.ecrire(personne, ligne, {"jour": "2027-01-15", "n": 3})
    p = Plafond(par_personne=5, etats=etats)

    def muette(*_, **__):
        raise OSError("base muette")

    p.compter(MOI, "visiteur", maintenant)
    with monkeypatch.context() as m:
        m.setattr(etats, "ensemble", muette)
        with pytest.raises(OSError):
            p.ecrire()
    p.compter(MOI, "visiteur", maintenant)
    return p


def comptes(p):
    """Ce que la mémoire compte ce jour-là : MOI, TIERS, puis le client."""
    return p._compte(MOI, "tours_jour"), p._compte(TIERS, "tours_jour"), p._compte("", "plafond:client")


def test_une_lecture_rejouee_donne_le_vrai_total(etats, monkeypatch):
    p = lecture_ratee(etats, monkeypatch, MINUIT - 1)
    p.charger(MINUIT - 1)
    assert comptes(p) == (5, 3, 5) and p.libre(MOI, "visiteur", MINUIT - 1) == "personne"
    p.ecrire()
    assert comptes(p) == (5, 3, 5) and etats.lire(MOI, "tours_jour")["n"] == etats.lire("", "plafond:client")["n"] == 5


def test_une_lecture_rejouee_ne_revient_pas_a_la_veille(etats, monkeypatch):
    """La mémoire est déjà au lendemain de l'heure donnée : ses comptes restent, et les lignes de la veille sont à effacer."""
    p = lecture_ratee(etats, monkeypatch, MINUIT)
    p.charger(MINUIT - 1)
    assert p._jour == "2027-01-16" and comptes(p) == (2, 0, 2)
    p.ecrire()
    p.purger(MINUIT - 1)
    assert etats.par_prefixe("tours_jour") == [(MOI, "tours_jour", {"jour": "2027-01-16", "n": 2})] and comptes(p) == (2, 0, 2)


def test_une_lecture_rejouee_le_lendemain(etats, monkeypatch):
    """Les comptes repartent, tours de la veille en attente compris."""
    p = lecture_ratee(etats, monkeypatch, MINUIT - 1)
    p.charger(MINUIT)
    p.compter(MOI, "visiteur", MINUIT)
    assert comptes(p) == (1, 0, 1) and p._perimes == {MOI, AUTRE, TIERS}


JOUR, CLIENT = 1_800_000_000.0, "plafond:client"


def arreter(monkeypatch, etats, operation):
    """La prochaine `operation` (« ensemble » ou « par_prefixe ») s'arrête une fois finie du côté de la base, avant de rendre la main à
    son fil. Rend deux événements : elle y est, elle peut repartir."""
    finie, suite, origine = threading.Event(), threading.Event(), getattr(etats, operation)

    def attendre():
        if not finie.is_set():
            finie.set()
            suite.wait(20)

    @contextlib.contextmanager
    def ensemble(*a, **k):
        with origine(*a, **k) as e:
            yield e
        attendre()

    def par_prefixe(prefixe):
        lignes = origine(prefixe)
        attendre()
        return lignes

    monkeypatch.setattr(etats, operation, {"ensemble": ensemble, "par_prefixe": par_prefixe}[operation])
    return finie, suite


@pytest.mark.parametrize("second", ["écriture", "lecture"])
@pytest.mark.parametrize("premier", ["écriture", "lecture"])
def test_le_compte_est_juste_a_tout_instant(etats, monkeypatch, premier, second):
    """Un fil a fini avec la base et n'a pas encore rendu ses comptes à la mémoire ; un tour se compte, un second fil arrive."""
    for personne, ligne in ((MOI, "tours_jour"), ("", CLIENT)):
        etats.ecrire(personne, ligne, {"jour": "2027-01-15", "n": 3})
    p = Plafond(client=6, etats=etats)
    p.charger(JOUR)
    p.compter(MOI, "visiteur", JOUR)
    faire = {"écriture": p.ecrire, "lecture": lambda: p.charger(JOUR)}
    finie, suite = arreter(monkeypatch, etats, "ensemble" if premier == "écriture" else "par_prefixe")
    with ThreadPoolExecutor(2) as fils:
        fini = [fils.submit(faire[premier])]
        assert finie.wait(10) and comptes(p) == (4, 0, 4)
        p.compter(MOI, "visiteur", JOUR)
        fini.append(fils.submit(faire[second]))
        wait(fini[1:], timeout=0.3)  # le temps de finir, s'il n'attend pas le premier
        vus = comptes(p), p.libre(AUTRE, "visiteur", JOUR)
        suite.set()
        for f in fini:
            f.result(10)
    assert vus == ((5, 0, 5), None) and comptes(p) == (5, 0, 5)
    p.ecrire()
    assert comptes(p) == (5, 0, 5) and etats.lire(MOI, "tours_jour")["n"] == etats.lire("", CLIENT)["n"] == 5


@pytest.mark.parametrize("premier", ["écriture", "lecture"])
def test_les_comptes_reviennent_avant_le_fil_suivant(etats, premier):
    """Une écriture passe dès que l'accès aux comptes de la base est rendu : elle trouve la mémoire à jour."""
    p, suivantes = Plafond(etats=etats), [lambda: un_tour(p, MOI, maintenant=JOUR)]

    class Acces:
        def __init__(self, verrou):
            self.verrou = verrou

        def __enter__(self):
            self.verrou.acquire()

        def __exit__(self, *_):
            self.verrou.release()
            if suivantes:
                suivantes.pop()()

    un_tour(Plafond(etats=etats), MOI, maintenant=JOUR)
    p._acces = Acces(p._acces)
    if premier == "écriture":
        un_tour(p, MOI, maintenant=JOUR)
    else:
        p.charger(JOUR)
    assert not suivantes and p._compte(MOI, "tours_jour") == etats.lire(MOI, "tours_jour")["n"] == 2 + (premier == "écriture")


def test_un_avis_donne_pendant_une_ecriture(etats, monkeypatch):
    """Il part avec la suivante, sans recompter le tour déjà écrit."""
    p = Plafond(etats=etats)
    p.compter(MOI, "visiteur", JOUR)
    finie, suite = arreter(monkeypatch, etats, "ensemble")
    with ThreadPoolExecutor(1) as fils:
        ecriture = fils.submit(p.ecrire)
        assert finie.wait(10) and donne(p, p.prevenir(MOI, "plafond"))
        suite.set()
        ecriture.result(10)
    p.ecrire()
    assert etats.lire(MOI, "tours_jour") == {"jour": "2027-01-15", "n": 1, "avis": ["plafond"]} and not p._a_garder


def test_l_heure_du_dernier_tour_d_une_cle(etats):
    """Deux conteneurs qui se chevauchent écrivent dans le désordre : la plus tardive reste, et avance encore ensuite."""
    a, b, cle = Plafond(etats=etats), Plafond(etats=etats), {"id": "k1", "par_jour": None}
    a.compter(MOI, "visiteur", JOUR + 10, cle=cle)
    un_tour(b, MOI, maintenant=JOUR + 20, cle=cle)
    a.ecrire()
    assert etats.lire("", "plafond:cle:k1") == {"jour": "2027-01-15", "n": 2, "vu": JOUR + 20}
    un_tour(a, MOI, maintenant=JOUR + 30, cle=cle)
    assert etats.lire("", "plafond:cle:k1")["vu"] == JOUR + 30


def test_la_base_deja_au_lendemain(etats):
    """Un autre conteneur, à l'horloge en avance, y a compté le lendemain : la mémoire compte seule les tours de ce jour, pour la
    personne, la clé, l'API et le client, et la base garde ses lignes. Passé minuit, elles comptent ensemble."""
    cle, lignes = {"id": "k1", "par_jour": None}, [(MOI, "tours_jour"), ("", "plafond:cle:k1"), ("", "plafond:api"), ("", CLIENT)]
    p, minuit = Plafond(par_personne=3, etats=etats), JOUR + 86400
    un_tour(Plafond(etats=etats), MOI, maintenant=minuit, cle=cle)
    avant = [etats.lire(*ligne) for ligne in lignes]
    p.charger(JOUR)
    for ensemble, n in ((1, 1), (2, 3)):  # un tour, puis deux d'une même écriture
        for _ in range(ensemble):
            assert p.libre(MOI, "visiteur", JOUR) is None
            p.compter(MOI, "visiteur", JOUR, cle=cle)
        p.ecrire()
        assert [p._compte(*ligne) for ligne in lignes] == [n] * 4 and not p._a_garder
    assert p.libre(MOI, "visiteur", JOUR) == "personne"
    p.compter(MOI, "visiteur", JOUR, cle=cle)
    assert p.libre(MOI, "visiteur", minuit) is None
    p.ecrire()  # un tour d'avant minuit, gardé après : à aucun compte du lendemain
    assert [p._compte(*ligne) for ligne in lignes] == [0] * 4 and [etats.lire(*ligne) for ligne in lignes] == avant
    un_tour(p, MOI, maintenant=minuit, cle=cle)
    assert [p._compte(*ligne) for ligne in lignes] == [etats.lire(*ligne)["n"] for ligne in lignes] == [2] * 4


def test_un_seul_fil_attend_pour_ecrire(etats, monkeypatch):
    """La base ne répond pas : un fil écrit, un second attend, les autres rendent la main ; le second écrit leurs tours."""
    p, ouvertes = Plafond(etats=etats), []
    finie, suite = arreter(monkeypatch, etats, "ensemble")
    arretee = etats.ensemble
    monkeypatch.setattr(etats, "ensemble", lambda *a, **k: ouvertes.append(a) or arretee(*a, **k))
    with ThreadPoolExecutor(8) as fils:
        p.compter(MOI, "visiteur", JOUR)
        premier = fils.submit(p.ecrire)
        assert finie.wait(10)
        suivants = []
        for _ in range(7):
            p.compter(MOI, "visiteur", JOUR)
            suivants.append(fils.submit(p.ecrire))
        fin = time.monotonic() + 10
        while sum(f.done() for f in suivants) < 6 and time.monotonic() < fin:
            time.sleep(0.01)
        rendus = sum(f.done() for f in suivants)
        suite.set()
        for f in (premier, *suivants):
            f.result(10)
    assert rendus == 6 and len(ouvertes) == 2 and etats.lire(MOI, "tours_jour")["n"] == 8


@pytest.mark.parametrize("en_vol", ["écriture", "lecture", "purge"])
def test_une_personne_effacee_ne_revient_pas_d_un_fil_en_vol(etats, monkeypatch, en_vol):
    """Un fil tient encore la personne quand son effacement arrive ; la purge, elle, échoue."""
    hier = {"jour": "2027-01-14", "n": 1}
    for personne in (MOI, AUTRE):
        etats.ecrire(personne, "tours_jour", hier if en_vol == "purge" else {"jour": "2027-01-15", "n": 3})
    p = Plafond(etats=etats)
    p.charger(JOUR)
    if en_vol == "écriture":
        p.compter(MOI, "visiteur", JOUR)
    finie, suite = arreter(monkeypatch, etats, "par_prefixe" if en_vol == "lecture" else "ensemble")

    def refusee():
        arretee = etats.ensemble

        @contextlib.contextmanager
        def ensemble(*a, **k):
            with arretee(*a, **k) as e:
                yield e
            raise OSError("base muette")

        with monkeypatch.context() as m, pytest.raises(OSError):
            m.setattr(etats, "ensemble", ensemble)
            p.purger(JOUR)

    faire = {"écriture": p.ecrire, "lecture": lambda: p.charger(JOUR), "purge": refusee}
    with ThreadPoolExecutor(2) as fils:
        fini = [fils.submit(faire[en_vol])]
        assert finie.wait(10)
        fini.append(fils.submit(p.effacer, MOI, lambda: etats.ecrire(MOI, "tours_jour", None) or "effacée"))
        wait(fini[1:], timeout=0.3)
        suite.set()
        assert [f.result(10) for f in fini] == [None, "effacée"]
    assert etats.lire(MOI, "tours_jour") is None and MOI not in repr(vars(p)) and AUTRE in repr(vars(p))


def test_aucune_ecriture_entre_l_effacement_et_l_oubli(etats):
    """Un tour qu'elle a fait avant n'est pas encore dans la base : l'écriture lancée par une autre ne l'y met pas."""
    p, effacee, suite = Plafond(etats=etats), threading.Event(), threading.Event()

    def de_la_base():
        etats.ecrire(MOI, "tours_jour", None)
        effacee.set()
        suite.wait(20)

    p.compter(MOI, "visiteur", JOUR)
    with ThreadPoolExecutor(2) as fils:
        fini = [fils.submit(p.effacer, MOI, de_la_base)]
        assert effacee.wait(10)
        p.compter(TIERS, "visiteur", JOUR)
        fini.append(fils.submit(p.ecrire))
        wait(fini[1:], timeout=0.3)
        suite.set()
        for f in fini:
            f.result(10)
    assert etats.lire(MOI, "tours_jour") is None and comptes(p) == (0, 1, 2) and etats.lire("", CLIENT)["n"] == 2


@pytest.mark.parametrize("refus_compris", [False, True])
def test_un_effacement_refuse(etats, refus_compris):
    """La ligne est restée dans la base : la mémoire la connaît encore, ou l'oublie à la demande et la retrouve au tour suivant."""
    p = Plafond(etats=etats)
    un_tour(p, MOI, maintenant=JOUR)
    assert donne(p, p.prevenir(MOI, "plafond"))

    def muette():
        raise OSError("base muette")

    with pytest.raises(OSError):
        p.effacer(MOI, muette, refus_compris)
    assert comptes(p) == (0 if refus_compris else 1, 0, 1) and (p.prevenir(MOI, "plafond") is None) != refus_compris
    un_tour(p, MOI, maintenant=JOUR)
    assert comptes(p) == (2, 0, 2) and etats.lire(MOI, "tours_jour")["n"] == 2


def test_une_plaquette_piegee_est_refusee():
    """Relecture du 16.11.2026 (I6) : une image de PDF qui se décompresse en centaines de Mo est refusée sans remplir la
    mémoire (pypdf s'arrête à 75 Mo décompressés) ; une image qui annonce plus de pixels qu'un conteneur n'en décode
    n'est même pas lue. Chacune est comptée, et la plaquette donne ses autres photos."""
    import zlib

    from packs.immobilier import photos_pdf
    from plaquettes import Pdf, jpeg, photo

    p = Pdf()
    bonne = p.jpeg(jpeg(photo(1, 600, 400)), 600, 400)
    bombe = p.image("/Width 1000 /Height 1000 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode",
                    zlib.compress(b"\0" * 100_000_000, 9))
    geante = p.image("/Width 20000 /Height 20000 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode",
                     zlib.compress(b"\0" * 1000))
    p.page([bonne, bombe, geante])
    plaquette = photos_pdf.Plaquette(p.octets())
    assert [x.cle for x in plaquette.inventaire.photos] == [f"o{bonne}", f"o{bombe}"]
    assert plaquette.inventaire.perdues == {"trop_grande": 1}
    with pytest.raises(ValueError, match="trop_grande"):
        plaquette.octets(f"o{bombe}")
    assert plaquette.octets(f"o{bonne}").startswith(b"\xff\xd8")
