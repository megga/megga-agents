"""Attendre la fin des tâches lancées par le noyau (Conversations.taches), avec une borne.

Une tâche finie ne sort du registre qu'au tour suivant de la boucle (son rappel `discard` passe par call_soon). Depuis
Python 3.12, `asyncio.gather` sur des tâches toutes finies se termine sans rendre la main : `while taches: await
gather(...)` tournait alors sans fin à 100 % du processeur. `asyncio.wait` rend la main ; la borne fait échouer l'essai
au lieu de le bloquer.
"""

import asyncio
import time


async def finir(taches: set, delai: float = 60.0) -> None:
    fin = time.monotonic() + delai
    while taches:
        reste = fin - time.monotonic()
        if reste <= 0:
            raise AssertionError(f"{len(taches)} tâche(s) encore dans le registre après {delai:g} s : {list(taches)!r}")
        faites, _ = await asyncio.wait(list(taches), timeout=reste)
        for t in faites:  # comme gather(return_exceptions=True) : l'erreur d'une tâche n'est pas signalée comme perdue
            if not t.cancelled():
                t.exception()
