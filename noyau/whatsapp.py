"""WhatsApp par l'API Cloud de Meta : signature, lecture des messages reçus, envoi.

Repris d'Alix (meta.js) : texte, vocaux (reçus et envoyés), modèles approuvés,
réactions, accusé de lecture ; photos, vidéos et documents reçus (leur identifiant chez Meta) ;
images, documents, vidéos, listes, boutons, carrousels et formulaires (WhatsApp Flows) envoyés.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import math
import re
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path

import httpx

from .journal import avec_statut

# Après un blocage levé, Meta remet d'un coup les messages reçus entre-temps :
# un message plus vieux que ce délai n'appelle pas de réponse automatique.
FRAICHEUR_S = 15 * 60
IGNORES = {"system", "request_welcome", "reaction"}
# Ce que l'agent reçoit sans pouvoir l'ouvrir (Config.pieces_au_modele : le modèle en est averti).
PIECES = {"location": "une position", "sticker": "un autocollant", "contacts": "une fiche contact", "video_note": "une vidéo ronde"}
LIMITE_TEXTE = 4096
# Au-delà de 24 heures après le dernier message de la personne, Meta n'accepte
# plus qu'un modèle approuvé.
FENETRE_S = 24 * 3600
# Un message libre ne part que jusqu'à dix minutes avant la fin des 24 heures : Meta compte à sa façon, et un envoi
# refusé à la dernière minute ne se rattrape pas (Alix FSP, demandes.js ; D16).
MARGE_S = 10 * 60
# L'heure que Meta donne à un message est tronquée à la seconde et vient de son horloge : une seconde pour chacun des deux.
ECART_META = 2.0
MEDIA_MAX = 16_000_000


def chiffres(n) -> str:
    return re.sub(r"\D", "", str(n or ""))


def en_ligne(v) -> str:
    """Une variable de modèle Meta : sur une ligne (Meta refuse les retours à la ligne, les tabulations et plus de quatre espaces)."""
    return re.sub(r"\s+", " ", str(v)).strip()


def decouper(texte: str, limite: int = LIMITE_TEXTE) -> list[str]:
    """Un texte en morceaux d'au plus `limite` caractères, coupés à un paragraphe, sinon à une ligne, sinon à un espace."""
    morceaux, reste = [], texte
    while len(reste) > limite:
        coupe = max(reste.rfind("\n\n", 0, limite), -1)
        if coupe <= 0:
            coupe = reste.rfind("\n", 0, limite)
        if coupe <= 0:
            coupe = reste.rfind(" ", 0, limite)
        if coupe <= 0:
            coupe = limite
        morceaux.append(reste[:coupe].rstrip())
        reste = reste[coupe:].lstrip()
    return [*morceaux, reste] if reste or not morceaux else morceaux


def signature_valide(corps: bytes, entete: str | None, secret: str | None) -> bool:
    """Meta signe le corps brut en HMAC-SHA256 : « X-Hub-Signature-256: sha256=<hex> »."""
    algo, _, h = str(entete or "").partition("=")
    if algo != "sha256" or not re.fullmatch(r"[0-9a-fA-F]{64}", h) or not secret:
        return False
    attendu = hmac.new(secret.encode(), corps, hashlib.sha256).hexdigest()
    return hmac.compare_digest(attendu, h.lower())


@dataclass(frozen=True)
class Media:
    """Une photo, une vidéo ou un document reçu : son identifiant chez Meta, pour le télécharger plus tard."""

    id: str
    genre: str  # image, video, document
    type: str = ""  # le type MIME
    nom: str = ""
    compressee: bool = False  # une vidéo envoyée comme vidéo ; comme document, elle garde sa qualité


@dataclass(frozen=True)
class Entrant:
    id: str
    de: str
    texte: str
    envoye: float  # secondes depuis 1970
    genre: str
    vocal: str = ""  # l'identifiant chez Meta d'un message vocal
    media: Media | None = None
    choix: str = ""  # l'identifiant d'une ligne de liste ou d'un bouton choisi
    formulaire: str = ""  # un formulaire rempli (WhatsApp Flow), ses champs en JSON
    profil: str = ""  # le nom que la personne s'est donné sur WhatsApp
    recu: float = field(default=0.0, compare=False)  # l'heure du noyau à l'arrivée du webhook (0 : inconnue)

    def ecrit_avant(self) -> float:
        """L'heure du noyau avant laquelle ce message a été écrit, au plus tard : `envoye`, l'heure de Meta, et ECART_META ;
        jamais après son arrivée ici."""
        bornes = [*([self.envoye + ECART_META] if self.envoye else []), *([self.recu] if self.recu else [])]
        return min(bornes, default=math.inf)

    def frais(self, maintenant: float | None = None, limite: float = FRAICHEUR_S) -> bool:
        return not self.envoye or (maintenant or time.time()) - self.envoye <= limite


def entrant_en_json(m: Entrant) -> str:
    """Un message reçu, pour la boîte durable du noyau (stockage.Vus, megga_entrants)."""
    return json.dumps(asdict(m), ensure_ascii=False)


def entrant_de_json(corps: str) -> Entrant:
    d = json.loads(corps)
    media = d.pop("media", None)
    return Entrant(**d, media=Media(**media) if media else None)


def lire_entrants(evenement: dict, numero_id: str) -> list[Entrant]:
    """Les messages reçus au numéro du client, et seulement à lui."""
    sortie: list[Entrant] = []
    if not isinstance(evenement, dict) or evenement.get("object") != "whatsapp_business_account":
        return sortie
    for e in evenement.get("entry") or []:
        for c in e.get("changes") or []:
            v = c.get("value") or {}
            if c.get("field") != "messages" or (v.get("metadata") or {}).get("phone_number_id") != numero_id:
                continue
            profils = {chiffres(x.get("wa_id")): " ".join(str((x.get("profile") or {}).get("name") or "").split())[:80]
                       for x in v.get("contacts") or [] if isinstance(x, dict)}
            for m in v.get("messages") or []:
                lu = _lire(m, profils.get(chiffres((m or {}).get("from")), "") if isinstance(m, dict) else "")
                if lu:
                    sortie.append(lu)
    return sortie


def _lire(m: dict, profil: str = "") -> Entrant | None:
    if not isinstance(m, dict) or not m.get("from") or m.get("type") in IGNORES:
        return None
    genre = m.get("type")
    interactif = m.get("interactive") or {}
    candidats = [
        (m.get("text") or {}).get("body"),
        (m.get("button") or {}).get("text"),
        (interactif.get("button_reply") or {}).get("title"),
        (interactif.get("list_reply") or {}).get("title"),
        (m.get("image") or {}).get("caption"),
        (m.get("video") or {}).get("caption"),
        (m.get("document") or {}).get("caption"),
    ]
    texte = next((t for t in candidats if isinstance(t, str) and t.strip()), "")
    x = m.get(genre) if genre in ("image", "video", "document") else None
    media = None
    if isinstance(x, dict) and x.get("id"):
        type_ = str(x.get("mime_type") or "")[:80]
        # Une vidéo envoyée comme document garde sa qualité d'origine.
        video = genre == "video" or (genre == "document" and type_.startswith("video/"))
        media = Media(id=str(x["id"])[:80], genre="video" if video else genre, type=type_, nom=str(x.get("filename") or "")[:120],
                      compressee=genre == "video")
    choix = (interactif.get("list_reply") or {}).get("id") or (interactif.get("button_reply") or {}).get("id") \
        or (m.get("button") or {}).get("payload") or ""
    formulaire = (interactif.get("nfm_reply") or {}).get("response_json") if interactif.get("type") == "nfm_reply" else ""
    return Entrant(
        id=str(m.get("id") or ""),
        de=f"+{chiffres(m.get('from'))}",
        texte=texte.strip()[:4000],
        envoye=float(m.get("timestamp") or 0),
        genre=str(genre or ""),
        vocal=str((m.get("audio") or {}).get("id") or "") if genre == "audio" else "",
        media=media,
        choix=str(choix)[:200],
        formulaire=str(formulaire or "")[:8000],
        profil=profil,
        recu=time.time(),
    )


def lire_echecs(evenement: dict, numero_id: str) -> list[str]:
    """Les envois que Meta a refusés après coup (statut « failed ») : le code et le titre de l'erreur, sans numéro ni texte.
    Meta accepte d'abord un envoi, puis le refuse par un webhook de statut (numéro sans WhatsApp, modèle suspendu, moyen de
    paiement manquant, personne qui a bloqué le numéro)."""
    sortie: list[str] = []
    if not isinstance(evenement, dict) or evenement.get("object") != "whatsapp_business_account":
        return sortie
    for e in evenement.get("entry") or []:
        for c in e.get("changes") or []:
            v = c.get("value") or {}
            if c.get("field") != "messages" or (v.get("metadata") or {}).get("phone_number_id") != numero_id:
                continue
            for s in v.get("statuses") or []:
                if isinstance(s, dict) and s.get("status") == "failed":
                    erreur = next((x for x in s.get("errors") or [] if isinstance(x, dict)), {})
                    titre = re.sub(r"[+\d]{6,}", "…", str(erreur.get("title") or erreur.get("message") or ""))  # jamais un numéro
                    sortie.append(f"{erreur.get('code', '?')} {titre}".strip()[:200])
    return sortie


# Le repère d'un bien envoyé au client depuis Match (packs/immobilier/bien_au_client.py), posé à l'envoi : Meta le rend dans
# ses accusés. La porte n'éveille le conteneur pour un « remis » ou un « lu » que s'il y est (porte/src/meta.js).
REPERE_BIEN = re.compile(r"bien:([0-9a-f]{32})")
ACCUSES = {"delivered": "remis", "read": "remis", "failed": "refuse"}


def lire_accuses(evenement: dict, numero_id: str) -> list[tuple[str, str, str]]:
    """Les accusés de Meta pour les biens envoyés depuis Match : (la clé de l'envoi, « remis » ou « refuse », le code de
    l'erreur ou « »). « Lu » vaut « remis » : Meta n'envoie pas toujours « remis » quand la conversation est ouverte. Ni
    numéro ni texte : l'envoi se retrouve par sa clé."""
    sortie: list[tuple[str, str, str]] = []
    if not isinstance(evenement, dict) or evenement.get("object") != "whatsapp_business_account":
        return sortie
    for e in evenement.get("entry") or []:
        for c in e.get("changes") or []:
            v = c.get("value") or {}
            if c.get("field") != "messages" or (v.get("metadata") or {}).get("phone_number_id") != numero_id:
                continue
            for s in v.get("statuses") or []:
                if not isinstance(s, dict) or (etat := ACCUSES.get(str(s.get("status")))) is None:
                    continue
                repere = REPERE_BIEN.fullmatch(str(s.get("biz_opaque_callback_data") or ""))
                if repere is None:
                    continue
                erreur = next((x for x in s.get("errors") or [] if isinstance(x, dict)), {}) if etat == "refuse" else {}
                code = str(erreur.get("code") or "")
                sortie.append((repere[1], etat, code if re.fullmatch(r"[0-9]{1,10}", code) else ""))
    return sortie


def decrire_media(media: Media, n: int) -> str:
    """Le média tel que l'agent le lit dans le message : son genre et son numéro, que ses outils comprennent."""
    nom = f", « {media.nom} »" if media.nom else ""
    if media.genre == "video":
        qualite = ", compressée par WhatsApp" if media.compressee else ", qualité d'origine"
        return f"[Vidéo reçue : média {n}{qualite}{nom}]"
    if media.genre == "image":
        return f"[Photo reçue : média {n}]"
    genre = "PDF" if "pdf" in (media.type + media.nom).lower() else "Document"
    return f"[{genre} reçu : média {n}{nom}]"


def fenetre_ouverte(dernier_entrant: float | None, maintenant: float | None = None) -> bool:
    """Un message libre est-il permis ? Seulement dans les 24 heures du dernier message reçu, moins dix minutes."""
    return bool(dernier_entrant) and (maintenant or time.time()) - dernier_entrant < FENETRE_S - MARGE_S


# Levées avant que la requête ne parte : la connexion ne s'est pas ouverte, Meta n'a rien pu recevoir.
JAMAIS_PARTI = (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout)


class PanneMeta(RuntimeError):
    """Meta a répondu 5xx sans dire son erreur (une passerelle, un corps vide) : elle a pu prendre le message quand même."""


def _dit_son_erreur(r: httpx.Response) -> bool:
    """Le refus que Meta explique, {"error": {…}} : le message n'est pas pris, même avec un 500."""
    try:
        corps = r.json()
    except ValueError:
        return False
    return isinstance(corps, dict) and bool(corps.get("error"))


def depart_incertain(e: BaseException) -> bool:
    """Un envoi a levé `e` : Meta a-t-elle pu prendre le message quand même ? Vrai pour une coupure ou un délai passé après
    le départ de la requête, pour une réponse illisible et pour une panne que Meta n'explique pas (PanneMeta) ; faux pour son
    refus (RuntimeError, _envoyer) et pour une connexion jamais ouverte."""
    return isinstance(e, (httpx.HTTPError, TimeoutError, json.JSONDecodeError, PanneMeta)) and not isinstance(e, JAMAIS_PARTI)


def suivi(repere: str) -> dict:
    """Le repère d'un envoi dont on suit les accusés, au premier niveau du corps envoyé à Meta ; rien sans lui."""
    return {"biz_opaque_callback_data": repere} if repere else {}


class Expediteur:
    """Envoie au nom du numéro du client, avec le jeton de l'app Meta."""

    def __init__(self, jeton: str, numero_id: str, version_graph: str, client: httpx.AsyncClient | None = None,
                 remplaceur=None):
        self._auth = {"authorization": f"Bearer {jeton}"}
        self._graph = f"https://graph.facebook.com/{version_graph}"
        self._numero = numero_id
        self._client = client or httpx.AsyncClient(timeout=30)
        # Tout ce qui part passe par les remplacements du client (typographie.Remplaceur) : les outils des packs aussi.
        self.remplaceur = remplaceur
        # Les personnes qui attendent un vocal seul pendant ce tour : pas de cartes pour elles (noyau/tour.py, M5).
        self.sans_cartes: set[str] = set()

    async def _envoyer(self, message: dict) -> dict:
        corps = {"messaging_product": "whatsapp", **message}
        if self.remplaceur:
            corps = self.remplaceur.profond(corps)
        r = await self._client.post(
            f"{self._graph}/{self._numero}/messages",
            headers=self._auth,
            json=corps,
        )
        if r.status_code >= 400:
            refus = RuntimeError if r.status_code < 500 or _dit_son_erreur(r) else PanneMeta
            raise avec_statut(refus(f"Meta {r.status_code} {r.text[:300]}"), r.status_code)
        return r.json() if r.content else {}

    async def texte(self, vers: str, texte: str, apercu: bool = False) -> dict:
        """`apercu` : WhatsApp montre l'aperçu du lien (la carte d'une annonce). Au-delà de 4 096 caractères, plusieurs
        messages, coupés entre deux paragraphes (ou deux lignes) : rien n'est perdu."""
        r: dict = {}
        for morceau in decouper(str(texte)):
            r = await self._envoyer({
                "recipient_type": "individual",
                "to": chiffres(vers),
                "type": "text",
                "text": {"preview_url": bool(apercu), "body": morceau},
            })
        return r

    async def modele(self, vers: str, nom: str, langue: str, variables: list[str], charge: str = "",
                     charges: list[str] | None = None, repere: str = "") -> dict:
        """Un modèle approuvé par Meta, seul permis hors des 24 heures. `charge` : ce que rend son bouton de réponse rapide ;
        `charges` : ce que rend chacun de ses boutons, dans l'ordre. `repere` : ce que Meta rend dans ses accusés (suivi)."""
        composants = [{"type": "body", "parameters": [{"type": "text", "text": en_ligne(v)} for v in variables]}]
        for i, c in enumerate(charges or ([charge] if charge else [])):
            composants.append({"type": "button", "sub_type": "quick_reply", "index": str(i), "parameters": [{"type": "payload", "payload": c}]})
        return await self._envoyer({
            "recipient_type": "individual",
            "to": chiffres(vers),
            "type": "template",
            "template": {"name": nom, "language": {"code": langue}, "components": composants},
            **suivi(repere),
        })

    async def reaction(self, vers: str, message_id: str, emoji: str) -> dict:
        """Une réaction sur un message reçu ; un émoji vide la retire."""
        return await self._envoyer({
            "recipient_type": "individual",
            "to": chiffres(vers),
            "type": "reaction",
            "reaction": {"message_id": message_id, "emoji": emoji},
        })

    async def lu(self, message_id: str) -> dict:
        """Les coches bleues, et « en train d'écrire » jusqu'à la réponse (25 s au plus)."""
        return await self._envoyer({"status": "read", "message_id": message_id, "typing_indicator": {"type": "text"}})

    async def vocal(self, vers: str, audio: bytes, ogg: bool) -> dict:
        """Dépose le fichier chez Meta, puis l'envoie : en vocal s'il est en Ogg/Opus."""
        genre = "audio/ogg" if ogg else "audio/mpeg"
        r = await self._client.post(
            f"{self._graph}/{self._numero}/media",
            headers=self._auth,
            data={"messaging_product": "whatsapp", "type": genre},
            files={"file": ("reponse.ogg" if ogg else "reponse.mp3", audio, genre)},
        )
        if r.status_code >= 400:
            raise avec_statut(RuntimeError(f"Meta dépôt {r.status_code} {r.text[:200]}"), r.status_code)
        media = r.json()["id"]
        return await self._envoyer({
            "recipient_type": "individual",
            "to": chiffres(vers),
            "type": "audio",
            "audio": {"id": media, "voice": True} if ogg else {"id": media},
        })

    async def televerser(self, octets: bytes, type_: str, nom: str) -> str:
        """Dépose un fichier chez Meta ; rend son identifiant, à envoyer ensuite."""
        r = await self._client.post(
            f"{self._graph}/{self._numero}/media",
            headers=self._auth,
            data={"messaging_product": "whatsapp", "type": type_},
            files={"file": (nom, octets, type_)},
        )
        if r.status_code >= 400:
            raise avec_statut(RuntimeError(f"Meta dépôt {r.status_code} {r.text[:200]}"), r.status_code)
        return r.json()["id"]

    async def _media(self, vers: str, genre: str, media_id: str = "", lien: str = "", legende: str = "", nom: str = "") -> dict:
        if bool(media_id) == bool(lien):
            raise ValueError("un média : son identifiant chez Meta, ou un lien, pas les deux")
        corps = {"id": media_id} if media_id else {"link": lien}
        if legende:
            corps["caption"] = str(legende)[:1024]
        if nom:
            corps["filename"] = str(nom)[:240]
        return await self._envoyer({"recipient_type": "individual", "to": chiffres(vers), "type": genre, genre: corps})

    async def image(self, vers: str, media_id: str = "", lien: str = "", legende: str = "") -> dict:
        return await self._media(vers, "image", media_id, lien, legende)

    async def document(self, vers: str, nom: str, media_id: str = "", lien: str = "", legende: str = "") -> dict:
        return await self._media(vers, "document", media_id, lien, legende, nom)

    async def video(self, vers: str, media_id: str = "", lien: str = "", legende: str = "") -> dict:
        return await self._media(vers, "video", media_id, lien, legende)

    async def liste(self, vers: str, corps: str, bouton: str, section: str, lignes: list[dict]) -> dict:
        """Une liste à choix (« bouton » l'ouvre), dix lignes au plus : [{id, titre, description?}]."""
        return await self._envoyer({
            "recipient_type": "individual", "to": chiffres(vers), "type": "interactive",
            "interactive": {
                "type": "list",
                "body": {"text": str(corps)[:1024]},
                "action": {"button": str(bouton)[:20], "sections": [{"title": str(section)[:24], "rows": [
                    {"id": str(l["id"])[:200], "title": str(l["titre"])[:24], **({"description": str(l["description"])[:72]} if l.get("description") else {})}
                    for l in lignes[:10]]}]},
            },
        })

    async def boutons(self, vers: str, corps: str, boutons: list[dict], repere: str = "") -> dict:
        """Jusqu'à trois boutons de réponse : [{id, titre}]. `repere` : ce que Meta rend dans ses accusés (suivi)."""
        return await self._envoyer({
            "recipient_type": "individual", "to": chiffres(vers), "type": "interactive",
            "interactive": {
                "type": "button",
                "body": {"text": str(corps)[:1024]},
                "action": {"buttons": [{"type": "reply", "reply": {"id": str(b["id"])[:256], "title": str(b["titre"])[:20]}} for b in boutons[:3]]},
            },
            **suivi(repere),
        })

    async def carrousel(self, vers: str, corps: str, cartes: list[dict]) -> dict:
        """De 2 à 10 cartes : [{image (lien), texte (160), bouton (20), url}]. Jamais dans une réponse en vocal seul."""
        if f"+{chiffres(vers)}" in self.sans_cartes:
            raise RuntimeError("Pas de cartes dans une réponse vocale : résume-les à l'oral, et propose de les envoyer par écrit.")
        return await self._envoyer({
            "recipient_type": "individual", "to": chiffres(vers), "type": "interactive",
            "interactive": {
                "type": "carousel",
                "body": {"text": str(corps)[:1024]},
                "action": {"cards": [{
                    "card_index": i, "type": "cta_url",
                    "header": {"type": "image", "image": {"link": c["image"]}},
                    "body": {"text": str(c["texte"])[:160]},
                    "action": {"name": "cta_url", "parameters": {"display_text": str(c["bouton"])[:20], "url": c["url"]}},
                } for i, c in enumerate(cartes[:10])]},
            },
        })

    async def formulaire(self, vers: str, flow_id: str, corps: str, bouton: str, jeton: str, ecran: str) -> dict:
        """Un formulaire publié (WhatsApp Flow), qu'un bouton ouvre."""
        return await self._envoyer({
            "recipient_type": "individual", "to": chiffres(vers), "type": "interactive",
            "interactive": {
                "type": "flow",
                "body": {"text": str(corps)[:1024]},
                "action": {"name": "flow", "parameters": {
                    "flow_message_version": "3", "flow_id": str(flow_id), "flow_cta": str(bouton)[:30], "flow_token": jeton,
                    "flow_action": "navigate", "flow_action_payload": {"screen": ecran}}},
            },
        })

    async def telecharger(self, media_id: str, maximum: int = MEDIA_MAX) -> bytes:
        """Un média reçu : Meta donne d'abord une adresse temporaire, qui demande aussi le jeton."""
        r = await self._client.get(f"{self._graph}/{media_id}", headers=self._auth)
        if r.status_code >= 400:
            raise avec_statut(RuntimeError(f"Meta média {r.status_code}"), r.status_code)
        info = r.json()
        if not info.get("url") or int(info.get("file_size") or 0) > maximum:
            raise RuntimeError("média absent ou trop lourd")
        f = await self._client.get(info["url"], headers=self._auth)
        if f.status_code >= 400:
            raise avec_statut(RuntimeError(f"Meta fichier {f.status_code}"), f.status_code)
        return f.content[:maximum]

    async def telecharger_vers(self, media_id: str, chemin, maximum: int = MEDIA_MAX) -> int:
        """Un média reçu écrit dans `chemin` au fil du téléchargement, jamais entier en mémoire (un PDF de 100 Mo) ; sa
        taille. Au-delà de `maximum` octets, annoncés ou reçus : erreur, et rien ne reste sur le disque."""
        r = await self._client.get(f"{self._graph}/{media_id}", headers=self._auth)
        if r.status_code >= 400:
            raise avec_statut(RuntimeError(f"Meta média {r.status_code}"), r.status_code)
        info = r.json()
        if not info.get("url") or int(info.get("file_size") or 0) > maximum:
            raise RuntimeError("média absent ou trop lourd")
        n = 0
        try:
            async with self._client.stream("GET", info["url"], headers=self._auth) as f:
                if f.status_code >= 400:
                    raise avec_statut(RuntimeError(f"Meta fichier {f.status_code}"), f.status_code)
                with open(chemin, "wb") as sortie:
                    async for morceau in f.aiter_bytes():
                        n += len(morceau)
                        if n > maximum:
                            raise RuntimeError("média absent ou trop lourd")
                        sortie.write(morceau)
        except BaseException:
            Path(chemin).unlink(missing_ok=True)
            raise
        return n


class SansWhatsApp:
    """L'expéditeur d'un agent branché seulement par API : rien ne part sur WhatsApp."""

    @staticmethod
    def _refus():
        raise RuntimeError("cet agent n'a pas de numéro WhatsApp")

    async def texte(self, vers: str, texte: str, apercu: bool = False) -> dict:
        self._refus()

    async def modele(self, vers: str, nom: str, langue: str, variables: list[str], charge: str = "",
                     charges: list[str] | None = None, repere: str = "") -> dict:
        self._refus()

    async def reaction(self, vers: str, message_id: str, emoji: str) -> dict:
        self._refus()

    async def lu(self, message_id: str) -> dict:
        self._refus()

    async def vocal(self, vers: str, audio: bytes, ogg: bool) -> dict:
        self._refus()

    async def telecharger(self, media_id: str, maximum: int = MEDIA_MAX) -> bytes:
        self._refus()

    async def telecharger_vers(self, media_id: str, chemin, maximum: int = MEDIA_MAX) -> int:
        self._refus()

    async def televerser(self, octets: bytes, type_: str, nom: str) -> str:
        self._refus()

    async def image(self, vers: str, media_id: str = "", lien: str = "", legende: str = "") -> dict:
        self._refus()

    async def document(self, vers: str, nom: str, media_id: str = "", lien: str = "", legende: str = "") -> dict:
        self._refus()

    async def video(self, vers: str, media_id: str = "", lien: str = "", legende: str = "") -> dict:
        self._refus()

    async def liste(self, vers: str, corps: str, bouton: str, section: str, lignes: list[dict]) -> dict:
        self._refus()

    async def boutons(self, vers: str, corps: str, boutons: list[dict], repere: str = "") -> dict:
        self._refus()

    async def carrousel(self, vers: str, corps: str, cartes: list[dict]) -> dict:
        self._refus()

    async def formulaire(self, vers: str, flow_id: str, corps: str, bouton: str, jeton: str, ecran: str) -> dict:
        self._refus()
