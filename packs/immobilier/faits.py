"""Chaque fait d'un texte sur un bien a sa source (banc de parité du 16.11.2026, cas G10 ; une annonce réelle de décembre 2026).

Avant qu'un texte qui n'a pas été dicté mot pour mot parte (annonce, réécriture, fiche, texte pour les réseaux ou un
message), qu'il vienne de la rédaction ou du modèle de la conversation, deux contrôles :
- dans le code, sans appel : chaque nombre du texte se retrouve dans ses sources ; sinon, il est signalé au courtier ;
- une relecture par un second appel, sans les photos : elle compare le texte à ses sources et rend les écarts (un fait
  sans source, une condition adoucie). Ce qui se retrouve mot pour mot dans le texte est retiré ou remplacé par la
  condition avec ses réserves ; le reste est signalé. Ce que la rédaction dit avoir vu sur les photos est signalé aussi.
Le courtier voit tout cela avec le brouillon, avant son oui. Une relecture en panne ou absente ne bloque rien : elle se
signale.
"""

from __future__ import annotations

import json
import logging
import re
import unicodedata
from dataclasses import asdict, dataclass, field

from noyau.stockage import message as _message

from . import garde

# Un nombre : groupes de trois chiffres séparés (1'200'000, 1 200 000, 1’200’000, 1,200,000), décimales à la virgule ou au
# point ; « 5,100 » se lit des deux façons (5100 ou 5,1).
_NOMBRE = re.compile(r"(?<![0-9])[0-9]{1,3}(?:[',’.\u202f\u00a0 ][0-9]{3})+(?:[.,][0-9]+)?(?![0-9])|(?<![0-9])[0-9]+(?:[.,][0-9]+)?(?![0-9])")


def _forme(n: str) -> str:
    if "." in n:
        n = n.rstrip("0").rstrip(".")
    return n.lstrip("0") or "0"


def formes(brut: str) -> set[str]:
    """Les lectures possibles d'un nombre écrit, sous une forme commune : sans séparateur de milliers, la virgule
    décimale en point, sans zéro inutile."""
    n = re.sub(r"['’\u202f\u00a0 ]", "", brut)
    sortie = {_forme(re.sub(r"[.,](?=[0-9]{3}(?:[.,]|$))", "", n).replace(",", "."))}
    if re.fullmatch(r"[0-9]+[.,][0-9]+", n):
        sortie.add(_forme(n.replace(",", ".")))
    return sortie


def nombres(texte: str) -> set[str]:
    """Toutes les lectures des nombres d'un texte."""
    sortie: set[str] = set()
    for m in _NOMBRE.finditer(str(texte or "")):
        sortie |= formes(m.group(0))
    return sortie


def nombres_sans_source(textes: dict, sources: str) -> list[str]:
    """Les nombres des textes qu'aucune lecture ne retrouve dans les sources, dans l'ordre où ils apparaissent."""
    connus = nombres(sources)
    vus: list[str] = []
    for t in textes.values():
        for m in _NOMBRE.finditer(str(t or "")):
            brut = m.group(0).strip()
            # « 3 200 m² » se lit 3200 ou « 3 » puis « 200 » : connu si chaque nombre séparé par une espace l'est.
            parts = brut.split(" ")
            if len(parts) > 1 and all(formes(x) & connus for x in parts):
                continue
            if not (formes(brut) & connus) and brut not in vus:
                vus.append(brut)
    return vus


def sources_en_texte(faits: dict | None = None, notes: str = "", autres: dict | None = None) -> str:
    """Les sources d'un texte, telles que la relecture les lit : les faits, les mots du courtier, puis les autres (la
    plaquette, l'annonce en ligne), chacune sous son nom."""
    parties = []
    if faits:
        parties.append("## Les faits\n" + json.dumps({k: v for k, v in faits.items() if v not in (None, "", [], {})}, ensure_ascii=False))
    if str(notes or "").strip():
        parties.append("## Ce que le courtier en a dit\n" + str(notes).strip())
    for nom, texte in (autres or {}).items():
        if str(texte or "").strip():
            parties.append(f"## {nom}\n{str(texte).strip()}")
    return "\n\n".join(parties) or "aucune source"


def dicte(texte: str, notes: str) -> bool:
    """Vrai si `texte` se retrouve mot pour mot dans ce que le courtier a dit (aux espaces et à la casse près) : il est
    alors sa propre source et ne se contrôle pas."""
    t, n = " ".join(str(texte or "").split()).casefold(), " ".join(str(notes or "").split()).casefold()
    return bool(t) and t in n


def _base(champ: str) -> str:
    return str(champ).removesuffix("_en")


def _probleme(p) -> str:
    """Le problème d'un écart sous une forme commune : sans accent, sans casse, sans ponctuation (« Fait déformé. »,
    « fait deforme » et « FAIT DÉFORMÉ » se valent)."""
    p = unicodedata.normalize("NFKD", str(p or "")).encode("ascii", "ignore").decode()
    return " ".join(re.sub(r"[^a-z ]", " ", p.lower()).split())


REPRIS = ("condition adoucie", "fait deforme")


def _mots(t: str) -> list[str]:
    return re.findall(r"\w+(?:['’]\w+)*|\d+(?:[.,'’]\d+)*", str(t or "").casefold())


def _seulement_des_retraits(extrait: str, remplacement: str) -> bool:
    """Vrai si `remplacement` ne fait que retirer des mots de `extrait`, sans en ajouter ni en changer l'ordre."""
    reste = iter(_mots(extrait))
    return all(any(m == x for x in reste) for m in _mots(remplacement))


def _phrase(texte: str, extrait: str) -> int | None:
    """Le rang de la phrase (ou de la ligne) où commence `extrait` dans `texte` ; None s'il n'y est pas. Une description
    française et sa version anglaise ont la même forme : un même fait y a le plus souvent le même rang."""
    i = str(texte or "").find(extrait)
    if i < 0:
        return None
    return len(re.findall(r"[.!?…](?:\s+|$)|\n+", texte[:i]))


@dataclass
class Controle:
    """Le résultat des contrôles d'un texte : les textes corrigés et ce qu'il faut dire au courtier. Chaque constat garde
    son champ : une correction d'un champ efface seulement les constats de ce champ (sans())."""

    textes: dict
    constats: list[dict] = field(default_factory=list)  # {genre: retire|reserve|reduit|verifier, champ, avant, apres}
    photos: list[str] = field(default_factory=list)  # ce que la rédaction dit avoir vu sur les photos
    avis: list[str] = field(default_factory=list)  # ce qui vaut pour tout le texte (une plaquette illisible ou coupée)
    champs: list[str] = field(default_factory=list)  # les champs contrôlés (sans le suffixe _en)
    relu: bool = True  # faux : la relecture n'a pas pu se faire (en panne, ou pas de relecture)

    def _de(self, genre: str) -> list:
        return [x["avant"] for x in self.constats if x["genre"] == genre]

    @property
    def retires(self) -> list[str]:
        return self._de("retire")

    @property
    def a_verifier(self) -> list[str]:
        return self._de("verifier")

    @property
    def reserves(self) -> list[tuple[str, str]]:
        return [(x["avant"], x["apres"]) for x in self.constats if x["genre"] == "reserve"]

    @property
    def reduits(self) -> list[tuple[str, str]]:
        return [(x["avant"], x["apres"]) for x in self.constats if x["genre"] == "reduit"]

    def noter(self, genre: str, champ: str, avant: str, apres: str = "") -> None:
        """Un constat, une seule fois par extrait (une même phrase ne revient pas sous deux intitulés)."""
        if not any(x["avant"] == avant for x in self.constats):
            self.constats.append({"genre": genre, "champ": champ, "avant": avant, "apres": apres})

    def rapport(self) -> str:
        """Ce qui se dit au courtier avec le brouillon ; « » s'il n'y a rien à dire."""
        lignes = list(dict.fromkeys(self.avis))
        if not self.relu:
            lignes.append("La relecture des faits n'a pas pu se faire : chaque fait est à vérifier avec lui avant son oui.")
        if self.retires:
            lignes.append("Retiré, faute de source : " + " ; ".join(f"« {garde_court(x)} »" for x in self.retires))
        if self.reduits:
            lignes.append("Allégé, faute de source : " + " ; ".join(f"« {garde_court(a)} » devient « {garde_court(b)} »"
                                                                     for a, b in self.reduits))
        if self.reserves:
            lignes.append("Repris au plus près de la source : " + " ; ".join(f"« {garde_court(a)} » devient « {garde_court(b)} »"
                                                                             for a, b in self.reserves))
        if self.a_verifier:
            lignes.append("Sans source, à vérifier avec lui : " + " ; ".join(f"« {garde_court(x)} »" for x in self.a_verifier))
        if self.photos:
            lignes.append("Vu seulement sur les photos, à confirmer avec lui : " + " ; ".join(garde_court(x) for x in self.photos))
        return "\n".join(lignes)

    def sans(self, champs) -> "Controle":
        """Les constats des champs qui n'ont pas changé : ceux de `champs` (avec ou sans _en) ne valent plus."""
        partis = {_base(c) for c in champs}
        restants = [c for c in self.champs if c not in partis]
        if not restants:
            return Controle(textes={})
        return Controle(textes={}, constats=[x for x in self.constats if _base(x["champ"]) not in partis],
                        photos=list(self.photos), avis=list(self.avis), champs=restants, relu=self.relu)

    def avec(self, autre: "Controle") -> "Controle":
        """Deux contrôles réunis (les champs d'avant gardés, ceux d'un nouveau contrôle)."""
        c = Controle(textes={**self.textes, **autre.textes}, constats=list(self.constats), photos=list(dict.fromkeys(self.photos + autre.photos)),
                     avis=list(dict.fromkeys(self.avis + autre.avis)), champs=list(dict.fromkeys(self.champs + autre.champs)),
                     relu=self.relu and autre.relu)
        for x in autre.constats:
            c.noter(x["genre"], x["champ"], x["avant"], x["apres"])
        return c

    def garder(self) -> dict:
        """Ce qui se garde dans le brouillon (sans les textes, qui y sont déjà)."""
        d = asdict(self)
        del d["textes"]
        return d

    @classmethod
    def relire_garde(cls, d) -> "Controle":
        if not isinstance(d, dict):
            return cls(textes={})
        return cls(textes={}, constats=[x for x in d.get("constats") or [] if isinstance(x, dict) and "avant" in x],
                   photos=list(d.get("photos") or []), avis=list(d.get("avis") or []), champs=list(d.get("champs") or []),
                   relu=bool(d.get("relu", True)))


def garde_court(t: str, n: int = 160) -> str:
    t = " ".join(str(t or "").split())
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


def _ranger(t: str) -> str:
    """Le texte après un retrait : sans ligne de liste vide, sans espace double, sans espace avant la ponctuation,
    sans paragraphe vide."""
    lignes = [l for l in str(t).split("\n") if l.strip() not in ("-", "- ")]
    t = "\n".join(re.sub(r"[ \t]{2,}", " ", l).rstrip() for l in lignes)
    t = re.sub(r" +([,.])", r"\1", t)  # « : ; ! ? » gardent leur espace, à la française
    t = re.sub(r"([,;:])\1+", r"\1", t)
    t = re.sub(r"\n{3,}", "\n\n", t)
    return t.strip()


def appliquer(textes: dict, ecarts: list[dict], fixes: dict | None = None) -> Controle:
    """Les écarts de la relecture, appliqués là où leur extrait se trouve mot pour mot ; signalés sinon. Un écart « sans
    source » ne s'applique que s'il retire des mots, sans en ajouter. Si un retrait change la forme d'une description dans
    une langue et pas dans l'autre, rien n'est corrigé : tout est signalé. `fixes` : les textes du même bien qui ne se
    relisent pas (dictés par le courtier), dont la forme compte aussi (une description française dictée, l'anglaise écrite
    par le modèle)."""
    sortie = dict(textes)
    c = Controle(textes=sortie, champs=list(dict.fromkeys(_base(k) for k in textes)))
    corriges: dict[str, list[tuple[str, int | None]]] = {}  # champ : (extrait, rang de sa phrase), pour l'autre langue
    for e in ecarts:
        champ, extrait = e.get("champ"), str(e.get("extrait") or "").strip()
        remplacement = str(e.get("remplacement") or "").strip()
        probleme = _probleme(e.get("probleme"))
        if not extrait:
            continue
        repris = probleme in REPRIS and bool(remplacement)
        if not repris and remplacement and not _seulement_des_retraits(extrait, remplacement):
            c.noter("verifier", champ, extrait)  # un « sans source » qui ajouterait des mots : rien n'est deviné
            continue
        apres = _ranger(str(sortie[champ]).replace(extrait, remplacement, 1)) if champ in sortie and extrait in str(sortie[champ] or "") else ""
        if not apres:  # introuvable, ou un champ que le retrait viderait (un titre entier) : signalé, jamais vidé
            c.noter("verifier", champ, extrait)
            continue
        corriges.setdefault(champ, []).append((extrait, _phrase(str(textes.get(champ) or ""), extrait)))
        sortie[champ] = apres
        if champ.endswith("_en") and _base(champ) in textes:
            continue  # dit une fois au courtier, en français
        c.noter("reserve" if repris else "reduit" if remplacement else "retire", champ, extrait, remplacement)
    def meme_forme(t: dict) -> bool:
        return garde.forme(garde.blocs(t["description"])) == garde.forme(garde.blocs(t["description_en"]))

    avant, apres = {**(fixes or {}), **textes}, {**(fixes or {}), **sortie}
    if "description" in apres and "description_en" in apres and meme_forme(avant) and not meme_forme(apres):
        tout = Controle(textes=dict(textes), champs=c.champs)
        for x in c.constats:
            tout.noter("verifier", x["champ"], x["avant"])
        return tout
    # Chaque correction faite en français doit avoir sa pareille en anglais, à la même phrase : sinon l'anglais peut garder
    # le fait retiré, et c'est dit.
    for champ, extraits in corriges.items():
        if champ.endswith("_en") or f"{champ}_en" not in sortie:
            continue
        en = {rang for _, rang in corriges.get(f"{champ}_en", [])}
        for x, rang in extraits:
            if rang is None or rang not in en:
                c.noter("verifier", f"{champ}_en", f"la version anglaise ({champ}_en) peut encore dire : {x}")
    c.textes = garde.nettoyer(sortie)
    return c


async def controler(redactrice, textes: dict, sources: str, photos: list[str] | None = None, fixes: dict | None = None) -> Controle:
    """Les deux contrôles (voir le haut du fichier) des `textes` qui n'ont pas été dictés mot pour mot par le courtier :
    écrits par la rédaction, ou par le modèle de la conversation (après un échec de la rédaction, ou sans elle). Le
    contrôle des nombres se fait toujours ; la relecture, si `redactrice` sait relire, sinon elle compte comme non faite."""
    vues = [str(p).strip() for p in photos or [] if str(p).strip()]
    if vues:  # une source à part entière pour la relecture, mais signalée au courtier, à confirmer
        sources += "\n\n## Vu sur les photos, d'après la rédaction\n" + "\n".join(f"- {v}" for v in vues)
    relire = getattr(redactrice, "relire", None)
    ecarts, relu = [], relire is not None
    if relire is not None:
        try:
            ecarts = await relire(textes, sources)
        except Exception as e:
            logging.getLogger("megga").warning("relecture des faits impossible : %s", _message(e))
            relu = False
    c = appliquer(textes, ecarts or [], fixes)
    c.relu = relu
    for champ, t in c.textes.items():
        for n in nombres_sans_source({champ: t}, sources):
            # Un nombre déjà dans un extrait signalé n'est pas dit deux fois ; comparé en nombres, jamais en sous-chaînes
            # (le « 3 » de « 3 chambres » n'est pas dans « 2023 »).
            if not any(formes(n) & nombres(x) for x in c.a_verifier):
                c.noter("verifier", champ, n)
    c.photos = vues
    return c
