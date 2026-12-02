"""L'amorce du conteneur (noyau/amorce.py) et la recopie de l'option B (docs/base-cloudflare/README.md, section 5.5).

Deux familles d'essais :
- sans Litestream : un faux binaire joue les issues d'une restauration, pour chaque règle de refus ;
- avec le vrai Litestream (MEGGA_LITESTREAM_ESSAI=<chemin du binaire>, et Node pour la réserve locale) : le vrai noyau,
  la vraie réserve (porte/src/reserve.js, R2 simulé), des tours écrits, un arrêt doux, une restauration vérifiée contre le
  témoin, la conversation retrouvée ; puis un conteneur périmé arrêté, une recopie tronquée et une réserve muette refusées.
  Sauté sans binaire : l'intégration continue le télécharge, vérifié par son empreinte (.github/workflows/tests.yml).
"""

from __future__ import annotations

import contextlib
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
import yaml

from noyau import amorce

RACINE = Path(__file__).resolve().parents[1]
LITESTREAM = os.environ.get("MEGGA_LITESTREAM_ESSAI") or shutil.which("litestream")


def port_libre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def lire(url: str, methode: str = "GET", corps=None, entetes=None, delai: float = 10.0):
    donnees = json.dumps(corps).encode() if corps is not None else None
    req = urllib.request.Request(url, data=donnees, method=methode, headers={"content-type": "application/json", **(entetes or {})})
    try:
        with urllib.request.urlopen(req, timeout=delai) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


# Sans Litestream : chaque règle de refus.

class FausseReserve(BaseHTTPRequestHandler):
    reponse: dict = {}
    statut = 200

    def do_GET(self):  # noqa: N802
        corps = json.dumps(FausseReserve.reponse).encode()
        self.send_response(FausseReserve.statut)
        self.send_header("content-length", str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def log_message(self, *_):
        pass


@pytest.fixture
def fausse_reserve(monkeypatch):
    serveur = ThreadingHTTPServer(("127.0.0.1", 0), FausseReserve)
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    monkeypatch.setattr(amorce, "RESERVE", f"http://127.0.0.1:{serveur.server_address[1]}")
    monkeypatch.setattr(amorce, "ATTENTE_RESERVE_S", 1.0)
    FausseReserve.statut = 200
    yield FausseReserve
    serveur.shutdown()


def test_sans_recopie_le_noyau_tel_quel(monkeypatch):
    lances = []

    def execv(chemin, args):  # comme le vrai : l'amorce ne reprend jamais la main
        lances.append(args)
        raise SystemExit(0)

    monkeypatch.delenv("MEGGA_RECOPIE", raising=False)
    monkeypatch.setattr(os, "execv", execv)
    with pytest.raises(SystemExit):
        amorce.principal()
    assert lances == [[sys.executable, "-m", "noyau"]]


def test_la_base_vit_dans_son_dossier(monkeypatch):
    monkeypatch.setattr(amorce, "DOSSIER", "/data")
    assert amorce.chemin_base("sqlite:////data/base.db") == "/data/base.db"
    for url in ("postgresql://x", "sqlite:///base.db", "sqlite:////tmp/base.db", "sqlite:////data/../etc/base.db", "sqlite:////data/sous/base.db"):
        with pytest.raises(amorce.Refus):
            amorce.chemin_base(url)


def test_la_reserve_doit_repondre_et_remettre_son_secret(fausse_reserve):
    bon = {"ok": True, "v": 1, "lignee": 1, "temoin": 0, "source": None, "temoin_source": None, "service": "normal", "secret": "a" * 32}
    fausse_reserve.reponse = bon
    assert amorce.etat_reserve()["lignee"] == 1
    for mauvais, raison in [({**bon, "secret": None}, "déjà été remis"), ({**bon, "v": 9}, "version"), ({**bon, "temoin": -1}, "témoin"),
                            ({**bon, "lignee": "1"}, "lignee")]:
        fausse_reserve.reponse = mauvais
        with pytest.raises(amorce.Refus, match=raison if raison != "témoin" else "temoin"):
            amorce.etat_reserve()
    fausse_reserve.statut = 403
    with pytest.raises(amorce.Refus, match="bail retiré"):
        amorce.etat_reserve()
    fausse_reserve.statut = 503
    with pytest.raises(amorce.Refus, match="muette"):
        amorce.etat_reserve()


FAUX_LITESTREAM = """#!{python}
import json, os, sys
issue = os.environ["ISSUE"]
base = sys.argv[-1]
config = open(sys.argv[sys.argv.index("-config") + 1]).read()
assert "access-key-id: " + "a" * 32 in config and "/dev/fd/" in sys.argv[sys.argv.index("-config") + 1]
if issue == "echec":
    sys.stderr.write("erreur de restauration\\n"); sys.exit(1)
if issue == "vide":
    sys.stderr.write("Error: no matching backup files available\\n"); sys.exit(1)
if issue in ("ecrit", "en_retard", "juste", "illisible"):
    open(base, "wb").write(b"SQLite format 3\\0")
if issue == "illisible":
    sys.stderr.buffer.write(b"un octet hors UTF-8 : \\xff\\n")
txid = {{"ecrit": 5, "en_retard": 3, "juste": 7, "illisible": 7}}.get(issue, 0)
if issue != "rien":
    print(json.dumps({{"txid": format(txid, "016x")}}))
"""


@pytest.mark.parametrize("temoin,issue,refus", [
    (0, "rien", None),
    (0, "ecrit", "témoin est nul"),
    (7, "rien", "rien n'a été restauré"),
    (7, "en_retard", "en retard sur le témoin"),
    (7, "echec", "en échec"),
    (7, "vide", "la recopie est vide"),
    (7, "juste", None),
    (7, "illisible", None),  # un octet hors UTF-8 dans les journaux de Litestream : la restauration se lit quand même
])
def test_la_restauration_verifiee_contre_le_temoin(tmp_path, monkeypatch, temoin, issue, refus):
    faux = tmp_path / "litestream"
    faux.write_text(FAUX_LITESTREAM.format(python=sys.executable))
    faux.chmod(0o755)
    monkeypatch.setattr(amorce, "LITESTREAM", str(faux))
    monkeypatch.setenv("ISSUE", issue)
    base = str(tmp_path / "base.db")
    if refus:
        with pytest.raises(amorce.Refus, match=refus):
            amorce.restaurer(base, 1, temoin, "a" * 32)
    else:
        r = amorce.restaurer(base, 1, temoin, "a" * 32)
        assert r["txid"] == (7 if temoin else 0)


def test_l_etat_local_efface_avant_la_restauration(tmp_path):
    base = tmp_path / "base.db"
    for f in ("base.db", "base.db-wal", "base.db-shm", "autre.db"):
        (tmp_path / f).write_text("x")
    (tmp_path / ".base.db-litestream" / "ltx").mkdir(parents=True)
    amorce.effacer_local(str(base))
    assert sorted(os.listdir(tmp_path)) == ["autre.db"]


def test_la_configuration_de_litestream():
    texte = amorce.configuration("/data/base.db", 3, "a" * 32, "/data/litestream.sock")
    c = yaml.safe_load(texte)
    r = c["dbs"][0]["replica"]
    assert (r["bucket"], r["path"], r["endpoint"], r["part-size"]) == ("recopie", "3", amorce.RESERVE, 16 * 1024 * 1024)
    assert c["shutdown-timeout"] == "45s" and c["socket"]["path"] == "/data/litestream.sock"
    assert c["logging"]["stderr"] is True


# Avec le vrai Litestream : le noyau, la réserve, R2 simulé.

class FauxClaude(BaseHTTPRequestHandler):
    """L'API Messages d'Anthropic, réduite : la réponse compte les messages reçus (la mémoire se voit)."""

    attente = 0.0

    def do_POST(self):  # noqa: N802
        d = json.loads(self.rfile.read(int(self.headers["content-length"])))
        tours = [m for m in d.get("messages", []) if m.get("role") == "user"]
        time.sleep(FauxClaude.attente)
        corps = json.dumps({"id": "msg", "type": "message", "role": "assistant", "model": d.get("model"),
                            "content": [{"type": "text", "text": f"Reçu {len(tours)} message(s) de vous."}],
                            "stop_reason": "end_turn", "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1}}).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def log_message(self, *_):
        pass


class Banc:
    """La réserve locale (Node), un faux Claude, et une amorce par démarrage, comme un conteneur."""

    # Le débit de la clé d'essai (noyau/api.py) : 30 par défaut ; la panne brutale en prend plus, pour écrire jusqu'au coup.
    par_minute = 30

    def __init__(self, dossier: Path):
        self.dossier = dossier
        self.donnees = dossier / "data"
        self.donnees.mkdir()
        self.port_harnais = port_libre()
        self.reserve = subprocess.Popen(["node", "--import", "./test/bouchons/enregistrer.js", "test/outils/serveur-reserve.js", str(self.port_harnais)],
                                        cwd=RACINE / "porte", stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        assert "harnais" in self.reserve.stdout.readline()
        self.claude = ThreadingHTTPServer(("127.0.0.1", 0), FauxClaude)
        threading.Thread(target=self.claude.serve_forever, daemon=True).start()
        conf = yaml.safe_load((RACINE / "clients" / "exemple.yaml").read_text())
        conf.pop("whatsapp")
        conf.update(id="essai-recopie", modeles={"principal": "claude-sonnet-5-5", "secours": None})
        self.conf = json.dumps(conf)
        self.cle = None
        self.processus: list = []

    def harnais(self, action: str, methode: str = "POST"):
        return lire(f"http://127.0.0.1:{self.port_harnais}/_harnais/{action}", methode)[1]

    def demarrer(self, attendre_sante: bool = True, service: str = "normal", **env_en_plus):
        d = self.harnais(f"demarrer?service={service}")
        assert "port" in d, d
        self.port = port_libre()
        self.port_exports = d["port_exports"]
        env = {**os.environ, "MEGGA_RECOPIE": "1", "MEGGA_RESERVE_URL": f"http://127.0.0.1:{d['port']}", "MEGGA_LITESTREAM": LITESTREAM,
               "MEGGA_EXPORTS_URL": f"http://127.0.0.1:{d['port_exports']}",
               "MEGGA_DOSSIER_BASE": str(self.donnees), "DATABASE_URL": f"sqlite:///{self.donnees}/base.db", "PORT": str(self.port),
               "CLIENT_CONFIG": self.conf, "ANTHROPIC_API_KEY": "essai", "ANTHROPIC_BASE_URL": f"http://127.0.0.1:{self.claude.server_address[1]}",
               "AGNO_TELEMETRY": "false", "INTERNE_TOKEN": "interne", "MEGGA_VERIFICATION_BAIL_S": "1", **env_en_plus}
        if service != "normal":
            # Le service « restauration » reçoit de l'objet MEGGA_RECOPIE et DATABASE_URL seulement (porte/src/agent.js) :
            # ici de même, plus l'adresse locale de la réserve, de l'entrée des exports et du binaire (relecture de la phase 3).
            # Le service « migration » (phase 4) reçoit en plus DATABASE_URL_NEON, passée ici dans env_en_plus.
            garder = ("PATH", "HOME", "MEGGA_RECOPIE", "MEGGA_RESERVE_URL", "MEGGA_EXPORTS_URL", "MEGGA_LITESTREAM", "MEGGA_DOSSIER_BASE",
                      "DATABASE_URL", "PORT", *env_en_plus)
            env = {k: v for k, v in env.items() if k in garder}
        self.journal = open(self.dossier / f"amorce-{d['port']}.log", "w")
        # Une session à elle : la panne brutale (tuer) la tue avec le groupe de Litestream, sans toucher à l'essai.
        p = subprocess.Popen([sys.executable, "-m", "noyau.amorce"], cwd=RACINE, env=env, stdout=self.journal, stderr=subprocess.STDOUT, start_new_session=True)
        self.processus.append(p)
        if attendre_sante:
            for _ in range(150):
                statut, _ = self.sonder()
                if statut == 200:
                    break
                assert p.poll() is None, (self.dossier / f"amorce-{d['port']}.log").read_text()[-3000:]
                time.sleep(0.2)
            else:
                raise AssertionError("le noyau ne répond pas")
        return p

    def _ouvert(self) -> bool:
        with socket.socket() as s:
            return s.connect_ex(("127.0.0.1", self.port)) == 0

    def sonder(self):
        """/sante, ou (0, {}) pendant le passage de l'amorce au noyau (le port change de main)."""
        try:
            return self.sante()
        except OSError:
            return 0, {}

    def sante(self):
        return lire(f"http://127.0.0.1:{self.port}/sante", delai=5)

    def message(self, texte: str, personne: str = "patient-1"):
        if self.cle is None:
            from noyau.api import nouvelle_cle

            ident, self.cle, empreinte = nouvelle_cle()
            statut, _ = lire(f"http://127.0.0.1:{self.port}/interne/cles", "POST", {"id": ident, "logiciel": "essai", "empreinte": empreinte, "par_minute": self.par_minute},
                             {"x-megga-interne": "interne"})
            assert statut == 200
        return lire(f"http://127.0.0.1:{self.port}/api/messages", "POST", {"personne": personne, "texte": texte},
                    {"authorization": f"Bearer {self.cle}"}, delai=60)

    def arreter(self, p, delai: float = 60.0) -> tuple[int, float]:
        t0 = time.monotonic()
        p.send_signal(signal.SIGTERM)
        code = p.wait(timeout=delai)
        return code, time.monotonic() - t0

    def enfants(self, p) -> list[int]:
        """Les enfants directs de l'amorce : Litestream en service, qui mène son propre groupe (avec le noyau)."""
        return [int(x) for x in subprocess.run(["pgrep", "-P", str(p.pid)], capture_output=True, text=True).stdout.split()]

    def tuer(self, p) -> None:
        """La panne brutale : l'amorce, Litestream et le noyau d'un coup, comme une machine qui s'éteint."""
        for groupe in [p.pid, *self.enfants(p)]:
            with contextlib.suppress(ProcessLookupError):
                os.killpg(groupe, signal.SIGKILL)

    def dossier_de_la_base(self) -> dict:
        """Chaque fichier du dossier de la base, sa taille et l'heure de sa dernière écriture."""
        return {f.name: (f.stat().st_size, f.stat().st_mtime_ns) for f in sorted(self.donnees.iterdir())}

    def fermer(self):
        # Un essai en échec ne laisse rien tourner : chaque démarrage (l'amorce, Litestream, le noyau) est arrêté.
        for p in self.processus:
            if p.poll() is None:
                self.tuer(p)
        self.reserve.terminate()
        self.claude.shutdown()


@pytest.fixture
def banc(tmp_path):
    if not LITESTREAM or not shutil.which("node"):
        pytest.skip("Litestream (MEGGA_LITESTREAM_ESSAI) ou Node absent")
    b = Banc(tmp_path)
    yield b
    b.fermer()


def test_aller_et_retour_avec_litestream(banc):
    p = banc.demarrer()
    statut, s = banc.sante()
    assert statut == 200 and s["base"]["version_tables"] >= 1 and s["base"]["octets"] > 0, s
    assert banc.message("Bonjour, je m'appelle Jeanne.") == (200, {"reponse": "Reçu 1 message(s) de vous."})
    # Un tour long : l'arrêt doux arrive pendant la réponse du modèle, qui finit avant que le noyau s'arrête.
    FauxClaude.attente = 3.0
    reponse = {}
    t = threading.Thread(target=lambda: reponse.update(r=banc.message("Comment je m'appelle ?")))
    t.start()
    time.sleep(1.0)
    code, duree = banc.arreter(p)
    t.join()
    FauxClaude.attente = 0.0
    assert code == 0, (code, duree)
    assert reponse["r"] == (200, {"reponse": "Reçu 2 message(s) de vous."})
    temoin = banc.harnais("etat", "GET")["temoins"]["1"]
    assert temoin > 0
    # Un redémarrage : la base locale effacée, restaurée depuis la recopie, vérifiée contre le témoin.
    p = banc.demarrer()
    statut, s = banc.sante()
    assert statut == 200 and s["base"]["txid"] >= temoin, s
    # La conversation et la clé sont là : le troisième message voit les deux premiers.
    assert banc.message("Et maintenant ?") == (200, {"reponse": "Reçu 3 message(s) de vous."})
    code, _ = banc.arreter(p)
    assert code == 0


def test_un_conteneur_perime_s_arrete(banc):
    ancien = banc.demarrer()
    assert banc.message("Bonjour")[0] == 200
    port_ancien = banc.port
    # Un successeur démarre (nouveau bail) alors que l'ancien tourne encore : l'ancien voit son bail retiré et s'arrête.
    t0 = time.monotonic()
    nouveau = banc.demarrer()
    assert ancien.wait(timeout=30) is not None
    duree = time.monotonic() - t0
    assert banc.sante()[0] == 200
    with socket.socket() as s:
        assert s.connect_ex(("127.0.0.1", port_ancien)) != 0, "l'ancien noyau ne sert plus"
    assert duree < 30
    banc.arreter(nouveau)


def test_litestream_mort_seul_le_noyau_ne_sert_plus(banc):
    """Relecture des phases 1 à 3 (G1) : si Litestream meurt seul, le noyau qu'il a lancé lui survivait, gardait le tube
    des journaux et acquittait des tours qui n'allaient plus dans la recopie. L'amorce l'arrête et sort en échec."""
    p = banc.demarrer()
    assert banc.message("Bonjour")[0] == 200
    litestream = banc.enfants(p)
    assert len(litestream) == 1, litestream
    t0 = time.monotonic()
    os.kill(litestream[0], signal.SIGKILL)
    code = p.wait(timeout=15)
    duree = time.monotonic() - t0
    assert code == amorce.ECHEC_LITESTREAM and duree < 10, (code, duree)
    assert not banc._ouvert(), "le noyau ne sert plus"
    banc.journal.flush()
    journal = (banc.dossier / os.path.basename(banc.journal.name)).read_text()
    assert '"evt": "amorce_litestream_mort"' in journal and '"arret_demande": false' in journal
    # Un arrêt doux, lui, ne passe pas pour une mort de Litestream : la dernière recopie, le code 0.
    p = banc.demarrer()
    banc.cle = None  # la clé d'essai, écrite juste avant la mort de Litestream, n'était peut-être pas recopiée
    assert banc.message("Encore là ?")[0] == 200
    assert banc.arreter(p)[0] == 0
    banc.journal.flush()
    assert "amorce_litestream_mort" not in (banc.dossier / os.path.basename(banc.journal.name)).read_text()


def test_litestream_mort_pendant_un_tour_le_tour_n_est_pas_acquitte(banc):
    """Relecture de la phase 4 (I1) : Litestream mort seul pendant un tour, le noyau recevait SIGTERM et avait 5 s pour
    finir ses requêtes ; le tour en route finissait, écrit dans la base locale et acquitté (200), puis il manquait au
    redémarrage, la recopie s'étant arrêtée avec Litestream. Le noyau est désormais arrêté sans délai : le tour n'est pas
    acquitté, et ce qui est acquitté est ce qui revient."""
    p = banc.demarrer()
    assert banc.message("Un")[0] == 200
    time.sleep(2.5)  # le premier tour est recopié (sync-interval : 1 s)
    FauxClaude.attente = 1.5
    issue: dict = {}

    def tour():
        try:
            issue["r"] = banc.message("Deux")
        except Exception as e:  # noqa: BLE001 (la connexion coupée est l'issue attendue)
            issue["r"] = (0, type(e).__name__)

    fil = threading.Thread(target=tour)
    try:
        fil.start()
        time.sleep(0.5)  # le tour attend le faux Claude
        litestream = banc.enfants(p)
        assert len(litestream) == 1, litestream
        os.kill(litestream[0], signal.SIGKILL)
        assert p.wait(timeout=15) == amorce.ECHEC_LITESTREAM
        fil.join(30)
    finally:
        FauxClaude.attente = 0.0
    assert issue["r"][0] != 200, f"tour acquitté après la mort de Litestream : {issue['r']}"
    p = banc.demarrer()
    banc.cle = None
    # « Un » est revenu, « Deux » n'a jamais été acquitté : la mémoire compte « Un » et « Trois ».
    assert banc.message("Trois") == (200, {"reponse": "Reçu 2 message(s) de vous."})
    banc.arreter(p)


def test_une_recopie_tronquee_ou_une_reserve_muette_n_ouvrent_jamais_la_base(banc):
    p = banc.demarrer()
    assert banc.message("Bonjour")[0] == 200
    banc.arreter(p)
    temoin = banc.harnais("etat", "GET")["temoins"]["1"]
    # Le témoin au-dessus de ce que la recopie contient : une recopie tronquée.
    banc.harnais(f"temoin?valeur={temoin + 50}")
    p = banc.demarrer(attendre_sante=False)
    for _ in range(100):
        statut, s = banc.sonder()
        if s.get("etat") == "refus":
            break
        time.sleep(0.2)
    assert statut == 503 and "en retard sur le témoin" in s["raison"], s
    assert banc.enfants(p) == [], "ni Litestream ni le noyau ne tournent"
    assert banc.arreter(p)[0] == 0
    # Une réserve muette : refus, jamais une base vide.
    banc.harnais(f"temoin?valeur={temoin}")
    banc.harnais("muette?oui=1")
    avant = banc.dossier_de_la_base()
    p = banc.demarrer(attendre_sante=False, MEGGA_ATTENTE_RESERVE_S="2")
    for _ in range(100):
        statut, s = banc.sonder()
        if s.get("etat") == "refus":
            break
        time.sleep(0.2)
    assert statut == 503 and "muette" in s["raison"], s
    # Rien n'a été ouvert : ni Litestream ni le noyau lancés, et le dossier de la base tel qu'il était (rien d'effacé, de
    # restauré ni d'écrit).
    assert banc.enfants(p) == [] and banc.dossier_de_la_base() == avant
    banc.arreter(p)
    banc.harnais("muette?oui=0")
    # Tout revient : la restauration passe.
    p = banc.demarrer()
    assert banc.message("Encore là ?")[0] == 200
    banc.arreter(p)


class ReserveEnregistree(BaseHTTPRequestHandler):
    """Une réserve qui rend une réponse fixée et garde les chemins et les en-têtes demandés."""

    reponse: dict = {}
    vus: list = []

    def do_GET(self):  # noqa: N802
        ReserveEnregistree.vus.append((self.path, {k.lower(): v for k, v in self.headers.items()}))
        corps = json.dumps(ReserveEnregistree.reponse if self.path == "/_etat" else {"cle": None, "entrees": []}).encode()
        self.send_response(200)
        self.send_header("content-length", str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def log_message(self, *_):
        pass


def test_l_amorce_annonce_ses_versions_et_lit_une_reserve_de_la_version_1(monkeypatch, tmp_path):
    """Relecture de la phase 3 : l'amorce annonce les versions qu'elle lit (x-megga-protocoles) ; face à une réserve en
    version 1 (un objet qui garde un moment l'ancien code), elle ne demande pas le registre, qui n'y existe pas."""
    serveur = ThreadingHTTPServer(("127.0.0.1", 0), ReserveEnregistree)
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    monkeypatch.setattr(amorce, "RESERVE", f"http://127.0.0.1:{serveur.server_address[1]}")
    try:
        ReserveEnregistree.vus = []
        ReserveEnregistree.reponse = {"ok": True, "v": 1, "lignee": 1, "temoin": 0, "source": None, "temoin_source": None, "service": "normal", "secret": "a" * 32}
        e = amorce.etat_reserve()
        assert e["v"] == 1
        assert ReserveEnregistree.vus[-1][1].get("x-megga-protocoles") == "1,2,3"
        # Le service « restauration » face à une réserve en version 1 : refus, jamais une restauration à moitié comprise.
        ReserveEnregistree.reponse = {**ReserveEnregistree.reponse, "service": "restauration", "restauration": {"quand": "2026-11-28T10:00:00Z"}, "source": 1, "temoin_source": 3}
        with pytest.raises(amorce.Refus, match="trop ancienne"):
            amorce.etat_reserve()
    finally:
        serveur.shutdown()


def test_une_demande_de_restauration_mal_formee_est_refusee(fausse_reserve):
    """L'amorce refuse une demande de restauration mal formée (ni instant ni export, les deux, une clé de données absente)."""
    base = {"ok": True, "v": 2, "lignee": 2, "temoin": 0, "source": 1, "temoin_source": 5, "service": "restauration", "secret": "a" * 32}
    for r, raison in [({}, "l'un des deux"), ({"quand": "2026-11-28T10:00:00Z", "export": "quotidien/x"}, "l'un des deux"),
                      ({"export": "quotidien/20261128T020000Z-0123456789abcdef.export"}, "clé de données"), ({"quand": "hier"}, "instant")]:
        fausse_reserve.reponse = {**base, "restauration": r}
        with pytest.raises(amorce.Refus, match=raison):
            amorce.etat_reserve()


LITESTREAM_TEMOIN = """#!{python}
import os
open(os.environ["TEMOIN"], "w").write("lancé")
"""


def test_un_sigterm_juste_avant_le_service_n_est_pas_perdu(tmp_path, monkeypatch):
    """Relecture des phases 1 à 3 (I1) : un SIGTERM reçu après la restauration, pendant la fermeture du /sante de la
    préparation, était perdu : Litestream et le noyau démarraient quand même. Rien n'est lancé, l'amorce sort."""
    faux = tmp_path / "litestream"
    faux.write_text(LITESTREAM_TEMOIN.format(python=sys.executable))
    faux.chmod(0o755)
    temoin = tmp_path / "temoin"
    monkeypatch.setenv("TEMOIN", str(temoin))
    monkeypatch.setenv("MEGGA_RECOPIE", "1")
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path}/base.db")
    monkeypatch.setenv("PORT", str(port_libre()))
    monkeypatch.setattr(amorce, "DOSSIER", str(tmp_path))
    monkeypatch.setattr(amorce, "LITESTREAM", str(faux))
    monkeypatch.setattr(amorce, "etat_reserve", lambda *_: {"ok": True, "v": 1, "lignee": 1, "temoin": 0, "source": None, "secret": "a" * 32})
    monkeypatch.setattr(amorce, "restaurer", lambda *_, **__: {"txid": 0})
    fermer = amorce.Sante.fermer

    def fermer_sous_sigterm(self):
        fermer(self)
        os.kill(os.getpid(), signal.SIGTERM)

    monkeypatch.setattr(amorce.Sante, "fermer", fermer_sous_sigterm)
    avant = signal.getsignal(signal.SIGTERM), signal.getsignal(signal.SIGINT)
    try:
        with pytest.raises(SystemExit) as sortie:
            amorce.principal()
    finally:
        signal.signal(signal.SIGTERM, avant[0])
        signal.signal(signal.SIGINT, avant[1])
    assert sortie.value.code == 0
    assert not temoin.exists(), "Litestream a été lancé après le SIGTERM"


def test_un_sigterm_pendant_l_attente_de_la_reserve(fausse_reserve):
    """Même famille (I1) : une réserve muette n'est pas attendue jusqu'au bout sous SIGTERM."""
    fausse_reserve.statut = 503
    arret = threading.Event()
    arret.set()
    with pytest.raises(amorce.Arret):
        amorce.etat_reserve(arret)


# Les mineurs de la relecture des phases 1 à 3 (docs/base-cloudflare/relecture-phases-1-3.md).

def amorce_seule(tmp_path, litestream: str, etat: dict, base: str | None = None, **env_en_plus):
    """L'amorce entière dans son processus, comme dans un conteneur, face à une réserve qui rend `etat` et à un faux
    Litestream ; `base` : ce que le fichier de la base contient avant. Rend (le processus, le port de /sante, le dossier
    de la base, la réserve à fermer)."""
    faux = tmp_path / "litestream"
    faux.write_text(litestream.format(python=sys.executable))
    faux.chmod(0o755)
    donnees = tmp_path / "data"
    donnees.mkdir()
    if base is not None:
        (donnees / "base.db").write_text(base)
    reserve = ThreadingHTTPServer(("127.0.0.1", 0), ReserveEnregistree)
    threading.Thread(target=reserve.serve_forever, daemon=True).start()
    ReserveEnregistree.reponse = {"ok": True, "lignee": 1, "temoin": 0, "source": None, "temoin_source": None, "secret": "a" * 32, **etat}
    port = port_libre()
    env = {**os.environ, "MEGGA_RECOPIE": "1", "MEGGA_RESERVE_URL": f"http://127.0.0.1:{reserve.server_address[1]}", "MEGGA_LITESTREAM": str(faux),
           "MEGGA_DOSSIER_BASE": str(donnees), "DATABASE_URL": f"sqlite:///{donnees}/base.db", "PORT": str(port), **env_en_plus}
    p = subprocess.Popen([sys.executable, "-m", "noyau.amorce"], cwd=RACINE, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return p, port, donnees, reserve


LITESTREAM_ILLISIBLE = """#!{python}
import sys
if sys.argv[1] == "restore":
    sys.exit(0)
sys.stdout.buffer.write(b"un octet hors UTF-8 : \\xff\\xfe\\n")
sys.stdout.buffer.write("la suite du journal\\n".encode())
"""


def test_un_octet_hors_utf8_dans_les_journaux_ne_tue_pas_l_amorce(tmp_path):
    """Litestream et le noyau écrivent leurs journaux dans un tube que l'amorce relaie. Un octet hors UTF-8 (un texte venu
    d'un tiers) y levait : l'amorce mourait au milieu du service. Il est relayé en U+FFFD, et le relais continue."""
    p, _, _, reserve = amorce_seule(tmp_path, LITESTREAM_ILLISIBLE, {"v": 1, "service": "normal"})
    try:
        sortie, erreurs = p.communicate(timeout=60)
    finally:
        p.kill()
        p.communicate()
        reserve.shutdown()
    assert p.returncode == 0, erreurs.decode(errors="replace")[-1500:]
    assert "un octet hors UTF-8 : \ufffd\ufffd\nla suite du journal\n" in sortie.decode("utf-8")


LITESTREAM_LENT = """#!{python}
import signal, sys, time
if sys.argv[1] == "restore":
    sys.exit(0)
signal.signal(signal.SIGTERM, lambda *_: (time.sleep(0.3), sys.exit(0)))  # la dernière recopie prend un moment
print("litestream pret", flush=True)
while True:
    time.sleep(1)
"""


def test_le_sigterm_et_la_fin_de_la_derniere_recopie_sont_journalises(tmp_path):
    """La mesure de la coupure d'un « remplacer » (docs/base-cloudflare/coupure-remplacer.md, 5.1) : l'amorce journalise
    la réception du SIGTERM, puis la sortie de Litestream après sa dernière recopie, avec la durée depuis le signal."""
    p, _, _, reserve = amorce_seule(tmp_path, LITESTREAM_LENT, {"v": 1, "service": "normal"})
    try:
        lignes = []
        for ligne in p.stdout:
            lignes.append(ligne.decode())
            if "litestream pret" in lignes[-1]:
                break
        p.send_signal(signal.SIGTERM)
        sortie, erreurs = p.communicate(timeout=30)
    finally:
        p.kill()
        p.communicate()
        reserve.shutdown()
    assert p.returncode == 0, erreurs.decode(errors="replace")[-1500:]
    evenements = {e["evt"]: e for e in (json.loads(x) for x in sortie.decode().splitlines() if x.startswith("{"))}
    assert evenements["amorce_signal"]["numero"] == signal.SIGTERM
    fin = evenements["amorce_litestream_fin"]
    assert fin["code"] == 0 and 0.3 <= fin["duree_s"] < 10, fin


LITESTREAM_BAVARD = """#!{python}
import http.server, json, os, signal, socketserver, sys
signal.signal(signal.SIGTERM, lambda *_: os._exit(0))
config = open(sys.argv[sys.argv.index("-config") + 1]).read()
sortie = sys.stdout.buffer
sortie.write(b"un octet hors UTF-8 : \\xff\\n")
for i in range(4000):  # bien plus que le tube ne garde : sans personne pour le lire, l'écriture bloque ici
    sortie.write(b"journal %06d %s\\n" % (i, b"x" * 80))
sortie.flush()


class Gestion(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        self.rfile.read(int(self.headers.get("content-length") or 0))
        corps = json.dumps({{"txid": 5, "replicated_txid": 5}}).encode()
        self.send_response(200)
        self.send_header("content-length", str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def log_message(self, *_):
        pass


socketserver.UnixStreamServer(config.split("socket:")[1].split("path: ")[1].split()[0], Gestion).serve_forever()
"""


def test_un_octet_hors_utf8_ne_bloque_pas_la_recopie_du_service(tmp_path, monkeypatch, capsys):
    """Le même défaut dans les services « restauration » et « migration » : le fil qui relaie les journaux de Litestream
    mourait en silence, et Litestream restait bloqué sur son tube plein, sans jamais finir sa recopie."""
    faux = tmp_path / "litestream"
    faux.write_text(LITESTREAM_BAVARD.format(python=sys.executable))
    faux.chmod(0o755)
    monkeypatch.setattr(amorce, "LITESTREAM", str(faux))
    monkeypatch.setattr(amorce, "ATTENTE_RECOPIE_S", 20.0)
    monkeypatch.chdir(tmp_path)  # l'amorce se place dans le dossier de la base quand le chemin de la socket est long
    txid = amorce.recopier_et_finir(str(tmp_path / "base.db"), {"lignee": 2, "secret": "a" * 32}, threading.Event())
    assert txid == 5
    sortie, fin = "", time.monotonic() + 10
    while "journal 003999" not in sortie and time.monotonic() < fin:  # le fil du relais finit de vider le tube
        sortie += capsys.readouterr().out
        time.sleep(0.05)
    assert "un octet hors UTF-8 : \ufffd\n" in sortie and "journal 003999" in sortie


FAUX_PYTHON = """#!{python}
import sys
sys.stdin.read()
sys.stderr.buffer.write(b"un octet hors UTF-8 : \\xff\\n")
sys.stdout.buffer.write(b"journal \\xff\\n" + b'{{"effacees": 2, "lignes": 3, "octets": 4}}\\n')
"""


def test_la_sortie_illisible_d_un_sous_processus_de_l_amorce_se_lit_quand_meme(tmp_path, monkeypatch):
    """Le rejeu du registre, l'import d'un export et une étape de la migration passent par un sous-processus dont
    l'amorce lit la sortie : un octet hors UTF-8 y levait, sans refus ni compte rendu."""
    faux = tmp_path / "python"
    faux.write_text(FAUX_PYTHON.format(python=sys.executable))
    faux.chmod(0o755)
    monkeypatch.setattr(sys, "executable", str(faux))
    base = str(tmp_path / "base.db")
    assert amorce.rejouer_effacements(base, {"cle": "ab" * 32, "entrees": [{"e": "cd" * 32, "quand": 1}]})["effacees"] == 2
    assert amorce.importer_export(base, {"export": "quotidien/x", "cle_donnees": "ef" * 32})["lignes"] == 3
    assert amorce.migrer("copier", base, "essai-recopie", {})["octets"] == 4


def test_un_service_inconnu_est_refuse(fausse_reserve):
    """Toute valeur de « service » autre que celles de l'objet tombait dans le chemin normal : la base restaurée, le noyau
    lancé. C'est un refus. Sans service nommé, le service normal, comme avant."""
    bon = {"ok": True, "v": 3, "lignee": 1, "temoin": 0, "source": None, "temoin_source": None, "secret": "a" * 32}
    for etat in (bon, {**bon, "service": None}, {**bon, "service": "normal"}):
        fausse_reserve.reponse = etat
        assert amorce.etat_reserve()["lignee"] == 1
    for service in ("sauvegarde", "", "Normal", "normal ", 1, True, ["normal"], {"nom": "normal"}):
        fausse_reserve.reponse = {**bon, "service": service}
        with pytest.raises(amorce.Refus, match="service inconnu"):
            amorce.etat_reserve()


def test_un_service_inconnu_n_ouvre_rien(tmp_path):
    """Par l'amorce entière : devant un service inconnu, /sante dit le refus, la base locale reste telle qu'elle était
    (rien d'effacé, rien de restauré) et Litestream n'est jamais lancé."""
    temoin = tmp_path / "temoin"
    p, port, donnees, reserve = amorce_seule(tmp_path, LITESTREAM_TEMOIN, {"v": 3, "service": "sauvegarde"}, base="la base d'avant",
                                             TEMOIN=str(temoin))
    try:
        statut, s = 0, {}
        for _ in range(150):
            assert p.poll() is None, "l'amorce est sortie au lieu de refuser"
            with contextlib.suppress(OSError):
                statut, s = lire(f"http://127.0.0.1:{port}/sante", delai=5)
            if s.get("etat") == "refus":
                break
            time.sleep(0.1)
        assert statut == 503 and s == {"ok": False, "etat": "refus", "raison": "réserve : service inconnu"}, s
        assert sorted(os.listdir(donnees)) == ["base.db"] and (donnees / "base.db").read_text() == "la base d'avant"
        assert not temoin.exists(), "Litestream a été lancé"
        p.send_signal(signal.SIGTERM)
        assert p.wait(timeout=30) == 0
    finally:
        p.kill()
        p.communicate()
        reserve.shutdown()


# La relecture de la phase 4 (I4) : des gardes du service « migration » sans essai rouge.

SECRET_ESSAI = "a" * 32


def _etat_migration(etape: str, **m) -> dict:
    return {"ok": True, "v": 2, "service": "migration", "lignee": 2, "temoin": 0 if etape == "copie" else 5, "source": None, "secret": SECRET_ESSAI,
            "migration": {"id": "0123456789abcdef", "etape": etape, "proprietaire": "essai-recopie", **m}}


@pytest.mark.parametrize("etat, raison", [
    ({**_etat_migration("copie"), "v": 1}, "demande invalide"),
    (_etat_migration("bascule"), "demande invalide"),
    (_etat_migration("copie", proprietaire="../autre"), "propriétaire invalide"),
    (_etat_migration("verification"), "empreintes de la copie manquent"),
    ({**_etat_migration("copie"), "temoin": 3}, "pas neuve"),
    ({**_etat_migration("copie"), "source": 1, "temoin_source": 4}, "pas neuve"),
    ({**_etat_migration("retour"), "temoin": 0}, "lignée à restaurer est vide"),
])
def test_une_demande_de_migration_invalide_est_refusee(monkeypatch, etat, raison):
    """L'amorce refuse une demande de migration mal formée, une copie dans une lignée déjà écrite (jamais une lignée d'une
    autre copie), une vérification sans empreintes et une restauration d'une lignée vide."""
    monkeypatch.setattr(amorce, "lire_json", lambda *_, **__: etat)
    with pytest.raises(amorce.Refus, match=raison):
        amorce.etat_reserve()


def test_l_adresse_neon_n_est_remise_qu_a_noyau_migration(monkeypatch):
    """L'adresse Neon du service « migration » : jamais à Litestream, ni au rejeu du registre, ni à l'import d'un export."""
    monkeypatch.setenv("DATABASE_URL_NEON", "postgresql://role:secret@ep-essai.example.invalid/essai")
    monkeypatch.setenv("MEGGA_RECOPIE", "1")
    assert "DATABASE_URL_NEON" not in amorce._sans_neon() and "MEGGA_RECOPIE" in amorce._sans_neon()
    assert "DATABASE_URL_NEON" not in amorce._sans_recopie() and "MEGGA_RECOPIE" not in amorce._sans_recopie()
    assert amorce._sans_recopie(neon=True)["DATABASE_URL_NEON"].startswith("postgresql://")
    vus: list = []

    def faux_run(args, **k):
        vus.append((args[2], "DATABASE_URL_NEON" in k["env"]))
        return subprocess.CompletedProcess(args, 0, '{"effacees": 0}\n', "")

    monkeypatch.setattr(amorce.subprocess, "run", faux_run)
    amorce.rejouer_effacements("/tmp/base.db", {"cle": "c" * 64, "entrees": [{"e": "d" * 64}]})
    amorce.migrer("verifier", "/tmp/base.db", None, {})
    assert vus == [("noyau.effacement", False), ("noyau.migration", True)], vus


@pytest.mark.parametrize("etape, action", [("verification", "verifier"), ("retour", "revenir")])
def test_le_service_migration_rend_les_ecarts_a_l_objet(tmp_path, monkeypatch, etape, action):
    """Le compte rendu porte les écarts que noyau.migration a trouvés : c'est le seul champ que l'objet lit pour basculer ou
    revenir. Au retour, le registre est rejoué sur la base restaurée avant le retour, puis remis à noyau.migration."""
    base = tmp_path / "base.db"
    base.write_text("ancienne")
    registre = {"cle": "c" * 64, "entrees": [{"e": "d" * 64, "quand": 1}]}
    appels: list = []
    monkeypatch.setattr(amorce, "restaurer", lambda b, *_, **__: (appels.append(("restaurer", os.path.exists(b))), {"txid": 5, "octets": 1, "duree_s": 0.1})[1])
    monkeypatch.setattr(amorce, "lire_effacements", lambda s: (appels.append(("registre", s)), registre)[1])
    monkeypatch.setattr(amorce, "rejouer_effacements", lambda b, r: (appels.append(("rejeu", r)), {"effacees": 1})[1])

    def faux_migrer(a, b, proprietaire, entree):
        appels.append((a, entree.get("registre")))
        return {"ok": True, "ecarts": ["megga_regles"], "lignes": 3, "tables": 2, "comparees": 1}

    monkeypatch.setattr(amorce, "migrer", faux_migrer)
    rapports: list = []
    monkeypatch.setattr(amorce, "rapporter", lambda s, c, chemin="/_restauration": rapports.append((chemin, c)))
    etat = _etat_migration(etape, **({"neon": {}, "attendu": {}} if etape == "verification" else {}))
    assert amorce.service_migration(str(base), etat, threading.Event()) == 0
    assert appels[0] == ("restaurer", False), "la base locale effacée avant une vraie restauration"
    assert rapports == [("/_migration", rapports[0][1])] and rapports[0][1]["ecarts"] == ["megga_regles"], rapports
    if etape == "retour":
        assert appels[1:] == [("registre", SECRET_ESSAI), ("rejeu", registre), ("revenir", registre)], appels


def test_litestream_est_lance_sans_l_adresse_neon(monkeypatch, tmp_path):
    """La garde de l'adresse Neon, à son emploi (relecture des corrections de la phase 4) : la restauration et la recopie
    du service « migration » lancent Litestream sans DATABASE_URL_NEON."""
    monkeypatch.setenv("DATABASE_URL_NEON", "postgresql://role:secret@ep-essai.example.invalid/essai")
    vus: list = []

    class Arreter(Exception):
        pass

    def faux_popen(args, **k):
        vus.append((args[1], "DATABASE_URL_NEON" in k["env"]))
        raise Arreter()

    monkeypatch.setattr(amorce.subprocess, "Popen", faux_popen)
    with pytest.raises(Arreter):
        amorce.restaurer(str(tmp_path / "base.db"), 2, 5, SECRET_ESSAI)
    with pytest.raises(Arreter):
        amorce.recopier_et_finir(str(tmp_path / "base.db"), {"lignee": 2, "secret": SECRET_ESSAI}, threading.Event())
    assert vus == [("restore", False), ("replicate", False)], vus


def test_l_ecart_de_recopie_voit_une_recopie_qui_prend_du_retard(banc):
    """Relecture de la phase 4 (R44) : sous une charge soutenue, Litestream réussit une recopie à chaque passage tout en
    prenant du retard. L'écart en secondes mesurait le temps depuis la dernière recopie réussie : il restait sous 3 s
    pendant que la plus vieille écriture pas encore dans R2 vieillissait (sur le banc, un arrêt brutal a perdu de 3,5 à
    10 s de tours). Le régime du banc, sur le poste : la réserve retient chaque écriture 0,4 s ; des recopies locales
    forcées toutes les 0,3 s par la socket de Litestream (sur le banc, des relevés de /sante), chacune un TXID ; deux
    écrivains. L'essai note de son côté l'heure où chaque TXID apparaît : l'écart du noyau doit suivre l'âge vrai du
    premier TXID pas encore recopié, à 1,5 s près (le noyau note les TXID chaque seconde)."""
    from noyau import base_locale

    banc.par_minute = 600
    p = banc.demarrer()
    arret = threading.Event()
    base = str(banc.donnees / "base.db")

    def socket_ls(methode, route, corps=None):
        with contextlib.chdir(banc.donnees):  # le chemin de la socket est court, relatif à son dossier
            return base_locale.litestream("litestream.sock", methode, route, corps)

    def ecrire(qui):
        i = 0
        while not arret.is_set():
            try:
                banc.message(f"tour {i}", personne=f"retard-{qui}-{i // 15}")
            except OSError:
                return
            i += 1
            arret.wait(0.2)

    banc.harnais("retenir?ms=400")
    fils = [threading.Thread(target=ecrire, args=(q,)) for q in ("a", "b")]
    apparus: dict[int, float] = {}
    mesures = []
    try:
        for f in fils:
            f.start()
        t0 = prochaine = time.monotonic()
        while time.monotonic() - t0 < 26:
            time.sleep(0.3)
            r = socket_ls("POST", "/sync", {"path": base, "wait": False, "timeout": 2})
            apparus.setdefault(int(r.get("txid") or 0), time.time())
            if time.monotonic() >= prochaine + 4:
                prochaine = time.monotonic()
                b = banc.sante()[1].get("base", {})
                recopie = b.get("txid_recopie") or 0
                vrai = time.time() - min((t for x, t in apparus.items() if x > recopie), default=time.time())
                mesures.append((b.get("ecart_txid"), round(vrai, 1), b.get("ecart_s")))
    finally:
        arret.set()
        for f in fils:
            f.join(timeout=30)
        banc.harnais("retenir?ms=0")
    en_retard = [m for m in mesures if (m[0] or 0) >= 10]
    assert len(en_retard) >= 3 and max(m[1] for m in en_retard) >= 4, f"la réserve retenue n'a pas fait prendre de retard à la recopie : {mesures}"
    assert all((m[2] or 0) >= m[1] - 1.5 for m in en_retard), f"l'écart ne suit pas l'âge vrai (écart en TXID, âge vrai, écart du noyau) : {mesures}"
    assert banc.arreter(p)[0] == 0


def test_l_ecart_est_l_age_de_la_plus_vieille_ecriture_non_recopiee(monkeypatch):
    """Le calcul, sans Litestream : la dernière recopie réussie date d'une demi-seconde, mais le premier TXID pas encore
    recopié est apparu il y a 8 s : l'écart vaut 8 s, pas 0,5 s. Une base sans retard vaut 0. Une notation arrivée en
    retard (un TXID plus petit que le dernier noté) est ignorée, l'historique gardé. Pendant une panne de R2, Litestream
    rend 0 pour le TXID recopié : le plus haut vu reste la référence. Sans apparition au-dessus du recopié, le temps
    depuis la dernière recopie reste la mesure. L'historique est borné."""
    from datetime import datetime, timezone

    from noyau import base_locale

    a = base_locale.Apparitions()
    monkeypatch.setattr(base_locale, "APPARITIONS", a)
    maintenant, mono = 1_800_000_000.0, 50_000.0
    for txid, il_y_a in ((3, 20), (4, 8), (5, 6), (9, 2)):
        a.noter(txid, mono - il_y_a)
    derniere = {"t": maintenant - 0.5}
    reponses = {"POST": {"txid": 12, "replicated_txid": 3},
                "GET": lambda: {"databases": [{"path": "/data/base.db", "last_sync_at": datetime.fromtimestamp(derniere["t"], timezone.utc).isoformat()}]}}
    monkeypatch.setattr(base_locale, "litestream", lambda s, m, r, c=None, delai=3.0: reponses[m]() if callable(reponses[m]) else reponses[m])
    ecart = lambda: base_locale.ecart("/x.sock", "/data/base.db", maintenant=maintenant, monotone=mono)  # noqa: E731
    e = ecart()
    assert (e["ecart_txid"], e["ecart_s"]) == (9, 8.0), e
    # Une notation en retard (le TXID 7, après le 12) ne touche pas l'historique.
    a.noter(7, mono)
    assert ecart()["ecart_s"] == 8.0
    # R2 en panne : Litestream perd sa position et rend 0 ; la référence reste le TXID 3, l'écart l'âge du 4.
    reponses["POST"] = {"txid": 13, "replicated_txid": 0}
    e = ecart()
    assert (e["txid_recopie"], e["ecart_txid"], e["ecart_s"]) == (3, 10, 8.0), e
    # Aucune apparition notée au-dessus du recopié (un noyau qui vient de démarrer) : le temps depuis la dernière recopie.
    b = base_locale.Apparitions()
    monkeypatch.setattr(base_locale, "APPARITIONS", b)
    derniere["t"] = maintenant - 6.0
    reponses["POST"] = {"txid": 20, "replicated_txid": 18}
    assert ecart()["ecart_s"] == 6.0
    reponses["POST"] = {"txid": 20, "replicated_txid": 20}
    assert ecart()["ecart_s"] == 0.0
    for txid in range(1, base_locale.Apparitions.GARDER + 100):
        b.noter(txid, mono)
    assert len(b._vus) == base_locale.Apparitions.GARDER, "l'historique est borné"
