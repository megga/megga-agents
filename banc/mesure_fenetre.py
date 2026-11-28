"""La fenêtre réelle de la restauration à un instant donné (plan de la base chez Cloudflare, 2.2, 2.3 et 7 ; phase 3).

Litestream 0.5.18 garde (code lu le 28.11.2026, store.go, compactor.go, db.go) :
  - les fichiers de niveau 0 (un par recopie, chaque seconde) jusqu'à `l0-retention` après leur compactage au niveau 1 ;
  - les niveaux 1 à 3 (30 s, 5 min, 1 h par défaut) tant qu'ils sont au-dessus du plus vieil instantané gardé ;
  - les instantanés (niveau 9, `snapshot.interval`) pendant `snapshot.retention`.
La fenêtre va donc du plus vieil instantané gardé à maintenant ; sa finesse est celle du niveau 0 pour les dernières
minutes, celle du niveau 1 au-delà.

Cette mesure joue la même mécanique en accéléré (des minutes à la place des jours), avec le vrai Litestream et la vraie
réserve (porte/test/outils/serveur-reserve.js, R2 simulé) : un écrivain ajoute une ligne horodatée toutes les 0,2 s,
puis, pour des instants pris sur toute la durée, une restauration à l'instant (restore -timestamp) dit si l'instant est
dans la fenêtre, et de combien l'état restauré précède l'instant. Rien de privé : des lignes fabriquées.

  .venv/bin/python -I banc/mesure_fenetre.py <litestream> <dossier neuf> <sortie.json> [durée en s]
"""

from __future__ import annotations

import json
import os
import socket
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

RACINE = Path(__file__).resolve().parents[1]
# Les réglages accélérés : le niveau 1 à 5 s (30 s en production), le 2 à 20 s (5 min), le 3 à 60 s (1 h) ; un
# instantané par minute (24 h), gardé 150 s (192 h) ; le niveau 0 gardé 10 s après son compactage (5 min).
ACCELERE = {"l1": "5s", "l2": "20s", "l3": "60s", "instantane": "60s", "retention": "150s", "l0": "10s"}


def port_libre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def lire(url: str, methode: str = "GET") -> dict:
    with urllib.request.urlopen(urllib.request.Request(url, method=methode, data=b"" if methode == "POST" else None), timeout=10) as r:
        return json.load(r)


def configuration(base: Path, port: int, secret: str) -> str:
    a = ACCELERE
    return f"""dbs:
  - path: {base}
    monitor-interval: 1s
    replica:
      type: s3
      bucket: recopie
      path: "1"
      endpoint: http://127.0.0.1:{port}
      region: auto
      force-path-style: true
      access-key-id: {secret}
      secret-access-key: {secret}
      sync-interval: 1s
levels:
  - interval: {a['l1']}
  - interval: {a['l2']}
  - interval: {a['l3']}
snapshot:
  interval: {a['instantane']}
  retention: {a['retention']}
l0-retention: {a['l0']}
l0-retention-check-interval: 2s
"""


def principal(litestream: str, dossier: str, sortie: str, duree: float = 420.0) -> None:
    dossier_p = Path(dossier)
    dossier_p.mkdir(parents=True, exist_ok=False)
    port_harnais = port_libre()
    reserve = subprocess.Popen(["node", "--import", "./test/bouchons/enregistrer.js", "test/outils/serveur-reserve.js", str(port_harnais)],
                               cwd=RACINE / "porte", stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    assert "harnais" in reserve.stdout.readline()
    base = dossier_p / "mesure.db"
    with sqlite3.connect(base) as c:
        c.execute("PRAGMA journal_mode=WAL")
        c.execute("CREATE TABLE t (i INTEGER PRIMARY KEY, quand REAL NOT NULL)")
    d = lire(f"http://127.0.0.1:{port_harnais}/_harnais/demarrer", "POST")
    port = d["port"]
    secret = lire(f"http://127.0.0.1:{port}/_etat")["secret"]
    config = dossier_p / "litestream.yml"
    fd = os.open(config, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(configuration(base, port, secret))
    journal = open(dossier_p / "litestream.log", "w")
    ls = subprocess.Popen([litestream, "replicate", "-config", str(config)], stdout=journal, stderr=subprocess.STDOUT)
    arret = threading.Event()
    debut = time.time()

    def ecrire():
        c = sqlite3.connect(base, isolation_level=None)
        c.execute("PRAGMA busy_timeout=5000")
        i = 0
        while not arret.is_set():
            i += 1
            c.execute("INSERT INTO t (i, quand) VALUES (?, ?)", (i, time.time()))
            time.sleep(0.2)
        c.close()

    t = threading.Thread(target=ecrire)
    t.start()
    time.sleep(duree)
    fin_ecriture = time.time()
    # Les fichiers de la recopie, par niveau, au moment des restaurations.
    niveaux: dict[str, int] = {}
    for o in lire(f"http://127.0.0.1:{port_harnais}/_harnais/objets"):
        n = o["cle"].split("/")[-2]
        niveaux[n] = niveaux.get(n, 0) + 1
    resultats = []
    for age in [5, 10, 20, 40, 60, 90, 120, 150, 180, 210, 240, 300, 360, duree - 5]:
        instant = fin_ecriture - age
        if instant <= debut:
            continue
        cible = dossier_p / f"r-{int(age)}.db"
        iso = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(instant)) + f".{int((instant % 1) * 1000):03d}Z"
        t0 = time.monotonic()
        p = subprocess.run([litestream, "restore", "-config", str(config), "-timestamp", iso, "-o", str(cible), str(base)], capture_output=True, text=True)
        duree_r = round(time.monotonic() - t0, 2)
        if p.returncode != 0:
            resultats.append({"age_s": age, "dans_la_fenetre": False, "restauration_s": duree_r, "erreur": (p.stderr.strip().splitlines() or ["?"])[-1][-120:]})
            continue
        with sqlite3.connect(cible) as c:
            dernier = c.execute("SELECT max(quand) FROM t").fetchone()[0]
        resultats.append({"age_s": age, "dans_la_fenetre": True, "restauration_s": duree_r, "retard_s": round(instant - dernier, 2) if dernier else None})
    arret.set()
    t.join()
    ls.terminate()
    ls.wait(timeout=60)
    reserve.terminate()
    dans = [r for r in resultats if r["dans_la_fenetre"]]
    sortie_d = {
        "quand": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "lieu": "le Mac de développement, la vraie réserve (Node, R2 simulé), Litestream 0.5.18",
        "reglages_acceleres": ACCELERE,
        "duree_ecriture_s": round(fin_ecriture - debut, 1),
        "fichiers_par_niveau": niveaux,
        "restaurations": resultats,
        "fenetre_s": max((r["age_s"] for r in dans), default=0),
        "retard_max_s_niveau0": max((r["retard_s"] for r in dans if r["age_s"] <= 10 and r["retard_s"] is not None), default=None),
        "retard_max_s_au_dela": max((r["retard_s"] for r in dans if r["age_s"] > 10 and r["retard_s"] is not None), default=None),
    }
    Path(sortie).write_text(json.dumps(sortie_d, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({k: sortie_d[k] for k in ("fenetre_s", "retard_max_s_niveau0", "retard_max_s_au_dela", "fichiers_par_niveau")}))


if __name__ == "__main__":
    principal(sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4]) if len(sys.argv) > 4 else 420.0)
