"""La définition du spécialiste (lot A du multi-agents du clone).

Les 283 spécialistes du catalogue (atelier/gabarits/catalogue) sont écrits une fois, dans l'en-tête et le rôle de leur
fichier. Le clone tourne dans un autre moteur, en TypeScript (clone/) : la définition lui est exportée en JSON
(clone/commun/specialistes.json), lue des deux côtés avec les mêmes règles (ici et clone/commun/specialistes.ts), et
vérifiée sur les mêmes cas (clone/commun/specialistes.cas.json ; tests/test_specialistes.py, clone/test/specialistes.test.ts).

    python -m noyau.specialistes > clone/commun/specialistes.json

Une définition : sa version, les garde-fous (leur texte, par nom), les familles d'applications (chacune avec les noms
courts des applications qui en relèvent), les métiers (chacun avec son genre, ses familles et ses garde-fous) et les
spécialistes. Un spécialiste : son identifiant (le nom de son fichier), son nom, ses métiers (aucun : liste vide), sa
description, sa catégorie, ses garde-fous, son rôle, et ses familles d'applications. Métiers, garde-fous et familles sont
pris dans ceux de la définition.

Les familles viennent du lien entre spécialiste et application (sous-lot 26.3) : une table de MEGGA écrite à côté du
catalogue (catalogue/_familles.yaml), relue et versionnée. Rien n'y entre qui vienne d'un fournisseur de connexions, aucun
modèle ne l'écrit. Elle oriente, elle n'autorise rien. Les métiers viennent d'une autre table de MEGGA, à côté
(catalogue/_metiers.yaml) ; ceux d'un spécialiste, de son en-tête. Le métier de la configuration d'un agent (noyau/config.py)
est autre chose.
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any

VERSION = 3
# Le genre d'un métier : ce que fait l'entreprise, ou un travail que toute entreprise peut avoir.
GENRES = ("secteur", "fonction")
CHAMPS_METIER = ("genre", "familles", "garde_fous")
CHAMPS = ("id", "nom", "metiers", "description", "categorie", "garde_fous", "familles_applications", "role")
# Un identifiant de spécialiste ou de catégorie : des minuscules et des chiffres, séparés par des traits d'union.
IDENTIFIANT = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
# Un nom de garde-fou, un métier, une famille d'applications, le nom court d'une application : séparés par des tirets bas (la forme
# que la carte « Connecter » du clone accepte).
FAMILLE = re.compile(r"[a-z0-9]+(?:_[a-z0-9]+)*")
# Les longueurs, en caractères, au plus ; les nombres de familles (d'un spécialiste ou d'un métier, de la définition),
# d'applications (d'une famille) et de métiers (de la définition), au plus.
BORNES = {"id": 80, "nom": 120, "description": 1000, "categorie": 40, "role": 8000, "garde_fou": 4000, "famille": 40, "familles": 20,
          "vocabulaire": 40, "application": 40, "applications": 50, "metiers": 40}
# Tiret long, tiret moyen, point médian (Config.sans_artefacts).
INTERDITS = re.compile("[—–·]")
# Un texte dit quelque chose : autre chose que des espaces et des retours à la ligne.
PLEIN = re.compile(r"[^ \t\n\r]")

RACINE = Path(__file__).resolve().parent.parent
EXPORT = RACINE / "clone" / "commun" / "specialistes.json"
# La table du lien entre spécialiste et application, à côté du catalogue.
TABLE = RACINE / "atelier" / "gabarits" / "catalogue" / "_familles.yaml"
# La table des métiers, à côté aussi, et la version de sa forme.
TABLE_METIERS = TABLE.with_name("_metiers.yaml")
VERSION_METIERS = 1


class DefinitionInvalide(ValueError):
    pass


def _refus(message: str):
    raise DefinitionInvalide(message)


def _texte(nom: str, v: Any, maximum: int) -> str:
    if type(v) is not str or not PLEIN.search(v):
        _refus(f"{nom} : un texte")
    if len(v) > maximum:
        _refus(f"{nom} : trop long")
    if INTERDITS.search(v):
        _refus(f"{nom} : pas de tiret long ni de point médian")
    return v


def _identifiant(nom: str, v: Any, forme: re.Pattern, maximum: int) -> str:
    if type(v) is not str or len(v) > maximum or not forme.fullmatch(v):
        _refus(f"{nom} : identifiant non valable")
    return v


def _liste(nom: str, v: Any, maximum: int | None = None) -> list:
    """Une liste de textes, sans doublon."""
    if type(v) is not list or any(type(x) is not str for x in v) or len(set(v)) != len(v):
        _refus(f"{nom} : une liste sans doublon")
    if maximum is not None and len(v) > maximum:
        _refus(f"{nom} : trop long")
    return v


def _objet(nom: str, v: Any, cles: tuple[str, ...] | None = None) -> dict:
    """Un objet ; avec `cles`, ces clés exactement (aucune de plus, aucune de moins)."""
    if type(v) is not dict:
        _refus(f"{nom} : un objet")
    if cles is not None and set(v) != set(cles):
        _refus(f"{nom} : {', '.join(cles)}")
    return v


def lire(x: Any) -> dict:
    """Une définition validée, telle quelle ; DefinitionInvalide sinon. Les mêmes règles que lireDefinition
    (clone/commun/specialistes.ts) : aucune valeur n'est convertie, aucun champ inconnu n'est accepté."""
    d = _objet("définition", x, ("version", "garde_fous", "familles", "metiers", "specialistes"))
    version = d["version"]
    if type(version) not in (int, float) or version != VERSION:
        _refus(f"version : {VERSION}")
    garde_fous = {}
    for nom, texte in _objet("garde_fous", d["garde_fous"]).items():
        _identifiant("garde_fous", nom, FAMILLE, BORNES["famille"])
        garde_fous[nom] = _texte(f"garde_fous.{nom}", texte, BORNES["garde_fou"])
    vocabulaire = {}
    if len(_objet("familles", d["familles"])) > BORNES["vocabulaire"]:
        _refus("familles : trop long")
    for nom, applications in d["familles"].items():
        _identifiant("familles", nom, FAMILLE, BORNES["famille"])
        if not _liste(f"familles.{nom}", applications, BORNES["applications"]):
            _refus(f"familles.{nom} : une liste non vide")
        for a in applications:
            _identifiant(f"familles.{nom}", a, FAMILLE, BORNES["application"])
        vocabulaire[nom] = list(applications)
    metiers = {}
    if len(_objet("metiers", d["metiers"])) > BORNES["metiers"]:
        _refus("metiers : trop long")
    for nom, brut in d["metiers"].items():
        _identifiant("metiers", nom, FAMILLE, BORNES["famille"])
        m = _objet(f"metiers.{nom}", brut, CHAMPS_METIER)
        if type(m["genre"]) is not str or m["genre"] not in GENRES:
            _refus(f"metiers.{nom}.genre : {' ou '.join(GENRES)}")
        if any(f not in vocabulaire for f in _liste(f"metiers.{nom}.familles", m["familles"], BORNES["familles"])):
            _refus(f"metiers.{nom}.familles : famille inconnue")
        if any(g not in garde_fous for g in _liste(f"metiers.{nom}.garde_fous", m["garde_fous"])):
            _refus(f"metiers.{nom}.garde_fous : garde-fou inconnu")
        metiers[nom] = {"genre": m["genre"], "familles": list(m["familles"]), "garde_fous": list(m["garde_fous"])}
    if type(d["specialistes"]) is not list or not d["specialistes"]:
        _refus("specialistes : une liste non vide")
    specialistes, vus = [], set()
    for i, brut in enumerate(d["specialistes"]):
        s = _objet(f"specialistes.{i}", brut, CHAMPS)
        ident = _identifiant("id", s["id"], IDENTIFIANT, BORNES["id"])
        if ident in vus:
            _refus(f"{ident} : identifiant déjà pris")
        vus.add(ident)
        siens = _liste(f"{ident}.metiers", s["metiers"])
        if any(m not in metiers for m in siens):
            _refus(f"{ident}.metiers : métier inconnu")
        garde = _liste(f"{ident}.garde_fous", s["garde_fous"])
        if any(g not in garde_fous for g in garde):
            _refus(f"{ident}.garde_fous : garde-fou inconnu")
        familles = _liste(f"{ident}.familles_applications", s["familles_applications"], BORNES["familles"])
        if any(f not in vocabulaire for f in familles):
            _refus(f"{ident}.familles_applications : famille inconnue")
        specialistes.append({
            "id": ident,
            "nom": _texte(f"{ident}.nom", s["nom"], BORNES["nom"]),
            "metiers": list(siens),
            "description": _texte(f"{ident}.description", s["description"], BORNES["description"]),
            "categorie": _identifiant(f"{ident}.categorie", s["categorie"], IDENTIFIANT, BORNES["categorie"]),
            "garde_fous": list(garde),
            "familles_applications": list(familles),
            "role": _texte(f"{ident}.role", s["role"], BORNES["role"]),
        })
    return {"version": VERSION, "garde_fous": garde_fous, "familles": vocabulaire, "metiers": metiers, "specialistes": specialistes}


def specialiste(d: dict, ident: Any) -> dict | None:
    """Le spécialiste de cet identifiant, ou None."""
    if type(ident) is not str:
        return None
    return next((s for s in d["specialistes"] if s["id"] == ident), None)


def gabarit(d: dict, ident: Any) -> str | None:
    """Le gabarit d'un spécialiste : ses garde-fous, dans l'ordre de son en-tête, puis son rôle. None s'il est inconnu."""
    s = specialiste(d, ident)
    if s is None:
        return None
    return "\n\n".join([*(d["garde_fous"][g] for g in s["garde_fous"]), s["role"]])


def empreinte(texte: str) -> str:
    """L'empreinte d'un texte (SHA-256 de son UTF-8, en hexadécimal) : ce que les cas de parité comparent."""
    return hashlib.sha256(texte.encode("utf-8")).hexdigest()


def _yaml(texte: str) -> Any:
    """Le contenu d'un YAML écrit par MEGGA (une table, l'en-tête d'une règle)."""
    import yaml

    class _SansDoublon(yaml.SafeLoader):
        """Une clé écrite deux fois est refusée : safe_load garderait la dernière sans rien dire."""

    def _correspondance(chargeur, noeud, deep=False):
        cles = [chargeur.construct_object(k, deep=deep) for k, _ in noeud.value]
        if len(cles) != len(set(map(repr, cles))):
            _refus("table : une clé écrite deux fois")
        return chargeur.construct_mapping(noeud, deep=deep)

    _SansDoublon.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, _correspondance)
    return yaml.load(texte, Loader=_SansDoublon)


def table(chemin: Path | None = None) -> dict:
    """La table du lien entre spécialiste et application : ses familles, et les familles de chaque spécialiste du catalogue,
    ni plus ni moins. Leurs formes sont relues avec la définition (lire)."""
    from atelier import gabarits

    t = _objet("table", _yaml((chemin or TABLE).read_text(encoding="utf-8")), ("familles", "specialistes"))
    par_specialiste = _objet("table.specialistes", t["specialistes"])
    if set(par_specialiste) != set(gabarits.CATALOGUE):
        _refus("table.specialistes : chaque spécialiste du catalogue, et lui seul")
    return {"familles": t["familles"], "specialistes": par_specialiste}


def table_metiers(chemin: Path | None = None) -> dict:
    """La table des métiers. Leurs formes sont relues avec la définition (lire)."""
    t = _objet("métiers", _yaml((chemin or TABLE_METIERS).read_text(encoding="utf-8")), ("version", "metiers"))
    if type(t["version"]) is not int or t["version"] != VERSION_METIERS:
        _refus(f"métiers.version : {VERSION_METIERS}")
    return t["metiers"]


def definition(chemin_table: Path | None = None, chemin_metiers: Path | None = None) -> dict:
    """La définition tirée du catalogue : l'en-tête et le rôle de chaque fichier, les garde-fous, la table des familles et
    celle des métiers à côté."""
    from atelier import gabarits

    lien = table(chemin_table)

    garde_fous = {g: (gabarits.CATALOGUE_DIR / f"_{g}.md").read_text(encoding="utf-8").strip() for g in gabarits.GARDE_FOUS}
    specialistes = []
    for ident, modele in gabarits.CATALOGUE.items():
        fichier = f"{modele['categorie']}/{ident}.md"
        _, role = gabarits._lire(gabarits.CATALOGUE_DIR / fichier, fichier)
        specialistes.append({
            "id": ident,
            "nom": modele["titre"],
            "metiers": list(modele["metiers"]),
            "description": modele["description"],
            "categorie": modele["categorie"],
            "garde_fous": list(modele["garde_fous"]),
            "familles_applications": lien["specialistes"][ident],
            "role": role,
        })
    return lire({"version": VERSION, "garde_fous": garde_fous, "familles": lien["familles"],
                 "metiers": table_metiers(chemin_metiers), "specialistes": specialistes})


def charger(chemin: Path | None = None) -> dict:
    """La définition exportée, relue et validée."""
    return lire(json.loads((chemin or EXPORT).read_text(encoding="utf-8")))


def exporter() -> str:
    """Le fichier exporté, tel qu'il est gardé dans clone/commun."""
    return json.dumps(definition(), ensure_ascii=False, indent=2) + "\n"


if __name__ == "__main__":
    import sys

    sys.stdout.write(exporter())
