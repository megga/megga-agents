"""La configuration d'un client : un client = une configuration, pas un développement.

Rien de secret ici : les clés et l'adresse de la base arrivent par l'environnement
(voir noyau/app.py). La configuration est validée au démarrage ; une erreur arrête
le conteneur plutôt que de laisser tourner un agent mal réglé.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator, model_validator
from pydantic_core import PydanticCustomError

from .composio import ReglageComposio, noms_valides
from .config_clone import VERSION_CLONE, Clone
from .config_clone import avant as avant_clone
from .config_clone import verifier as verifier_clone
from .config_marche import DOMAINE, Marche, Region  # noqa: F401  (repris ici : on les importe de noyau.config)

VERSION = 1
# Une image sert une configuration sans WhatsApp (entrée par API seulement) à partir de la version 2 de
# nos tables (stockage.SCHEMA_VERSION, que /sante donne) : le même lot, quel que soit son numéro de version.
SANS_WHATSAPP_SCHEMA = 2
ZONES = ("suisse", "europe", "etats-unis", "client")
# Les métiers, et les packs d'outils que chacun permet.
METIERS: dict[str, tuple[str, ...]] = {"general": ("connecteurs",), "immobilier": ("immobilier", "connecteurs"), "clone": ()}
# Les groupes d'outils qu'un rôle peut recevoir, par métier (en plus des rappels).
OUTILS_DES_ROLES: dict[str, tuple[str, ...]] = {"general": ("connecteurs",), "immobilier": ("immobilier", "annonces", "partenaires",
                                                 "visiteurs", "vitrine", "accueil", "marche", "travail", "notes", "connecteurs"),
                                                 "clone": ()}
# Les groupes d'outils qui agissent au nom du compte d'un gestionnaire : seulement pour le rôle gestionnaire.
OUTILS_GESTIONNAIRE = ("annonces", "partenaires", "visiteurs", "marche", "travail", "notes")
# Les groupes qui lisent la gestion du site (packs/immobilier/gestion.py).
OUTILS_GESTION = ("annonces", "partenaires", "visiteurs", "vitrine", "accueil", "marche", "travail", "notes")


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


PETIT_CLAUDE = "claude-haiku-5-5"
# Le petit modèle de Google : il lit le texte, les images et la vidéo, comme Claude Haiku (photos.decrire, le juge).
PETIT_GEMINI = "gemini-3.5-flash-lite"
# L'échelle de la réflexion, la même pour tous les fournisseurs : bas, moyen, haut à l'écran, low, medium, high dans la
# configuration (la forme du schéma partagé avec le clone, clone/commun/config.schema.json).
EFFORTS = {"bas": "low", "moyen": "medium", "haut": "high"}


def petit_de(principal: str) -> str:
    """Le petit modèle du même fournisseur que le principal ; le principal lui-même s'il n'en a pas (DeepSeek)."""
    if principal.startswith("claude-"):
        return PETIT_CLAUDE
    if principal.startswith("gemini-"):
        return PETIT_GEMINI
    return principal


class Modeles(Strict):
    """Le modèle principal, celui qui prend le relais s'il échoue, et celui qui réécrit pour l'oral."""

    principal: str = "claude-sonnet-5-5"
    secours: str | None = "deepseek-v4-pro"
    # Le petit modèle de la réécriture pour un vocal et du résumé du fil ; vide : Claude Haiku quand le principal est Claude,
    # Gemini Flash-Lite quand il est Gemini, sinon le principal. Jamais le secours d'office : il ne sert qu'en panne, et ces textes portent les conversations
    # (relecture du 16.11.2026, I16). Un modèle DeepSeek (« deepseek-… ») y sert aussi.
    oral: str | None = None
    # La température de la réécriture pour l'oral ; vide : celle du fournisseur (1 chez DeepSeek, plus inventive que
    # l'ancienne Alix, à 0,7). Basse, le vocal redit la réponse écrite sans rien y ajouter (audit du 17.11.2026).
    temperature_oral: float | None = Field(default=None, ge=0, le=1.5)
    # Le modèle du fil (noyau/fil.py) ; vide : celui de l'oral (petit()).
    fil: str | None = None
    # Le modèle principal : les jetons d'une réponse, la réflexion et son niveau (parité, D8). `effort` est l'échelle
    # commune, low, medium ou high (bas, moyen, haut : EFFORTS) : output_config.effort chez Claude, thinking_level chez
    # Gemini. `reflexion` : la réflexion adaptative de Claude ; chez Gemini, qui réfléchit toujours, sans effort réglé,
    # faux le tient au plus bas, vrai le laisse à son niveau par défaut (noyau/agent.py, modele).
    jetons: int = Field(default=4096, ge=1024, le=64000)
    reflexion: bool = False
    effort: Literal["low", "medium", "high"] | None = None

    def petit(self) -> str:
        """Le modèle de l'oral et du fil."""
        if self.oral:
            return self.oral
        return petit_de(self.principal)

    def du_fil(self) -> str:
        return self.fil or self.petit()

    def gemini(self) -> bool:
        """L'agent parle par un modèle Gemini, d'abord ou en secours : ce sont les deux qui reçoivent ses outils."""
        return any(m is not None and m.startswith("gemini-") for m in (self.principal, self.secours))

    def juge(self) -> str:
        """Le petit modèle qui juge (une réaction d'humeur) et qui regarde les photos : Claude Haiku quand le principal est
        Claude, Gemini Flash-Lite quand il est Gemini (tous deux voient les images), sinon le principal."""
        return petit_de(self.principal)


class Voix(Strict):
    """La voix ElevenLabs de l'agent : à un vocal, il répond par un vocal.

    Une voix garde l'accent de la personne enregistrée : une voix par langue si besoin.
    Sans voix réglée, l'agent transcrit les vocaux mais répond par écrit.
    """

    voix: str | None = Field(default=None, pattern=r"^[A-Za-z0-9]{10,40}$")
    par_langue: dict[str, str] = {}
    modele: str = "eleven_v4"
    transcription: str = "scribe_v3"
    stabilite: float = Field(default=0.5, ge=0, le=1)
    vitesse: float = Field(default=1.0, ge=0.7, le=1.2)
    # Le serveur d'ElevenLabs (https://api.eu.residency.elevenlabs.io pour l'UE, offre Enterprise).
    serveur: str = Field(default="https://api.elevenlabs.io", pattern=r"^https://[a-z0-9.-]+$")
    # La langue de la réponse (fr, en, es) imposée à ElevenLabs : sinon une voix devine le parler d'après le style
    # (un français familier glissait vers l'accent québécois). Refusée par le modèle (400, 422) : relue sans (M6).
    imposer_langue: bool = True
    # Les indications de jeu d'ElevenLabs que l'oral peut placer (« warmly », « softly ») : une au plus par vocal.
    # Vide : aucune, et tout crochet est ôté (un modèle qui ne les connaît pas les lirait à voix haute).
    balises: tuple[str, ...] = Field(default=(), max_length=12)

    @field_validator("balises")
    @classmethod
    def balises_simples(cls, v: tuple[str, ...]) -> tuple[str, ...]:
        if any(not re.fullmatch(r"[a-z][a-z ]{1,30}", b) for b in v):
            raise ValueError("balises : des mots anglais en minuscules (warmly, laughs softly)")
        return v

    @field_validator("par_langue")
    @classmethod
    def langues(cls, v: dict[str, str]) -> dict[str, str]:
        for k, voix in v.items():
            if not re.fullmatch(r"[a-z]{2}", k) or not re.fullmatch(r"[A-Za-z0-9]{10,40}", voix):
                raise ValueError("par_langue : {code de langue: identifiant de voix}")
        return v


class ModeleMeta(Strict):
    """Un modèle de message approuvé par Meta (seul permis hors des 24 heures)."""

    nom: str = Field(pattern=r"^[a-z0-9_]{1,512}$")
    langue: str = Field(default="fr", pattern=r"^[a-z]{2}(_[A-Z]{2})?$")


class WhatsApp(Strict):
    """Le numéro du client chez Meta (identifiant du numéro dans l'API Cloud)."""

    numero_id: str = Field(pattern=r"^\d{6,30}$")
    version_graph: str = Field(default="v26.0", pattern=r"^v\d+\.\d+$")


# Les groupes d'outils qu'un rôle peut recevoir (noyau/roles.py, noyau/app.py, outils_du_client) :
#   annonces     les annonces du site (lot 7.2), pour un gestionnaire
#   partenaires  le registre des partenaires, leurs demandes, leurs recherches gardées (lot 7.4), pour un gestionnaire
#   visiteurs    les réponses aux visiteurs, l'envoi à un contact, les numéros bloqués (lot 7.4), pour un gestionnaire
#   vitrine      chercher dans la vitrine, sans prix ni adresse : l'outil d'un partenaire
#   accueil      chercher les biens publics, transmettre un contact, poser une question au courtier : ceux d'un visiteur
#   marche       les portails, la veille, le carnet des prix au m², le suivi des zones (lot 7.5), pour un gestionnaire
#   travail      les règles apprises en le corrigeant, le point, ses capacités (lot 7.6), pour un gestionnaire
#   notes        les notes du courtier dans la gestion : lire, ajouter, compléter, corbeille (14.12.2026), pour un
#                gestionnaire qui a aussi les annonces (plusieurs notes d'un coup passent par confirmer_action)
GROUPES_OUTILS = ("rappels", "immobilier", "annonces", "partenaires", "visiteurs", "vitrine", "accueil", "marche", "travail", "notes",
                  "connecteurs")


class Role(Strict):
    """Ce qu'un rôle reçoit en plus des consignes de l'agent : ses consignes à lui, et ses outils.

    `accueil` : le premier message à une personne de ce rôle, mot pour mot, par langue ({"fr": …, "en": …}) ;
    envoyé par le noyau (noyau/accueil.py), seule retouche permise : son prénom après le premier mot."""

    consignes: str = Field(default="", max_length=12000)
    outils: tuple[Literal["rappels", "memoire", "immobilier", "annonces", "partenaires", "visiteurs", "vitrine", "accueil", "marche", "travail",
                          "notes", "connecteurs"], ...] = ("rappels",)
    # Ses connecteurs, parmi ceux du client (Config.composio.outils) ; None : tous, et le champ n'est pas écrit, comme
    # `presentation`. Un nom que le client n'a pas, ou a débranché, ne donne rien.
    connecteurs: tuple[str, ...] | None = Field(default=None, max_length=40, exclude_if=lambda v: v is None)
    accueil: dict[str, str] = {}
    # Les phrases fixes du noyau (excuse, vocal non compris, trop de messages, rappel) au tutoiement (M4).
    tutoiement: bool = False
    # Les réactions d'humeur (🎉 une vente, 😂 une blague, 💪 un coup dur) : complices, sobres, ou celles de l'agent (None).
    humeur: Literal["aucune", "complice", "sobre"] | None = None
    # Les plafonds de ce rôle : tours par personne et par jour (None : 100, sans limite pour un gestionnaire), et par
    # dix minutes (None : 20 ; 0 : sans limite) (D9).
    par_jour: int | None = Field(default=None, ge=1, le=10000)
    par_dix_minutes: int | None = Field(default=None, ge=0, le=1000)
    # Le prénom tiré du profil WhatsApp, redit dans le Contexte de chaque tour (D11).
    prenom_du_profil: bool = False
    # Les personnes connues de ce rôle, reconnues à un mot de leur profil WhatsApp : {mot: prénom à employer}
    # ({"anne": "Anne", "annette": "Anne", "paul": "Paul"}). Le Contexte dit qui écrit (audit du 17.11.2026).
    noms_du_profil: dict[str, str] = Field(default={}, max_length=20)
    # Ce que l'oral sait de plus de ces personnes (« elle le vouvoie, et parle de Greg à la troisième personne »).
    oral: str = Field(default="", max_length=2000)
    # Les paragraphes d'une réponse qui redisent l'accueil déjà parti, par motifs (expressions régulières) (D11).
    accueil_redit: tuple[str, ...] = Field(default=(), max_length=10)

    @field_validator("connecteurs")
    @classmethod
    def connecteurs_valides(cls, v: tuple[str, ...] | None) -> tuple[str, ...] | None:
        return v if v is None else noms_valides(v)

    @field_validator("oral")
    @classmethod
    def oral_sans_artefacts(cls, v: str) -> str:
        if re.search(r"[\u2014\u2013\u00b7]", v):
            raise ValueError("Pas de tiret long ni de point médian.")
        return v

    @field_validator("accueil_redit")
    @classmethod
    def motifs_redit(cls, v: tuple[str, ...]) -> tuple[str, ...]:
        return tuple(motif_valide(m) for m in v)

    @field_validator("consignes")
    @classmethod
    def sans_artefacts(cls, v: str) -> str:
        if re.search(r"[\u2014\u2013\u00b7]", v):
            raise ValueError("Pas de tiret long ni de point médian.")
        return v

    @field_validator("accueil")
    @classmethod
    def accueils(cls, v: dict[str, str]) -> dict[str, str]:
        for langue, texte in v.items():
            if not re.fullmatch(r"[a-z]{2}", langue) or not isinstance(texte, str) or not 10 <= len(texte) <= 1500:
                raise ValueError("accueil : {code de langue: texte de 10 à 1500 caractères}")
            if re.search(r"[\u2014\u2013\u00b7]", texte):
                raise ValueError("Pas de tiret long ni de point médian.")
        return v


class Roles(Strict):
    """Les personnes qui écrivent à l'agent, par rôle (noyau/roles.py). Sans rôles, tout le monde parle au même agent.

    gestionnaire : les gens du client (leurs numéros dans le secret GESTIONNAIRES, jamais ici) ;
    partenaire   : ceux que le client a inscrits (table megga_partenaires) ;
    visiteur     : toute autre personne ; sans ce rôle, un visiteur n'est pas servi (refus, une fois par jour s'il est réglé).
    Un numéro bloqué par le client n'est jamais lu.
    """

    gestionnaire: Role | None = None
    partenaire: Role | None = None
    visiteur: Role | None = None
    refus: str | None = Field(default=None, max_length=1000)


# Les réglages de Gestion que `essai_comptes` limite à quelques comptes. `panneau`, `envois` et `envoi_match` n'en sont pas :
# la gestion les ouvre elle-même, compte par compte (ses listes acces/alix-panneau-comptes.json, acces/envois-comptes.json et
# acces/envoi-match-comptes.json).
REGLAGES_EN_ESSAI = ("recherches_nouvelles",)


class Gestion(Strict):
    """La gestion du site du client (son API /api/gestion), que les outils des packs appellent au nom d'un
    gestionnaire. La clé est un secret (GESTION_CLE), jamais ici. `sites` : les biens dont l'identifiant
    commence par ce préfixe ont leur propre site."""

    url: str = Field(pattern=r"^https://[a-z0-9.-]+(:\d+)?$")
    sites: dict[str, str] = {}
    # Les noms que les textes d'une annonce ne doivent jamais porter (les gens de l'équipe, l'agent).
    noms_interdits: tuple[str, ...] = ()
    # Le modèle de fiche PDF du client (fiche/modeles/<modèle> : ses polices et son logo), s'il en a un.
    fiche: str | None = Field(default=None, pattern=r"^[a-z0-9][a-z0-9-]{0,62}$")
    # Le formulaire « Nouvelle annonce » publié chez Meta (WhatsApp Flow), s'il y en a un.
    formulaire_annonce: str | None = Field(default=None, pattern=r"^\d{6,30}$")
    # Les sites (préfixes de `sites`) dont les biens sont publics : un visiteur en voit le prix et le lien. Ceux
    # du site principal et des autres sites se présentent avec leur prix, sans lien (décision du 18.12.2026).
    publics: tuple[str, ...] = ()
    # Le site principal, s'il s'ouvre au public et se referme comme les autres (porte_site) : {nom: adresse publique}.
    # Son nom n'est le préfixe d'aucun bien (Greg, 16.11.2026 : « geneve », fspgeneva.com).
    principal: dict[str, str] = Field(default={}, max_length=1)
    # Le prénom du courtier, tel que les textes écrits par le code le nomment aux visiteurs et aux partenaires (« <prénom> a
    # bien reçu votre demande… », « <prénom> vous transmet la fiche… ») ; sans lui, « notre courtier ».
    courtier: str | None = Field(default=None, pattern=r"^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’ -]{0,39}$")
    # Les gestionnaires se tutoient : rappelé dans le Contexte de chaque tour, même si l'historique les vouvoie.
    tutoiement: bool = False
    # Le prénom du gestionnaire à qui l'agent transmet ce qu'il ne sait pas faire (transmettre_demande) : son numéro est
    # celui du gestionnaire dont le nom WhatsApp porte ce prénom. Sans lui, l'agent ne promet aucune transmission.
    relais: str | None = Field(default=None, pattern=r"^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’ -]{0,39}$")
    # Le panneau d'Alix est en service dans la gestion du site : recherche_client écrit le suivi d'une recherche (statut,
    # dernier contact, relance), et un bien envoyé par confirmer_envoi s'inscrit dans la recherche du client. Éteint, les
    # outils restent ceux d'avant, à l'octet près. Hors de l'essai (essai_comptes) : la gestion dit quels comptes l'ont.
    panneau: bool = False
    # Le journal de la page « Alix » (GET /site/journal : noms, numéros et textes des visiteurs) n'est rendu qu'au compte
    # signé d'un gestionnaire, comme le reste du panneau. À allumer dès que la gestion signe cet appel : la clé du site, posée
    # aussi sur les sites publics, ne suffit alors plus. Éteint, la clé seule passe encore, et le noyau le note ; le champ
    # n'est alors pas écrit, comme `presentation`.
    journal_signe: bool = Field(default=False, exclude_if=lambda v: not v)
    # Une recherche de client nouvelle (saisie dans la gestion ou dictée) annoncée au courtier dans les minutes qui suivent,
    # avec les biens qui y répondent, sinon ce qui se trouve en ligne ; et le message prêt pour le client, à son oui
    # (packs/immobilier/recherches.py). Éteint, rien de cela : le rapprochement de 8 h et 18 h seul, comme avant.
    recherches_nouvelles: bool = False
    # La gestion suit les biens envoyés aux clients (son module « envois ») : le courtier répond aux relances par
    # noter_reponse_envoi (packs/immobilier/relances.py). À allumer avec le module ; éteint, ni l'outil ni sa consigne.
    # Hors de l'essai (essai_comptes) : la gestion dit quels comptes l'ont, et ne pose de relance que pour eux.
    envois: bool = False
    # Le courtier envoie un bien à son client depuis l'écran Match de la gestion (POST /site/match,
    # packs/immobilier/bien_au_client.py) : la fiche composée, le message, les accusés de Meta et chaque état poussé à la
    # gestion. Hors des 24 heures, il part par le modèle Meta « bien » (« bien_en »). Éteint, la route répond 404 et rien ne se suit.
    # Hors de l'essai (essai_comptes) : la gestion dit quels comptes l'ont.
    envoi_match: bool = False
    # L'essai : les comptes de la gestion (ceux du secret GESTIONNAIRES) pour qui valent les `recherches_nouvelles`
    # quand elles sont allumées. Pour tout autre gestionnaire, elles sont éteintes (outils, consignes, Contexte, messages) ; une
    # relance d'envoi n'attend dans la gestion que si `envois` est éteint (plus d'un jour, elle passe en échec quand le compte
    # entre). Absente : pas d'essai, allumés pour tous. Vide : personne. La liste n'allume rien elle-même. Des adresses : à poser
    # dans l'atelier, jamais dans un fichier du dépôt, qui est public.
    essai_comptes: tuple[str, ...] | None = Field(default=None, max_length=50)

    def en_essai(self, compte: str | None) -> bool:
        """Les réglages en essai (REGLAGES_EN_ESSAI) valent-ils pour ce compte ? Sans liste, pour tous ; une liste vide, personne."""
        return self.essai_comptes is None or str(compte or "").strip().casefold() in {c.casefold() for c in self.essai_comptes}

    def pour(self, compte: str | None) -> Gestion:
        """La gestion telle qu'elle vaut pour ce compte : hors de la liste d'essai, ses réglages sont éteints. Le seul endroit
        qui en décide ; None, une personne sans compte."""
        if self.en_essai(compte) or not any(getattr(self, r) for r in REGLAGES_EN_ESSAI):
            return self
        return self.model_copy(update=dict.fromkeys(REGLAGES_EN_ESSAI, False))

    @field_validator("essai_comptes")
    @classmethod
    def comptes(cls, v: tuple[str, ...] | None) -> tuple[str, ...] | None:
        if v is None:
            return None
        if any(not c.strip() or len(c) > 200 for c in v):  # un compte vide ferait une liste qui ne sert personne sans le dire
            raise ValueError("essai_comptes : des comptes de la gestion, comme dans GESTIONNAIRES")
        return tuple(c.strip() for c in v)

    @field_validator("sites", "principal")
    @classmethod
    def adresses(cls, v: dict[str, str]) -> dict[str, str]:
        for prefixe, url in v.items():
            if not re.fullmatch(r"[a-z0-9-]{1,40}", prefixe) or not re.fullmatch(r"https://[a-z0-9.-]+", url):
                raise ValueError("sites, principal : {nom du site: adresse https du site}")
        return v

    @model_validator(mode="after")
    def publics_connus(self):
        if inconnus := [p for p in self.publics if p not in self.sites]:
            raise ValueError(f"publics : des préfixes de sites, inconnus : {', '.join(inconnus)}")
        if communs := set(self.principal) & set(self.sites):
            raise ValueError(f"principal : un nom déjà pris par sites : {', '.join(communs)}")
        return self


class Remplacement(Strict):
    """Un remplacement au point d'envoi (noyau/typographie.py, Remplaceur) : chaque texte qui part sur WhatsApp, une
    légende, une variable de modèle, une liste, et ce que dit la voix. Un motif (expression régulière, sans casse) et
    ce qui le remplace (vide : il disparaît)."""

    motif: str = Field(min_length=1, max_length=300)
    par: str = Field(default="", max_length=80)

    @field_validator("motif")
    @classmethod
    def motif_lisible(cls, v: str) -> str:
        return motif_valide(v)


class Historique(Strict):
    """Ce que l'agent relit de la conversation (D1) : les derniers tours, et l'oubli après une inactivité."""

    tours: int = Field(default=12, ge=2, le=100)
    # Après tant d'heures sans message, la conversation repart à neuf (ce qui s'y disait rejoint le fil) ; vide : jamais.
    inactivite: float | None = Field(default=None, gt=0, le=24 * 30)


class Memoire(Strict):
    """La mémoire durable de l'agent (D2). Sans outils : celle d'Agno, qu'il tient lui-même, toute relue à chaque tour.
    Avec : retenir, oublier, souvenirs (noyau/memoire.py), et à chaque tour les souvenirs utiles, tous jusqu'à `montres`."""

    outils: bool = False
    montres: int = Field(default=40, ge=5, le=200)


class Oral(Strict):
    """Ce qu'un vocal dit (noyau/oral.py, D3)."""

    # La consigne de la réécriture pour l'oral, propre au client ; vide : celle du noyau.
    consignes: str = Field(default="", max_length=12000)
    # Une référence (de bien, de dossier) ne se lit jamais : elle part par écrit après le vocal. Un motif (expression régulière).
    references: str | None = Field(default=None, max_length=300)

    @field_validator("consignes")
    @classmethod
    def sans_artefacts(cls, v: str) -> str:
        if re.search(r"[\u2014\u2013\u00b7]", v):
            raise ValueError("Pas de tiret long ni de point médian.")
        return v

    @field_validator("references")
    @classmethod
    def motif_references(cls, v: str | None) -> str | None:
        return motif_valide(v) if v else v


class Photos(Strict):
    """Les photos reçues (D6) : combien le modèle en voit par tour, et leur description, gardée pour les tours suivants."""

    max: int = Field(default=5, ge=1, le=10)
    # Le petit modèle (Modeles.juge) dit en une ligne ce qu'on voit sur chacune ; la ligne reste dans l'historique.
    decrire: bool = False
    # Ce qu'il doit y regarder, propre au client ; vide : la consigne du noyau.
    consigne: str = Field(default="", max_length=3000)


class ReglageRappels(Strict):
    """Les rappels (D4) : l'heure d'un rappel demandé sans heure (vide : minuit), et les rappels prévus dans le Contexte."""

    heure: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    contexte: bool = False


def motif_valide(v: str) -> str:
    """Une expression régulière lisible, qui ne trouve jamais une chaîne vide (elle remplacerait partout)."""
    try:
        r = re.compile(v, re.I)
    except re.error as e:
        raise ValueError(f"motif illisible : {e}") from None
    if r.fullmatch(""):
        raise ValueError("un motif qui ne trouve jamais une chaîne vide")
    return v


class ReglageApi(Strict):
    """L'entrée par API (noyau/api.py)."""

    # Tours par jour pour tous les logiciels ensemble ; vide : API_JOUR quand l'agent a aussi WhatsApp, sinon le plafond du
    # client seulement (noyau/garde.py, Plafond).
    par_jour: int | None = Field(default=None, ge=1, le=10000)
    # Jetons neufs par jour pour tous les logiciels ensemble ; vide : JETONS_API_JOUR (noyau/garde.py), avec ou sans WhatsApp.
    # Vide, il n'est pas écrit, comme `presentation`.
    jetons_jour: int | None = Field(default=None, ge=10_000, le=1_000_000_000, exclude_if=lambda v: v is None)
    # Les connecteurs du client (sa messagerie, son agenda) qui servent aussi aux personnes venues par API (Config.par_api),
    # par leurs noms. Vide : aucun, et le champ n'est pas écrit, comme `presentation`.
    connecteurs: tuple[str, ...] = Field(default=(), max_length=40, exclude_if=lambda v: not v)

    @field_validator("connecteurs")
    @classmethod
    def connecteurs_valides(cls, v: tuple[str, ...]) -> tuple[str, ...]:
        return noms_valides(v)


class Config(Strict):
    version: int = VERSION
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{1,62}$")
    nom_agent: str = Field(min_length=1, max_length=40)
    # Le métier de l'agent ; il borne les packs qu'on peut lui activer. Avant l'entreprise, qui en dépend.
    metier: Literal["general", "immobilier", "clone"] = "general"
    # Vide seulement pour un clone (noyau/config_clone.py), qui n'a pas d'entreprise.
    entreprise: str = Field(default="", max_length=120, exclude_if=lambda v: v == "", validate_default=True)
    zone: Literal["suisse", "europe", "etats-unis", "client"]
    langue: str = Field(default="fr", pattern=r"^[a-z]{2}$")
    fuseau: str = "Europe/Zurich"
    ton: str = Field(default="chaleureux et professionnel", max_length=200)
    consignes: str = Field(default="", max_length=8000)
    # L'entreprise dite par le client lui-même (son activité, ses horaires, ses services), notée par l'agent d'accueil
    # (atelier/accueil.py) ou réglée par le client : ajoutée aux consignes, sans jamais toucher à celles de MEGGA.
    # Vide, elle n'est pas écrite : une configuration sans présentation reste lisible par une image d'avant ce champ
    # (une installation chez le client, un conteneur pas encore redémarré).
    presentation: str = Field(default="", max_length=2000, exclude_if=lambda v: v == "")
    modeles: Modeles = Modeles()
    # Facultatif : un agent branché seulement par API (un logiciel, noyau/api.py) n'a pas de numéro.
    # Une configuration sans WhatsApp demande une image qui la connaît (SANS_WHATSAPP_SCHEMA).
    whatsapp: WhatsApp | None = None
    # Vide, elle n'est pas écrite, comme `presentation`.
    api: ReglageApi | None = Field(default=None, exclude_if=lambda v: v is None)
    voix: Voix = Voix()
    # Les modèles Meta du client, par usage (« rappel », « relance »).
    modeles_meta: dict[str, ModeleMeta] = {}
    # Un 👀 sur le message quand un tour traîne, retiré à la réponse.
    reactions: bool = True
    # Les réactions d'humeur de l'agent sans rôles, et par défaut de ses rôles (Role.humeur) (M7).
    humeur: Literal["aucune", "complice", "sobre"] = "aucune"
    # Ce qui part sur WhatsApp ou se dit passe par ces remplacements (un nom qui ne doit jamais sortir).
    remplacements: tuple[Remplacement, ...] = Field(default=(), max_length=20)
    historique: Historique = Historique()
    memoire: Memoire = Memoire()
    oral: Oral = Oral()
    photos: Photos = Photos()
    rappels: ReglageRappels = ReglageRappels()
    # Un vocal non transcrit, une position, un autocollant, une fiche contact : passés au modèle, qui répond lui-même,
    # au lieu d'une phrase fixe (M4, D13).
    pieces_au_modele: bool = False
    # Une réponse qui s'arrête au milieu d'une phrase (« Oui je transmets votre ») est réécrite par un dernier appel (M2).
    reprendre_coupees: bool = False
    # Le fil (noyau/fil.py) : ce qui sort de l'historique se fond dans un résumé relu à chaque tour.
    fil: bool = False
    # Le mot du matin (packs/immobilier/bonjour.py) : chaque jour à cette heure (« 08:00 », heure du client), un
    # message d'encouragement plein de bonne humeur à chaque gestionnaire, qui peut l'arrêter ou changer l'heure.
    bonjour: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    # La section du métier clone (version 2) ; absente pour les entreprises.
    clone: Clone | None = Field(default=None, exclude_if=lambda v: v is None)
    # Les packs actifs (« immobilier »), et les outils de Composio choisis par MEGGA (« connecteurs », noyau/composio.py).
    outils: tuple[Literal["immobilier", "connecteurs"], ...] = ()
    composio: ReglageComposio | None = None
    # Le catalogue du pack immobilier : « demo:<nom> » ou un flux https de l'agence.
    catalogue: str | None = Field(default=None, pattern=r"^(demo:[a-z0-9-]{1,60}|https://\S{4,500})$")
    # Les rôles des personnes (gestionnaires, partenaires, visiteurs) ; sans eux, un seul agent pour tous.
    roles: Roles | None = None
    # La gestion du site du client, pour les outils qui agissent en son nom.
    gestion: Gestion | None = None
    # Les portails de son marché (outils du marché).
    marche: Marche | None = None

    @model_validator(mode="before")
    @classmethod
    def metier_par_defaut(cls, d):
        # Une configuration d'avant le métier : celui de ses packs.
        if isinstance(d, dict) and "metier" not in d and "immobilier" in (d.get("outils") or ()):
            d = {**d, "metier": "immobilier"}
        avant_clone(cls, d)
        return d

    @model_validator(mode="after")
    def outils_du_metier(self):
        verifier_clone(self)
        hors = [o for o in self.outils if o not in METIERS[self.metier]]
        for r in self.les_roles().values():
            hors += [o for o in r.outils if o not in ("rappels", "memoire") and o not in OUTILS_DES_ROLES[self.metier] and o not in hors]
        if hors:
            raise ValueError(f"Ces outils ne vont pas avec ce métier : {', '.join(hors)}.")
        # Les outils qui agissent au nom d'un compte de gestion ne vont qu'aux gestionnaires.
        for nom, r in self.les_roles().items():
            if nom != "gestionnaire" and (pris := [o for o in r.outils if o in OUTILS_GESTIONNAIRE]):
                raise ValueError(f"Ces outils sont ceux des gestionnaires, pas du rôle {nom} : {', '.join(pris)}.")
            # Plusieurs notes à la corbeille se confirment par confirmer_action, un outil d'annonces.
            if "notes" in r.outils and "annonces" not in r.outils:
                raise ValueError("Les outils de notes vont avec ceux d'annonces (la confirmation de plusieurs notes à la corbeille).")
        return self

    def pour(self, compte: str | None) -> Config:
        """La configuration telle qu'elle vaut pour ce compte de la gestion (Gestion.pour)."""
        gestion = self.gestion.pour(compte) if self.gestion is not None else None
        return self if gestion is self.gestion else self.model_copy(update={"gestion": gestion})

    def par_api(self) -> Config:
        """La configuration telle qu'elle vaut pour une personne venue par API (noyau/api.py) : chacun n'y garde de ses
        connecteurs que ceux que MEGGA ouvre (api.connecteurs) ; sans aucun, le groupe « connecteurs » s'en va, dans `outils`
        comme dans un rôle. Le seul endroit qui en décide."""
        ouverts = set(self.api.connecteurs) if self.api is not None else set()
        roles = self.les_roles()
        if all(ouverts.issuperset(self.connecteurs_de(r)) for r in (None, *roles.values())):
            return self

        def outils(qui: Config | Role, role: Role | None) -> dict:
            garde = not ouverts.isdisjoint(self.connecteurs_de(role))
            return {"outils": tuple(o for o in qui.outils if garde or o != "connecteurs")}

        change = outils(self, None)
        if roles:
            change["roles"] = self.roles.model_copy(update={n: r.model_copy(update=outils(r, r)) for n, r in roles.items()})
        if restent := tuple(s for s in self.composio.outils if s in ouverts):
            change["composio"] = self.composio.model_copy(update={"outils": restent})
        return self.model_copy(update=change)

    def connecteurs_de(self, role: Role | None) -> tuple[str, ...]:
        """Les connecteurs que reçoit ce rôle, ou l'agent sans rôles (None)."""
        if self.composio is None or "connecteurs" not in (role.outils if role is not None else self.outils):
            return ()
        return tuple(s for s in self.composio.outils if role is None or role.connecteurs is None or s in role.connecteurs)

    def les_roles(self) -> dict[str, Role]:
        """Les rôles réglés : {nom: rôle}, vide sans rôles."""
        if self.roles is None:
            return {}
        return {n: r for n in ("gestionnaire", "partenaire", "visiteur") if (r := getattr(self.roles, n)) is not None}

    @field_validator("entreprise")
    @classmethod
    def entreprise_nommee(cls, v: str, info: ValidationInfo) -> str:
        # Seul un clone n'a pas d'entreprise ; l'erreur reste attachée au champ, comme avant le métier clone.
        if not v and info.data.get("metier") != "clone":
            raise PydanticCustomError("string_too_short", "String should have at least 1 character", {"min_length": 1})
        return v

    @field_validator("fuseau")
    @classmethod
    def fuseau_connu(cls, v: str) -> str:
        """Un fuseau faux arrêterait le conteneur au démarrage : refusé ici, avec un message clair."""
        from zoneinfo import ZoneInfo

        try:
            ZoneInfo(v)
        except (ValueError, KeyError, OSError):
            raise ValueError("fuseau inconnu : par exemple Europe/Zurich") from None
        return v

    @field_validator("version")
    @classmethod
    def version_connue(cls, v: int) -> int:
        if v not in (VERSION, VERSION_CLONE):
            raise ValueError(f"version de configuration {v} inconnue (attendue : {VERSION}, ou {VERSION_CLONE} pour un clone)")
        return v

    @field_validator("consignes", "presentation", "ton", "nom_agent", "entreprise")
    @classmethod
    def sans_artefacts(cls, v: str) -> str:
        if re.search(r"[\u2014\u2013\u00b7]", v):
            raise ValueError("Pas de tiret long ni de point médian.")
        return v


def manques(conf: Config) -> list[str]:
    """Ce qui empêche une configuration valide de servir (l'atelier et le pilotage la refusent)."""
    m = []
    if ("immobilier" in conf.outils or any("immobilier" in r.outils for r in conf.les_roles().values())) and not conf.catalogue:
        m.append("le pack immobilier attend son catalogue (réglage de MEGGA)")
    if any(o in OUTILS_GESTION for r in conf.les_roles().values() for o in r.outils) and conf.gestion is None:
        m.append("les outils d'annonces, de partenaires et de visiteurs attendent la gestion du site (réglage de MEGGA)")
    if any("marche" in r.outils for r in conf.les_roles().values()) and conf.marche is None:
        m.append("les outils du marché attendent les portails de ses régions (réglage de MEGGA)")
    if ("connecteurs" in conf.outils or any("connecteurs" in r.outils for r in conf.les_roles().values())) and conf.composio is None:
        m.append("les connecteurs attendent leurs outils Composio (réglage de MEGGA)")
    return m


def lire(source: str | Path | dict) -> Config:
    """Une configuration depuis un fichier YAML ou JSON, un texte JSON ou un dict."""
    if isinstance(source, dict):
        return Config.model_validate(source)
    texte = str(source)
    if texte.lstrip().startswith("{"):
        return Config.model_validate(json.loads(texte))
    chemin = Path(texte)
    donnees = yaml.safe_load(chemin.read_text(encoding="utf-8"))
    if not isinstance(donnees, dict):
        raise ValueError(f"{chemin} : une configuration est un objet")
    return Config.model_validate(donnees)


if __name__ == "__main__":  # python -m noyau.config clients/x.yaml : la configuration validée, en JSON
    import sys

    print(json.dumps(lire(sys.argv[1]).model_dump(), ensure_ascii=False))
