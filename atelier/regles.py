"""Qui peut régler quoi.

Deux rôles :
  client  son seul agent, et seulement les réglages simples (CHAMPS_CLIENT) ;
  megga   tous les agents, tous les réglages, et la reprise en main d'un client.

Une nouvelle version part toujours d'une version existante : ce qu'un rôle ne peut
pas toucher est repris tel quel de cette base.
"""

from __future__ import annotations

from typing import Any

from pydantic import ValidationError

from noyau.config import METIERS, ZONES, Config, manques  # noqa: F401 (manques réexporté)
from noyau.roles import PUBLIC

# Les réglages simples d'un client. « voix » : l'identifiant de la voix ElevenLabs, ou rien.
CHAMPS_CLIENT = ("metier", "nom_agent", "voix", "ton", "outils", "presentation")
# Les zones que la porte Cloudflare sert ; les autres passent par le pilotage (lot 6).
ZONES_PORTE = ("europe", "etats-unis")
MODELES = ("claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5", "gemini-4-carbon", "gemini-4-hydrogen",
           "gemini-3.5-flash-lite", "deepseek-v4-pro")


class Refus(Exception):
    def __init__(self, statut: int, message: str, details: Any = None):
        super().__init__(message)
        self.statut = statut
        self.message = message
        self.details = details


def catalogue() -> dict:
    """Ce qu'une interface peut proposer, par rôle. Rien n'y est figé côté écrans."""
    return {
        "metiers": {m: list(o) for m, o in METIERS.items() if m != "clone"},
        "champs_client": list(CHAMPS_CLIENT),
        "zones": list(ZONES),
        "zones_porte": list(ZONES_PORTE),
        "modeles": list(MODELES),
    }


# Les sous-objets de la configuration : un changement s'y fusionne clé par clé.
# Partout ailleurs (modeles_meta, voix.par_langue, outils...), la valeur donnée remplace
# l'ancienne en entier : c'est ainsi qu'on retire un modèle Meta ou une voix.
SOUS_OBJETS = ("modeles", "voix", "whatsapp", "roles", "gestion", "api")


def fusionner(base: dict, changements: dict) -> dict:
    """Les changements par-dessus la base."""
    sortie = dict(base)
    for k, v in changements.items():
        if k in SOUS_OBJETS and isinstance(v, dict) and isinstance(sortie.get(k), dict):
            sortie[k] = {**sortie[k], **v}
        else:
            sortie[k] = v
    return sortie


def erreurs(e: ValidationError) -> list[dict]:
    from .messages import erreurs as en_francais

    return en_francais(e)


def appliquer(role: str, base: dict, changements: dict, zone_en_service: str | None) -> Config:
    """La configuration qui résulte de ces changements, validée par le noyau.

    `zone_en_service` : la zone de la version en service, s'il y en a une. Changer de
    zone, c'est déménager le client (copie, vérification, bascule), pas un réglage.
    """
    if not isinstance(changements, dict):
        raise Refus(400, "changements : un objet")
    ch = dict(changements)
    if role == "client":
        interdits = sorted(set(ch) - set(CHAMPS_CLIENT))
        if interdits:
            raise Refus(403, "réglages réservés à MEGGA : " + ", ".join(interdits))
        if "voix" in ch:
            if ch["voix"] is not None and not isinstance(ch["voix"], str):
                raise Refus(400, "voix : l'identifiant d'une voix, ou rien")
            ch["voix"] = {"voix": ch["voix"]}
        if "metier" in ch and "outils" not in ch:
            # Changer de métier retire les outils qu'il ne permet pas.
            permis = METIERS.get(ch["metier"], ())
            ch["outils"] = [o for o in base.get("outils", ()) if o in permis]
    if "id" in ch and ch["id"] != base.get("id"):
        raise Refus(400, "l'identifiant d'un client ne change pas")
    conf = valider(fusionner(base, ch))
    verifier_zone(conf, zone_en_service)
    return conf


def valider(donnees: Any) -> Config:
    """Une configuration validée par le noyau, ou un refus lisible (champ et message)."""
    if isinstance(donnees, dict) and donnees.get("metier") == "clone":
        # Le clone naît dans son propre moteur (clone/) : l'atelier des entreprises ne le connaît pas.
        raise Refus(422, "configuration invalide", [{"champ": "metier", "message": "Choisissez un métier : general ou immobilier."}])
    try:
        return Config.model_validate(donnees)
    except ValidationError as e:
        raise Refus(422, "configuration invalide", erreurs(e)) from e


def verifier_zone(conf: Config, zone_en_service: str | None) -> None:
    if zone_en_service and conf.zone != zone_en_service:
        raise Refus(409, f"zone {conf.zone} au lieu de {zone_en_service} : changer de zone, c'est déménager le client, sur demande et hors de l'atelier")


def elargissement(avant: Config, apres: Config) -> dict[str, list[str]]:
    """Ce que `apres` ouvre de plus qu'`avant`, {qui: [connecteurs]} : à un rôle, à l'agent sans rôles (« public ») ou aux
    personnes venues par API (« API »). Un connecteur neuf pour le client compte aussi, sauf chez le gestionnaire."""
    def recus(conf: Config, nom: str) -> tuple[str, ...]:
        roles = conf.les_roles()
        role = roles.get(nom) or roles.get("visiteur")  # un rôle absent est servi comme un visiteur (noyau/roles.py)
        return conf.connecteurs_de(role) if role is not None or not roles else ()

    roles = {**avant.les_roles(), **apres.les_roles()}
    noms = [n for n in ("gestionnaire", "partenaire", "visiteur") if n in roles or n == "visiteur"] if roles else [PUBLIC]
    eus = avant.composio.outils if avant.composio is not None else ()
    plus = {n: [s for s in recus(apres, n) if s not in recus(avant, n) and (n != "gestionnaire" or s in eus)] for n in noms}
    # Par API, le rôle de visiteur, ou l'agent sans rôles (noyau/roles.py)
    par_api = [s for s in recus(apres.par_api(), "visiteur") if s not in recus(avant.par_api(), "visiteur")]
    return {qui: siens for qui, siens in {**plus, "API": par_api}.items() if siens}


def oui_non(valeur: Any, defaut: bool, nom: str) -> bool:
    """Un vrai booléen JSON : « false » en texte n'est pas faux, il est refusé."""
    if valeur is None:
        return defaut
    if not isinstance(valeur, bool):
        raise Refus(400, f"{nom} : true ou false")
    return valeur


def numero(valeur: Any, nom: str) -> int | None:
    if valeur is None:
        return None
    if isinstance(valeur, bool) or not isinstance(valeur, int) or valeur < 1:
        raise Refus(400, f"{nom} : un numéro de version")
    return valeur


def consignes_de_gabarit(consignes: str) -> bool:
    """Des consignes vides ou celles d'un modèle par métier : un client peut les remplacer par celles d'un autre modèle.
    Les consignes écrites sur mesure par MEGGA, non."""
    from .gabarits import consignes_d_un_modele

    return not (consignes or "").strip() or consignes_d_un_modele(consignes)


def reglages_de_megga(config: dict, permis: frozenset[str] | set[str] = frozenset()) -> dict:
    """Ce qu'un client ne règle pas lui-même dans une configuration : tout sauf CHAMPS_CLIENT (la voix choisie, pas ses
    autres réglages), et les consignes si MEGGA les a écrites sur mesure. Comparé avant qu'un client ne mette une version
    en service (relecture du 16.11.2026, I2) : revenir à une version d'avant ne doit pas changer le numéro WhatsApp, les
    modèles Meta, la gestion du site ni les consignes de MEGGA."""
    c = valider(config).model_dump(mode="json")
    sortie = {k: v for k, v in c.items() if k not in CHAMPS_CLIENT and k != "consignes"}
    sortie["voix"] = {k: v for k, v in c["voix"].items() if k != "voix"}
    if not consignes_de_gabarit(c.get("consignes", "")):
        sortie["consignes"] = c["consignes"]
    # Les outils de Composio de l'offre de MEGGA (atelier/propositions.py, `permis`) : le client les prend lui-même.
    composio = sortie.get("composio")
    if composio and permis:
        reste = [s for s in composio.get("outils") or [] if s not in permis]
        sortie["composio"] = {**composio, "outils": reste} if reste else None
    return sortie
