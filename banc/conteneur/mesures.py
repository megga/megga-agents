"""Les mesures de la phase 1 sur le banc, dans l'image de production (docs/base-cloudflare/phase-1.md).

Lancé par le banc à la place de l'amorce (son point d'entrée), dans un conteneur « basic » de la cellule « mesures » :
1. la place libre sur le disque du conteneur (/data et /) ;
2. la taille maximale d'une requête interceptée (http://mesure.banc, qui compte les octets reçus) ;
3. un envoi en plusieurs parties à travers la réserve : une base de 40 Mio incompressibles, recopiée une fois par
   Litestream avec la configuration de production (noyau/amorce.py), puis restaurée et comparée ligne à ligne.
Le résultat est servi en JSON sur le port 8080 (GET /resultat). Aucune donnée réelle.
"""

import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from noyau import amorce

R = {"etat": "en cours"}


class Gestion(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        corps = json.dumps(R).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def log_message(self, *_):
        pass


def place():
    d = {}
    for chemin in ("/data", "/"):
        u = shutil.disk_usage(chemin)
        d[chemin] = {"total": u.total, "libre": u.free, "pris": u.used}
    return d


def taille_max():
    """Des corps de taille croissante vers l'interception de mesure ; rend ce qui passe et ce qui échoue."""
    essais = []
    for mio in (16, 32, 64, 96, 100, 101, 128):
        n = mio * 1024 * 1024
        debut = time.monotonic()
        try:
            req = urllib.request.Request("http://mesure.banc/corps", data=b"\0" * n, method="PUT", headers={"content-length": str(n)})
            with urllib.request.urlopen(req, timeout=120) as r:
                recu = json.load(r).get("octets")
            essais.append({"mio": mio, "ok": recu == n, "recu": recu, "s": round(time.monotonic() - debut, 2)})
        except Exception as e:  # noqa: BLE001
            essais.append({"mio": mio, "ok": False, "erreur": f"{type(e).__name__} : {str(e)[:120]}", "s": round(time.monotonic() - debut, 2)})
    return essais


def multipart():
    etat = amorce.etat_reserve()
    base = "/data/gros.db"
    amorce.effacer_local(base)
    c = sqlite3.connect(base, isolation_level=None)
    c.execute("PRAGMA journal_mode=WAL")
    c.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, donnees BLOB NOT NULL, empreinte TEXT NOT NULL)")
    c.execute("BEGIN")
    for _ in range(40):
        d = os.urandom(1024 * 1024)
        c.execute("INSERT INTO t (donnees, empreinte) VALUES (?, ?)", (d, hashlib.sha256(d).hexdigest()))
    c.execute("COMMIT")
    c.close()
    octets_base = os.path.getsize(base) + (os.path.getsize(base + "-wal") if os.path.exists(base + "-wal") else 0)
    fd = amorce.tube(amorce.configuration(base, etat["lignee"], etat["secret"]))
    debut = time.monotonic()
    r = subprocess.run([amorce.LITESTREAM, "replicate", "-once", "-no-expand-env", "-config", f"/dev/fd/{fd}"], pass_fds=(fd,), capture_output=True, text=True, timeout=900)
    os.close(fd)
    recopie_s = round(time.monotonic() - debut, 2)
    if r.returncode != 0:
        return {"ok": False, "etape": "recopie", "code": r.returncode, "journal": r.stderr[-1500:]}
    temoin = json.load(urllib.request.urlopen(amorce.RESERVE + "/_etat", timeout=10)).get("temoin")
    sortie = "/data/verif.db"
    amorce.effacer_local(sortie)
    debut = time.monotonic()
    resume = amorce.restaurer(sortie, etat["lignee"], temoin or 1, etat["secret"])
    restauration_s = round(time.monotonic() - debut, 2)
    v = sqlite3.connect(sortie)
    n = fausses = 0
    for d, e in v.execute("SELECT donnees, empreinte FROM t"):
        n += 1
        fausses += hashlib.sha256(d).hexdigest() != e
    integrite = v.execute("PRAGMA integrity_check").fetchone()[0]
    return {"ok": n == 40 and fausses == 0 and integrite == "ok", "octets_base": octets_base, "recopie_s": recopie_s, "restauration_s": restauration_s,
            "txid": resume["txid"], "temoin": temoin, "lignes": n, "fausses": fausses, "integrite": integrite, "journal": r.stderr[-600:]}


def principal():
    threading.Thread(target=ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8080"))), Gestion).serve_forever, daemon=True).start()
    R["place_avant"] = place()
    R["taille_max"] = taille_max()
    try:
        R["multipart"] = multipart()
    except amorce.Refus as e:
        R["multipart"] = {"ok": False, "refus": str(e)}
    except Exception as e:  # noqa: BLE001
        R["multipart"] = {"ok": False, "erreur": f"{type(e).__name__} : {str(e)[:300]}"}
    R["place_apres"] = place()
    R["etat"] = "fini"
    while True:
        time.sleep(3600)


if __name__ == "__main__":
    principal()
