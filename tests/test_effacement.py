"""L'effacement d'une personne et le rejeu du registre (phase 3 de la base chez Cloudflare, docs/base-cloudflare/README.md,
5.9), sur SQLite et sur Postgres."""

import asyncio
import base64
import contextlib
import json
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from agno.run.agent import RunOutput
from agno.run.base import RunStatus
from agno.session import AgentSession
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from noyau import app as module_app
from noyau import effacement, stockage
from noyau.garde import Plafond
from packs.immobilier.reseau import DUREE_ENVOI
from packs.immobilier.visiteurs import EN_COURS, ISSUE, PREPARE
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
        p.garder(personne, "visiteur")
        p.clore(p.prevenir(personne, "plafond"), True)
    p.ecrire()
    # Les comptes de tous ne sont à personne
    assert effacement.personnes(url) == {P1, P2} and effacement.effacer(url, P1) == {"megga_etats": 1}
    assert etats.lire(P1, "tours_jour") is None and etats.lire(P2, "tours_jour")["n"] == 1 and etats.lire("", "plafond:client")["n"] == 2
    p = Plafond(etats=etats)
    p.charger()
    assert p.prevenir(P1, "plafond") and p.prevenir(P2, "plafond") is None  # l'avis donné est parti avec elle


def test_apres_l_effacement_la_memoire_ne_garde_pas_le_compte(tmp_path, monkeypatch):
    """La base n'a pas pris le tour de la personne : une fois effacée, elle n'y revient pas avec le tour d'une autre. Ni son
    avis ni sa ligne d'un jour passé ne restent non plus en mémoire."""
    app, _, _, url = serveur(tmp_path)
    p, etats = app.state.conversations.plafond, stockage.Etats(url)

    def muette(*_, **__):
        raise OSError("base muette")

    p.compter(CLIENT, "visiteur")
    with monkeypatch.context() as m:
        m.setattr(p.etats, "ensemble", muette)
        with pytest.raises(OSError):
            p.garder(CLIENT, "visiteur")
    p.clore(p.prevenir(CLIENT, "plafond"), True)
    p.clore(p.prevenir(CLIENT, "enveloppe"), False)
    for personne in (CLIENT, P1):
        etats.ecrire(personne, "tours_jour", {"jour": "2026-01-01", "n": 1})
    with TestClient(app) as t:
        assert p._perimes == {CLIENT, P1} and p.prevenir(CLIENT, "plafond") is p.prevenir(CLIENT, "enveloppe") is None
        assert "tables" in t.post("/interne/effacer", headers={"x-megga-interne": "interne"}, json={"personne": CLIENT}).json()
        p.compter(P2, "visiteur")
        p.garder(P2, "visiteur")
    assert etats.lire(CLIENT, "tours_jour") is None and etats.lire(P2, "tours_jour")["n"] == 1
    assert CLIENT not in p._personnes and p._perimes == {P1}
    assert p.prevenir(CLIENT, "plafond") is not None and p.prevenir(CLIENT, "enveloppe") is not None
    p.compter(CLIENT, "visiteur")  # elle revient : son compte part d'un
    assert p._personnes[CLIENT] == 1


@pytest.mark.parametrize("en_route", ["écriture", "lecture"])
def test_les_passages_d_apres_oublient_aussi_les_comptes(tmp_path, monkeypatch, en_route):
    """Le tour d'une autre personne emporte dans la base celui de la personne effacée, et finit après l'effacement ; ou une
    lecture des comptes, commencée avant l'effacement, finit après : le passage suivant ôte son compte de la mémoire."""
    monkeypatch.setattr(module_app, "EFFACEMENT_REPASSE_S", (0.0,))
    app, _, _, url = serveur(tmp_path)
    p, ecrit, suite, fini = app.state.conversations.plafond, threading.Event(), threading.Event(), threading.Event()
    origine, effacer, effaces, par_prefixe = p.etats.ensemble, effacement.effacer, [], p.etats.par_prefixe

    def en_deux_fois(*a):
        effaces.append(a)
        if len(effaces) > 1:  # le passage d'après attend la fin du tour en vol
            fini.wait(10)
        return effacer(*a)

    def muette(*_, **__):
        raise OSError("base muette")

    @contextlib.contextmanager
    def en_vol(*a, **k):
        with origine(*a, **k) as e:
            yield e
        ecrit.set()
        suite.wait(10)

    def lue(prefixe):
        lignes = par_prefixe(prefixe)
        ecrit.set()
        suite.wait(10)
        return lignes

    if en_route == "écriture":
        monkeypatch.setattr(p.etats, "ensemble", muette)
        p.compter(CLIENT, "visiteur")
        with pytest.raises(OSError):
            p.garder(CLIENT, "visiteur")
        monkeypatch.setattr(p.etats, "ensemble", en_vol)
    monkeypatch.setattr(effacement, "effacer", en_deux_fois)
    with TestClient(app) as t, ThreadPoolExecutor(1) as fil:
        p.compter(P2, "visiteur")
        if en_route == "lecture":
            p.etats.ecrire(CLIENT, "tours_jour", {"jour": p._jour, "n": 1})
            monkeypatch.setattr(p.etats, "par_prefixe", lue)
        vol = fil.submit(p.charger) if en_route == "lecture" else fil.submit(p.garder, P2, "visiteur")
        assert ecrit.wait(10)
        assert "tables" in t.post("/interne/effacer", headers={"x-megga-interne": "interne"}, json={"personne": CLIENT}).json()
        suite.set()
        vol.result(10)
        assert CLIENT in p._personnes
        fini.set()
        fin = time.monotonic() + 10
        while CLIENT in p._personnes and time.monotonic() < fin:
            time.sleep(0.02)
    assert set(p._personnes) == {P2} and stockage.Etats(url).lire(CLIENT, "tours_jour") is None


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


COURTIER, AUTRE_COURTIER = "+41790000051", "+41790000052"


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
