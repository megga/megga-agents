"""Le processus de l'agent face aux autres processus du même utilisateur (relecture de sécurité du 10.12.2026)."""

import ctypes
import sys

PR_SET_DUMPABLE = 4


def non_dumpable() -> bool:
    """Le processus devient non « dumpable » : un autre processus du même utilisateur (le processus à part qui décode les
    PDF reçus, packs/immobilier/isolement.py) ne lit plus son environnement (/proc/<pid>/environ, les clés du conteneur),
    sa mémoire, ni ne s'y attache. Hérité par fork, remis à zéro par execve : l'amorce et le noyau l'appellent chacun à
    leur démarrage. Rend True s'il s'est appliqué (sous Linux seulement)."""
    if not sys.platform.startswith("linux"):
        return False
    try:
        return ctypes.CDLL(None, use_errno=True).prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) == 0
    except (OSError, AttributeError):
        return False
