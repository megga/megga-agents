"""L'isolement du processus à part qui décode les PDF et les photos reçus (photos_pdf.py).

Un PDF reçu vient de n'importe qui. Une faille d'un décodeur (Pillow, OpenJPEG, libjpeg, zlib, pypdf) donnerait le
processus à part à celui qui l'a écrit. Ce processus tourne sous l'utilisateur de l'agent (uid 10001, socle/Dockerfile) :
sans isolement, il lirait /proc/<agent>/environ (les clés que photos_pdf._environnement lui retire), la base, les PDF
des autres conversations, et il aurait le réseau (relecture de sécurité du 10.12.2026).

Sous Linux, avant d'ouvrir le PDF, le processus à part se ferme lui-même : par seccomp toujours, et par Landlock quand
le noyau l'a (5.13 et plus). `isoler` rend les couches réellement appliquées, que l'agent lit à chaque passage
(photos_pdf._isole) ; sans Landlock, le processus n'est fermé que par seccomp, sauf si MEGGA_PDF_LANDLOCK_EXIGE=1 : le
passage est alors refusé.

- Landlock : il ne lit plus que l'interpréteur et ses bibliothèques, en lecture seule, et n'écrit
  que dans le dossier de sa demande. Ni /proc, ni /data, ni les autres dossiers du dossier temporaire. Avec l'ABI 4,
  aucune connexion TCP ; avec l'ABI 6, aucun signal hors de lui-même. Un noyau sans Landlock laisse cette couche de côté.
- seccomp, toujours (le processus refuse de travailler sans) : aucun socket, ni ptrace, ni lecture de la mémoire d'un
  autre processus, ni signal à un autre processus (kill(0), kill(-1) compris), ni execve, ni io_uring, ni espaces de
  noms. Le filtre tue le processus s'il appelle le noyau par une autre architecture (int 0x80, x32).

De leur côté, l'amorce et le noyau se rendent non « dumpable » dès leur démarrage (noyau/processus.py) : même sans
Landlock, un processus du même utilisateur ne lit plus leur environnement ni leur mémoire.

Un utilisateur à part pour ce processus demanderait un binaire setuid ou des droits que le conteneur n'a pas, et Docker
refuse unshare (espaces de noms) sans CAP_SYS_ADMIN : mesuré le 10.12.2026, ni l'un ni l'autre n'est retenu.

Hors de Linux (macOS, en local), rien ne s'applique : `isoler` rend une liste vide.
"""

from __future__ import annotations

import ctypes
import os
import platform
import struct
import sys
import threading
from pathlib import Path

PR_SET_NO_NEW_PRIVS = 38
PR_SET_SECCOMP = 22
SECCOMP_MODE_FILTER = 2
SECCOMP_RET_KILL_PROCESS = 0x80000000
SECCOMP_RET_ERRNO = 0x00050000
SECCOMP_RET_ALLOW = 0x7FFF0000
EPERM = 1

# Les architectures, leur numéro d'audit et leurs appels système (arch/x86/entry/syscalls/syscall_64.tbl,
# include/uapi/asm-generic/unistd.h). « refuses » : EPERM. « vers_soi » : permis vers le processus lui-même seulement
# (premier argument), « vers_soi_ou_0 » aussi vers 0 (« moi » pour prlimit64). clone : jamais de nouvel espace de noms ;
# clone3, dont les drapeaux sont hors d'atteinte du filtre : ENOSYS (la libc se rabat sur clone).
_ARCHS = {
    "x86_64": {
        "audit": 0xC000003E,
        "refuses": {"socket": 41, "socketpair": 53, "connect": 42, "ptrace": 101, "process_vm_readv": 310,
                    "process_vm_writev": 311, "tkill": 200, "rt_sigqueueinfo": 129, "rt_tgsigqueueinfo": 297,
                    "pidfd_open": 434, "pidfd_send_signal": 424, "pidfd_getfd": 438, "execve": 59, "execveat": 322,
                    "unshare": 272, "setns": 308, "mount": 165, "keyctl": 250, "add_key": 248, "request_key": 249,
                    "bpf": 321, "perf_event_open": 298, "userfaultfd": 323, "io_uring_setup": 425,
                    "io_uring_enter": 426, "io_uring_register": 427, "link": 86, "linkat": 265, "symlink": 88,
                    "symlinkat": 266, "setpriority": 141, "sched_setparam": 142, "sched_setscheduler": 144,
                    "sched_setaffinity": 203, "sched_setattr": 314, "ioprio_set": 251, "migrate_pages": 256,
                    "move_pages": 279, "kcmp": 312, "get_robust_list": 274, "process_madvise": 440,
                    "process_mrelease": 448},
        "vers_soi": {"kill": 62, "tgkill": 234},
        "vers_soi_ou_0": {"prlimit64": 302},
        "clone": 56, "clone3": 435,
        "x32": True,
    },
    "aarch64": {
        "audit": 0xC00000B7,
        "refuses": {"socket": 198, "socketpair": 199, "connect": 203, "ptrace": 117, "process_vm_readv": 270,
                    "process_vm_writev": 271, "tkill": 130, "rt_sigqueueinfo": 138, "rt_tgsigqueueinfo": 240,
                    "pidfd_open": 434, "pidfd_send_signal": 424, "pidfd_getfd": 438, "execve": 221, "execveat": 281,
                    "unshare": 97, "setns": 268, "mount": 40, "keyctl": 219, "add_key": 217, "request_key": 218,
                    "bpf": 280, "perf_event_open": 241, "userfaultfd": 282, "io_uring_setup": 425,
                    "io_uring_enter": 426, "io_uring_register": 427, "linkat": 37, "symlinkat": 36,
                    "setpriority": 140, "sched_setparam": 118, "sched_setscheduler": 119, "sched_setaffinity": 122,
                    "sched_setattr": 274, "ioprio_set": 30, "migrate_pages": 238, "move_pages": 239, "kcmp": 272,
                    "get_robust_list": 100, "process_madvise": 440, "process_mrelease": 448},
        "vers_soi": {"kill": 129, "tgkill": 131},
        "vers_soi_ou_0": {"prlimit64": 261},
        "clone": 220, "clone3": 435,
        "x32": False,
    },
}
# Les drapeaux CLONE_NEWNS, NEWCGROUP, NEWUTS, NEWIPC, NEWUSER, NEWPID, NEWNET.
_CLONE_NEW = 0x7E020000
ENOSYS = 38

# Landlock (include/uapi/linux/landlock.h) : les mêmes numéros d'appel système sur les deux architectures.
_LANDLOCK_CREER, _LANDLOCK_REGLE, _LANDLOCK_RESTREINDRE = 444, 445, 446
_LANDLOCK_VERSION = 1
_REGLE_CHEMIN = 1
_LIRE_FICHIER, _ECRIRE_FICHIER, _LIRE_DOSSIER = 1 << 2, 1 << 1, 1 << 3
_SUPPRIMER_FICHIER, _CREER_FICHIER = 1 << 5, 1 << 8
_TRONQUER = 1 << 14  # ABI 3
_TOUT_FS = {1: (1 << 13) - 1, 2: (1 << 14) - 1, 3: (1 << 15) - 1, 4: (1 << 15) - 1, 5: (1 << 16) - 1}
_TCP = (1 << 0) | (1 << 1)  # ABI 4 : bind et connect
_PORTEES = (1 << 0) | (1 << 1)  # ABI 6 : sockets abstraits et signaux

# Ce que le processus lit après s'être fermé : l'interpréteur, ses modules (importés tard par pypdf et Pillow) et les
# bibliothèques système qu'ils chargent.
_SYSTEME = ("/usr", "/lib", "/lib64")


class Impossible(RuntimeError):
    """Le processus à part ne s'est pas fermé : il ne traite rien."""


def _libc():
    return ctypes.CDLL(None, use_errno=True)


def filtre(machine: str, pid: int) -> bytes:
    """Le programme BPF du filtre seccomp pour `machine`, le processus à part étant `pid`. Écrit avec des étiquettes :
    chaque saut vise une étiquette, résolue à la fin (un saut BPF compte les instructions qui suivent)."""
    a = _ARCHS[machine]
    LD, JEQ, JGE, JSET, RET = 0x20, 0x15, 0x35, 0x45, 0x06  # BPF_LD|W|ABS, BPF_JMP|JEQ/JGE/JSET|K, BPF_RET|K
    NR, ARCH, ARG0_BAS, ARG0_HAUT = 0, 4, 16, 20  # struct seccomp_data, petit-boutiste
    p: list = []

    def i(code, k, vrai=0, faux=0):
        p.append([code, vrai, faux, k])

    def etiquette(nom):
        p.append(nom)

    i(LD, ARCH)
    i(JEQ, a["audit"], "arch_ok")
    i(RET, SECCOMP_RET_KILL_PROCESS)
    etiquette("arch_ok")
    i(LD, NR)
    if a["x32"]:
        i(JGE, 0x40000000, "tuer")
    for nr in sorted(set(a["refuses"].values())):
        i(JEQ, nr, "refus")
    i(JEQ, a["clone3"], "enosys")
    i(JEQ, a["clone"], "clone")
    for nr in a["vers_soi"].values():
        i(JEQ, nr, "soi")
    for nr in a["vers_soi_ou_0"].values():
        i(JEQ, nr, "soi_ou_0")
    i(RET, SECCOMP_RET_ALLOW)
    etiquette("clone")
    i(LD, ARG0_BAS)
    i(JSET, _CLONE_NEW, "refus")
    i(RET, SECCOMP_RET_ALLOW)
    etiquette("soi_ou_0")
    i(LD, ARG0_HAUT)
    i(JEQ, 0, 0, "refus")
    i(LD, ARG0_BAS)
    i(JEQ, 0, "permis")
    i(JEQ, pid & 0xFFFFFFFF, "permis", "refus")
    etiquette("soi")
    i(LD, ARG0_HAUT)
    i(JEQ, 0, 0, "refus")
    i(LD, ARG0_BAS)
    i(JEQ, pid & 0xFFFFFFFF, "permis", "refus")
    etiquette("permis")
    i(RET, SECCOMP_RET_ALLOW)
    etiquette("enosys")
    i(RET, SECCOMP_RET_ERRNO | ENOSYS)
    etiquette("tuer")
    i(RET, SECCOMP_RET_KILL_PROCESS)
    etiquette("refus")
    i(RET, SECCOMP_RET_ERRNO | EPERM)

    places, n = {}, 0
    for x in p:
        if isinstance(x, str):
            places[x] = n
        else:
            n += 1
    sortie, n = [], 0
    for x in p:
        if isinstance(x, str):
            continue
        code, vrai, faux, k = x
        sauts = [places[s] - n - 1 if isinstance(s, str) else s for s in (vrai, faux)]
        if not all(0 <= s <= 255 for s in sauts):
            raise Impossible("seccomp : saut hors de portée")
        sortie.append(struct.pack("HBBI", code, sauts[0], sauts[1], k))
        n += 1
    return b"".join(sortie)


def _seccomp(libc) -> None:
    machine = platform.machine()
    if machine not in _ARCHS:
        raise Impossible(f"seccomp : architecture {machine} inconnue")
    prog = filtre(machine, os.getpid())
    tampon = ctypes.create_string_buffer(prog, len(prog))

    class SockFprog(ctypes.Structure):
        _fields_ = [("len", ctypes.c_ushort), ("filter", ctypes.c_void_p)]

    fprog = SockFprog(len(prog) // 8, ctypes.cast(tampon, ctypes.c_void_p))
    if libc.prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, ctypes.byref(fprog), 0, 0) != 0:
        raise Impossible(f"seccomp refusé (errno {ctypes.get_errno()})")


def _landlock(libc, dossier: Path) -> int:
    """Ferme le système de fichiers (et TCP, et les signaux, selon l'ABI). Rend l'ABI appliquée, 0 sans Landlock."""
    abi = libc.syscall(_LANDLOCK_CREER, None, ctypes.c_size_t(0), ctypes.c_uint32(_LANDLOCK_VERSION))
    if abi < 1:
        return 0
    fs = _TOUT_FS.get(abi, _TOUT_FS[5])
    attr = struct.pack("Q", fs)
    if abi >= 4:
        attr += struct.pack("Q", _TCP)
    if abi >= 6:
        attr += struct.pack("Q", _PORTEES)
    tampon = ctypes.create_string_buffer(attr, len(attr))
    fd = libc.syscall(_LANDLOCK_CREER, tampon, ctypes.c_size_t(len(attr)), ctypes.c_uint32(0))
    if fd < 0:
        raise Impossible(f"Landlock : jeu de règles refusé (errno {ctypes.get_errno()})")
    try:
        lecture = _LIRE_FICHIER | _LIRE_DOSSIER
        ecriture = lecture | _ECRIRE_FICHIER | _CREER_FICHIER | _SUPPRIMER_FICHIER | (_TRONQUER if abi >= 3 else 0)
        chemins = {str(Path(p).resolve()): lecture for p in (*_SYSTEME, sys.prefix, sys.base_prefix, sys.exec_prefix,
                                                             *sys.path) if p and os.path.isdir(p)}
        chemins[str(Path(dossier).resolve())] = ecriture
        for chemin, droits in chemins.items():
            parent = os.open(chemin, os.O_PATH | os.O_CLOEXEC)
            try:
                regle = ctypes.create_string_buffer(struct.pack("=Qi", droits, parent), 12)
                if libc.syscall(_LANDLOCK_REGLE, ctypes.c_int(fd), ctypes.c_int(_REGLE_CHEMIN), regle,
                                ctypes.c_uint32(0)) != 0:
                    raise Impossible(f"Landlock : règle refusée pour {chemin} (errno {ctypes.get_errno()})")
            finally:
                os.close(parent)
        if libc.syscall(_LANDLOCK_RESTREINDRE, ctypes.c_int(fd), ctypes.c_uint32(0)) != 0:
            raise Impossible(f"Landlock refusé (errno {ctypes.get_errno()})")
    finally:
        os.close(fd)
    return abi


def landlock_du_noyau() -> bool:
    """Ce noyau a-t-il Landlock, et le profil seccomp qui entoure ce processus le laisse-t-il appeler ? (Appel de version :
    il ne ferme rien.) Les essais, dont celui de l'image, n'ont que ce seul endroit pour le savoir."""
    if not sys.platform.startswith("linux"):
        return False
    return _libc().syscall(_LANDLOCK_CREER, None, ctypes.c_size_t(0), ctypes.c_uint32(_LANDLOCK_VERSION)) >= 1


def isoler(dossier: Path) -> list[str]:
    """Ferme le processus à part sur son dossier (voir le début du module). Rend les couches appliquées (« landlock-4 »,
    « seccomp ») ; Impossible si seccomp ne s'applique pas sous Linux. À appeler avant d'ouvrir le PDF, le processus
    n'ayant encore qu'un fil d'exécution (les règles ne valent que pour lui et ceux qu'il crée ensuite)."""
    if not sys.platform.startswith("linux"):
        return []
    if threading.active_count() != 1:
        raise Impossible("plusieurs fils d'exécution avant l'isolement")
    libc = _libc()
    if libc.prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0:
        raise Impossible(f"no_new_privs refusé (errno {ctypes.get_errno()})")
    couches = []
    abi = _landlock(libc, dossier)
    if abi:
        couches.append(f"landlock-{abi}")
    _seccomp(libc)
    couches.append("seccomp")
    return couches
