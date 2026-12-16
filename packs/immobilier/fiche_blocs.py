"""La fiche PDF bloc par bloc (étape 3 du plan de la fiche PDF, 16.12.2026), sans réseau : ce que voir_fiche montre au
modèle et ce que modifier_fiche applique.

Une fiche se lit comme une liste numérotée : le titre de la couverture (1) et l'accroche (2), dont seul le texte se
remplace, puis chaque bloc de la description dans l'ordre (paragraphe, intertitre, liste, saut de page), avec le
tableau des détails et les équipements à leur place. Leur place est un bloc de la description (["details"],
["equipements"]), sinon, absents, ils sont après le texte, les détails puis les équipements. Puis les photos, numérotées
à part (la 1 fait la couverture).

Les opérations visent les numéros tels que la liste les a montrés, avant l'appel : un bloc ajouté ou transformé par une
opération ne se vise pas dans le même appel. Elles s'appliquent toutes ou aucune : une opération impossible lève une
ValueError qui dit laquelle et pourquoi, et rien n'est changé.

Le refus d'une fiche anonyme (verifier_anonyme) nomme le passage avec les mots du courtier (le titre, le paragraphe qui
commence par « … », la ligne « Contact » des détails…) et sa page, jamais un numéro de bloc ni un identifiant.
"""

from __future__ import annotations

import copy
import math
import re
from dataclasses import dataclass, field

from . import fiche as fiches
from . import garde

# Les genres d'un bloc, en mots pour le modèle.
GENRES = {"titre_couverture": "titre de la couverture", "accroche": "accroche", "paragraphe": "paragraphe",
          "intertitre": "intertitre", "liste": "liste", "saut": "saut de page", "details": "tableau des détails",
          "equipements": "équipements", "inconnu": "bloc d'une autre forme"}
FIXES = ("titre_couverture", "accroche")  # en tête, non déplaçables
MARQUEURS = ("details", "equipements")
OPERATIONS = ("remplacer", "genre", "deplacer", "supprimer", "ajouter", "poser_saut", "retirer_saut", "ajouter_ligne",
              "retirer_ligne", "renommer_ligne", "ordre_photos", "couverture", "retirer_photo")
LIBELLE_MAX = 60
EQUIPEMENTS_MAX = 24
# Les bornes d'un appel, vérifiées avant toute composition (relecture du 16.12.2026) : OPERATIONS_MAX opérations, et une
# fiche obtenue d'au plus ELEMENTS_MAX éléments, comptés comme la gestion du site (elementsDuFlux de sa fiche.mjs, comme
# FLUX_MAX du service de fiche).
OPERATIONS_MAX = 50
ELEMENTS_MAX = 400


@dataclass
class Bloc:
    """Un bloc de la liste. `n` : son numéro montré (None pour un bloc ajouté ou transformé dans l'appel) ; `indice` : sa
    place dans la description lue (None : fixe, ou marqueur implicite) ; `explicite` : un marqueur présent dans la
    description (ou matérialisé par un déplacement)."""

    n: int | None
    genre: str
    texte: object = None
    indice: int | None = None
    explicite: bool = True
    brut: object = None  # un bloc d'une autre forme, rendu tel quel


@dataclass
class Ligne:
    n: int | None
    libelle: str
    valeur: str


@dataclass
class Document:
    titre: str
    accroche: str
    blocs: list[Bloc]  # la description, marqueurs compris, dans l'ordre
    lignes: list[Ligne]
    equipements: list[str]
    photos: list[tuple[int | None, object]] = field(default_factory=list)


def _texte(t) -> str:
    return " ".join(str(t or "").split())


def lire(fiche: dict, photos: list | None = None) -> Document:
    """La fiche (ses six champs suffisent) en document numéroté. `photos` : les photos dans leur ordre (des chemins du
    site, ou des numéros de médias pour un bien hors du site) ; par défaut, celles de la fiche."""
    blocs, n = [], 3
    vus = set()
    for i, b in enumerate(fiche.get("description") or []):
        if isinstance(b, str):
            bloc = Bloc(n, "paragraphe", b, i)
        elif isinstance(b, (list, tuple)) and len(b) == 2 and b[0] == "titre":
            bloc = Bloc(n, "intertitre", str(b[1]), i)
        elif isinstance(b, (list, tuple)) and len(b) == 2 and b[0] == "liste" and isinstance(b[1], list):
            bloc = Bloc(n, "liste", [str(x) for x in b[1]], i)
        elif isinstance(b, (list, tuple)) and len(b) == 1 and b[0] == "saut":
            bloc = Bloc(n, "saut", None, i)
        elif isinstance(b, (list, tuple)) and len(b) == 1 and b[0] in MARQUEURS and b[0] not in vus:
            vus.add(b[0])
            bloc = Bloc(n, b[0], None, i)
        else:
            bloc = Bloc(n, "inconnu", None, i, brut=copy.deepcopy(b))
        blocs.append(bloc)
        n += 1
    # Les marqueurs absents : après le texte, les détails puis les équipements.
    for m in MARQUEURS:
        if m not in vus:
            blocs.append(Bloc(n, m, None, None, explicite=False))
            n += 1
    lignes = []
    for k, d in enumerate(fiche.get("details") or [], 1):
        a, b = (d[0], d[1]) if isinstance(d, (list, tuple)) and len(d) == 2 else (str(d), "")
        lignes.append(Ligne(k, str(a), str(b)))
    liste = (fiche.get("photos") or []) if photos is None else photos
    # Le titre tel qu'il est rangé : il ne se nettoie qu'à un « remplacer » (une fiche relue puis réécrite ne change pas).
    return Document(str(fiche.get("titre") or ""), str(fiche.get("accroche") or ""), blocs, lignes,
                    [str(x) for x in fiche.get("equipements") or []], [(k, p) for k, p in enumerate(liste, 1)])


def numerotes(doc: Document) -> list[Bloc]:
    """Tous les blocs dans l'ordre de la liste : le titre (1), l'accroche (2), puis la description."""
    return [Bloc(1, "titre_couverture", doc.titre), Bloc(2, "accroche", doc.accroche), *doc.blocs]


def description_de(doc: Document) -> list:
    """La description du document : un marqueur implicite resté à sa place implicite (en fin, les détails avant les
    équipements) n'est pas écrit ; un marqueur déplacé, ou dont la place a changé, l'est."""
    sortie: list[tuple[Bloc, object]] = []
    for b in doc.blocs:
        if b.genre == "paragraphe":
            sortie.append((b, b.texte))
        elif b.genre == "intertitre":
            sortie.append((b, ["titre", b.texte]))
        elif b.genre == "liste":
            sortie.append((b, ["liste", list(b.texte)]))
        elif b.genre == "saut":
            sortie.append((b, ["saut"]))
        elif b.genre in MARQUEURS:
            sortie.append((b, [b.genre]))
        else:
            sortie.append((b, copy.deepcopy(b.brut)))
    # Les équipements en dernier et implicites ne s'écrivent pas ; puis les détails en dernier et implicites, de même.
    # Jamais l'inverse : des équipements suivis des détails garderaient sinon leur place implicite, avant eux. Un marqueur
    # juste après un saut de page s'écrit : le saut ne reste pas seul en fin de description.
    for genre in MARQUEURS[::-1]:
        if (sortie and sortie[-1][0].genre == genre and not sortie[-1][0].explicite
                and not (len(sortie) > 1 and sortie[-2][0].genre == "saut")):
            sortie.pop()
    return [x for _, x in sortie]


def ecrire(doc: Document, fiche: dict, photos_de_la_fiche: bool = True) -> tuple[dict, list]:
    """La fiche changée (une copie, ses autres champs gardés) et ses photos dans leur ordre ; `photos_de_la_fiche` : les
    photos sont celles de la fiche (des chemins du site), à y réécrire."""
    nouvelle = copy.deepcopy(fiche)
    nouvelle.update({"titre": doc.titre, "accroche": doc.accroche, "description": description_de(doc),
                     "details": [[x.libelle, x.valeur] for x in doc.lignes], "equipements": list(doc.equipements)})
    photos = [p for _, p in doc.photos]
    if photos_de_la_fiche:
        nouvelle["photos"] = list(photos)
    return nouvelle, photos


# Les pages, d'après la carte du service de fiche

@dataclass
class Pages:
    """Les pages de chaque élément de la fiche composée, d'après sa carte : None sans carte (pdfme)."""

    description: dict[int, set[int]] = field(default_factory=dict)
    accroche: set[int] = field(default_factory=set)
    lignes: dict[int, set[int]] = field(default_factory=dict)  # rang de la ligne dans la fiche composée (0 d'abord)
    equipements: set[int] = field(default_factory=set)
    derniere_texte: int = 1


def pages_de(carte) -> Pages | None:
    """La carte des pages du service ({page, genre, blocs: [{genre, indice?, element?, suite?}]}) rangée par élément."""
    if not isinstance(carte, list):
        return None
    p = Pages()
    for page in carte:
        if not isinstance(page, dict) or not isinstance(page.get("page"), int):
            continue
        numero = page["page"]
        if page.get("genre") == "texte":
            p.derniere_texte = max(p.derniere_texte, numero)
        for b in page.get("blocs") or []:
            if not isinstance(b, dict):
                continue
            genre, indice = b.get("genre"), b.get("indice")
            if genre in ("description", "saut") and isinstance(indice, int):
                p.description.setdefault(indice, set()).add(numero)
            elif genre == "accroche":
                p.accroche.add(numero)
            elif genre == "detail" and isinstance(indice, int):
                p.lignes.setdefault(indice, set()).add(numero)
            elif genre in ("equipements", "equipement"):
                p.equipements.add(numero)
    return p


def dire_pages(pages) -> str:
    """« page 3 », « pages 3 à 4 », ou rien."""
    pages = sorted(pages or ())
    if not pages:
        return ""
    return f"page {pages[0]}" if pages[0] == pages[-1] else f"pages {pages[0]} à {pages[-1]}"


def page_photo(k: int, pages: Pages | None) -> str:
    """La page de la photo k (la 1 en couverture) : deux par page après la dernière page de texte."""
    if pages is None:
        return ""
    return "page 1" if k == 1 else f"page {pages.derniere_texte + k // 2}"


def _pages_bloc(b: Bloc, pages: Pages | None, visibles: list[int] | None, doc: Document) -> set[int]:
    if pages is None:
        return set()
    if b.genre == "titre_couverture":
        return {1}
    if b.genre == "accroche":
        return set(pages.accroche)
    if b.genre == "details":
        return {q for rang, n in enumerate(_rangs_visibles(doc, visibles)) for q in pages.lignes.get(rang, ())}
    if b.genre == "equipements":
        return set(pages.equipements)
    return set(pages.description.get(b.indice, ())) if b.indice is not None else set()


def _rangs_visibles(doc: Document, visibles: list[int] | None) -> list[int]:
    """Le numéro de ligne (1 d'abord) de chaque ligne de la fiche composée, dans l'ordre : toutes, ou `visibles`."""
    return list(visibles) if visibles is not None else [x.n for x in doc.lignes]


def lignes_visibles(fiche: dict, composee: dict) -> list[int]:
    """Les numéros des lignes des détails de `fiche` qui restent dans `composee` (la version anonyme en retire : la
    référence, celles qui nomment l'agence), dans l'ordre : chaque ligne composée est la suivante égale."""
    lues = [list(d) if isinstance(d, (list, tuple)) else d for d in fiche.get("details") or []]
    sortie, k = [], 0
    for d in composee.get("details") or []:
        d = list(d) if isinstance(d, (list, tuple)) else d
        while k < len(lues) and lues[k] != d:
            k += 1
        if k < len(lues):
            sortie.append(k + 1)
            k += 1
    return sortie


def lister(doc: Document, pages: Pages | None = None, visibles: list[int] | None = None, sans_prix: bool = False,
           photos_posees: int | None = None) -> str:
    """La liste que voir_fiche rend au modèle : « bloc 31, tableau des détails, page 4 », le texte de chaque bloc (les
    lignes des détails numérotées, les éléments d'une liste), puis les photos numérotées et leur page. `visibles` : les
    lignes que la version composée garde (la version anonyme en retire) ; `sans_prix` : la carte dit aussi celles que le
    service retire (une ligne absente de la carte) ; `photos_posees` : combien de photos la fiche porte (les suivantes n'y
    sont pas)."""
    lignes = []
    tous = numerotes(doc)
    for i, b in enumerate(tous):
        p = _pages_bloc(b, pages, visibles, doc)
        if b.genre == "saut":
            # Un saut ouvre la page du bloc qui le suit.
            suite = next((q for x in tous[i + 1:] if (q := _pages_bloc(x, pages, visibles, doc))), set())
            ou = f", ouvre la page {min(suite)}" if suite else ""
            lignes.append(f"bloc {b.n}, saut de page{ou}")
            continue
        tete = f"bloc {b.n}, {GENRES[b.genre]}" + (f", {dire_pages(p)}" if p else "")
        if b.genre in ("titre_couverture", "accroche", "paragraphe", "intertitre"):
            lignes.append(f"{tete} : « {_texte(b.texte)} »" if _texte(b.texte) else f"{tete} : (vide)")
        elif b.genre == "liste":
            lignes.append(f"{tete} :")
            lignes += [f"  - {x}" for x in b.texte]
        elif b.genre == "details":
            if not doc.lignes:
                lignes.append(f"{tete} : (aucune ligne)")
                continue
            lignes.append(f"{tete} :")
            rangs = {n: r for r, n in enumerate(_rangs_visibles(doc, visibles))}
            for x in doc.lignes:
                note = ""
                if (visibles is not None and x.n not in rangs) or (sans_prix and pages is not None and rangs.get(x.n) not in pages.lignes):
                    note = " (absente de cette version)"
                elif pages is not None and len(p) > 1 and rangs.get(x.n) in pages.lignes:
                    note = f" ({dire_pages(pages.lignes[rangs[x.n]])})"
                lignes.append(f"  ligne {x.n}. {x.libelle} : {x.valeur}{note}")
        elif b.genre == "equipements":
            lignes.append(f"{tete} : " + (" ; ".join(doc.equipements) if doc.equipements else "(aucun)"))
        else:
            lignes.append(tete)
    if doc.photos:
        lignes.append(f"Photos ({len(doc.photos)}, la 1 en couverture) :")
        for rang, (k, _) in enumerate(doc.photos, 1):
            if photos_posees is not None and rang > photos_posees:
                lignes.append(f"photo {k}, pas sur la fiche (au-delà des {photos_posees} qu'elle porte)")
                continue
            ou = page_photo(rang, pages)
            lignes.append(f"photo {k}{', couverture' if rang == 1 else ''}{', ' + ou if ou else ''}")
    else:
        lignes.append("Photos : aucune")
    return "\n".join(lignes)


# Les opérations

class _Refus(ValueError):
    pass


def _entier(op: dict, cle: str) -> int:
    v = op.get(cle)
    if isinstance(v, bool) or not isinstance(v, int):
        raise _Refus(f"« {cle} » doit être un numéro")
    return v


def _un_texte(t, quoi: str) -> str:
    if not isinstance(t, str) or not _texte(t):
        raise _Refus(f"{quoi} : un texte non vide")
    return garde.nettoyer(_texte(t))


def _elements(t) -> list[str]:
    """Les éléments d'une liste : une liste de textes, ou un texte d'une ligne par élément (« - » permis)."""
    if isinstance(t, str):
        t = [x.strip().removeprefix("-").removeprefix("•").strip() for x in t.splitlines()]
    if not isinstance(t, list) or not all(isinstance(x, str) for x in t):
        raise _Refus("une liste : des textes, un par élément")
    t = [garde.nettoyer(_texte(x)) for x in t if _texte(x)]
    if not t:
        raise _Refus("une liste a au moins un élément")
    return t


class _Etat:
    """Le document pendant l'application : chaque numéro montré retrouve son bloc, sa ligne ou sa photo, et ce qu'une
    opération d'avant en a fait."""

    def __init__(self, doc: Document):
        self.doc = doc
        self.parti: dict[str, str] = {}  # "bloc 5" : ce qui l'a fait partir

    def bloc(self, n: int) -> Bloc:
        if n in (1, 2):
            return Bloc(n, FIXES[n - 1])
        b = next((x for x in self.doc.blocs if x.n == n), None)
        if b is None:
            raise _Refus(self.parti.get(f"bloc {n}") or f"il n'y a pas de bloc {n}")
        return b

    def position(self, b: Bloc) -> int:
        return next(i for i, x in enumerate(self.doc.blocs) if x is b)

    def ligne(self, n: int) -> Ligne:
        x = next((x for x in self.doc.lignes if x.n == n), None)
        if x is None:
            raise _Refus(self.parti.get(f"ligne {n}") or f"il n'y a pas de ligne {n} dans les détails")
        return x

    def photo(self, n: int) -> int:
        k = next((i for i, (m, _) in enumerate(self.doc.photos) if m == n), None)
        if k is None:
            raise _Refus(self.parti.get(f"photo {n}") or f"il n'y a pas de photo {n}")
        return k

    def place(self, op: dict) -> int:
        """L'indice où poser un bloc dans la description, d'après « avant » ou « apres » (un numéro de bloc)."""
        if ("avant" in op) == ("apres" in op):
            raise _Refus("dis où : « avant » ou « apres », avec un numéro de bloc")
        if "avant" in op:
            m = _entier(op, "avant")
            if m in (1, 2):
                raise _Refus("rien ne se pose avant le titre ni l'accroche, qui restent en tête")
            return self.position(self.bloc(m))
        m = _entier(op, "apres")
        if m == 1:
            raise _Refus("rien ne se pose entre le titre et l'accroche : « apres » 2 pour le début de la description")
        if m == 2:
            return 0
        return self.position(self.bloc(m)) + 1


def _remplacer(e: _Etat, op: dict) -> None:
    n = _entier(op, "bloc")
    b = e.bloc(n)
    t = op.get("texte")
    if b.genre == "titre_couverture":
        e.doc.titre = _un_texte(t, "le titre")
    elif b.genre == "accroche":
        if not isinstance(t, str):
            raise _Refus("l'accroche : un texte (vide pour la retirer)")
        e.doc.accroche = garde.nettoyer(_texte(t))
    elif b.genre in ("paragraphe", "intertitre"):
        b.texte = _un_texte(t, f"le {GENRES[b.genre]}")
    elif b.genre == "liste":
        b.texte = _elements(t)
    elif b.genre == "equipements":
        eq = _elements(t)
        if len(eq) > EQUIPEMENTS_MAX:
            raise _Refus(f"au plus {EQUIPEMENTS_MAX} équipements")
        e.doc.equipements = eq
    elif b.genre == "details":
        raise _Refus("le tableau des détails se change ligne par ligne : ajouter_ligne, retirer_ligne, renommer_ligne")
    else:
        raise _Refus(f"un {GENRES[b.genre]} n'a pas de texte")


def _genre(e: _Etat, op: dict, i: int) -> None:
    voulu = op.get("genre")
    if voulu == "intertitre":
        b = e.bloc(_entier(op, "bloc"))
        if b.genre != "paragraphe":
            raise _Refus(f"seul un paragraphe devient un intertitre (le bloc {b.n} est un {GENRES[b.genre]})")
        b.genre = "intertitre"
        return
    if voulu == "liste":
        numeros = op.get("blocs") if "blocs" in op else [op.get("bloc")]
        if not isinstance(numeros, list) or not numeros or any(isinstance(x, bool) or not isinstance(x, int) for x in numeros):
            raise _Refus("« blocs » : les numéros des paragraphes à mettre en liste, dans l'ordre")
        blocs = [e.bloc(n) for n in numeros]
        for b in blocs:
            if b.genre != "paragraphe":
                raise _Refus(f"seuls des paragraphes deviennent une liste (le bloc {b.n} est un {GENRES[b.genre]})")
        places = [e.position(b) for b in blocs]
        if places != list(range(places[0], places[0] + len(places))):
            raise _Refus("les paragraphes à mettre en liste se suivent, dans l'ordre")
        premier = blocs[0]
        premier.genre, premier.texte = "liste", [garde.nettoyer(_texte(b.texte)) for b in blocs]
        for b in blocs[1:]:
            e.parti[f"bloc {b.n}"] = f"le bloc {b.n} est fondu dans la liste du bloc {premier.n} (opération {i})"
            e.doc.blocs.remove(b)
        return
    if voulu == "paragraphe":
        b = e.bloc(_entier(op, "bloc"))
        if b.genre == "intertitre":  # un intertitre redevient un paragraphe (décision de Julien du 16.12.2026)
            b.genre = "paragraphe"
            return
        if b.genre != "liste":
            raise _Refus(f"seuls une liste ou un intertitre deviennent des paragraphes (le bloc {b.n} est un {GENRES[b.genre]})")
        k = e.position(b)
        e.parti[f"bloc {b.n}"] = f"la liste du bloc {b.n} est devenue des paragraphes (opération {i})"
        e.doc.blocs[k:k + 1] = [Bloc(None, "paragraphe", x) for x in b.texte]
        return
    raise _Refus("« genre » : intertitre (un paragraphe), liste (des paragraphes qui se suivent) ou paragraphe (une liste ou un "
                 "intertitre)")


def _deplacer(e: _Etat, op: dict) -> None:
    b = e.bloc(_entier(op, "bloc"))
    if b.genre in FIXES:
        raise _Refus(f"le {GENRES[b.genre]} reste en tête : il ne se déplace pas")
    cible = op.get("avant", op.get("apres"))
    if cible == b.n:
        raise _Refus("un bloc ne se pose pas par rapport à lui-même")
    e.doc.blocs.remove(b)
    e.doc.blocs.insert(e.place(op), b)
    if b.genre in MARQUEURS:
        b.explicite = True  # déplacé : le marqueur s'écrit


def _supprimer(e: _Etat, op: dict, i: int) -> None:
    b = e.bloc(_entier(op, "bloc"))
    if b.genre == "titre_couverture":
        raise _Refus("le titre ne se supprime pas : remplace son texte")
    if b.genre == "accroche":
        raise _Refus("l'accroche ne se supprime pas ici : remplace son texte par un texte vide")
    if b.genre == "details":
        for x in e.doc.lignes:
            e.parti[f"ligne {x.n}"] = f"la ligne {x.n} est partie avec le tableau des détails (opération {i})"
        e.doc.lignes = []
    elif b.genre == "equipements":
        e.doc.equipements = []
    e.parti[f"bloc {b.n}"] = f"le bloc {b.n} est supprimé (opération {i})"
    e.doc.blocs.remove(b)


def _ajouter(e: _Etat, op: dict) -> None:
    genre = op.get("genre")
    if genre in ("paragraphe", "intertitre"):
        b = Bloc(None, genre, _un_texte(op.get("texte"), f"le {genre}"))
    elif genre == "liste":
        b = Bloc(None, "liste", _elements(op.get("texte")))
    elif genre == "saut":
        b = Bloc(None, "saut")
    else:
        raise _Refus("« genre » : paragraphe, intertitre, liste ou saut")
    i = e.place(op)
    _poser(e, b, i)


def _poser(e: _Etat, b: Bloc, i: int) -> None:
    if b.genre == "saut":
        # Un saut sous un intertitre le laisserait seul en bas de page : il se pose avant l'intertitre.
        while i > 0 and e.doc.blocs[i - 1].genre == "intertitre":
            i -= 1
        avant = e.doc.blocs[i - 1] if i > 0 else None
        apres = e.doc.blocs[i] if i < len(e.doc.blocs) else None
        if (avant and avant.genre == "saut") or (apres and apres.genre == "saut"):
            raise _Refus("il y a déjà un saut de page à cet endroit")
    e.doc.blocs.insert(i, b)


def _poser_saut(e: _Etat, op: dict) -> None:
    if "avant" not in op or "apres" in op:
        raise _Refus("« avant » : le numéro du bloc qui ouvrira la nouvelle page")
    _poser(e, Bloc(None, "saut"), e.place(op))


def _retirer_saut(e: _Etat, op: dict, i: int) -> None:
    b = e.bloc(_entier(op, "bloc"))
    if b.genre != "saut":
        raise _Refus(f"le bloc {b.n} n'est pas un saut de page (c'est un {GENRES[b.genre]})")
    e.parti[f"bloc {b.n}"] = f"le saut de page du bloc {b.n} est retiré (opération {i})"
    e.doc.blocs.remove(b)


def _libelle(t) -> str:
    t = _un_texte(t, "le libellé")
    if len(t) > LIBELLE_MAX:
        raise _Refus(f"un libellé a {LIBELLE_MAX} caractères au plus")
    return t


def _ajouter_ligne(e: _Etat, op: dict) -> None:
    libelle = _libelle(op.get("libelle"))
    valeur = _un_texte(op.get("valeur"), "la valeur")
    if len(valeur) > fiches.DETAIL_MAX:
        raise _Refus(f"une valeur a {fiches.DETAIL_MAX} caractères au plus")
    if len(e.doc.lignes) >= fiches.DETAILS_MAX:
        raise _Refus(f"le tableau des détails a {fiches.DETAILS_MAX} lignes au plus")
    if "apres_ligne" in op:
        k = _entier(op, "apres_ligne")
        i = 0 if k == 0 else e.doc.lignes.index(e.ligne(k)) + 1
    else:
        i = len(e.doc.lignes)
    e.doc.lignes.insert(i, Ligne(None, libelle, valeur))


def _retirer_ligne(e: _Etat, op: dict, i: int) -> None:
    x = e.ligne(_entier(op, "ligne"))
    e.parti[f"ligne {x.n}"] = f"la ligne {x.n} est retirée (opération {i})"
    e.doc.lignes.remove(x)


def _renommer_ligne(e: _Etat, op: dict) -> None:
    """Le libellé, la valeur, ou les deux (décision de Julien du 16.12.2026) : au moins l'un des deux."""
    x = e.ligne(_entier(op, "ligne"))
    if "libelle" not in op and "valeur" not in op:
        raise _Refus("« libelle », « valeur », ou les deux")
    libelle = _libelle(op["libelle"]) if "libelle" in op else x.libelle
    valeur = _un_texte(op["valeur"], "la valeur") if "valeur" in op else x.valeur
    if len(valeur) > fiches.DETAIL_MAX:
        raise _Refus(f"une valeur a {fiches.DETAIL_MAX} caractères au plus")
    x.libelle, x.valeur = libelle, valeur


def _ordre_photos(e: _Etat, op: dict) -> None:
    ordre = op.get("ordre")
    if not isinstance(ordre, list) or any(isinstance(x, bool) or not isinstance(x, int) for x in ordre):
        raise _Refus("« ordre » : les numéros de toutes les photos, dans le nouvel ordre")
    presentes = [n for n, _ in e.doc.photos]
    if sorted(ordre) != sorted(presentes):
        manquent = [n for n in presentes if n not in ordre]
        en_trop = [n for n in ordre if n not in presentes or ordre.count(n) > 1]
        raise _Refus("« ordre » nomme chaque photo une fois"
                     + (f" ; il manque {', '.join(map(str, manquent))}" if manquent else "")
                     + (f" ; en trop ou inconnues : {', '.join(map(str, dict.fromkeys(en_trop)))}" if en_trop else ""))
    par_n = dict(e.doc.photos)
    e.doc.photos = [(n, par_n[n]) for n in ordre]


def _couverture(e: _Etat, op: dict) -> None:
    k = e.photo(_entier(op, "photo"))
    e.doc.photos.insert(0, e.doc.photos.pop(k))


def _retirer_photo(e: _Etat, op: dict, i: int) -> None:
    n = _entier(op, "photo")
    k = e.photo(n)
    if len(e.doc.photos) == 1:
        raise _Refus("la fiche garde au moins une photo")
    e.parti[f"photo {n}"] = f"la photo {n} est retirée (opération {i})"
    e.doc.photos.pop(k)


def appliquer(fiche: dict, operations: list, photos: list | None = None) -> tuple[dict, list]:
    """Applique les opérations, toutes ou aucune : (la fiche changée, ses photos dans leur ordre). `photos` : celles de la
    fiche par défaut (des chemins), ou les numéros des médias d'un bien hors du site. Une opération impossible : ValueError
    « opération 2 (deplacer) : … », et la fiche reçue ne change pas."""
    if not isinstance(operations, list) or not operations:
        raise ValueError("aucune opération : passe la liste des changements")
    if len(operations) > OPERATIONS_MAX:
        raise ValueError(f"{len(operations)} opérations : {OPERATIONS_MAX} au plus par appel ; rien n'est appliqué")
    e = _Etat(lire(fiche, photos))
    for i, op in enumerate(operations, 1):
        nom = op.get("op") if isinstance(op, dict) else None
        try:
            if nom not in OPERATIONS:
                raise _Refus(f"opération inconnue ; les opérations : {', '.join(OPERATIONS)}")
            if nom == "remplacer":
                _remplacer(e, op)
            elif nom == "genre":
                _genre(e, op, i)
            elif nom == "deplacer":
                _deplacer(e, op)
            elif nom == "supprimer":
                _supprimer(e, op, i)
            elif nom == "ajouter":
                _ajouter(e, op)
            elif nom == "poser_saut":
                _poser_saut(e, op)
            elif nom == "retirer_saut":
                _retirer_saut(e, op, i)
            elif nom == "ajouter_ligne":
                _ajouter_ligne(e, op)
            elif nom == "retirer_ligne":
                _retirer_ligne(e, op, i)
            elif nom == "renommer_ligne":
                _renommer_ligne(e, op)
            elif nom == "ordre_photos":
                _ordre_photos(e, op)
            elif nom == "couverture":
                _couverture(e, op)
            else:
                _retirer_photo(e, op, i)
        except _Refus as r:
            raise ValueError(f"opération {i} ({nom or 'sans nom'}) : {r} ; rien n'est appliqué") from None
    nouvelle, photos_ = ecrire(e.doc, fiche, photos is None)
    if (n := elements_du_flux(nouvelle)) > ELEMENTS_MAX:
        raise ValueError(f"la fiche obtenue aurait {n} paragraphes, intertitres, puces, sauts, lignes des détails et rangées "
                         f"d'équipements, {ELEMENTS_MAX} au plus ; rien n'est appliqué")
    return nouvelle, photos_


def elements_du_flux(fiche: dict) -> int:
    """Les éléments que la fiche dessine, comptés comme la gestion du site (elementsDuFlux) : l'accroche (sauf si le
    premier paragraphe la reprend), chaque paragraphe, intertitre, puce et saut, chaque ligne des détails, le titre des
    équipements et une rangée par trois, et le contact."""
    description = fiche.get("description") or []
    accroche = _texte(fiche.get("accroche"))
    premier = description[0] if description and isinstance(description[0], str) else ""
    n = 1 if accroche and not premier.startswith(re.sub(r"[.…]+$", "", accroche)) else 0
    for x in description:
        if isinstance(x, str):
            n += 1 if _texte(x) else 0
        elif isinstance(x, (list, tuple)) and len(x) == 2 and x[0] == "titre":
            n += 1 if _texte(x[1]) else 0
        elif isinstance(x, (list, tuple)) and len(x) == 2 and x[0] == "liste" and isinstance(x[1], list):
            n += sum(1 for y in x[1] if _texte(y))
        elif isinstance(x, (list, tuple)) and len(x) == 1 and x[0] == "saut":
            n += 1
    n += len(fiche.get("details") or [])
    equipements = sum(1 for y in fiche.get("equipements") or [] if _texte(y))
    if equipements:
        n += 1 + math.ceil(equipements / 3)
    return n + 1


def texte_change(avant: dict, apres: dict, photos_avant: list, photos_apres: list) -> tuple[bool, bool]:
    """(les textes ou leur ordre ont changé, les photos ont changé) : de quoi demander si la correction vaut pour le site.
    Les sauts de page et la place des détails et des équipements ne comptent pas."""
    def fond(f: dict) -> tuple:
        desc = [b for b in f.get("description") or [] if not (isinstance(b, list) and len(b) == 1)]
        return (f.get("titre"), f.get("accroche"), desc, f.get("details"), f.get("equipements"))

    return fond(avant) != fond(apres), list(photos_avant) != list(photos_apres)


# Le refus d'une fiche anonyme, avec les mots du courtier

def debut(t, n: int = 12) -> str:
    """Le début d'un texte, assez de mots pour faire `n` caractères : « Pour visiter… »."""
    mots, sortie = _texte(t).split(), []
    for m in mots:
        sortie.append(m)
        if len(" ".join(sortie)) >= n:
            break
    texte = " ".join(sortie)
    return texte + ("…" if len(sortie) < len(mots) else "")


def passages(fiche: dict) -> list[tuple[str, str, str, int | None]]:
    """Les passages d'une fiche composée, dans l'ordre : (leur nom, leur texte, où les chercher dans la carte, l'indice)."""
    sortie = [("le titre", str(fiche.get("titre") or ""), "couverture", None),
              ("l'accroche", str(fiche.get("accroche") or ""), "accroche", None)]
    for i, b in enumerate(fiche.get("description") or []):
        if isinstance(b, str):
            sortie.append((f"le paragraphe qui commence par « {debut(b)} »", b, "description", i))
        elif isinstance(b, (list, tuple)) and len(b) == 2 and b[0] == "titre":
            sortie.append((f"l'intertitre « {fiches.court(b[1], 60)} »", str(b[1]), "description", i))
        elif isinstance(b, (list, tuple)) and len(b) == 2 and b[0] == "liste" and isinstance(b[1], list) and b[1]:
            sortie.append((f"la liste qui commence par « {debut(b[1][0])} »", "\n".join(map(str, b[1])), "description", i))
    sortie += [("l'adresse", str(fiche.get("adresse") or ""), "couverture", None),
               ("le prix", str(fiche.get("prix") or ""), "couverture", None)]
    for k, d in enumerate(fiche.get("details") or []):
        a, b = (d[0], d[1]) if isinstance(d, (list, tuple)) and len(d) == 2 else str(d).partition(":")[::2]
        nom = f"la ligne « {fiches.court(a, 30)} » des détails" if str(a).strip() else "une ligne des détails"
        sortie.append((nom, f"{a} : {b}", "detail", k))
    sortie += [(f"l'équipement « {fiches.court(x, 30)} »", str(x), "equipements", None) for x in fiche.get("equipements") or []]
    return sortie


def _page_du_passage(ou: str, indice: int | None, pages: Pages | None) -> str:
    if pages is None:
        return ""
    if ou == "couverture":
        p = {1}
    elif ou == "accroche":
        p = pages.accroche
    elif ou == "description":
        p = pages.description.get(indice, set())
    elif ou == "detail":
        p = pages.lignes.get(indice, set())
    else:
        p = pages.equipements
    return f" ({dire_pages(p)})" if p else ""


def verifier_anonyme(fiche: dict, noms: list[str], carte=None, personnes=()) -> None:
    """La fiche anonyme composée (enregistrée par le courtier ou modifiée par l'agent) ne part pas si un passage contient un
    téléphone, un e-mail, une adresse web, un nom d'agence connu (fiches.coordonnees, fiches.noms_d_agence) ou le nom de
    quelqu'un de l'agence (`personnes` : l'équipe et les courtiers) : FicheRefusee, dont la raison nomme le passage et sa
    page avec les mots du courtier, jamais un numéro de bloc."""
    pages = pages_de(carte)
    noms_cles = [("le nom de l'agence", n, f" {fiches.cle_libelle(n)} ") for n in noms if fiches.cle_libelle(n)]
    noms_cles += [("le nom de quelqu'un de l'agence", n, f" {fiches.cle_libelle(n)} ") for n in personnes
                  if fiches.cle_libelle(n)]
    for nom, t, ou, indice in passages(fiche):
        if not t.strip():
            continue
        trouve = fiches.coordonnees(t)
        cle = f" {fiches.cle_libelle(fiches._normaliser(t))} "
        trouve += [(genre, n) for genre, n, k in noms_cles if k in cle]
        if trouve:
            quoi = ", ".join(dict.fromkeys(f"{genre} (« {fiches.court(extrait, 60)} »)" for genre, extrait in trouve[:3]))
            raison = f"la fiche anonyme ne part pas : {nom}{_page_du_passage(ou, indice, pages)} contient {quoi}"
            raise fiches.FicheRefusee(
                f"{raison}. Dis au courtier ce passage et sa page, propose-lui de le retirer de la fiche ou de l'envoyer à "
                "ses couleurs, et n'appelle modifier_fiche qu'après son oui", raison)
