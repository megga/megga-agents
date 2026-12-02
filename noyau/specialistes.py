"""La définition du spécialiste (lot A du multi-agents du clone).

Les 283 spécialistes du catalogue (atelier/gabarits/catalogue) sont écrits une fois, dans l'en-tête et le rôle de leur
fichier. Le clone tourne dans un autre moteur, en TypeScript (clone/) : la définition lui est exportée en JSON
(clone/commun/specialistes.json), lue des deux côtés avec les mêmes règles (ici et clone/commun/specialistes.ts), et
vérifiée sur les mêmes cas (clone/commun/specialistes.cas.json ; tests/test_specialistes.py, clone/test/specialistes.test.ts).

    python -m noyau.specialistes > clone/commun/specialistes.json

Une définition : sa version, les garde-fous (leur texte, par nom) et les spécialistes. Un spécialiste : son identifiant
(le nom de son fichier), son nom, son métier, sa description, sa catégorie, ses garde-fous, son rôle, et ses familles
d'applications : des identifiants de MEGGA, vides tant que le lien entre spécialiste et application (sous-lot 26.3) ne
les a pas remplies. Rien n'y entre qui vienne d'un fournisseur de connexions.
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any

VERSION = 1
METIERS = ("general", "immobilier")
CHAMPS = ("id", "nom", "metier", "description", "categorie", "garde_fous", "familles_applications", "role")
# Un identifiant de spécialiste ou de catégorie : des minuscules et des chiffres, séparés par des traits d'union.
IDENTIFIANT = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
# Un nom de garde-fou, une famille d'applications : séparés par des tirets bas.
FAMILLE = re.compile(r"[a-z0-9]+(?:_[a-z0-9]+)*")
# Les longueurs, en caractères, au plus.
BORNES = {"id": 80, "nom": 120, "description": 1000, "categorie": 40, "role": 8000, "garde_fou": 4000, "famille": 40, "familles": 20}
# Tiret long, tiret moyen, point médian (Config.sans_artefacts).
INTERDITS = re.compile("[—–·]")
# Un texte dit quelque chose : autre chose que des espaces et des retours à la ligne.
PLEIN = re.compile(r"[^ \t\n\r]")

RACINE = Path(__file__).resolve().parent.parent
EXPORT = RACINE / "clone" / "commun" / "specialistes.json"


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
    d = _objet("définition", x, ("version", "garde_fous", "specialistes"))
    version = d["version"]
    if type(version) not in (int, float) or version != VERSION:
        _refus(f"version : {VERSION}")
    garde_fous = {}
    for nom, texte in _objet("garde_fous", d["garde_fous"]).items():
        _identifiant("garde_fous", nom, FAMILLE, BORNES["famille"])
        garde_fous[nom] = _texte(f"garde_fous.{nom}", texte, BORNES["garde_fou"])
    if type(d["specialistes"]) is not list or not d["specialistes"]:
        _refus("specialistes : une liste non vide")
    specialistes, vus = [], set()
    for i, brut in enumerate(d["specialistes"]):
        s = _objet(f"specialistes.{i}", brut, CHAMPS)
        ident = _identifiant("id", s["id"], IDENTIFIANT, BORNES["id"])
        if ident in vus:
            _refus(f"{ident} : identifiant déjà pris")
        vus.add(ident)
        if type(s["metier"]) is not str or s["metier"] not in METIERS:
            _refus(f"{ident}.metier : {' ou '.join(METIERS)}")
        garde = _liste(f"{ident}.garde_fous", s["garde_fous"])
        if any(g not in garde_fous for g in garde):
            _refus(f"{ident}.garde_fous : garde-fou inconnu")
        familles = _liste(f"{ident}.familles_applications", s["familles_applications"], BORNES["familles"])
        for f in familles:
            _identifiant(f"{ident}.familles_applications", f, FAMILLE, BORNES["famille"])
        specialistes.append({
            "id": ident,
            "nom": _texte(f"{ident}.nom", s["nom"], BORNES["nom"]),
            "metier": s["metier"],
            "description": _texte(f"{ident}.description", s["description"], BORNES["description"]),
            "categorie": _identifiant(f"{ident}.categorie", s["categorie"], IDENTIFIANT, BORNES["categorie"]),
            "garde_fous": list(garde),
            "familles_applications": list(familles),
            "role": _texte(f"{ident}.role", s["role"], BORNES["role"]),
        })
    return {"version": VERSION, "garde_fous": garde_fous, "specialistes": specialistes}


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


def definition() -> dict:
    """La définition tirée du catalogue : l'en-tête et le rôle de chaque fichier, les garde-fous à côté."""
    from atelier import gabarits

    garde_fous = {g: (gabarits.CATALOGUE_DIR / f"_{g}.md").read_text(encoding="utf-8").strip() for g in gabarits.GARDE_FOUS}
    specialistes = []
    for ident, modele in gabarits.CATALOGUE.items():
        fichier = f"{modele['categorie']}/{ident}.md"
        _, role = gabarits._lire(gabarits.CATALOGUE_DIR / fichier, fichier)
        specialistes.append({
            "id": ident,
            "nom": modele["titre"],
            "metier": modele["reglages"]["metier"],
            "description": modele["description"],
            "categorie": modele["categorie"],
            "garde_fous": list(modele["garde_fous"]),
            # Rempli par le lien entre spécialiste et application (sous-lot 26.3).
            "familles_applications": [],
            "role": role,
        })
    return lire({"version": VERSION, "garde_fous": garde_fous, "specialistes": specialistes})


def charger(chemin: Path | None = None) -> dict:
    """La définition exportée, relue et validée."""
    return lire(json.loads((chemin or EXPORT).read_text(encoding="utf-8")))


def exporter() -> str:
    """Le fichier exporté, tel qu'il est gardé dans clone/commun."""
    return json.dumps(definition(), ensure_ascii=False, indent=2) + "\n"


if __name__ == "__main__":
    import sys

    sys.stdout.write(exporter())
