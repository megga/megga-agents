"""La capture des opérations S3 de Litestream 0.5.18 à travers la réserve (en local, phase 1).

Usage : python3 scenario.py <litestream> <port> <dossier>
La réserve locale doit tourner (porte/test/outils/serveur-reserve.js) sur <port>.
Écritures continues, une grosse transaction (> 5 Mio, envoi en plusieurs parties), compactages, rétention,
arrêt doux, puis restaurations : à l'identique, à un instant donné, sur une lignée vide, avec -dry-run.
"""

import json
import os
import signal
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.request

LS, PORT, DOSSIER = sys.argv[1], int(sys.argv[2]), sys.argv[3]
os.makedirs(DOSSIER, exist_ok=True)
BASE = os.path.join(DOSSIER, "base.db")
SOCKET = "ls.sock"  # relatif : macOS borne le chemin d'une socket à 104 octets
R = f"http://127.0.0.1:{PORT}"


def http(chemin, methode="GET"):
    req = urllib.request.Request(R + chemin, method=methode)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def config(etat, lignee=None, part_size="5242880"):
    return f"""dbs:
  - path: {BASE}
    monitor-interval: 1s
    busy-timeout: 5s
    replica:
      type: s3
      bucket: recopie
      path: "{lignee or etat['lignee']}"
      endpoint: {R}
      region: auto
      force-path-style: true
      access-key-id: {etat['secret']}
      secret-access-key: {etat['secret']}
      sync-interval: 1s
      part-size: {part_size}
levels:
  - interval: 5s
  - interval: 15s
snapshot:
  interval: 40s
  retention: 1m
l0-retention: 10s
l0-retention-check-interval: 5s
socket:
  enabled: true
  path: {SOCKET}
shutdown-timeout: 30s
shutdown-sync-timeout: 10s
"""


def ecrire_config(texte, nom="ls.yml"):
    chemin = os.path.join(DOSSIER, nom)
    with open(chemin, "w") as f:
        f.write(texte)
    os.chmod(chemin, 0o600)
    return chemin


def main():
    for f in os.listdir(DOSSIER):
        if f.startswith("base.db") or f.startswith(".base.db") or f.endswith(".db"):
            p = os.path.join(DOSSIER, f)
            if os.path.isdir(p):
                import shutil
                shutil.rmtree(p)
            else:
                os.remove(p)
    etat = http("/_etat")
    assert etat["ok"] and etat["secret"], etat
    second = http("/_etat")
    print("secret remis une seule fois :", second["secret"] is None)
    cfg = ecrire_config(config(etat))
    c = sqlite3.connect(BASE, isolation_level=None)
    c.execute("PRAGMA journal_mode=WAL")
    c.execute("PRAGMA synchronous=NORMAL")
    c.execute("PRAGMA wal_autocheckpoint=0")
    c.execute("CREATE TABLE IF NOT EXISTS t (id INTEGER PRIMARY KEY, quand REAL, donnees BLOB)")
    journal = open(os.path.join(DOSSIER, "litestream.log"), "w")
    ls = subprocess.Popen([LS, "replicate", "-config", cfg], stdout=journal, stderr=subprocess.STDOUT, cwd=DOSSIER)
    arret = threading.Event()
    compte = {"n": 0}

    def ecrivain():
        cc = sqlite3.connect(BASE, isolation_level=None, timeout=5)
        while not arret.is_set():
            cc.execute("BEGIN IMMEDIATE")
            cc.execute("INSERT INTO t (quand, donnees) VALUES (?, ?)", (time.time(), os.urandom(500)))
            cc.execute("COMMIT")
            compte["n"] += 1
            time.sleep(0.05)

    th = threading.Thread(target=ecrivain, daemon=True)
    th.start()
    time.sleep(8)
    # Une grosse transaction : un fichier de niveau 0 de plus de 5 Mio, donc un envoi en plusieurs parties.
    c.execute("BEGIN IMMEDIATE")
    for _ in range(12):
        c.execute("INSERT INTO t (quand, donnees) VALUES (?, ?)", (time.time(), os.urandom(1024 * 1024)))
    c.execute("COMMIT")
    print("grosse transaction écrite (12 Mio incompressibles)")
    time.sleep(10)
    # La socket de contrôle : une recopie confirmée, et l'état du démon.
    s = subprocess.run([LS, "sync", "-wait", "-timeout", "20", "-socket", SOCKET, "-json", BASE], capture_output=True, text=True, cwd=DOSSIER)
    print("sync -wait :", s.returncode, s.stdout.strip()[:300], s.stderr.strip()[:300])
    i = subprocess.run([LS, "info", "-json", "-socket", SOCKET], capture_output=True, text=True, cwd=DOSSIER)
    print("info :", i.returncode, i.stdout.strip()[:400])
    time.sleep(75)  # compactages (5 s, 15 s), instantanés (40 s), rétention (1 min, L0 10 s)
    arret.set()
    th.join()
    n_ecrites = compte["n"] + 12
    dernier = c.execute("SELECT max(id) FROM t").fetchone()[0]
    c.close()
    t0 = time.time()
    ls.send_signal(signal.SIGTERM)
    code = ls.wait(timeout=60)
    print(f"arrêt doux de Litestream : code {code} en {time.time() - t0:.2f} s ; {n_ecrites} écritures, dernier id {dernier}")
    print("état de l'objet :", json.dumps(http("/_harnais/etat"))[:600])
    # Les fichiers de la recopie, par niveau.
    ltx = subprocess.run([LS, "ltx", "-config", cfg, "-level", "all", "-json", BASE], capture_output=True, text=True)
    try:
        fichiers = json.loads(ltx.stdout)
        print("ltx :", len(fichiers), "fichiers ; niveaux", sorted({f.get('level') for f in fichiers}))
    except ValueError:
        print("ltx :", ltx.returncode, ltx.stdout[:300], ltx.stderr[:300])
    # Restauration à l'identique, avec vérification d'intégrité et le résumé JSON.
    sortie = os.path.join(DOSSIER, "restauree.db")
    t0 = time.time()
    r = subprocess.run([LS, "restore", "-config", cfg, "-o", sortie, "-integrity-check", "quick", "-json", BASE], capture_output=True, text=True)
    print(f"restore : code {r.returncode} en {time.time() - t0:.2f} s ; stdout {r.stdout.strip()[:500]}")
    if r.returncode == 0:
        cr = sqlite3.connect(sortie)
        print("restaurée : dernier id", cr.execute("SELECT max(id) FROM t").fetchone()[0], "intégrité", cr.execute("PRAGMA integrity_check").fetchone()[0])
        print("tables :", [x[0] for x in cr.execute("SELECT name FROM sqlite_master WHERE type='table'")])
        cr.close()
    print("fichiers après restore :", sorted(os.listdir(DOSSIER)))
    # À un instant donné (les métadonnées d'horodatage, lues par HEAD).
    quand = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - 60))
    r = subprocess.run([LS, "restore", "-config", cfg, "-o", os.path.join(DOSSIER, "instant.db"), "-timestamp", quand, "-json", BASE], capture_output=True, text=True)
    print(f"restore -timestamp {quand} : code {r.returncode} ; {r.stdout.strip()[:300]} {r.stderr.strip()[-300:]}")
    # -dry-run
    r = subprocess.run([LS, "restore", "-config", cfg, "-o", os.path.join(DOSSIER, "essai.db"), "-dry-run", BASE], capture_output=True, text=True)
    print(f"restore -dry-run : code {r.returncode} ; {r.stdout.strip()[:400]}")
    # Un redémarrage : la base locale effacée, restaurée à sa place, puis la recopie reprend (le chemin d'un démarrage).
    import shutil
    for f in os.listdir(DOSSIER):
        if f.startswith("base.db"):
            os.remove(os.path.join(DOSSIER, f))
    shutil.rmtree(os.path.join(DOSSIER, ".base.db-litestream"), ignore_errors=True)
    avant = http("/_harnais/etat")["temoins"]
    r = subprocess.run([LS, "restore", "-config", cfg, "-integrity-check", "quick", "-json", BASE], capture_output=True, text=True)
    txid = json.loads(r.stdout[r.stdout.index("{"):])["txid"] if r.returncode == 0 else None
    print(f"redémarrage : restore code {r.returncode}, txid {txid} ({int(txid, 16) if txid else None}), témoins {avant}")
    print("après restore :", sorted(x for x in os.listdir(DOSSIER) if "base.db" in x))
    journal2 = open(os.path.join(DOSSIER, "litestream2.log"), "w")
    ls = subprocess.Popen([LS, "replicate", "-config", cfg], stdout=journal2, stderr=subprocess.STDOUT, cwd=DOSSIER)
    arret.clear()
    th = threading.Thread(target=ecrivain, daemon=True)
    th.start()
    time.sleep(15)
    arret.set()
    th.join()
    ls.send_signal(signal.SIGTERM)
    print("redémarrage : arrêt code", ls.wait(timeout=60), "; témoins", http("/_harnais/etat")["temoins"])
    journal2.close()
    # Une lignée hors des props : refusée par la réserve.
    hors = ecrire_config(config(etat, lignee="999"), "hors.yml")
    r = subprocess.run([LS, "restore", "-config", hors, "-o", os.path.join(DOSSIER, "hors.db"), BASE], capture_output=True, text=True)
    print(f"restore lignée hors des props : code {r.returncode} ; {r.stderr.strip()[-200:]}")
    # Une lignée vide (neuve, en préparation) : -if-replica-exists rend 0 sans rien écrire.
    http("/_harnais/lignee", "POST")
    http("/_harnais/bail", "POST")
    etat = http("/_etat")
    print("nouvel état :", {k: v for k, v in etat.items() if k != "secret"}, "secret remis :", bool(etat["secret"]))
    vide = ecrire_config(config(etat), "vide.yml")
    r = subprocess.run([LS, "restore", "-config", vide, "-o", os.path.join(DOSSIER, "vide.db"), "-if-replica-exists", "-json", BASE], capture_output=True, text=True)
    print(f"restore lignée vide -if-replica-exists : code {r.returncode} ; existe {os.path.exists(os.path.join(DOSSIER, 'vide.db'))} ; {r.stdout.strip()[:200]} {r.stderr.strip()[-200:]}")
    r = subprocess.run([LS, "restore", "-config", vide, "-o", os.path.join(DOSSIER, "vide2.db"), "-json", BASE], capture_output=True, text=True)
    print(f"restore lignée vide sans -if-replica-exists : code {r.returncode} ; {r.stderr.strip()[-200:]}")
    journal.close()


if __name__ == "__main__":
    main()
