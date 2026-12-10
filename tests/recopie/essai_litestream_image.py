"""Le vrai Litestream de l'image, lancé comme l'amorce le lance (noyau/amorce.py) : sous l'utilisateur agent, son binaire
exécutable mais illisible (root, 0711), sa configuration lue par /dev/fd. Il doit démarrer, annoncer sa recopie, puis
s'arrêter proprement sur SIGTERM. La réserve n'existe pas ici : seul le démarrage se joue.

  docker run --rm -i --user agent --read-only --tmpfs /tmp -e HOME=/tmp <image> python - < ce fichier"""

import os
import signal
import subprocess
import time

from noyau import amorce

assert os.access(amorce.LITESTREAM, os.X_OK) and not os.access(amorce.LITESTREAM, os.R_OK), "le binaire doit être en 0711"
version = subprocess.run([amorce.LITESTREAM, "version"], capture_output=True, text=True, timeout=60).stdout.strip()
print("litestream", version, "sous l'uid", os.getuid(), flush=True)
assert version == "0.5.18", version
fd = amorce.tube(amorce.configuration("/tmp/essai.db", 1, "essai"))
p = subprocess.Popen([amorce.LITESTREAM, "replicate", "-no-expand-env", "-config", f"/dev/fd/{fd}"], pass_fds=(fd,),
                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
os.close(fd)
time.sleep(6)
vivant = p.poll() is None
if vivant:
    p.send_signal(signal.SIGTERM)
try:
    sortie, _ = p.communicate(timeout=60)
except subprocess.TimeoutExpired:
    p.kill()
    sortie, _ = p.communicate()
print(sortie, flush=True)
assert vivant, f"Litestream s'est arrêté seul (code {p.returncode})"
assert "replicating to" in sortie, "Litestream n'a pas annoncé sa recopie : sa configuration n'a pas été lue"
assert p.returncode == 0, f"arrêt sale (code {p.returncode})"
print("Litestream démarre sous l'utilisateur agent et s'arrête proprement")
