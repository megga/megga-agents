"""Le tour du panneau d'Alix de la gestion (POST /site/conversation, lot 2 du panneau, 18.12.2026).

Pendant ce tour seulement, TOUR porte {"tour": <32 hex venus de la gestion>, "refs": [chemins appelés]}. Gestion.appel et
Gestion.octets (packs/immobilier/gestion.py) y lisent l'identifiant et l'envoient en en-tête x-alix-tour ; la gestion marque
de ce tour les actions qu'elle écrit. Les chemins notés par Gestion.appel deviennent les cartes de la réponse.

Agno lance un outil asynchrone dans la tâche du tour (asyncio.gather) et un outil synchrone par asyncio.to_thread : les
deux copient le contexte, la ContextVar s'y lit, et le dict étant le même, ce qu'ils notent revient au tour. Une tâche mise en
arrière-plan par Conversations._lancer n'en hérite pas (elle peut finir après la réponse). Hors de ce tour (WhatsApp,
/api/messages), TOUR vaut None et rien ne change dans les requêtes à la gestion.
"""

from __future__ import annotations

import contextlib
import re
from contextvars import ContextVar

TOUR: ContextVar[dict | None] = ContextVar("alix_tour_du_panneau", default=None)

FORME_DU_TOUR = re.compile(r"[0-9a-f]{32}")
CARTES_MAX = 4

# Les mêmes formes que CHEMIN (packs/immobilier/gestion.py) : un bien, une recherche de client, et ce qui les suit.
_BIEN = re.compile(r"/annonces/([a-z0-9][a-z0-9-]{0,119})(?:/[a-z-]+)?")
_CLIENT = re.compile(r"/clients/recherches/([A-Za-z0-9_-]{1,64})(?:/biens)?")


@contextlib.contextmanager
def dans_le_tour(tour: str):
    """Pose le tour le temps du bloc, et le retire toujours, même si le bloc lève."""
    jeton = TOUR.set({"tour": tour, "refs": []})
    try:
        yield
    finally:
        TOUR.reset(jeton)


def noter_chemin(chemin: str) -> None:
    """Un chemin de gestion appelé pendant le tour ; hors tour, rien."""
    t = TOUR.get()
    if t is not None:
        t["refs"].append(chemin)


def cartes() -> list[dict]:
    """Les biens et les clients touchés pendant le tour : dans l'ordre, sans doublon, quatre au plus."""
    t = TOUR.get()
    if t is None:
        return []
    vues: list[dict] = []
    for chemin in t["refs"]:
        if m := _BIEN.fullmatch(chemin):
            carte = {"genre": "bien", "ref": m.group(1)}
        elif m := _CLIENT.fullmatch(chemin):
            carte = {"genre": "client", "ref": m.group(1)}
        else:
            continue
        if carte not in vues:
            vues.append(carte)
        if len(vues) == CARTES_MAX:
            break
    return vues
