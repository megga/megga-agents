"""L'API de l'atelier. Pas d'écran : l'interface viendra au dernier lot et ne fera que l'appeler.

Variables d'environnement (jamais dans le dépôt) :
  DATABASE_URL       la base de l'atelier (versions des configurations, jetons des clients)
  ADMIN_TOKEN        le jeton de MEGGA (le même que celui de la porte)
  PORTE_URL          l'adresse de la porte, pour l'annuaire et les conteneurs
  ANTHROPIC_API_KEY, GOOGLE_API_KEY, DEEPSEEK_API_KEY   les modèles, pour le mode d'essai
  ESSAIS_DIR         facultatif : le dossier des bases d'essai
  TELNYX_API_KEY     la clé de MEGGA chez Telnyx, pour GET /fournisseurs/soldes seulement ; sans elle, son solde est indisponible (null)
  ELEVENLABS_API_KEY la clé de MEGGA chez ElevenLabs : les extraits de voix de l'accueil et GET /fournisseurs/soldes ; sans elle,
                     le solde d'ElevenLabs est indisponible (null)
  PILOTAGE_CLE       la clé privée de pilotage : elle signe les ordres des installations hors Cloudflare
  STRIPE_CLE         la clé secrète de Stripe (forfaits, recharges) ; sans elle, les routes de Stripe répondent 503
  STRIPE_SIGNATURE   le secret qui signe les événements de Stripe (POST /stripe)
  INTERNE_TOKEN      le jeton des routes internes, posé par la porte (/interne/exporter)
  MEGGA_RECOPIE, MEGGA_SAUVEGARDES_CLE   posés par la porte pour une base sur l'option B (phase 5 de la base)

Rôles, par le jeton (Authorization: Bearer …) :
  MEGGA   ADMIN_TOKEN : tous les clients, tous les réglages
  client  un jeton délivré par MEGGA : son seul agent, les réglages simples
  client  aussi : ADMIN_TOKEN avec l'en-tête X-Megga-Client (la console, au nom d'un client, avec ses droits)
  Avec ADMIN_TOKEN, X-Megga-Membre (facultatif) : l'identifiant du membre de la console qui agit, noté au journal du moteur

Routes (toutes sous /atelier) :
  GET   /catalogue                              métiers, outils, zones, modèles, réglages du client
  GET   /gabarits                               les modèles par métier, prêts à marcher
  GET   /clients                                les clients et leur état (MEGGA : tous ; client : le sien) ;
                                                « ecart » : l'annuaire de la porte ne sert pas la version en service
  POST  /clients                                MEGGA : un nouveau client, d'une configuration complète
                                                ou d'un modèle par métier (gabarit, identité, prénom) ; « parrain » :
                                                un code de parrainage facultatif, ignoré s'il ne vaut pas (dit dans
                                                « parrainage » et « parrainage_motif ») ; « fiche » et « pays » facultatifs,
                                                vérifiés avant la création
  GET   /clients/{id}                           un client, sa version en service, sa configuration, sa fiche et son logo,
                                                et sa devise (« devise » : celle de la fiche, sinon celle de son pays)
  PUT   /clients/{id}/pays                      MEGGA : le pays du client (code ISO à deux lettres, ou null)
  PATCH /clients/{id}/fiche                     MEGGA : les champs donnés de la fiche de l'entreprise (atelier/fiche.py)
  GET   /clients/{id}/logo                      le logo (l'image elle-même), MEGGA ou le client
  PUT   /clients/{id}/logo                      MEGGA : {type, donnees} un logo PNG, JPEG ou WebP en base64, 512 Ko au plus
  DELETE /clients/{id}/logo                     MEGGA : supprime le logo
  GET   /clients/{id}/versions                  l'historique
  GET   /clients/{id}/versions/{v}              une version et sa configuration
  POST  /clients/{id}/valider                   valide des changements sans rien enregistrer
  POST  /clients/{id}/versions                  une nouvelle version (brouillon), d'après une base
  POST  /clients/{id}/gabarit                   une nouvelle version d'après un modèle par métier et un prénom
  POST  /clients/{id}/versions/{v}/essai        l'agent de cette version répond, hors WhatsApp
  POST  /clients/{id}/versions/{v}/activer      mise en service (ou retour à une version publiée)
  POST  /clients/{id}/reprise                   MEGGA : reprendre la main (ou la rendre)
  POST  /clients/{id}/jetons                    MEGGA : un jeton pour le client, montré une fois
  DELETE /clients/{id}/jetons                   MEGGA : retire tous les jetons du client

Entrée par API (zones de la porte ; MEGGA ou le client) : les clés des logiciels, gardées en empreinte
dans la base du client, jamais dans l'atelier. Hors Cloudflare, elles se créent chez le client
(python -m noyau.cles).
  GET   /clients/{id}/cles                      les clés, sans empreinte
  POST  /clients/{id}/cles                      {logiciel, par_minute?} une clé, montrée une fois
  DELETE /clients/{id}/cles/{cle}               retire une clé, tout de suite

Connecteurs de Composio (atelier/routes_composio.py, noyau/composio.py) :
  GET   /clients/{id}/composio/comptes          les comptes connectés par le client, sans jeton
  POST  /clients/{id}/composio/lien             MEGGA : {auth_config, retour?} le lien où le client connecte un compte

Ce que l'accueil propose (atelier/routes_propositions.py) : voix à écouter, outils à brancher
  GET|PUT /propositions, POST /clients/{id}/voix/{voix}/extrait, GET /clients/{id}/outils, POST …/outils/{outil}/lien
L'agent d'accueil des entreprises (atelier/routes_accueil.py, atelier/accueil.py) : MEGGA ou le client
  GET   /clients/{id}/accueil                   ce qu'il a noté (notes, modèle, prénom, brouillon) et la présentation
  POST  /clients/{id}/accueil                   un tour de conversation en AG-UI, la réponse au fil de l'eau
  PUT   /clients/{id}/accueil/reglages          {sujet, texte} ou {prenom} : corriger d'un geste ce qui est noté (lot E4.2)
  POST  /clients/{id}/accueil/preparer          le brouillon tiré de ce qui est noté, comme preparer_agent

Suivi (lu dans le conteneur du client, qui se réveille s'il dormait) :
  GET   /clients/{id}/suivi[?jours=7]           état, activité (tours, personnes, modèles, voix) ;
                                                coûts pour MEGGA seulement
  GET   /clients/{id}/conversations[?limite=]   le client seulement : les personnes qui ont écrit
  GET   /clients/{id}/conversations/{personne}  le client seulement : les derniers échanges avec elle
  GET   /clients/{id}/alertes[?jours=7]         échecs, pannes du conteneur, écart avec l'annuaire
  GET   /tarifs, PUT /tarifs                    MEGGA : les tarifs des modèles et de la voix
  GET   /depassement, PUT /depassement          MEGGA : la marge et les taux du paiement à l'usage (routes_depassement)
  PUT   /clients/{id}/depassement               MEGGA ou le client : ce qui se passe une fois ses conversations épuisées
  GET   /forfaits, /abonnements, …              MEGGA : les forfaits et les clients payants (atelier/routes_forfaits.py)
  GET   /clients/{id}/abonnement              MEGGA ou le client : son abonnement, sans revenu ni coût (lot E4.3)
  GET|PUT /clients/{id}/contrat, POST …/stripe/facturer, …/resilier, …/reprendre, GET …/factures, POST …/factures/{f}/payee
                                              la facturation d'une entreprise (atelier/routes_facturation.py)
  GET   /clients/{id}/parrainage, …             MEGGA ou le client : son parrainage ; MEGGA : /parrainages, le réglage
                                                (atelier/routes_parrainage.py, docs/parrainage.md)
  GET   /releves[?jours=7]                      MEGGA : le relevé chiffré de tous les agents, jour par jour (92 au plus),
                                                avec coûts, écart et agents silencieux (aucun conteneur réveillé)
  GET   /alertes, PUT /alertes/regles, …       MEGGA : les alertes envoyées (atelier/routes_alertes.py) : règles à
                                                seuils sur le relevé, destinations, évaluation toutes les 5 minutes
  GET   /fournisseurs/soldes                    MEGGA : le solde restant de Telnyx et d'ElevenLabs, 5 minutes en mémoire (atelier/soldes.py)
  GET   /moteur[?page=&resultats=&depuis=…]     MEGGA : le journal du moteur de tous les clients (installations, gestes
                                                sur la base, envois refusés), par pages de 50 (atelier/moteur.py)

Installations hors Cloudflare (chez le client, zone suisse), pilotées par un canal sortant et signé :
  GET   /installations                          MEGGA : les installations et leur dernier état
  GET   /clients/{id}/installation              l'installation, ses derniers ordres et le journal du pilotage
  PUT   /clients/{id}/installation              MEGGA : {cle_publique} remise par l'installation (mise en service)
  DELETE /clients/{id}/installation             MEGGA : révoque sa clé
  POST  /clients/{id}/installation/image        MEGGA : {version, image} une version d'image proposée
  Pour ces zones, activer dépose un ordre signé ; le suivi et les alertes viennent du dernier relevé
  du pilote ; les conversations ne quittent jamais l'installation.

Le pilote d'une installation (requête signée de sa clé, transmise par la porte, sans jeton) :
  POST  /pilotage/releve                        son état et son suivi ; la réponse porte les ordres à remettre

La porte seule (le jeton interne ; jamais transmis depuis l'extérieur) :
  POST  /interne/exporter                       {genre, cle_publique, effacements} un export chiffré de la base vers le seau
                                                des exports, sous l'option B seulement (plan de la base, 5.11 et 6.4)

La base de l'atelier garde son propriétaire, « megga » (le nom de son objet dans la porte) : l'export le porte, l'import et
le retour arrière le comparent ; une base qui en garde un autre n'est pas celle de l'atelier, il ne démarre pas.
"""

from __future__ import annotations

import asyncio
import contextlib
import hmac
import json
import logging
import os
import re
import tempfile
import time
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

from fastapi import APIRouter, Body, Depends, FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, Response
from pydantic import ValidationError

from noyau import pilotage as pilotages
from noyau import stockage
from noyau.app import CLES
from noyau.config import SANS_WHATSAPP_SCHEMA, Config

from . import devises, fiche, gabarits, pays, propositions, regles, routes_accueil, routes_alertes, routes_propositions, routes_cles, routes_composio, routes_facturation, routes_forfaits, routes_installations, routes_soldes, routes_stripe
from . import routes_depassement, routes_parrainage
from . import moteur as journal_moteur
from . import routes_suivi
from .alertes import Etats as EtatsAlertes
from .couts import Tarifs
from .essai import essayer
from .evenements import Evenements
from .forfaits import Abonnements, lire_catalogue
from .parrainage import Parrainages
from .parrainage import apres_rattachement, attendre_les_envois
from .stripe import Stripe, adresse_api
from .pilotage import TAILLE as TAILLE_RELEVE
from .pilotage import Pilotage
from .porte import Porte, PorteErreur
from .regles import Refus
from .releves import JOURS_LUS_MAX, rassembler
from .versions import Versions

log = logging.getLogger("megga.atelier")
ID = re.compile(r"^[a-z0-9][a-z0-9-]{1,62}$")
# L'identifiant du compte d'un membre de la console (Better Auth) : lettres, chiffres, « _ » et « - », 64 au plus.
MEMBRE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
ESSAIS_PAR_JOUR = 200  # essais (mode d'essai) par agent et par jour
# Le propriétaire de la base de l'atelier : le nom de son objet dans la porte (porte/src/index.js, atelierDe), réservé dans
# l'annuaire (aucun client ne peut s'appeler ainsi).
PROPRIETAIRE = "megga"
CONVERSATION = re.compile(r"^[A-Za-z0-9_-]{1,40}$")


def trop_ancienne(agent: dict | None, schema_minimum: int) -> bool:
    """L'agent d'une installation, d'après son dernier relevé, sert-il une image d'avant ce schéma de nos tables ?
    Inconnu (pas de relevé, agent muet) : on ne sait pas, faux ; l'installation jugera l'ordre elle-même."""
    schema = (agent or {}).get("schema")
    return isinstance(schema, int) and not isinstance(schema, bool) and schema < schema_minimum


@dataclass(frozen=True)
class Identite:
    role: str  # « megga » ou « client »
    client: str | None = None
    console: bool = False  # le client à travers la console de MEGGA (X-Megga-Client), pas un jeton confié à un logiciel
    # Le membre de la console qui agit (X-Megga-Membre, l'identifiant de son compte), noté au journal du moteur ; seulement
    # avec le jeton de MEGGA. Vide pour un script ou un client.
    membre: str | None = None


async def bd(f, *a, **k):
    """Un appel à la base, hors de la boucle : une lecture lente ne gèle pas les autres requêtes."""
    return await run_in_threadpool(f, *a, **k)


def creer(env: dict[str, str] | None = None, db=None, porte=None, principal_essai=None,
          transport_alertes=None, transport_stripe=None, transport_composio=None, transport_elevenlabs=None,
          transport_telnyx=None) -> FastAPI:
    """Les arguments nommés remplacent les vrais services (essais du code)."""
    from noyau.environnement import charger

    env = charger(dict(os.environ if env is None else env))
    os.environ.setdefault("AGNO_TELEMETRY", "false")
    admin = env.get("ADMIN_TOKEN", "")
    if not admin:
        raise RuntimeError("ADMIN_TOKEN manquant")
    if not env.get("DATABASE_URL"):
        raise RuntimeError("DATABASE_URL manquante")
    stockage.migrer(env["DATABASE_URL"])
    # Comme le noyau : une base qui garde un autre propriétaire n'est pas celle de l'atelier (une adresse mal posée), il
    # n'y écrit pas ; une base qui n'en garde aucun (celle d'avant la phase 5) reçoit le sien.
    if stockage.poser_proprietaire(env["DATABASE_URL"], PROPRIETAIRE) not in (None, PROPRIETAIRE):
        raise RuntimeError("la base garde un autre propriétaire que l'atelier : vérifier DATABASE_URL")
    versions = Versions(db if db is not None else stockage.base_agno(env["DATABASE_URL"]))
    jetons = stockage.Jetons(env["DATABASE_URL"])
    reglages = stockage.Reglages(env["DATABASE_URL"])
    fiches = fiche.Fiches(env["DATABASE_URL"])
    if porte is None and env.get("PORTE_URL"):
        porte = Porte(env["PORTE_URL"], admin)
    cles = {k: env.get(k, "") for k in CLES}
    essais = Path(env.get("ESSAIS_DIR") or Path(tempfile.gettempdir()) / "megga-essais")
    # La clé qui signe les ordres des installations hors Cloudflare ; illisible, l'atelier sert le reste.
    cle_pilotage = None
    if env.get("PILOTAGE_CLE"):
        try:
            cle_pilotage = pilotages.cle_privee(env["PILOTAGE_CLE"])
        except pilotages.PilotageRefuse:
            log.error("PILOTAGE_CLE illisible : aucun ordre de pilotage ne sera signé")
    canal = Pilotage(env["DATABASE_URL"], cle_pilotage)
    pilote_fenetres = (1, 7, 30)  # les périodes que le pilote calcule (pilote/service.py, FENETRES)
    # Une mise en service à la fois par client (l'atelier est un seul processus).
    verrous: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
    essais_du_jour: dict[tuple[str, str], int] = {}  # en mémoire : l'atelier est un seul processus

    def identite(requete: Request) -> Identite:
        jeton = (requete.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        if jeton and hmac.compare_digest(jeton.encode(), admin.encode()):
            membre = requete.headers.get("x-megga-membre")
            if membre is not None and not MEMBRE.fullmatch(membre):
                raise Refus(400, "X-Megga-Membre : l'identifiant du compte d'un membre")
            # La console de MEGGA agit au nom d'un client (son espace client) : avec les droits de ce client, rien de plus.
            pour = requete.headers.get("x-megga-client")
            if pour is not None:
                if not ID.fullmatch(pour):
                    raise Refus(400, "X-Megga-Client : l'identifiant d'un client")
                return Identite("client", pour, console=True, membre=membre)
            return Identite("megga", membre=membre)
        client = jetons.client(jeton)
        if client:
            return Identite("client", client)
        raise Refus(401, "jeton refusé")

    def megga(qui: Identite) -> None:
        if qui.role != "megga":
            raise Refus(403, "réservé à MEGGA")

    def client_de(qui: Identite, ident: str) -> dict:
        """Le client, s'il existe et si ce rôle peut le voir (un client ne voit que le sien)."""
        if not ID.fullmatch(ident) or (qui.role == "client" and qui.client != ident):
            raise Refus(404, "client inconnu")
        c = versions.client(ident)
        if c is None:
            raise Refus(404, "client inconnu")
        return c

    def version_de(ident: str, numero: int) -> dict:
        v = versions.version(ident, numero)
        if v is None:
            raise Refus(404, "version inconnue")
        return v

    def resume(c: dict, derniere: int | None, etats: dict | None, installation: dict | None = None) -> dict:
        meta = c.get("metadata") or {}
        r = {
            "id": c["component_id"],
            "nom_agent": c.get("name"),
            "entreprise": c.get("description"),
            "version_en_service": c.get("current_version"),
            "derniere_version": derniere,
            "gere_par_megga": bool(meta.get("gere_par_megga")),
        }
        if etats is not None:
            a = etats.get(c["component_id"])
            r["annuaire"] = a
            # Une mise en service interrompue : la porte sert une autre version que l'atelier.
            r["ecart"] = a is not None and a.get("version") != c.get("current_version")
        if installation is not None:  # hors Cloudflare : ce que sert l'installation, d'après son dernier relevé
            r["installation"] = installation
            r["ecart"] = installation["ecart"]
        return r

    def installation_de(ident: str, courante: int | None) -> dict | None:
        inst = canal.installations.lire(ident)
        return canal.bref(inst, courante) if inst else None

    async def etats_porte(ident: str | None = None) -> dict | None:
        if porte is None:
            return None
        try:
            return await porte.etats(ident)
        except PorteErreur as e:  # l'état de la porte n'empêche pas de lister
            log.warning("porte injoignable : %s", stockage.message(e))
            return None

    def zone_en_service(ident: str) -> str | None:
        v = versions.en_service(ident)
        return (v["config"] or {}).get("zone") if v else None

    def zone_de(ident: str) -> str | None:
        """La zone du client : celle de sa version en service, sinon de sa dernière version."""
        v = versions.en_service(ident) or versions.derniere(ident)
        return ((v or {}).get("config") or {}).get("zone")

    def nouvelle(qui: Identite, ident: str, corps: dict) -> tuple[Config, int]:
        """La configuration d'une nouvelle version, d'après sa base (la dernière par défaut)."""
        base_n = regles.numero(corps.get("base"), "base")
        base = version_de(ident, base_n) if base_n is not None else versions.derniere(ident)
        if base is None:
            raise Refus(404, "aucune version de base")
        changements = corps.get("changements")
        conf = regles.appliquer(qui.role, base["config"], {} if changements is None else changements, zone_en_service(ident))
        if qui.role == "client" and isinstance(changements, dict) and "voix" in changements:
            # Le brouillon accepte aussi la voix de sa base (inchangée, renvoyée telle quelle) ; la mise en service, seulement
            # celle de la référence (refus_client).
            reference = reference_de(ident, versions.courante(ident))
            deja = (propositions.voix_de(base["config"]), propositions.voix_de((reference or {}).get("config")))
            if not propositions.voix_du_client(conf.voix.voix, propositions.lire(reglages), *deja):
                raise Refus(400, "Choisissez une voix dans la liste.")
        return conf, base["version"]

    def preparer(qui: Identite, ident: str, corps: dict) -> tuple[Config, int]:
        client_de(qui, ident)
        return nouvelle(qui, ident, corps)

    def reference_de(ident: str, courante: int | None) -> dict | None:
        """La version à laquelle on compare ce qu'un client met en service : celle en service, sinon celle de la création
        (un brouillon de MEGGA ne passe pas par une version que le client en dérive, relecture du 21.11.2026)."""
        if courante:
            return version_de(ident, courante)
        numeros = [x["version"] for x in versions.historique(ident)]
        return version_de(ident, min(numeros)) if numeros else None

    def refus_client(ident: str, config: dict, courante: int | None) -> str | None:
        """Pourquoi un client ne met pas lui-même cette configuration en service, ou None. Ses réglages de MEGGA sont
        comparés à ceux de la version en service, sinon (première mise en service) à ceux de la création : un brouillon
        de MEGGA ne passe pas par une version dérivée (relecture du 21.11.2026). Les outils de l'offre de MEGGA ne comptent
        pas : le client les prend lui-même (atelier/propositions.py), sauf pour ses partenaires et ses visiteurs."""
        if ((versions.client(ident) or {}).get("metadata") or {}).get("gere_par_megga"):
            return "MEGGA a repris la main sur cet agent : la mise en service passe par MEGGA"
        reference = reference_de(ident, courante)
        if reference is None:
            return None
        # L'offre d'aujourd'hui, et ce que l'accueil avait ajouté à la version de référence : un client qui retire un outil
        # que MEGGA a depuis ôté de l'offre ne change pas pour autant un réglage de MEGGA.
        offre = propositions.lire(reglages)
        permis = offre.slugs() | set(reference.get("accueil") or [])
        if regles.reglages_de_megga(config, permis) != regles.reglages_de_megga(reference["config"], permis):
            return ("cette version change des réglages de MEGGA (numéro WhatsApp, modèles Meta, gestion du site, consignes…) : "
                    "sa mise en service passe par MEGGA")
        if not propositions.voix_du_client(propositions.voix_de(config), offre, propositions.voix_de(reference["config"])):
            return "cette voix n'est pas une de celles que MEGGA propose : sa mise en service passe par MEGGA"
        # Sans rôles, les outils de l'offre vont d'avance à tous. Avec des rôles (les mêmes dans les deux versions : un réglage de
        # MEGGA), ce qui va à d'autres qu'au gestionnaire passe par elle.
        conf = regles.valider(config)
        if conf.les_roles() and regles.elargissement(regles.valider(reference["config"]), conf):
            return "cette version donne de nouveaux connecteurs à vos partenaires ou à vos visiteurs : sa mise en service passe par MEGGA"
        return None

    def voix_gardee(ident: str, base: dict) -> str | None:
        """La voix d'un brouillon du client qui n'en choisit pas (un modèle appliqué, l'accueil) : celle de la base si sa
        mise en service l'accepte, sinon celle de la référence (propositions.voix_sans_choix)."""
        reference = reference_de(ident, versions.courante(ident))
        return propositions.voix_sans_choix(propositions.voix_de(base), propositions.voix_de((reference or {}).get("config")),
                                            propositions.lire(reglages))

    def config_de(v: dict) -> Config:
        """La configuration d'une version, revalidée par le code en service ; complète."""
        conf = regles.valider(v["config"])
        if regles.manques(conf):
            raise Refus(409, "version incomplète", regles.manques(conf))
        return conf

    r = APIRouter(prefix="/atelier")

    @r.get("/catalogue")
    def catalogue(qui: Identite = Depends(identite)):
        return regles.catalogue()

    @r.get("/clients")
    async def lister(qui: Identite = Depends(identite)):
        if qui.role == "megga":
            tous, etats = await bd(versions.clients), await etats_porte()
        else:
            tous = [c for c in [await bd(versions.client, qui.client)] if c]
            etats = await etats_porte(qui.client)
        dernieres = await bd(versions.dernieres, {c["component_id"] for c in tous}) if tous else {}
        courantes = {c["component_id"]: c.get("current_version") for c in tous}
        installations = {i["client"]: i for i in await bd(canal.toutes, courantes)}
        lus, reglees = await bd(pays.tous, reglages), await bd(fiches.devises)
        du_catalogue = (await bd(lire_catalogue, reglages)).devise
        return {"clients": [{**resume(c, dernieres.get(c["component_id"]), etats, installations.get(c["component_id"])),
                             "pays": lus.get(c["component_id"]),
                             "devise": devises.de(reglees.get(c["component_id"]), lus.get(c["component_id"]), du_catalogue)}
                            for c in tous],
                "porte": etats is not None}

    @r.get("/gabarits")
    def liste_gabarits(qui: Identite = Depends(identite)):
        return {"gabarits": gabarits.lister()}

    def nouveau_client(corps: dict) -> dict:
        if corps.get("gabarit") is not None:
            donnees = gabarits.nouvelle_config(corps["gabarit"], corps.get("client"), corps.get("nom_agent"))
        else:
            donnees = corps.get("config") or {}
        conf = regles.valider(donnees)
        if versions.db.get_component(conf.id, include_deleted=True) is not None:
            raise Refus(409, "ce client existe déjà")
        return {"client": conf.id, **versions.creer(conf, "megga")}

    @r.post("/clients", status_code=201)
    async def creer_client(qui: Identite = Depends(identite), corps: dict = Body(...)):
        megga(qui)
        # La fiche et le pays de la fenêtre « Nouvelle entreprise », vérifiés avant la création : un champ refusé ne laisse
        # jamais un client créé à moitié.
        la_fiche = fiche.valider(corps["fiche"]) if corps.get("fiche") is not None else {}
        pays.verifier(corps.get("pays"))
        sortie = await bd(nouveau_client, corps)
        if la_fiche:
            sortie["fiche"] = await bd(fiches.changer, sortie["client"], la_fiche)
        if corps.get("pays") is not None:
            sortie["pays"] = await bd(pays.regler, reglages, sortie["client"], corps["pays"])
        if corps.get("parrain") in (None, ""):
            return sortie
        # Un code qui ne vaut pas n'empêche jamais la création : il est ignoré, et la réponse le dit.
        try:
            await bd(parrainages.rattacher, sortie["client"], corps["parrain"])
        except Refus as e:
            return {**sortie, "parrainage": "ignore", "parrainage_motif": e.message}
        await apres_rattachement(porte, parrainages, sortie["client"])
        return {**sortie, "parrainage": "rattache"}

    @r.get("/clients/{ident}")
    async def lire(ident: str, qui: Identite = Depends(identite)):
        c = await bd(client_de, qui, ident)
        courante = c.get("current_version")
        config = (await bd(version_de, ident, courante))["config"] if courante else None
        derniere = (await bd(versions.dernieres, {ident})).get(ident)
        # Hors de la configuration : le pays, la fiche de l'entreprise et ce qu'on sait de son logo (sans ses octets).
        autour = {"pays": (await bd(pays.tous, reglages)).get(ident), "fiche": await bd(fiches.lire, ident),
                  "logo": await bd(fiches.logo, ident)}
        # La devise de l'entreprise : celle de sa fiche, sinon celle du catalogue d'avant, sinon celle de son pays.
        autour["devise"] = devises.de(autour["fiche"]["devise"], autour["pays"], (await bd(lire_catalogue, reglages)).devise)
        if ((config or {}).get("zone") or await bd(zone_de, ident)) in regles.ZONES_PORTE:
            return {**resume(c, derniere, await etats_porte(ident)), **autour, "config": config}
        return {**resume(c, derniere, None, await bd(installation_de, ident, courante)), **autour, "config": config}

    def devise_effective(devise_fiche, son_pays) -> str:
        """La devise de l'entreprise (atelier/devises.py, de) : celle de sa fiche, sinon du catalogue d'avant, sinon du pays."""
        return devises.de(devise_fiche, son_pays, lire_catalogue(reglages).devise)

    def paie(ident: str) -> bool:
        """Un abonnement (réglé à la main ou par Stripe) ou une facture payée : sa devise ne change plus."""
        return ident in abonnements.tous() or abonnements.a_paye(ident)

    def figer_devise(ident: str, devise: str | None = None) -> None:
        """Dès qu'une entreprise paie, sa devise s'écrit dans sa fiche (la donnée, sinon l'effective) : le catalogue ni le
        pays ne la changent plus par ricochet. Une fiche qui en a déjà une reste telle quelle."""
        if fiches.lire(ident)["devise"] is None:
            fiches.changer(ident, {"devise": devise if devise in devises.DEVISES else
                                   devise_effective(None, pays.tous(reglages).get(ident))})

    def figer_devises_des_payeurs() -> None:
        """Avant un changement de devise du catalogue : chaque entreprise qui paie garde la sienne."""
        for ident in {*abonnements.tous(), *abonnements.payeurs()}:
            figer_devise(ident)

    @r.put("/clients/{ident}/pays")
    async def regler_pays(ident: str, qui: Identite = Depends(identite), corps: dict = Body(...)):
        """MEGGA : le pays du client sur la carte du monde (un code ISO à deux lettres, ou null). Une entreprise qui paie
        sans devise dans sa fiche y reçoit d'abord sa devise du moment : le pays ne la change jamais. Il est dans l'adresse de ses
        factures : il part aussi chez Stripe s'il la facture."""
        megga(qui)
        c = await bd(client_de, qui, ident)
        pays.verifier(corps.get("pays"))
        if await bd(paie, ident):
            await bd(figer_devise, ident)
        await facturation.avant_fiche(ident, c, {"pays": corps.get("pays")})
        return {"client": ident, "pays": await bd(pays.regler, reglages, ident, corps.get("pays"))}

    @r.patch("/clients/{ident}/fiche")
    async def regler_fiche(ident: str, qui: Identite = Depends(identite), corps: dict = Body(...)):
        """MEGGA : les champs donnés de la fiche de l'entreprise (null ou "" les vide, les autres restent) ; aucune version.
        La devise effective ne change plus dès un abonnement ou une facture payée (409) ; l'écrire telle quelle reste permis.
        Ce que ses factures portent (l'adresse, l'e-mail du responsable) part aussi chez Stripe s'il la facture."""
        megga(qui)
        c = await bd(client_de, qui, ident)
        changements = fiche.valider(corps)
        if "devise" in changements:
            son_pays = (await bd(pays.tous, reglages)).get(ident)
            avant = devise_effective((await bd(fiches.lire, ident))["devise"], son_pays)
            if devise_effective(changements["devise"], son_pays) != avant and await bd(paie, ident):
                raise Refus(409, f"devise : elle reste {avant} tant que l'entreprise a un abonnement ou une facture payée")
        await facturation.avant_fiche(ident, c, changements)
        return {"client": ident, "fiche": await bd(fiches.changer, ident, changements)}

    @r.get("/clients/{ident}/logo")
    def lire_logo(ident: str, qui: Identite = Depends(identite)):
        """Le logo lui-même : son vrai type, jamais deviné par le navigateur (nosniff), incapable de rien charger ni exécuter."""
        client_de(qui, ident)
        lu = fiches.image(ident)
        if lu is None:
            raise Refus(404, "aucun logo")
        return Response(lu[1], media_type=lu[0], headers={
            "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cache-Control": "private, no-cache"})

    @r.put("/clients/{ident}/logo")
    def poser_logo(ident: str, qui: Identite = Depends(identite), corps: dict = Body(...)):
        """MEGGA : {type, donnees} pose ou remplace le logo ; rend {type, octets, version}."""
        megga(qui)
        client_de(qui, ident)
        octets = fiche.verifier_logo(corps.get("type"), corps.get("donnees"))
        return {"client": ident, "logo": fiches.poser_logo(ident, corps["type"], octets)}

    @r.delete("/clients/{ident}/logo")
    def retirer_logo(ident: str, qui: Identite = Depends(identite)):
        megga(qui)
        client_de(qui, ident)
        return {"client": ident, "logo": None, "retire": fiches.retirer_logo(ident)}

    @r.get("/clients/{ident}/versions")
    def historique(ident: str, qui: Identite = Depends(identite)):
        client_de(qui, ident)
        return {"versions": versions.historique(ident)}

    @r.get("/clients/{ident}/versions/{numero}")
    def version(ident: str, numero: int, qui: Identite = Depends(identite)):
        client_de(qui, ident)
        return version_de(ident, numero)

    @r.post("/clients/{ident}/valider")
    def valider(ident: str, qui: Identite = Depends(identite), corps: dict = Body(...)):
        conf, base = preparer(qui, ident, corps)
        return {"base": base, "config": conf.model_dump(mode="json"), "manques": regles.manques(conf)}

    @r.post("/clients/{ident}/versions", status_code=201)
    def ajouter(ident: str, qui: Identite = Depends(identite), corps: dict = Body(...)):
        conf, base = preparer(qui, ident, corps)
        v = versions.ajouter(conf, qui.role, base)
        return {**v, "manques": regles.manques(conf)}

    @r.post("/clients/{ident}/gabarit", status_code=201)
    def depuis_gabarit(ident: str, qui: Identite = Depends(identite), corps: dict = Body(...)):
        """Un modèle par métier appliqué à ce client : son identité et les réglages de MEGGA restent."""
        client_de(qui, ident)
        base_n = regles.numero(corps.get("base"), "base")
        base = version_de(ident, base_n) if base_n is not None else versions.derniere(ident)
        if base is None:
            raise Refus(404, "aucune version de base")
        changements = gabarits.reglages_pour(corps.get("gabarit"), base["config"])
        if qui.role == "client" and not regles.consignes_de_gabarit(base["config"].get("consignes", "")):
            changements.pop("consignes")  # celles que MEGGA a écrites sur mesure restent (relecture du 16.11.2026, I2)
        # Un modèle ne change pas la voix : celle de la base ; pour un client, celle que sa mise en service acceptera.
        changements["voix"] = {"voix": voix_gardee(ident, base["config"]) if qui.role == "client"
                               else propositions.voix_de(base["config"])}
        if corps.get("nom_agent") is not None:
            changements["nom_agent"] = corps["nom_agent"]
        conf = regles.valider(regles.fusionner(base["config"], changements))
        regles.verifier_zone(conf, zone_en_service(ident))
        v = versions.ajouter(conf, qui.role, base["version"])
        return {**v, "gabarit": corps["gabarit"], "manques": regles.manques(conf)}

    @r.post("/clients/{ident}/versions/{numero}/essai")
    async def essai(ident: str, numero: int, qui: Identite = Depends(identite), corps: dict = Body(...)):
        await bd(client_de, qui, ident)
        v = await bd(version_de, ident, numero)
        message = corps.get("message")
        if not isinstance(message, str) or not message.strip() or len(message) > 4000:
            raise Refus(400, "message : un texte de 1 à 4000 caractères")
        conversation = str(corps.get("conversation") or "1")
        if not CONVERSATION.fullmatch(conversation):
            raise Refus(400, "conversation : lettres, chiffres, - et _")
        conf = config_de(v)
        role = corps.get("role")
        if role is not None and not isinstance(role, str):
            raise Refus(400, "role : gestionnaire, partenaire ou visiteur")
        # Un essai coûte des jetons de modèle comme une vraie conversation : borné par client et par jour.
        jour = time.strftime("%Y-%m-%d")
        n = essais_du_jour.get((ident, jour), 0)
        if n >= ESSAIS_PAR_JOUR:
            raise Refus(429, f"{ESSAIS_PAR_JOUR} essais par jour au plus pour un agent : la suite demain")
        essais_du_jour[(ident, jour)] = n + 1
        try:
            reponse = await essayer(conf, numero, message, conversation, cles, essais, principal=principal_essai, role=role)
        except ValueError as e:
            raise Refus(400, str(e)) from e
        await bd(versions.noter_essai, ident, numero)
        return {"version": numero, "conversation": conversation, "reponse": reponse}

    @r.post("/clients/{ident}/versions/{numero}/activer")
    async def activer(ident: str, numero: int, qui: Identite = Depends(identite), corps: dict | None = Body(None)):
        forcer = regles.oui_non((corps or {}).get("forcer"), False, "forcer")
        elargir = regles.oui_non((corps or {}).get("elargir"), False, "elargir")
        async with verrous[ident]:
            c = await bd(client_de, qui, ident)
            v = await bd(version_de, ident, numero)
            if qui.role == "client":
                if (c.get("metadata") or {}).get("gere_par_megga"):
                    raise Refus(403, "MEGGA a repris la main sur cet agent : la mise en service passe par MEGGA")
                if forcer:
                    raise Refus(403, "forcer : réservé à MEGGA")
                if elargir:
                    raise Refus(403, "elargir : réservé à MEGGA")
                if v["auteur"] == "megga" and v["etat"] == "brouillon":
                    # Un brouillon de MEGGA n'est pas encore validé : MEGGA le met en service elle-même (première mise en
                    # service comprise, quand rien ne sert de comparaison). Revenir à une version publiée reste permis.
                    raise Refus(403, "cette version a été préparée par MEGGA : sa mise en service passe par MEGGA")
            courante = c.get("current_version")
            if qui.role == "client" and courante != numero and (raison := await bd(refus_client, ident, v["config"], courante)):
                raise Refus(403, raison)
            if courante == numero and v["config"].get("zone") in regles.ZONES_PORTE:
                # Déjà en service dans l'atelier ; mais si l'annuaire en sert une autre (mise en service interrompue,
                # inscription à la main), la relancer remet les deux d'accord (relecture du 16.11.2026).
                a = ((await etats_porte(ident)) or {}).get(ident)
                if a is None or a.get("version") == courante:
                    raise Refus(409, "cette version est déjà en service")
            if v["etat"] == "brouillon" and v["essais"] == 0 and not forcer:
                raise Refus(409, "essayez d'abord cette version (mode d'essai)")
            conf = config_de(v)
            avant = await bd(version_de, ident, courante) if courante else None
            regles.verifier_zone(conf, (avant["config"] or {}).get("zone") if avant else None)
            if qui.role == "megga" and avant and not elargir:  # un client, lui, ne change pas les réglages de MEGGA (refus_client)
                try:
                    servie = regles.valider(avant["config"])
                except Refus:  # le code d'aujourd'hui ne la lit plus : MEGGA confirme tous les connecteurs de la nouvelle
                    log.warning("la version en service de %s ne se lit plus : comparée à un agent sans connecteur", ident)
                    servie = conf.model_copy(update={"composio": None})
                if plus := regles.elargissement(servie, conf):
                    raise Refus(409, f"cette version ouvre des connecteurs de plus : {', '.join(plus)} (confirmez avec elargir)", plus)
            if conf.zone not in regles.ZONES_PORTE:
                # Suisse et installation chez le client : un ordre signé, remis par le pilotage.
                return await activer_hors_porte(qui, ident, numero, courante, conf, v)
            if porte is None:
                raise Refus(503, "porte non réglée (PORTE_URL)")
            try:
                annuaire = await porte.activer(conf, numero)
            except PorteErreur as e:
                if e.statut == 0:
                    raise Refus(504, "la porte n'a pas répondu : vérifiez l'écart dans la liste des clients avant de relancer",
                                {"texte": e.texte}) from e
                raise Refus(502, "la porte a refusé la mise en service", {"statut": e.statut, "texte": e.texte}) from e
            try:
                await bd(versions.mettre_en_service, ident, numero, courante)
            except Exception as e:
                # L'annuaire sert déjà la nouvelle version : on le remet sur celle d'avant.
                log.error("mise en service de %s v%s interrompue : %s", ident, numero, stockage.message(e))
                retabli = False
                if avant is not None:
                    try:
                        await porte.activer(regles.valider(avant["config"]), courante)
                        retabli = True
                    except (PorteErreur, Refus):
                        pass
                raise Refus(500, "mise en service interrompue", {"annuaire_retabli": retabli}) from e
        return {"client": ident, "version_en_service": numero, "retour": v["etat"] == "publiee", "annuaire": annuaire}

    async def activer_hors_porte(qui: Identite, ident: str, numero: int, courante: int | None, conf: Config, v: dict) -> dict:
        """Hors Cloudflare (chez le client, zone suisse) : la version est mise en service dans l'atelier, puis
        un ordre signé part à l'installation à son prochain relevé. Une version déjà en service peut être
        renvoyée si l'installation ne la sert pas (refusée, en échec, expirée)."""
        if conf.presentation:
            # Une image d'avant ce champ refuserait toute la configuration (Config refuse les champs inconnus).
            raise Refus(409, "la présentation de l'entreprise n'est pas encore servie hors Cloudflare : retirez-la de cette version")
        if conf.api is not None:  # de même, la section vide comprise (config_a_envoyer l'envoie)
            raise Refus(409, "le réglage de l'API n'est pas encore servi hors Cloudflare : retirez-le de cette version")
        if any(r.connecteurs is not None for r in conf.les_roles().values()):
            raise Refus(409, "les connecteurs d'un rôle ne sont pas encore servis hors Cloudflare : retirez-les de cette version")
        if canal.cle is None:
            raise Refus(503, "clé de pilotage absente : l'atelier ne peut pas signer d'ordre (scripts/pilotage.py poser)")
        if conf.whatsapp is None:
            # Deux versions soutenues : l'image précédente exige un numéro et refuserait l'ordre.
            agent = (await bd(installation_de, ident, courante) or {}).get("agent")
            if trop_ancienne(agent, SANS_WHATSAPP_SCHEMA):
                raise Refus(409, f"l'installation sert l'image {agent.get('version')}, qui exige un numéro WhatsApp : installez d'abord une image récente")
        en_cours = await bd(canal.en_cours, ident, numero)
        if en_cours is not None:
            raise Refus(409, f"l'ordre {en_cours} porte déjà cette version à l'installation")
        if courante == numero:
            inst = await bd(installation_de, ident, courante)
            if inst is not None and inst["releve"] is not None and inst["ecart"] is not True:
                # Servie, ou état inconnu (l'agent n'a pas répondu au dernier relevé) : rien à renvoyer pour l'instant.
                raise Refus(409, "cette version est déjà en service" if inst["ecart"] is False
                            else "l'installation n'a pas dit quelle version elle sert : attendez son prochain relevé")
        else:
            try:
                await bd(versions.mettre_en_service, ident, numero, courante)
            except Exception as e:
                log.error("mise en service de %s v%s interrompue : %s", ident, numero, stockage.message(e))
                raise Refus(500, "mise en service interrompue") from e
        try:
            ordre = await bd(canal.deposer, ident, "config", {"version": numero, "config": pilotages.config_a_envoyer(conf)}, qui.role,
                             qui.membre)
        except Exception as e:
            log.error("ordre de %s v%s non déposé : %s", ident, numero, stockage.message(e))
            raise Refus(500, "version mise en service dans l'atelier, mais l'ordre n'est pas parti : relancez la mise en service") from e
        enregistree = await bd(canal.installations.cle, ident) is not None
        return {"client": ident, "version_en_service": numero, "retour": v["etat"] == "publiee",
                "annuaire": {"zone": conf.zone, "porte": False},
                "pilotage": {"ordre": ordre["numero"], "installation": enregistree}}

    @r.post("/clients/{ident}/reprise")
    def reprise(ident: str, qui: Identite = Depends(identite), corps: dict = Body(...)):
        megga(qui)
        client_de(qui, ident)
        meta = versions.regler(ident, gere_par_megga=regles.oui_non(corps.get("gere_par_megga"), True, "gere_par_megga"))
        return {"client": ident, "gere_par_megga": meta["gere_par_megga"]}

    @r.post("/clients/{ident}/jetons", status_code=201)
    def jeton(ident: str, qui: Identite = Depends(identite)):
        megga(qui)
        client_de(qui, ident)
        return {"client": ident, "jeton": jetons.creer(ident)}

    @r.delete("/clients/{ident}/jetons")
    def revoquer(ident: str, qui: Identite = Depends(identite)):
        megga(qui)
        client_de(qui, ident)
        return {"client": ident, "retires": jetons.revoquer(ident)}

    def lire_tarifs() -> Tarifs:
        return Tarifs.model_validate(reglages.lire("tarifs") or {})

    # Les clés d'API, le suivi et les installations hors Cloudflare : leurs modules de routes.
    routes_cles.monter(r, identite=identite, bd=bd, client_de=client_de, zone_de=zone_de, porte=porte)
    routes_composio.monter(r, identite=identite, megga=megga, bd=bd, client_de=client_de, cle=env.get("COMPOSIO_API_KEY"),
                           transport=transport_composio)
    routes_accueil.monter(r, identite=identite, bd=bd, client_de=client_de, versions=versions, reglages=reglages,
                          zone_en_service=zone_en_service, cles=cles, db_agno=versions.db, principal=principal_essai,
                          cle_composio=env.get("COMPOSIO_API_KEY"), transport_composio=transport_composio, refus_client=refus_client,
                          voix_gardee=voix_gardee)
    routes_propositions.monter(r, identite=identite, megga=megga, bd=bd, client_de=client_de, versions=versions,
                               reglages=reglages, cle_elevenlabs=env.get("ELEVENLABS_API_KEY"),
                               cle_composio=env.get("COMPOSIO_API_KEY"), transport_elevenlabs=transport_elevenlabs,
                               transport_composio=transport_composio)
    routes_soldes.monter(r, identite=identite, megga=megga, bd=bd, reglages=reglages, cle_telnyx=env.get("TELNYX_API_KEY"),
                         cle_elevenlabs=env.get("ELEVENLABS_API_KEY"), transport_telnyx=transport_telnyx,
                         transport_elevenlabs=transport_elevenlabs)
    routes_suivi.monter(r, identite=identite, bd=bd, client_de=client_de, zone_de=zone_de, porte=porte, versions=versions,
                        resume=resume, etats_porte=etats_porte, canal=canal, pilote_fenetres=pilote_fenetres,
                        lire_tarifs=lire_tarifs)
    routes_installations.monter(r, identite=identite, megga=megga, bd=bd, client_de=client_de, zone_de=zone_de, canal=canal,
                                versions=versions, verrous=verrous)
    journal_moteur.monter(r, identite=identite, megga=megga, bd=bd, canal=canal, porte=porte)

    @r.get("/releves")
    async def releves(requete: Request, qui: Identite = Depends(identite)):
        megga(qui)
        brut = requete.query_params.get("jours") or "7"
        if not re.fullmatch(r"[0-9]{1,2}", brut, re.ASCII) or not 1 <= int(brut) <= JOURS_LUS_MAX:
            raise Refus(400, f"jours : de 1 à {JOURS_LUS_MAX}")
        return await rassembler_tout(int(brut))

    async def rassembler_tout(jours: int) -> dict:
        """Le relevé de tous les agents, avec coûts, écart et silence (aucun conteneur réveillé)."""
        if porte is None:
            raise Refus(503, "porte non réglée (PORTE_URL)")
        try:
            lus = await porte.releves(jours)
        except PorteErreur as e:
            raise Refus(502, f"porte : {e.texte[:120]}") from e
        connus = {c["component_id"]: {"entreprise": c.get("description"), "version_en_service": c.get("current_version")}
                  for c in await bd(versions.clients)}
        return rassembler(lus, await bd(lire_tarifs), connus, time.time())

    routes_alertes.monter(r, identite=identite, megga=megga, bd=bd, reglages=reglages,
                          etats=EtatsAlertes(env["DATABASE_URL"]), porte=porte, rassembler_tout=rassembler_tout,
                          transport=transport_alertes, retards=lambda: abonnements.retards(),
                          demandes=lambda: {c: d["quand"] for c, d in abonnements.demandes().items()})
    abonnements = Abonnements(env["DATABASE_URL"])
    parrainages = Parrainages(env["DATABASE_URL"], reglages, abonnements)
    def devises_des_clients() -> dict[str, str]:
        """La devise de chaque client qui a un abonnement, une fiche ou un pays : la réglée, sinon celle du catalogue d'avant,
        sinon celle du pays (atelier/devises.py, de)."""
        reglees, lus, du_catalogue = fiches.devises(), pays.tous(reglages), lire_catalogue(reglages).devise
        return {c: devises.de(reglees.get(c), lus.get(c), du_catalogue) for c in {*reglees, *lus, *abonnements.tous()}}

    stripe = Stripe(env["STRIPE_CLE"], transport_stripe, adresse_api(env)) if env.get("STRIPE_CLE") else None
    facturation = routes_facturation.monter(r, identite=identite, megga=megga, bd=bd, reglages=reglages, abonnements=abonnements,
                                            client_de=client_de, stripe=stripe, devises=devises_des_clients, figer_devise=figer_devise,
                                            fiche_de=lambda ident: {**fiches.lire(ident), "pays": pays.tous(reglages).get(ident)})
    depassements = routes_depassement.monter(r, identite=identite, megga=megga, bd=bd, reglages=reglages, abonnements=abonnements,
                                             client_de=client_de, rassembler_tout=rassembler_tout, versions=versions,
                                             lire_tarifs=lire_tarifs, porte=porte, stripe=stripe,
                                             geste_client=routes_stripe.geste_client, devises=devises_des_clients)
    routes_forfaits.monter(r, identite=identite, megga=megga, bd=bd, reglages=reglages, regler_abonnement_paye=facturation.regler,
                           verifier_retrait=facturation.verifier_retrait,
                           abonnements=abonnements, client_de=client_de, rassembler_tout=rassembler_tout,
                           devises=devises_des_clients, figer_devise=figer_devise,
                           figer_devises_des_payeurs=figer_devises_des_payeurs, etat_depassement=depassements.etat_client,
                           avant_retrait=depassements.avant_retrait)
    routes_parrainage.monter(r, identite=identite, megga=megga, bd=bd, client_de=client_de, parrainages=parrainages, porte=porte)

    @r.get("/tarifs")
    def tarifs(qui: Identite = Depends(identite)):
        megga(qui)
        return lire_tarifs().model_dump()

    @r.put("/tarifs")
    def regler_tarifs(qui: Identite = Depends(identite), corps: dict = Body(...)):
        megga(qui)
        try:
            t = Tarifs.model_validate(corps)
        except ValidationError as e:
            raise Refus(422, "tarifs invalides", regles.erreurs(e)) from e
        reglages.ecrire("tarifs", t.model_dump())
        return t.model_dump()

    # Ce qui tourne pendant la vie du serveur : le rattrapage des événements de Stripe (routes_stripe), lancé au démarrage.
    au_demarrage: list = []

    @contextlib.asynccontextmanager
    async def vie(_):
        taches = [asyncio.create_task(f()) for f in au_demarrage]
        yield
        for t in taches:
            t.cancel()
        # Un e-mail du parrainage en cours d'envoi va au bout (quelques secondes au plus) : coupé, il repartirait au
        # redémarrage alors que la porte l'a peut-être envoyé (relecture de la seconde ronde).
        await attendre_les_envois(5.0)
        await asyncio.to_thread(parrainages.reprendre_les_retraits)

    app = FastAPI(title="megga-atelier", docs_url=None, redoc_url=None, openapi_url=None, lifespan=vie)
    app.state.versions = versions
    app.state.jetons = jetons

    @app.exception_handler(Refus)
    async def refus(_: Request, e: Refus):
        corps = {"erreur": e.message}
        if e.details is not None:
            corps["details"] = e.details
        return JSONResponse(corps, status_code=e.statut)

    @app.get("/sante")
    async def sante():
        from noyau.version import carte

        stripe_etat = {"rattrape": rattrapage.etat["rattrape"], **({"erreur": rattrapage.etat["erreur"]} if rattrapage.etat["erreur"] else {})}
        return {"ok": True, "service": "atelier", **carte(), "pilotage": canal.cle is not None, "stripe": stripe_etat}

    jeton_interne = env.get("INTERNE_TOKEN", "")

    @app.post("/interne/exporter")
    async def interne_exporter(requete: Request):
        """Un export chiffré de la base de l'atelier vers le seau des exports (plan de la base, 5.11 et 6.4), demandé par la
        porte (chaque nuit, ou à la demande) : {genre, cle_publique, effacements} ;
        rend {cle, octets, lignes, duree_s}. Sous l'option B seulement : la porte n'ouvre l'entrée des exports qu'alors."""
        recu = requete.headers.get("x-megga-interne", "")
        if not jeton_interne or not hmac.compare_digest(recu.encode(), jeton_interne.encode()):
            return JSONResponse({"erreur": "refusé"}, status_code=401)
        if env.get("MEGGA_RECOPIE") != "1":
            return JSONResponse({"erreur": "export chiffré : sous l'option B seulement"}, status_code=409)
        try:
            corps = json.loads(await requete.body() or b"{}")
        except ValueError:
            return JSONResponse({"erreur": "corps : du JSON"}, status_code=400)
        corps = corps if isinstance(corps, dict) else {}
        from noyau import sauvegarde

        try:
            cle = str(corps.get("cle_publique") or env.get("MEGGA_SAUVEGARDES_CLE", ""))
            return await asyncio.to_thread(sauvegarde.sauvegarder, env["DATABASE_URL"], str(corps.get("genre") or ""), cle,
                                           corps.get("effacements") or {}, PROPRIETAIRE)
        except (sauvegarde.ErreurSauvegarde, ValueError, OSError) as e:
            log.error("export en échec : %s", type(e).__name__)
            return JSONResponse({"erreur": f"export en échec : {str(e)[:120] if isinstance(e, sauvegarde.ErreurSauvegarde) else type(e).__name__}"}, status_code=503)

    @app.post("/pilotage/releve")
    async def releve(requete: Request):
        """Le relevé du pilote d'une installation : pas de jeton, une requête signée de sa clé."""
        # Lu par morceaux, borné : un corps trop gros est refusé sans être gardé en mémoire.
        corps = bytearray()
        async for morceau in requete.stream():
            corps += morceau
            if len(corps) > TAILLE_RELEVE:
                return JSONResponse({"erreur": "relevé trop gros"}, status_code=413)
        corps = bytes(corps)
        try:
            return await bd(canal.releve, "POST", "/pilotage/releve", requete.headers, corps)
        except pilotages.PilotageRefuse as e:
            log.warning("relevé refusé : %s", e)
            # Au pilote, l'heure et le rejeu se disent ; le reste (installation inconnue, révoquée, signature)
            # reste dans le journal de l'atelier : on ne peut pas sonder quelles installations existent.
            dicible = str(e) if str(e).startswith(("heure", "requête rejouée", "relevé")) else "installation non reconnue"
            return JSONResponse({"erreur": dicible}, status_code=401)

    # Stripe (atelier/routes_stripe.py) : sa route d'événements est hors de /atelier, sans jeton mais signée.
    rattrapage = routes_stripe.monter(app, r, identite=identite, megga=megga, bd=bd, reglages=reglages, abonnements=abonnements,
                                      client_de=client_de, rassembler_tout=rassembler_tout, stripe=stripe,
                                      secret=env.get("STRIPE_SIGNATURE"), registre=Evenements(env["DATABASE_URL"]),
                                      parrainages=parrainages, porte=porte, devises=devises_des_clients,
                                      figer_devise=figer_devise, depassements=depassements)
    au_demarrage.append(rattrapage.boucle)
    app.state.rattrapage = rattrapage
    app.include_router(r)
    return app


def principal() -> None:
    import uvicorn

    logging.basicConfig(level=logging.INFO)
    # Sous Litestream, comme le noyau : une requête qui traîne ne retient pas l'arrêt au-delà de 5 s (la dernière recopie
    # attend) ; un e-mail du parrainage en cours va au bout dans sa tâche (relecture de la troisième ronde).
    fin = {"timeout_graceful_shutdown": 5} if os.environ.get("MEGGA_RECOPIE") == "1" else {}
    uvicorn.run(creer(), host="0.0.0.0", port=int(os.environ.get("PORT", "8080")), access_log=False, **fin)
