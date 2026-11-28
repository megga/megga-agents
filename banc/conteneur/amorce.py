"""L'amorce du conteneur de l'option B (phase 0 bis, docs/base-cloudflare/phase-0.md).

Bibliothèque standard seulement. Dans l'ordre :
1. télécharge Litestream depuis sa release GitHub et refuse un binaire dont l'empreinte SHA-256 n'est pas celle publiée ;
2. restaure la base depuis la recopie (http://r2.megga, l'interception de l'objet ; le conteneur n'a aucune clé) ;
   si la restauration échoue alors qu'une recopie existe, la base n'est PAS ouverte : repartir d'une base vide
   ferait d'elle la recopie la plus récente et effacerait, en pratique, les données du client ;
3. lance `litestream replicate -exec` avec le programme de mesure, et relaie SIGTERM à Litestream, qui fait sa
   dernière recopie avant de s'arrêter.
"""

import hashlib
import io
import json
import os
import signal
import subprocess
import sys
import tarfile
import time
import urllib.request

VERSION = os.environ["LITESTREAM_VERSION"]
EMPREINTE = os.environ["LITESTREAM_SHA256"]
URL = f"https://github.com/benbjohnson/litestream/releases/download/v{VERSION}/litestream-{VERSION}-linux-x86_64.tar.gz"
LITESTREAM = "/usr/local/bin/litestream"
CONFIG = "/etc/litestream.yml"
BASE = "/data/base.db"
RAPPORT = "/data/restauration.json"
JOURNAL = "/data/litestream.log"

os.makedirs("/data", exist_ok=True)
os.makedirs("/app", exist_ok=True)
with open("/app/b.py", "w", encoding="utf-8") as f:
    f.write(os.environ["BANC_B"])
with open(CONFIG, "w", encoding="utf-8") as f:
    f.write(
        """dbs:
  - path: /data/base.db
    monitor-interval: 1s
    busy-timeout: 5s
    replica:
      type: s3
      bucket: megga
      path: base
      endpoint: http://r2.megga
      region: auto
      force-path-style: true
      access-key-id: banc
      secret-access-key: banc
      sync-interval: 1s
"""
    )

rapport = {"version": VERSION}
debut = time.time()
brut = urllib.request.urlopen(URL, timeout=120).read()
rapport["telechargement_s"] = round(time.time() - debut, 2)
rapport["empreinte_ok"] = hashlib.sha256(brut).hexdigest() == EMPREINTE
if not rapport["empreinte_ok"]:
    rapport["refus"] = "empreinte de Litestream inattendue : binaire refusé"
else:
    with tarfile.open(fileobj=io.BytesIO(brut)) as t:
        membre = next(m for m in t.getmembers() if os.path.basename(m.name) == "litestream" and m.isfile())
        with open(LITESTREAM, "wb") as f:
            f.write(t.extractfile(membre).read())
    os.chmod(LITESTREAM, 0o755)
    debut = time.time()
    r = subprocess.run([LITESTREAM, "restore", "-config", CONFIG, "-if-db-not-exists", "-if-replica-exists", BASE], capture_output=True, text=True, timeout=600)
    rapport["restauration_s"] = round(time.time() - debut, 2)
    rapport["restauration_code"] = r.returncode
    rapport["restauration_journal"] = (r.stdout + r.stderr)[-3000:]
    rapport["base_presente"] = os.path.exists(BASE)
    rapport["base_octets"] = os.path.getsize(BASE) if os.path.exists(BASE) else 0
    if r.returncode != 0:
        rapport["refus"] = "restauration en échec : la base n'est pas ouverte"
with open(RAPPORT, "w", encoding="utf-8") as f:
    json.dump(rapport, f)

if rapport.get("refus"):
    # Le programme sert seulement /sante et /verifier, qui disent le refus ; aucune base n'est ouverte.
    os.execv(sys.executable, [sys.executable, "-u", "/app/b.py"])

proc = subprocess.Popen([LITESTREAM, "replicate", "-config", CONFIG, "-exec", "python3 -u /app/b.py"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)


def relayer(signum, _frame):
    proc.send_signal(signum)


signal.signal(signal.SIGTERM, relayer)
signal.signal(signal.SIGINT, relayer)
with open(JOURNAL, "a", encoding="utf-8") as journal:
    for ligne in proc.stdout:
        sys.stdout.write(ligne)
        journal.write(ligne)
        journal.flush()
sys.exit(proc.wait())
