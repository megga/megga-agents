"""Ce que l'accueil propose au client (lot E3, docs/clone-agent/11-espace-client.md) : les voix à écouter et les outils à
brancher. MEGGA tient ces deux listes (PUT /atelier/propositions) ; le client ne choisit que dedans.

  - une voix : une voix d'ElevenLabs du compte de MEGGA, avec un nom et une description ; le client en écoute un extrait,
    dit par cette voix avec son prénom et son entreprise ;
  - un outil : un service où le client connecte son propre compte par un lien de Composio (une configuration
    d'authentification de MEGGA, `ac_...`), et les outils de Composio que son agent reçoit alors. Sans approbations
    (lot 9.1), MEGGA n'y met que des outils qu'on peut laisser faire à l'agent sans relecture (lire, chercher un créneau).

Gardées dans l'atelier (megga_reglages, clé « propositions ») ; sans réglage, Elise seule et aucun outil.
"""

from __future__ import annotations

import hashlib
import json
import re
from collections import OrderedDict
from typing import Any

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from noyau import composio
from noyau.config import Voix

from .gabarits import VOIX_PAR_DEFAUT
from .regles import Refus

CLE = "propositions"
INTERDITS = re.compile(r"[\u2014\u2013\u00b7]")
FORMAT = "mp3_44100_64"  # lu par tous les navigateurs, Safari compris
EXTRAITS_GARDES = 64  # en mémoire : un extrait se redit souvent (chaque client écoute les mêmes voix)
# La phrase d'un extrait, dans la langue du client : son prénom et son entreprise, jamais un texte venu de dehors.
PHRASES = {
    "fr": "Bonjour, ici {prenom}, de {entreprise}. Comment puis-je vous aider ?",
    "en": "Hello, this is {prenom} from {entreprise}. How can I help you?",
    "es": "Hola, soy {prenom}, de {entreprise}. ¿En qué puedo ayudarle?",
    "de": "Guten Tag, hier ist {prenom} von {entreprise}. Wie kann ich Ihnen helfen?",
    "it": "Buongiorno, sono {prenom} di {entreprise}. Come posso aiutarla?",
}


def _texte(v: str, maximum: int) -> str:
    v = " ".join(str(v).split())
    if not v or len(v) > maximum or INTERDITS.search(v):
        raise ValueError(f"un texte de 1 à {maximum} caractères, sans tiret long ni point médian")
    return v


class VoixProposee(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    id: str = Field(pattern=r"^[A-Za-z0-9]{10,40}$")
    nom: str
    description: str = ""

    @field_validator("nom")
    @classmethod
    def nom_court(cls, v: str) -> str:
        return _texte(v, 40)

    @field_validator("description")
    @classmethod
    def description_courte(cls, v: str) -> str:
        return _texte(v, 120) if v else v


class OutilPropose(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{1,30}$")
    titre: str
    description: str
    auth_config: str  # la configuration d'authentification de Composio où le client connecte son compte (ac_...)
    boite: str = Field(pattern=r"^[a-z0-9_]{2,40}$")  # la boîte d'outils de Composio (googlecalendar), pour l'état
    outils: tuple[str, ...] = Field(min_length=1, max_length=10)  # les outils de Composio que l'agent reçoit

    @field_validator("titre")
    @classmethod
    def titre_court(cls, v: str) -> str:
        return _texte(v, 40)

    @field_validator("description")
    @classmethod
    def description_courte(cls, v: str) -> str:
        return _texte(v, 160)

    @field_validator("auth_config")
    @classmethod
    def config_composio(cls, v: str) -> str:
        if not composio.AUTH_CONFIG.fullmatch(v):
            raise ValueError("auth_config : l'identifiant d'une configuration d'authentification Composio (ac_...)")
        return v

    @field_validator("outils")
    @classmethod
    def slugs(cls, v: tuple[str, ...]) -> tuple[str, ...]:
        if faux := [s for s in v if not composio.SLUG.fullmatch(s)]:
            raise ValueError(f"des noms d'outils Composio en majuscules (GOOGLECALENDAR_FIND_FREE_SLOTS) : {', '.join(faux)}")
        return v


class Propositions(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    voix: tuple[VoixProposee, ...] = Field(default=(VoixProposee(id=VOIX_PAR_DEFAUT, nom="Elise"),), min_length=1, max_length=8)
    outils: tuple[OutilPropose, ...] = Field(default=(), max_length=12)

    @field_validator("voix", "outils")
    @classmethod
    def uniques(cls, v: tuple) -> tuple:
        ids = [x.id for x in v]
        if len(set(ids)) != len(ids):
            raise ValueError("un identifiant en double")
        return v

    def une_voix(self, ident: str) -> VoixProposee | None:
        return next((x for x in self.voix if x.id == ident), None)

    def un_outil(self, ident: str) -> OutilPropose | None:
        return next((x for x in self.outils if x.id == ident), None)

    def slugs(self) -> frozenset[str]:
        """Tous les outils de Composio de l'offre : un client peut les prendre sans MEGGA (regles.reglages_de_megga)."""
        return frozenset(s for o in self.outils for s in o.outils)

    def empreinte(self) -> str:
        """Ce qui dit si ces listes ont changé depuis une lecture : rendue avec elles, renvoyée avec un changement."""
        return hashlib.sha256(json.dumps(self.model_dump(mode="json"), sort_keys=True).encode()).hexdigest()[:32]

    def publiques(self) -> dict:
        """Ce que voit le client : sans les configurations de Composio ni les noms d'outils."""
        return {"voix": [x.model_dump() for x in self.voix],
                "outils": [{"id": x.id, "titre": x.titre, "description": x.description} for x in self.outils]}


def lire(reglages) -> Propositions:
    """Les propositions réglées par MEGGA ; illisibles (une ancienne forme), celles par défaut."""
    try:
        return Propositions.model_validate(reglages.lire(CLE) or {})
    except ValidationError:
        return Propositions()


def valider(corps: Any) -> Propositions:
    try:
        return Propositions.model_validate(corps)
    except ValidationError as e:
        raise Refus(400, "propositions refusées", [{"champ": ".".join(str(p) for p in err["loc"]), "message": err["msg"]}
                                                   for err in e.errors()]) from e


def voix_de(config: dict | None) -> str | None:
    """La voix choisie d'une configuration (pas ses voix par langue, un réglage de MEGGA)."""
    return ((config or {}).get("voix") or {}).get("voix")


def voix_du_client(voix: str | None, offre: Propositions, *deja: str | None) -> bool:
    """Une voix qu'un client règle lui-même : aucune, celle des modèles, une de l'offre, ou une qu'il a déjà (`deja`).
    Une autre passe par MEGGA : sinon n'importe quel identifiant d'ElevenLabs du compte de MEGGA, hors de son offre."""
    return voix is None or voix == VOIX_PAR_DEFAUT or voix in deja or offre.une_voix(voix) is not None


def voix_sans_choix(base: str | None, reference: str | None, offre: Propositions) -> str | None:
    """La voix d'un brouillon où le client n'en choisit pas (un modèle appliqué, l'accueil sans choix) : un tel geste ne
    change pas sa voix. Celle de la base si sa mise en service l'accepte, sinon celle de la référence (en service, sinon
    à la création), toujours acceptée."""
    return base if voix_du_client(base, offre, reference) else reference


def phrase(prenom: str, entreprise: str, langue: str) -> str:
    return PHRASES.get(langue, PHRASES["fr"]).format(prenom=prenom, entreprise=entreprise)


class Extraits:
    """Les extraits de voix, dits par ElevenLabs et gardés en mémoire (les plus récents)."""

    def __init__(self, cle: str | None, transport: Any = None):
        self._cle = cle
        self._transport = transport
        self._gardes: OrderedDict[tuple[str, str], bytes] = OrderedDict()

    def garde(self, voix: str, texte: str) -> bytes | None:
        """L'extrait déjà dit, s'il est encore en mémoire : il se rejoue sans rappeler ElevenLabs ni compter."""
        audio = self._gardes.get((voix, texte))
        if audio is not None:
            self._gardes.move_to_end((voix, texte))
        return audio

    async def dire(self, voix: str, texte: str, langue: str, reglages: Voix) -> bytes:
        if not self._cle:
            raise Refus(503, "ElevenLabs non réglé (ELEVENLABS_API_KEY)")
        cle = (voix, texte)
        if cle in self._gardes:
            self._gardes.move_to_end(cle)
            return self._gardes[cle]
        corps = {"text": texte, "model_id": reglages.modele,
                 "voice_settings": {"stability": reglages.stabilite, "similarity_boost": 0.75, "speed": reglages.vitesse}}
        async with httpx.AsyncClient(transport=self._transport, timeout=30) as c:

            async def appeler(cs: dict) -> httpx.Response:
                return await c.post(f"{reglages.serveur}/v1/text-to-speech/{voix}", params={"output_format": FORMAT},
                                    headers={"xi-api-key": self._cle}, json=cs)

            imposee = langue in PHRASES
            r = await appeler({**corps, "language_code": langue} if imposee else corps)
            if imposee and r.status_code in (400, 422):
                r = await appeler(corps)  # une langue refusée par le modèle : relue sans (comme noyau/voix.py)
        if r.status_code >= 400 or len(r.content) < 100:
            raise Refus(502, "ElevenLabs n'a pas pu dire cet extrait")
        self._gardes[cle] = r.content
        while len(self._gardes) > EXTRAITS_GARDES:
            self._gardes.popitem(last=False)
        return r.content
