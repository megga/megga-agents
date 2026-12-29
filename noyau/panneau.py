"""Le tour du panneau d'Alix de la gestion (POST /site/conversation, lot 2 du panneau, 18.12.2026).

Pendant ce tour seulement, TOUR porte {"tour": <32 hex venus de la gestion>, "personne", "compte", "refs": [chemins
appelés], "liste": [slugs montrés], "pieces", "messages", "etapes", "televerses", "ouvert"} (dans_le_tour). Gestion.appel et
Gestion.octets (packs/immobilier/gestion.py) y lisent l'identifiant et l'envoient en en-tête x-alix-tour ; la gestion marque
de ce tour les actions qu'elle écrit. Les chemins notés par Gestion.appel deviennent les cartes de la réponse.

Agno lance un outil asynchrone dans la tâche du tour (asyncio.gather) et un outil synchrone par asyncio.to_thread : les
deux copient le contexte, la ContextVar s'y lit, et le dict étant le même, ce qu'ils notent revient au tour. Une tâche mise en
arrière-plan par Conversations._lancer n'en hérite pas (elle peut finir après la réponse). Hors de ce tour (WhatsApp,
/api/messages), TOUR vaut None et rien ne change dans les requêtes à la gestion.

Lot 4 du panneau : l'Aiguillage enveloppe l'expéditeur WhatsApp. Pendant un tour ouvert, ce que les outils envoient à la
personne du tour (la fiche, les photos, les textes) est gardé dans le tour pour le panneau, au lieu de partir sur WhatsApp.
Une tâche lancée pendant le tour (asyncio.create_task copie le contexte) voit le même dict après la fermeture : `ouvert`
y est alors faux, et ce qu'elle envoie part comme aujourd'hui. Les étapes d'une fiche (etape) s'y écrivent aussi.
"""

from __future__ import annotations

import contextlib
import inspect
import re
from contextvars import ContextVar
from pathlib import Path

from .whatsapp import Expediteur, chiffres

TOUR: ContextVar[dict | None] = ContextVar("alix_tour_du_panneau", default=None)

FORME_DU_TOUR = re.compile(r"[0-9a-f]{32}")
CARTES_MAX = 4
# Les biens d'une liste de cartes (montrer_biens pendant un tour ouvert, lot 5 du panneau, décision 2) : 25 au plus.
LISTE_MAX = 25

# Les mêmes formes que CHEMIN (packs/immobilier/gestion.py) : un bien, une recherche de client, et ce qui les suit.
_BIEN = re.compile(r"/annonces/([a-z0-9][a-z0-9-]{0,119})(?:/[a-z-]+)?")
_CLIENT = re.compile(r"/clients/recherches/([A-Za-z0-9_-]{1,64})(?:/biens)?")


# Les étapes d'une fiche, que le panneau dit avec ses phrases (lot 4 du panneau, décision 4).
ETAPES = frozenset({"photos", "texte", "page"})
# Les octets gardés pour le panneau pendant un tour, au plus (lot 4 du panneau, tâche 1).
PIECES_MAX_PAR_DEFAUT = 40 * 1024 * 1024
PIECES_MAX = PIECES_MAX_PAR_DEFAUT
# Une pièce déposée dans le panneau, numérotée comme un média reçu : « panneau:<compte>:<clé> », la clé étant l'id de la
# pièce dans la gestion (p et 24 hexadécimaux).
PIECE_DU_PANNEAU = re.compile(r"panneau:([^:\s/]{1,120}):(p[0-9a-f]{24})")


@contextlib.contextmanager
def dans_le_tour(tour: str, personne: str = "", compte: str = ""):
    """Pose le tour le temps du bloc, et le retire toujours, même si le bloc lève. En sortant, le tour se ferme
    (`ouvert` faux) : une tâche lancée pendant le tour et qui envoie après le retrouve fermé. Sans `personne`, rien
    n'est gardé pour le panneau. `compte` : le compte du site signé par la gestion pour ce tour ; seules ses pièces
    déposées se lisent (Aiguillage._piece_du_panneau)."""
    t = {"tour": tour, "personne": personne, "compte": compte, "refs": [], "liste": [], "pieces": [], "messages": [],
         "etapes": [], "televerses": {}, "ouvert": True}
    jeton = TOUR.set(t)
    try:
        yield
    finally:
        t["ouvert"] = False
        TOUR.reset(jeton)


def ouvert() -> bool:
    """Vrai pendant un tour ouvert du panneau ; faux hors tour (WhatsApp, /api/messages) et après sa fermeture. Les outils
    qui changent dans le seul tour du panneau (lot 5, décision 2) ne lisent que ceci."""
    t = TOUR.get()
    return isinstance(t, dict) and bool(t.get("ouvert"))


def lance_du_panneau() -> bool:
    """Vrai pendant un tour du panneau, et encore pour une tâche lancée par lui qui finit après sa fermeture ; faux sur
    WhatsApp et /api/messages. Ce qui écrit à un visiteur ou à un partenaire lit ceci plutôt qu'`ouvert` : un tour arrêté ou
    trop long ne rend pas l'envoi direct (décision de Julien, 23.12.2026)."""
    return isinstance(TOUR.get(), dict)


def textes_separes(contenu: str, textes: list[str]) -> str:
    """Les textes qu'Agno a collés dans `contenu`, séparés par une ligne vide, sans celui dont un autre reprend déjà les lignes
    (redit, il reste à sa dernière place). `textes` : ceux des messages de l'assistant, l'historique compris ; ceux du tour
    sont les derniers, qui mis bout à bout refont `contenu`. S'ils ne le refont pas, `contenu` est rendu tel quel."""
    du_tour, reste = [], contenu
    for texte in reversed(textes):
        if not reste:
            break
        if not reste.endswith(texte):
            return contenu
        reste = reste[:len(reste) - len(texte)]
        if texte.strip():
            du_tour.insert(0, texte.strip())
    if reste or len(du_tour) < 2:
        return contenu
    lignes = ["\n" + "\n".join(" ".join(ligne.split()) for ligne in texte.splitlines()) + "\n" for texte in du_tour]
    return "\n\n".join(texte for i, texte in enumerate(du_tour)
                       if not any(lignes[i] in autre and (lignes[i] != autre or k > i) for k, autre in enumerate(lignes) if k != i))


def crochet_du_panneau(run_output) -> None:
    """Crochet de sortie d'Agno, qui colle sans séparateur le texte que le modèle écrit avant chaque appel d'outil
    (« Lequel ?Lequel ? »). Dans le tour du panneau, où la consigne interdit d'écrire avant un outil, la réponse est le texte
    du dernier message de l'assistant, celui qui suit le dernier appel d'outil ; sans lui (vide, ou un appel d'outil en
    dernier), elle reste telle quelle. Hors du panneau (WhatsApp, /api/messages), rien ne l'interdit : une réponse, ou un texte
    à confirmer, peut précéder l'outil. Tous les textes restent, séparés (textes_separes)."""
    if not isinstance(getattr(run_output, "content", None), str):
        return
    assistants = [m for m in getattr(run_output, "messages", None) or [] if getattr(m, "role", None) == "assistant"]
    if not ouvert():
        run_output.content = textes_separes(run_output.content, [_texte(m) for m in assistants])
        return
    if not assistants or getattr(assistants[-1], "tool_calls", None):
        return
    dernier = _texte(assistants[-1])
    if dernier.strip():
        run_output.content = dernier


def _texte(message) -> str:
    """Le texte d'un message d'Agno, tel qu'il l'ajoute à la réponse ; « » sans texte."""
    texte = message.get_content_string() if hasattr(message, "get_content_string") else message.content
    return texte if isinstance(texte, str) else ""


def noter_liste(slugs: list[str]) -> None:
    """Les biens d'une liste de cartes, pendant un tour ouvert : à la suite de ceux déjà notés, dans l'ordre, sans doublon,
    LISTE_MAX au plus ; hors tour, rien."""
    if not ouvert():
        return
    t = TOUR.get()
    for slug in slugs:
        if len(t["liste"]) >= LISTE_MAX:
            break
        if isinstance(slug, str) and slug and slug not in t["liste"]:
            t["liste"].append(slug)


def liste() -> list[str]:
    """Les biens de la liste de cartes du tour ; hors tour, []."""
    t = TOUR.get()
    return list(t.get("liste") or []) if isinstance(t, dict) else []


def etape(code: str, n: int = 0) -> None:
    """Une étape d'une fiche (photos, texte, page), pendant un tour ouvert du panneau ; hors tour, rien."""
    if code not in ETAPES:
        raise ValueError(f"étape inconnue : {code}")
    t = TOUR.get()
    if t is not None and t.get("ouvert"):
        t["etapes"].append({"code": code, "n": int(n)})


def noter_chemin(chemin: str) -> None:
    """Un chemin de gestion appelé pendant le tour ; hors tour, rien."""
    t = TOUR.get()
    if t is not None:
        t["refs"].append(chemin)


def cartes() -> list[dict]:
    """Les biens et les clients touchés pendant le tour : dans l'ordre, sans doublon, quatre au plus."""
    t = TOUR.get()
    if t is None:
        return []
    vues: list[dict] = []
    for chemin in t["refs"]:
        if m := _BIEN.fullmatch(chemin):
            carte = {"genre": "bien", "ref": m.group(1)}
        elif m := _CLIENT.fullmatch(chemin):
            carte = {"genre": "client", "ref": m.group(1)}
        else:
            continue
        if carte not in vues:
            vues.append(carte)
        if len(vues) == CARTES_MAX:
            break
    return vues


def _ouvert_pour(vers) -> dict | None:
    """Le tour ouvert dont `vers` est la personne, ou None (hors tour, tour fermé, autre numéro)."""
    t = TOUR.get()
    if t is None or not t.get("ouvert") or not t.get("personne"):
        return None
    return t if chiffres(vers) and chiffres(vers) == chiffres(t["personne"]) else None


def _arguments(nom: str, args: tuple, nommes: dict) -> dict | None:
    """Les arguments d'un envoi, nommés comme dans l'Expediteur ; None s'ils n'y correspondent pas."""
    try:
        lies = inspect.signature(getattr(Expediteur, nom)).bind(None, *args, **nommes)
    except TypeError:
        return None
    lies.apply_defaults()
    return dict(lies.arguments)


class Aiguillage:
    """L'expéditeur WhatsApp, enveloppé une fois à la création de l'app (noyau/app.py) : les Conversations et les services
    des packs ont le même objet. Hors d'un tour ouvert du panneau, chaque appel passe tel quel, mêmes arguments, même
    valeur rendue. Pendant un tour ouvert, un envoi à la personne du tour est gardé dans le tour :

    - document et image, par un media_id déposé (televerser) dans ce tour : une pièce {n, genre, nom, type, legende, octets} ;
    - document, vidéo ou image par un lien : une pièce {n, genre: "lien", nom, lien, legende} ;
    - texte, et le corps d'un carrousel, d'une liste, de boutons ou les variables d'un modèle : un message ;
    - une réaction : rien ; un formulaire ou un vocal : une erreur (ils n'existent que sur WhatsApp).

    `televerser` dépose toujours chez Meta (rien ne part à personne ; confirmer_envoi a besoin du media_id) et, pendant un
    tour ouvert, garde une copie des octets, PIECES_MAX au plus par tour. `lu` passe toujours. Un envoi à un autre numéro
    passe tel quel. `telecharger` et `telecharger_vers` lisent une pièce déposée dans le panneau (« panneau:<compte>:<clé> »)
    par `lecteur(personne, cle)`, jamais sur un disque qui se perd : pendant un tour ouvert seulement, la personne étant
    celle du tour, et si le compte du media_id est celui du tour (l'identité ne vient jamais du media_id). Le reste
    (sans_cartes, remplaceur…) se lit dessous."""

    def __init__(self, exp, lecteur=None):
        object.__setattr__(self, "_exp", exp)
        object.__setattr__(self, "_lecteur", lecteur)

    def __getattr__(self, nom: str):
        if nom in ("_exp", "_lecteur"):  # pas encore posés (une copie) : jamais une boucle
            raise AttributeError(nom)
        if nom == "telecharger_vers":
            # Absent dessous, absent ici : annonces.pdf_recu le teste par getattr et lit alors en mémoire.
            if getattr(self._exp, nom, None) is None:
                raise AttributeError(nom)
            return self._telecharger_vers
        return getattr(self._exp, nom)

    def _remplacer(self, valeur, cle: str):
        """Les remplacements du client, comme Expediteur._envoyer les pose sur chaque texte qui part."""
        remplaceur = getattr(self._exp, "remplaceur", None)
        return remplaceur.profond(valeur, cle) if remplaceur else valeur

    @staticmethod
    def _rendu(t: dict, vers) -> dict:
        """La forme de la réponse de Meta à un envoi."""
        n = len(t["pieces"]) + len(t["messages"])
        return {"messaging_product": "whatsapp", "contacts": [{"input": str(vers), "wa_id": chiffres(vers)}],
                "messages": [{"id": f"panneau.{t['tour']}.{n}"}]}

    def _message(self, t: dict, vers, texte) -> dict:
        t["messages"].append(self._remplacer(str(texte), "body"))
        return self._rendu(t, vers)

    def _piece(self, t: dict, vers, genre: str, media_id: str, lien: str, legende: str, nom: str) -> dict:
        legende = self._remplacer(str(legende or ""), "caption")
        nom = self._remplacer(str(nom or ""), "filename")
        if lien and not media_id:
            t["pieces"].append({"n": len(t["pieces"]) + 1, "genre": "lien", "nom": nom, "lien": str(lien), "legende": legende})
            return self._rendu(t, vers)
        if not media_id or lien or media_id not in t["televerses"]:
            raise RuntimeError("cette pièce n'a pas été déposée dans ce tour du panneau : elle ne s'y garde pas")
        depot = t["televerses"][media_id]
        if depot is None:
            raise RuntimeError(f"les pièces d'un tour du panneau : {max(1, PIECES_MAX // (1024 * 1024))} Mo au plus. "
                               "Celle-ci ne s'y garde pas")
        t["pieces"].append({"n": len(t["pieces"]) + 1, "genre": genre, "nom": nom or depot["nom"], "type": depot["type"],
                            "legende": legende, "octets": depot["octets"]})
        return self._rendu(t, vers)

    async def _garder_ou_passer(self, nom: str, args: tuple, nommes: dict, garder):
        a = _arguments(nom, args, nommes)
        t = _ouvert_pour(a["vers"]) if a is not None else None
        if t is None:
            return await getattr(self._exp, nom)(*args, **nommes)
        return garder(t, a)

    async def texte(self, *args, **nommes):
        return await self._garder_ou_passer("texte", args, nommes, lambda t, a: self._message(t, a["vers"], a["texte"]))

    async def modele(self, *args, **nommes):
        return await self._garder_ou_passer("modele", args, nommes,
                                            lambda t, a: self._message(t, a["vers"], "\n".join(map(str, a["variables"] or []))))

    async def reaction(self, *args, **nommes):
        return await self._garder_ou_passer("reaction", args, nommes, lambda t, a: self._rendu(t, a["vers"]))

    async def vocal(self, *args, **nommes):
        def refuser(t, a):
            raise RuntimeError("le vocal n'existe que sur WhatsApp")
        return await self._garder_ou_passer("vocal", args, nommes, refuser)

    async def image(self, *args, **nommes):
        return await self._garder_ou_passer("image", args, nommes, lambda t, a: self._piece(
            t, a["vers"], "image", a["media_id"], a["lien"], a["legende"], ""))

    async def document(self, *args, **nommes):
        return await self._garder_ou_passer("document", args, nommes, lambda t, a: self._piece(
            t, a["vers"], "document", a["media_id"], a["lien"], a["legende"], a["nom"]))

    async def video(self, *args, **nommes):
        def garder(t, a):
            if a["media_id"]:
                raise RuntimeError("une vidéo déposée ne se garde pas dans un tour du panneau : envoie son lien")
            return self._piece(t, a["vers"], "lien", "", a["lien"], a["legende"], "")
        return await self._garder_ou_passer("video", args, nommes, garder)

    async def liste(self, *args, **nommes):
        return await self._garder_ou_passer("liste", args, nommes, lambda t, a: self._message(t, a["vers"], a["corps"]))

    async def boutons(self, *args, **nommes):
        return await self._garder_ou_passer("boutons", args, nommes, lambda t, a: self._message(t, a["vers"], a["corps"]))

    async def carrousel(self, *args, **nommes):
        return await self._garder_ou_passer("carrousel", args, nommes, lambda t, a: self._message(t, a["vers"], a["corps"]))

    async def formulaire(self, *args, **nommes):
        def refuser(t, a):
            raise ValueError("le formulaire n'existe que sur WhatsApp")
        return await self._garder_ou_passer("formulaire", args, nommes, refuser)

    async def televerser(self, *args, **nommes):
        media_id = await self._exp.televerser(*args, **nommes)
        t = TOUR.get()
        a = _arguments("televerser", args, nommes)
        if t is not None and t.get("ouvert") and t.get("personne") and a is not None:
            octets = bytes(a["octets"])
            deja = sum(len(d["octets"]) for d in t["televerses"].values() if d is not None)
            # Au-delà de PIECES_MAX, le dépôt est noté sans ses octets : l'envoi à la personne lèvera.
            t["televerses"][media_id] = ({"octets": octets, "type": str(a["type_"]), "nom": str(a["nom"])}
                                         if deja + len(octets) <= PIECES_MAX else None)
        return media_id

    async def _piece_du_panneau(self, media_id: str, maximum: int) -> bytes:
        m = PIECE_DU_PANNEAU.fullmatch(media_id)
        if m is None:
            raise ValueError("pièce du panneau : panneau:<compte>:<clé>")
        if self._lecteur is None:
            raise RuntimeError("les pièces du panneau ne se lisent pas sans la gestion")
        t = TOUR.get()
        if t is None or not t.get("ouvert") or not t.get("personne"):
            raise RuntimeError("une pièce du panneau ne se lit que pendant son tour")
        if not t.get("compte") or m.group(1) != t["compte"]:
            raise RuntimeError("cette pièce du panneau n'est pas celle du compte de ce tour")
        octets = await self._lecteur(t["personne"], m.group(2))
        if len(octets) > maximum:
            raise RuntimeError("média absent ou trop lourd")
        return octets

    @staticmethod
    def _du_panneau(nom: str, args: tuple, nommes: dict) -> dict | None:
        a = _arguments(nom, args, nommes)
        return a if a is not None and isinstance(a["media_id"], str) and a["media_id"].startswith("panneau:") else None

    async def telecharger(self, *args, **nommes) -> bytes:
        if (a := self._du_panneau("telecharger", args, nommes)) is not None:
            return await self._piece_du_panneau(a["media_id"], a["maximum"])
        return await self._exp.telecharger(*args, **nommes)

    async def _telecharger_vers(self, *args, **nommes) -> int:
        if (a := self._du_panneau("telecharger_vers", args, nommes)) is not None:
            octets = await self._piece_du_panneau(a["media_id"], a["maximum"])
            try:
                Path(a["chemin"]).write_bytes(octets)
            except BaseException:
                Path(a["chemin"]).unlink(missing_ok=True)
                raise
            return len(octets)
        return await self._exp.telecharger_vers(*args, **nommes)
