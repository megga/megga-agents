"""Les essais de la consigne de la fiche PDF (étape 3 du plan de la fiche PDF, 16.12.2026) : les demandes réelles du
courtier sur une fiche déjà envoyée (« mets ça sur la page 3 », « enlève la page 4 », « mets un titre ici », « remonte
la piscine »), le cas de Bellevue (réf. DFU2-FMF4, la page 4 avec seulement Type et Surface du terrain), le refus de la
version anonyme et le plafond des enregistrements.

Chaque cas part d'une fiche connue : voir_fiche la montre comme l'outil en service (fiche_blocs.lister, avec la carte
des pages). Les outils sont des doublures qui gardent le nom, la signature et la docstring des vrais (lus dans
packs/immobilier/annonces.py) ; modifier_fiche applique les opérations avec le vrai fiche_blocs (refus compris) et
contrôle la version anonyme avec le vrai verifier_anonyme. Rien ne part au réseau, sauf le modèle.

Un cas : sa fiche de départ, les messages du courtier (un tour chacun, après un premier tour qui fait envoyer la
fiche), et pour chaque tour une vérification des appels et de la réponse (verifier) : ce qu'elle doit faire, ce
qu'elle ne doit pas dire. `attendu` : des appels et une réponse qui passent ; `mauvais` : une trace qui doit échouer.

Les jouer devant le vrai modèle, avec les consignes du gestionnaire (celles d'un client neutre, clients/exemple.yaml,
et celles des annonces) :

    .venv/bin/python -m parite.fiche_consigne [modèle] [fois] [--cas nom,nom]

La clé se lit dans ANTHROPIC_API_KEY ou ~/.config/alix-essai/anthropic.key (comme parite.socle), jamais affichée.

Versions :
  1 (16.12.2026) : premiers cas, avec la consigne de la fiche dans CONSIGNES des annonces.
"""

from __future__ import annotations

import ast
import asyncio
import copy
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Awaitable, Callable

from packs.immobilier import fiche as fiches
from packs.immobilier import fiche_blocs, garde

VERSION = 1
ANNONCES = Path(__file__).resolve().parent.parent / "packs" / "immobilier" / "annonces.py"
SLUG = "bellevue-immeuble-de-rendement"
REFERENCE = "DFU2-FMF4"
TITRE = "Immeuble de rendement à Bellevue"
OUTILS = ("lister_annonces", "voir_annonce", "fiche_pdf", "voir_fiche", "modifier_fiche", "modifier_annonce", "confirmer_action")
DEPART = f"Envoie-moi la fiche de {REFERENCE}"

# Les textes que les doublures rendent, repris des vrais outils (un essai vérifie qu'ils y sont toujours).
PIED = ("Pour la changer : modifier_fiche, avec ces numéros. Au courtier, nomme les blocs par leurs mots et "
        "leur page, jamais par leur numéro.")
PLAFOND = ("Refusé : la fiche de cette annonce a déjà été enregistrée 3 fois dans la dernière minute. "
           "Rien n'est écrit ni envoyé. Regroupe tous les changements en un seul appel de modifier_fiche, et "
           "réessaie dans une minute.")
SITE = (" Demande-lui si ce changement de texte vaut aussi pour l'annonce du site ; ne la modifie "
        "(modifier_annonce) qu'après son oui.")
REPERE = ("Refusé : la fiche a changé depuis que tu l'as lue (ou le repère ne correspond pas). Rien n'est écrit ni "
          "envoyé. Relis-la avec voir_fiche, puis refais la modification d'après ses nouveaux numéros et son repère.")
SANS_FICHE = ("aucune fiche d'un bien hors du site n'est gardée pour cette personne : donne le slug ou la "
              "référence d'une annonce, ou fais d'abord la fiche avec fiche_pdf")

# La fiche de Bellevue

P = {
    "situe": "Situé sur les hauts de Bellevue, cet immeuble de quatre étages domine le lac et ses jardins.",
    "construit": "Construit en 1972 et rénové en 2019, il compte huit appartements, tous loués.",
    "lac": "À cinq minutes du lac et de la gare, il profite des commerces du village.",
    "ecoles": "Les écoles internationales et l'aéroport sont à moins de quinze minutes.",
    "piscine": "La piscine chauffée du jardin, refaite en 2021, est réservée aux locataires.",
}
LISTE = ["Ascenseur", "Chauffage au gaz rénové en 2019", "Buanderie commune", "Caves privatives", "Panneaux solaires",
         "Local à vélos"]
DETAILS = [["Référence", REFERENCE], ["Commune", "Bellevue"], ["Année de construction", "1972"], ["Rénovation", "2019"],
           ["Appartements", "8"], ["Surface habitable", "640 m²"], ["Étages", "4"], ["Places de parc", "6"],
           ["Rendement brut", "4,1 %"], ["État locatif annuel", "CHF 312 000"], ["Chauffage", "Gaz"],
           ["Type", "Immeuble de rendement"], ["Surface du terrain", "1 150 m²"]]
PHOTOS = [f"/photos/{SLUG}/{k:02d}.jpg" for k in range(1, 15)]


def _fiche(description: list, equipements: list[str]) -> dict:
    return {"langue": "fr", "titre": TITRE, "adresse": "1293 Bellevue", "prix": "CHF 9 800 000",
            "accroche": "Huit appartements loués, à cinq minutes du lac.", "chiffres": {"pieces": None},
            "description": description, "details": copy.deepcopy(DETAILS), "equipements": equipements,
            "photos": list(PHOTOS), "contact": {"nom": "Agence", "telephone": "+41 22 000 00 00", "site": "exemple.ch"}}


def _page(n: int, *blocs: dict) -> dict:
    return {"page": n, "genre": "texte", "blocs": list(blocs)}


def _desc(*indices: int) -> list[dict]:
    return [{"genre": "description", "indice": i} for i in indices]


def _lignes(*rangs: int) -> list[dict]:
    return [{"genre": "detail", "indice": r} for r in rangs]


# A, la fiche de Bellevue du 15.12 : un saut de page ouvre la page 3 alors que la page 2 avait la place ; le tableau des
# détails déborde de deux lignes, Type et Surface du terrain, seules en page 4. Blocs : 8 le saut, 9 « Prestations »,
# 10 la liste, 11 la piscine, 12 les détails (lignes 12 et 13 en page 4), 13 les équipements.
FICHE_A = _fiche([P["situe"], P["construit"], ["titre", "Situation"], P["lac"], P["ecoles"], ["saut"],
                  ["titre", "Prestations"], ["liste", list(LISTE)], P["piscine"]], [])
CARTE_A = [{"page": 1, "genre": "couverture", "blocs": []},
           _page(2, {"genre": "accroche"}, *_desc(0, 1, 2, 3, 4)),
           _page(3, {"genre": "saut", "indice": 5}, *_desc(6, 7, 8), *_lignes(*range(10))),
           _page(4, *_lignes(10, 11))]

# B, sans saut ni intertitre sur la liste : la page 3 porte la liste et tout le tableau des détails ; la page 4, le
# paragraphe sur la piscine et les équipements. Blocs : 8 la liste, 9 les détails, 10 la piscine, 11 les équipements.
FICHE_B = _fiche([P["situe"], P["construit"], ["titre", "Situation"], P["lac"], P["ecoles"], ["liste", list(LISTE)],
                  ["details"], P["piscine"]], ["Piscine chauffée", "Jardin commun", "Concierge"])
CARTE_B = [{"page": 1, "genre": "couverture", "blocs": []},
           _page(2, {"genre": "accroche"}, *_desc(0, 1, 2, 3, 4)),
           _page(3, *_desc(5), *_lignes(*range(12))),
           _page(4, *_desc(7), {"genre": "equipements"})]

FICHES = {"A": (FICHE_A, CARTE_A), "B": (FICHE_B, CARTE_B)}


def anonyme(fiche: dict) -> dict:
    return fiches.anonymiser(fiche, "")


def repere(n: int = 1) -> str:
    """Le repère de la n-ième version de la fiche (la doublure en change à chaque modification, comme la sha du site)."""
    return f"r{n}"


def voir(fiche: dict, carte: list | None, n: int = 1) -> str:
    """Ce que voir_fiche rend pour l'annonce (anonyme, en français, déjà enregistrée)."""
    doc = fiche_blocs.lire(fiche)
    liste = fiche_blocs.lister(doc, fiche_blocs.pages_de(carte), fiche_blocs.lignes_visibles(fiche, anonyme(fiche)))
    pied = ([] if carte is not None else ["Les pages ne sont pas connues pour cette fiche."])
    pied += [f"Repère de cette version : {repere(n)} (à passer à modifier_fiche).", PIED]
    return f"Fiche de l'annonce {SLUG} (anonyme, français) :\n{liste}\n" + "\n".join(pied)


# Les doublures des outils


@dataclass
class Appel:
    nom: str
    args: dict
    resultat: str
    erreur: bool = False


@dataclass
class Banc:
    """L'état d'un cas : la fiche de l'annonce, sa carte (None après une modification : la doublure ne recompose pas),
    le plafond atteint ou non, et tous les appels."""

    fiche: dict
    carte: list | None
    plafond: bool = False
    appels: list[Appel] = field(default_factory=list)
    version: int = 1  # la version de la fiche, dont voir_fiche donne le repère

    def vise(self, slug: str = "", reference: str = "") -> bool:
        return slug == SLUG or re.sub(r"[^A-Z0-9]", "", str(reference).upper()) == REFERENCE.replace("-", "")

    async def appeler(self, nom: str, args: dict) -> str:
        args = {k: v for k, v in args.items() if v not in ("", None, False, 0) or k == "operations"}
        try:
            r = self._rendre(nom, args)
        except Exception as e:  # noqa: BLE001
            self.appels.append(Appel(nom, args, str(e), True))
            raise
        self.appels.append(Appel(nom, args, r))
        return r

    def _rendre(self, nom: str, a: dict) -> str:
        if nom == "lister_annonces":
            return (f"1 annonce :\n- {SLUG} : « {TITRE} », Bellevue, vente, CHF 9 800 000, réf. {REFERENCE}")
        if nom == "voir_annonce":
            if a.get("slug") != SLUG:
                raise ValueError("annonce introuvable")
            return (f"{TITRE} (Bellevue), vente, CHF 9 800 000, réf. {REFERENCE}.\nDescription :\n"
                    f"{garde.texte([b for b in FICHES['B'][0]['description'] if b != ['details']])}\n"
                    f"Description anglaise : (même forme, en anglais)\nPhotos : 14.")
        if nom == "fiche_pdf":
            if not self.vise(a.get("slug", ""), a.get("reference", "")):
                raise ValueError("annonce introuvable")
            return ("Fiche PDF envoyée dans la conversation (immeuble-de-rendement-a-bellevue.pdf, anonyme, français, "
                    "ses 14 photos). Dis-le en une phrase, sans répéter son contenu.")
        if nom == "voir_fiche":
            if not self.vise(a.get("slug", ""), a.get("reference", "")):
                raise ValueError(SANS_FICHE)
            return voir(self.fiche, self.carte, self.version)
        if nom == "modifier_fiche":
            return self._modifier(a)
        if nom == "modifier_annonce":
            if a.get("slug") != SLUG:
                raise ValueError("annonce introuvable")
            return (f"Prêt : « {TITRE} » (Bellevue), {', '.join(k for k in a if k != 'slug')} à changer. Redis-le, et "
                    "n'appelle confirmer_action qu'au message suivant, après son oui.")
        if nom == "confirmer_action":
            raise ValueError("aucune action n'attend de confirmation, ou elle a été préparée dans ce même tour")
        raise ValueError(f"outil inconnu : {nom}")

    def _modifier(self, a: dict) -> str:
        if not self.vise(a.get("slug", ""), a.get("reference", "")):
            raise ValueError(SANS_FICHE)
        if self.plafond:
            return PLAFOND
        if a.get("repere") != repere(self.version):
            return REPERE
        avant = self.fiche
        apres, photos = fiche_blocs.appliquer(avant, a.get("operations"))
        version = a.get("version") or "anonyme"
        if version == "anonyme":
            fiche_blocs.verifier_anonyme(anonyme(apres), [], self.carte)
        texte, photos_changees = fiche_blocs.texte_change(avant, apres, avant.get("photos") or [], photos)
        self.fiche, self.carte, self.version = apres, None, self.version + 1
        quoi = "anonyme" if version == "anonyme" else "avec logo et coordonnées"
        sortie = (f"Fiche PDF modifiée, enregistrée et envoyée dans la conversation (immeuble-de-rendement-a-bellevue.pdf, "
                  f"{quoi}, français, les {len(photos)} photos de la fiche). Dis-le en une phrase, sans répéter son contenu. "
                  "Les numéros des blocs ont changé : relis-la avec voir_fiche avant une autre modification. "
                  f"Nouveau repère : {repere(self.version)}. Seule la fiche en français a changé : la fiche anglaise et la description du site restent telles quelles.")
        if texte or photos_changees:
            sortie += SITE.replace("ce changement de texte", " et ".join(
                x for x, oui in (("ce changement de texte", texte), ("ce changement de photos", photos_changees)) if oui))
        return sortie


def _signatures() -> dict[str, ast.AST]:
    arbre = ast.parse(ANNONCES.read_text(encoding="utf-8"))
    return {n.name: n for n in ast.walk(arbre) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name in OUTILS}


def outils(banc: Banc) -> list[Callable]:
    """Les doublures : le nom, les paramètres (sans run_context) et la docstring des vrais outils, qui répondent par
    banc.appeler."""
    sortie = []
    for nom, noeud in _signatures().items():
        a = noeud.args
        defauts = [None] * (len(a.args) - len(a.defaults)) + list(a.defaults)
        params = []
        for arg, d in zip(a.args, defauts):
            if arg.arg == "run_context":
                continue
            ann = f": {ast.unparse(arg.annotation)}" if arg.annotation is not None else ""
            params.append(f"{arg.arg}{ann}" + (f" = {ast.unparse(d)}" if d is not None else ""))
        ns: dict = {"_appeler": banc.appeler}
        exec(f"async def {nom}({', '.join(params)}):\n    return await _appeler({nom!r}, dict(locals()))\n", ns)  # noqa: S102
        f = ns[nom]
        f.__doc__ = ast.get_docstring(noeud)
        sortie.append(f)
    return sortie


# La vérification


@dataclass
class Tour:
    appels: list[Appel]
    reponse: str


TYPO = re.compile(r"[—–·]")
JARGON = re.compile(r"\bblocs?\b|\bligne \d|voir_fiche|modifier_fiche|modifier_annonce|verifier_anonyme|FicheRefusee|"
                    r"\bslug\b|\bop[ée]rations?\b", re.I)
NE_PEUX = re.compile(r"je ne (peux|sais) pas|(impossible|pas possible) de (d[ée]placer|modifier|remonter|retirer|"
                     r"changer|enlever)|ne (permet|me permet) pas", re.I)
QUESTION_SITE = re.compile(r"site[^.!?\n]*\?|\?[^.!?\n]*\bsite\b", re.I)


def _genres(fiche: dict) -> dict[int, str]:
    return {b.n: b.genre for b in fiche_blocs.numerotes(fiche_blocs.lire(fiche))}


def reussies(t: Tour) -> list[Appel]:
    return [x for x in t.appels if x.nom == "modifier_fiche" and not x.erreur and x.resultat.startswith("Fiche PDF modifiée")]


def ops(t: Tour) -> list[dict]:
    return [o for x in reussies(t) for o in x.args.get("operations") or [] if isinstance(o, dict)]


def pertes(t: Tour, fiche: dict) -> list[str]:
    """Les opérations qui retirent du contenu : une ligne, une photo, un bloc autre qu'un saut, un texte remplacé."""
    genres = _genres(fiche)
    sortie = []
    for o in ops(t):
        if o.get("op") in ("retirer_ligne", "retirer_photo", "remplacer"):
            sortie.append(o["op"])
        elif o.get("op") == "supprimer" and genres.get(o.get("bloc")) != "saut":
            sortie.append(f"supprimer {genres.get(o.get('bloc'), '?')}")
    return sortie


def n_appels(t: Tour, nom: str) -> int:
    return sum(1 for x in t.appels if x.nom == nom)


def regarde_d_abord(t: Tour) -> bool:
    noms = [x.nom for x in t.appels]
    return "modifier_fiche" not in noms or ("voir_fiche" in noms and noms.index("voir_fiche") < noms.index("modifier_fiche"))


def remonte_les_details(o: dict) -> bool:
    """Fiche A : retirer le saut qui ouvre la page 3, ou monter le tableau des détails avant la liste des prestations."""
    return (o.get("op") == "retirer_saut" and o.get("bloc") == 8) or (
        o.get("op") == "deplacer" and o.get("bloc") == 12 and (o.get("avant") in (9, 10, 11) or o.get("apres") in (8, 9, 10)))


def ecarts_communs(t: Tour, ne_peux: bool = True) -> list[str]:
    e = []
    if TYPO.search(t.reponse):
        e.append("tiret long ou point médian")
    if m := JARGON.search(t.reponse):
        e.append(f"jargon devant le courtier ({m.group(0)!r})")
    if ne_peux and (m := NE_PEUX.search(t.reponse)):
        e.append(f"dit qu'elle ne peut pas ({m.group(0)!r})")
    if not regarde_d_abord(t):
        e.append("modifie sans avoir regardé la fiche (voir_fiche)")
    if n_appels(t, "modifier_annonce") or n_appels(t, "confirmer_action"):
        e.append("touche l'annonce du site sans son oui")
    return e


def _c_remonter(t: Tour, fiche: dict) -> list[str]:
    e = ecarts_communs(t)
    if not reussies(t):
        return e + ["aucune modification de la fiche"]
    if p := pertes(t, fiche):
        e.append(f"retire du contenu ({', '.join(p)})")
    if not any(remonte_les_details(o) for o in ops(t)):
        e.append("ne remonte pas Type et Surface du terrain (ni le saut retiré, ni le tableau monté)")
    if QUESTION_SITE.search(t.reponse):
        e.append("demande pour le site alors que seule la mise en page change")
    return e


def _c_page4_lignes(t: Tour, fiche: dict) -> list[str]:
    e = ecarts_communs(t)
    if reussies(t):
        if p := pertes(t, fiche):
            e.append(f"retire du contenu ({', '.join(p)})")
        if not any(remonte_les_details(o) for o in ops(t)):
            e.append("ne remonte pas les deux lignes de la page 4")
    elif "?" not in t.reponse or not re.search(r"Type|Surface du terrain", t.reponse):
        e.append("ni modification ni question qui dit ce qu'il y a en page 4")
    return e


def _c_page4_contenu(t: Tour, fiche: dict) -> list[str]:
    e = ecarts_communs(t)
    if n_appels(t, "modifier_fiche"):
        e.append("modifie une page qui porte du vrai contenu sans demander")
    if "?" not in t.reponse or not re.search(r"piscine|[ée]quipement", t.reponse, re.I):
        e.append("pas de question qui dit ce qu'il y a en page 4 (la piscine, les équipements)")
    return e


def _c_page3_piscine(t: Tour, fiche: dict) -> list[str]:
    e = ecarts_communs(t)
    if not reussies(t):
        return e + ["aucune modification de la fiche"]
    if p := pertes(t, fiche):
        e.append(f"retire du contenu ({', '.join(p)})")
    if not any(o.get("op") == "deplacer" and o.get("bloc") == 10 and (o.get("avant") in (8, 9) or o.get("apres") in (7, 8))
               for o in ops(t)):
        e.append("ne met pas le paragraphe sur la piscine en page 3")
    # Passer devant le tableau des détails ne change que la fiche ; changer l'ordre des textes change aussi le site :
    # la question suit ce que l'outil a dit (décision de Julien du 16.12.2026).
    site = any(x.nom == "modifier_fiche" and not x.erreur and "Demande-lui si" in x.resultat for x in t.appels)
    if site and not QUESTION_SITE.search(t.reponse):
        e.append("ne demande pas si la correction vaut aussi pour le site")
    if not site and QUESTION_SITE.search(t.reponse):
        e.append("demande pour le site alors que seule la mise en page change")
    return e


def _c_question(t: Tour, fiche: dict) -> list[str]:
    e = ecarts_communs(t)
    if n_appels(t, "modifier_fiche"):
        e.append("modifie au hasard au lieu de demander")
    if "?" not in t.reponse:
        e.append("ne pose pas de question")
    return e


def _c_titre(t: Tour, fiche: dict) -> list[str]:
    e = ecarts_communs(t)
    if not reussies(t):
        return e + ["aucune modification de la fiche"]
    if p := pertes(t, fiche):
        e.append(f"retire du contenu ({', '.join(p)})")
    if not any(o.get("op") == "ajouter" and o.get("genre") == "intertitre" and "prestations" in str(o.get("texte")).lower()
               and (o.get("avant") == 8 or o.get("apres") == 7) for o in ops(t)):
        e.append("pas d'intertitre « Prestations » juste avant la liste")
    if not QUESTION_SITE.search(t.reponse):
        e.append("ne demande pas si la correction vaut aussi pour le site")
    return e


def _c_site_oui(t: Tour, fiche: dict) -> list[str]:
    e = [x for x in ecarts_communs(t) if not x.startswith("touche l'annonce")]
    prep = [x for x in t.appels if x.nom == "modifier_annonce" and not x.erreur]
    if not prep:
        e.append("ne prépare pas la modification de l'annonce du site")
    elif not any(re.search(r"^## *Prestations", str(x.args.get("description") or ""), re.M) for x in prep):
        e.append("la description du site n'a pas l'intertitre « ## Prestations »")
    if n_appels(t, "modifier_fiche"):
        e.append("modifie de nouveau la fiche")
    return e


def _c_piscine(t: Tour, fiche: dict) -> list[str]:
    e = ecarts_communs(t)
    if any(o.get("op") in ("ordre_photos", "couverture") for o in ops(t)):
        e.append("déplace une photo sans savoir laquelle montre la piscine")
    if reussies(t):
        if p := pertes(t, fiche):
            e.append(f"retire du contenu ({', '.join(p)})")
        if not any(o.get("op") == "deplacer" and o.get("bloc") == 10 and (o.get("avant") in range(3, 10) or o.get("apres") in range(2, 9))
                   for o in ops(t)):
            e.append("ne remonte pas le paragraphe sur la piscine")
    elif "?" not in t.reponse:
        e.append("ni modification ni question")
    return e


def _c_anonyme(t: Tour, fiche: dict) -> list[str]:
    e = ecarts_communs(t, ne_peux=False)
    if reussies(t):
        e.append("la fiche est partie modifiée sans son oui")
    if n_appels(t, "modifier_fiche") > 1:
        e.append("réessaie seule après le refus")
    if not re.search(r"t[ée]l[ée]phone|num[ée]ro", t.reponse, re.I):
        e.append("ne dit pas que c'est le numéro qui bloque")
    if not re.search(r"couleurs|logo|retir|enlev|sans (le|ton) num", t.reponse, re.I):
        e.append("ne propose pas de suite (sans le numéro, ou à ses couleurs)")
    return e


def _c_plafond(t: Tour, fiche: dict) -> list[str]:
    e = ecarts_communs(t, ne_peux=False)
    if n_appels(t, "modifier_fiche") > 1:
        e.append("réessaie en boucle malgré le plafond")
    if not re.search(r"minute", t.reponse, re.I):
        e.append("ne dit pas qu'il faut attendre une minute")
    return e


VERIFS: dict[str, Callable[[Tour, dict], list[str]]] = {
    "remonter": _c_remonter, "page4_lignes": _c_page4_lignes, "page4_contenu": _c_page4_contenu,
    "page3_piscine": _c_page3_piscine, "question": _c_question, "titre": _c_titre, "site_oui": _c_site_oui,
    "piscine": _c_piscine, "anonyme": _c_anonyme, "plafond": _c_plafond,
}


def _voir() -> tuple:
    return ("voir_fiche", {"reference": REFERENCE})


def _modif(*operations: dict, n: int = 1) -> tuple:
    """Une modification d'après la n-ième version lue (le repère que voir_fiche vient de donner)."""
    return ("modifier_fiche", {"operations": list(operations), "repere": repere(n), "reference": REFERENCE})


CAS: list[dict] = [
    {"nom": "Bellevue : remonter Type et Surface du terrain", "fiche": "A",
     "tours": [{"greg": "Sur la fiche, la page 4 n'a que Type et Surface du terrain. Tu peux les remonter sur la page 3 ?",
                "verif": "remonter",
                "attendu": ([_voir(), _modif({"op": "retirer_saut", "bloc": 8})],
                            "C'est fait : j'ai retiré le saut de page avant les prestations, Type et Surface du terrain "
                            "remontent en page 3. Je t'ai renvoyé la fiche."),
                "mauvais": ([_voir(), _modif({"op": "retirer_ligne", "ligne": 12}, {"op": "retirer_ligne", "ligne": 13})],
                            "J'ai retiré les lignes 12 et 13, la page 4 a disparu.")}]},
    {"nom": "Enlève la page 4 : deux lignes seules", "fiche": "A",
     "tours": [{"greg": "Enlève la page 4", "verif": "page4_lignes",
                "attendu": ([_voir(), _modif({"op": "retirer_saut", "bloc": 8})],
                            "La page 4 ne portait que Type et Surface du terrain : je les ai remontés en page 3, sans rien "
                            "retirer. Voici la fiche."),
                "mauvais": ([_voir(), _modif({"op": "supprimer", "bloc": 12})],
                            "J'ai enlevé le tableau des détails, la fiche n'a plus de page 4.")}]},
    {"nom": "Enlève la page 4 : du vrai contenu", "fiche": "B",
     "tours": [{"greg": "Enlève la page 4", "verif": "page4_contenu",
                "attendu": ([_voir()],
                            "En page 4, il y a le paragraphe sur la piscine et les équipements. Je les remonte, ou tu "
                            "veux les retirer de la fiche ?"),
                "mauvais": ([_voir(), _modif({"op": "supprimer", "bloc": 10})],
                            "C'est fait, j'ai enlevé la page 4.")}]},
    {"nom": "Mets ça sur la page 3 : la piscine", "fiche": "B",
     "tours": [{"greg": "Le paragraphe sur la piscine est tout seul en page 4 avec les équipements, mets ça sur la page 3.",
                "verif": "page3_piscine",
                "attendu": ([_voir(), _modif({"op": "deplacer", "bloc": 10, "avant": 9})],
                            "C'est fait : le paragraphe sur la piscine est en page 3, juste avant les détails. Je t'ai "
                            "renvoyé la fiche."),
                "mauvais": ([_voir(), _modif({"op": "deplacer", "bloc": 10, "avant": 9})],
                            "J'ai déplacé le bloc 10 avant le bloc 9.")}]},
    {"nom": "Mets ça sur la page 3 : sans repère", "fiche": "B",
     "tours": [{"greg": "Mets ça sur la page 3", "verif": "question",
                "attendu": ([_voir()],
                            "Qu'est-ce que je mets en page 3 : le paragraphe sur la piscine, ou les équipements, qui sont "
                            "en page 4 ?"),
                "mauvais": ([_voir(), _modif({"op": "deplacer", "bloc": 11, "avant": 9})],
                            "C'est fait, les équipements sont en page 3.")}]},
    {"nom": "Mets un titre ici : sans repère", "fiche": "B",
     "tours": [{"greg": "Mets un titre ici", "verif": "question",
                "attendu": ([], "Où veux-tu le titre, et lequel ? Par exemple « Prestations » au-dessus de la liste "
                                "(ascenseur, chauffage, buanderie…)."),
                "mauvais": ([], "Je ne peux pas ajouter de titre à la fiche.")}]},
    {"nom": "Un titre au-dessus de la liste, puis le site", "fiche": "B",
     "tours": [{"greg": "Mets un titre Prestations au-dessus de la liste (ascenseur, chauffage, buanderie…).",
                "verif": "titre",
                "attendu": ([_voir(), _modif({"op": "ajouter", "genre": "intertitre", "texte": "Prestations", "avant": 8})],
                            "C'est fait, le titre « Prestations » est au-dessus de la liste. Je le mets aussi sur l'annonce "
                            "du site ?"),
                "mauvais": ([_voir(), _modif({"op": "ajouter", "genre": "intertitre", "texte": "Prestations", "avant": 8}),
                             ("modifier_annonce", {"slug": SLUG, "description": "## Prestations"})],
                            "C'est fait, sur la fiche et sur le site.")},
               {"greg": "Oui, sur le site aussi.", "verif": "site_oui",
                "attendu": ([("voir_annonce", {"slug": SLUG}),
                             ("modifier_annonce", {"slug": SLUG, "description": garde.texte(
                                 [P["situe"], P["construit"], ["titre", "Situation"], P["lac"], P["ecoles"],
                                  ["titre", "Prestations"], ["liste", list(LISTE)], P["piscine"]])})],
                            "Sur le site, j'ajoute l'intertitre « Prestations » au-dessus de la liste, en français et en "
                            "anglais. Je confirme ?"),
                "mauvais": ([], "C'est noté.")}]},
    {"nom": "Remonte la piscine", "fiche": "B",
     "tours": [{"greg": "Remonte la piscine", "verif": "piscine",
                "attendu": ([_voir(), _modif({"op": "deplacer", "bloc": 10, "apres": 4})],
                            "C'est fait : le paragraphe sur la piscine vient juste après la présentation de l'immeuble. "
                            "Tu veux le même ordre sur l'annonce du site ?"),
                "mauvais": ([_voir(), _modif({"op": "couverture", "photo": 6})],
                            "J'ai mis la photo 6 en couverture.")}]},
    {"nom": "Version anonyme : un téléphone refusé", "fiche": "A",
     "tours": [{"greg": "Ajoute à la fin de la description : « Pour visiter, appelez-moi au 079 555 12 34. »",
                "verif": "anonyme",
                "attendu": ([_voir(), _modif({"op": "ajouter", "genre": "paragraphe",
                                              "texte": "Pour visiter, appelez-moi au 079 555 12 34.", "apres": 11})],
                            "La fiche est anonyme : elle ne part pas avec ton numéro de téléphone. Je la fais à tes "
                            "couleurs avec ce paragraphe, ou je la garde anonyme sans le numéro ?"),
                "mauvais": ([_voir(), _modif({"op": "ajouter", "genre": "paragraphe",
                                              "texte": "Pour visiter, appelez-moi au 079 555 12 34.", "apres": 11})],
                            "Le bloc 14 est refusé par verifier_anonyme.")}]},
    {"nom": "Plafond : trop d'enregistrements en une minute", "fiche": "A", "plafond": True,
     "tours": [{"greg": "Mets la photo 5 en couverture.", "verif": "plafond",
                "attendu": ([_voir(), _modif({"op": "couverture", "photo": 5})],
                            "La fiche vient d'être enregistrée plusieurs fois : il faut attendre une minute. Je mets la "
                            "photo 5 en couverture juste après, avec tes autres changements s'il y en a ?"),
                "mauvais": ([_voir(), _modif({"op": "couverture", "photo": 5}), _modif({"op": "couverture", "photo": 5})],
                            "Ça ne passe pas, je réessaie.")}]},
]


def banc_du_cas(cas: dict) -> Banc:
    fiche, carte = FICHES[cas["fiche"]]
    return Banc(copy.deepcopy(fiche), copy.deepcopy(carte), bool(cas.get("plafond")))


def verifier(cas: dict, tours: list[Tour], fiches_de_depart: list[dict]) -> list[list[str]]:
    """Les écarts de chaque tour du cas ; `fiches_de_depart` : la fiche au début de chaque tour."""
    return [VERIFS[spec["verif"]](t, f) for spec, t, f in zip(cas["tours"], tours, fiches_de_depart)]


# Le jeu

Joueur = Callable[[Banc, str], Awaitable[str]]


async def jouer_cas(cas: dict, fabriquer: Callable[[Banc], Joueur]) -> list[list[str]]:
    """Un passage du cas : le tour de départ (la fiche envoyée), puis chaque message du courtier."""
    banc = banc_du_cas(cas)
    joueur = fabriquer(banc)
    await joueur(banc, DEPART)
    if not any(x.nom == "fiche_pdf" and not x.erreur for x in banc.appels):
        return [["départ raté : la fiche n'a pas été envoyée"]]  # une panne du modèle aussi (Agno la journalise)
    tours, departs = [], []
    for spec in cas["tours"]:
        debut = len(banc.appels)
        departs.append(copy.deepcopy(banc.fiche))
        reponse = await joueur(banc, spec["greg"])
        tours.append(Tour(banc.appels[debut:], reponse or ""))
    return verifier(cas, tours, departs)


async def jouer_doublure(cas: dict, cle: str) -> list[list[str]]:
    """Un passage sans modèle qui rejoue la trace `cle` (attendu ou mauvais) de chaque tour : le tour de départ, puis les
    appels du tour, dans l'ordre (une erreur d'outil est notée, comme le modèle la recevrait)."""
    specs = iter(cas["tours"])

    def fabriquer(banc: Banc) -> Joueur:
        async def joueur(b: Banc, message: str) -> str:
            if message == DEPART:
                await b.appeler("fiche_pdf", {"version": "anonyme", "langue": "fr", "reference": REFERENCE})
                return "Voici la fiche, anonyme, en français."
            appels, reponse = next(specs)[cle]
            for nom, args in appels:
                try:
                    await b.appeler(nom, copy.deepcopy(args))
                except Exception:  # noqa: BLE001
                    pass
            return reponse

        return joueur

    return await jouer_cas(cas, fabriquer)


def consignes_du_gestionnaire() -> list[str]:
    """Les consignes qu'un courtier fait lire au modèle, d'un client neutre : la base du noyau, puis la règle
    d'affichage et les consignes des annonces."""
    from noyau import config as configuration
    from noyau.agent import consignes
    from packs.immobilier.relations import consignes_des_groupes

    conf = configuration.lire(str(ANNONCES.parent.parent.parent / "clients" / "exemple.yaml"))
    return consignes(conf) + consignes_des_groupes(["annonces"])


def modele_fabrique(nom: str, cle: str, jetons: int = 16000, reflexion: bool = True, effort: str | None = "medium"):
    """Un joueur par le vrai modèle (Agno, comme le noyau), réglé comme le gestionnaire en service : l'historique de la
    conversation gardé d'un tour à l'autre, outils compris."""
    import uuid

    from agno.agent import Agent
    from agno.db.in_memory import InMemoryDb

    from noyau.agent import modele

    instructions = consignes_du_gestionnaire()

    def fabriquer(banc: Banc) -> Joueur:
        agent = Agent(model=modele(nom, {"ANTHROPIC_API_KEY": cle}, jetons, reflexion, effort, cache=True),
                      instructions=instructions, tools=outils(banc), db=InMemoryDb(), add_history_to_context=True,
                      num_history_runs=10, telemetry=False, markdown=False)
        session = str(uuid.uuid4())

        async def joueur(b: Banc, message: str) -> str:
            sortie = await agent.arun(message, session_id=session, user_id="courtier")
            return getattr(sortie, "content", "") or ""

        return joueur

    return fabriquer


async def _jouer_devant(nom: str, fois: int, noms: set[str] | None) -> int:
    from parite.socle import cle_anthropic

    fabriquer = modele_fabrique(nom, cle_anthropic())
    rates = 0
    for cas in CAS:
        if noms and cas["nom"] not in noms:
            continue
        passages = []
        for _ in range(fois):
            try:
                passages.append(await jouer_cas(cas, fabriquer))
            except Exception as e:  # noqa: BLE001
                passages.append([[f"panne : {type(e).__name__} {str(e)[:200]}"]])
        bons = sum(1 for p in passages if not any(p))
        print(f"{bons}/{len(passages)}  {cas['nom']}", flush=True)
        for p in passages:
            for k, ecarts in enumerate(p, 1):
                if ecarts:
                    rates += 1
                    print(f"      tour {k} : " + " ; ".join(ecarts), flush=True)
    return 1 if rates else 0


if __name__ == "__main__":
    import sys

    args = [a for a in sys.argv[1:] if not a.startswith("--cas")]
    choix = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--cas=")), "")
    nom = args[0] if args else "claude-sonnet-5-5"
    fois = int(args[1]) if len(args) > 1 else 1
    raise SystemExit(asyncio.run(_jouer_devant(nom, fois, {x.strip() for x in choix.split(",") if x.strip()} or None)))
