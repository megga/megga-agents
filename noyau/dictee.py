"""La dictée en direct de la gestion du site (étape 6 des notes, 14.12.2026) : le jeton d'une session de Scribe Realtime
d'ElevenLabs, pris avec la clé du conteneur, et la remise au propre d'un texte dicté par le modèle principal.

La clé d'ElevenLabs ne quitte jamais le socle : la gestion reçoit un jeton à usage unique, valable 15 minutes, et l'adresse
WebSocket qui le porte. Ni la clé ni le jeton ne vont au journal.
"""

from __future__ import annotations

import hashlib
import logging
import re
from urllib.parse import urlencode

import httpx

from .garde import Debit
from .journal import avec_statut
from .tour import en_echec

log = logging.getLogger("megga")

# Une session de dictée : 5 minutes au plus (contrat de l'étape 6, choix 4).
DUREE_S = 300
# Le jeton : la réponse d'ElevenLabs en 10 secondes au plus.
JETON_DELAI_S = 10.0
# Les mots-clés du temps réel : 100 au plus, 1 000 caractères en tout ; 50 caractères et 5 mots par terme.
MOTS_MAX = 100
CARACTERES_MAX = 1000
TERME_MAX = 50
TERME_MOTS_MAX = 5
INTERDITS = re.compile(r"[<>{}\[\]\\]")
# Le texte dicté à remettre au propre, et le corps qui le porte : 10 000 caractères de 4 octets au plus, et les mots-clés.
TEXTE_MAX = 10_000
CORPS_MAX = 64 * 1024
# Le jeton rendu par ElevenLabs : sa forme, vérifiée avant d'entrer dans l'adresse.
FORME_JETON = re.compile(r"[A-Za-z0-9_-]{8,200}")
# Le compte de la gestion qui dicte (en-tête X-Gestion-Compte), comme COMPTE_FICHE de la porte.
FORME_COMPTE = re.compile(r"[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{1,63}")
# Les débits, pour le client entier et pour chaque compte : la clé ElevenLabs sert aussi les vocaux d'Alix, et le modèle
# principal ses réponses. Le jeton (Julien, 14.12.2026) : 6 émis sur 5 minutes par compte et 12 pour le client, pour qu'un
# courtier ne bloque pas les autres ; 4 par minute et 30 par heure par compte, le double pour le client. La remise au
# propre : 10 par minute, 60 par heure. Le même ordre dans chaque liste : `rendus` désigne la même borne.
DEBITS_JETON = {"compte": ((4, 60), (30, 3600), (6, 300)), "client": ((8, 60), (60, 3600), (12, 300))}
DEBITS_PROPRE = {"compte": ((10, 60), (60, 3600)), "client": ((10, 60), (60, 3600))}


def condense(compte: str) -> str:
    """Le compte au journal : 8 caractères tirés de l'adresse, jamais l'adresse (Julien, 14.12.2026)."""
    return hashlib.sha256(compte.encode()).hexdigest()[:8] if compte else "-"


class Bornes:
    """Plusieurs débits (noyau/garde.py, Debit) tenus ensemble : une demande passe si chacun la permet, pour chacun de
    ceux qu'elle engage (le client, le compte). `rendus` : les débits qui ne comptent que ce qui a abouti."""

    def __init__(self, limites, rendus: tuple[int, ...] = ()):
        # Des limites seules valent pour tout ce qu'engage la demande ; un dict les donne par genre (« client »,
        # « compte » : ce qui précède le deux-points dans `qui`).
        genres = limites if isinstance(limites, dict) else {None: limites}
        self._debits = {g: [Debit(m, f) for m, f in l] for g, l in genres.items()}
        self._rendus = rendus

    def _de(self, q: str) -> list:
        return self._debits.get(q.split(":", 1)[0]) or self._debits.get(None) or []

    def prendre(self, qui: list[str]) -> int:
        """0 si la demande est comptée ; sinon les secondes à attendre (Retry-After), rien n'est compté."""
        pleins = [(d, q) for q in qui for d in self._de(q) if not d.libre(q)]
        if pleins:
            return max(d.attente(q) for d, q in pleins)
        for q in qui:
            for d in self._de(q):
                d.permis(q)
        return 0

    def rendre(self, qui: list[str]) -> None:
        """La demande n'a pas abouti : les débits de `rendus` la rendent."""
        for q in qui:
            debits = self._de(q)
            for i in self._rendus:
                if i < len(debits):
                    debits[i].rendre(q)


class JetonRefuse(Exception):
    """ElevenLabs n'a pas rendu de jeton (refus, panne, réponse illisible). Le message ne porte ni clé ni jeton."""


def mots_retenus(brut) -> list[str]:
    """Les mots-clés nettoyés et bornés : les termes illisibles, trop longs ou porteurs de <>{}[]\\ sont écartés, les
    doublons retirés sans tenir compte de la casse, l'ordre gardé ; ce qui dépasse 100 termes ou 1 000 caractères est
    coupé. Jamais d'erreur."""
    retenus: list[str] = []
    vus: set[str] = set()
    total = 0
    for terme in brut if isinstance(brut, list) else []:
        if not isinstance(terme, str):
            continue
        terme = " ".join(terme.split())
        if not terme or len(terme) > TERME_MAX or len(terme.split()) > TERME_MOTS_MAX or INTERDITS.search(terme):
            continue
        cle = terme.casefold()
        if cle in vus:
            continue
        if len(retenus) >= MOTS_MAX or total + len(terme) > CARACTERES_MAX:
            break
        vus.add(cle)
        retenus.append(terme)
        total += len(terme)
    return retenus


async def jeton(voie, duree: int = DUREE_S) -> str:
    """Un jeton à usage unique de Scribe Realtime, pris avec la clé de la voie (Voie, noyau/voix.py) et son client."""
    try:
        r = await voie._client.post(f"{voie.reglages.serveur}/v1/single-use-token/realtime_scribe",
                                    params={"max_session_duration_seconds": str(duree)},
                                    headers={"xi-api-key": voie._cle}, timeout=JETON_DELAI_S)
    except httpx.HTTPError as e:
        raise JetonRefuse(f"ElevenLabs injoignable ({type(e).__name__})") from None
    if r.status_code >= 400:
        raise avec_statut(JetonRefuse(f"ElevenLabs {r.status_code}"), r.status_code)
    try:
        donne = r.json().get("token")
    except (ValueError, AttributeError):
        donne = None
    if not isinstance(donne, str) or not FORME_JETON.fullmatch(donne):
        raise JetonRefuse("ElevenLabs : réponse sans jeton de la forme attendue")
    return donne


def adresse(serveur: str, jeton_: str) -> str:
    """L'adresse WebSocket de la session, jeton compris (encodé). `serveur` : https://<hôte> (Voix.serveur)."""
    hote = serveur.removeprefix("https://")
    requete = urlencode({"model_id": "scribe_v2_realtime", "audio_format": "pcm_16000", "commit_strategy": "vad", "token": jeton_})
    return f"wss://{hote}/v1/speech-to-text/realtime?{requete}"


def plafond(texte: str) -> int:
    """La longueur au-delà de laquelle un texte remis au propre est invraisemblable."""
    return int(len(texte) * 1.5 + 200)


# Un nombre : ses milliers (1 200 000, 1'200'000, 1.200.000 : un séparateur suivi d'exactement trois chiffres), puis une
# virgule décimale gardée (3,5 n'est pas 35). « 2 3 chambres » reste deux nombres.
_NOMBRE = re.compile(r"\d+(?:[ \u00a0\u202f'’.]\d{3}(?!\d))*(?:,\d+)?")
_MILLIERS = re.compile(r"[ \u00a0\u202f'’.]")


def nombres(texte: str) -> set[str]:
    """Les nombres d'un texte, séparateurs des milliers retirés, virgule décimale gardée."""
    return {_MILLIERS.sub("", n) for n in _NOMBRE.findall(texte)}


# Les jetons de sortie de la remise au propre (modele(), jetons=4096) : une sortie qui les atteint a été coupée. agno ne
# garde pas la raison d'arrêt du modèle ; ses métriques donnent le compte, fiable pour Claude (sans réflexion). Une sortie
# coupée de Gemini, dont la réflexion entre dans la limite sans y figurer, passerait encore (décision de Julien, 14.12.2026).
JETONS_SORTIE = 4096


def remise(redactrice):
    """La remise au propre : `redactrice()` rend l'agent qui écrit (un agno Agent à part, sans outils, base, mémoire ni
    historique ; jamais l'agent d'Alix), fait à chaque appel pour suivre le modèle principal en service. Rend async
    f(texte, mots) -> le texte seul, ou None quand le modèle échoue, ne rend rien, rend un texte bien plus long que le texte
    dicté, ou des nombres autres que ceux du texte dicté (et des mots-clés). Ni le texte ni la sortie ne vont au journal."""

    async def remettre(texte: str, mots: list[str]) -> str | None:
        from .dictee_consigne import demande

        try:
            sortie = await redactrice().arun(demande(texte, mots))
        except Exception as e:
            log.error("dictée : remise au propre en échec (%s)", type(e).__name__)
            return None
        if en_echec(sortie):
            log.error("dictée : remise au propre en échec")
            return None
        if (getattr(getattr(sortie, "metrics", None), "output_tokens", 0) or 0) >= JETONS_SORTIE:
            log.warning("dictée : texte remis au propre refusé (coupé à %d jetons)", JETONS_SORTIE)
            return None
        propre = str(getattr(sortie, "content", "") or "").strip()
        if not propre or len(propre) > plafond(texte):
            log.warning("dictée : texte remis au propre refusé (%d caractères pour %d dictés)", len(propre), len(texte))
            return None
        sortis, dictes = nombres(propre), nombres(texte)
        if not (dictes <= sortis <= dictes | nombres(" ".join(mots))):
            log.warning("dictée : texte remis au propre refusé (un nombre ajouté ou retiré)")
            return None
        return propre

    return remettre
