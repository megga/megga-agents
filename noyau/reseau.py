"""Les noms internes de la plateforme, refusés par les clients HTTP du noyau.

La réserve de la recopie (http://r2.megga.internal) est une interception sortante : elle autorise le conteneur, pas
Litestream seul. Le noyau, ses outils et leurs dépendances ne doivent jamais l'atteindre (plan de la base chez
Cloudflare, docs/base-cloudflare/README.md, section 5.4, et l'ADR-008). Tout nom en .internal est refusé à la
résolution, sauf l'entrée des exports, que le noyau emploie pour écrire ses exports.

Une barrière, pas la seule : Litestream s'annonce à la réserve avec un secret qu'aucun autre processus ne reçoit.
"""

from __future__ import annotations

import socket

PERMIS = frozenset({"exports.megga.internal"})
_ORIGINAL = socket.getaddrinfo
_ORIGINAUX_NOM = (socket.gethostbyname, socket.gethostbyname_ex)


def nom_interdit(hote) -> bool:
    if isinstance(hote, bytes):
        hote = hote.decode("ascii", "replace")
    if not isinstance(hote, str):
        return False
    h = hote.strip().rstrip(".").lower()
    return (h == "internal" or h.endswith(".internal")) and h not in PERMIS


def _getaddrinfo(hote, *args, **kwargs):
    if nom_interdit(hote):
        raise socket.gaierror(socket.EAI_NONAME, "nom interne refusé par le noyau")
    return _ORIGINAL(hote, *args, **kwargs)


def _gethostbyname(hote):
    if nom_interdit(hote):
        raise socket.gaierror(socket.EAI_NONAME, "nom interne refusé par le noyau")
    return _ORIGINAUX_NOM[0](hote)


def _gethostbyname_ex(hote):
    if nom_interdit(hote):
        raise socket.gaierror(socket.EAI_NONAME, "nom interne refusé par le noyau")
    return _ORIGINAUX_NOM[1](hote)


def interdire_noms_internes() -> None:
    """Pose la garde sur la résolution des noms du processus (urllib, httpx, asyncio, et tout ce qui résout par socket).

    Une barrière parmi d'autres (ADR-008) : un code qui appelle _socket directement, ou qui vise une adresse IP avec
    un en-tête Host, la contourne ; le secret de Litestream reste la vraie garde."""
    socket.getaddrinfo = _getaddrinfo
    socket.gethostbyname = _gethostbyname
    socket.gethostbyname_ex = _gethostbyname_ex
