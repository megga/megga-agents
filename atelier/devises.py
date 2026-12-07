"""La devise de chaque entreprise (07.12.2026, décision de Julien) : CHF, EUR ou USD. Ses factures, ses recharges et ses
avoirs restent dans cette devise ; chaque forfait a un prix saisi pour chaque devise, jamais converti (atelier/forfaits.py).

La devise se règle dans la fiche de l'entreprise (atelier/fiche.py, champ « devise »), que la console Nouvelle entreprise
remplit dès la création, d'après le pays : CHF pour la Suisse et le Liechtenstein, EUR pour la zone euro, USD pour les
États-Unis, CHF ailleurs (proposee). Un client d'avant, sans devise dans sa fiche, garde celle du catalogue d'avant (son
champ « devise ») : son prix et son lien de paiement ne changent pas au déploiement. La proposition d'après le pays ne vient
qu'en dernier, quand le catalogue n'a pas de devise vendable.
"""

from __future__ import annotations

from typing import Any

DEVISES: tuple[str, ...] = ("CHF", "EUR", "USD")
DEFAUT = "CHF"

# Les pays de la zone euro au 1er janvier 2026 (la Bulgarie en dernier), et les quatre États qui battent l'euro par accord
# avec l'Union (Andorre, Monaco, Saint-Marin, le Vatican).
ZONE_EURO = frozenset((
    "AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK "
    "AD MC SM VA"
).split())


def proposee(pays: Any) -> str:
    """La devise proposée d'après le pays (un code ISO à deux lettres, ou rien)."""
    code = pays.upper() if isinstance(pays, str) else ""
    if code in ("CH", "LI"):
        return "CHF"
    if code in ZONE_EURO:
        return "EUR"
    if code == "US":
        return "USD"
    return DEFAUT


def de(devise: Any, pays: Any, catalogue: Any) -> str:
    """La devise de l'entreprise : celle de sa fiche ; sinon celle du catalogue d'avant, si elle se vend (CHF, EUR, USD) ;
    sinon celle que son pays propose."""
    if devise in DEVISES:
        return devise
    if catalogue in DEVISES:
        return catalogue
    return proposee(pays)
