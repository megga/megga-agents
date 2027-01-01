"""Les accès nominatifs aux sites d'une agence (Greg, vocal du 06.12.2026) : un identifiant et un mot de passe par
personne, gérés par la gestion du site (gestion/personnes.mjs du dépôt des sites).

Ici, ce que le site signale (POST /site/acces, noyau/app.py) : une entrée, la veille de la fin d'un accès, trois mots
de passe refusés sur un identifiant qui existe. Le site n'envoie que l'identifiant de l'accès (les sites à part ne
connaissent pas les noms) : le nom se relit dans la gestion, au nom du compte du courtier, puis le courtier est prévenu
par WhatsApp. Les outils de l'agent pour gérer ces accès sont avec ceux des annonces (annonces.py), pour partager la
confirmation des actions sensibles et l'envoi des mots de passe hors du modèle.
"""

from __future__ import annotations

import asyncio
import contextlib
import datetime as dt
import json
import logging
import re
import time
from zoneinfo import ZoneInfo

from noyau.rappels import MOIS
from noyau.stockage import message as _message
from noyau.whatsapp import fenetre_ouverte

from .gestion import GestionErreur

log = logging.getLogger("megga")

EVENEMENTS = ("connexion", "veille", "echecs")
ID = re.compile(r"[0-9a-f]{12}")
SITE = re.compile(r"[a-z0-9-]{1,40}")
JOUR = 24 * 3600
# Les avis gardés hors des 24 heures se livrent ensemble, en un seul message (Conversations._rappels_differes).
GROUPE = "acces"
# Une personne qui se reconnecte sans cesse : un seul avis d'entrée par accès et par site dans ces dix minutes.
CONNEXION_SILENCE = 600
# Des mots de passe refusés : un avis par accès et par site dans l'heure.
ECHECS_SILENCE = 3600
# Par genre d'avis, par site et par heure, au plus ces avis seuls ; au-delà (quelqu'un qui devine des identifiants,
# prenom.nom, depuis plusieurs adresses, ou des avis forgés avec la clé du site), un seul avis groupé par genre, site et
# heure, qui dit combien, puis plus rien jusqu'à l'heure suivante.
HEURE = 3600
PAR_HEURE = {"connexion": 10, "veille": 10, "echecs": 3}
SILENCES = {"connexion": CONNEXION_SILENCE, "veille": JOUR, "echecs": ECHECS_SILENCE}
# Les avis qui proposent une action (prolonger, révoquer) : gardés avant les entrées, au Contexte comme hors des 24 heures.
A_SUIVRE = ("veille", "echecs")
# Hors des 24 heures, au plus ces avis gardés pour le courtier : les entrées les plus anciennes s'en vont d'abord.
GARDES_MAX = 20
# Toutes les heures, la liste des accès lue dans la gestion : elle y lance l'avis de la veille (veillerEcheances du site),
# qui sinon ne part qu'à la visite d'un site.
VEILLE_PERIODE = 3600
# Un accès éphémère dure au plus cinq ans (ECHEANCE_MAX de gestion/personnes.mjs) : au-delà, il est permanent.
ECHEANCE_MAX = 5 * 365 * 24 * 3600
# Les mots de passe refusés par la gestion (COURANTS de gestion/personnes.mjs), comparés en minuscules, sans ponctuation.
COURANTS = frozenset({
    "123456789012", "1234567890123", "12345678901234", "123456789123", "098765432109", "111111111111", "000000000000",
    "123123123123", "121212121212", "112233445566", "1q2w3e4r5t6y", "1qaz2wsx3edc", "qwertyuiop12", "qwertyuiop123",
    "qwerty123456", "qwertyqwerty", "azertyuiop12", "azertyuiop123", "azerty123456", "azertyazerty", "abcdefghijkl",
    "abc123456789", "abcd12345678", "password1234", "password12345", "password123456", "passwordpassword", "passw0rd1234",
    "motdepasse12", "motdepasse123", "motdepasse1234", "motdepasse2025", "motdepasse2026", "motdepasse2027",
    "iloveyou1234", "welcome12345", "bienvenue123", "bienvenue1234", "changeme1234", "letmein12345", "administrator",
    "admin1234567", "admin12345678", "adminadmin12", "fourseasons1", "fourseasons12", "fourseasons123",
    "fourseasonsproperties", "fourseasonsgroup", "geneve123456", "marbella1234", "dubai1234567", "megga1234567",
})


def erreur_mot_de_passe(m: str) -> str | None:
    """Ce que la gestion refuserait d'un mot de passe dicté (erreurMotDePasseAcces de personnes.mjs), ou None."""
    if not isinstance(m, str) or len(m.strip()) < 12:
        return "mot de passe : 12 caractères au moins"
    if len(m) > 128:
        return "mot de passe : 128 caractères au plus"
    nu = re.sub(r"[^a-z0-9]", "", m.lower())
    if nu in COURANTS or len(set(nu)) < 4:
        return "mot de passe : trop courant, propose-en un autre"
    return None


MASQUE = "[masqué]"
RUNS_MASQUES = 20  # les derniers tours d'Agno de la personne où un mot de passe dicté est cherché
# Les tours où un mot de passe a été dicté à creer_acces (leur identifiant et l'heure, jamais le mot de passe) : leur
# message reçu se masque en entier dès que le tour est rangé (un vocal transcrit « Voile Rive Ambre 48 » pour l'argument
# « Voile-Rive-Ambre-48 » échappe à la chaîne exacte). Gardés un jour au plus.
DICTES = "mdp_dictes"
OUTILS_MDP = ("creer_acces",)  # les outils dont l'argument « mot_de_passe » se masque


def variantes(mdp: str) -> tuple[str, ...]:
    """Le mot de passe tel quel, et tel qu'écrit dans un JSON (guillemet, barre oblique inverse, accents échappés ou non)."""
    return tuple(x for x in dict.fromkeys((mdp, json.dumps(mdp)[1:-1], json.dumps(mdp, ensure_ascii=False)[1:-1])) if x)


def _remplacer(valeur, chaines: tuple[str, ...]):
    if isinstance(valeur, str):
        for c in chaines:
            valeur = valeur.replace(c, MASQUE)
        return valeur
    if isinstance(valeur, list):
        return [_remplacer(v, chaines) for v in valeur]
    if isinstance(valeur, dict):
        return {k: _remplacer(v, chaines) for k, v in valeur.items()}
    return valeur


def _sans_argument(arguments):
    """Les arguments d'un appel d'outil (dict, ou JSON en texte), sans la valeur de « mot_de_passe »."""
    if isinstance(arguments, dict):
        return {k: (MASQUE if k == "mot_de_passe" and v else v) for k, v in arguments.items()}
    if isinstance(arguments, str):
        try:
            lus = json.loads(arguments)
        except ValueError:
            return arguments
        return json.dumps(_sans_argument(lus), ensure_ascii=False) if isinstance(lus, dict) else arguments
    return arguments


def _masquer_tour(donnees: dict) -> tuple[dict, list[str]]:
    """Un tour d'Agno où un mot de passe a été dicté : le message reçu remplacé en entier par MASQUE (lu seulement par le
    modèle, dans son historique), et l'argument « mot_de_passe » des outils. Rend le tour, et le texte reçu d'origine."""
    d = json.loads(json.dumps(donnees))
    recus = []
    entree = d.get("input")
    if isinstance(entree, dict) and entree.get("input_content"):
        if isinstance(entree["input_content"], str):
            recus.append(entree["input_content"])
        entree["input_content"] = MASQUE
    for m in d.get("messages") or []:
        if not isinstance(m, dict):
            continue
        if m.get("role") == "user" and m.get("content"):
            if isinstance(m["content"], str) and not recus:
                recus.append(m["content"])
            m["content"] = MASQUE
        for appel in m.get("tool_calls") or []:
            f = (appel or {}).get("function") or {}
            if f.get("name") in OUTILS_MDP:
                f["arguments"] = _sans_argument(f.get("arguments"))
    for outil in d.get("tools") or []:
        if isinstance(outil, dict) and outil.get("tool_name") in OUTILS_MDP:
            outil["tool_args"] = _sans_argument(outil.get("tool_args"))
    return d, recus


def _base(s):
    c = s.conversations
    agents = [getattr(c, "agent", None), *(getattr(c, "agents", None) or {}).values()]
    return next((a.db for a in agents if getattr(a, "db", None) is not None and hasattr(a.db, "get_runs")), None)


def _masquer(s, personne: str, mdp: str | None = None) -> tuple[int, int]:
    """Le mot de passe dicté (s'il est donné), remplacé par MASQUE dans le fil (relu par la console) et dans les derniers
    tours d'Agno de la personne ; et le message reçu des tours notés dans DICTES, masqué en entier dans les deux, une
    fois ces tours rangés. Rend (messages du fil, tours) touchés."""
    c = s.conversations
    fil = getattr(c, "fil", None)
    maintenant = time.time()
    notes = s.etats.lire(personne, DICTES) or []
    dictes = [x for x in notes if isinstance(x, dict) and x.get("tour") and maintenant - float(x.get("quand") or 0) < JOUR]
    if not mdp and not dictes:
        return 0, 0
    n_fil = 0
    if mdp and fil is not None and hasattr(fil, "masquer"):
        n_fil += fil.masquer(personne, mdp, MASQUE)
    db = _base(s)
    lignes = []
    if db is not None:
        lignes, _ = db.get_runs(user_id=personne, sort_by="created_at", sort_order="desc", limit=RUNS_MASQUES, deserialize=False)
    tours = {d["tour"] for d in dictes}
    ranges, recus, n_tours = set(), [], 0
    for l in lignes:
        donnees = l.get("run_data")
        if not isinstance(donnees, dict):
            continue
        neuves = donnees
        if l.get("run_id") in tours:
            neuves, textes = _masquer_tour(neuves)
            ranges.add(l["run_id"])
            recus += textes
        if mdp:
            neuves = _remplacer(neuves, variantes(mdp))
        if neuves != donnees:
            db.upsert_run(neuves, session_id=l["session_id"], user_id=l.get("user_id"))
            n_tours += 1
    if recus and fil is not None and hasattr(fil, "masquer_recus"):
        depuis = min(float(d["quand"]) for d in dictes if d["tour"] in ranges) - 600
        n_fil += fil.masquer_recus(personne, recus, depuis, MASQUE)
    if ranges or len(dictes) != len(notes):
        s.etats.ecrire(personne, DICTES, [d for d in dictes if d["tour"] not in ranges])
    return n_fil, n_tours


def noter_dicte(s, personne: str, tour: str) -> None:
    """Un mot de passe dicté à creer_acces dans ce tour : son message reçu se masquera en entier une fois le tour rangé."""
    if not tour:
        return
    notes = [x for x in s.etats.lire(personne, DICTES) or [] if isinstance(x, dict) and x.get("tour") != tour]
    s.etats.ecrire(personne, DICTES, [*notes, {"tour": tour, "quand": time.time()}][-RUNS_MASQUES:])


def masquer_maintenant(s, personne: str, mdp: str | None = None) -> None:
    """masquer_mot_de_passe, sans attendre (pour preparer, qui n'est pas asynchrone)."""
    if getattr(s, "conversations", None) is None:
        return
    try:
        _masquer(s, personne, mdp)
    except Exception as e:
        log.error("mot de passe dicté non masqué : %s", type(e).__name__)


async def masquer_mot_de_passe(s, personne: str, mdp: str | None = None) -> None:
    """Un mot de passe dicté qui n'a plus à être lu (l'accès créé, le oui en échec, une dictée refusée ou abandonnée, ou
    l'action échue) : masqué dans le fil et dans l'historique d'Agno, avec le message entier des tours où il a été dicté.
    Sans mot de passe : seulement ces messages. Jamais d'échec visible, jamais le mot de passe dans le journal."""
    if getattr(s, "conversations", None) is None:
        return
    try:
        await asyncio.to_thread(_masquer, s, personne, mdp)
    except Exception as e:
        log.error("mot de passe dicté non masqué : %s", type(e).__name__)


def lire_avis(corps) -> dict | None:
    """Un avis du site, bien formé : {evenement, id, site, t, echeance?, echecs?}, ou None."""
    if not isinstance(corps, dict):
        return None
    evenement, ident, site = corps.get("evenement"), corps.get("id"), corps.get("site")
    if evenement not in EVENEMENTS or not isinstance(ident, str) or not ID.fullmatch(ident):
        return None
    if not isinstance(site, str) or not SITE.fullmatch(site):
        return None
    maintenant = time.time()
    t = corps.get("t")
    t = t if isinstance(t, int) and not isinstance(t, bool) and abs(t - maintenant) < 7 * JOUR else int(maintenant)
    avis = {"evenement": evenement, "id": ident, "site": site, "t": t}
    if evenement == "veille":
        e = corps.get("echeance")
        if not isinstance(e, int) or isinstance(e, bool) or not t < e < t + 2 * JOUR:
            return None
        avis["echeance"] = e
    if evenement == "echecs":
        n = corps.get("echecs")
        avis["echecs"] = n if isinstance(n, int) and not isinstance(n, bool) and 0 < n < 1000 else 3
    return avis


def quand(t: float, fuseau: str) -> str:
    """« le 8 décembre à 9 h 00 », à l'heure du client : un avis gardé hors des 24 heures se lit plus tard, et une heure
    relative (« demain à 9 h 00 ») serait fausse à sa livraison."""
    d = dt.datetime.fromtimestamp(t, ZoneInfo(fuseau))
    return f"le {d.day}{'er' if d.day == 1 else ''} {MOIS[d.month - 1]} à {d.hour} h {d.minute:02d}"


def date_longue(t: float, fuseau: str) -> str:
    """« 6 décembre 2026, 14 h 05 » : pour une variable de modèle, lue plus tard."""
    d = dt.datetime.fromtimestamp(t, ZoneInfo(fuseau))
    return f"{d.day}{'er' if d.day == 1 else ''} {MOIS[d.month - 1]} {d.year}, {d.hour} h {d.minute:02d}"


def adresses(reglage) -> dict[str, str]:
    """Les sites de l'agence, par nom (celui que la gestion des accès emploie : geneve, marbella, dubai) : leur adresse."""
    return {**(getattr(reglage, "sites", {}) or {}), **(getattr(reglage, "principal", {}) or {})}


def nom_du_site(reglage, site: str) -> str:
    """Un site tel qu'on le dit au courtier : son adresse sans « https:// » (fspmarbella.com), sinon son nom."""
    return (adresses(reglage).get(site) or site).removeprefix("https://")


INCONNU: dict = {}  # un accès que la gestion, lisible, ne connaît pas (Acces.personne)


class AvisIllisible(Exception):
    """Un avis mal formé : 400."""


class SansCourtier(Exception):
    """Aucun gestionnaire réglé, personne à prévenir : 503."""


class AvisNonParti(RuntimeError):
    """L'avis n'a pu ni partir ni attendre : 502."""


class Acces:
    """Les avis du site sur ses accès nominatifs, au courtier (celui de la vitrine, comme les visiteurs : Reseau.courtier).
    `langue` : celle des modèles Meta (« acces_<langue> » d'abord) ; vide, celle de l'agent (Config.langue)."""

    def __init__(self, s, reseau, langue: str = ""):
        self.s = s
        self.reseau = reseau
        self.langue = langue

    async def personne(self, compte: str, ident: str) -> dict | None:
        """L'accès tel que la gestion le montre (nom, identifiant, sites, échéance) ; None si elle ne le rend pas (panne) ;
        INCONNU si elle répond sans lui."""
        try:
            r = await self.s.gestion.appel(compte, "GET", "/personnes")
        except GestionErreur as e:
            log.warning("accès %s : nom illisible dans la gestion (%s)", ident, _message(e))
            return None
        return next((p for p in r.get("personnes") or [] if isinstance(p, dict) and p.get("id") == ident), INCONNU)

    def texte(self, avis: dict, p: dict | None) -> tuple[str, list[str]]:
        """Le message au courtier, et les variables du modèle « acces » : l'objet, le site, quand."""
        from .visiteurs import donnee  # ici : visiteurs importe annonces, qui importe ce module

        s = self.s
        reglage = s.gestion.reglage
        # Le nom vient de la gestion, mais il a été tapé par quelqu'un : une donnée, sur une ligne, comme celui d'un visiteur.
        nom = donnee((p or {}).get("nom") or "", 80)
        site = nom_du_site(reglage, avis["site"])
        if avis["evenement"] == "connexion":
            texte = (f"{nom} vient d'entrer sur {site} {quand(avis['t'], s.fuseau)}." if nom
                     else f"Quelqu'un vient d'entrer sur {site} {quand(avis['t'], s.fuseau)}, avec un accès dont la gestion ne rend pas le nom.")
            return texte, [f"connexion de {nom}" if nom else "connexion d'un accès", site, date_longue(avis["t"], s.fuseau)]
        if avis["evenement"] == "veille":
            # Le site envoie toujours le même nom de site pour la veille (geneve) : sans l'accès relu, aucun site n'est nommé.
            sites = ", ".join(nom_du_site(reglage, x) for x in (p or {}).get("sites") or [])
            de = f"de {nom}" if nom else "d'une personne (nom illisible)"
            texte = f"L'accès {de}{f' à {sites}' if sites else ''} se termine {quand(avis['echeance'], s.fuseau)}. Je peux le prolonger si tu veux."
            return texte, [f"fin de l'accès {de}", sites or "un des sites", date_longue(avis["echeance"], s.fuseau)]
        de = f"de {nom}" if nom else "d'un accès (nom illisible)"
        texte = (f"{avis['echecs']} mots de passe refusés pour l'identifiant {de} sur {site}, le dernier {quand(avis['t'], s.fuseau)}. "
                 "Je peux révoquer cet accès si tu veux.")
        return texte, [f"{avis['echecs']} mots de passe refusés pour l'identifiant {de}", site, date_longue(avis["t"], s.fuseau)]

    def texte_groupe(self, avis: dict, n: int) -> tuple[str, list[str]]:
        """L'avis groupé d'un genre sur un site, au-delà de PAR_HEURE dans l'heure."""
        s = self.s
        site = nom_du_site(s.gestion.reglage, avis["site"])
        if avis["evenement"] == "connexion":
            return (f"{n} entrées sur {site} depuis une heure, la dernière {quand(avis['t'], s.fuseau)}.",
                    [f"{n} entrées", site, date_longue(avis["t"], s.fuseau)])
        if avis["evenement"] == "veille":
            # Le site envoie toujours le même nom de site pour la veille : aucun n'est nommé.
            return (f"{n} accès se terminent dans les deux jours. Je peux te les lister si tu veux.",
                    [f"fin de {n} accès", "les sites", date_longue(avis["echeance"], s.fuseau)])
        texte = f"{n} identifiants avec des mots de passe refusés sur {site} depuis une heure, le dernier {quand(avis['t'], s.fuseau)}."
        return texte, [f"mots de passe refusés pour {n} identifiants", site, date_longue(avis["t"], s.fuseau)]

    @staticmethod
    def decider(a: dict, vus: list) -> tuple[str, list[str], int] | None:
        """Ce que devient un avis d'après ceux déjà passés : None s'il est déjà passé ; sinon (genre, clés à noter, n),
        genre « seul » (l'avis, avec le nom), « groupe » (n avis de ce genre sur le site dans l'heure) ou « muet » (noté,
        rien ne part). Les clés ne portent pas l'heure envoyée par le site : un même avis renvoyé, ou un peu plus tard,
        reste le même ; elles finissent par le site, pour compter par site."""
        maintenant = time.time()
        ev, site = a["evenement"], a["site"]

        def recent(cle: str, garde: float) -> bool:
            return any(x[0] == cle and maintenant - x[1] < garde for x in vus)

        milieu = f"{a['id']}|{a['echeance']}" if ev == "veille" else a["id"]
        cle, muet, groupe = f"{ev}|{milieu}|{site}", f"{ev}-muet|{milieu}|{site}", f"{ev}-groupe|{site}"
        garde = SILENCES[ev]
        if recent(cle, garde) or recent(muet, garde) or recent(f"inconnu|{cle}", garde):
            return None
        heure = [x[0] for x in vus if maintenant - x[1] < HEURE and x[0].endswith(f"|{site}")]
        envoyes = sum(1 for k in heure if k.startswith(f"{ev}|"))
        if envoyes < PAR_HEURE[ev]:
            return "seul", [cle], 0
        if recent(groupe, HEURE):
            return "muet", [muet], 0
        return "groupe", [groupe, muet], envoyes + sum(1 for k in heure if k.startswith(f"{ev}-muet|")) + 1

    async def avis(self, corps) -> int:
        """Un avis du site : au courtier, avec le nom relu dans la gestion. Rend 1 s'il part (ou attend), 0 s'il était
        déjà passé (le site qui réessaie, une entrée de plus dans les dix minutes) ou s'il se tait (des mots de passe
        refusés au-delà de l'avis groupé de l'heure, Acces.decider). AvisIllisible s'il est mal formé,
        SansCourtier sans personne à prévenir, AvisNonParti si l'envoi échoue (rien n'est noté : renvoyé, il repartira)."""
        a = lire_avis(corps)
        if a is None:
            raise AvisIllisible("avis illisible : evenement (connexion, veille, echecs), id, site")
        s = self.s
        try:
            numero, compte = await self.reseau.courtier()
        except ValueError as e:  # aucun gestionnaire réglé
            raise SansCourtier(str(e)) from e
        # Hors du verrou : ce qui est déjà passé s'arrête là, et le nom se relit dans la gestion (jusqu'à 60 s) sans
        # retenir les tours du courtier.
        decision = self.decider(a, await self.vus())
        if decision is None:
            return 0
        lu = decision[0] == "seul"
        p = await self.personne(compte, a["id"]) if lu else None
        # Sous le verrou des tours du courtier : deux avis simultanés ne lisent pas le même état (un seul modèle payant,
        # un seul avis), et aucun ne part au milieu d'une réponse de l'agent.
        async with self.verrou(numero):
            vus = await self.vus()
            decision = self.decider(a, vus)
            if decision is None:
                return 0
            genre, cles, n = decision
            if genre == "seul" and not lu:  # une entrée de l'heure échue entre les deux lectures : rare, relu ici
                p = await self.personne(compte, a["id"])
            if genre == "seul" and p is INCONNU:
                # Un accès que la gestion ne connaît pas (un avis forgé, ou un accès supprimé entre-temps) : rien au
                # courtier, une ligne au journal, et le même avis renvoyé ne relit pas la gestion.
                log.warning("avis d'accès %s sur %s : accès inconnu de la gestion, rien n'est envoyé", a["evenement"], a["site"])
                genre, cles = "muet", [f"inconnu|{c}" for c in cles]
            if genre != "muet":
                texte, variables = self.texte(a, p) if genre == "seul" else self.texte_groupe(a, n)
                try:
                    await self.envoyer(numero, texte, variables, a["evenement"] in A_SUIVRE)
                except Exception as e:
                    raise AvisNonParti(type(e).__name__) from e
            # Parti (ou gardé) : plus jamais d'erreur à rendre au site, qui le renverrait en double.
            try:
                maintenant = time.time()
                await asyncio.to_thread(s.etats.ecrire, "_site", "acces_vus", [*vus, *([c, maintenant] for c in cles)][-500:])
            except Exception as e:
                log.error("avis d'accès parti, mais non noté : %s", type(e).__name__)
        return 0 if genre == "muet" else 1

    def verrou(self, numero: str):
        c = self.s.conversations
        a_son_tour = getattr(c, "_a_son_tour", None) if c is not None else None
        return a_son_tour(numero) if a_son_tour is not None else contextlib.nullcontext()

    async def vus(self) -> list:
        """Les avis déjà passés ces dernières 24 heures : [clé, heure]."""
        lus = await asyncio.to_thread(self.s.etats.lire, "_site", "acces_vus") or []
        return [x for x in lus if isinstance(x, list) and len(x) == 2 and time.time() - x[1] < JOUR]

    async def echeance(self, maintenant: float) -> float | None:
        """Toutes les heures (Conversations.echeances), la liste des accès lue dans la gestion, au nom du courtier : la
        gestion y lance l'avis de la veille des accès qui finissent. Rien sans gestion réglée."""
        s = self.s
        if getattr(s, "gestion", None) is None or not getattr(s.gestion.reglage, "url", None):
            return None
        prochain = await asyncio.to_thread(s.etats.lire, "_site", "acces_veille")
        # Toute date future écrite ici tient : l'heure suivante, ou le lendemain après un 404.
        if isinstance(prochain, (int, float)) and prochain > maintenant:
            return prochain
        suivant = maintenant + VEILLE_PERIODE
        await asyncio.to_thread(s.etats.ecrire, "_site", "acces_veille", suivant)
        try:
            _, compte = await self.reseau.courtier()
            await s.gestion.appel(compte, "GET", "/personnes")
        except GestionErreur as e:
            if e.statut == 404:  # une gestion sans accès nominatifs : plus rien à lire avant un jour
                suivant = maintenant + JOUR
                await asyncio.to_thread(s.etats.ecrire, "_site", "acces_veille", suivant)
            else:
                log.warning("veille des accès : gestion illisible (%s)", _message(e))
        except ValueError:  # aucun gestionnaire réglé
            return None
        return suivant

    def langue_modele(self) -> str:
        """« acces_<langue> » se cherche d'abord : la langue donnée, sinon celle de l'agent (Config.langue), dans laquelle il
        écrit au courtier."""
        return self.langue or getattr(getattr(self.s.conversations, "conf", None), "langue", "") or ""

    async def borner(self, numero: str) -> None:
        """Avant d'en garder un de plus hors des 24 heures : au plus GARDES_MAX avis d'accès attendent le courtier, les plus
        anciennes entrées s'en vont d'abord. À appeler sous self.verrou(numero)."""
        differes = getattr(self.s.conversations, "differes", None)
        if differes is None:
            return
        lignes = await asyncio.to_thread(differes.a_envoyer, numero)
        siens = [l for l in lignes if l["messages"] and all(m.get("groupe") == GROUPE for m in l["messages"])]
        # Les entrées les plus anciennes d'abord, puis seulement les avis à suivre (veille, échecs) les plus anciens.
        siens.sort(key=lambda l: (any(m.get("a_suivre") for m in l["messages"]), l["quand"]))
        for l in siens[:max(0, len(siens) - GARDES_MAX + 1)]:
            await asyncio.to_thread(differes.retirer, l["ligne"])

    async def envoyer(self, numero: str, texte: str, variables: list[str], a_suivre: bool = False) -> str:
        """Dans les 24 heures, l'avis part. Au-delà, il attend le prochain message du courtier, avec les autres avis
        gardés (livrés ensemble, en un message) ; le modèle Meta « acces » annonce le premier, et aucun autre ne part tant
        que le courtier n'a pas répondu. À appeler sous self.verrou(numero)."""
        c = self.s.conversations
        # « a_suivre » : un avis qui propose une action, gardé avant les entrées (ici et dans le Contexte, noyau/envois.py).
        messages = [{"texte": texte, "groupe": GROUPE, **({"a_suivre": True} if a_suivre else {})}]
        if c is not None and getattr(c, "differes", None) is not None and getattr(c, "contacts", None) is not None:
            dernier = await asyncio.to_thread(c.contacts.dernier, numero)
            annonce = await asyncio.to_thread(self.s.etats.lire, numero, "acces_annonce")
            if not fenetre_ouverte(dernier):
                await self.borner(numero)  # il sera gardé, ici ou par envoyer_de_soi_meme
                if annonce and (dernier is None or float(annonce) > dernier):
                    await asyncio.to_thread(c.differes.garder, numero, messages)
                    return "attente"
        etat = await self.reseau.ecrire(numero, messages, "acces", variables, langue=self.langue_modele())
        if etat == "modele":
            try:
                await asyncio.to_thread(self.s.etats.ecrire, numero, "acces_annonce", time.time())
            except Exception as e:
                log.error("modèle « acces » parti, mais non noté : %s", type(e).__name__)
        return etat
