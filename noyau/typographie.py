"""Ni point médian ni tiret long dans ce qu'un agent écrit (règle de Julien).

Repris d'Alix (typographie.js), sans changer un mot :
  deux tirets encadrant un aparté   -> des parenthèses ;
  un tiret entre deux nombres        -> un trait d'union (17:00-20:00) ;
  un tiret seul, un point médian     -> une virgule.
Et la mise en forme de WhatsApp : le gras s'y écrit avec une seule étoile.

Le texte d'une personne cité à un modèle (le Contexte, ce que rend un outil) passe par en_donnee, sur une ligne ; dans une
ligne en colonnes, par sans_barre aussi.
"""

from __future__ import annotations

import re
import unicodedata

TIRETS = "\u2014\u2013"
_PLAGE = re.compile(rf"(\d)\s?[{TIRETS}]\s?(\d)")
_PAIRE = re.compile(rf"\s?[{TIRETS}]\s?([^{TIRETS}.!?;\n]{{1,220}}?)\s?[{TIRETS}](\s?)")
_SEUL = re.compile(rf"[ \t]?[{TIRETS}][ \t]?")
_POINT = re.compile(r"[ \t]?\u00b7[ \t]?")
_DEBUT = re.compile(rf"^[{TIRETS}][ \t]?", re.M)


def sans_artefacts(texte):
    if not isinstance(texte, str) or not re.search(rf"[{TIRETS}\u00b7]", texte):
        return texte
    t = _PLAGE.sub(r"\1-\2", texte)
    t = _PAIRE.sub(lambda m: f" ({m.group(1).strip()}){m.group(2)}", t)
    t = re.sub(r" \)([,.])", r")\1", t)
    t = re.sub(r"\)(?=[^\W_])", ") ", t)
    t = _DEBUT.sub("", t)
    t = _SEUL.sub(", ", t)
    t = _POINT.sub(", ", t)
    return re.sub(r", ,|,,", ",", t)


def pour_whatsapp(texte):
    if not isinstance(texte, str):
        return texte
    t = re.sub(r"\*\*(\S(?:[^*\n]*\S)?)\*\*", r"*\1*", texte)
    t = re.sub(r"__(\S(?:[^_\n]*\S)?)__", r"_\1_", t)
    t = re.sub(r"^#{1,6}[ \t]+(.+?)[ \t]*$", r"*\1*", t, flags=re.M)
    t = re.sub(r"^[ \t]*[•*][ \t]+", "- ", t, flags=re.M)
    t = re.sub(r"\n{3,}", "\n\n", t)
    return t.strip()


def nettoyer(texte):
    """Ce qui part vers WhatsApp : sans artefacts, à la mise en forme de WhatsApp."""
    return pour_whatsapp(sans_artefacts(texte))


# Ce qui ne se dessine pas sans être un format (« Default_Ignorable_Code_Point », que Python ne donne pas) : U+034F, les
# remplissages hangul, les voyelles khmères muettes, les sélecteurs de variante, et le braille vide.
CACHES = re.compile("[\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u2800\u3164\ufe00-\ufe0f\uffa0\U000e0000-\U000e0fff]")
# Les signes d'une balise, d'une liste ou d'un code, et les chevrons voisins : simples, mathématiques, idéographiques.
_SIGNES = frozenset("<>{}[]`\\\u2039\u203a\u27e8\u27e9\u3008\u3009")
# Les deux caractères qui ne se dessinent pas et dont un emoji est fait : sa forme en couleur (❤ puis U+FE0F), et ce qui joint
# deux pictogrammes en un (U+200D).
_LIANTS = re.compile("[\ufe0f\u200d]+")


def dessine(c: str) -> bool:
    """Un caractère qui se dessine : ni contrôle, ni format, ni code sans signe."""
    return unicodedata.category(c) not in ("Cc", "Cf", "Cs", "Co", "Cn") and not CACHES.match(c)


def _pictogramme(c: str) -> bool:
    """Un pictogramme, ou le teint qui le suit (U+1F3FB à U+1F3FF)."""
    return "\U0001f3fb" <= c <= "\U0001f3ff" or (c != "" and unicodedata.category(c) == "So")


def _dans_un_emoji(m: re.Match) -> str:
    """Ce qui reste de U+FE0F et de U+200D à cet endroit, un de chaque au plus : le premier après un pictogramme ou devant
    U+20E3 (« 1 » dans sa touche), le second entre deux pictogrammes."""
    avant, apres = m.string[max(m.start() - 1, 0) : m.start()], m.string[m.end() : m.end() + 1]
    forme = "\ufe0f" if "\ufe0f" in m[0] and (_pictogramme(avant) or apres == "\u20e3") else ""
    return forme + ("\u200d" if "\u200d" in m[0] and _pictogramme(avant) and _pictogramme(apres) else "")


def sans_caches(t) -> str:
    """Un texte sans les caractères qui ne se dessinent pas, sauf dans un emoji ; un blanc qui n'est pas une espace
    (tabulation, retour, séparateur de ligne) en devient une."""
    garde = "".join(" " if c.isspace() and unicodedata.category(c) != "Zs" else c
                    for c in str(t or "") if c.isspace() or dessine(c) or c in "\ufe0f\u200d")
    return _LIANTS.sub(_dans_un_emoji, garde)


def en_donnee(t) -> str:
    """Un texte cité à un modèle : sur une ligne, sans signe de balise ni caractère qui ne se dessine pas. Un signe se juge sur
    sa forme ordinaire (NFKC), qu'il soit en pleine chasse, petit ou vertical ; les mots, les accents et les chiffres restent
    tels quels."""
    return " ".join("".join(" " if _SIGNES.intersection(unicodedata.normalize("NFKC", c)) else c for c in sans_caches(t)).split())


def sans_barre(t: str) -> str:
    """Un texte cité dans une ligne dont les parties se séparent par « | » : ses barres deviennent des « / »."""
    return re.sub("[|\uff5c]", "/", t)


def crochet_typographie(run_output) -> None:
    """Crochet de sortie d'Agno : nettoie la réponse avant qu'elle ne parte."""
    if isinstance(getattr(run_output, "content", None), str):
        run_output.content = nettoyer(run_output.content)


# Un lien ou une adresse e-mail ne se touche pas : « gregory.x@agence.ch » reste joignable.
_INTOUCHABLE = re.compile(r"https?://\S+|www\.\S+|(?<![\w.+-])[\w.+-]+@[\w-]+\.[\w.-]+", re.I)
# Les champs techniques d'un message pour Meta : destinataire, identifiants, liens, charges, repère.
_TECHNIQUES = {"to", "id", "link", "url", "message_id", "payload", "flow_id", "flow_token", "messaging_product", "type",
               "recipient_type", "code", "name", "sub_type", "index", "status", "screen", "flow_action", "flow_message_version",
               "biz_opaque_callback_data"}


class Remplaceur:
    """Les remplacements au point d'envoi (Config.remplacements) : chaque texte qui part, sans exception (Alix FSP,
    meta.js : jamais un nom de famille, ni dans un texte, ni dans une variable de modèle, une légende ou une liste).
    Sans remplacement, rien ne change."""

    def __init__(self, regles=()):
        self._regles = [(re.compile(r.motif, re.I), r.par) for r in regles]

    def __bool__(self) -> bool:
        return bool(self._regles)

    def _un(self, texte: str) -> str:
        for motif, par in self._regles:
            texte = motif.sub(par, texte)
        if any(not par for _, par in self._regles):  # ce qui disparaît ne laisse ni double espace ni espace avant la ponctuation
            texte = re.sub(r"[ \t]{2,}", " ", texte)
            texte = re.sub(r"[ \t]+([,.!?;:])", r"\1", texte)
        return texte

    def texte(self, texte):
        if not self._regles or not isinstance(texte, str) or not texte:
            return texte
        morceaux, fin = [], 0
        for m in _INTOUCHABLE.finditer(texte):
            morceaux += [self._un(texte[fin:m.start()]), m.group(0)]
            fin = m.end()
        return "".join([*morceaux, self._un(texte[fin:])])

    def profond(self, valeur, cle: str = ""):
        """Chaque texte d'un message, à toute profondeur, sauf les champs techniques (destinataire, liens, identifiants)."""
        if not self._regles:
            return valeur
        if isinstance(valeur, str):
            return valeur if cle in _TECHNIQUES else self.texte(valeur)
        if isinstance(valeur, list):
            return [self.profond(v, cle) for v in valeur]
        if isinstance(valeur, dict):
            return {k: self.profond(v, k) for k, v in valeur.items()}
        return valeur
