"""Les règles vérifiées d'un pays (loi, usage), écrites par MEGGA pour les agents du catalogue.

Une fiche par sujet : atelier/gabarits/catalogue/_regles/<metier>/<PAYS>/<sujet>.md, où le métier est pris dans _metiers.yaml et
le pays en deux majuscules. Un en-tête YAML entre deux lignes `---`, puis le texte, dans la langue du texte officiel :

    titre: ce que la fiche règle
    region: la partie du pays où la règle vaut (facultatif : tout le pays)
    lue: 2026-12-31       # le jour où les sources ont été lues
    relire: 2027-06-30    # le jour où les relire, deux ans après au plus
    sources:
      - titre: le texte officiel
        adresse: https://...
        version: la version lue, entre guillemets si c'est une date ou un nombre

Le texte tient sous les titres de TITRES, dans cet ordre, et sous aucun autre : un brouillon, avec ses doutes, ne passe pas.
Trois niveaux de dossiers : ni atelier/gabarits, ni scripts/catalogue_agency_agents.py ne prennent une fiche pour un spécialiste.

Le clone les lit dans leur export (clone/commun/regles.json ; clone/src/titulaire/regles-pays.ts) :

    python -m noyau.regles > clone/commun/regles.json
    python -m noyau.regles --a-relire     les fiches à relire dans les deux semaines ; sort en 1 s'il y en a
"""

from __future__ import annotations

import json
import re
import unicodedata
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import yaml

from .specialistes import IDENTIFIANT, TABLE, _identifiant, _objet, _refus, _yaml, table_metiers
from .specialistes import _texte as _borne

VERSION = 1
DOSSIER = TABLE.with_name("_regles")
CHAMPS = ("titre", "lue", "relire", "sources")
FACULTATIFS = ("region",)
CHAMPS_SOURCE = ("titre", "adresse", "version")
OBLIGATOIRES = ("La règle", "Ce que l'agent doit faire", "Ce que l'agent doit refuser ou signaler")
TITRES = (*OBLIGATOIRES, "Les cas où la règle change")
# Les parties d'un brouillon : refusées où qu'elles soient dans le texte.
BROUILLON = ("Ce qui reste douteux", "État de la lecture")
# Les longueurs, en caractères, et le nombre de sources d'une fiche, au plus.
BORNES = {"sujet": 80, "titre": 120, "region": 120, "source": 300, "adresse": 500, "sources": 10, "texte": 6000}
# Une fiche se relit au plus deux ans après sa lecture (une année mal tapée taisait l'alerte), et l'alerte part deux semaines avant.
RELIRE_MAX = timedelta(days=731)
AVANCE = timedelta(days=14)
PAYS = re.compile(r"[A-Z]{2}")
ADRESSE = re.compile(r"https://[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:[/?#]\S*)?")
# Une ligne de titre de niveau 1 ou 2, et la ligne qui souligne un titre (l'autre forme du Markdown).
TITRE = re.compile(r"\s*#{1,2}(?!#)")
SOULIGNE = re.compile(r"\s*(?:=+|-{2,})\s*")
# Ce qu'une fiche ne porte jamais. La passerelle du clone la laisse passer sans la relire (clone/passerelle/src/fiches.ts) : un
# jeton de son sas (« [ADRESSE_1] ») y prendrait la vraie valeur au retour. « MEGGA : » est réécrit par le moteur (neutraliser.ts).
INTERDITS = {
    "un mot en majuscules entre crochets, la forme d'un jeton": re.compile(r"\[[A-Z_]+[0-9]*\]"),
    "« MEGGA : »": re.compile(r"megga\s*:", re.IGNORECASE),
    "une adresse en http": re.compile(r"http://", re.IGNORECASE),
    "un courriel": re.compile(r"\S@\S"),
    "une note de brouillon": re.compile(r"\bTODO\b|<!--"),
}


def _texte(nom: str, v: Any, maximum: int, lignes: bool = False) -> str:
    """Un texte d'une fiche, sans INTERDITS ni signe invisible ; sur plusieurs lignes seulement avec `lignes`."""
    texte = _borne(nom, v, maximum)
    for c in texte:
        if unicodedata.category(c) in ("Cc", "Cf", "Co", "Zl", "Zp") and not (lignes and c == "\n"):
            _refus(f"{nom} : signe invisible ou retour à la ligne (U+{ord(c):04X})")
    for quoi, forme in INTERDITS.items():
        if forme.search(texte):
            _refus(f"{nom} : {quoi}")
    return texte


def _date(nom: str, v: Any) -> date:
    if type(v) is not date:
        _refus(f"{nom} : une date AAAA-MM-JJ")
    return v


def _corps(ou: str, brut: str) -> str:
    """Le texte d'une fiche : ses sections, dans l'ordre de TITRES, chacune pleine."""
    texte = _texte(f"{ou} : texte", brut.strip(), BORNES["texte"], lignes=True)
    if restes := [b for b in BROUILLON if b.lower() in texte.lower()]:
        _refus(f"{ou} : une partie de brouillon ({restes[0]})")
    sections: list[tuple[str, list[str]]] = []
    for ligne in texte.split("\n"):
        if SOULIGNE.fullmatch(ligne):
            _refus(f"{ou} : ni filet, ni titre souligné")
        if TITRE.match(ligne):
            titre = ligne.rstrip().removeprefix("## ")
            if titre not in TITRES:
                _refus(f"{ou} : titre refusé ({ligne.strip()}), seulement ## {', ## '.join(TITRES)}")
            sections.append((titre, []))
        elif not sections:
            _refus(f"{ou} : rien avant ## {TITRES[0]}")
        else:
            sections[-1][1].append(ligne)
    titres = [t for t, _ in sections]
    if titres != [t for t in TITRES if t in titres]:
        _refus(f"{ou} : chaque titre une fois, dans l'ordre : {', '.join(TITRES)}")
    if manquants := [t for t in OBLIGATOIRES if t not in titres]:
        _refus(f"{ou} : {', '.join(manquants)} : manquant")
    if vides := [t for t, lignes in sections if not "".join(lignes).strip()]:
        _refus(f"{ou} : {', '.join(vides)} : vide")
    return texte


def _source(ou: str, x: Any) -> dict:
    s = _objet(ou, x, CHAMPS_SOURCE)
    adresse = _texte(f"{ou}.adresse", s["adresse"], BORNES["adresse"])
    if not ADRESSE.fullmatch(adresse):
        _refus(f"{ou}.adresse : une adresse en https")
    return {"titre": _texte(f"{ou}.titre", s["titre"], BORNES["source"]), "adresse": adresse,
            "version": _texte(f"{ou}.version", s["version"], BORNES["source"])}


def lire(chemin: Path, dossier: Path, metiers: Any) -> dict:
    """Une fiche validée ; DefinitionInvalide sinon. Son métier, son pays et son sujet viennent de son chemin."""
    parties = chemin.relative_to(dossier).parts
    ou = "/".join(parties)
    if len(parties) != 3 or chemin.suffix != ".md":
        _refus(f"{ou} : <metier>/<PAYS>/<sujet>.md")
    metier, pays, sujet = parties[0], parties[1], chemin.stem
    if metier not in metiers:
        _refus(f"{ou} : métier inconnu")
    _identifiant(f"{ou} : pays", pays, PAYS, 2)
    _identifiant(f"{ou} : sujet", sujet, IDENTIFIANT, BORNES["sujet"])
    ouvre, _, reste = chemin.read_text(encoding="utf-8").partition("\n")
    entete, separe, corps = reste.partition("\n---\n")
    if ouvre != "---" or not separe:
        _refus(f"{ou} : un en-tête YAML entre deux lignes ---, puis le texte")
    try:
        e = _objet("en-tête", _yaml(entete))
    except (yaml.YAMLError, ValueError) as x:  # une date qui n'existe pas lève ValueError
        _refus(f"{ou} : en-tête illisible ({' '.join(str(x).split())})")
    if inconnus := [k for k in e if k not in CHAMPS + FACULTATIFS]:
        _refus(f"{ou} : {', '.join(map(str, inconnus))} : champ inconnu")
    if manquants := [k for k in CHAMPS if k not in e]:
        _refus(f"{ou} : {', '.join(manquants)} : manquant")
    lue, relire = _date(f"{ou} : lue", e["lue"]), _date(f"{ou} : relire", e["relire"])
    if not timedelta(0) < relire - lue <= RELIRE_MAX:
        _refus(f"{ou} : relire : après lue, de deux ans au plus")
    sources = e["sources"]
    if type(sources) is not list or not sources or len(sources) > BORNES["sources"]:
        _refus(f"{ou} : sources : une liste de 1 à {BORNES['sources']}")
    return {
        "metier": metier,
        "pays": pays,
        "sujet": sujet,
        "titre": _texte(f"{ou} : titre", e["titre"], BORNES["titre"]),
        "region": _texte(f"{ou} : region", e["region"], BORNES["region"]) if "region" in e else None,
        "lue": lue.isoformat(),
        "relire": relire.isoformat(),
        "sources": [_source(f"{ou} : sources.{i}", s) for i, s in enumerate(sources)],
        "texte": _corps(ou, corps),
    }


def fiches(dossier: Path | None = None) -> list[dict]:
    """Toutes les fiches, validées, par métier, pays et sujet ; aucune tant que le dossier n'existe pas. Un sujet ne s'écrit
    qu'une fois par pays, tous métiers compris : un agent de deux métiers n'en lirait qu'une sur deux."""
    dossier = dossier or DOSSIER
    metiers = table_metiers()
    chemins = [c for c in dossier.rglob("*") if c.is_file() and not c.name.startswith(".")]
    l = sorted((lire(c, dossier, metiers) for c in chemins), key=lambda f: (f["metier"], f["pays"], f["sujet"]))
    vus: dict[tuple[str, str], str] = {}
    for f in l:
        if autre := vus.get((f["pays"], f["sujet"])):
            _refus(f"{f['metier']}/{f['pays']}/{f['sujet']}.md : sujet déjà écrit pour ce pays ({autre})")
        vus[f["pays"], f["sujet"]] = f["metier"]
    return l


def exporter(dossier: Path | None = None) -> str:
    """Le fichier exporté, tel qu'il est gardé dans clone/commun."""
    return json.dumps({"version": VERSION, "fiches": fiches(dossier)}, ensure_ascii=False, indent=2) + "\n"


def a_relire(jour: date, dossier: Path | None = None) -> list[dict]:
    """Les fiches à relire ce jour-là ou dans les deux semaines, et celles dites lues plus tard : une date fausse."""
    return [f for f in fiches(dossier) if f["relire"] <= (jour + AVANCE).isoformat() or f["lue"] > jour.isoformat()]


def main(arguments: list[str] | None = None, jour: date | None = None, dossier: Path | None = None) -> int:
    import argparse
    import sys

    p = argparse.ArgumentParser(prog="python -m noyau.regles", description=__doc__.splitlines()[0])
    p.add_argument("--a-relire", action="store_true", help="les fiches à relire dans les deux semaines")
    if not p.parse_args(arguments).a_relire:
        sys.stdout.write(exporter(dossier))
        return 0
    l = a_relire(jour or date.today(), dossier)
    for f in l:
        print(f"{f['metier']}/{f['pays']}/{f['sujet']}.md : lue le {f['lue']}, à relire le {f['relire']}")
    return 1 if l else 0


if __name__ == "__main__":
    raise SystemExit(main())
