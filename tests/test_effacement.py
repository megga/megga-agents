"""L'effacement d'une personne et le rejeu du registre (phase 3 de la base chez Cloudflare, docs/base-cloudflare/README.md,
5.9), sur SQLite et sur Postgres."""

import asyncio
import base64
import contextlib
import gc
import json
import sqlite3
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from agno.agent import Agent
from agno.db.base import SessionType
from agno.run.agent import RunOutput
from agno.run.base import RunStatus
from agno.session import AgentSession
from agno.session.summary import SessionSummary
from fastapi.testclient import TestClient
from sqlalchemy import BindParameter, func, select, update
from sqlalchemy.exc import OperationalError

from noyau import app as module_app
from noyau import config as configuration
from noyau import effacement, stockage
from noyau import tour as module_tour
from noyau.garde import Plafond
from noyau.whatsapp import Entrant
from packs.immobilier.reseau import DUREE_ENVOI
from packs.immobilier.visiteurs import EN_COURS, ISSUE, PREPARE
from attente import finir
from test_app import attendre
from test_lot5 import FauxModele
from test_lot7_4 import VISITEUR, FauxExp, message, poster
from test_portabilite import LONGUE, MOTEURS, P1, P2, nouvelle, remplir  # noqa: F401 (fixture)
from test_site_conversation import CLIENT, serveur

CLE = "ab" * 32


def compter(url: str) -> dict[str, int]:
    e = stockage.moteur(url)
    with e.connect() as c:
        return {t.name: c.execute(select(func.count()).select_from(t)).scalar() for t in stockage._tables(e, c).sorted_tables}


def valeurs(url: str) -> set:
    """Toutes les valeurs texte de toutes les tables : une personne effacée ne doit plus y paraître comme valeur entière."""
    e = stockage.moteur(url)
    vues = set()
    with e.connect() as c:
        for t in stockage._tables(e, c).sorted_tables:
            for ligne in c.execute(select(t)):
                vues.update(v for v in ligne if isinstance(v, str))
    return vues


@pytest.mark.parametrize("genre", MOTEURS)
def test_une_personne_effacee_de_toutes_les_tables(nouvelle, genre):
    url = nouvelle(genre)
    remplir(url, atelier=False)
    db = stockage.base_agno(url)
    # Une seconde session d'Agno, « <personne>:<heure> », comme après « oublier » (noyau/autour.py).
    db.upsert_session(AgentSession(session_id=f"{P1}:1700000100", agent_id="agent", user_id=P1, created_at=1700000100))
    db.upsert_run(RunOutput(run_id="run-x", session_id=f"{P1}:1700000100", agent_id="agent", user_id=P1, content="ok",
                            status=RunStatus.completed), session_id=f"{P1}:1700000100", user_id=P1)
    avant = compter(url)
    assert P1 in effacement.personnes(url) and P2 in effacement.personnes(url)
    comptes = effacement.effacer(url, P1)
    apres = compter(url)
    # P1 ne paraît plus nulle part comme valeur ; P2 (qui a ses propres lignes) reste.
    assert P1 not in valeurs(url)
    assert P1 not in effacement.personnes(url) and P2 in effacement.personnes(url)
    for table in ("megga_contacts", "megga_rappels", "megga_etats", "megga_medias", "megga_regles", "megga_veilles", "megga_differes",
                  "agno_sessions", "agno_runs", "agno_memories"):
        assert comptes.get(table), table
    assert apres["agno_sessions"] == avant["agno_sessions"] - 2 and apres["agno_runs"] == 0 and apres["agno_memories"] == 0
    # Son numéro dans les lignes d'un autre est vidé, la ligne reste : le blocage, la demande et la question de P2.
    assert apres["megga_bloques"] == avant["megga_bloques"] and apres["megga_demandes"] == avant["megga_demandes"]
    assert apres["megga_fil"] == 2  # les deux messages de P2
    # Rien ne cite de valeur : des noms de tables et des comptes.
    assert all(isinstance(k, str) and isinstance(v, int) for k, v in comptes.items())
    # Effacer une seconde fois ne change rien.
    assert effacement.effacer(url, P1) == {}


@pytest.mark.parametrize("genre", MOTEURS)
def test_le_compte_du_jour_part_avec_la_personne(nouvelle, genre):
    url = nouvelle(genre)
    etats = stockage.Etats(url)
    p = Plafond(par_personne=1, etats=etats)
    for personne in (P1, P2):
        p.compter(personne, "visiteur")
        p.clore(p.prevenir(personne, "plafond"), True)
    p.ecrire()
    # Les comptes de tous ne sont à personne
    assert effacement.personnes(url) == {P1, P2} and effacement.effacer(url, P1) == {"megga_etats": 1}
    assert etats.lire(P1, "tours_jour") is None and etats.lire(P2, "tours_jour")["n"] == 1 and etats.lire("", "plafond:client")["n"] == 2
    p = Plafond(etats=etats)
    p.charger()
    assert p.prevenir(P1, "plafond") and p.prevenir(P2, "plafond") is None  # l'avis donné est parti avec elle


def test_apres_l_effacement_la_memoire_ne_garde_pas_le_compte(tmp_path, monkeypatch):
    """La base n'a pas pris le tour de la personne : une fois effacée, elle n'y revient pas avec le tour d'une autre, écrit pendant
    l'effacement ou après. Ni son avis ni sa ligne d'un jour passé ne restent non plus en mémoire."""
    app, _, _, url = serveur(tmp_path)
    p, etats, origine = app.state.conversations.plafond, stockage.Etats(url), effacement.effacer

    def effacer_pendant_une_ecriture(*a):
        rendu = origine(*a)
        ecriture = threading.Thread(target=p.ecrire)
        ecriture.start()
        ecriture.join(0.3)
        return rendu

    def muette(*_, **__):
        raise OSError("base muette")

    p.compter(CLIENT, "visiteur")
    with monkeypatch.context() as m:
        m.setattr(p.etats, "ensemble", muette)
        with pytest.raises(OSError):
            p.ecrire()
    p.clore(p.prevenir(CLIENT, "plafond"), True)
    p.clore(p.prevenir(CLIENT, "enveloppe"), False)
    for personne in (CLIENT, P1):
        etats.ecrire(personne, "tours_jour", {"jour": "2026-01-01", "n": 1})
    monkeypatch.setattr(effacement, "effacer", effacer_pendant_une_ecriture)
    with TestClient(app) as t:
        assert p._perimes == {CLIENT, P1} and p.prevenir(CLIENT, "plafond") is p.prevenir(CLIENT, "enveloppe") is None
        assert "tables" in t.post("/interne/effacer", headers={"x-megga-interne": "interne"}, json={"personne": CLIENT}).json()
        p.compter(P2, "visiteur")
        p.ecrire()
    assert etats.lire(CLIENT, "tours_jour") is None and etats.lire(P2, "tours_jour")["n"] == 1
    assert p._compte(CLIENT, "tours_jour") == 0 and p._perimes == {P1}
    assert p.prevenir(CLIENT, "plafond") is not None and p.prevenir(CLIENT, "enveloppe") is not None
    p.compter(CLIENT, "visiteur")  # elle revient : son compte part d'un
    assert p._compte(CLIENT, "tours_jour") == 1


PASSAGE = 12345.0


def a_la_demande(monkeypatch) -> threading.Event:
    """Un seul passage après le premier, qui part quand l'essai le dit."""
    partir, sleep = threading.Event(), asyncio.sleep

    async def dormir(delai, *a):
        while delai == PASSAGE and not partir.is_set():
            await sleep(0.005)
        if delai != PASSAGE:
            await sleep(delai, *a)

    monkeypatch.setattr(module_app, "EFFACEMENT_REPASSE_S", (PASSAGE,))
    monkeypatch.setattr(asyncio, "sleep", dormir)
    return partir


def effacer(t, personne) -> None:
    assert "tables" in t.post("/interne/effacer", headers={"x-megga-interne": "interne"}, json={"personne": personne}).json()


def jusqu_a(condition, delai: float = 10.0) -> bool:
    fin = time.monotonic() + delai
    while not condition() and time.monotonic() < fin:
        time.sleep(0.005)
    return condition()


def porteurs(app, *marques) -> set[str]:
    """Les champs de la mémoire du noyau, hors de sa configuration, où paraît l'une de ces marques."""
    c = app.state.conversations
    objets = {"": c, "debit.": c.debit, "plafond.": c.plafond, "personnes.": app.state.personnes}
    champs = {o + nom: v for o, x in objets.items() for nom, v in vars(x).items() if nom != "gestionnaires"}
    return {nom for nom, v in champs.items() if isinstance(v, (dict, set, list)) and any(m in repr(v) for m in marques)}


def test_rien_de_la_personne_ne_reste_en_memoire(tmp_path, monkeypatch):
    """Ni son numéro, ni son prénom, ni ses mots, après l'effacement et après le passage suivant, quand elle a réécrit entre les
    deux ; ce que la mémoire tient d'une autre reste, et un tour du panneau qui tourne encore."""
    partir = a_la_demande(monkeypatch)
    app, _, _, _ = serveur(tmp_path)
    c, tours, debut = app.state.conversations, app.state.tours_du_panneau, set(module_app.EN_FOND)
    a_la_main = (c._annonces, c._offres, c._depuis_reaction, app.state.personnes._refuses, c.debit._prevenu)
    du_tour = {"_roles", "_profils", "_entendus", "_sessions", "debit._tours", "plafond._comptes"}
    with TestClient(app) as t:
        for i in range(2):
            poster(t, message(VISITEUR, "Une villa couleur bleuet", f"w{i}"))
            t.portal.call(attendre(app))
            for d in a_la_main:
                d.update({VISITEUR: time.monotonic(), P1: time.monotonic()})
            for ident, qui, fini in (("fini", VISITEUR, time.monotonic()), ("en cours", VISITEUR, None), ("autre", P1, time.monotonic())):
                tours[ident] = {"personne": qui, "tache": None, "t": None, "fini": fini, "reponse": None}
            assert du_tour <= porteurs(app, VISITEUR)
            assert "_profils" in porteurs(app, "anna keller") and "_entendus" in porteurs(app, "bleuet")
            if i == 0:
                effacer(t, VISITEUR)
            else:
                partir.set()
                assert jusqu_a(lambda: module_app.EN_FOND <= debut)
            assert porteurs(app, VISITEUR, "anna keller", "bleuet") == set() and set(tours) == {"en cours", "autre"}
            assert all(set(d) == {P1} for d in a_la_main)


def test_le_passage_suivant_garde_ce_qu_un_gestionnaire_a_pose(tmp_path, monkeypatch):
    """Bloquée, inscrite parmi les partenaires puis effacée, elle ne l'est plus ; bloquée et inscrite de nouveau avant le passage suivant,
    elle le reste. Le premier passage efface la règle à son nom, qu'elle ait écrit depuis la demande ou non ; elle réécrit sous le nom
    d'un autre, et la règle qui le nomme reste."""
    partir = a_la_demande(monkeypatch)
    app, _, _, url = serveur(tmp_path)
    bloques, partenaires, regles, debut = stockage.Bloques(url), stockage.Partenaires(url), stockage.Regles(url), set(module_app.EN_FOND)
    bloques.bloquer(VISITEUR, P1)
    partenaires.inscrire(VISITEUR, "Agence du Lac", P1)
    stockage.Fil(url).noter(VISITEUR, "recu", "texte", "Bonjour", quand=time.time() - 3600)
    stockage.Contacts(url).noter(VISITEUR, time.time() + 60, "Jeanne Dupont")
    regles.apprendre(P1, "Ne pas la rappeler", "personne", "Jeanne Dupont")
    regles.apprendre(P1, "Toujours le vouvoyer", "personne", "Anna Keller")
    with TestClient(app) as t:
        effacer(t, VISITEUR)
        assert not bloques.bloque(VISITEUR) and not partenaires.inscrit(VISITEUR) and "Ne pas la rappeler" not in valeurs(url)
        poster(t, {**message(VISITEUR, "Une villa couleur bleuet", "w1"), "timestamp": str(int(time.time()) + 1)})
        t.portal.call(attendre(app))
        bloques.bloquer(VISITEUR, P1)
        partenaires.inscrire(VISITEUR, "Agence du Lac", P1)
        partir.set()
        assert jusqu_a(lambda: module_app.EN_FOND <= debut)
    assert bloques.bloque(VISITEUR) and partenaires.inscrit(VISITEUR) and "Toujours le vouvoyer" in valeurs(url)
    assert not any("bleuet" in v for v in valeurs(url)) and stockage.Contacts(url).dernier(VISITEUR) is None


def test_un_blocage_pose_pendant_l_attente_du_premier_passage_reste(tmp_path, monkeypatch):
    """L'effacement attend la fin d'un tour de la personne ; un gestionnaire la bloque et l'inscrit pendant ce temps."""
    monkeypatch.setattr(module_app, "EFFACEMENT_REPASSE_S", ())
    app, _, _, url = serveur(tmp_path)
    c, bloques, partenaires = app.state.conversations, stockage.Bloques(url), stockage.Partenaires(url)
    stockage.Fil(url).noter(VISITEUR, "recu", "texte", "Une villa couleur bleuet", quand=time.time() - 3600)
    fini = threading.Event()

    async def tenir():
        async with c._a_son_tour(VISITEUR):
            while not fini.is_set():
                await asyncio.sleep(0.005)

    with TestClient(app) as t, ThreadPoolExecutor(1) as fils:
        tour = t.portal.start_task_soon(tenir)
        assert jusqu_a(lambda: VISITEUR in c._verrous and c._verrous[VISITEUR][0].locked())
        demande = fils.submit(effacer, t, VISITEUR)
        assert jusqu_a(lambda: c._verrous[VISITEUR][1] == 2)
        bloques.bloquer(VISITEUR, P1)
        partenaires.inscrire(VISITEUR, "Agence du Lac", P1)
        fini.set()
        tour.result(10)
        demande.result(10)
    assert bloques.bloque(VISITEUR) and partenaires.inscrit(VISITEUR) and not any("bleuet" in v for v in valeurs(url))


def test_les_effacements_passent_un_par_un(tmp_path, monkeypatch):
    """Un fil au plus attend la base, quel que soit leur nombre."""
    monkeypatch.setattr(module_app, "EFFACEMENT_REPASSE_S", ())
    app, _, _, _ = serveur(tmp_path)
    p, en_cours, vus = app.state.conversations.plafond, [], []
    origine = p.effacer

    def compter_les_fils(*a):
        en_cours.append(a)
        vus.append(len(en_cours))
        time.sleep(0.05)
        en_cours.remove(a)
        return origine(*a)

    monkeypatch.setattr(p, "effacer", compter_les_fils)
    with TestClient(app) as t, ThreadPoolExecutor(4) as fils:
        list(fils.map(lambda personne: effacer(t, personne), (P1, P2, P1, CLIENT)))
    assert vus == [1] * 4


def test_un_passage_attend_la_fin_du_tour(tmp_path, monkeypatch):
    partir, en_route, suite, effaces = a_la_demande(monkeypatch), threading.Event(), threading.Event(), []
    app, agents, _, url = serveur(tmp_path)
    c, debut, origine, repondre = app.state.conversations, set(module_app.EN_FOND), effacement.effacer, agents["visiteur"].arun

    async def lent(*a, **k):
        en_route.set()
        await asyncio.to_thread(suite.wait, 10)
        return await repondre(*a, **k)

    monkeypatch.setattr(agents["visiteur"], "arun", lent)
    monkeypatch.setattr(effacement, "effacer", lambda *a: effaces.append(a) or origine(*a))
    with TestClient(app) as t:
        effacer(t, VISITEUR)
        poster(t, message(VISITEUR, "Une villa à Cologny", "w1"))
        assert en_route.wait(10)
        partir.set()
        jusqu_a(lambda: len(effaces) > 1 or c._verrous[VISITEUR][1] > 1)  # le passage est arrivé
        pendant = len(effaces), VISITEUR in valeurs(url)
        suite.set()
        t.portal.call(attendre(app))
        assert jusqu_a(lambda: module_app.EN_FOND <= debut)
    assert pendant == (1, True) and len(effaces) == 2 and porteurs(app, VISITEUR) == set()


def test_une_personne_qui_reecrit_pendant_un_passage(tmp_path, monkeypatch):
    """Son message arrive quand ses lignes viennent de partir : la base et la mémoire comptent le même tour."""
    partir, effaces, origine = a_la_demande(monkeypatch), [], effacement.effacer
    app, _, _, url = serveur(tmp_path)
    p, etats, debut = app.state.conversations.plafond, stockage.Etats(url), set(module_app.EN_FOND)

    def puis_elle_ecrit(*a):
        rendu = origine(*a)
        effaces.append(a)
        if len(effaces) == 2:
            poster(t, message(VISITEUR, "Une villa à Cologny", "w1"))
            jusqu_a(lambda: etats.lire(VISITEUR, "tours_jour"), 0.5)
        return rendu

    monkeypatch.setattr(effacement, "effacer", puis_elle_ecrit)
    with TestClient(app) as t:
        effacer(t, VISITEUR)
        partir.set()
        assert jusqu_a(lambda: module_app.EN_FOND <= debut)
        t.portal.call(attendre(app))
    assert etats.lire(VISITEUR, "tours_jour")["n"] == p._compte(VISITEUR, "tours_jour") == 1


@pytest.mark.parametrize("refuses, refus, genre", [
    (1, lambda personne: OperationalError("DELETE", {"personne": personne}, sqlite3.DatabaseError(f"verrou {personne}")),
     "OperationalError (DatabaseError)"),
    (4, KeyError, "KeyError")], ids=["une fois", "quatre fois"])
def test_un_passage_refuse_se_rejoue(tmp_path, monkeypatch, caplog, refuses, refus, genre):
    """La base refuse les passages d'après, elle a réécrit entre-temps : le premier vide la mémoire, sauf le compte du jour, et laisse
    la suite au second, qui se rejoue jusqu'à la réussite. Une ligne par refus au journal du conteneur, avec le genre de l'erreur, sans
    la personne."""
    app, _, _, url = serveur(tmp_path)
    debut, origine, partir, essais, delais, sleep = set(module_app.EN_FOND), effacement.effacer, threading.Event(), [], [], asyncio.sleep
    entre_les_deux = []

    def refuser(*a):
        essais.append(a)
        if 1 < len(essais) <= 1 + refuses:
            raise refus(a[1])
        return origine(*a)

    async def dormir(delai, *a):
        if delai not in (PASSAGE, PASSAGE + 1, 0.001, 0.002):
            return await sleep(delai, *a)
        while delai >= PASSAGE and (not partir.is_set() or delai > PASSAGE and len(module_app.EN_FOND - debut) > 1):
            await sleep(0.005)
        delais.append(delai)
        if delai > PASSAGE:
            entre_les_deux.append(porteurs(app, VISITEUR, "anna keller", "bleuet"))

    monkeypatch.setattr(module_app, "EFFACEMENT_REPASSE_S", (PASSAGE, PASSAGE + 1))
    monkeypatch.setattr(module_tour, "REPRISES_S", (0.001, 0.002))
    monkeypatch.setattr(asyncio, "sleep", dormir)
    monkeypatch.setattr(effacement, "effacer", refuser)
    with TestClient(app) as t:
        effacer(t, VISITEUR)
        poster(t, message(VISITEUR, "Une villa couleur bleuet", "w1"))
        t.portal.call(attendre(app))
        assert VISITEUR in valeurs(url)
        partir.set()
        assert jusqu_a(lambda: module_app.EN_FOND <= debut and not app.state.conversations.reprises)
    assert delais == [PASSAGE, PASSAGE + 1, 0.001, 0.002, 0.002][:refuses + 1] and len(essais) == max(3, refuses + 2)
    assert VISITEUR not in valeurs(url) and porteurs(app, VISITEUR, "anna keller", "bleuet") == set()
    dites = [r.getMessage() for r in caplog.records if r.name == "megga" and "effacement" in r.getMessage()]
    assert dites == [f"passage d'effacement refusé : {genre}"] * refuses and VISITEUR not in caplog.text
    assert entre_les_deux == [{"plafond._comptes"}]


def test_un_premier_passage_refuse_garde_le_compte(tmp_path, monkeypatch):
    """La demande échoue : ses lignes restent, son compte du jour aussi, dans la base et en mémoire."""
    app, _, _, url = serveur(tmp_path)

    def muette(*_):
        raise OSError("base muette")

    monkeypatch.setattr(effacement, "effacer", muette)
    with TestClient(app, raise_server_exceptions=False) as t:
        poster(t, message(VISITEUR, "Une villa couleur bleuet", "w1"))
        t.portal.call(attendre(app))
        assert t.post("/interne/effacer", headers={"x-megga-interne": "interne"}, json={"personne": VISITEUR}).status_code == 500
        assert porteurs(app, VISITEUR, "anna keller", "bleuet") == {"plafond._comptes"} and VISITEUR in valeurs(url)


@pytest.mark.parametrize("revient", [True, False], ids=["revient", "ne revient pas"])
def test_la_reprise_s_arrete_a_l_heure_de_l_effacement(tmp_path, monkeypatch, revient):
    """La base refuse le dernier passage, la mémoire se vide quand même : ni les mots de la personne ni un tour que la base n'a pas ne
    reviennent avec le tour d'une autre. La reprise, seule à effacer, à son tour et hors de la boucle, efface ses lignes d'avant la fin
    du premier passage (plus la marge du registre) ; ce qu'elle écrit en revenant reste, compté juste, et le blocage qu'un gestionnaire
    pose dès la demande aussi."""
    app, _, _, url = serveur(tmp_path)
    c, etats, bloques, origine, sleep = app.state.conversations, stockage.Etats(url), stockage.Bloques(url), effacement.effacer, asyncio.sleep
    departs, limites, limite = {PASSAGE: threading.Event(), PASSAGE + 1: threading.Event()}, [], 0.0
    fins, en_cours, a_la_fois, autre, tenus = [], [], [], [], []

    async def dormir(delai, *a):
        while delai in departs and not departs[delai].is_set():
            await sleep(0.005)
        if delai not in departs:
            await sleep(delai, *a)

    def dater(url, personne, avant, demande):
        en_cours.append(personne)
        a_la_fois.append(len(en_cours))
        try:
            if personne != VISITEUR:
                return origine(url, personne, avant, demande)
            limites.append(avant)
            if len(limites) == 2:
                raise OSError("base muette")
            if len(limites) == 3:
                tenus.append((c._verrous[VISITEUR][0].locked(), threading.current_thread() is boucle))
                autre.append(threading.Thread(target=effacer, args=(t, CLIENT)))
                autre[0].start()
                time.sleep(0.1)
            rendu = origine(url, personne, avant and limite, demande)
            fins.append(time.time())
            return rendu
        finally:
            en_cours.remove(personne)

    def muette(*_, **__):
        raise OSError("base muette")

    def ecrire(personne, texte, ident, plus_tard=0):
        poster(t, {**message(personne, texte, ident), "timestamp": str(int(time.time()) + plus_tard)})
        t.portal.call(attendre(app))

    def dans_la_base(mot) -> bool:
        return any(mot in v for v in valeurs(url))

    monkeypatch.setattr(module_app, "EFFACEMENT_REPASSE_S", (PASSAGE,))
    monkeypatch.setattr(module_tour, "REPRISES_S", (PASSAGE + 1,))
    monkeypatch.setattr(asyncio, "sleep", dormir)
    monkeypatch.setattr(effacement, "effacer", dater)
    with TestClient(app) as t:
        boucle = t.portal.call(threading.current_thread)
        effacer(t, VISITEUR)
        fins.append(time.time())
        with monkeypatch.context() as m:
            m.setattr(c.plafond.etats, "ensemble", muette)
            ecrire(VISITEUR, "Une villa couleur bleuet", "w1")
        departs[PASSAGE].set()
        assert jusqu_a(lambda: bool(c.reprises))
        assert porteurs(app, VISITEUR, "anna keller", "bleuet") == set() and dans_la_base("bleuet")
        limite = time.time()
        ecrire(VISITEUR if revient else P1, "Un bureau couleur mauve", "w2", 1)
        if revient:
            bloques.bloquer(VISITEUR, P1, fins[0])
        departs[PASSAGE + 1].set()
        assert jusqu_a(lambda: not c.reprises)
        autre[0].join(10)
    assert tenus == [(True, False)] and set(a_la_fois) == {1}
    assert limites[:2] == [None, None] and fins[0] <= limites[2] - effacement.MARGE_S <= fins[1] and len(limites) == 3
    assert dans_la_base("mauve") and not dans_la_base("bleuet") and "_entendus" in porteurs(app, "mauve")
    if revient:
        assert bloques.bloque(VISITEUR) and stockage.Contacts(url).dernier(VISITEUR)
        assert etats.lire(VISITEUR, "tours_jour")["n"] == c.plafond._compte(VISITEUR, "tours_jour") == 1
    else:
        assert not dans_la_base(VISITEUR) and porteurs(app, VISITEUR) == set()


@pytest.fixture
def agno(tmp_path):
    """Un noyau avec un vrai agent d'Agno ; ce que la mémoire garde de ses tours et de ses requêtes, par personne."""
    personne, autre = "+41790007431", "+41790007432"
    url = f"sqlite:///{tmp_path}/a.db"
    agent = Agent(id="exemple", model=FauxModele(), db=stockage.base_agno(url), add_history_to_context=True, telemetry=False)
    conf = {**configuration.lire("clients/exemple.yaml").model_dump(), "historique": {"inactivite": 24}}
    app = module_app.creer({"CLIENT_CONFIG": json.dumps(conf), "DATABASE_URL": url, "META_APP_SECRET": "s",
                            "INTERNE_TOKEN": "interne", "TRACES": "non"}, agent=agent, expediteur=FauxExp(), attente=0.01)

    def gardees(numero) -> set[str]:
        gc.collect()
        objets = gc.get_objects()
        return ({"tours relus"} if any(isinstance(o, RunOutput) and o.user_id == numero for o in objets) else set()) | \
            ({"requêtes"} if any(isinstance(o, BindParameter) and str(o.value).startswith(numero) for o in objets) else set())

    async def ecrire(numero, ident):
        app.state.conversations.recevoir(Entrant(id=ident, de=numero, texte="Bonjour", envoye=time.time(), genre="text"))
        await finir(app.state.taches)

    return app, agent, url, personne, autre, gardees, ecrire


def test_ni_agno_ni_les_requetes_preparees_ne_gardent_la_personne(agno):
    """La base d'Agno garde les tours qu'elle a relus, d'une conversation repartie à neuf aussi ; une requête préparée, les valeurs
    de son premier emploi."""
    app, agent, _, personne, autre, gardees, ecrire = agno
    with TestClient(app) as t:
        for i in range(4):
            for numero in (personne, autre):
                t.portal.call(ecrire, numero, f"{numero}-{i}")
            if i == 1:
                t.portal.call(app.state.conversations.oublier, personne)
        assert len([s for s in agent.db._run_object_cache._per_session if s.startswith(personne)]) == 2
        assert gardees(personne) == {"tours relus", "requêtes"} and "tours relus" in gardees(autre)
        effacer(t, personne)
        assert gardees(personne) == set() and "tours relus" in gardees(autre)


def test_agno_oublie_la_personne_meme_si_la_base_refuse(agno, monkeypatch):
    """Au dernier passage refusé, puis à la reprise, ce qu'elle a écrit entre les deux compris."""
    app, _, url, personne, autre, gardees, ecrire = agno
    departs, passages, origine, sleep = {PASSAGE: threading.Event(), PASSAGE + 1: threading.Event()}, [], effacement.effacer, asyncio.sleep

    async def dormir(delai, *a):
        while delai in departs and not departs[delai].is_set():
            await sleep(0.005)
        if delai not in departs:
            await sleep(delai, *a)

    def refuser(*a):
        passages.append(a)
        if len(passages) == 2:
            raise OSError("base muette")
        return origine(*a)

    monkeypatch.setattr(module_app, "EFFACEMENT_REPASSE_S", (PASSAGE,))
    monkeypatch.setattr(module_tour, "REPRISES_S", (PASSAGE + 1,))
    monkeypatch.setattr(asyncio, "sleep", dormir)
    monkeypatch.setattr(effacement, "effacer", refuser)
    with TestClient(app) as t:
        effacer(t, personne)
        for faits, depart in enumerate(departs.values(), 2):
            for i in range(2):
                for numero in (personne, autre):
                    t.portal.call(ecrire, numero, f"{numero}-{len(passages)}-{i}")
            assert "tours relus" in gardees(personne)
            depart.set()
            assert jusqu_a(lambda: len(passages) == faits and bool(app.state.conversations.reprises) == (faits == 2))
            assert gardees(personne) == set() and "tours relus" in gardees(autre)
    assert personne not in valeurs(url)


def test_une_requete_preparee_pendant_l_oubli(tmp_path, monkeypatch):
    """Un autre fil en ajoute une au moment où elles s'oublient : l'oubli reprend."""
    url = f"sqlite:///{tmp_path}/a.db"
    e = stockage.moteur(url)
    origine, essais = e.clear_compiled_cache, []

    def vider():
        essais.append(1)
        if len(essais) == 1:
            raise RuntimeError("dictionary changed size during iteration")
        origine()

    monkeypatch.setattr(e, "clear_compiled_cache", vider)
    stockage.oublier_en_memoire(url, P1)
    assert len(essais) == 2


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_partenaire_efface_avec_ses_demandes_et_leurs_propositions(nouvelle, genre):
    url = nouvelle(genre)
    remplir(url, atelier=False)
    comptes = effacement.effacer(url, P2)
    assert comptes["megga_demandes"] and comptes["megga_propositions"] and comptes["megga_recherches"] and comptes["megga_questions"]
    apres = compter(url)
    assert apres["megga_demandes"] == apres["megga_propositions"] == apres["megga_recherches"] == apres["megga_questions"] == 0
    assert P2 not in valeurs(url)


def test_un_identifiant_d_api_n_efface_jamais_un_voisin(tmp_path):
    """« _ » et « % » ne sont pas des jokers : l'identifiant est comparé tel quel (substr, jamais LIKE)."""
    url = f"sqlite:///{tmp_path}/b.db"
    stockage.preparer(url)
    db = stockage.base_agno(url)
    for s in ("api:crm:a_b", "api:crm:aXb", "api:crm:a_b:1700000000", "api:crm:aXb:1700000000"):
        db.upsert_session(AgentSession(session_id=s, agent_id="agent", user_id=s.rsplit(":", 1)[0] if s.count(":") == 3 else s,
                                       created_at=1700000000))
    effacement.effacer(url, "api:crm:a_b")
    e = stockage.moteur(url)
    with e.connect() as c:
        t = stockage._tables(e, c).tables["agno_sessions"]
        restantes = {l.session_id for l in c.execute(select(t.c.session_id))}
    assert restantes == {"api:crm:aXb", "api:crm:aXb:1700000000"}


@pytest.mark.parametrize("genre", MOTEURS)
def test_le_registre_rejoue_efface_les_personnes_qui_y_sont_et_elles_seules(nouvelle, genre):
    url = nouvelle(genre)
    remplir(url, atelier=False)
    registre = [effacement.empreinte(CLE, P1), effacement.empreinte(CLE, "+41790009999"), "pas une empreinte"]
    resume = effacement.rejouer(url, CLE, registre)
    assert resume["effacees"] == 1 and resume["lignes"] > 0
    assert P1 not in valeurs(url) and P2 in valeurs(url) and LONGUE in valeurs(url)
    # Rejoué une seconde fois : plus rien à effacer.
    assert effacement.rejouer(url, CLE, registre)["effacees"] == 0
    # Un registre vide ne lit même pas la base.
    assert effacement.rejouer(url, CLE, []) == {"personnes": 0, "effacees": 0, "lignes": 0}


def test_l_empreinte_depend_de_la_cle_et_refuse_une_cle_invalide():
    assert effacement.empreinte(CLE, P1) != effacement.empreinte("cd" * 32, P1)
    assert effacement.empreinte(CLE, P1) == effacement.empreinte(CLE, P1)
    for mauvaise in ("", "ab", "zz" * 32):
        with pytest.raises(ValueError):
            effacement.empreinte(mauvaise, P1)
    with pytest.raises(ValueError):
        effacement.effacer("sqlite:///x.db", "")


def test_le_rejeu_par_la_ligne_de_commande_lit_le_registre_sur_l_entree_standard(tmp_path):
    url = f"sqlite:///{tmp_path}/b.db"
    remplir(url, atelier=False)
    passe, garde = wamid(P2, "A1" * 10), wamid(P2, "B2" * 10)
    assert stockage.Vus(url).nouveau(passe, time.time() - stockage.Vus.GARDE - 60) and stockage.Vus(url).nouveau(garde, time.time() - 86400)
    r = subprocess.run([sys.executable, "-m", "noyau.effacement", "rejouer", url], input=json.dumps({"cle": CLE, "empreintes": [effacement.empreinte(CLE, P1)]}),
                       capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stderr
    sortie = json.loads(r.stdout.strip().splitlines()[-1])
    assert sortie["evt"] == "effacements_rejoues" and sortie["effacees"] == 1
    assert P1 not in r.stdout and P1 not in valeurs(url)
    # À la fin du rejeu au démarrage, les identifiants de messages qui ont passé leur délai de garde s'en vont.
    assert passe not in identifiants(url) and garde in identifiants(url)


@pytest.mark.parametrize("genre", MOTEURS)
def test_le_rejeu_date_garde_ce_qu_une_personne_effacee_ecrit_en_revenant(nouvelle, genre):
    """Relecture de la phase 3 : le rejeu n'efface que les lignes d'avant la demande (plus 5 minutes) ; une personne effacée
    qui revient plus tard garde ce qu'elle a écrit depuis, même après un redémarrage (le registre se rejoue à chacun)."""
    import time

    demande = time.time()  # l'effacement : toutes les lignes que remplit remplir() sont d'avant
    entree = {"e": effacement.empreinte(CLE, P1), "quand": int(demande * 1000)}
    revient = demande + 3600  # P1 revient une heure plus tard (au-delà de la marge de 5 minutes)

    def revenir(url):
        stockage.Fil(url).noter(P1, "recu", "texte", "je reviens", quand=revient)
        stockage.base_agno(url).upsert_session(AgentSession(session_id=f"{P1}:{int(revient)}", agent_id="agent", user_id=P1, created_at=int(revient)))

    url = nouvelle(genre)
    remplir(url, atelier=False)
    effacement.effacer(url, P1)
    revenir(url)
    # Un redémarrage : le registre rejoué ne touche pas ce qu'elle a écrit en revenant.
    assert effacement.rejouer(url, CLE, [entree])["lignes"] == 0
    assert [m["texte"] for m in stockage.Fil(url).messages(P1)] == ["je reviens"] and compter(url)["agno_sessions"] == 1
    # Une base restaurée d'un instant d'avant l'effacement (ses anciennes lignes revenues) : le rejeu daté efface
    # celles-là, et elles seules.
    url2 = nouvelle(genre)
    remplir(url2, atelier=False)
    revenir(url2)
    r = effacement.rejouer(url2, CLE, [entree])
    assert r["effacees"] == 1 and r["lignes"] > 0
    assert [m["texte"] for m in stockage.Fil(url2).messages(P1)] == ["je reviens"]
    e = stockage.moteur(url2)
    with e.connect() as c:
        t = {tb.name: tb for tb in stockage._tables(e, c).sorted_tables}
        assert {l.session_id for l in c.execute(select(t["agno_sessions"].c.session_id).where(t["agno_sessions"].c.user_id == P1))} == {f"{P1}:{int(revient)}"}
        assert c.execute(select(func.count()).select_from(t["agno_memories"]).where(t["agno_memories"].c.user_id == P1)).scalar() == 0


@pytest.mark.parametrize("genre", MOTEURS)
def test_le_rejeu_date_garde_les_tours_d_une_session_continuee(nouvelle, genre):
    """Une session d'Agno ouverte avant l'heure et continuée après : ses tours d'après restent, avec elle, sans ce qu'elle disait des
    premiers. Une session sans tour d'après part."""
    url, demande = nouvelle(genre), int(time.time())
    db, tard = stockage.base_agno(url), demande + 3600
    for session, heures in ((P1, (demande + 60, tard, tard + 60)), (f"{P1}:7", (demande + 60,)), (P2, (demande + 60,))):
        qui = session.split(":")[0]
        db.upsert_session(AgentSession(session_id=session, agent_id="agent", user_id=qui, session_data={"état": "bleuet"},
                                       summary=SessionSummary(summary="Une villa couleur bleuet"), created_at=demande + 60))
        for i, heure in enumerate(heures):
            db.upsert_run(RunOutput(run_id=f"{session}-{i}", session_id=session, agent_id="agent", user_id=qui, content=f"tour {i}",
                                    created_at=heure, status=RunStatus.completed), session_id=session, user_id=qui)
    registre = [{"e": effacement.empreinte(CLE, P1), "quand": demande * 1000}]
    assert effacement.rejouer(url, CLE, registre)["effacees"] == 1

    e = stockage.moteur(url)
    with e.connect() as c:
        t = {tb.name: tb for tb in stockage._tables(e, c).sorted_tables}
        runs, sessions = t["agno_runs"].c, t["agno_sessions"].c
        assert set(c.execute(select(runs.run_id)).scalars()) == {f"{P1}-1", f"{P1}-2", f"{P2}-0"}
        gardees = {l.session_id: l for l in c.execute(select(t["agno_sessions"]))}
        sans_rien = c.execute(select(sessions.session_id).where(sessions.summary.is_(None), sessions.session_data.is_(None)))
        sans_rien = sans_rien.scalars().all()
    assert set(gardees) == {P1, P2} and gardees[P1].created_at == tard and gardees[P2].created_at == demande + 60
    assert sans_rien == [P1]
    relue = db.get_session(P1, session_type=SessionType.AGENT)
    assert [r.content for r in relue.runs] == ["tour 1", "tour 2"]
    assert effacement.rejouer(url, CLE, registre)["lignes"] == 0


@pytest.mark.parametrize("genre", MOTEURS)
def test_le_rejeu_date_garde_ce_qu_un_gestionnaire_a_pose(nouvelle, genre):
    """Un blocage ou une inscription de partenaire posés depuis la demande, dans la marge aussi ; une règle qui nomme un autre, dont la
    personne porte le nom depuis. Ceux d'avant et une règle sur le nom qu'elle avait partent. Un message reçu juste après le premier
    effacement, que Meta date d'une seconde plus tôt, n'y change rien."""
    demande = time.time()
    registre = [{"e": effacement.empreinte(CLE, P1), "quand": int(demande * 1000)}]
    for quand, nom, reste in ((demande - 60, "Jean Dupont", False), (demande + 60, "Marie Curie", True), (demande + 3600, "Marie Curie", True)):
        url = nouvelle(genre)
        bloques, partenaires, regles = stockage.Bloques(url), stockage.Partenaires(url), stockage.Regles(url)
        bloques.bloquer(P1, P2, quand)
        partenaires.inscrire(P1, nom, P2, quand)
        stockage.Contacts(url).noter(P1, quand, nom)
        stockage.Fil(url).noter(P1, "recu", "texte", "Bonjour", quand=demande - 1)
        regles.apprendre(P2, "Toujours la vouvoyer", "personne", nom)
        e = stockage.moteur(url)
        with e.begin() as c:
            c.execute(update(stockage._tables(e, c).tables[regles._t.fullname]).values(cree=demande - 3600))
        effacement.rejouer(url, CLE, registre)
        assert (bloques.bloque(P1), partenaires.inscrit(P1), "Toujours la vouvoyer" in valeurs(url)) == (reste,) * 3


def dater(url: str, table: str, **heure) -> None:
    e = stockage.moteur(url)
    with e.begin() as c:
        t = {tb.name: tb for tb in stockage._tables(e, c).sorted_tables}
        c.execute(update(t[table]).values(**heure))


@pytest.mark.parametrize("retour", [20, 3600], ids=["dans la marge", "une heure après"])
@pytest.mark.parametrize("genre", MOTEURS)
def test_une_demande_refusee_se_rejoue_apres_son_retour(nouvelle, genre, retour):
    """La base a refusé la demande, la personne a réécrit avant le rejeu : la règle à son nom part, et ce que ses états résument d'avant.
    Ce qu'elle a écrit après la marge reste, le blocage et l'inscription reposés par un gestionnaire aussi."""
    url, demande = nouvelle(genre), time.time() - 7200
    bloques, partenaires, contacts = stockage.Bloques(url), stockage.Partenaires(url), stockage.Contacts(url)
    fil, etats, regles = stockage.Fil(url), stockage.Etats(url), stockage.Regles(url)
    fil.noter(P1, "recu", "texte", "Une villa couleur bleuet", quand=demande - 3600)
    contacts.noter(P1, demande - 3600, "Anna Keller")
    bloques.bloquer(P1, P2, demande - 3600)
    partenaires.inscrire(P1, "Agence du Lac", P2, demande - 3600)
    regles.apprendre(P2, "Ne pas la rappeler", "personne", "Anna Keller")
    regles.apprendre(P2, "Toujours le vouvoyer", "personne", "Marie Curie")
    dater(url, "megga_regles", cree=demande - 3600)
    fil.noter(P1, "recu", "texte", "Un bureau couleur mauve", quand=demande + retour)
    contacts.noter(P1, demande + retour, "Anna Keller")
    etats.ecrire(P1, "fil", {"texte": "Cherche une villa couleur bleuet", "quand": time.time(), "jusqua": demande + retour})
    assert not bloques.bloquer(P1, P2) and not partenaires.inscrire(P1, "Agence du Lac", P2)
    registre = [{"e": effacement.empreinte(CLE, P1), "quand": int(demande * 1000)}]
    assert effacement.rejouer(url, CLE, registre)["effacees"] == 1
    vues = valeurs(url)
    assert not {"Ne pas la rappeler", "anna keller"} & vues and "Toujours le vouvoyer" in vues and not any("bleuet" in v for v in vues)
    assert any("mauve" in v for v in vues) == (retour > effacement.MARGE_S) and bloques.bloque(P1) and partenaires.inscrit(P1)
    # Le rejeu suivant ne trouve plus rien d'avant la demande : ce que ses états gardent depuis reste.
    etats.ecrire(P1, "fil", {"texte": "Cherche un bureau couleur mauve", "quand": time.time(), "jusqua": time.time()})
    assert effacement.rejouer(url, CLE, registre)["lignes"] == 0 and etats.lire(P1, "fil")


@pytest.mark.parametrize("genre", MOTEURS)
def test_l_heure_d_un_blocage_repose_avance_sans_reculer(nouvelle, genre):
    url, t = nouvelle(genre), time.time()
    bloques, partenaires = stockage.Bloques(url), stockage.Partenaires(url)
    for quand, garde in ((t - 60, t - 60), (t, t), (t - 3600, t)):
        bloques.bloquer(P1, P2, quand, "Marc")
        partenaires.inscrire(P1, "Marc", P2, quand)
        assert bloques.lister()[0]["quand"] == partenaires.lire(P1)["ajoute"] == pytest.approx(garde, abs=1e-3)


COURTIER, AUTRE_COURTIER = "+41790000051", "+41790000052"


def du_formulaire(nom: str, telephone: str, quand: float) -> dict:
    return {"nom": nom, "email": f"{nom}@exemple.ch", "telephone": telephone, "langue": "fr", "bien": "", "quand": quand}


@pytest.mark.parametrize("genre", MOTEURS)
def test_les_notes_d_un_courtier_oublient_le_visiteur_efface(nouvelle, genre):
    """Ses contacts récents, les demandes du formulaire du site et la réponse qui attend son oui : ceux de la personne partent, ceux
    d'une autre restent. Au rejeu, ceux d'après la demande restent aussi."""
    url, t = nouvelle(genre), time.time()
    etats = stockage.Etats(url)
    contact = {"personne": P1, "nom": "Anna Essai", "profil": "acheteur", "quand": t}
    reponse = {"action": "répondre à un visiteur", "slug": "envoi-visiteur-1", "envoi": {"vers": P1, "nom": "Anna Essai", "message": "Oui."},
               "tour": "g1", "quand": t}
    regle = {"action": "régler les envois à un partenaire", "slug": "envoi-regle-1", "regle": {"personne": P1, "nom": "Anna Essai"}, "quand": t}

    def remplir_les_notes():
        etats.ecrire(COURTIER, "contacts_visiteurs", [contact, {**contact, "personne": P2, "nom": "Paul"}])
        etats.ecrire(COURTIER, "demandes_site", [du_formulaire("Anna", P1, t), du_formulaire("Paul", "", t)])
        etats.ecrire(COURTIER, "a_confirmer", reponse)
        etats.ecrire(AUTRE_COURTIER, "a_confirmer", regle)

    remplir_les_notes()
    etats.ecrire(P2, "a_confirmer", {"action": "supprimer", "slug": "villa", "quand": t})
    assert effacement.effacer(url, P1) == {"megga_etats": 4}
    assert P1 not in effacement.personnes(url) and not any(P1 in v or "Anna" in v for v in valeurs(url))
    assert [c["nom"] for c in etats.lire(COURTIER, "contacts_visiteurs")] == [d["nom"] for d in etats.lire(COURTIER, "demandes_site")] == ["Paul"]
    assert etats.lire(P2, "a_confirmer")
    remplir_les_notes()
    registre = [{"e": effacement.empreinte(CLE, P1), "quand": int((t - 3600) * 1000)}]
    assert effacement.rejouer(url, CLE, registre)["lignes"] == 0
    assert effacement.rejouer(url, CLE, [{**registre[0], "quand": int(t * 1000)}])["lignes"] == 4


@pytest.mark.parametrize("cle, element", [
    ("contacts_visiteurs", {"personne": P1}), ("demandes_site", {"telephone": P1}),
    ("a_confirmer", {"envoi": {"vers": P1}}), ("a_confirmer", {"regle": {"personne": P1}})])
def test_le_rejeu_trouve_la_personne_dans_les_notes_d_un_courtier(tmp_path, cle, element):
    """Elle n'a plus que cette trace dans la base."""
    url = f"sqlite:///{tmp_path}/n.db"
    etats = stockage.Etats(url)
    etats.ecrire(COURTIER, cle, [{**element, "quand": time.time() - 60}])
    registre = [{"e": effacement.empreinte(CLE, P1), "quand": int(time.time() * 1000)}]
    assert effacement.rejouer(url, CLE, registre)["effacees"] == 1 and etats.lire(COURTIER, cle) is None


@pytest.mark.parametrize("ecrit, personne, connu", [
    ("+41 79 123 45 67", "+41791234567", True), ("079 123 45 67", "+41791234567", True), ("0041 79 123 45 67", "+41791234567", True),
    ("+41 (0)79 123 45 67", "+41791234567", True), ("06 12 34 56 78", "+33612345678", False), ("(669) 323-1234", "+16693231234", False),
    ("93 15 00 00", "+37793150000", False), ("02 123 45 67", "+3221234567", False), ("079 123 45 68", "+41791234567", None), ("1234567", "+41791234567", None), ("", "+41791234567", None),
    ("079 123 45 67", "api:logiciel:791234567", None)])
def test_un_numero_tape_dans_le_formulaire_se_reconnait(tmp_path, ecrit, personne, connu):
    """`connu` : le numéro se lit aussi sans autre trace de la personne ; None, il n'est pas le sien."""
    url = f"sqlite:///{tmp_path}/n.db"
    etats = stockage.Etats(url)
    etats.ecrire(COURTIER, "demandes_site", [du_formulaire("Anna", ecrit, time.time())])
    assert (personne in effacement.personnes(url)) is bool(connu)
    assert effacement.effacer(url, personne) == ({} if connu is None else {"megga_etats": 1})
    assert (etats.lire(COURTIER, "demandes_site") is None) is (connu is not None)


def un_envoi(vers: str, quand: float) -> dict:
    return {"numero": vers, "nom": "Anna Essai", "texte": "Bonjour.", "quand": quand}


@pytest.mark.parametrize("genre", MOTEURS)
def test_l_envoi_prepare_part_avec_sa_destinataire(nouvelle, genre):
    """L'état d'un courtier garde l'envoi préparé jusqu'à 30 jours, ceux en route, et la dernière issue sept jours : ceux de la
    personne effacée en partent, ceux d'une autre restent."""
    url = nouvelle(genre)
    etats, t = stockage.Etats(url), time.time()
    etats.ecrire(COURTIER, PREPARE, un_envoi(P1, t))
    etats.ecrire(COURTIER, EN_COURS, [un_envoi(P2, t), un_envoi(P1, t)])
    etats.ecrire(COURTIER, ISSUE, un_envoi(P1, t))
    etats.ecrire(AUTRE_COURTIER, PREPARE, un_envoi(P2, t))
    etats.ecrire(AUTRE_COURTIER, ISSUE, un_envoi(P2, t))
    assert {P1, P2} <= effacement.personnes(url)
    assert effacement.effacer(url, P1) == {"megga_etats": 3}
    assert P1 not in effacement.personnes(url) and not any(P1 in v for v in valeurs(url))
    assert etats.lire(COURTIER, PREPARE) is None and etats.lire(COURTIER, ISSUE) is None
    assert etats.lire(COURTIER, EN_COURS) == [un_envoi(P2, t)]
    assert etats.lire(AUTRE_COURTIER, PREPARE) == etats.lire(AUTRE_COURTIER, ISSUE) == un_envoi(P2, t)


@pytest.mark.parametrize("genre", MOTEURS)
def test_le_rejeu_date_respecte_l_heure_de_l_envoi(nouvelle, genre):
    url = nouvelle(genre)
    etats, demande = stockage.Etats(url), time.time()
    avant, apres = demande - 60, demande + 3600  # au-delà de la marge de 5 minutes
    etats.ecrire(COURTIER, PREPARE, un_envoi(P1, apres))
    etats.ecrire(COURTIER, EN_COURS, [un_envoi(P1, avant), un_envoi(P1, apres)])
    etats.ecrire(COURTIER, ISSUE, un_envoi(P1, avant))
    etats.ecrire(AUTRE_COURTIER, PREPARE, un_envoi(P1, avant))
    r = effacement.rejouer(url, CLE, [{"e": effacement.empreinte(CLE, P1), "quand": int(demande * 1000)}])
    assert r["effacees"] == 1
    assert etats.lire(COURTIER, PREPARE) == un_envoi(P1, apres) and etats.lire(COURTIER, EN_COURS) == [un_envoi(P1, apres)]
    assert etats.lire(COURTIER, ISSUE) is None and etats.lire(AUTRE_COURTIER, PREPARE) is None


def test_l_heure_d_une_nouvelle_demande_et_les_colonnes_d_heure(tmp_path):
    """Seconde relecture de la phase 3 : le rejeu suit l'heure de la dernière demande (ce qu'une personne a écrit entre deux
    demandes part) ; le carnet se date par « note » (l'heure du relevé), pas par la date de l'annonce ; une heure qui n'est
    pas un nombre (agno_traces) ne se compare pas : la ligne est effacée."""
    import sqlite3
    import time

    url = f"sqlite:///{tmp_path}/b.db"
    stockage.preparer(url)
    t0 = time.time()
    stockage.Fil(url).noter(P1, "recu", "texte", "entre deux demandes", quand=t0 + 3600)
    premiere, seconde = {"e": effacement.empreinte(CLE, P1), "quand": int(t0 * 1000)}, {"e": effacement.empreinte(CLE, P1), "quand": int((t0 + 7200) * 1000)}
    assert effacement.rejouer(url, CLE, [premiere])["lignes"] == 0
    assert effacement.rejouer(url, CLE, [seconde])["lignes"] == 1
    # Le carnet : noté avant la demande, une annonce datée d'après ; noté après, une annonce ancienne.
    carnet = stockage.Carnet(url)
    commun = {"nature": "annonce", "lieu": "Genève", "famille": "villa", "devise": "CHF", "prix_m2": 1.0}
    carnet.noter({**commun, "lien": "https://x/1", "date": t0 + 86400, "note": t0 - 60}, par=P2)
    carnet.noter({**commun, "lien": "https://x/2", "date": t0 - 86400 * 30, "note": t0 + 3600}, par=P2)
    effacement.effacer(url, P2, avant=t0 + effacement.MARGE_S)
    with sqlite3.connect(f"{tmp_path}/b.db") as c:
        assert dict(c.execute("SELECT lien, par FROM megga_releves")) == {"https://x/1": "", "https://x/2": P2}
        # Une table d'Agno dont l'heure est un texte : effacée sans limite.
        # preparer crée les vraies tables des traces (noyau/traces.py) ; l'essai les remplace par la plus petite qui garde
        # une heure en texte.
        c.execute("DROP TABLE agno_spans")
        c.execute("DROP TABLE agno_traces")
        c.execute("CREATE TABLE agno_traces (trace_id TEXT PRIMARY KEY, user_id TEXT, created_at TEXT)")
        c.execute("INSERT INTO agno_traces VALUES ('t1', ?, '2099-01-01T00:00:00Z')", (P1,))
    assert effacement.effacer(url, P1, avant=t0).get("agno_traces") == 1


@pytest.mark.parametrize("genre", MOTEURS)
def test_une_regle_qui_nomme_la_personne_part_avec_elle(nouvelle, genre):
    """Troisième relecture de la phase 3 : une règle « pour une personne » la nomme (packs/immobilier/travail.py), jamais
    par son numéro ; elle part quand ce nom est l'un des siens (casse et espaces ignorés), une règle pour un autre reste,
    et le rejeu daté garde une règle apprise après la demande."""
    import time

    url = nouvelle(genre)
    stockage.Contacts(url).noter(P1, 1700000000.0, "Jean Dupont")
    regles = stockage.Regles(url)
    regles.apprendre(P2, "Ne jamais lui proposer plus de deux millions", "personne", "jean  DUPONT")
    regles.apprendre(P2, "Toujours la vouvoyer", "personne", "Marie Curie")
    regles.apprendre(P2, "Écrire court", "partout")
    assert effacement.effacer(url, P1).get("megga_regles") == 1
    restes = valeurs(url)
    assert "Jean Dupont" not in restes and "jean  DUPONT" not in restes and "Ne jamais lui proposer plus de deux millions" not in restes
    assert "Marie Curie" in restes and "Écrire court" in restes
    # Le rejeu daté : une règle apprise après la demande (la personne revenue) reste.
    url2 = nouvelle(genre)
    stockage.Contacts(url2).noter(P1, time.time(), "Jean Dupont")
    stockage.Regles(url2).apprendre(P2, "Lui parler de la villa", "personne", "Jean Dupont")
    assert effacement.effacer(url2, P1, avant=time.time() - 3600).get("megga_regles") is None
    assert "Lui parler de la villa" in valeurs(url2)


# Les identifiants des messages de Meta gardés contre les webhooks renvoyés (megga_vus) portent le numéro de l'expéditeur
# (relecture des phases 1 à 3, mineurs).


def wamid(numero: str, alea: str) -> str:
    """Un identifiant de message comme ceux de Meta : en base64, le numéro de l'expéditeur précédé de sa longueur, puis
    l'aléa tiré par son téléphone."""
    chiffres = numero.lstrip("+").encode()
    octets = b"\x1c\x18" + bytes([len(chiffres)]) + chiffres + b"\x15\x02\x00\x12\x18" + bytes([len(alea)]) + alea.encode() + b"\x00"
    return "wamid." + base64.b64encode(octets).decode()


def porte_le_numero(ident: str, numero: str) -> bool:
    """Le numéro se lit-il dans l'identifiant, une fois son base64 ouvert ? Cherché ici sans le code du noyau."""
    corps = ident.partition(".")[2]
    with contextlib.suppress(ValueError):
        return numero.lstrip("+").encode() in base64.b64decode(corps + "=" * (-len(corps) % 4))
    return False


def identifiants(url: str) -> set[str]:
    """Les identifiants de messages que la base garde (megga_vus)."""
    v = stockage.Vus(url)
    with v._e.connect() as c:
        return {i for (i,) in c.execute(select(v._t.c.id))}


def test_le_numero_se_lit_dans_un_identifiant_de_meta():
    exemple = "wamid.HBgLMTY1MDM4Nzk0MzkVAgASGBQzQTRBNjU5OUFFRTAzODEwMTQ0RgA="  # la forme des exemples de la documentation de Meta
    assert wamid("+16503879439", "3A4A6599AEE03810144F") == exemple
    assert stockage.Vus.numeros(exemple) == {"+16503879439"} and porte_le_numero(exemple, "+16503879439")
    assert stockage.Vus.numeros(wamid(P1, "A1" * 10)) == {P1}
    assert stockage.Vus.numeros(wamid(P1, "A1" * 10)[:40]) == {P1}  # coupé : le numéro est au début
    # Un identifiant qui porterait deux numéros (un groupe et son membre, par exemple) : les deux se lisent.
    deux = "wamid." + base64.b64encode(b"\x1c\x18\x12120363000000000001\x18\x0b41790000001\x15\x02\x00").decode()
    assert stockage.Vus.numeros(deux) == {"+120363000000000001", P1}
    for autre in ("", "wamid.", "wamid.1", "wamid.pendant", "wamid.@@@@", "wamid." + "ab" * 16, "msg-1", stockage.Vus.voile(exemple)):
        assert stockage.Vus.numeros(autre) == set(), autre
    # Le voile ne dit plus rien du numéro, et tient dans la colonne.
    assert not porte_le_numero(stockage.Vus.voile(exemple), "+16503879439") and len(stockage.Vus.voile(exemple)) <= 100


@pytest.mark.parametrize("genre", MOTEURS)
def test_l_effacement_ne_laisse_pas_le_numero_dans_les_identifiants_de_messages(nouvelle, genre):
    """À l'effacement d'une personne : ses identifiants de messages sont voilés (son numéro n'y est plus, un webhook
    renvoyé reste un doublon) ; ceux qui ont passé leur délai de garde s'en vont, les siens comme ceux des autres (la
    purge ordinaire ne passe qu'une insertion sur 200) ; les autres identifiants restent tels quels."""
    url = nouvelle(genre)
    stockage.migrer(url)
    vus = stockage.Vus(url)
    maintenant = time.time()
    recent, ancien, autre, vieux = wamid(P1, "A1" * 10), wamid(P1, "B2" * 10), wamid(P2, "C3" * 10), wamid(P2, "D4" * 10)
    for ident, age in ((recent, 60), (ancien, 2 * 86400), (autre, 60), (vieux, stockage.Vus.GARDE + 60)):
        assert vus.nouveau(ident, maintenant - age)
    assert vus.nouveau(wamid(P1, "F6" * 10), maintenant - stockage.Vus.GARDE - 60)
    comptes = effacement.effacer(url, P1)
    restes = identifiants(url)
    assert not [i for i in restes if porte_le_numero(i, P1)], "le numéro de la personne effacée reste dans megga_vus"
    # Deux voilés (celui de deux jours aussi) ; les deux de plus de trois jours partis ; celui de l'autre personne intact.
    assert comptes == {"megga_vus": 2} and restes == {stockage.Vus.voile(recent), stockage.Vus.voile(ancien), autre}
    assert P1 not in effacement.personnes(url) and P2 in effacement.personnes(url)
    # Le webhook de son dernier message, renvoyé par Meta après l'effacement : toujours un doublon. Un message neuf passe.
    assert not vus.nouveau(recent) and not stockage.Vus(url).nouveau(ancien) and identifiants(url) == restes
    assert not vus.nouveau(autre) and vus.nouveau(wamid(P1, "E5" * 10))
    # Effacée de nouveau (le second passage, une minute après) : son message neuf est voilé à son tour.
    assert effacement.effacer(url, P1) == {"megga_vus": 1} and effacement.effacer(url, P1) == {}


@pytest.mark.parametrize("genre", MOTEURS)
def test_le_rejeu_du_registre_voile_les_identifiants_d_avant_la_demande(nouvelle, genre):
    """Au rejeu (une base restaurée d'avant l'effacement, ou effacée par une image d'avant) : une personne que seuls ses
    identifiants de messages désignent encore est retrouvée par eux ; ceux d'avant la demande sont voilés, ceux des
    messages qu'elle a envoyés en revenant restent. Le rejeu ne dépend pas de l'heure qu'il est : la migration compare
    deux bases après deux rejeux du même registre, et un identifiant qui a passé son délai de garde n'y part pas."""
    url = nouvelle(genre)
    stockage.migrer(url)
    vus = stockage.Vus(url)
    demande = time.time() - 3600
    d_avant, d_apres, autre, vieux = wamid(P1, "A1" * 10), wamid(P1, "B2" * 10), wamid(P2, "C3" * 10), wamid(P2, "D4" * 10)
    for ident, quand in ((d_avant, demande - 600), (d_apres, demande + 1800), (autre, demande - 600), (vieux, demande - stockage.Vus.GARDE)):
        assert vus.nouveau(ident, quand)
    entree = {"e": effacement.empreinte(CLE, P1), "quand": int(demande * 1000)}
    assert effacement.rejouer(url, CLE, [entree]) == {"personnes": 2, "effacees": 1, "lignes": 1}
    restes = identifiants(url)
    assert [i for i in restes if porte_le_numero(i, P1)] == [d_apres] and {autre, vieux} <= restes and len(restes) == 4
    assert not vus.nouveau(d_avant) and not vus.nouveau(d_apres)
    # Rejoué à chaque démarrage, et deux fois par une migration : plus rien, et la même base.
    empreinte = stockage.empreintes(url)["megga_vus"]
    assert effacement.rejouer(url, CLE, [entree]) == {"personnes": 2, "effacees": 0, "lignes": 0}
    assert stockage.empreintes(url)["megga_vus"] == empreinte and identifiants(url) == restes


def test_l_effacement_repasse_apres_l_envoi_le_plus_long(tmp_path, monkeypatch):
    """Un envoi en route pour la personne écrit encore, à son départ, son fil et ce que l'agent lui a envoyé de lui-même :
    chaque passage les efface, le dernier après l'envoi le plus long."""
    app, _, _, url = serveur(tmp_path)
    etats, fil, vrai, attentes = stockage.Etats(url), stockage.Fil(url), asyncio.sleep, {}

    async def dormir(secondes, *a):
        if secondes < 30:
            return await vrai(secondes, *a)
        attentes[secondes] = asyncio.Event()
        await attentes[secondes].wait()

    monkeypatch.setattr(asyncio, "sleep", dormir)
    with TestClient(app) as t:
        r = t.post("/interne/effacer", headers={"x-megga-interne": "interne"}, json={"personne": CLIENT})
        assert "tables" in r.json(), r.text
        t.portal.call(vrai, 0.05)
        assert max(attentes) > DUREE_ENVOI, attentes
        for passage in sorted(attentes):
            etats.ecrire(CLIENT, "de_soi", [{"quand": time.time(), "genre": "modele", "texte": "ouverture"}])
            fil.noter(CLIENT, "envoye", "texte", "Bonjour Paul.")
            t.portal.call(attentes[passage].set)
            fin = time.monotonic() + 5
            while (etats.lire(CLIENT, "de_soi") or fil.messages(CLIENT)) and time.monotonic() < fin:
                time.sleep(0.02)
            assert not etats.lire(CLIENT, "de_soi") and fil.messages(CLIENT) == [], passage
