"""Le solde restant des fournisseurs de MEGGA (Telnyx, ElevenLabs), pour le bloc « Soldes » de la page Santé de la console.

Chaque fournisseur rend {id, unite, restant, reference, remise_a_zero, releve_le} :
  Telnyx      GET /v2/balance, « available_credit » : ce qu'on peut encore dépenser, en dollars. L'API ne dit pas le montant de la
              dernière recharge : « reference » est le solde lu juste après la dernière hausse (gardé dans les réglages de l'atelier).
  ElevenLabs  GET /v1/user/subscription : restant = character_limit - character_count (au moins 0), reference = character_limit,
              remise_a_zero = le jour UTC de next_character_count_reset_unix.

« restant » à null : le solde est indisponible (clé absente, fournisseur muet ou qui refuse, réponse illisible). Jamais un
nombre inventé, jamais une erreur à cause d'un fournisseur ; les deux fournisseurs sont toujours dans la liste, et l'un
muet n'arrête pas l'autre. 4 secondes au plus par fournisseur, les deux appels en même temps ; une lecture est gardée en
mémoire 5 minutes, un échec 30 secondes. La clé ne sort jamais : ni dans une réponse, ni dans le journal.
"""

from __future__ import annotations

import asyncio
import logging
import math
import re
import time
from datetime import datetime, timezone
from typing import Any

import httpx

log = logging.getLogger("megga.atelier")

DELAI = 4.0  # secondes, par fournisseur : l'appel entier, pas chaque étape
DUREE_LECTURE = 300.0  # une lecture réussie reste en mémoire 5 minutes
DUREE_ECHEC = 30.0  # un échec, 30 secondes : le fournisseur a le temps de revenir, la console ne le martèle pas
URL_TELNYX = "https://api.telnyx.com/v2/balance"
URL_ELEVENLABS = "https://api.elevenlabs.io/v1/user/subscription"
HAUSSE_RECHARGE = 1.0  # dollars : une hausse plus petite (un remboursement, un geste commercial) n'est pas une recharge
CLE_TELNYX = "soldes.telnyx"  # dans les réglages de l'atelier (megga_reglages) : le solde de référence et la dernière lecture
UNITES = {"telnyx": "USD", "elevenlabs": "caracteres"}
MONTANT = re.compile(r"-?[0-9]{1,15}(\.[0-9]{1,6})?", re.ASCII)


def monotone() -> float:
    """L'horloge du cache (les essais la remplacent)."""
    return time.monotonic()


def epoque() -> float:
    """L'heure des lectures, en secondes Unix (les essais la remplacent)."""
    return time.time()


class Indisponible(Exception):
    """Le solde d'un fournisseur ne se lit pas ; le message est une raison courte, sans clé ni texte du fournisseur."""


def indisponible(ident: str) -> dict:
    return {"id": ident, "unite": UNITES[ident], "restant": None, "reference": None, "remise_a_zero": None, "releve_le": None}


def _iso(quand: float) -> str:
    return datetime.fromtimestamp(quand, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _montant(v: Any) -> float | None:
    """Un montant de Telnyx, en chaîne (« 400.00 ») ; un nombre passe aussi, jamais un booléen ni un réel non fini."""
    if isinstance(v, bool):
        return None
    if isinstance(v, int | float):
        x = float(v)
    elif isinstance(v, str) and MONTANT.fullmatch(v.strip()):
        x = float(v)
    else:
        return None
    return x if math.isfinite(x) else None


def _entier(v: Any) -> int | None:
    """Un entier positif ou nul (un réel sans décimale passe aussi), sinon None."""
    if isinstance(v, bool) or not isinstance(v, int | float):
        return None
    if isinstance(v, float) and not (math.isfinite(v) and v.is_integer()):
        return None
    return int(v) if v >= 0 else None


def solde_telnyx(corps: Any) -> float:
    """Ce qu'on peut encore dépenser chez Telnyx (data.available_credit), en dollars ; une autre devise : indisponible."""
    data = corps.get("data") if isinstance(corps, dict) else None
    if not isinstance(data, dict):
        raise Indisponible("réponse illisible")
    devise = data.get("currency")
    if not isinstance(devise, str) or devise.strip().upper() != "USD":
        raise Indisponible("devise inattendue")
    restant = _montant(data.get("available_credit"))
    if restant is None:
        raise Indisponible("réponse illisible")
    return restant


def abonnement_elevenlabs(corps: Any) -> tuple[int, int, str | None]:
    """(restant, reference, remise à zéro) d'ElevenLabs. La remise à zéro est facultative : illisible, elle reste à None
    sans rendre le solde indisponible."""
    if not isinstance(corps, dict):
        raise Indisponible("réponse illisible")
    compte, limite = _entier(corps.get("character_count")), _entier(corps.get("character_limit"))
    if compte is None or limite is None:
        raise Indisponible("réponse illisible")
    remise = None
    if (depuis := _entier(corps.get("next_character_count_reset_unix"))):
        try:
            remise = datetime.fromtimestamp(depuis, timezone.utc).date().isoformat()
        except (OverflowError, OSError, ValueError):
            remise = None
    return max(0, limite - compte), limite, remise


async def _lire(url: str, entetes: dict[str, str], transport: Any) -> Any:
    """Le JSON d'une réponse 200, dans le délai ; tout le reste est « indisponible ». Les redirections ne sont pas suivies."""
    try:
        async with asyncio.timeout(DELAI):
            async with httpx.AsyncClient(transport=transport, timeout=DELAI, follow_redirects=False) as c:
                r = await c.get(url, headers=entetes)
    except (TimeoutError, httpx.TimeoutException):
        raise Indisponible("délai dépassé") from None
    except httpx.HTTPError:
        raise Indisponible("fournisseur injoignable") from None
    if r.status_code != 200:
        raise Indisponible(f"statut {r.status_code}")
    try:
        return r.json()
    except ValueError:
        raise Indisponible("réponse illisible") from None


class Soldes:
    """Les soldes des fournisseurs, lus à la demande, gardés en mémoire. L'atelier est un seul processus."""

    def __init__(self, reglages, bd, cle_telnyx: str | None, cle_elevenlabs: str | None,
                 transport_telnyx: Any = None, transport_elevenlabs: Any = None):
        self._reglages, self._bd = reglages, bd
        self._cles = {"telnyx": cle_telnyx, "elevenlabs": cle_elevenlabs}
        self._transports = {"telnyx": transport_telnyx, "elevenlabs": transport_elevenlabs}
        self._lectures = {"telnyx": self._telnyx, "elevenlabs": self._elevenlabs}
        self._gardes: dict[str, tuple[float, dict]] = {}
        self._signales: set[str] = set()
        # Un verrou par fournisseur : des requêtes en même temps n'appellent le fournisseur qu'une fois.
        self._verrous = {ident: asyncio.Lock() for ident in UNITES}

    async def tous(self) -> list[dict]:
        """Les deux fournisseurs, dans cet ordre, appelés en même temps."""
        return list(await asyncio.gather(*(self._un(ident) for ident in UNITES)))

    async def _un(self, ident: str) -> dict:
        if not self._cles[ident]:
            if ident not in self._signales:  # une fois : la console relit toutes les quelques secondes
                self._signales.add(ident)
                log.info("solde %s : clé absente", ident)
            return indisponible(ident)
        async with self._verrous[ident]:
            garde = self._gardes.get(ident)
            if garde is not None and monotone() < garde[0]:
                return garde[1]
            try:
                resultat, duree = await self._lectures[ident](), DUREE_LECTURE
            except Indisponible as e:
                log.warning("solde %s indisponible : %s", ident, e)
                resultat, duree = indisponible(ident), DUREE_ECHEC
            except Exception as e:  # un fournisseur ne fait jamais une erreur de l'atelier ; son texte reste hors du journal
                log.warning("solde %s en échec : %s", ident, type(e).__name__)
                resultat, duree = indisponible(ident), DUREE_ECHEC
            self._gardes[ident] = (monotone() + duree, resultat)
            return resultat

    async def _telnyx(self) -> dict:
        corps = await _lire(URL_TELNYX, {"Authorization": f"Bearer {self._cles['telnyx']}", "Accept": "application/json"},
                            self._transports["telnyx"])
        restant = solde_telnyx(corps)
        return {"id": "telnyx", "unite": UNITES["telnyx"], "restant": restant, "reference": await self._reference(restant),
                "remise_a_zero": None, "releve_le": _iso(epoque())}

    async def _elevenlabs(self) -> dict:
        corps = await _lire(URL_ELEVENLABS, {"xi-api-key": self._cles["elevenlabs"], "Accept": "application/json"},
                            self._transports["elevenlabs"])
        restant, reference, remise = abonnement_elevenlabs(corps)
        return {"id": "elevenlabs", "unite": UNITES["elevenlabs"], "restant": restant, "reference": reference,
                "remise_a_zero": remise, "releve_le": _iso(epoque())}

    async def _reference(self, restant: float) -> float | None:
        """Le solde de Telnyx juste après sa dernière hausse. Première lecture : le solde lu. Un solde plus haut que la
        lecture d'avant d'au moins un dollar : une recharge, il devient la référence. Sinon la référence ne bouge. Une base illisible ou
        muette ne rend pas le solde indisponible : la référence est alors inconnue (null), jamais devinée."""
        try:
            avant = await self._bd(self._reglages.lire, CLE_TELNYX)
        except Exception as e:
            log.warning("solde telnyx : référence illisible (%s)", type(e).__name__)
            return None
        etat = avant if isinstance(avant, dict) else {}
        reference, dernier = _montant(etat.get("reference")), _montant(etat.get("dernier"))
        if reference is None or dernier is None or restant - dernier >= HAUSSE_RECHARGE:
            reference = restant
        try:
            await self._bd(self._reglages.ecrire, CLE_TELNYX, {"reference": reference, "dernier": restant})
        except Exception as e:  # la lecture est bonne ; la référence vaut pour cette fois, la prochaine relira l'ancienne
            log.warning("solde telnyx : référence non gardée (%s)", type(e).__name__)
        return reference
