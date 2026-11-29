"""La section `clone` de la configuration (métier `clone`, configuration en version 2 ; docs/clone-agent/08, C1).

Le clone tourne dans un autre moteur, en TypeScript (clone/, docs/clone-agent/13). Les deux moteurs lisent la même
configuration : son schéma est exporté en JSON (clone/commun/config.schema.json) et vérifié des deux côtés, sur les
mêmes cas (clone/commun/config.cas.json).

    python -m noyau.config_clone > clone/commun/config.schema.json
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

# La version de configuration qui porte le métier clone. Les agents d'entreprise restent en version 1 : une image
# d'avant le clone refuse donc une configuration de clone, au lieu de la servir à moitié.
VERSION_CLONE = 2
# Les zones où un clone peut naître (docs/clone-agent/13, « Le monde ») ; la Suisse viendra dans un lot à part.
ZONES_CLONE = ("europe", "etats-unis")
# Les champs du haut de la configuration qu'un clone règle ; le reste est propre aux entreprises.
CHAMPS_CLONE = frozenset({"version", "id", "nom_agent", "zone", "langue", "fuseau", "metier", "clone"})

NiveauAutonomie = Literal["observer", "proposer", "agir"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class AutonomieDomaine(_Strict):
    """Pour un domaine : ce que le clone fait seul (agir), soumet (proposer) ou regarde seulement (observer)."""

    lire: NiveauAutonomie = "agir"
    preparer: NiveauAutonomie = "agir"
    agir: NiveauAutonomie = "agir"
    # Tout ce qui part vers un tiers est d'abord proposé (le départ prudent de l'onboarding, docs/clone-agent/05).
    envoyer: NiveauAutonomie = "proposer"
    engager: NiveauAutonomie = "proposer"


class Autonomie(_Strict):
    mails: AutonomieDomaine = AutonomieDomaine()
    agenda: AutonomieDomaine = AutonomieDomaine()
    memoire: AutonomieDomaine = AutonomieDomaine()
    administratif: AutonomieDomaine = AutonomieDomaine()


class Clone(_Strict):
    # L'heure du point du jour, dans le fuseau du titulaire.
    point_du_jour: str = Field(default="07:30", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    # Strict : rien ne sort vers un modèle extérieur, même pseudonymisé (docs/clone-agent/12).
    niveau: Literal["standard", "strict"] = "standard"
    autonomie: Autonomie = Autonomie()


DOMAINES = tuple(Autonomie.model_fields)
GENRES = tuple(AutonomieDomaine.model_fields)


def avant(cls, d) -> None:
    """Sur la configuration brute d'un clone, ce que pydantic accepterait en la convertissant : le moteur TypeScript
    lit du JSON tel quel. La version est un entier, et un réglage d'entreprise n'est permis qu'écrit à sa valeur par
    défaut exacte (celle du schéma partagé)."""
    from pydantic_core import to_jsonable_python

    if not isinstance(d, dict) or d.get("metier") != "clone":
        return
    if type(d.get("version")) is not int:
        raise ValueError(f"Le métier clone demande la version {VERSION_CLONE} de la configuration, en nombre.")
    for k, v in d.items():
        champ = cls.model_fields.get(k)
        if k in CHAMPS_CLONE or champ is None:
            continue
        if v != to_jsonable_python(champ.get_default(call_default_factory=True)) or type(v) is not type(to_jsonable_python(champ.get_default(call_default_factory=True))):
            raise ValueError(f"Ce champ ne va pas avec le métier clone : {k}.")


def verifier(conf) -> None:
    """Les règles d'une configuration de clone (appelée par noyau.config.Config) ; ValueError si elle ne tient pas."""
    if conf.metier != "clone":
        if conf.clone is not None:
            raise ValueError("La section clone ne va qu'avec le métier clone.")
        if conf.version == VERSION_CLONE:
            raise ValueError(f"La version {VERSION_CLONE} est celle du métier clone.")
        return
    if conf.clone is None:
        raise ValueError("Le métier clone attend sa section clone.")
    if conf.version != VERSION_CLONE:
        raise ValueError(f"Le métier clone demande la version {VERSION_CLONE} de la configuration.")
    if conf.zone not in ZONES_CLONE:
        raise ValueError(f"Un clone naît en {' ou '.join(ZONES_CLONE)}.")
    # Un réglage d'entreprise peut figurer (une configuration écrite puis relue les porte tous), mais seulement à sa
    # valeur par défaut, que le schéma partagé donne aussi au moteur TypeScript.
    champs = type(conf).model_fields
    if hors := sorted(f for f in conf.model_fields_set - CHAMPS_CLONE if getattr(conf, f) != champs[f].get_default(call_default_factory=True)):
        raise ValueError(f"Ces champs ne vont pas avec le métier clone : {', '.join(hors)}.")


def schema() -> dict:
    """Le schéma JSON de la configuration, avec les règles du clone que le JSON Schema ne dit pas (x-clone) ;
    les caractères interdits y sont donnés par leur code (tirets longs, point médian)."""
    from .config import Config

    s = Config.model_json_schema()
    s["x-clone"] = {"version": VERSION_CLONE, "zones": list(ZONES_CLONE), "champs": sorted(CHAMPS_CLONE), "interdits": ["2014", "2013", "00b7"]}
    return s


if __name__ == "__main__":
    import json

    print(json.dumps(schema(), ensure_ascii=False, indent=2, sort_keys=True))
