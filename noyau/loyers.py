"""Les loyers de référence des communes françaises où les loyers sont encadrés, relevés par MEGGA dans les arrêtés des préfets.

Dans atelier/gabarits/catalogue/_loyers/FR : arretes.yaml (un arrêté par territoire, ses dates, sa source, le secteur de chaque
commune), montants.csv (une ligne par secteur, type de logement, nombre de pièces et époque, en euros par m²) et
quartiers-paris.csv. montants.csv répète l'arrêté et ses dates sur chaque ligne : un écart avec arretes.yaml est refusé.

Le clone les lit dans leur export (clone/commun/loyers.json, en centimes ; clone/commun/loyers.ts) :

    python -m noyau.loyers > clone/commun/loyers.json
    python -m noyau.loyers --a-relire     les arrêtés à relire dans les deux semaines ; sort en 1 s'il y en a
"""

from __future__ import annotations

import csv
import json
import re
import unicodedata
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

from . import regles
from .regles import ADRESSE, AVANCE, BORNES, RELIRE_MAX, _date, _source, _texte
from .specialistes import TABLE, _liste, _objet, _refus, _yaml

VERSION = 1
DOSSIER = TABLE.with_name("_loyers") / "FR"
FICHE_COMMUNES = regles.DOSSIER / "immobilier" / "FR" / "encadrement-loyers-communes.md"
CHAMPS = ("nom", "departement", "nom_departement", "region", "arrete", "source", "du", "lue", "relire", "communes", "codes_postaux")
FACULTATIFS = ("au", "carte", "reserve", "en_partie", "notes", "homonymes", "autres_noms")
DEPARTEMENT = re.compile(r"[0-9]{2}|2[AB]|97[0-9]")
SECTEUR = re.compile(r"[0-9]{1,3}|[A-Z]")
TYPES = ("tous", "appartement", "maison")
# Les époques d'un arrêté, de la plus ancienne à la plus récente : quatre, ou cinq quand la dernière est coupée en deux.
EPOQUES = (("avant 1946", "1946-1970", "1971-1990", "après 1990"),
           ("avant 1946", "1946-1970", "1971-1990", "1991-2005", "après 2005"))
# Les pièces d'un arrêté : la dernière ligne vaut au-delà de quatre, sauf si l'arrêté écrit « 4 » seulement.
PIECES = (("1", "2", "3", "4 et plus"), ("1", "2", "3", "4"))
COLONNES = ("territoire", "arrete", "valable_du", "valable_au", "secteur", "type_logement", "pieces", "epoque", "vide_reference",
            "vide_majore", "vide_minore", "meuble_majoration", "meuble_reference", "meuble_majore", "meuble_minore")
COLONNES_PARIS = ("quartier", "nom", "arrondissement", "secteur")
ARRONDI = Decimal("0.05")


def _table(chemin: Path, colonnes: tuple[str, ...]) -> list[dict[str, str]]:
    with chemin.open(encoding="utf-8", newline="") as f:
        lecteur = csv.DictReader(f, delimiter=";", strict=True)
        lignes = list(lecteur)
    if tuple(lecteur.fieldnames or ()) != colonnes or any(None in l or None in l.values() for l in lignes):
        _refus(f"{chemin.name} : les colonnes {';'.join(colonnes)}")
    return lignes


def _secteurs(ou: str, v: Any) -> list[str]:
    l = _liste(ou, v if type(v) is list else [v])
    if not l or not all(SECTEUR.fullmatch(s) for s in l):
        _refus(f"{ou} : un secteur entre guillemets, ou une liste de secteurs")
    return l


def _territoire(x: Any) -> dict:
    """Un arrêté d'arretes.yaml, validé, sans ses montants."""
    t = _objet("territoire", x)
    ou = _texte("territoire : nom", t.get("nom"), 80)
    if inconnus := [k for k in t if k not in CHAMPS + FACULTATIFS]:
        _refus(f"{ou} : {', '.join(map(str, inconnus))} : champ inconnu")
    if manquants := [k for k in CHAMPS if k not in t]:
        _refus(f"{ou} : {', '.join(manquants)} : manquant")
    du, lue, relire = (_date(f"{ou} : {k}", t[k]) for k in ("du", "lue", "relire"))
    au = _date(f"{ou} : au", t["au"]) if "au" in t else None
    if not timedelta(0) < relire - lue <= RELIRE_MAX:
        _refus(f"{ou} : relire : après lue, de deux ans au plus")
    if au and not (du < au and relire <= au + timedelta(days=1)):
        _refus(f"{ou} : au : après du, et relire le lendemain au plus tard")
    if "carte" in t and not ADRESSE.fullmatch(_texte(f"{ou} : carte", t["carte"], BORNES["adresse"])):
        _refus(f"{ou} : carte : une adresse en https")
    reserve = _objet(f"{ou} : reserve", t["reserve"], ("apres", "texte")) if "reserve" in t else None
    if reserve and not (au and du <= _date(f"{ou} : reserve.apres", reserve["apres"]) < au):
        _refus(f"{ou} : reserve.apres : entre du et au")
    departement, homonymes = t["departement"], _objet(f"{ou} : homonymes", t.get("homonymes", {}))
    for nom, ailleurs in (("departement", [departement]), *homonymes.items()):
        if not all(DEPARTEMENT.fullmatch(d) for d in _liste(f"{ou} : {nom}", ailleurs)) or not ailleurs:
            _refus(f"{ou} : {nom} : un département entre guillemets, ou une liste")
        if nom != "departement" and departement in ailleurs:
            _refus(f"{ou} : homonymes.{nom} : les autres départements seulement")
    communes = {_texte(f"{ou} : commune", c, 80): _secteurs(f"{ou} : {c}", s) for c, s in _objet(f"{ou} : communes", t["communes"]).items()}
    partie, notes = _liste(f"{ou} : en_partie", t.get("en_partie", [])), _objet(f"{ou} : notes", t.get("notes", {}))
    codes = _objet(f"{ou} : codes_postaux", t["codes_postaux"])
    if set(codes) != set(communes):
        _refus(f"{ou} : codes_postaux : ceux de chaque commune ({', '.join(sorted(set(codes) ^ set(communes)))})")
    for c, l in codes.items():
        if not _liste(f"{ou} : codes_postaux.{c}", l) or not all(re.fullmatch(r"[0-9]{5}", x) and x.startswith(departement) for x in l):
            _refus(f"{ou} : codes_postaux.{c} : cinq chiffres entre guillemets, du département {departement}")
    autres = {c: [_texte(f"{ou} : autres_noms.{c}", n, 80) for n in _liste(f"{ou} : autres_noms.{c}", l)]
              for c, l in _objet(f"{ou} : autres_noms", t.get("autres_noms", {})).items()}
    if inconnues := [c for c in (*partie, *notes, *homonymes, *autres) if c not in communes and not (c in homonymes and f"{c}-sur-Seine" in communes)]:
        _refus(f"{ou} : {', '.join(map(str, inconnues))} : commune absente de ce territoire")
    source = _source(f"{ou} : source", t["source"])
    return {
        "nom": ou,
        "departement": departement,
        "environs": [_texte(f"{ou} : {k}", t[k], 80) for k in ("nom_departement", "region")],
        "arrete": _texte(f"{ou} : arrete", t["arrete"], 80),
        "source": source,
        "du": du.isoformat(),
        "au": au.isoformat() if au else None,
        "lue": lue.isoformat(),
        "relire": relire.isoformat(),
        "carte": t.get("carte", source["adresse"]),
        "reserve": {"apres": reserve["apres"].isoformat(),
                    "texte": _texte(f"{ou} : reserve.texte", reserve["texte"], 400)} if reserve else None,
        # `homonymes` : les noms de cette commune, entier ou court, qui ne la désignent qu'avec son département.
        "communes": [{"nom": c, "secteurs": s, "en_partie": c in partie, "codes_postaux": codes[c], "autres_noms": autres.get(c, []),
                      "homonymes": [h for h in homonymes if c in (h, f"{h}-sur-Seine")],
                      "note": _texte(f"{ou} : notes.{c}", notes[c], 400) if c in notes else None} for c, s in communes.items()],
    }


def _centimes(ou: str, v: str) -> int:
    try:
        n = Decimal(v) * 100
    except InvalidOperation:
        _refus(f"{ou} : un montant ({v})")
    if not n.is_finite() or n <= 0 or n != int(n):
        _refus(f"{ou} : un montant ({v})")
    return int(n)


def _ligne(ou: str, l: dict[str, str]) -> list[int]:
    """Les six loyers d'une ligne, en centimes : référence, majoré, minoré, vide puis meublé."""
    m = {c: _centimes(f"{ou} : {c}", l[c]) for c in COLONNES[8:]}
    if m["meuble_reference"] != m["vide_reference"] + m["meuble_majoration"]:
        _refus(f"{ou} : le meublé vaut le vide plus la majoration")
    for g in ("vide", "meuble"):
        for quoi, taux in (("majore", Decimal("1.2")), ("minore", Decimal("0.7"))):
            if abs(m[f"{g}_{quoi}"] - m[f"{g}_reference"] * taux) > ARRONDI * 100:
                _refus(f"{ou} : {g}_{quoi} : {'20 % au-dessus' if quoi == 'majore' else '30 % au-dessous'} de la référence, à l'arrondi près")
    return [m[f"{g}_{quoi}"] for g in ("vide", "meuble") for quoi in ("reference", "majore", "minore")]


def _montants(t: dict, lignes: list[dict[str, str]]) -> dict:
    """Les loyers d'un territoire : par secteur et type, une ligne par nombre de pièces puis par époque, sans trou."""
    ou = t["nom"]
    entete = (t["arrete"], t["du"], t["au"] or "")
    vues: dict[tuple[str, str], dict[tuple[str, str], list[int]]] = {}
    for l in lignes:
        cle = (l["pieces"], l["epoque"])
        ici = f"{ou}, secteur {l['secteur']}, {l['type_logement']}, {', '.join(cle)}"
        if (l["arrete"], l["valable_du"], l["valable_au"]) != entete:
            _refus(f"{ici} : l'arrêté et ses dates diffèrent d'arretes.yaml")
        bloc = vues.setdefault((l["secteur"], l["type_logement"]), {})
        if cle in bloc:
            _refus(f"{ici} : écrit deux fois")
        bloc[cle] = _ligne(ici, l)
    epoques = max(EPOQUES, key=lambda e: sum(l["epoque"] in e for l in lignes))
    pieces = max(PIECES, key=lambda p: sum(l["pieces"] in p for l in lignes))
    ordre = [(p, e) for p in pieces for e in epoques]
    par_secteur: dict[str, dict[str, list[list[int]]]] = {}
    for (secteur, type_), bloc in vues.items():
        if type_ not in TYPES:
            _refus(f"{ou}, secteur {secteur} : type inconnu ({type_})")
        if set(bloc) != set(ordre):
            _refus(f"{ou}, secteur {secteur}, {type_} : {len(ordre)} lignes, chaque nombre de pièces à chaque époque")
        par_secteur.setdefault(secteur, {})[type_] = [bloc[c] for c in ordre]
    for secteur, types in par_secteur.items():
        if set(types) not in ({"tous"}, {"appartement", "maison"}):
            _refus(f"{ou}, secteur {secteur} : tous, ou appartement et maison")
    cites = {s for c in t["communes"] for s in c["secteurs"]}
    if cites != set(par_secteur):
        _refus(f"{ou} : secteurs des communes et des montants différents ({', '.join(sorted(cites ^ set(par_secteur)))})")
    return {"epoques": list(epoques), "pieces": list(pieces), "montants": par_secteur}


def _quartiers(chemin: Path, paris: dict) -> list[dict]:
    """Les 80 quartiers administratifs de Paris, quatre par arrondissement, dans l'ordre."""
    l = [{"nom": _texte("quartier", x["nom"], 80), "arrondissement": x["arrondissement"], "secteur": x["secteur"], "n": x["quartier"]}
         for x in _table(chemin, COLONNES_PARIS)]
    if [(q.pop("n"), q["arrondissement"]) for q in l] != [(str(i + 1), str(i // 4 + 1)) for i in range(80)]:
        _refus(f"{chemin.name} : 80 quartiers dans l'ordre, quatre par arrondissement")
    if {q["secteur"] for q in l} != set(paris["communes"][0]["secteurs"]):
        _refus(f"{chemin.name} : les secteurs de Paris dans arretes.yaml")
    return [{**q, "arrondissement": int(q["arrondissement"])} for q in l]


def communes_encadrees(fiche: Path = FICHE_COMMUNES) -> tuple[set[str], set[str]]:
    """Les communes du tableau de la règle encadrement-loyers-communes, et celles encadrées en partie."""
    toutes, partie = set(), set()
    for territoire, cellule in re.findall(r"^\| ([^|]+) \| ([^|]+) \| n° [^|]+\|$", fiche.read_text(encoding="utf-8"), re.MULTILINE):
        texte = territoire if cellule == "toute la ville" else cellule.removeprefix("la commune de ").removesuffix(" seulement")
        noms = {n.removeprefix("avec ") for n in re.split(r", | et ", texte)}
        toutes |= noms
        if "une partie de la commune" in territoire:
            partie |= noms
    return toutes, partie


def cles(nom: str) -> set[str]:
    """Ce qui fait reconnaître un nom : sans accents ni signes, « st » en toutes lettres, avec et sans son article (le même calcul
    que clone/commun/loyers.ts)."""
    plat = "".join(c for c in unicodedata.normalize("NFKD", nom.lower().replace("œ", "oe")) if not unicodedata.combining(c))
    mots = re.sub(r"\bst(e?)\b", r"saint\1", re.sub(r"[^a-z0-9]+", " ", plat).strip())
    return {m.replace(" ", "") for m in (mots, re.sub(r"^(?:les?|la|l) (?=.)", "", mots))}


def loyers(dossier: Path | None = None, fiche: Path = FICHE_COMMUNES) -> dict:
    """Les arrêtés, leurs montants et les quartiers de Paris, contrôlés ; DefinitionInvalide au premier écart."""
    dossier = dossier or DOSSIER
    brut = _yaml((dossier / "arretes.yaml").read_text(encoding="utf-8"))
    if type(brut) is not list or not brut:
        _refus("arretes.yaml : une liste de territoires")
    territoires = [_territoire(x) for x in brut]
    lignes = _table(dossier / "montants.csv", COLONNES)
    noms = [t["nom"] for t in territoires]
    if len(set(noms)) != len(noms) or set(noms) != {l["territoire"] for l in lignes}:
        _refus("arretes.yaml et montants.csv : les mêmes territoires, chacun une fois")
    for t in territoires:
        t |= _montants(t, [l for l in lignes if l["territoire"] == t["nom"]])
    communes = [c for t in territoires for c in t["communes"]]
    ecrites = ({c["nom"] for c in communes}, {c["nom"] for c in communes if c["en_partie"]})
    for quoi, ici, la in zip(("communes", "communes encadrées en partie"), ecrites, communes_encadrees(fiche)):
        if ici != la:
            _refus(f"arretes.yaml : {quoi} différentes de la règle {fiche.stem} ({', '.join(sorted(ici ^ la))})")
    paris = next((t for t in territoires if t["nom"] == "Paris"), None)
    if not paris:
        _refus("arretes.yaml : Paris manque")
    quartiers = _quartiers(dossier / "quartiers-paris.csv", paris)
    noms_communes = [n for c in communes for n in (*{c["nom"], *c["homonymes"]}, *c["autres_noms"])]
    for quoi, l in (("communes", noms_communes), ("quartiers", [q["nom"] for q in quartiers])):
        lues = [k for nom in l for k in cles(nom)]
        if len(set(lues)) != len(lues):
            _refus(f"{quoi} : deux noms qui se lisent pareil")
    return {"territoires": territoires, "quartiers": quartiers}


def exporter(dossier: Path | None = None) -> str:
    """Le fichier exporté, tel qu'il est gardé dans clone/commun."""
    return json.dumps({"version": VERSION, **loyers(dossier)}, ensure_ascii=False, separators=(",", ":")) + "\n"


def a_relire(jour: date, dossier: Path | None = None) -> list[dict]:
    """Les arrêtés à relire ce jour-là ou dans les deux semaines, et ceux dits lus plus tard : une date fausse."""
    return [t for t in loyers(dossier)["territoires"] if t["relire"] <= (jour + AVANCE).isoformat() or t["lue"] > jour.isoformat()]


def main(arguments: list[str] | None = None, jour: date | None = None, dossier: Path | None = None) -> int:
    import argparse
    import sys

    p = argparse.ArgumentParser(prog="python -m noyau.loyers", description=__doc__.splitlines()[0])
    p.add_argument("--a-relire", action="store_true", help="les arrêtés à relire dans les deux semaines")
    if not p.parse_args(arguments).a_relire:
        sys.stdout.write(exporter(dossier))
        return 0
    l = a_relire(jour or date.today(), dossier)
    for t in l:
        print(f"{t['nom']}, {t['arrete']} : lu le {t['lue']}, à relire le {t['relire']}")
    return 1 if l else 0


if __name__ == "__main__":
    raise SystemExit(main())
