"""Un fournisseur de modèles sans crédit (25.12.2026) : le secours prend le relais comme en panne, et MEGGA le sait.

Agno passe au secours sur une panne (5xx, coupure, 429), jamais sur un refus (4xx) : un réglage faux doit se voir. Un
crédit épuisé est pourtant un refus (400 ou 402). `surveillee` rend une classe de modèle d'Agno qui le reconnaît et le
relève en CreditEpuise, que FallbackConfig relaie ; une clé refusée ou un réglage faux passent tels quels.

L'alerte : credit_epuise au journal, une fois par jour (UTC) et par fournisseur, avec le seul nom du fournisseur ; ni
texte d'erreur, ni personne. Le relevé la compte pour MEGGA (atelier/alertes.py) ; elle n'est pas dans Journal.ALERTES,
que le client lit dans son espace. Un processus sert un client : le journal est posé une fois (brancher).
"""

from __future__ import annotations

import functools
import logging
import re
import threading
import time
from contextlib import contextmanager

from agno.exceptions import ModelProviderError, ModelRateLimitError

log = logging.getLogger("megga")

# Les libellés d'un crédit épuisé quand le statut ne le dit pas seul (402 le dit, chez les trois fournisseurs) : le
# crédit trop bas et les plafonds de dépense d'Anthropic, puis le plafond de Google, dont la documentation ne donne pas
# le libellé.
_LIBELLES = re.compile(r"credit balance is too low|reached your (?:specified )?(?:workspace )?API usage limits"
                       r"|monthly spending cap", re.I)

_JOURNAL = None
_DITS: dict[str, str] = {}  # fournisseur : le dernier jour signalé
_VERROU = threading.Lock()


class CreditEpuise(ModelRateLimitError):
    """Le fournisseur refuse faute de crédit ; Agno relaie un ModelRateLimitError au secours."""


def epuise(statut: int | None, message) -> bool:
    """Vrai si ce refus dit un crédit ou un plafond de dépense épuisé, et rien d'autre."""
    return statut == 402 or (statut in (400, 429) and _LIBELLES.search(str(message or "")) is not None)


def brancher(journal) -> None:
    """Le journal de cet agent (noyau/app.py) ; sans lui (l'atelier), seule la ligne de log part."""
    global _JOURNAL
    with _VERROU:
        _JOURNAL = journal
        _DITS.clear()


def signaler(fournisseur: str) -> None:
    """L'alerte du jour, une fois par fournisseur. L'écriture se fait à part : elle n'attend ni n'arrête le tour."""
    jour = time.strftime("%Y-%m-%d", time.gmtime())
    with _VERROU:
        if _DITS.get(fournisseur) == jour:
            return
        _DITS[fournisseur] = jour
        journal = _JOURNAL
    log.error("crédit épuisé chez %s", fournisseur)
    if journal is not None:
        threading.Thread(target=_noter, args=(journal, fournisseur), daemon=True).start()


def _noter(journal, fournisseur: str) -> None:
    try:
        # Un redémarrage dans la journée oublie _DITS, pas le journal.
        minuit = time.time() // 86400 * 86400
        if not any(e["detail"] == fournisseur for e in journal.evenements("credit_epuise", minuit)):
            journal.noter("credit_epuise", 1, fournisseur)
    except Exception as e:
        with _VERROU:
            _DITS.pop(fournisseur, None)  # le prochain refus réessaiera
        log.warning("alerte de crédit non notée (%s)", type(e).__name__)


@contextmanager
def _guet(modele):
    try:
        yield
    except ModelProviderError as e:
        if not epuise(e.status_code, e.message):
            raise
        signaler(modele.provider)
        raise CreditEpuise(message=str(e.message), status_code=e.status_code, model_name=modele.name, model_id=modele.id) from e


class _Surveille:
    """Les quatre appels d'un modèle d'Agno, sous le guet."""

    def invoke(self, *a, **k):
        with _guet(self):
            return super().invoke(*a, **k)

    async def ainvoke(self, *a, **k):
        with _guet(self):
            return await super().ainvoke(*a, **k)

    def invoke_stream(self, *a, **k):
        with _guet(self):
            yield from super().invoke_stream(*a, **k)

    async def ainvoke_stream(self, *a, **k):
        with _guet(self):
            async for bout in super().ainvoke_stream(*a, **k):
                yield bout


@functools.lru_cache
def surveillee(classe: type) -> type:
    """La classe d'un modèle d'Agno, sous son nom, qui reconnaît un crédit épuisé."""
    return type(classe.__name__, (_Surveille, classe), {})


def relayable(erreur: Exception) -> bool:
    """Pour un appel direct à Claude, hors d'Agno (packs/immobilier/redaction.py) : vrai si un autre modèle peut le
    reprendre, sans crédit (signalé ici) ou en panne ; un réglage faux ou une clé refusée se voient."""
    from anthropic import APIConnectionError

    statut = getattr(erreur, "status_code", None)
    if epuise(statut, erreur):
        signaler("Anthropic")
        return True
    return isinstance(erreur, APIConnectionError) or (isinstance(statut, int) and (statut == 429 or statut >= 500))
