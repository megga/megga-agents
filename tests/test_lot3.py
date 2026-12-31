import asyncio
import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event

from noyau import config as configuration
from noyau import stockage
from noyau.agent import construire
from noyau.app import creer
from noyau.garde import MASQUE, SUSPENDU, TROP, TROP_JOUR, Debit, Plafond, masquer_secrets
from noyau.rappels import lire_quand, outils
from noyau.tour import Conversations
from noyau.whatsapp import Entrant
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
    p.garder(personne, role, maintenant=maintenant, **options)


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
    for _ in range(2):
        p.garder(MOI, "visiteur", maintenant=minuit - 1)
    assert etats.lire(MOI, "tours_jour") == {"jour": "2027-01-15", "n": 2} and p.libre(MOI, "visiteur", minuit) is None
    un_tour(p, MOI, maintenant=minuit)
    p.garder(MOI, "visiteur", maintenant=minuit - 1)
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
        p.garder(MOI, "visiteur")

    with ThreadPoolExecutor(8) as fils:
        list(fils.map(tour, (a, b) * 4, timeout=30))
    assert etats.lire(MOI, "tours_jour")["n"] == etats.lire("", "plafond:client")["n"] == 8


def test_un_gestionnaire_ne_compte_que_pour_lui(etats):
    un_tour(Plafond(etats=etats), AUTRE, "gestionnaire")
    un_tour(Plafond(par_role={"gestionnaire": 3}, etats=etats), MOI, "gestionnaire")
    assert etats.lire(AUTRE, "tours_jour") is None and etats.lire(MOI, "tours_jour")["n"] == 1
    assert etats.lire("", "plafond:client") is None


def test_l_ordre_des_plafonds():
    """Deux plafonds atteints ensemble : l'enveloppe, la personne, la clé, l'API, puis le client."""
    cle, libre = {"id": "0123456789ab", "par_jour": 1}, {"id": "0123456789ac", "par_jour": None}
    p = Plafond(par_personne=1, client=1, api=1)
    p.compter("api:site:a", "visiteur", cle=cle)
    assert p.libre("api:site:a", "visiteur", cle=cle) == "personne"
    assert p.libre("api:site:b", "visiteur", cle=cle) == "cle"
    assert p.libre("api:site:b", "visiteur", cle=libre) == "api"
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


@pytest.mark.parametrize("relance", [False, True], ids=["éveillé", "relancé"])
def test_un_avis_en_echec_se_reprend_au_message_suivant(etats, relance):
    """Le premier envoi de la phrase et la première ligne du journal échouent, les suivants passent."""
    lignes, rates = [], ["journal", "envoi"]

    class Refuse(Exp):
        async def texte(self, vers, texte, apercu=False):
            if "envoi" in rates:
                rates.remove("envoi")
                raise RuntimeError("envoi refusé")
            return await super().texte(vers, texte)

    def noter(genre, quantite=1, detail="", quand=None):
        if genre == "plafond" and "journal" in rates:
            rates.remove("journal")
            raise OSError("base muette")
        lignes.append((genre, detail))

    c, exp = None, Refuse()
    for i in range(4):
        if c is None or relance:
            c = Conversations(conf(), Agent(), exp, contacts=Contacts(time.time()), etats=etats, journal=SimpleNamespace(noter=noter), attente=0.01)
            c.plafond.par_personne = 0
            c.plafond.charger()
        asyncio.run(tourner(c, entrant("x", f"w{i}")))
        gardes = (etats.lire(MOI, "tours_jour"), etats.lire("", "plafond:client"))
        assert (gardes == (None, None)) == (i == 0)
    assert rates == [] and [e[2] for e in exp.journal] == [TROP_JOUR] and lignes.count(("plafond", "personne")) == 1


def test_un_envoi_coupe_ne_laisse_pas_d_avis(etats):
    """Le conteneur s'arrête pendant l'envoi : la base ne dit pas la phrase envoyée, et le réveil l'envoie."""
    exp = Exp()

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
        assert etats.lire(MOI, "tours_jour") is None and etats.lire("", "plafond:client")["avis"] == ["personne"]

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
def test_un_avis_ne_vaut_qu_une_fois_donne(etats, personne):
    """Pendant qu'un avis part, personne d'autre ne le donne ; en échec, il est de nouveau à donner. Fini après minuit, il
    reste au jour où il a été donné."""
    minuit, ligne = 1_800_057_600.0, "tours_jour" if personne else "plafond:client"
    p = Plafond(etats=etats)

    def demander():
        return p.prevenir(personne, "plafond") if personne else p.signaler("client")

    p.charger(minuit - 1)
    avis = demander()
    assert avis is not None and demander() is None
    p.clore(avis, False)
    p.ecrire()
    assert etats.lire(personne, ligne) is None
    avis = demander()
    assert avis is not None and p.libre(AUTRE, "visiteur", minuit) is None  # minuit passe pendant l'envoi
    p.clore(avis, True)
    p.ecrire()
    assert etats.lire(personne, ligne) == {"jour": "2027-01-15", "n": 0, "avis": ["plafond" if personne else "client"]}
    assert donne(p, demander()) and demander() is None  # celui du lendemain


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
    assert p._personnes == {MOI: 1} and p.prevenir(MOI, "plafond") is p.signaler("personne") is None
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
    """Un tour de 23 h 59 gardé après minuit part au passage suivant ; une ligne récrite le jour même reste ; un passage que la
    base refuse se rejoue."""
    minuit = 1_800_057_600.0
    p = Plafond(etats=etats)
    for personne in (MOI, AUTRE):
        un_tour(p, personne, maintenant=minuit - 1)
    un_tour(p, MOI, maintenant=minuit)

    def muette(*_, **__):
        raise OSError("base muette")

    with monkeypatch.context() as m:
        m.setattr(etats, "ensemble", muette)
        with pytest.raises(OSError):
            p.purger(minuit)
    p.purger(minuit)
    assert etats.par_prefixe("tours_jour") == [(MOI, "tours_jour", {"jour": "2027-01-16", "n": 1})]
    p.garder(AUTRE, "visiteur", maintenant=minuit - 1)
    assert etats.lire(AUTRE, "tours_jour")["jour"] == "2027-01-15"
    p.purger(minuit)
    assert etats.lire(AUTRE, "tours_jour") is None and p._personnes == {MOI: 1} and p._perimes == set()


@pytest.mark.parametrize("compte, purge", [(-1, -1), (0, -1), (-1, 0)], ids=["même jour", "mémoire du lendemain", "mémoire de la veille"])
def test_la_purge_rejoue_la_lecture_que_le_demarrage_a_ratee(etats, monkeypatch, compte, purge):
    """Une fois, sans jamais revenir à un jour passé : le tour compté depuis le démarrage reste, à côté des comptes de la base."""
    minuit, lectures, origine = 1_800_057_600.0, [], etats.par_prefixe
    etats.ecrire(AUTRE, "tours_jour", {"jour": "2027-01-14", "n": 1})
    etats.ecrire(MOI, "tours_jour", {"jour": "2027-01-15", "n": 3})
    p = Plafond(par_personne=3, etats=etats)

    def lire(prefixe):
        lectures.append(prefixe)
        if len(lectures) <= 2:
            raise OSError("base muette")
        return origine(prefixe)

    monkeypatch.setattr(etats, "par_prefixe", lire)
    with pytest.raises(OSError):
        p.charger(minuit - 2)
    p.compter("+41790000002", "visiteur", minuit + compte)
    with pytest.raises(OSError):
        p.purger(minuit + purge)
    p.purger(minuit + purge)
    lues = len(lectures)
    p.purger(minuit + purge)
    assert len(lectures) == lues  # lue : plus jamais relue
    veille = compte == purge
    assert p._jour == ("2027-01-15" if veille else "2027-01-16")
    assert origine("tours_jour") == ([(MOI, "tours_jour", {"jour": "2027-01-15", "n": 3})] if veille else [])
    assert p.libre(MOI, "visiteur", minuit - veille) == ("personne" if veille else None)
    assert p._personnes.get("+41790000002", 0) == (0 if purge > compte else 1)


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
