"""Banc (relecture des phases 1 à 3, G1) : l'amorce de production, plus un processus qui tue Litestream (SIGKILL), comme
un manque de mémoire, BANC_TUER_APRES_S secondes après son départ. Il dit l'heure du coup au banc (http://signal.banc),
puis s'en va. L'amorce reste le premier processus du conteneur (os.execv), comme en production (socle/Dockerfile).

Lancé par l'objet du banc (banc/src/phase1.js, l'option tuer_litestream_s), jamais en production.
"""

import os
import signal
import sys
import time
import urllib.request


def litestream() -> list[int]:
    """Les processus « litestream replicate » du conteneur (pas une restauration)."""
    pids = []
    for d in os.listdir("/proc"):
        if not d.isdigit():
            continue
        try:
            with open(f"/proc/{d}/cmdline", "rb") as f:
                args = f.read().split(b"\0")
        except OSError:
            continue
        if args and os.path.basename(args[0]) == b"litestream" and b"replicate" in args:
            pids.append(int(d))
    return pids


if os.fork() == 0:
    delai = float(os.environ.get("BANC_TUER_APRES_S", "45"))
    vu = None
    while True:
        pids = litestream()
        if pids and vu is None:
            vu = time.monotonic()
        if vu is not None and time.monotonic() - vu >= delai:
            try:
                urllib.request.urlopen(urllib.request.Request("http://signal.banc/tue", data=b"", method="POST"), timeout=5).read()
            except Exception:  # noqa: BLE001 (l'heure manquera ; le coup part quand même)
                pass
            for p in litestream():
                os.kill(p, signal.SIGKILL)
            print('{"evt": "banc_litestream_tue"}', flush=True)
            os._exit(0)
        time.sleep(0.2)

os.execv(sys.executable, [sys.executable, "-m", "noyau.amorce"])
