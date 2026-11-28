"""L'image de production sous l'option B, de bout en bout, sur un poste avec Docker (phase 1 du plan de la base chez
Cloudflare, docs/base-cloudflare/README.md, section 7).

  .venv/bin/python tests/recopie/essai_image.py <image>

L'image (socle/Dockerfile : l'amorce, Litestream épinglé, le noyau) tourne comme dans une cellule : la réserve est la
vraie (porte/src/reserve.js, R2 simulé en mémoire), servie sur ce poste et nommée r2.megga.internal dans le conteneur ;
le modèle est un faux Claude. Rien ne sort du poste ; toutes les données sont fabriquées.

Ce qui est vérifié et mesuré :
1. un démarrage à vide, des tours, /sante (base, écart de recopie, place libre) ;
2. un arrêt doux pendant un tour long (docker stop, SIGTERM) : la réponse part, rien n'est perdu, la sortie est propre ;
3. un redémarrage : la restauration vérifiée contre le témoin, la conversation retrouvée ;
4. un conteneur périmé : un successeur démarre, l'ancien voit son bail retiré et s'arrête ;
5. une recopie tronquée (témoin au-dessus) : refus, la base n'est pas ouverte.
"""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import yaml

RACINE = Path(__file__).resolve().parents[2]
IMAGE = sys.argv[1] if len(sys.argv) > 1 else "megga-agents:essai"


def port_libre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def lire(url, methode="GET", corps=None, entetes=None, delai=10.0):
    req = urllib.request.Request(url, data=json.dumps(corps).encode() if corps is not None else None, method=methode,
                                 headers={"content-type": "application/json", **(entetes or {})})
    try:
        with urllib.request.urlopen(req, timeout=delai) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")
    except OSError:
        return 0, {}


class FauxClaude(BaseHTTPRequestHandler):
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


class Essai:
    def __init__(self):
        self.port_harnais = port_libre()
        self.reserve = subprocess.Popen(["node", "--import", "./test/bouchons/enregistrer.js", "test/outils/serveur-reserve.js", str(self.port_harnais)],
                                        cwd=RACINE / "porte", env={**os.environ, "RESERVE_ADRESSE": "0.0.0.0"}, stdout=subprocess.PIPE,
                                        stderr=subprocess.STDOUT, text=True)
        assert "harnais" in self.reserve.stdout.readline()
        self.claude = ThreadingHTTPServer(("0.0.0.0", 0), FauxClaude)
        threading.Thread(target=self.claude.serve_forever, daemon=True).start()
        conf = yaml.safe_load((RACINE / "clients" / "exemple.yaml").read_text())
        conf.pop("whatsapp")
        conf.update(id="essai-image", modeles={"principal": "claude-sonnet-5-5", "secours": None})
        self.conf = json.dumps(conf)
        self.cle = None
        self.n = 0

    def harnais(self, action, methode="POST"):
        return lire(f"http://127.0.0.1:{self.port_harnais}/_harnais/{action}", methode)[1]

    def demarrer(self, attendre=True):
        d = self.harnais("demarrer")
        self.n += 1
        nom = f"essai-recopie-{os.getpid()}-{self.n}"
        port = port_libre()
        env = {"MEGGA_RECOPIE": "1", "MEGGA_RESERVE_URL": f"http://r2.megga.internal:{d['port']}", "DATABASE_URL": "sqlite:////data/base.db",
               "CLIENT_CONFIG": self.conf, "ANTHROPIC_API_KEY": "essai", "ANTHROPIC_BASE_URL": f"http://faux-claude.essai:{self.claude.server_address[1]}",
               "AGNO_TELEMETRY": "false", "INTERNE_TOKEN": "interne", "MEGGA_VERIFICATION_BAIL_S": "2"}
        args = ["docker", "run", "-d", "--name", nom, "-p", f"127.0.0.1:{port}:8080", "--add-host", "r2.megga.internal:host-gateway",
                "--add-host", "faux-claude.essai:host-gateway", "--stop-timeout", "70"]
        for k, v in env.items():
            args += ["-e", f"{k}={v}"]
        subprocess.run(args + [IMAGE], check=True, capture_output=True)
        c = {"nom": nom, "port": port, "debut": time.monotonic()}
        if attendre:
            for _ in range(600):
                statut, s = lire(f"http://127.0.0.1:{port}/sante", delai=2)
                if statut == 200:
                    c["demarrage_s"] = round(time.monotonic() - c["debut"], 1)
                    return c
                if s.get("etat") == "refus":
                    raise AssertionError(f"refus inattendu : {s}")
                time.sleep(0.5)
            raise AssertionError("le conteneur ne répond pas : " + self.journal(c)[-3000:])
        return c

    def journal(self, c):
        return subprocess.run(["docker", "logs", c["nom"]], capture_output=True, text=True).stdout + subprocess.run(["docker", "logs", c["nom"]], capture_output=True, text=True).stderr

    def sante(self, c):
        return lire(f"http://127.0.0.1:{c['port']}/sante", delai=5)

    def message(self, c, texte):
        if self.cle is None:
            sys.path.insert(0, str(RACINE))
            from noyau.api import nouvelle_cle

            self.ident, self.cle, self.empreinte = nouvelle_cle()
        statut, _ = lire(f"http://127.0.0.1:{c['port']}/interne/cles", "POST", {"id": self.ident, "logiciel": "essai", "empreinte": self.empreinte, "par_minute": 30},
                         {"x-megga-interne": "interne"})
        assert statut in (200, 409), statut
        return lire(f"http://127.0.0.1:{c['port']}/api/messages", "POST", {"personne": "patient-1", "texte": texte}, {"authorization": f"Bearer {self.cle}"}, delai=60)

    def arreter(self, c):
        t0 = time.monotonic()
        subprocess.run(["docker", "stop", "-t", "70", c["nom"]], check=True, capture_output=True)
        duree = round(time.monotonic() - t0, 2)
        code = int(subprocess.run(["docker", "inspect", "-f", "{{.State.ExitCode}}", c["nom"]], capture_output=True, text=True).stdout.strip())
        return code, duree

    def fin_de(self, c, delai=60):
        for _ in range(delai * 2):
            r = subprocess.run(["docker", "inspect", "-f", "{{.State.Running}}", c["nom"]], capture_output=True, text=True).stdout.strip()
            if r == "false":
                return True
            time.sleep(0.5)
        return False

    def nettoyer(self):
        for i in range(1, self.n + 1):
            subprocess.run(["docker", "rm", "-f", f"essai-recopie-{os.getpid()}-{i}"], capture_output=True)
        self.reserve.terminate()
        self.claude.shutdown()


def main() -> int:
    e = Essai()
    mesures = {}
    try:
        a = e.demarrer()
        mesures["demarrage_a_vide_s"] = a["demarrage_s"]
        assert e.message(a, "Bonjour, je m'appelle Jeanne.") == (200, {"reponse": "Reçu 1 message(s) de vous."})
        statut, s = e.sante(a)
        assert statut == 200 and "disque_libre_octets" in s["base"], s
        mesures["sante_base"] = s["base"]
        # 2. Un arrêt doux pendant un tour long.
        FauxClaude.attente = 4.0
        reponse = {}
        t = threading.Thread(target=lambda: reponse.update(r=e.message(a, "Comment je m'appelle ?")))
        t.start()
        time.sleep(1.5)
        code, duree = e.arreter(a)
        t.join()
        FauxClaude.attente = 0.0
        mesures["arret_doux"] = {"code": code, "duree_s": duree}
        assert code == 0, e.journal(a)[-2000:]
        assert reponse["r"] == (200, {"reponse": "Reçu 2 message(s) de vous."}), reponse
        temoin = e.harnais("etat", "GET")["temoins"]["1"]
        assert temoin > 0
        # 3. Un redémarrage : la restauration vérifiée, la conversation retrouvée.
        b = e.demarrer()
        mesures["redemarrage_s"] = b["demarrage_s"]
        statut, s = e.sante(b)
        assert s["base"]["txid"] >= temoin, s
        assert e.message(b, "Et maintenant ?") == (200, {"reponse": "Reçu 3 message(s) de vous."})
        restauration = [json.loads(l) for l in e.journal(b).splitlines() if l.startswith('{"evt": "amorce_restauration"')]
        mesures["restauration"] = restauration[-1] if restauration else None
        # 4. Un conteneur périmé : un successeur démarre, l'ancien s'arrête de lui-même.
        t0 = time.monotonic()
        c = e.demarrer()
        assert e.fin_de(b, 60), "l'ancien conteneur sert encore"
        mesures["conteneur_perime_arrete_s"] = round(time.monotonic() - t0, 1)
        arrets = [json.loads(l) for l in e.journal(b).splitlines() if l.startswith('{"evt": "amorce_arret"')]
        assert arrets and "bail" in arrets[0]["raison"], e.journal(b)[-2000:]
        mesures["conteneur_perime_raison"] = arrets[0]["raison"]
        assert e.message(c, "Toujours là ?")[0] == 200
        code, duree = e.arreter(c)
        mesures["arret_doux_successeur"] = {"code": code, "duree_s": duree}
        # 5. Une recopie tronquée : refus, rien d'ouvert.
        temoin = e.harnais("etat", "GET")["temoins"]["1"]
        e.harnais(f"temoin?valeur={temoin + 25}")
        d = e.demarrer(attendre=False)
        for _ in range(240):
            statut, s = e.sante(d)
            if s.get("etat") == "refus":
                break
            time.sleep(0.5)
        assert statut == 503 and "en retard sur le témoin" in s["raison"], s
        mesures["refus_recopie_tronquee"] = s["raison"]
        e.arreter(d)
        print(json.dumps(mesures, ensure_ascii=False, indent=1))
        print("Essai réussi.")
        return 0
    finally:
        e.nettoyer()


if __name__ == "__main__":
    sys.exit(main())
