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
if issue in ("ecrit", "en_retard", "juste"):
    open(base, "wb").write(b"SQLite format 3\\0")
txid = {{"ecrit": 5, "en_retard": 3, "juste": 7}}.get(issue, 0)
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
    assert banc.arreter(p)[0] == 0
    # Une réserve muette : refus, jamais une base vide.
    banc.harnais(f"temoin?valeur={temoin}")
    banc.harnais("muette?oui=1")
    p = banc.demarrer(attendre_sante=False, MEGGA_ATTENTE_RESERVE_S="2")
    for _ in range(100):
        statut, s = banc.sonder()
        if s.get("etat") == "refus":
            break
        time.sleep(0.2)
    assert statut == 503 and "muette" in s["raison"], s
    assert not (banc.donnees / "base.db").exists() or (banc.donnees / "base.db").stat().st_size > 0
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


def test_un_service_de_restauration_qui_ne_rend_pas_compte_n_arrete_rien_d_autre(fausse_reserve):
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
