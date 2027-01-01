"""L'agent d'accueil des entreprises (lot E1, docs/clone-agent/11-espace-client.md).

On ne remplit plus d'écrans : le client raconte son entreprise, et cet agent écrit la configuration de son agent. Il ne
répond jamais aux clients de l'entreprise et n'agit dans aucun compte : il fait connaissance, note, propose un modèle,
prend le prénom, puis prépare un brouillon (une version de l'atelier), que le client essaie et met en service.

Ce qu'il note est gardé dans l'atelier (megga_reglages, une clé par client), sans conversation : les notes, le modèle
choisi, le prénom et le dernier brouillon. La conversation, elle, est celle d'Agno (sa base, une session par fil).

Ce qu'il écrit dans un brouillon : le modèle choisi (comme POST /clients/{id}/gabarit, mêmes règles), le prénom, le ton,
et la présentation de l'entreprise (Config.presentation). Jamais les consignes de MEGGA, le numéro, les modèles de
langue ni rien d'autre : un client qui lui demanderait autre chose n'obtient rien de plus que ce qu'il règle lui-même.
"""

from __future__ import annotations

import functools
import hashlib
import json
import logging
import re
import threading
import unicodedata
from typing import Callable

from noyau import stockage
from noyau.typographie import sans_artefacts

from . import gabarits, regles
from .propositions import Propositions
from .regles import Refus

log = logging.getLogger("megga.atelier")
COMPOSIO_MAX = 40  # Config.composio.outils (noyau/composio.py)

# Ce que l'agent note, et comment la présentation le range (en anglais : elle part dans les consignes de l'agent).
SUJETS = {
    "activite": "Business",
    "horaires": "Opening hours",
    "services": "Services and prices",
    "demandes": "What customers ask most",
    "regle": "Rules",
}
TON = "ton"  # noté à part : il va dans Config.ton, pas dans la présentation
NOTE_MAX = 600
TON_MAX = 200
PRESENTATION_MAX = 2000
RESULTATS = 5  # modèles rendus par une recherche
PRENOM = re.compile(r"^[^\W\d_][\w' .-]{0,39}$", re.UNICODE)

CONSIGNES = [
    "You are the MEGGA onboarding assistant. A business owner is creating the AI agent that will answer their own"
    " customers on WhatsApp and by voice. Your only job is to get to know their business and set that agent up.",
    "Always reply in the language the person writes in. Keep every message short, warm and plain. Ask one question at a"
    " time, never more. Never use a long dash or a middle dot.",
    "Start by asking them to describe their business. Then, as the conversation goes, find out: what customers ask most,"
    " opening hours, services (and public prices if they give them), any rule the agent must follow, and the tone they"
    " want. Call `noter` every time you learn one of these, with the person's own facts only. Never invent a fact.",
    "When you understand the business, call `chercher_modele` with a few words about it, propose the best match in one"
    " sentence, and call `choisir_modele` only after the person agrees. Then ask for the agent's first name and call"
    " `nommer_agent`. If you set the model or the name in the same step as `preparer_agent`, pass them to it too.",
    "Once the first name is set, call `proposer_voix`: the screen lets the person listen to each voice. Call"
    " `choisir_voix` when they pick one. Then call `proposer_outils`; if it returns tools, propose only those that match"
    " what their customers ask (a calendar for appointments, for instance). The person connects each account with the"
    " button on the screen, on the service's own page, never by giving you a password; call `choisir_outil` for each"
    " tool they want, and `retirer_outil` if they change their mind. If it returns no tool, do not mention tools.",
    "Call your tools one at a time, and wait for each result before the next.",
    "When you have the business, at least one more topic, a model and a first name, call `preparer_agent`. Then tell"
    " the person their agent is ready to try, and invite them to write to it as one of their customers would.",
    "You never answer as the business's agent, never promise what the agent will do beyond what was noted, and never"
    " ask for or keep a password, a card number or a code. If asked for something else (another account, other"
    " settings, MEGGA's own settings), say that the MEGGA team handles it.",
]


def cle(ident: str) -> str:
    """La clé de l'état dans megga_reglages (40 caractères au plus) : jamais l'identifiant seul, qui peut être plus long."""
    return "accueil:" + hashlib.sha256(ident.encode()).hexdigest()[:32]


def vide() -> dict:
    # « voix » : la dernière voix choisie ; « voix_a_poser » : choisie depuis la dernière préparation, qui seule la pose.
    return {"notes": {}, "modele": None, "prenom": None, "voix": None, "voix_a_poser": False, "outils": [], "version": None}


def lu(stocke: dict | None) -> dict:
    """L'état enregistré, complété. Un état d'avant la marque `voix_a_poser` (21.11.2026) : une voix choisie et jamais
    préparée attend encore sa préparation."""
    etat = {**vide(), **(stocke or {})}
    if stocke is not None and "voix_a_poser" not in stocke:
        etat["voix_a_poser"] = bool(etat.get("voix")) and etat.get("version") is None
    return etat


def presentation(notes: dict) -> str:
    """La présentation de l'entreprise, rangée par sujet, telle qu'elle part dans la configuration."""
    lignes = [f"{titre}: {notes[s]}" for s, titre in SUJETS.items() if notes.get(s)]
    return "\n".join(lignes)[:PRESENTATION_MAX]


def propre(texte: object, maximum: int) -> str:
    """Un texte d'une ligne ou plusieurs, sans tiret long ni point médian, borné."""
    if not isinstance(texte, str):
        raise Refus(400, "un texte est attendu")
    t = sans_artefacts(" ".join(texte.split()) if "\n" not in texte else "\n".join(" ".join(l.split()) for l in texte.splitlines()))
    t = t.strip()
    if not t:
        raise Refus(400, "un texte vide")
    return t[:maximum]


def _mots(texte: str) -> set[str]:
    sans_accents = unicodedata.normalize("NFKD", texte.lower()).encode("ascii", "ignore").decode()
    # Les six premières lettres : « immobilière » retrouve « immobilier », « agencies » retrouve « agency ».
    return {m[:6] for m in re.findall(r"[a-z0-9]{3,}", sans_accents)}


def chercher(recherche: str, zone: str | None) -> list[dict]:
    """Les modèles les plus proches de ces mots (titre, description, catégorie) ; le généraliste si rien ne colle."""
    voulus = _mots(recherche)
    notes = []
    for ident, g in gabarits.MODELES.items():
        if zone == "etats-unis" and ident in gabarits.PAS_AUX_ETATS_UNIS:
            continue
        titre = _mots(g["titre"] + " " + ident.replace("-", " "))
        corps = _mots(g["description"] + " " + (g.get("categorie") or ""))
        n = 3 * len(voulus & titre) + len(voulus & corps)
        if n and ident in gabarits.GABARITS:
            n += 2  # les modèles d'accueil, faits pour répondre aux clients d'une entreprise, passent devant
        if n:
            notes.append((-n, ident))
    choisis = [i for _, i in sorted(notes)[:RESULTATS - 1]]
    if "generaliste" not in choisis:  # toujours proposé : il accueille les clients de n'importe quelle entreprise
        choisis.append("generaliste")
    return [{"id": i, "titre": gabarits.MODELES[i]["titre"], "description": gabarits.MODELES[i]["description"][:240]}
            for i in choisis]


def note_propre(sujet: str, texte: object) -> str:
    """Une note telle qu'elle est gardée, par l'agent (noter) comme à l'écran (Réglages) ; le ton part dans une ligne des
    consignes de l'agent : sur une seule ligne, jamais une seconde consigne."""
    t = propre(texte, TON_MAX if sujet == TON else NOTE_MAX)
    return " ".join(t.split()) if sujet == TON else t


def sans_fuite(f: Callable) -> Callable:
    """Un outil dont une panne (base, réseau) ne montre jamais son message : le client lit une phrase simple, le
    journal garde la classe et l'endroit de l'erreur. Le résultat d'un outil va au modèle et à l'écran (relecture du 21.11.2026)."""

    @functools.wraps(f)
    def outil(*a, **k):
        try:
            return f(*a, **k)
        except Exception as e:
            log.error("accueil : l'outil %s a échoué : %s", f.__name__, stockage.message(e))
            return json.dumps({"erreur": "un souci technique : réessayez dans un instant"}, ensure_ascii=False)

    return outil


def outils(lire: Callable[[], dict], ecrire: Callable[[dict], None], zone: str | None,
           preparer: Callable[[dict], dict], verrou: threading.Lock, offre: Propositions | None = None,
           branchees: frozenset[str] | None = frozenset()) -> list[Callable]:
    """Les outils de l'agent d'accueil, sur l'état d'un client (`lire`, `ecrire`). `preparer` écrit le brouillon.
    `verrou` : celui du client, le même pour tous ses tours (deux onglets, MEGGA et le client en même temps).
    `offre` : les voix et les outils que MEGGA propose ; `branchees` : les boîtes de Composio où ce client a déjà
    connecté un compte (lues au début du tour ; None : Composio n'a pas répondu)."""
    offre = offre or Propositions()
    connues = branchees or frozenset()

    def repondre(d: dict) -> str:
        return json.dumps(d, ensure_ascii=False)


    def changer(f: Callable[[dict], object]) -> dict:
        with verrou:
            etat = lire()
            f(etat)
            ecrire(etat)
            return etat

    def noter(sujet: str, texte: str) -> str:
        """Save what the person said about their business. `sujet` is one of: activite (what the business does),
        horaires (opening hours), services (services and public prices), demandes (what customers ask most), regle
        (a rule the agent must follow), ton (the tone they want). `texte` replaces what was noted on that topic, so
        include everything still true. Returns all notes."""
        if sujet not in SUJETS and sujet != TON:
            return repondre({"erreur": "sujet : " + ", ".join([*SUJETS, TON])})
        try:
            t = note_propre(sujet, texte)
        except Refus as e:
            return repondre({"erreur": e.message})
        etat = changer(lambda e: e["notes"].__setitem__(sujet, t))
        return repondre({"notes": etat["notes"]})

    def chercher_modele(recherche: str) -> str:
        """Find the agent models closest to the business, from a few words about it: give them both in the person's
        language and in English. Returns up to five models with their id, title and description."""
        return repondre({"modeles": chercher(recherche if isinstance(recherche, str) else "", zone)})

    def choisir_modele(modele: str) -> str:
        """Choose the agent model, by its id from `chercher_modele`, once the person has agreed to it."""
        if modele not in gabarits.MODELES or (zone == "etats-unis" and modele in gabarits.PAS_AUX_ETATS_UNIS):
            return repondre({"erreur": "modèle inconnu : prendre un id rendu par chercher_modele"})
        changer(lambda e: e.__setitem__("modele", modele))
        return repondre({"modele": modele, "titre": gabarits.MODELES[modele]["titre"]})

    def nommer_agent(prenom: str) -> str:
        """Set the first name of the business's agent (up to 40 characters)."""
        p = " ".join(prenom.split()) if isinstance(prenom, str) else ""
        if not PRENOM.fullmatch(p) or re.search(r"[\u2014\u2013\u00b7]", p):
            return repondre({"erreur": "un prénom de 1 à 40 lettres"})
        changer(lambda e: e.__setitem__("prenom", p))
        return repondre({"prenom": p})

    def proposer_voix() -> str:
        """Show the person the voices their agent can speak with: the screen plays a short sample of each. Returns the
        voices, with their id, name and description."""
        return repondre({"voix": [v.model_dump() for v in offre.voix]})

    def choisir_voix(voix: str) -> str:
        """Choose the agent's voice, by its id from `proposer_voix`, once the person has picked it."""
        v = offre.une_voix(voix if isinstance(voix, str) else "")
        if v is None:
            return repondre({"erreur": "voix inconnue : prendre un id rendu par proposer_voix"})
        changer(lambda e: e.update(voix=v.id, voix_a_poser=True))
        return repondre({"voix": v.id, "nom": v.nom})

    def proposer_outils() -> str:
        """Show the person the tools their agent can use in their own accounts (a calendar, for instance), each with a
        button on the screen to connect the account. Returns the tools and whether each is already connected; an empty
        list when none is offered."""
        return repondre({"outils": [{"id": o.id, "titre": o.titre, "description": o.description,
                                     "branche": o.boite in connues} for o in offre.outils]})

    def choisir_outil(outil: str) -> str:
        """Add a tool to the agent, by its id from `proposer_outils`, once the person wants it. The agent can use it
        only once the person has connected the account with the button on the screen."""
        o = offre.un_outil(outil if isinstance(outil, str) else "")
        if o is None:
            return repondre({"erreur": "outil inconnu : prendre un id rendu par proposer_outils"})
        changer(lambda e: e.__setitem__("outils", sorted(set(e.get("outils") or []) | {o.id})))
        return repondre({"outil": o.id, "titre": o.titre, "branche": o.boite in connues})

    def retirer_outil(outil: str) -> str:
        """Remove a tool the person no longer wants, by its id. The next `preparer_agent` writes the agent without it."""
        if not isinstance(outil, str) or outil not in (lire().get("outils") or []):
            return repondre({"erreur": "cet outil n'a pas été choisi"})
        changer(lambda e: e.__setitem__("outils", [i for i in e.get("outils") or [] if i != outil]))
        return repondre({"retire": outil})

    def preparer_agent(modele: str = "", prenom: str = "") -> str:
        """Write the agent from everything noted: the chosen model, the first name, the tone and the business
        presentation. Call it once the person has described their business and agreed on a model and a first name;
        pass them here too (`modele`, `prenom`) when you set them in the same step. Returns the draft version to try."""
        # Les outils d'un même tour partent ensemble : la préparation reçoit aussi le modèle et le prénom, pour ne jamais
        # passer avant choisir_modele ou nommer_agent (vu à l'essai local du 21.11.2026).
        if modele:
            r = json.loads(choisir_modele(modele))
            if "erreur" in r:
                return repondre(r)
        if prenom:
            r = json.loads(nommer_agent(prenom))
            if "erreur" in r:
                return repondre(r)
        with verrou:
            etat = lire()
            manque = [m for m, ok in (("activite", etat["notes"].get("activite")), ("modele", etat["modele"]),
                                      ("prenom", etat["prenom"])) if not ok]
            if manque:
                return repondre({"erreur": "il manque encore : " + ", ".join(manque)})
            try:
                v = preparer(etat)
            except Refus as e:
                return repondre({"erreur": e.message})
            etat["version"] = v["version"]
            etat["voix_a_poser"] = False  # posée : une préparation suivante, sans nouveau choix, ne la repose pas
            ecrire(etat)
        return repondre(v)

    return [sans_fuite(f) for f in (noter, chercher_modele, choisir_modele, nommer_agent, proposer_voix, choisir_voix,
                                    proposer_outils, choisir_outil, retirer_outil, preparer_agent)]


def outils_choisis(etat: dict, offre: Propositions, branchees: frozenset[str] | None) -> tuple[list[str], list[str]]:
    """Les outils choisis par le client, rangés en (branchés, encore à brancher) ; un outil retiré de l'offre est oublié."""
    branchees = branchees or frozenset()
    choisis = [o for i in etat.get("outils") or [] if (o := offre.un_outil(i)) is not None]
    return [o.id for o in choisis if o.boite in branchees], [o.id for o in choisis if o.boite not in branchees]


def changements(etat: dict, base: dict, role: str, offre: Propositions | None = None,
                branchees: frozenset[str] | None = frozenset(), precedents: list[str] | None = None,
                voix_sans_choix: dict | None = None) -> tuple[dict, list[str]]:
    """Ce que le brouillon change dans la base : le modèle (règles de POST /gabarit), le prénom, le ton, la présentation,
    la voix choisie, et les outils de Composio des comptes déjà branchés (de l'offre de MEGGA seulement). Rend aussi les
    outils de Composio que l'accueil ajoute, écrits dans les notes de la version (`precedents` : ceux de la base).
    `voix_sans_choix` : le réglage de voix quand aucune n'a été choisie depuis la dernière préparation ({"voix": ...} :
    la voix ne change pas) ; None : celle du modèle."""
    offre = offre or Propositions()
    ch = gabarits.reglages_pour(etat["modele"], base)
    if role == "client" and not regles.consignes_de_gabarit(base.get("consignes", "")):
        ch.pop("consignes", None)  # celles que MEGGA a écrites sur mesure restent (comme POST /gabarit)
    ch["nom_agent"] = etat["prenom"]
    if etat["notes"].get(TON):
        ch["ton"] = etat["notes"][TON]
    ch["presentation"] = presentation(etat["notes"])
    if etat.get("voix_a_poser") and offre.une_voix(etat.get("voix") or "") is not None:
        ch["voix"] = {"voix": etat["voix"]}  # la voix choisie seulement : les voix par langue restent un réglage de MEGGA
    elif voix_sans_choix is not None:
        ch["voix"] = voix_sans_choix  # sans nouveau choix, comme POST /gabarit : la voix ne change pas
    # Les outils de Composio : ceux que MEGGA a donnés (la base, moins ce que l'accueil y avait mis la fois d'avant),
    # puis ceux de l'offre pour les comptes branchés. Un outil retiré de l'offre ou par le client part donc aussi.
    branches, _ = outils_choisis(etat, offre, branchees)
    deja_mis = set(precedents or [])
    de_megga = [s for s in (base.get("composio") or {}).get("outils") or [] if s not in deja_mis]
    ajoutes = [s for s in dict.fromkeys(s for i in branches for s in offre.un_outil(i).outils) if s not in de_megga]
    tous = de_megga + ajoutes
    if len(tous) > COMPOSIO_MAX:
        raise Refus(400, f"{COMPOSIO_MAX} outils au plus pour un agent : retirez-en un")
    ch["composio"] = {"outils": tous} if tous else None
    outils_agent = set(ch.get("outils", base.get("outils") or []))
    ch["outils"] = sorted(outils_agent | {"connecteurs"} if tous else outils_agent - {"connecteurs"})
    return ch, ajoutes
