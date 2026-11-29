"""Le programme de mesure du conteneur de l'option B (phase 0 bis, docs/base-cloudflare/phase-0.md).

Bibliothèque standard seulement. La base est un fichier SQLite local (/data/base.db, WAL), que Litestream recopie en
continu. Sert, sur le port 8080 :
- GET /sante, /progres (la dernière écriture validée), /verifier (ce que contient la base), /journal (Litestream) ;
- POST /banc (latence locale), /ecrire (un écrivain continu, une ligne numérotée par transaction), /stop.
Aucune donnée réelle : des lignes fabriquées.
"""

import base64
import hashlib
import http.server
import json
import os
import random
import sqlite3
import statistics
import threading
import time
import zlib

BASE = "/data/base.db"
RAPPORT = "/data/restauration.json"
JOURNAL = "/data/litestream.log"
INSERT = "INSERT INTO banc_lignes (personne, quand, donnees) VALUES (?, ?, ?)"

try:
    with open(RAPPORT, encoding="utf-8") as f:
        RESTAURATION = json.load(f)
except (OSError, ValueError):
    RESTAURATION = {}
REFUS = RESTAURATION.get("refus")

verrou = threading.Lock()
etat = {"seq": 0, "quand": 0.0, "ecrites": 0, "actif": False, "erreur": None}


def connexion():
    c = sqlite3.connect(BASE, timeout=5, isolation_level=None, check_same_thread=False)
    c.execute("PRAGMA journal_mode=WAL")
    c.execute("PRAGMA synchronous=NORMAL")
    c.execute("PRAGMA busy_timeout=5000")
    return c


def preparer():
    c = connexion()
    c.execute("CREATE TABLE IF NOT EXISTS ecritures (seq INTEGER PRIMARY KEY, quand REAL NOT NULL, donnees TEXT NOT NULL)")
    c.execute("CREATE TABLE IF NOT EXISTS banc_lignes (id INTEGER PRIMARY KEY, personne TEXT NOT NULL, quand REAL NOT NULL, donnees TEXT NOT NULL)")
    c.execute("CREATE INDEX IF NOT EXISTS banc_lignes_personne ON banc_lignes (personne, quand)")
    if "empreinte" not in [r[1] for r in c.execute("PRAGMA table_info(ecritures)")]:
        c.execute("ALTER TABLE ecritures ADD COLUMN empreinte TEXT")
    etat["seq"] = c.execute("SELECT coalesce(max(seq), 0) FROM ecritures").fetchone()[0]
    c.close()


def stats(durees):
    if not durees:
        return None
    s = sorted(durees)

    def q(p):
        return round(s[min(len(s) - 1, int(p * len(s)))], 3)

    return {"n": len(s), "p50": q(0.5), "p95": q(0.95), "p99": q(0.99), "max": round(s[-1], 3), "moyenne": round(statistics.fmean(s), 3)}


def chrono(fonction):
    debut = time.perf_counter()
    fonction()
    return (time.perf_counter() - debut) * 1000


def ecrivain(par_seconde, taille, aleatoire=False):
    c = connexion()
    donnees = "z" * taille
    pas = 1.0 / par_seconde
    while etat["actif"]:
        debut = time.perf_counter()
        seq = etat["seq"] + 1
        quand = time.time()
        empreinte = None
        if aleatoire:  # incompressible : le pire cas pour la recopie et la restauration ; l'empreinte vérifie le contenu
            donnees = base64.b64encode(os.urandom(taille * 3 // 4)).decode()
            empreinte = hashlib.sha256(donnees.encode()).hexdigest()
        try:
            c.execute("BEGIN IMMEDIATE")
            c.execute("INSERT INTO ecritures (seq, quand, donnees, empreinte) VALUES (?, ?, ?, ?)", (seq, quand, donnees, empreinte))
            c.execute("COMMIT")
        except sqlite3.Error as e:
            etat["erreur"] = f"{type(e).__name__} : {e}"
            try:
                c.execute("ROLLBACK")
            except sqlite3.Error:
                pass
            time.sleep(0.05)
            continue
        with verrou:
            etat["seq"], etat["quand"] = seq, quand
            etat["ecrites"] += 1
        reste = pas - (time.perf_counter() - debut)
        if reste > 0:
            time.sleep(reste)
    c.close()


def banc_local(p):
    c = connexion()
    petit, gros = "x" * 1000, json.dumps({"messages": ["y" * 900] * 40})
    r = {"select_1": stats([chrono(lambda: c.execute("SELECT 1").fetchall()) for _ in range(p.get("simples", 1000))])}

    def inserer(personne, donnees):
        c.execute("BEGIN")
        c.execute(INSERT, (personne, time.time(), donnees))
        c.execute("COMMIT")

    r["insert_1ko"] = stats([chrono(lambda i=i: inserer(f"p{i % 20}", petit)) for i in range(p.get("ecritures", 300))])
    n = c.execute("SELECT max(id) FROM banc_lignes").fetchone()[0]
    r["select_par_cle"] = stats([chrono(lambda: c.execute("SELECT donnees FROM banc_lignes WHERE id = ?", (random.randint(1, n),)).fetchall()) for _ in range(500)])
    r["select_12_derniers"] = stats(
        [chrono(lambda: c.execute("SELECT id, quand, donnees FROM banc_lignes WHERE personne = ? ORDER BY quand DESC LIMIT 12", (f"p{random.randint(0, 19)}",)).fetchall()) for _ in range(250)]
    )
    r["insert_37ko"] = stats([chrono(lambda: inserer("gros", gros)) for _ in range(30)])

    def tour(personne):
        for k in range(25):
            if k in (3, 7, 11, 15, 18, 21, 24):
                inserer(personne, petit)
            elif k % 2:
                c.execute("SELECT id, quand, donnees FROM banc_lignes WHERE personne = ? ORDER BY quand DESC LIMIT 12", (personne,)).fetchall()
            else:
                c.execute("SELECT donnees FROM banc_lignes WHERE id = ?", (random.randint(1, n),)).fetchall()

    r["tour_25_instructions"] = stats([chrono(lambda t=t: tour(f"p{t % 20}")) for t in range(p.get("tours", 50))])
    c.close()
    return r


def verifier():
    if REFUS:
        return {"ok": False, "refus": REFUS, "restauration": RESTAURATION}
    c = connexion()
    seq, quand = c.execute("SELECT seq, quand FROM ecritures ORDER BY seq DESC LIMIT 1").fetchone() or (0, None)
    n = c.execute("SELECT count(*) FROM ecritures").fetchone()[0]
    trous = c.execute("SELECT count(*) FROM ecritures e WHERE e.seq > 1 AND NOT EXISTS (SELECT 1 FROM ecritures p WHERE p.seq = e.seq - 1)").fetchone()[0]
    integrite = c.execute("PRAGMA integrity_check").fetchone()[0]
    # Le contenu, pas seulement la structure : chaque ligne aléatoire porte l'empreinte de ses données.
    controlees = fausses = 0
    for donnees, empreinte in c.execute("SELECT donnees, empreinte FROM ecritures WHERE empreinte IS NOT NULL"):
        controlees += 1
        fausses += hashlib.sha256(donnees.encode()).hexdigest() != empreinte
    octets_donnees = c.execute("SELECT coalesce(sum(length(donnees)), 0) FROM ecritures").fetchone()[0]
    # Les grosses lignes sans empreinte : leur taux de compression dit si elles étaient aléatoires (environ 0,75) ou répétées.
    grosses = c.execute("SELECT donnees FROM ecritures WHERE empreinte IS NULL AND length(donnees) > 10000 ORDER BY random() LIMIT 10").fetchall()
    taux = round(statistics.fmean(len(zlib.compress(d.encode())) / len(d) for (d,) in grosses), 3) if grosses else None
    n_grosses = c.execute("SELECT count(*) FROM ecritures WHERE empreinte IS NULL AND length(donnees) > 10000").fetchone()[0]
    c.close()
    return {
        "ok": True, "max_seq": seq, "quand_max": quand, "lignes": n, "trous": trous, "integrite": integrite, "lignes_controlees": controlees,
        "lignes_fausses": fausses, "octets_donnees": octets_donnees, "base_octets": os.path.getsize(BASE), "restauration": RESTAURATION,
        "grosses_sans_empreinte": n_grosses, "taux_compression_grosses": taux,
    }


def journal(n=40):
    try:
        with open(JOURNAL, encoding="utf-8") as f:
            return f.readlines()[-n:]
    except OSError:
        return []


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
            return self._rendre(200, {"ok": True, "refus": REFUS})
        if self.path == "/progres":
            with verrou:
                return self._rendre(200, {"ok": True, "seq": etat["seq"], "quand": etat["quand"], "ecrites": etat["ecrites"], "erreur": etat["erreur"], "maintenant": time.time()})
        if self.path == "/verifier":
            return self._rendre(200, verifier())
        if self.path == "/journal":
            return self._rendre(200, {"ok": True, "lignes": journal()})
        self._rendre(404, {"ok": False})

    def do_POST(self):
        n = int(self.headers.get("content-length") or 0)
        p = json.loads(self.rfile.read(n) or b"{}")
        if REFUS:
            return self._rendre(409, {"ok": False, "refus": REFUS})
        try:
            if self.path == "/banc":
                return self._rendre(200, {"ok": True, **banc_local(p)})
            if self.path == "/ecrire":
                if not etat["actif"]:
                    etat["actif"] = True
                    threading.Thread(target=ecrivain, args=(p.get("par_seconde", 50), p.get("taille", 500), p.get("aleatoire", False)), daemon=True).start()
                return self._rendre(200, {"ok": True, "seq": etat["seq"]})
            if self.path == "/stop":
                etat["actif"] = False
                return self._rendre(200, {"ok": True, "seq": etat["seq"]})
        except Exception as e:  # noqa: BLE001
            return self._rendre(500, {"ok": False, "erreur": f"{type(e).__name__} : {e}"[:500]})
        self._rendre(404, {"ok": False})

    def log_message(self, *args):
        pass


if not REFUS:
    preparer()
http.server.ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8080"))), Gestion).serve_forever()
