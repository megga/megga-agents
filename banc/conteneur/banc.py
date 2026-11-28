"""Le programme de mesure du conteneur de banc (phase 0, docs/base-cloudflare/phase-0.md).

Bibliothèque standard seulement : l'image est python:3.12-slim, le programme arrive par l'environnement. Il sert
/sante et /banc sur le port 8080. /banc mesure la passerelle (http://base.megga, par l'interception sortante de
l'objet) et, si NEON_HOTE est posé, l'établissement d'une connexion TCP vers Neon : une borne basse de l'aller et retour
d'une instruction Postgres depuis le même conteneur, sans aucun identifiant. Aucune donnée réelle : des lignes
fabriquées.
"""

import http.client
import http.server
import json
import os
import random
import socket
import statistics
import time
import urllib.request
import uuid

HOTE = "base.megga"
INSERT = "INSERT INTO banc_lignes (personne, quand, donnees) VALUES (?, ?, ?)"


def stats(durees):
    if not durees:
        return None
    s = sorted(durees)

    def q(p):
        return round(s[min(len(s) - 1, int(p * len(s)))], 2)

    return {"n": len(s), "p50": q(0.5), "p95": q(0.95), "p99": q(0.99), "max": round(s[-1], 2), "moyenne": round(statistics.fmean(s), 2)}


class Passerelle:
    def __init__(self):
        self.reconnexions = 0
        self._ouvrir()

    def _ouvrir(self):
        self.c = http.client.HTTPConnection(HOTE, 80, timeout=15)

    def appel(self, route, corps):
        data = json.dumps(corps).encode()
        for essai in range(2):
            debut = time.perf_counter()
            try:
                self.c.request("POST", route, body=data, headers={"content-type": "application/json"})
                r = self.c.getresponse()
                brut = r.read()
            except (http.client.HTTPException, OSError):
                self.c.close()
                self._ouvrir()
                self.reconnexions += 1
                if essai:
                    raise
                continue
            duree = (time.perf_counter() - debut) * 1000
            rep = json.loads(brut)
            if not rep.get("ok"):
                raise RuntimeError(f"{route} : {rep.get('genre')} : {rep.get('message')}")
            return rep, duree

    def q(self, sql, params=(), ecrit=False):
        corps = {"sql": sql, "params": list(params)}
        if ecrit:
            corps["idem"] = uuid.uuid4().hex
        return self.appel("/v1/requete", corps)

    def lot(self, instructions):
        return self.appel("/v1/lot", {"instructions": instructions, "idem": uuid.uuid4().hex})


def neon(hote_port, n=20):
    hote, _, port = hote_port.partition(":")
    adresse = socket.getaddrinfo(hote, int(port or 5432), socket.AF_INET, socket.SOCK_STREAM)[0][4]
    durees = []
    for _ in range(n):
        debut = time.perf_counter()
        s = socket.create_connection(adresse, timeout=5)
        durees.append((time.perf_counter() - debut) * 1000)
        s.close()
        time.sleep(0.05)
    return stats(durees)


def trace():
    try:
        with urllib.request.urlopen("https://www.cloudflare.com/cdn-cgi/trace", timeout=5) as r:
            lignes = r.read().decode().splitlines()
        return dict(l.split("=", 1) for l in lignes if l.startswith(("colo=", "loc=")))
    except Exception as e:  # noqa: BLE001
        return {"erreur": type(e).__name__}


def banc(p):
    debut_banc = time.perf_counter()
    r = {"conteneur": {"colo": trace(), "env": {k: v for k, v in os.environ.items() if k.startswith("CLOUDFLARE_")}}}
    b = Passerelle()
    _, r["premier_appel_ms"] = b.q("SELECT 1")
    for _ in range(20):
        b.q("SELECT 1")
    r["select_1"] = stats([b.q("SELECT 1")[1] for _ in range(p.get("simples", 1000))])
    if p.get("court"):
        r["reconnexions"] = b.reconnexions
        r["duree_s"] = round(time.perf_counter() - debut_banc, 1)
        return r

    b.q("CREATE TABLE IF NOT EXISTS banc_lignes (id INTEGER PRIMARY KEY, personne TEXT NOT NULL, quand REAL NOT NULL, donnees TEXT NOT NULL)", ecrit=True)
    b.q("CREATE INDEX IF NOT EXISTS banc_lignes_personne ON banc_lignes (personne, quand)", ecrit=True)
    petit = "x" * 1000
    gros = json.dumps({"messages": ["y" * 900] * 40})  # environ 37 Ko, le run_data moyen mesuré chez Neon
    r["insert_1ko"] = stats([b.q(INSERT, [f"p{i % 20}", time.time(), petit], ecrit=True)[1] for i in range(p.get("ecritures", 300))])
    n = b.q("SELECT max(id) FROM banc_lignes")[0]["lignes"][0][0]
    r["select_par_cle"] = stats([b.q("SELECT donnees FROM banc_lignes WHERE id = ?", [random.randint(1, n)])[1] for _ in range(p.get("lectures", 500))])
    r["select_12_derniers"] = stats(
        [b.q("SELECT id, quand, donnees FROM banc_lignes WHERE personne = ? ORDER BY quand DESC LIMIT 12", [f"p{random.randint(0, 19)}"])[1] for _ in range(p.get("lectures", 500) // 2)]
    )
    r["insert_37ko"] = stats([b.q(INSERT, ["gros", time.time(), gros], ecrit=True)[1] for _ in range(p.get("gros", 30))])
    r["update_1"] = stats([b.q("UPDATE banc_lignes SET quand = ? WHERE id = ?", [time.time(), random.randint(1, n)], ecrit=True)[1] for _ in range(p.get("ecritures", 300) // 2)])
    r["lot_5_insert"] = stats([b.lot([{"sql": INSERT, "params": ["lot", time.time(), petit]}] * 5)[1] for _ in range(p.get("lots", 50))])

    # Un tour imité : 25 instructions, dont 7 écritures (états, contacts, fil, journal, tour d'Agno).
    tours = []
    for t in range(p.get("tours", 50)):
        personne = f"p{t % 20}"
        debut = time.perf_counter()
        for k in range(p.get("par_tour", 25)):
            if k in (3, 7, 11, 15, 18, 21, 24):
                b.q(INSERT, [personne, time.time(), petit], ecrit=True)
            elif k % 2:
                b.q("SELECT id, quand, donnees FROM banc_lignes WHERE personne = ? ORDER BY quand DESC LIMIT 12", [personne])
            else:
                b.q("SELECT donnees FROM banc_lignes WHERE id = ?", [random.randint(1, n)])
        tours.append((time.perf_counter() - debut) * 1000)
    r["tour_25_instructions"] = stats(tours)
    if os.environ.get("NEON_HOTE"):
        try:
            r["neon_tcp_connexion"] = neon(os.environ["NEON_HOTE"])
        except Exception as e:  # noqa: BLE001
            r["neon_tcp_connexion"] = {"erreur": type(e).__name__}
    r["reconnexions"] = b.reconnexions
    r["duree_s"] = round(time.perf_counter() - debut_banc, 1)
    return r


class Gestion(http.server.BaseHTTPRequestHandler):
    def _rendre(self, code, corps):
        brut = json.dumps(corps).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(brut)))
        self.end_headers()
        self.wfile.write(brut)

    def do_GET(self):
        if self.path == "/sante":
            self._rendre(200, {"ok": True})
        else:
            self._rendre(404, {"ok": False})

    def do_POST(self):
        if self.path != "/banc":
            return self._rendre(404, {"ok": False})
        n = int(self.headers.get("content-length") or 0)
        try:
            p = json.loads(self.rfile.read(n) or b"{}")
            self._rendre(200, {"ok": True, **banc(p)})
        except Exception as e:  # noqa: BLE001
            self._rendre(500, {"ok": False, "erreur": f"{type(e).__name__} : {e}"[:500]})

    def log_message(self, *args):
        pass


http.server.ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8080"))), Gestion).serve_forever()
