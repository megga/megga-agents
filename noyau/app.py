"""Le serveur d'un agent : une image, un client par conteneur.

Variables d'environnement (jamais dans le dépôt) :
  CLIENT_CONFIG        la configuration du client, en JSON (ou CLIENT_CONFIG_FILE, un chemin)
  DATABASE_URL         la base du client (noyau/stockage.py)
  META_TOKEN           le jeton de l'app Meta, pour répondre
  META_APP_SECRET      la clé secrète de l'app Meta, pour vérifier la signature
  ANTHROPIC_API_KEY    Claude
  GOOGLE_API_KEY       Gemini, quand la configuration le choisit
  DEEPSEEK_API_KEY     le modèle de secours
  ELEVENLABS_API_KEY   facultatif : écouter les vocaux et répondre de vive voix
  CLOUDFLARE_BROWSER_TOKEN, CLOUDFLARE_ACCOUNT_ID   facultatifs : le rendu dans un navigateur d'une annonce lue d'après
                       son lien (jeton « Browser Rendering - Edit » et identifiant du compte)
  JWT_VERIFICATION_KEY facultatif : ouvre l'API d'AgentOS, protégée par jeton (console, mode 2)
  TRACES, TRACES_JOURS  « non » coupe les traces d'Agno ; leur durée de garde en jours (30)
  INTERNE_TOKEN        le jeton des routes internes (posé par la porte, propre à chaque client)
  MEGGA_INSTALLATION   « client » : installation chez le client (webhook direct, rappels sans porte,
                       licence exigée) ; sinon, derrière la porte de MEGGA
  META_VERIFY_TOKEN    chez le client : le jeton d'abonnement du webhook de Meta
  MEGGA_LICENCE        chez le client : la licence signée par MEGGA (noyau/licence.py)
  GESTIONNAIRES, GESTION_CLE  les gens du client et la clé de la gestion de son site (lot 7.1)
  SITE_CLE             facultatif : la clé du site du client pour /site/… (32 caractères au moins, lot 7.4)
  VOCAL_CLE            facultatif : la clé de /vocal, un vocal que l'agent dit de lui-même à un gestionnaire (32 caractères au moins)
  SITE_COMPTES         facultatif : {"compte de la gestion": "+41…"}, les comptes du panneau d'Alix de la gestion et leur
                       personne, un gestionnaire de GESTIONNAIRES (/site/conversation) ; illisible : aucun compte, l'agent sert
  SITE_PANNEAU_CLE     facultatif : la clé qui signe le compte du panneau (en-tête X-Gestion-Compte, /site/conversation),
                       la même valeur que GESTION_PANNEAU_CLE de la gestion, 32 caractères au moins, jamais SITE_CLE ;
                       absente, trop courte ou égale à SITE_CLE : le panneau est fermé, l'agent sert
Chaque secret peut aussi venir d'un fichier : <NOM>_FILE (noyau/environnement.py).

  PILOTAGE             le réglage du pilotage chez le client (non, suivi, complet), le même que celui du pilote

Avec PILOTAGE à suivi ou complet, la configuration servie est la dernière poussée par MEGGA et acceptée
(noyau/pilotage.py), revérifiée au démarrage, sinon CLIENT_CONFIG ; avec non, toujours CLIENT_CONFIG.
Quand le pilote en note une autre, l'agent finit ses tours et s'arrête : Compose ou Kubernetes le
relancent, et il la relit.

Routes :
  GET  /sante     l'état du conteneur, sans rien de privé
  GET  /whatsapp  l'abonnement du webhook de Meta (chez le client ; chez MEGGA, la porte s'en charge)
  POST /whatsapp  un webhook de Meta, transmis tel quel (corps et signature) ; sans numéro configuré, 404
  POST /api/messages  un logiciel parle à l'agent (clé du logiciel, noyau/api.py et docs/api.md) ; toujours en JSON
                      (no-store, nosniff)
  POST /site/bien      le site signale un bien entré en ligne {reference} : rapprochement et réseau (clé SITE_CLE)
  POST /site/demande   une demande d'information laissée sur une fiche du site (clé SITE_CLE)
  POST /site/acces     un avis du site sur ses accès nominatifs : une entrée, la veille d'une fin, des mots de passe
                       refusés {evenement, id, site, t, echeance?, echecs?} ; le courtier prévenu (clé SITE_CLE)
  POST /site/notes     le rappel d'une note posé, changé ou retiré dans la gestion {note} : la prochaine échéance relit
                       les rappels (clé SITE_CLE, 202 {signale: true})
  POST /site/recherche une recherche de client enregistrée dans la gestion {recherche} : les recherches nouvelles de chaque
                       compte relues et annoncées au courtier, l'identifiant ne sert que de déclencheur (clé SITE_CLE,
                       202 {signale: true} ; réglage gestion.recherches_nouvelles éteint : 202 {signale: false}, rien de fait)
  GET  /site/journal   qui a écrit à l'agent, pour la page « Alix » de la gestion ([?jours=], clé SITE_CLE ; le compte signé
                       d'un gestionnaire (X-Gestion-Compte) quand gestion.journal_signe est allumé)
  GET  /site/fiche-pdf la fiche PDF d'une annonce, pour la gestion du site (?slug=&version=marque|anonyme&langue=fr|en,
                       en-tête X-Gestion-Compte, clé SITE_CLE) : composée comme fiche_pdf, rendue en pièce jointe, rien sur WhatsApp
  POST /site/fiche-pdf?carte=1 {slug, version, langue, fiche} la carte des pages d'un brouillon de fiche, pour l'éditeur de
                       la gestion : {pages, hauteur_utile, carte, photos}, rien d'écrit (même clé, même en-tête ; 256 Kio au plus)
  POST /site/dictee    {mots?} une session de dictée en direct pour la gestion (noyau/dictee.py) : {jeton, adresse, mots, duree},
                       le jeton d'ElevenLabs à usage unique (clé SITE_CLE ; sans ELEVENLABS_API_KEY, 404)
  POST /site/dictee/propre {texte, mots?} le texte dicté remis au propre par le modèle principal : {texte} (clé SITE_CLE)
                       Les deux : en-tête X-Gestion-Compte facultatif, débit par client et par compte (429, Retry-After)
  POST /site/conversation {texte, tour?, pieces?, bien?, vu?} le panneau d'Alix de la gestion : un tour de la personne reliée au
                       compte (SITE_COMPTES), le même fil et la même mémoire que sur WhatsApp ; la réponse n'y part pas.
                       Sans tour : le tour attendu jusqu'au bout, {reponse, id, quand, cartes, liste} (vides), et un outil qui
                       envoie lui-même (fiche PDF, vidéo) écrit à la personne sur WhatsApp.
                       tour : 32 hexadécimaux tirés par la gestion, envoyés en x-alix-tour à chaque appel de la gestion
                       pendant le tour (noyau/panneau.py). Le tour part en tâche de fond (240 s au plus, 20 tours gardés,
                       un tour fini 10 minutes, 120 Mo de pièces des tours finis au plus), ce que les outils envoient à la personne y est gardé (panneau.Aiguillage),
                       et la route l'attend 20 s : fini, {reponse, id, quand, cartes, liste, pieces, messages} ; sinon 202
                       {en_cours: true} ; déjà lancé : 409 ; 20 tours en cours : 429. cartes : [{genre: bien|client, ref}],
                       quatre au plus ; liste : [slug], les biens montrés en cartes (montrer_biens), 25 au plus ;
                       pieces : [{n, genre: document|image|lien, nom, type, taille, legende, lien?}], sans
                       les octets ; messages : les textes gardés, mots de passe compris, rangés nulle part ailleurs.
                       pieces du corps (avec tour) : quatre au plus, {cle: p et 24 hexadécimaux, nom (120 caractères),
                       type: application/pdf | image/jpeg | image/png | image/webp}, numérotées comme des médias reçus
                       (« panneau:<compte>:<cle> », lues dans la gestion au nom du compte GESTIONNAIRES de la personne,
                       et seulement celles du compte signé du tour) ; sinon 400. bien : un slug ([a-z0-9][a-z0-9-]{0,119},
                       sinon 400), le bien choisi parmi des cartes : « Bien choisi : <slug> » précède le texte vu par le
                       modèle, le fil garde le texte seul. vu : un nombre de 0 à 1e11, sinon 400, le `quand` du dernier
                       message de l'agent à l'écran quand la personne a écrit celui-ci (0 : aucun) ; un oui écrit avant
                       l'aperçu d'une action ne la confirme pas
  GET  /site/conversation[?avant=] son fil, 30 messages par page : {messages: [{id, de, genre, texte, quand, echec?}], suite} ;
                       echec: true sur l'excuse d'un tour en échec, absent des autres messages
  GET  /site/conversation/tour?tour= un tour en tâche de fond : {en_cours: true, etapes: [{code, n}]}, puis ce que rend le
                       POST une fois fini (200, 503 avec reponse, 429) ; inconnu, arrêté, oublié ou d'une autre personne : 404
  GET  /site/conversation/piece?tour=&n= les octets d'une pièce d'un tour fini, sous son type (no-store) ; sinon 404
  POST /site/conversation/arreter {tour} la tâche du tour annulée, rien n'est envoyé ni écrit au fil : {arrete: true} ;
                       un tour déjà fini : {arrete: false} ; inconnu ou d'une autre personne : 404
  POST /site/conversation/trace {texte} un message d'Alix (500 caractères au plus) ajouté au fil, sans tour ni envoi
                       WhatsApp : {id, quand}
  GET  /site/rappels   ses rappels en attente, et envoyés ou différés des 7 derniers jours, 50 au plus, et l'heure d'un
                       rappel sans heure dite (celle du client) : {rappels: [{id, texte, quand, etat}], heure}
  GET  /site/appels   les visiteurs WhatsApp mis en relation avec le courtier ces 7 derniers jours, qui attendent son
                       appel : {appels: [{personne, nom, quand}]} (no-store)
  GET  /site/envoi     l'envoi préparé (envoyer_a_un_contact ; dans le panneau, repondre_visiteur et repondre_partenaire
                       aussi) ou en route : {envoi: {nom, numero, sujet, document, quand, slug, titre, mot_de_passe, texte,
                       depart} | null, issue}, titre : celui du bien ou null, mot_de_passe : vrai s'il part avec l'envoi, texte :
                       le message exact qui partira, sans le mot de passe, ou null, depart : null, en_cours ou incertain ; envoi
                       null au-delà de 15 minutes s'il n'a été ni préparé ni montré dans le panneau, sinon de 30 jours ;
                       issue : {quand, etat, nom, numero, slug, document, recherche?, incertain?, par, fini} | null, la dernière
                       connue, sept jours
  POST /site/envoi {geste: envoyer|annuler, quand?} le geste « Envoyer » ou « Annuler » de la gestion : le cœur de
                       confirmer_envoi, sans inscription dans la recherche du client (la gestion l'inscrit) : {etat: envoye |
                       ouverture | echec | incertain | bloque | plafond | change | annule | aucun, nom, numero, slug, document,
                       recherche?, incertain?} ; quand (un nombre, celui de GET /site/envoi) nomme l'envoi (à la milliseconde) :
                       déjà en route ou fini, son issue avec deja: true (etat en_cours tant qu'elle n'est pas connue) ; un
                       autre, aucun ; dans les deux cas rien ne part et rien n'est effacé
  POST /site/match {cle, slug, numero, langue: fr|en, variables: [deux textes], texte} un bien envoyé au
                       client depuis l'écran Match de la gestion (packs/immobilier/bien_au_client.py) : {etat, motif}. La réponse
                       vient avant l'envoi : en_route, ou echec et son motif (plafond, bloque, numero, equipe, partenaire, bien,
                       modele), et rien n'est alors gardé sous la clé ; la suite
                       se pousse à la gestion, POST /clients/correspondances/envoi/etat {cle, etat, motif, reponse}, etat :
                       en_route | incertain | echec | envoye | refuse | remis, sans jamais reculer dans cet ordre, motif : celui
                       d'echec (fiche et meta en plus) ou de refuse (numero ou meta), reponse : null | fiche | non. cle : 32
                       hexadécimaux tirés par la gestion ; connue, elle rend son état et rien ne repart ; celle d'un autre
                       compte : 409. gestion.envoi_match éteint : 404 ; la gestion injoignable : 502
                       Toutes : clé SITE_CLE, puis le compte signé par la gestion, en-tête X-Gestion-Compte
                       v3:<compte>:<exp>:<signature>, exp en secondes Unix, signature le HMAC-SHA256 hexadécimal (clé
                       SITE_PANNEAU_CLE) de v3, compte, exp, GET ou POST, la route sans paramètres (/site/conversation,
                       /site/conversation/tour, /site/rappels, /site/envoi…), le SHA-256 hexadécimal du texte
                       (POST /site/conversation et …/trace), du corps reçu tel quel (…/arreter, POST /site/envoi, /site/match) ou vide
                       (un GET), et les paramètres de l'adresse (requete_canonique : triés par nom puis par valeur, chaque
                       nom=valeur encodé comme encodeURIComponent, joints par &, vide sans paramètre), joints par des
                       retours à la ligne ; v2 (sans la ligne des paramètres) passe encore pendant la transition, noté
                       signature_v2 au journal ; en-tête absent, mal formé, signature fausse, échu, à plus
                       de 300 s, compte inconnu ou pas gestionnaire : 403, sans dire lequel. Les relectures (…/tour,
                       …/piece) et l'envoi ne comptent pas comme des tours
  POST /vocal          {numero, texte} un vocal que l'agent dit de lui-même à un gestionnaire (clé VOCAL_CLE)
  GET  /interne/cles             les clés des logiciels, sans empreinte (jeton INTERNE_TOKEN)
  POST /interne/cles             {id, logiciel, empreinte, par_minute, par_jour} une clé créée par l'atelier
  DELETE /interne/cles/{id}      retire une clé
  POST /interne/rappels  envoie les rappels échus, rend l'heure du prochain (jeton INTERNE_TOKEN)
  POST /interne/enveloppe  {vide} l'agent cesse de répondre aux visiteurs, ou reprend (jeton INTERNE_TOKEN)
  POST /interne/vider    attend la fin des tours en cours, avant un redémarrage (jeton INTERNE_TOKEN)
  POST /interne/oublier  {personne} sa conversation repart à neuf, le fil reste (jeton INTERNE_TOKEN)
  GET  /interne/rappels/{personne}   ses rappels en attente (jeton INTERNE_TOKEN)
  POST /interne/rappels/annuler      {personne, id} annule l'un d'eux (jeton INTERNE_TOKEN)
  GET  /interne/pont/questions       les questions à déposer et à fermer chez les clones des gestionnaires
                                     (docs/pont-agent-clone.md) (jeton INTERNE_TOKEN)
  POST /interne/pont/reponse         {ref, reponse} la réponse validée dans un clone, rendue au visiteur sans modèle :
                                     {etat: remise, gardee, deja, incertaine ou inconnue} (jeton INTERNE_TOKEN)
  GET  /interne/suivi[?depuis=]                 volumes, modèles, échecs (jeton INTERNE_TOKEN)
  GET  /interne/releve[?jours=]                 le relevé chiffré, jour par jour, sans texte ni numéro, et les envois refusés
                                                (code et titre de Meta) (jeton INTERNE_TOKEN)
  GET  /interne/suivi/conversations[?limite=]   les personnes qui ont écrit
  GET  /interne/suivi/conversations/{personne}  ses derniers messages, reçus et envoyés
  GET  /interne/suivi/alertes[?depuis=]         les échecs récents
  GET  /interne/diagnostics                     base, traces, purge, clés des modèles, outils, sans appel de modèle (jeton INTERNE_TOKEN)
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import hmac
import json
import logging
import math
import os
import re
import signal
import time
import traceback
import urllib.parse
from collections import OrderedDict

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy import text

from .stockage import message as _message  # le texte d'une erreur, sans données de la base
from . import api as entree_api
from . import base_locale
from . import dictee as dictees
from . import config as configuration
from . import credit
from . import garde
from . import licence as licences
from . import panneau
from . import phrases
from . import pilotage as pilotages
from . import stockage
from . import suivi as suivi_agent
from . import traces
from . import version as version_image
from . import humeur as humeurs
from .agent import construire, modele, relais
from .environnement import charger
from .oral import consignes as consignes_orales
from .memoire import Memoire
from .rappels import outils as outils_rappels
from .roles import PUBLIC, Personnes, lire_comptes_du_site, lire_gestionnaires
from .tour import API, ESSAI, EXCUSE, Conversations, en_echec  # noqa: F401 (EXCUSE et en_echec réexportés)
from .typographie import Remplaceur, nettoyer
from .voix import Voie
from .whatsapp import (FENETRE_S, FRAICHEUR_S, Expediteur, Media, SansWhatsApp, depart_incertain, entrant_de_json, entrant_en_json,
                       lire_accuses, lire_echecs, lire_entrants, signature_valide)

log = logging.getLogger("megga")
# L'attente du noyau sous SIGTERM quand Litestream recopie la base (option B) : la porte a déjà vidé les tours. Un seul
# délai pour la veille et les tours ; avec les 5 s d'uvicorn, 20 s, plus les 15 s de la dernière recopie : sous les 45 s
# de Litestream (noyau/amorce.py, SHUTDOWN_TIMEOUT).
DELAI_ARRET_RECOPIE = 15.0
# L'écart de recopie se relève toutes les 5 secondes sous Litestream (base_locale.RELEVE, plan 5.12).
ECHANTILLON_S = 5.0
# Les passages d'un effacement après le premier : ce qui s'écrit encore pour la personne hors de son tour, puis ce qu'écrit
# en finissant un envoi en route pour elle, coupé au plus tard après 300 secondes.
EFFACEMENT_REPASSE_S = (60.0, 330.0)
# Le brouillon d'une fiche envoyé par l'éditeur de la gestion (POST /site/fiche-pdf?carte=1) : 40 000 caractères de texte
# au plus pour le compositeur (CARACTERES_MAX), jusqu'à 4 octets chacun, ses blocs, ses 80 chemins de photo.
BROUILLON_FICHE_OCTETS = 256 * 1024
# Le panneau d'Alix de la gestion (/site/conversation) : un corps de 32 Kio au plus (4 000 caractères, jusqu'à 4 octets
# chacun en UTF-8, 6 pour un caractère de contrôle échappé en JSON), 30 messages par page, et les genres du fil qu'il
# montre (un vocal : sa transcription, ou le texte qu'Alix a dit ; un rappel envoyé en texte libre, lot 3 du panneau ; ce
# qu'Alix écrit d'elle-même au gestionnaire dans les 24 heures, sous son usage, lot 5 du panneau, décision 6 : le bonjour du
# matin, une demande d'un visiteur ou du site, une veille, un suivi de zone. Hors des 24 heures, l'envoi entre au fil sous
# « modele », sans son texte : le panneau ne le montre pas. « rapprochement » n'y est pas : 13 caractères, le genre du fil
# en prend 12 (stockage.Fil), son écriture échoue et rien n'entre au fil). `bien` (POST /site/conversation) : un slug.
# La trace d'une action (/site/conversation/trace) : 500 caractères au plus. Les rappels (/site/rappels) : ceux en
# attente, et les envoyés ou différés des 7 derniers jours, 50 au plus.
CORPS_CONVERSATION = 32 * 1024
PAGE_DU_PANNEAU = 30
GENRES_DU_PANNEAU = ("texte", "vocal", "rappel", "trace", "bonjour", "demande", "veille", "zone")
TRACE_MAX = 500
BIEN_CHOISI = re.compile(r"[a-z0-9][a-z0-9-]{0,119}")
# Le `vu` d'un message du panneau, en secondes depuis 1970 : au-delà, ce n'est pas une heure du fil.
VU_MAX = 1e11
# Les visiteurs WhatsApp mis en relation avec le courtier qui attendent son appel (GET /site/appels) : ceux des 7 derniers
# jours (Visiteurs.appels_attendus).
APPELS_JOURS = 7
RAPPELS_JOURS = 7
RAPPELS_DU_PANNEAU = 50
# Le compte signé du panneau (X-Gestion-Compte) : sa forme, la longueur de sa clé, l'avance qu'on tolère à l'échéance
# (la gestion signe pour 120 s ; au-delà de 300 s, ce n'est pas elle).
# v3 signe aussi les paramètres de l'adresse (lot 5 du panneau, décision 11) ; v2, sans eux, passe encore pendant la
# transition (journal signature_v2), le temps que la gestion qui signe v3 soit déployée.
COMPTE_SIGNE = re.compile(r"(v2|v3):([a-z0-9][a-z0-9._-]{0,79}):([1-9][0-9]{0,11}):([0-9a-f]{64})")
# Ce que encodeURIComponent laisse tel quel, en plus des lettres et des chiffres (la gestion encode ainsi).
NON_ENCODES = "-_.!~*'()"
CLE_PANNEAU_MIN = 32
AVANCE_DU_PANNEAU_S = 300
# Le tour du panneau en tâche de fond (lot 4 du panneau, décision 3) : la route attend 20 s, puis la gestion relit le tour ;
# un tour du panneau a 240 s (une fiche d'un bien hors du site lit les photos, rédige, compose) ; le registre garde 20 tours
# au plus par client, un tour fini 10 minutes.
ATTENTE_PANNEAU = 20
DELAI_PANNEAU = 240
TOURS_DU_PANNEAU = 20
GARDE_DU_TOUR_S = 600
# Les octets des pièces des tours finis gardés au registre, au plus (le conteneur a 1 Gio) : au-delà, les tours finis les plus
# anciens sont oubliés d'abord, et leur relecture rend 404, comme un tour oublié.
OCTETS_GARDES = 120 * 1024 * 1024
# Les pièces déposées dans le panneau (lot 4, décision 7) : quatre au plus par message, l'id de la gestion (p et 24
# hexadécimaux), un nom de 120 caractères au plus, et leur type, qui fait leur genre de média.
PIECES_DEPOSEES = 4
CLE_DE_PIECE = re.compile(r"p[0-9a-f]{24}")
NOM_DE_PIECE = 120
GENRE_DE_PIECE = {"application/pdf": "document", "image/jpeg": "image", "image/png": "image", "image/webp": "image"}
# Le media_id d'une pièce du panneau (« panneau:<compte>:<clé> ») se range sur 80 caractères (stockage.Medias).
MEDIA_ID_MAX = 80
EN_FOND: set = set()
CLES = ("ANTHROPIC_API_KEY", "GOOGLE_API_KEY", "DEEPSEEK_API_KEY")


class Deja:
    """Les identifiants de messages déjà traités : Meta renvoie un webhook en cas de doute."""

    def __init__(self, taille: int = 2000):
        self._vus: OrderedDict[str, None] = OrderedDict()
        self._taille = taille

    def nouveau(self, ident: str, garder=None) -> bool:
        if not ident:
            return True
        if ident in self._vus:
            return False
        self._vus[ident] = None
        if len(self._vus) > self._taille:
            self._vus.popitem(last=False)
        return True

    # Sans base, pas de boîte durable : rien à oublier ni à reprendre.
    def annuler(self, ident: str) -> None:
        self._vus.pop(ident, None)

    def commencer(self, idents) -> None:
        pass

    def oublier(self, idents) -> None:
        pass

    def reprendre(self, limite_s: float) -> tuple[list[str], int]:
        return [], 0


def requete_canonique(requete: Request) -> str:
    """Les paramètres de l'adresse comme la gestion les signe (signature v3, gestion/signature.mjs, requeteCanonique) :
    chaque nom et chaque valeur, décodés puis encodés comme encodeURIComponent, triés par nom puis par valeur (encodés,
    donc en ASCII : le même ordre en Python et en JavaScript), « nom=valeur » joints par &, vide sans paramètre."""
    paires = sorted((urllib.parse.quote(nom, safe=NON_ENCODES), urllib.parse.quote(valeur, safe=NON_ENCODES))
                    for nom, valeur in requete.query_params.multi_items())
    return "&".join(f"{nom}={valeur}" for nom, valeur in paires)


def configuration_en_parties(env: dict) -> str | None:
    """La configuration que la porte passe en parties (CLIENT_CONFIG_PARTIES, CLIENT_CONFIG_1 à _n) : Cloudflare limite
    une variable d'environnement d'un conteneur à 16 000 octets (porte/src/agent.js, variablesDeConfiguration)."""
    n = env.get("CLIENT_CONFIG_PARTIES")
    if not n:
        return None
    parties = [env.get(f"CLIENT_CONFIG_{i}") for i in range(1, int(n) + 1)]
    if any(p is None for p in parties):
        raise RuntimeError("CLIENT_CONFIG incomplète : une partie manque")
    return "".join(parties)


def outils_du_client(conf, rappels, groupes: tuple[str, ...] | None = None, services=None, relations=None, memoire=None,
                     connecteurs=None, choisis: tuple[str, ...] | None = None) -> list:
    """Les outils du noyau (rappels, et la mémoire si Memoire.outils) et ceux des packs que la configuration active ;
    `groupes` : ceux d'un rôle. `services` : ce dont les outils d'annonces ont besoin (packs/immobilier/annonces.py),
    s'ils sont branchés, selon les réglages de conf.gestion (Config.pour) ; `relations` : les partenaires et les visiteurs
    (packs/immobilier/relations.py) ; `connecteurs` : les outils de Composio du client (noyau/composio.py), sans lesquels le
    groupe « connecteurs » ne donne rien, et `choisis` : ceux de cet agent (Config.connecteurs_de), None pour tous."""
    du_role = groupes is not None
    groupes = ("rappels", *conf.outils) if groupes is None else groupes
    liste = outils_rappels(rappels, conf.fuseau, conf.rappels.heure) if "rappels" in groupes else []
    # Avec des rôles, la mémoire ne va qu'à ceux qui ont le groupe « memoire » (noyau/agent.py, memoire_du_role).
    if memoire is not None and (not du_role or "memoire" in groupes):
        liste += memoire.outils()
    if "annonces" in groupes:
        if services is None:
            raise RuntimeError("outils d'annonces sans gestion du site (Config.gestion et GESTION_CLE)")
        from packs.immobilier.annonces import outils as outils_annonces

        liste += outils_annonces(services, conf.gestion)
    if "notes" in groupes:
        if services is None:
            raise RuntimeError("outils de notes sans gestion du site (Config.gestion et GESTION_CLE)")
        from packs.immobilier.notes import outils as outils_notes
        from packs.immobilier.relances import outils as outils_relances

        liste += outils_notes(services) + outils_relances(services, conf.gestion)
    if set(groupes) & {"partenaires", "visiteurs", "vitrine", "accueil", "marche", "travail"}:
        if relations is None:
            raise RuntimeError("outils de partenaires et de visiteurs sans gestion du site (Config.gestion et GESTION_CLE)")
        liste += relations.outils(groupes, conf.gestion)
    if "connecteurs" in groupes and connecteurs is not None:
        liste += connecteurs.outils(choisis, conf.modeles.gemini())
    if "immobilier" in groupes:
        from packs.immobilier import Catalogue, outils as outils_immobilier

        if not conf.catalogue:
            raise RuntimeError("pack immobilier sans catalogue")
        liste += outils_immobilier(Catalogue(conf.catalogue))
    return liste


def _reecriture(conf, cles):
    """Le modèle qui réécrit une réponse pour l'oral : un agent sans mémoire ni outils."""
    from agno.agent import Agent

    nom = conf.modeles.petit()
    temperature = conf.modeles.temperature_oral
    oral = Agent(model=modele(nom, cles, temperature=temperature), fallback_config=relais(conf, cles, nom, temperature=temperature),
                 instructions=consignes_orales(conf), telemetry=False, markdown=False)

    async def reecrire(demande: str) -> str:
        sortie = await oral.arun(demande)
        if en_echec(sortie):
            raise RuntimeError("réécriture en échec")
        return getattr(sortie, "content", "") or ""

    return reecrire


def _resumeur(conf, cles):
    """Le modèle qui tient le fil (noyau/fil.py) : sans mémoire ni outils, Modeles.fil (sinon celui de l'oral)."""
    from agno.agent import Agent

    nom = conf.modeles.du_fil()

    async def resumer(consigne: str, demande: str) -> str:
        sortie = await Agent(model=modele(nom, cles), fallback_config=relais(conf, cles, nom), instructions=[consigne],
                             telemetry=False, markdown=False).arun(demande)
        if en_echec(sortie):
            raise RuntimeError("résumé en échec")
        return getattr(sortie, "content", "") or ""

    return resumer


def _juge(conf, cles):
    """Le juge des réactions d'humeur (noyau/humeur.py) : le petit modèle (Modeles.juge), sans mémoire ni outils."""
    from agno.agent import Agent

    nom = conf.modeles.juge()
    agents = {g: Agent(model=modele(nom, cles), fallback_config=relais(conf, cles, nom), instructions=[humeurs.consigne(g, conf.nom_agent, conf.entreprise)],
                       telemetry=False, markdown=False) for g in ("complice", "sobre")}

    async def juger(texte: str, genre: str) -> str:
        sortie = await agents[genre].arun(f"Message : « {texte[:2000]} »")
        return "" if en_echec(sortie) else humeurs.lire(getattr(sortie, "content", "") or "", genre)

    return juger


DECRIRE = """Voici des photos envoyées par la personne, numérotées dans l'ordre (1, 2, 3…). Pour chacune, dis en français, en une ligne de quinze mots au plus, ce qu'on y voit d'utile : l'objet, le lieu ou la pièce, l'état, ce qui frappe. Rien que ce qui se voit sur la photo : pas de supposition, pas de superlatif. Une photo floue, un plan ou une capture d'écran : dis-le simplement."""
DECRIRE_FORMAT = """Rends seulement un JSON : {"photos": ["ligne de la photo 1", "ligne de la photo 2", …]}, dans l'ordre."""


def _descripteur(conf, cles):
    """La description des photos reçues (Photos.decrire, D6) : le petit modèle, qui les voit ; une ligne par photo."""
    from agno.agent import Agent

    consigne = f"{conf.photos.consigne.strip() or DECRIRE}\n{DECRIRE_FORMAT}"
    nom = conf.modeles.juge()
    agent = Agent(model=modele(nom, cles), fallback_config=relais(conf, cles, nom), instructions=[consigne],
                  telemetry=False, markdown=False)

    async def decrire(images: list) -> list[str] | None:
        sortie = await agent.arun(f"{len(images)} photo(s).", images=images)
        if en_echec(sortie):
            return None
        brut = re.sub(r"^```(?:json)?\s*|\s*```$", "", str(getattr(sortie, "content", "") or "").strip())
        try:
            lignes = json.loads(brut).get("photos")
        except (ValueError, AttributeError):
            return None
        return [str(l) for l in lignes] if isinstance(lignes, list) else None

    return decrire


def _redactrice(conf, cles):
    """L'agent de la remise au propre d'une dictée (noyau/dictee.py) : le modèle principal, un agent à part, sans outils,
    base, mémoire ni historique (jamais l'agent d'Alix)."""
    from agno.agent import Agent

    from .dictee_consigne import CONSIGNE

    nom = conf.modeles.principal
    return Agent(model=modele(nom, cles, jetons=dictees.JETONS_SORTIE), fallback_config=relais(conf, cles, nom, jetons=dictees.JETONS_SORTIE),
                 instructions=[CONSIGNE], telemetry=False, markdown=False)


RELAIS_TEXTE_S = 180  # une longue traduction, avec la réflexion du secours


def _relais_texte(conf, cles):
    """Le secours des appels directs à Claude du pack immobilier (packs/immobilier/redaction.py) : async f(consigne, demande,
    maximum) -> texte, sans outils, base ni mémoire. None sans secours réglé, ou quand il est chez Claude lui aussi."""
    from agno.agent import Agent

    nom = conf.modeles.secours
    if not nom or nom.startswith("claude-"):
        return None

    async def relayer(consigne: str, demande: str, maximum: int) -> str:
        agent = Agent(model=modele(nom, cles, jetons=max(maximum, 4096)), instructions=[consigne], telemetry=False, markdown=False)
        sortie = await asyncio.wait_for(agent.arun(demande), RELAIS_TEXTE_S)
        if en_echec(sortie):
            raise RuntimeError("relais en échec")
        return getattr(sortie, "content", "") or ""

    return relayer


def ensemble(*contextes):
    """Plusieurs Contextes d'un tour (async f(personne) -> texte) en un seul ; None s'il n'y en a aucun."""
    fonctions = [f for f in contextes if f is not None]
    if not fonctions:
        return None

    async def contexte(personne: str) -> str:
        return "\n\n".join(t for t in [await f(personne) for f in fonctions] if t)

    return contexte


def creer(env: dict[str, str] | None = None, agent=None, expediteur=None, voie=None, contacts=None,
          reecrire=None, attente: float = 2.5, seuil_regard: float = 8.0, rappels=None,
          delai_vider: float = 100.0, journal=None, lecture=None, fil=None, cle_licence=None, cle_pilotage=None,
          quitter=None, cles_api=None, agents=None, personnes=None, medias=None, relations=None, differes=None,
          fil_tenu=None, juger=None, decrire=None, memoire=None, connecteurs=None, remettre=None) -> FastAPI:
    """Les arguments nommés remplacent les vrais services (essais) ; `cle_licence` et `cle_pilotage`, les clés
    publiques des licences et des ordres de MEGGA ; `quitter`, l'arrêt de l'agent pour relire sa configuration."""
    env = charger(dict(os.environ if env is None else env))
    os.environ.setdefault("AGNO_TELEMETRY", "false")
    source = env.get("CLIENT_CONFIG") or configuration_en_parties(env) or env.get("CLIENT_CONFIG_FILE")
    if not source:
        raise RuntimeError("CLIENT_CONFIG manquante")
    fichier = configuration.lire(source)
    chez_le_client = env.get("MEGGA_INSTALLATION") == "client"
    # Le pilotage est le choix du client : avec « non », MEGGA ne change rien, même ce qu'il avait poussé.
    pilotage_actif = (env.get("PILOTAGE") or "non").strip().lower() in ("suivi", "complet")
    url = env.get("DATABASE_URL", "")
    # Chez le client, pas de licence valide, pas de démarrage (vérifiée sans appel extérieur), avant de toucher
    # à la base ; une configuration poussée garde l'identifiant du fichier (noyau/pilotage.py, config_de).
    licence = licences.verifier(env.get("MEGGA_LICENCE", ""), fichier.id, cle=cle_licence) if chez_le_client else None
    # Sous Litestream (option B), la porte a déjà fini les tours par /interne/vider avant SIGTERM : l'arrêt est borné,
    # pour laisser à Litestream sa dernière recopie dans son propre délai (noyau/amorce.py, SHUTDOWN_TIMEOUT).
    sous_litestream = env.get("MEGGA_RECOPIE") == "1"
    delai_arret = min(delai_vider, DELAI_ARRET_RECOPIE) if sous_litestream else delai_vider
    if sous_litestream:  # la durée de la restauration au démarrage, mesurée par l'amorce (un SLI, plan 5.12)
        with contextlib.suppress(ValueError):
            base_locale.RELEVE.restauration_s = float(env.get("MEGGA_RESTAURATION_S") or "nan") if env.get("MEGGA_RESTAURATION_S") else None
    version_base = None
    if agent is None:
        if not url:
            raise RuntimeError("DATABASE_URL manquante")
        version_base = stockage.migrer(url)  # avant toute table : une base neuve se reconnaît à ce qu'elle n'en a aucune
        # La base garde son propriétaire (le premier client qui l'a servie) : l'export le porte, l'import le compare. Une
        # base qui en garde un autre n'est pas celle de ce client : le noyau ne démarre pas, il y écrirait. Une base qui
        # n'en garde aucun (une base d'avant, une base neuve) reçoit celui-ci.
        if stockage.poser_proprietaire(url, fichier.id) not in (None, fichier.id):
            raise RuntimeError("la base garde un autre propriétaire que ce client : vérifier DATABASE_URL")
    # La dernière configuration poussée par MEGGA et acceptée, revérifiée ; sinon le fichier.
    ordres = stockage.Ordres(url) if pilotage_actif and url else None
    conf, pilotee, refus = fichier, None, None
    if ordres is not None:
        conf, pilotee, refus = pilotages.configuration_servie(fichier, ordres.a_servir(fichier.id), cle_pilotage)
        if refus:
            log.error("configuration poussée refusée (%s) : l'agent sert son fichier", refus)
    cles = {k: env.get(k, "") for k in CLES}
    quitter = quitter or (lambda: os.kill(os.getpid(), signal.SIGTERM))
    construire_agents = agent is None
    # Le Contexte du noyau (Conversations.contexte : prénom du profil, rappels prévus, souvenirs, vocal envoyé), lu à
    # chaque tour ; les conversations naissent après les agents.
    tenues: dict = {}

    async def du_noyau(personne: str) -> str:
        c = tenues.get("conversations")
        return await c.contexte(personne) if c is not None else ""

    async def noter_outil(personne: str | None, nom: str) -> None:
        if (c := tenues.get("conversations")) is not None:
            await c.noter_outil(personne, nom)

    if construire_agents:
        rappels = rappels or stockage.Rappels(env["DATABASE_URL"])
        reecrire = reecrire or _reecriture(conf, cles)
    if env.get("DATABASE_URL"):
        journal = journal or stockage.Journal(env["DATABASE_URL"])
        credit.brancher(journal)
        lecture = lecture or stockage.Suivi(env["DATABASE_URL"])
        fil = fil or stockage.Fil(env["DATABASE_URL"])
        contacts = contacts or stockage.Contacts(env["DATABASE_URL"])
        cles_api = cles_api or stockage.ClesApi(env["DATABASE_URL"])
        medias = medias or stockage.Medias(env["DATABASE_URL"])
        differes = differes or stockage.Differes(env["DATABASE_URL"])
        if personnes is None:
            try:
                gestionnaires = lire_gestionnaires(env.get("GESTIONNAIRES"))
            except ValueError as e:
                raise RuntimeError(str(e)) from None
            personnes = Personnes(conf, gestionnaires, stockage.Bloques(env["DATABASE_URL"]), stockage.Partenaires(env["DATABASE_URL"]))
    if personnes is None:
        personnes = Personnes(conf)
    # Une adresse mal écrite ferme l'essai sans le dire : le journal en donne le nombre, jamais l'adresse.
    essai = (conf.gestion.essai_comptes if conf.gestion else None) or ()
    if inconnus := {c.casefold() for c in essai} - {str(c).strip().casefold() for c in (getattr(personnes, "gestionnaires", None) or {}).values()}:
        log.warning("gestion.essai_comptes : %d compte(s) sur %d absents de GESTIONNAIRES", len(inconnus), len(essai))
    if expediteur is None:
        expediteur = (Expediteur(env.get("META_TOKEN", ""), conf.whatsapp.numero_id, conf.whatsapp.version_graph,
                                 remplaceur=Remplaceur(conf.remplacements))
                      if conf.whatsapp else SansWhatsApp())
    # La gestion du site du client, pour les outils qui agissent au nom d'un gestionnaire (packs).
    gestion = None
    services = None
    fabriquer = None
    if conf.gestion is not None and env.get("GESTION_CLE"):
        from packs.immobilier.gestion import Gestion

        gestion = Gestion(conf.gestion, env["GESTION_CLE"])
    # L'aiguillage des envois pendant un tour du panneau d'Alix (noyau/panneau.py, lot 4 du panneau) : posé une fois ici,
    # le même objet pour les Conversations et les services des packs. Hors d'un tour ouvert, chaque appel passe tel quel.
    # Il lit les pièces déposées dans le panneau dans la gestion ; sans elle, une pièce du panneau ne se lit pas. Comme
    # tout appel à la gestion au nom d'un gestionnaire, au nom de son compte de GESTIONNAIRES (l'adresse e-mail que la
    # gestion attend) ; la personne est celle du tour ouvert (panneau.Aiguillage), jamais un nom venu du media_id.
    lire_piece = None
    if gestion is not None:
        from packs.immobilier.gestion import PIECE_MAX

        async def lire_piece(personne: str, cle: str) -> bytes:
            compte = personnes.compte(personne)
            if not compte:
                raise RuntimeError("aucun compte de gestion pour la personne de ce tour")
            return await gestion.octets(compte, f"/alix/pieces/{cle}", PIECE_MAX)
    expediteur = panneau.Aiguillage(expediteur, lire_piece)
    if construire_agents:
        base = stockage.base_agno(env["DATABASE_URL"])
        services = None
        if gestion is not None:
            from packs.immobilier.annonces import Services
            from packs.immobilier.redaction import Choisisseuse, Redactrice

            cle, relayer = cles.get("ANTHROPIC_API_KEY"), _relais_texte(conf, cles)
            from packs.immobilier.redaction import Assistante

            url = env["DATABASE_URL"]

            async def memoires(personne: str) -> list[str]:
                """Ce que l'agent a retenu d'un gestionnaire (sa mémoire d'Agno) : les clients qu'il cherche à loger."""
                souvenirs = await asyncio.to_thread(base.get_user_memories, user_id=personne) or []
                return [str(getattr(m, "memory", "") or "") for m in souvenirs]

            services = Services(gestion, personnes, medias, stockage.Etats(url), expediteur,
                                Redactrice(cle, conf.entreprise, relais=relayer) if cle else None, conf.gestion.noms_interdits,
                                conf.gestion.formulaire_annonce, Choisisseuse(cle, conf.entreprise) if cle else None,
                                conf.gestion.fiche, conf.entreprise, personnes.partenaires or stockage.Partenaires(url),
                                stockage.Reseau(url), personnes.bloques or stockage.Bloques(url), stockage.Questions(url),
                                fuseau=conf.fuseau, memoires=memoires, assistante=Assistante(cle, conf.entreprise, relais=relayer) if cle else None,
                                a_whatsapp=conf.whatsapp is not None, carnet=stockage.Carnet(url), veilles=stockage.Veilles(url),
                                reglage_marche=conf.marche, regles=stockage.Regles(url), rappels=rappels, bonjour=conf.bonjour)
            if conf.marche is not None:
                from packs.immobilier.marche import Portails

                services.portails = Portails(cles.get("DEEPSEEK_API_KEY", ""))
            # La lecture d'une annonce d'un autre site d'après son lien (packs/immobilier/lien.py) : la lecture directe, la
            # recherche web (clé du modèle de secours), puis le rendu dans un navigateur s'il a son jeton et son compte.
            from packs.immobilier.lien import Lecteur, Rendu
            from packs.immobilier.marche import Portails

            rendu = (Rendu(env["CLOUDFLARE_BROWSER_TOKEN"], env["CLOUDFLARE_ACCOUNT_ID"])
                     if env.get("CLOUDFLARE_BROWSER_TOKEN") and env.get("CLOUDFLARE_ACCOUNT_ID") else None)
            services.lecteur = Lecteur(services.portails or (Portails(cles["DEEPSEEK_API_KEY"]) if cles.get("DEEPSEEK_API_KEY") else None),
                                       rendu)
            if relations is None and any(set(r.outils) & {"partenaires", "visiteurs", "vitrine", "accueil", "marche", "travail"}
                                         for r in conf.les_roles().values()):
                from packs.immobilier.relations import Relations

                relations = Relations(services)
        # Le fil des conversations (Config.fil), relu à chaque tour.
        if fil_tenu is None and conf.fil and fil is not None:
            from .fil import TenueDuFil

            fil_tenu = TenueDuFil(fil, stockage.Etats(env["DATABASE_URL"]), _resumeur(conf, cles), conf.fuseau,
                                  dans_l_historique=2 * conf.historique.tours)
        du_fil = fil_tenu.contexte if fil_tenu is not None else None
        # La mémoire par les outils du noyau (Memoire.outils), dans la base d'Agno.
        if memoire is None and conf.memoire.outils:
            memoire = Memoire(base, conf.fuseau, conf.memoire.montres)
        if juger is None and (conf.humeur != "aucune" or any(r.humeur not in (None, "aucune") for r in conf.les_roles().values())):
            juger = _juge(conf, cles)
        if decrire is None and conf.photos.decrire:
            decrire = _descripteur(conf, cles)
        # Les outils de Composio choisis par MEGGA (Config.composio), avec la clé du projet Composio de MEGGA.
        if connecteurs is None and conf.composio is not None and env.get("COMPOSIO_API_KEY"):
            from .composio import Composio

            connecteurs = Composio(env["COMPOSIO_API_KEY"], conf.id, conf.composio)
        def fabriquer(c: configuration.Config):
            """L'agent de tous, et un agent par rôle (noyau/roles.py) : ses consignes et ses outils en plus de ceux de tous,
            et le Contexte de chaque tour (le fil ; celui du noyau ; les demandes, les questions, les règles des packs).
            Refait quand les réglages du client changent ses modèles (packs/immobilier/reglages.py).
            Avec une liste d'essai (Config.gestion.essai_comptes), chaque agent est celui d'un compte hors de la liste, et le
            gestionnaire en a un second, celui des comptes de l'essai (Conversations.agent_du_role). Quand une personne venue
            par API n'a pas les mêmes outils (Config.par_api), chaque agent en a un second, le sien."""
            if connecteurs is not None:
                connecteurs.a_lire = True

            def du_role(c: configuration.Config, nom: str, role: configuration.Role):
                return construire(c, base, cles, outils=outils_du_client(c, rappels, role.outils, services, relations, memoire, connecteurs,
                                                                         c.connecteurs_de(role)),
                                  role=role, nom_role=nom,
                                  contexte=ensemble(du_fil, du_noyau, relations.contexte(role.outils) if relations else None),
                                  noter_outil=noter_outil)

            def de_tous(c: configuration.Config) -> dict:
                un = construire(c, base, cles, outils=outils_du_client(c, rappels, memoire=memoire, connecteurs=connecteurs,
                                                                       choisis=c.connecteurs_de(None)),
                                contexte=ensemble(du_fil, du_noyau), noter_outil=noter_outil)
                return {PUBLIC: un, **{nom: du_role(c.pour(None), nom, role) for nom, role in c.les_roles().items()}}

            par_role = de_tous(c)
            un = par_role.pop(PUBLIC)
            if c.pour(None) is not c and "gestionnaire" in par_role:
                par_role["gestionnaire" + ESSAI] = du_role(c, "gestionnaire", c.les_roles()["gestionnaire"])
            if (ferme := c.par_api()) is not c:
                par_role.update({nom + API: a for nom, a in de_tous(ferme).items()})
            return un, par_role

        agent, par_role = fabriquer(conf)
        agents = agents or par_role
    if conf.les_roles() and agents is None:
        raise RuntimeError("des rôles sans agents")
    if voie is None and env.get("ELEVENLABS_API_KEY"):
        voie = Voie(env["ELEVENLABS_API_KEY"], conf.voix)
    conversations = Conversations(conf, agent, expediteur, voie, contacts, reecrire, attente, seuil_regard, rappels=rappels,
                                  journal=journal, fil=fil, agents=agents, medias=medias, differes=differes,
                                  choix=relations.choix if relations else None, echeances=relations.echeances if relations else None,
                                  fil_tenu=fil_tenu, etats=stockage.Etats(env["DATABASE_URL"]) if env.get("DATABASE_URL") else None,
                                  juger=juger, decrire=decrire, role_de=personnes.role, memoire=memoire,
                                  seconde_passe=getattr(relations, "seconde_passe", None),
                                  differe_parti=getattr(relations, "differe_parti", None),
                                  en_essai=lambda personne: conf.gestion is not None and conf.gestion.en_essai(personnes.compte(personne)),
                                  jetons_depuis=None if lecture is None else
                                  lambda depuis: suivi_agent.jetons_par_api(lecture.tours(depuis, "api:", outils=False)))
    conversations.plafond.suspendu = env.get("ENVELOPPE_VIDE") == "1"
    tenues["conversations"] = conversations
    # Les paramètres que le courtier règle lui-même dans sa gestion (packs/immobilier/reglages.py) : relus pendant l'attente
    # de chaque tour, posés par-dessus la version en service, sans redémarrer.
    if gestion is not None and personnes.gestionnaires:
        from packs.immobilier.reglages import ReglagesDeLaGestion

        def servir(nouvelle: configuration.Config) -> None:
            avant = conversations.conf
            conversations.conf = nouvelle
            app.state.config = nouvelle
            if conversations.voie is not None:
                conversations.voie.reglages = nouvelle.voix
            if services is not None:
                services.bonjour = nouvelle.bonjour
            if fabriquer is not None and nouvelle.modeles != avant.modeles:
                conversations.agent, conversations.agents = fabriquer(nouvelle)

        conversations.avant_le_tour = ReglagesDeLaGestion(gestion, list(personnes.gestionnaires.values()), conf, servir).rafraichir
    if relations is not None:  # les outils qui préviennent quelqu'un d'autre passent par les conversations
        relations.reseau.s.conversations = conversations
    jeton_interne = env.get("INTERNE_TOKEN", "")
    cle_site = env.get("SITE_CLE", "")
    # Les comptes du panneau d'Alix de la gestion et leur personne. Un réglage illisible ne coupe pas l'agent : le panneau
    # seul se ferme (aucun compte), WhatsApp continue.
    try:
        comptes_du_site = lire_comptes_du_site(env.get("SITE_COMPTES"))
    except ValueError as e:
        log.error("%s (%s) : le panneau d'Alix est fermé", e, conf.id)
        comptes_du_site = {}
    # La clé qui signe le compte du panneau. La clé du site est aussi sur les sites publics du client : elle ne prouve pas
    # le compte. Celle-ci ne vit que dans la gestion ; absente, trop courte ou égale à la clé du site, le panneau est fermé.
    cle_panneau = env.get("SITE_PANNEAU_CLE", "")
    if cle_panneau and (len(cle_panneau) < CLE_PANNEAU_MIN or hmac.compare_digest(cle_panneau.encode(), cle_site.encode())):
        log.error("SITE_PANNEAU_CLE : 32 caractères au moins, autre que SITE_CLE (%s) : le panneau d'Alix est fermé", conf.id)
        cle_panneau = ""
    elif len(cle_panneau) < CLE_PANNEAU_MIN:
        cle_panneau = ""
    secret = env.get("META_APP_SECRET")
    # Les messages déjà traités, gardés dans la base : un webhook renvoyé après un redémarrage n'a pas deux réponses.
    deja = stockage.Vus(env["DATABASE_URL"]) if env.get("DATABASE_URL") else Deja()
    # La boîte durable : un message est retiré de la base une fois sa réponse partie (Conversations._tour).
    conversations.boite = deja
    debit_cles = entree_api.DebitCles()

    def licence_echue() -> bool:
        """Au-delà du délai de grâce, même un agent lancé avant cesse de servir (vérifié à chaque appel)."""
        return bool(licence) and licences.etat_du_jour(licence)["etat"] == "hors_delai"

    async def finir_les_tours(delai: float) -> int:
        """Attend la fin des tours en cours (un tour peut en lancer un autre) ; rend ceux qui restent."""
        fin = time.monotonic() + delai
        while conversations.taches and time.monotonic() < fin:
            await asyncio.wait(set(conversations.taches), timeout=fin - time.monotonic())
        return len(conversations.taches)

    async def reprendre_la_boite() -> None:
        try:
            restes, abandonnes = await asyncio.to_thread(deja.reprendre, FENETRE_S)
        except Exception as e:
            log.warning("boîte durable illisible : %s", _message(e))
            return
        repris = 0
        for corps in restes:
            try:
                m = entrant_de_json(corps)
                role = await asyncio.to_thread(personnes.role, m.de)
            except Exception as e:  # un message illisible, une base passagèrement muette : les suivants sont repris
                log.warning("message de la boîte non repris : %s", type(e).__name__)
                continue
            if role in (None, "bloque"):
                await asyncio.to_thread(deja.oublier, [m.id])
                continue
            conversations.recevoir(m, role)
            repris += 1
        if restes or abandonnes:
            log.warning("boîte durable : %d message(s) repris sur %d, %d abandonné(s)", repris, len(restes), abandonnes)
            conversations.noter_journal("boite_reprise", detail=f"{repris} sur {len(restes)}, {abandonnes} abandonné(s)")

    @contextlib.asynccontextmanager
    async def vie(_):
        arret = asyncio.Event()
        # Chez le client, pas de porte pour réveiller l'agent à l'heure d'un rappel ni pour le relancer
        # sur une nouvelle configuration : il veille lui-même.
        veille = asyncio.create_task(veiller(arret)) if (chez_le_client and rappels is not None) or ordres is not None else None
        # Les réglages que le client change lui-même (packs/immobilier/reglages.py), lus dès le démarrage : un rappel ou le mot
        # du matin qui partent avant tout message les suivent déjà.
        relus = asyncio.create_task(conversations._sans_echec(conversations.avant_le_tour())) if conversations.avant_le_tour else None
        # Les comptes du jour d'avant le sommeil, avant le premier tour.
        if not await conversations.essayer("comptes du jour non lus", conversations.plafond.charger):
            conversations.insister("comptes du jour non lus", relire_les_comptes)
        # Les messages restés dans la boîte durable (le noyau s'est arrêté avant leur réponse) : repris comme s'ils arrivaient,
        # avant d'accepter les requêtes (un webhook rejoué au démarrage ne croise pas la lecture de la boîte).
        if conf.whatsapp is not None:
            await reprendre_la_boite()
        # Sous Litestream, les SLI de la base (plan, 5.12) : l'écart de recopie échantillonné, la boucle en retard (R24).
        mesures = [asyncio.create_task(echantillonner()), asyncio.create_task(observer_txid()), asyncio.create_task(surveiller_boucle())] if sous_litestream else []
        if base_traces is not None and (traces.actives() or traces.tables_presentes(base_traces)):
            mesures.append(asyncio.create_task(purger_les_traces()))
        yield
        for m in mesures:
            m.cancel()
        if relus is not None and not relus.done():
            relus.cancel()
        # L'arrêt (SIGTERM : mise à jour, redémarrage) : ce qui est en route va au bout. La veille finit
        # sa tournée de rappels (un rappel envoyé est aussi marqué), puis les tours en cours se terminent.
        arret.set()
        fin_arret = time.monotonic() + delai_arret
        if veille:
            await asyncio.wait({veille}, timeout=delai_arret)
        # Sous Litestream, la veille et les tours partagent un seul délai ; sinon, chacun le sien, comme avant.
        restantes = await finir_les_tours(max(0.0, fin_arret - time.monotonic()) if sous_litestream else delai_arret)
        if restantes:
            log.warning("arrêt avec %d tour(s) inachevé(s)", restantes)
        for r in conversations.reprises:
            r.cancel()
        await asyncio.to_thread(traces.vider)  # les derniers spans écrits avant de rendre la main

    async def relire_les_comptes() -> None:
        """La lecture des comptes du jour, rejouée, puis la purge des jours passés qu'elle a trouvés, qui se rejoue de son côté."""
        await asyncio.to_thread(conversations.plafond.charger)
        await conversations.tenir("comptes des jours passés non effacés", conversations.plafond.purger)

    async def purger_les_traces(periode: float = 86400):
        """Les traces de plus de TRACES_JOURS jours (30 par défaut), effacées au démarrage puis chaque jour."""
        while True:
            try:
                await asyncio.to_thread(traces.purger, base_traces, traces.jours(env.get("TRACES_JOURS")))
            except Exception as e:
                log.warning("traces : purge manquée (%s)", type(e).__name__)
            await asyncio.sleep(periode)

    async def echantillonner(periode: float = ECHANTILLON_S):
        """L'écart de recopie, relevé toutes les quelques secondes (base_locale.RELEVE) : un SLI, jamais un arrêt."""
        socket_chemin = env.get("MEGGA_LITESTREAM_SOCKET")
        chemin = url[len("sqlite:///"):]
        while True:
            await asyncio.sleep(periode)
            try:
                base_locale.RELEVE.noter_ecart((await asyncio.to_thread(base_locale.ecart, socket_chemin, chemin))["ecart_s"])
            except Exception:  # Litestream occupé ou arrêté : un échantillon manqué, compté
                base_locale.RELEVE.noter_ecart(None)

    async def observer_txid(periode: float = 1.0):
        """Le TXID local de Litestream, noté chaque seconde avec l'heure (base_locale.Apparitions) : l'âge de la plus
        vieille écriture pas encore recopiée en dépend (relecture de la phase 4, R44). Une lecture, jamais une recopie."""
        socket_chemin = env.get("MEGGA_LITESTREAM_SOCKET")
        chemin = url[len("sqlite:///"):]
        while True:
            await asyncio.sleep(periode)
            try:
                await asyncio.to_thread(base_locale.observer, socket_chemin, chemin)
            except Exception:  # noqa: BLE001 (Litestream occupé ou arrêté : une observation manquée, sans suite)
                pass

    async def surveiller_boucle(periode: float = 0.25):
        """Le retard de la boucle asyncio (R24 : Agno écrit en synchrone, et peut attendre le verrou d'écriture). La
        première minute du conteneur n'est pas jugée (base_locale.GRACE_DEMARRAGE_S)."""
        depart = time.monotonic()
        while True:
            debut = time.monotonic()
            await asyncio.sleep(periode)
            retard = (time.monotonic() - debut - periode) * 1000
            base_locale.RELEVE.noter_boucle(retard, time.monotonic() - depart)
            if retard >= 1000:
                log.warning("boucle en retard de %.0f ms", retard)

    def a_relire() -> bool:
        """Une autre configuration est à servir : poussée et acceptée, retirée par le client, ou la précédente
        après un échec. Comparée par le numéro de son ordre (aucun : le fichier)."""
        _, nouvelle, _ = pilotages.configuration_servie(fichier, ordres.a_servir(fichier.id), cle_pilotage)
        return (nouvelle or {}).get("ordre") != (pilotee or {}).get("ordre")

    async def veiller(arret: asyncio.Event):
        verifier_le = 0.0
        while not arret.is_set():
            prochain = None
            if chez_le_client and rappels is not None and not licence_echue():
                try:
                    prochain = (await conversations.envoyer_rappels_echus(time.time())).get("prochain")
                except Exception as e:
                    log.error("rappels en échec : %s", _message(e))
            if ordres is not None and time.monotonic() >= verifier_le:
                verifier_le = time.monotonic() + 30
                try:
                    if await asyncio.to_thread(a_relire):
                        # L'arrêt en douceur (SIGTERM) : les tours en cours finissent, puis Compose ou
                        # Kubernetes relancent l'agent, qui relit sa configuration.
                        log.info("nouvelle configuration du pilotage : l'agent finit ses tours et redémarre")
                        quitter()
                        return
                except Exception as e:
                    log.error("pilotage illisible : %s", _message(e))
            attente = min(60.0, max(1.0, (prochain - time.time()) if prochain else 60.0))
            with contextlib.suppress(asyncio.TimeoutError):
                await asyncio.wait_for(arret.wait(), timeout=attente)

    app = FastAPI(title=f"megga-agents {conf.id}", docs_url=None, redoc_url=None, openapi_url=None, lifespan=vie,
                  telemetry={"tracing": False})  # FastAPI ne trace pas les requêtes dans le fournisseur des traces
    app.state.config = conf
    app.state.conversations = conversations
    app.state.personnes = personnes
    app.state.gestion = gestion
    app.state.taches = conversations.taches

    @app.get("/sante")
    async def sante():
        etat = {"ok": True, "client": conf.id, "zone": conf.zone, **version_image.carte(),
                "installation": "client" if chez_le_client else "megga"}
        if licence:
            etat["licence"] = licences.etat_du_jour(licence)
        if chez_le_client or ordres is not None:  # d'où vient la configuration servie : poussée par MEGGA (version, ordre), ou le fichier
            etat["configuration"] = {"source": "pilotage", **pilotee} if pilotee else {"source": "fichier"}
        if sous_litestream:  # la taille, le dernier commit et l'écart de recopie (noyau/base_locale.py)
            try:
                etat["base"] = {"version_tables": version_base,
                                **await asyncio.to_thread(base_locale.etat, url, env.get("MEGGA_LITESTREAM_SOCKET"))}
            except Exception as e:  # l'agent sert ; l'état de la recopie se lit mal
                etat["base"] = {"version_tables": version_base, "erreur": type(e).__name__}
        if licence_echue():  # les sondes le voient : l'agent n'est plus en service
            return JSONResponse({**etat, "ok": False}, status_code=503)
        return etat

    @app.get("/whatsapp")
    async def abonnement(requete: Request):
        """Meta vérifie l'adresse du webhook : le défi est rendu si le jeton correspond."""
        if conf.whatsapp is None:
            return Response("pas de WhatsApp", status_code=404)
        p = requete.query_params
        jeton = env.get("META_VERIFY_TOKEN", "")
        # En octets : un jeton accentué se compare aussi (sur des textes, compare_digest n'accepte que l'ASCII).
        if jeton and p.get("hub.mode") == "subscribe" and hmac.compare_digest(p.get("hub.verify_token", "").encode(), jeton.encode()):
            return Response(p.get("hub.challenge", ""), media_type="text/plain")
        return Response("refusé", status_code=403)

    @app.post("/whatsapp")
    async def whatsapp(requete: Request):
        if licence_echue():
            return Response("licence échue", status_code=503)
        if conf.whatsapp is None:
            return Response("pas de WhatsApp", status_code=404)
        corps = await requete.body()
        if not signature_valide(corps, requete.headers.get("x-hub-signature-256"), secret):
            return Response("signature", status_code=401)
        try:
            evenement = garde.lire_json(corps)
        except ValueError:
            return Response("corps", status_code=400)
        # Rejoué par la porte (un webhook qu'elle a gardé pendant une panne du conteneur) : lu jusqu'à 24 heures après.
        rejoue = requete.headers.get("x-megga-rejoue") == "1" and interne(requete)
        # Au rejeu, les personnes effacées depuis que la porte a gardé ce webhook : leurs messages ne sont ni lus ni répondus
        # (plan de la base chez Cloudflare, 5.9 ; seconde relecture de la phase 3).
        effaces = {p for p in (requete.headers.get("x-megga-effaces") or "").split(",") if p} if rejoue else set()
        for echec in lire_echecs(evenement, conf.whatsapp.numero_id):
            log.warning("envoi refusé par Meta : %s", echec.partition(" ")[0])
            conversations.noter_journal("envoi_refuse", detail=echec)
        suivi_bien = getattr(relations, "bien_au_client", None)
        for cle, etat, code in lire_accuses(evenement, conf.whatsapp.numero_id) if suivi_bien is not None else ():
            await suivi_bien.accuse(cle, etat, code)
        lus = 0
        for m in lire_entrants(evenement, conf.whatsapp.numero_id):
            if m.de in effaces:
                continue
            if not m.frais(limite=FENETRE_S if rejoue else FRAICHEUR_S):
                log.warning("message ancien, sans réponse")
                conversations.noter_journal("message_ancien", detail="rejoué" if rejoue else "")
                continue
            # Écrit dans la boîte durable avec son identifiant, avant le « reçu » : un noyau qui meurt avant la réponse
            # le reprend au démarrage (étude whatsapp-boite.md, PR 346).
            if not await asyncio.to_thread(deja.nouveau, m.id, garder=(m.de, entrant_en_json(m))):
                continue
            try:
                role = await asyncio.to_thread(personnes.role, m.de)
            except Exception:
                # Pas encore confié au tour : son identifiant retiré, le webhook gardé par la porte (500) le traitera au rejeu.
                await asyncio.to_thread(deja.annuler, m.id)
                raise
            if role == "bloque" or role is None:  # sans réponse du tour : rien à garder
                await asyncio.to_thread(deja.oublier, [m.id])
            if role == "bloque":  # un numéro bloqué par le client : ni lu, ni répondu
                continue
            if role is None:  # aucun rôle ne sert cette personne : au plus un refus poli, une fois par jour
                refus = personnes.refuser(m.de)
                if refus:
                    conversations._lancer(conversations._ecrire(m.de, refus))
                continue
            conversations.recevoir(m, role)
            lus += 1
        # Meta veut une réponse rapide : le tour se poursuit après.
        return Response(f"reçu {lus}", media_type="text/plain")

    # Une réponse que personne ne garde, et dont le type ne se devine pas.
    sans_garde = {"cache-control": "no-store", "x-content-type-options": "nosniff"}

    def erreur(statut: int, message: str, entetes: dict | None = None, **autres) -> JSONResponse:
        return JSONResponse({"erreur": message, **autres}, status_code=statut, headers={**sans_garde, **(entetes or {})})

    @app.post("/api/messages")
    async def api_messages(requete: Request):
        """Un logiciel parle à l'agent : la réponse vient dans la même requête (noyau/api.py, docs/api.md)."""
        try:
            return await message_par_api(requete)
        except Exception as e:  # le logiciel lit du JSON, sans rien de l'erreur
            # L'erreur et les appels ; jamais la pile entière, elle cite des valeurs.
            appels = " > ".join(f"{os.path.basename(a.filename)}:{a.lineno}" for a in traceback.extract_tb(e.__traceback__, 30))
            log.error("message par API en échec (%s) : %s (%s)", conf.id, _message(e), appels)
            return erreur(500, "l'agent n'a pas pu répondre")

    async def message_par_api(requete: Request) -> JSONResponse:
        if licence_echue():
            return erreur(503, "licence échue")
        if cles_api is None:
            return erreur(503, "entrée par API indisponible")
        jeton = (requete.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        cle = await asyncio.to_thread(cles_api.par_empreinte, entree_api.empreinte(jeton)) if entree_api.CLE.fullmatch(jeton) else None
        if cle is None:
            return erreur(401, "clé refusée")
        # Lu par morceaux, borné : un corps trop gros est refusé sans être gardé en mémoire.
        corps = bytearray()
        async for morceau in requete.stream():
            corps += morceau
            if len(corps) > entree_api.CORPS_MAX:
                return erreur(413, "requête trop grosse")
        try:
            donnees = garde.lire_json(bytes(corps))
        except ValueError:
            return erreur(400, "corps : du JSON")
        if not isinstance(donnees, dict) or set(donnees) - {"personne", "texte"}:
            return erreur(400, "corps : {personne, texte}")
        personne, (texte, _) = donnees.get("personne"), stockage.assainir(donnees.get("texte"))
        if not isinstance(personne, str) or not entree_api.IDENTIFIANT.fullmatch(personne):
            return erreur(400, "personne : un identifiant de 1 à 40 caractères (lettres, chiffres, . _ -), avec au moins une lettre ; jamais un numéro de téléphone")
        if not isinstance(texte, str) or not texte.strip() or len(texte) > entree_api.TEXTE_MAX:
            return erreur(400, f"texte : de 1 à {entree_api.TEXTE_MAX} caractères")
        qui = entree_api.personne_interne(cle["logiciel"], personne)

        def trop(de: str, attente: int) -> JSONResponse:
            conversations.noter_journal("api_debit", detail=cle["id"] if de == "clé" else "personne")
            return erreur(429, f"trop de messages pour cette {de}", attente=attente, entetes={"retry-after": str(attente)})

        def au_plafond(atteint: str) -> JSONResponse:
            if atteint == "enveloppe":
                return erreur(503, "cet agent ne répond pas pour le moment")
            attente = conversations.plafond.attente()
            return erreur(429, "plafond du jour atteint", attente=attente, entetes={"retry-after": str(attente)})

        role = await asyncio.to_thread(personnes.role, qui)
        if role is None:  # des rôles sans visiteurs : personne n'est servi par API
            return erreur(403, "cet agent ne répond pas par API")
        # Les deux débits sont regardés avant d'en compter aucun : un refus n'use pas l'autre.
        if not debit_cles.libre(cle):
            return trop("clé", debit_cles.attente(cle))
        if not conversations.debit_libre(qui, role):
            return trop("personne", conversations.debit_attente(qui, role))
        if (atteint := conversations.plafond.libre(qui, role, cle=cle)) is not None:  # le plafond du jour (relecture, I7)
            conversations.noter_plafond(atteint)
            return au_plafond(atteint)
        debit_cles.permis(cle)
        tour = await conversations.repondre_api(qui, texte.strip(), role, cle=cle)
        if tour is None:  # une autre requête de la même personne est passée entre-temps : la place de la clé est rendue
            debit_cles.rendre(cle)
            return trop("personne", conversations.debit_attente(qui, role))
        if isinstance(tour, str):  # des tours passés entre-temps ont atteint un plafond : la place de la clé est rendue
            debit_cles.rendre(cle)
            return au_plafond(tour)
        reponse, echec = tour
        if echec:  # le tour a échoué : le logiciel peut réessayer, ou montrer l'excuse
            return erreur(503, "l'agent n'a pas pu répondre", reponse=reponse)
        return JSONResponse({"reponse": reponse}, headers=sans_garde)

    async def site(requete: Request, relations_requises: bool = True, corps_max: int = entree_api.CORPS_MAX):
        """Une requête du site du client (lot 7.4) : sa clé, puis son corps JSON borné ; sinon la réponse de refus. Sans
        `relations_requises` (la dictée), la route sert même sans le pack de la gestion."""
        donnees, _, refus = await site_brut(requete, relations_requises, corps_max)
        return donnees, refus

    async def site_brut(requete: Request, relations_requises: bool = True, corps_max: int = entree_api.CORPS_MAX):
        """Comme site, et le corps tel que reçu, en texte : (données, texte, refus). Les routes neuves du panneau (lot 4)
        en signent l'empreinte."""
        if (relations_requises and relations is None) or len(cle_site) < 32:
            return None, None, erreur(404, "introuvable")
        jeton = (requete.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        if not hmac.compare_digest(jeton.encode(), cle_site.encode()):
            return None, None, erreur(401, "clé refusée")
        corps = bytearray()
        async for morceau in requete.stream():
            corps += morceau
            if len(corps) > corps_max:
                return None, None, erreur(413, "requête trop grosse")
        try:
            donnees = garde.lire_json(bytes(corps))
        except ValueError:
            return None, None, erreur(400, "corps : du JSON")
        if not isinstance(donnees, dict):
            return None, None, erreur(400, "corps : un objet JSON")
        try:  # le texte signé ; un corps qui n'est pas de l'UTF-8 n'en a pas (la gestion n'en envoie pas)
            brut = bytes(corps).decode("utf-8")
        except UnicodeDecodeError:
            brut = None
        return donnees, brut, None

    @app.post("/site/bien")
    async def site_bien(requete: Request):
        """Un bien entre en ligne : rapproché des clients en mémoire et des recherches gardées des partenaires, juste après."""
        donnees, refus = await site(requete)
        if refus is not None:
            return refus
        reference = str(donnees.get("reference") or "").strip()[:40]
        if not reference:
            return erreur(400, "reference")
        conversations._lancer(conversations._sans_echec(relations.reseau.bien_en_ligne(reference)))
        return JSONResponse({"signale": reference}, status_code=202)

    @app.post("/site/demande")
    async def site_demande(requete: Request):
        """Une demande d'information d'une fiche : au courtier du bien, avec une réponse prête."""
        donnees, refus = await site(requete)
        if refus is not None:
            return refus
        from packs.immobilier.gestion import GestionErreur

        try:
            n = await relations.visiteurs.demande_du_site(donnees)
        except ValueError as e:
            return erreur(400, str(e)[:200])
        except LookupError as e:
            return erreur(503, str(e)[:200])
        except GestionErreur:
            return erreur(502, "gestion du site injoignable")
        return JSONResponse({"transmise": n}, status_code=202)

    @app.post("/site/acces")
    async def site_acces(requete: Request):
        """Un avis du site sur ses accès nominatifs (gestion/personnes.mjs du site, 06.12.2026) : le courtier prévenu par
        WhatsApp, avec le nom de la personne relu dans la gestion (le site n'envoie que l'identifiant de l'accès)."""
        donnees, refus = await site(requete)
        if refus is not None:
            return refus
        acces = getattr(relations, "acces", None)
        if acces is None:
            return erreur(404, "introuvable")
        from packs.immobilier.acces import AvisIllisible, SansCourtier

        try:
            n = await acces.avis(donnees)
        except AvisIllisible as e:
            return erreur(400, str(e)[:200])
        except SansCourtier as e:
            return erreur(503, str(e)[:200])
        except Exception as e:  # l'envoi au courtier en échec : rien n'est noté, le même avis renvoyé repartira
            log.error("avis d'accès non transmis (%s) : %s", conf.id, _message(e.__cause__ or e))
            return erreur(502, "avis non transmis")
        return JSONResponse({"prevenu": n}, status_code=202)

    @app.post("/site/notes")
    async def site_notes(requete: Request):
        """Le rappel d'une note posé, changé ou retiré dans la gestion (gestion/notes.mjs du site, étape 4 des notes) :
        marqué seulement, la prochaine échéance relit les rappels. Ni appel réseau ni écriture ici."""
        donnees, refus = await site(requete)
        if refus is not None:
            return refus
        rappels_notes = getattr(relations, "rappels_notes", None)
        if rappels_notes is None:
            return erreur(404, "introuvable")
        rappels_notes.signaler()
        return JSONResponse({"signale": True}, status_code=202)

    @app.post("/site/recherche")
    async def site_recherche(requete: Request):
        """Une recherche de client enregistrée dans la gestion (21.12.2026) : les recherches nouvelles relues dans la gestion
        et annoncées, en tâche de fond. L'identifiant reçu n'est qu'un déclencheur : rien n'est lu de lui."""
        donnees, refus = await site(requete)
        if refus is not None:
            return refus
        recherches = getattr(relations, "recherches", None)
        if recherches is None:
            return erreur(404, "introuvable")
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", str(donnees.get("recherche") or "")):
            return erreur(400, "recherche")
        if not recherches.en_service():
            return JSONResponse({"signale": False}, status_code=202)
        conversations._lancer(conversations._sans_echec(recherches.signal()))
        return JSONResponse({"signale": True}, status_code=202)

    sans_compte = {"note": 0.0}  # la dernière note d'un passage sans compte signé (GET /site/journal)

    @app.get("/site/journal")
    async def site_journal(requete: Request, jours: int = 1):
        """Le journal des conversations, pour la page « Alix » de la gestion du site (16.11.2026) : qui a écrit, son nom
        WhatsApp, son numéro, ce qu'il a écrit. La clé du site, puis le compte signé d'un gestionnaire (X-Gestion-Compte, comme
        /site/appels, en v3) : exigé quand gestion.journal_signe est allumé, vérifié dès qu'il est présenté. Sans lui et réglage
        éteint, la clé seule passe encore, le temps que la gestion signe cet appel, et chaque passage est noté. Rien d'autre
        n'est écrit."""
        if relations is None or len(cle_site) < 32:
            return erreur(404, "introuvable")
        jeton = (requete.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        if not hmac.compare_digest(jeton.encode(), cle_site.encode()):
            return erreur(401, "clé refusée")
        compte = requete.headers.get("x-gestion-compte")
        if compte is not None or (conf.gestion is not None and conf.gestion.journal_signe):
            # v3 seulement : la signature porte « jours ». La v2 de la transition ne signe pas les paramètres de l'adresse, et
            # cette route n'a jamais eu de v2 à servir.
            if compte is not None and not compte.startswith("v3:"):
                return erreur(403, "compte refusé")
            _, refus = await personne_du_panneau(requete, "GET", "/site/journal")
            if refus is not None:
                return refus
        else:
            # Au journal de la base, que le suivi lit : on voit qui passe encore sans compte, avant d'allumer le réglage.
            # Une note par heure au plus : la page de la gestion se recharge souvent.
            if time.time() - sans_compte["note"] >= 3600:
                sans_compte["note"] = time.time()
                log.warning("journal_sans_compte %s", conf.id)
                conversations.noter_journal("journal_sans_compte")
        # Ni nom ni numéro dans l'adresse : elle finit dans les journaux de Cloudflare (relecture du 16.11.2026).
        j = await relations.visiteurs.journal(jours, maximum=200)
        if j is None:
            return erreur(503, "journal hors service")
        return JSONResponse(j, headers={"cache-control": "no-store"})

    def compte_signe(requete: Request, methode: str, chemin: str, texte: str | None, noter: bool = True) -> str | None:
        """Le compte de la gestion, s'il arrive signé par elle (X-Gestion-Compte, clé SITE_PANNEAU_CLE) pour cette méthode,
        cette route (`chemin`, sans paramètres), ce texte (None pour un GET) et, en v3, les paramètres de l'adresse, et pas
        échu ; sinon None. Qui n'a que la clé du site ne peut pas le donner, une signature faite pour une route ne vaut pas
        pour une autre, ni, en v3, pour d'autres paramètres. Une signature v2 est notée au journal (`noter`)."""
        if not cle_panneau:
            return None
        m = COMPTE_SIGNE.fullmatch(requete.headers.get("x-gestion-compte") or "")
        if m is None:
            return None
        version, compte, exp, signature = m.groups()
        try:
            empreinte = "" if texte is None else hashlib.sha256(texte.encode("utf-8")).hexdigest()
            lignes = [version, compte, exp, methode, chemin, empreinte]
            if version == "v3":
                lignes.append(requete_canonique(requete))
            message = "\n".join(lignes).encode()
        except UnicodeEncodeError:  # un demi-caractère isolé : la gestion n'en envoie pas
            return None
        attendu = hmac.new(cle_panneau.encode(), message, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(attendu.encode(), signature.encode()):
            return None
        maintenant = time.time()
        if not maintenant <= int(exp) <= maintenant + AVANCE_DU_PANNEAU_S:
            return None
        if version == "v2" and noter:
            log.info("signature_v2 %s %s", methode, chemin)
            conversations.noter_journal("signature_v2", detail=f"{methode} {chemin}")
        return compte

    async def personne_du_panneau(requete: Request, methode: str, chemin: str,
                                  texte: str | None = None) -> tuple[str | None, JSONResponse | None]:
        """La personne gestionnaire reliée au compte signé par la gestion (SITE_COMPTES), jamais un numéro venu de la requête.
        Un seul refus, quelle que soit la vérification qui échoue."""
        compte = compte_signe(requete, methode, chemin, texte)
        personne = comptes_du_site.get(compte) if compte else None
        if personne is None or await asyncio.to_thread(personnes.role, personne) != "gestionnaire":
            return None, erreur(403, "compte refusé")
        return personne, None

    # Les tours du panneau en tâche de fond (lot 4 du panneau) : {tour: {personne, tache, t, fini, reponse}}. `t` est le dict
    # du tour (panneau.dans_le_tour), relu pour ses étapes pendant qu'il tourne ; `reponse` (statut, corps, en-têtes,
    # pièces avec leurs octets) est posée à la fin. Gardé en mémoire : un conteneur qui redémarre en plein tour le perd, et
    # le panneau dit « Pas de réponse » (décision 3).
    tours_du_panneau: dict[str, dict] = {}
    app.state.tours_du_panneau = tours_du_panneau

    def sans_cache(**autres) -> dict:
        return {"cache-control": "no-store", **autres}

    def tour_rendu(e: dict) -> JSONResponse:
        """Ce qu'un tour du panneau rend : en cours, ses étapes ; fini, sa réponse, comme POST /site/conversation."""
        if e["reponse"] is None:
            etapes = list((e["t"] or {}).get("etapes") or [])
            return JSONResponse({"en_cours": True, "etapes": etapes}, headers=sans_cache())
        statut, corps, entetes, _ = e["reponse"]
        return JSONResponse(corps, status_code=statut, headers=sans_cache(**entetes))

    def oublier_les_echus() -> None:
        """Les tours finis depuis plus de 10 minutes oubliés (au POST d'un tour comme à la relecture)."""
        maintenant = time.monotonic()
        for cle, e in list(tours_du_panneau.items()):
            if e["fini"] is not None and maintenant - e["fini"] > GARDE_DU_TOUR_S:
                del tours_du_panneau[cle]

    def place_au_registre() -> bool:
        """Les tours échus oubliés ; plein (20), le plus ancien des finis part pour le nouveau. Faux si les 20 tournent
        encore."""
        oublier_les_echus()
        while len(tours_du_panneau) >= TOURS_DU_PANNEAU:
            finis = [c for c, e in tours_du_panneau.items() if e["fini"] is not None]
            if not finis:
                return False
            del tours_du_panneau[min(finis, key=lambda c: tours_du_panneau[c]["fini"])]
        return True

    def octets_du_tour(e: dict) -> int:
        return sum(len(p.get("octets") or b"") for p in (e["reponse"][3] if e["reponse"] is not None else []))

    def borner_les_octets() -> None:
        """Les tours finis les plus anciens oubliés tant que leurs pièces passent OCTETS_GARDES ensemble."""
        finis = sorted((c for c, e in tours_du_panneau.items() if e["reponse"] is not None), key=lambda c: tours_du_panneau[c]["fini"])
        total = sum(octets_du_tour(tours_du_panneau[c]) for c in finis)
        for c in finis:
            if total <= OCTETS_GARDES:
                break
            total -= octets_du_tour(tours_du_panneau.pop(c))

    def pieces_deposees(donnees: dict, compte: str) -> tuple[list[Media] | None, JSONResponse | None]:
        """Les pièces déposées dans le panneau, en médias reçus « panneau:<compte>:<clé> » ; sinon le refus (400)."""
        pieces = donnees.get("pieces", [])
        forme = (f"pieces : {PIECES_DEPOSEES} au plus, chacune {{cle, nom, type}} (p et 24 hexadécimaux, {NOM_DE_PIECE} "
                 f"caractères au plus, {' ou '.join(GENRE_DE_PIECE)})")
        if not isinstance(pieces, list) or len(pieces) > PIECES_DEPOSEES:
            return None, erreur(400, forme)
        medias, cles = [], set()
        for p in pieces:
            if not (isinstance(p, dict) and set(p) == {"cle", "nom", "type"} and isinstance(p["cle"], str)
                    and CLE_DE_PIECE.fullmatch(p["cle"]) and p["cle"] not in cles and isinstance(p["nom"], str)
                    and p["nom"].strip() and len(p["nom"]) <= NOM_DE_PIECE and p["type"] in GENRE_DE_PIECE):
                return None, erreur(400, forme)
            cles.add(p["cle"])
            media_id = f"panneau:{compte}:{p['cle']}"
            if len(media_id) > MEDIA_ID_MAX or not panneau.PIECE_DU_PANNEAU.fullmatch(media_id):
                return None, erreur(400, "pieces : ce compte est trop long pour y déposer des pièces")
            medias.append(Media(id=media_id, genre=GENRE_DE_PIECE[p["type"]], type=p["type"], nom=p["nom"].strip()))
        return medias, None

    def piece_rendue(p: dict) -> dict:
        """Une pièce gardée pour le panneau, sans ses octets."""
        rendue = {"n": p["n"], "genre": p["genre"], "nom": p.get("nom") or "", "type": p.get("type") or "",
                  "taille": len(p.get("octets") or b""), "legende": p.get("legende") or ""}
        if p.get("lien"):
            rendue["lien"] = p["lien"]
        return rendue

    async def tour_du_panneau(e: dict, id_tour: str, personne: str, compte: str, texte: str, medias: list[Media],
                              bien: str = "", vu: float | None = None) -> None:
        """Le tour, en tâche de fond : dans_le_tour enveloppe toute la tâche, et ce que le tour a gardé (cartes, pièces,
        messages) se lit avant qu'il ne se ferme. DELAI_PANNEAU borne tout le tour (traces relues, pièces lues et
        décrites, modèle) ; au-delà, l'échec d'un tour trop long. Annulée (POST …/arreter), elle ne rend rien. Fini, le
        tour ne garde de son dict que ses étapes : les dépôts (televerses) et leurs octets ne restent pas en mémoire."""
        role = "gestionnaire"
        trace: dict = {}
        cartes, liste, pieces, messages = [], [], [], []
        try:
            async with asyncio.timeout(DELAI_PANNEAU):
                with panneau.dans_le_tour(id_tour, personne, compte):
                    e["t"] = panneau.TOUR.get()
                    tour = await conversations.repondre_api(personne, texte, role, noter_contact=False, trace=trace,
                                                            delai=DELAI_PANNEAU, pieces=medias, bien=bien, vu=vu)
                    cartes, liste = panneau.cartes(), panneau.liste()
                    pieces, messages = list(e["t"]["pieces"]), list(e["t"]["messages"])
        except asyncio.CancelledError:
            raise
        except TimeoutError:
            log.error("tour du panneau trop long (%s), abandonné après %.0f s", conversations.conf.id, DELAI_PANNEAU)
            conversations.noter_journal("tour_echec", detail="delai")
            tour = (conversations.excuse(role), True)
        except Exception as x:  # un tour qui casse ne laisse pas le panneau attendre : l'excuse, comme un tour en échec
            log.error("tour du panneau en échec (%s) : %s", conversations.conf.id, _message(x))
            tour = (conversations.excuse(role), True)
        finally:
            e["fini"] = time.monotonic()
            e["t"] = {"etapes": list((e["t"] or {}).get("etapes") or [])}
        if tour is None or isinstance(tour, str):  # un autre tour de la même personne est passé entre-temps
            attente = conversations.debit_attente(personne, role) if tour is None else conversations.plafond.attente()
            message = "trop de messages pour cette personne" if tour is None else "plafond du jour atteint"
            e["reponse"] = (429, {"erreur": message, "attente": attente}, {"retry-after": str(attente)}, [])
            return
        reponse, echec = tour
        if echec:
            e["reponse"] = (503, {"erreur": "l'agent n'a pas pu répondre", "reponse": reponse}, {}, [])
            return
        e["reponse"] = (200, {"reponse": reponse, "id": trace["id"], "quand": trace["quand"], "cartes": cartes, "liste": liste,
                              "pieces": [piece_rendue(p) for p in pieces], "messages": messages}, {}, pieces)
        borner_les_octets()

    @app.post("/site/conversation")
    async def site_conversation(requete: Request):
        """Le panneau d'Alix de la gestion du site (lot 1 du panneau, 18.12.2026) : un tour de la personne gestionnaire
        reliée au compte, par repondre_api. Le même fil et la même mémoire que sur WhatsApp ; la réponse n'y part pas,
        et, pendant un tour (`tour` donné), ce qu'un outil envoie lui-même à la personne (fiche_pdf, envoyer_video) est
        gardé dans le tour au lieu de partir sur WhatsApp (panneau.Aiguillage, lot 4 du panneau).
        Le message n'ouvre pas la fenêtre de 24 heures (noter_contact faux). Débit et plafond comme /api/messages.

        Lot 2 du panneau : le corps peut porter `tour` (32 hexadécimaux, tiré par la gestion, pas signé : il ne fait que
        marquer). Le tour s'exécute alors dans panneau.dans_le_tour : chaque appel à la gestion porte x-alix-tour, et la
        réponse rend `cartes`, les biens et recherches de clients touchés. La signature du compte porte sur le texte
        et sur la route, pas sur le tour.

        Lot 4 du panneau : avec `tour`, le tour part en tâche de fond (tours_du_panneau), 240 s au plus, et la route
        l'attend 20 s : fini, 200 avec aussi `pieces` (ce que les outils ont envoyé à la personne, sans les octets, lus par
        GET /site/conversation/piece) et `messages` (leurs textes, mots de passe compris, gardés nulle part ailleurs) ;
        sinon 202 {en_cours: true}, et la gestion relit GET /site/conversation/tour. `pieces` du corps (avec `tour`
        seulement) : les pièces déposées, numérotées comme des médias reçus. Sans `tour`, le tour d'avant, synchrone.

        Lot 5 du panneau : la réponse porte aussi `liste`, les biens que montrer_biens a montrés en cartes pendant le tour (25
        au plus ; vide sans tour). `bien` du corps (facultatif, la forme d'un slug, non signé comme `tour`) : le bien choisi
        parmi des cartes ; le modèle lit alors « Bien choisi : <slug> » en première ligne, le fil garde le texte seul, et
        la signature porte toujours sur le texte seul.

        `vu` du corps (facultatif, avec ou sans `tour`, non signé comme eux) : le `quand` du dernier message de l'agent que la
        personne avait à l'écran en écrivant, tel que rendu ici ou par GET /site/conversation ; 0 si elle n'en avait aucun. Il
        passe aux outils tel quel (run_context.metadata) : un oui écrit pendant que l'agent préparait l'aperçu d'une action
        ne la confirme pas."""
        if licence_echue():
            return erreur(503, "licence échue")
        donnees, refus = await site(requete, corps_max=CORPS_CONVERSATION)
        if refus is not None:
            return refus
        if set(donnees) - {"texte", "tour", "pieces", "bien", "vu"}:
            return erreur(400, "corps : {texte, tour?, pieces?, bien?, vu?}")
        bien = donnees.get("bien", "")
        if "bien" in donnees and not (isinstance(bien, str) and BIEN_CHOISI.fullmatch(bien)):
            return erreur(400, "bien : l'identifiant d'un bien (minuscules, chiffres, tirets)")
        id_tour = donnees.get("tour")
        if "tour" in donnees and not (isinstance(id_tour, str) and panneau.FORME_DU_TOUR.fullmatch(id_tour)):
            return erreur(400, "tour : 32 caractères hexadécimaux")
        if "pieces" in donnees and not id_tour:
            return erreur(400, "pieces : avec tour seulement")
        vu = donnees.get("vu")
        if "vu" in donnees and (isinstance(vu, bool) or not isinstance(vu, (int, float)) or not 0 <= vu <= VU_MAX):
            return erreur(400, "vu : un nombre de 0 à 1e11, l'heure du dernier message à l'écran")
        texte = donnees.get("texte")
        if not isinstance(texte, str) or not texte.strip() or len(texte) > entree_api.TEXTE_MAX:
            return erreur(400, f"texte : de 1 à {entree_api.TEXTE_MAX} caractères")
        # L'empreinte signée est celle du texte reçu, tel quel.
        personne, refus = await personne_du_panneau(requete, "POST", "/site/conversation", texte)
        if refus is not None:
            return refus
        role = "gestionnaire"
        medias: list[Media] = []
        compte = ""
        if id_tour:
            # Le compte signé, déjà vérifié : il nomme les pièces, et le tour ne lit que les siennes (panneau.Aiguillage).
            compte = compte_signe(requete, "POST", "/site/conversation", texte, noter=False) or ""
            medias, refus = pieces_deposees(donnees, compte)
            if refus is not None:
                return refus

        def trop(attente: int, message: str = "trop de messages pour cette personne") -> JSONResponse:
            return erreur(429, message, {"retry-after": str(attente), "cache-control": "no-store"}, attente=attente)

        if not conversations.debit_libre(personne, role):
            return trop(conversations.debit_attente(personne, role))
        if (atteint := conversations.plafond.libre(personne, role)) is not None:
            conversations.noter_plafond(atteint)
            return trop(conversations.plafond.attente(), "plafond du jour atteint")
        if not id_tour:
            trace: dict = {}
            tour = await conversations.repondre_api(personne, texte.strip(), role, noter_contact=False, trace=trace, bien=bien,
                                                    vu=vu)
            if tour is None:  # un autre tour de la même personne est passé entre-temps
                return trop(conversations.debit_attente(personne, role))
            if isinstance(tour, str):
                return trop(conversations.plafond.attente(), "plafond du jour atteint")
            reponse, echec = tour
            if echec:
                return erreur(503, "l'agent n'a pas pu répondre", {"cache-control": "no-store"}, reponse=reponse)
            return JSONResponse({"reponse": reponse, "id": trace["id"], "quand": trace["quand"], "cartes": [], "liste": []},
                                headers={"cache-control": "no-store"})
        if not place_au_registre():
            return trop(5, "trop de tours en cours")
        if id_tour in tours_du_panneau:
            return erreur(409, "tour déjà lancé", sans_cache())
        e = {"personne": personne, "tache": None, "t": None, "fini": None, "reponse": None}
        tours_du_panneau[id_tour] = e
        e["tache"] = asyncio.create_task(tour_du_panneau(e, id_tour, personne, compte, texte.strip(), medias, bien, vu))
        await asyncio.wait({e["tache"]}, timeout=ATTENTE_PANNEAU)
        if e["reponse"] is None:
            return JSONResponse({"en_cours": True}, status_code=202, headers=sans_cache())
        return tour_rendu(e)

    def cle_du_site(requete: Request) -> JSONResponse | None:
        """La clé du site d'une route GET du panneau, comme GET /site/conversation ; None si elle passe."""
        if relations is None or len(cle_site) < 32:
            return erreur(404, "introuvable")
        jeton = (requete.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        if not hmac.compare_digest(jeton.encode(), cle_site.encode()):
            return erreur(401, "clé refusée")
        return None

    def tour_de_la_personne(id_tour: str, personne: str) -> dict | None:
        """Le tour du panneau de cette personne ; inconnu, ou d'une autre : None (la même réponse, 404)."""
        e = tours_du_panneau.get(id_tour)
        return e if e is not None and e["personne"] == personne else None

    @app.get("/site/conversation/tour")
    async def site_conversation_tour(requete: Request, tour: str = ""):
        """Un tour du panneau en tâche de fond, relu par la gestion (lot 4 du panneau) : {en_cours: true, etapes: [{code, n}]}
        tant qu'il tourne, puis ce que rend POST /site/conversation quand il finit (200, 503 avec `reponse`, ou 429).
        Tour inconnu, oublié, arrêté ou d'une autre personne : 404. Ne compte pas comme un tour."""
        if (refus := cle_du_site(requete)) is not None:
            return refus
        if not panneau.FORME_DU_TOUR.fullmatch(tour):
            return erreur(400, "tour : 32 caractères hexadécimaux")
        personne, refus = await personne_du_panneau(requete, "GET", "/site/conversation/tour")
        if refus is not None:
            return refus
        oublier_les_echus()
        e = tour_de_la_personne(tour, personne)
        if e is None:
            return erreur(404, "tour inconnu", sans_cache())
        return tour_rendu(e)

    @app.get("/site/conversation/piece")
    async def site_conversation_piece(requete: Request, tour: str = "", n: str = ""):
        """Les octets d'une pièce qu'un tour fini du panneau a gardée (une fiche, une photo), sous son type, jamais gardés
        en cache ; un lien, une pièce absente, un tour inconnu ou d'une autre personne : 404. Ne compte pas comme un tour."""
        if (refus := cle_du_site(requete)) is not None:
            return refus
        if not panneau.FORME_DU_TOUR.fullmatch(tour) or not re.fullmatch(r"[1-9][0-9]{0,2}", n):
            return erreur(400, "tour : 32 caractères hexadécimaux ; n : le numéro de la pièce")
        personne, refus = await personne_du_panneau(requete, "GET", "/site/conversation/piece")
        if refus is not None:
            return refus
        oublier_les_echus()
        e = tour_de_la_personne(tour, personne)
        pieces = e["reponse"][3] if e is not None and e["reponse"] is not None else []
        p = pieces[int(n) - 1] if int(n) <= len(pieces) else None
        if p is None or not p.get("octets"):
            return erreur(404, "pièce inconnue", sans_cache())
        return Response(p["octets"], media_type=p.get("type") or "application/octet-stream",
                        headers=sans_cache(**{"x-content-type-options": "nosniff"}))

    @app.post("/site/conversation/arreter")
    async def site_conversation_arreter(requete: Request):
        """« Arrêter » du panneau (lot 4) : {tour} ; la tâche du tour est annulée et le tour oublié. Rien n'est envoyé, aucune
        réponse n'entre au fil ; ce qu'un outil a déjà enregistré le reste. {arrete: true} ; un tour déjà fini : {arrete:
        false} (sa réponse est au fil). La signature porte sur le corps reçu, tel quel."""
        donnees, brut, refus = await site_brut(requete, corps_max=CORPS_CONVERSATION)
        if refus is not None:
            return refus
        id_tour = donnees.get("tour")
        if set(donnees) != {"tour"} or not (isinstance(id_tour, str) and panneau.FORME_DU_TOUR.fullmatch(id_tour)) or brut is None:
            return erreur(400, "corps : {tour}, 32 caractères hexadécimaux")
        personne, refus = await personne_du_panneau(requete, "POST", "/site/conversation/arreter", brut)
        if refus is not None:
            return refus
        e = tour_de_la_personne(id_tour, personne)
        if e is None:
            return erreur(404, "tour inconnu", sans_cache())
        if e["reponse"] is not None:
            return JSONResponse({"arrete": False}, headers=sans_cache())
        del tours_du_panneau[id_tour]
        e["tache"].cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await e["tache"]
        return JSONResponse({"arrete": True}, headers=sans_cache())

    @app.get("/site/conversation")
    async def site_conversation_fil(requete: Request, avant: str = ""):
        """Le fil de la personne reliée au compte, pour le panneau : ses messages écrits ou dits (texte, vocal transcrit)
        et ceux d'Alix (texte, vocal, rappel envoyé en texte libre), du plus ancien au plus récent, 30 par page ; `suite` :
        l'`avant` de la page plus ancienne, ou null. Les fiches, vidéos, photos, modèles Meta et listes envoyés n'y sont
        pas. `echec: true` sur un message d'Alix : l'excuse d'un tour en échec (phrases.EXCUSE) ; absent des autres."""
        if relations is None or len(cle_site) < 32:
            return erreur(404, "introuvable")
        jeton = (requete.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        if not hmac.compare_digest(jeton.encode(), cle_site.encode()):
            return erreur(401, "clé refusée")
        borne = None
        if avant:
            try:
                borne = float(avant)
            except ValueError:
                borne = None
            if borne is None or not math.isfinite(borne) or borne <= 0:
                return erreur(400, "avant : un nombre")
        personne, refus = await personne_du_panneau(requete, "GET", "/site/conversation")
        if refus is not None:
            return refus
        if conversations.fil is None:
            return erreur(503, "fil hors service")
        lignes = await asyncio.to_thread(conversations.fil.page, personne, GENRES_DU_PANNEAU, borne, PAGE_DU_PANNEAU + 1)
        page = lignes[:PAGE_DU_PANNEAU]
        messages = [{"id": l["id"], "de": "greg" if l["sens"] == "recu" else "alix", "genre": l["genre"], "texte": l["texte"],
                     "quand": l["quand"], **({"echec": True} if (l["sens"], l["genre"]) == ("envoye", "texte")
                                             and l["texte"].strip() in phrases.EXCUSE else {})}
                    for l in reversed(page) if l["sens"] in ("recu", "envoye")]
        suite = page[-1]["quand"] if len(lignes) > PAGE_DU_PANNEAU else None
        return JSONResponse({"messages": messages, "suite": suite}, headers={"cache-control": "no-store"})

    @app.post("/site/conversation/trace")
    async def site_conversation_trace(requete: Request):
        """La trace d'une action faite depuis le panneau d'Alix de la gestion (lot 3 du panneau, 18.12.2026) : un message
        d'Alix ajouté au fil de la personne reliée au compte. Ni tour d'agent, ni envoi WhatsApp, ni fenêtre de 24 heures.
        La signature du compte porte sur le texte et sur cette route : celle d'un tour n'y vaut pas. Le débit de la personne
        est lu, pas compté : une trace ne prend pas la place d'un tour. Genre `trace` dans le fil : le prochain tour du
        panneau la relit (Conversations.repondre_api), le résumé du fil l'étiquette « Gestion » ; GET /site/conversation la
        rend comme un message d'Alix."""
        if licence_echue():
            return erreur(503, "licence échue")
        donnees, refus = await site(requete, corps_max=CORPS_CONVERSATION)
        if refus is not None:
            return refus
        if set(donnees) != {"texte"}:
            return erreur(400, "corps : {texte}")
        texte = donnees["texte"]
        if not isinstance(texte, str) or not texte.strip() or len(texte) > TRACE_MAX:
            return erreur(400, f"texte : de 1 à {TRACE_MAX} caractères")
        personne, refus = await personne_du_panneau(requete, "POST", "/site/conversation/trace", texte)
        if refus is not None:
            return refus
        if not conversations.debit_libre(personne, "gestionnaire"):
            attente = conversations.debit_attente(personne, "gestionnaire")
            return erreur(429, "trop de messages pour cette personne", {"retry-after": str(attente), "cache-control": "no-store"},
                          attente=attente)
        trace = await conversations.noter_trace(personne, texte.strip())
        if trace is None:
            return erreur(503, "fil hors service")
        return JSONResponse(trace, headers={"cache-control": "no-store"})

    @app.get("/site/rappels")
    async def site_rappels(requete: Request):
        """Les rappels de la personne reliée au compte, pour le panneau d'Alix de la gestion (lot 3 du panneau) : ceux en
        attente, et ceux envoyés ou différés des sept derniers jours, du plus récent au plus ancien, 50 au plus. Le rappel,
        lui, part toujours sur WhatsApp."""
        if relations is None or len(cle_site) < 32:
            return erreur(404, "introuvable")
        jeton = (requete.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        if not hmac.compare_digest(jeton.encode(), cle_site.encode()):
            return erreur(401, "clé refusée")
        personne, refus = await personne_du_panneau(requete, "GET", "/site/rappels")
        if refus is not None:
            return refus
        if conversations.rappels is None:
            return erreur(503, "rappels hors service")
        depuis = time.time() - RAPPELS_JOURS * 86_400
        lignes = await asyncio.to_thread(conversations.rappels.recents, personne, depuis, RAPPELS_DU_PANNEAU)
        # L'heure d'un rappel sans heure dite (rappels.heure du client) : la gestion y reporte « Plus tard » (lot 3).
        return JSONResponse({"rappels": lignes, "heure": conversations.conf.rappels.heure}, headers={"cache-control": "no-store"})

    @app.get("/site/appels")
    async def site_appels(requete: Request):
        """Les visiteurs WhatsApp qu'Alix a mis en relation avec le courtier (transmettre_contact) ces sept derniers jours, et
        qui attendent son appel, pour « À traiter » du panneau de la gestion (lot 5 du panneau, décision 5) : {appels:
        [{personne, nom, quand}]}, du plus ancien au plus récent. Le compte signé du panneau, comme /site/rappels : GET
        /site/journal ne demande que la clé du site, posée aussi sur les sites publics. Rien n'est écrit."""
        if (refus := cle_du_site(requete)) is not None:
            return refus
        personne, refus = await personne_du_panneau(requete, "GET", "/site/appels")
        if refus is not None:
            return refus
        appels = await relations.visiteurs.appels_attendus(APPELS_JOURS)
        return JSONResponse({"appels": appels}, headers=sans_cache())

    def envoi_rendu(attente: dict | None) -> dict | None:
        """L'envoi préparé, pour le panneau : à qui, quoi, depuis quand ; jamais le mot de passe. `titre` : le titre du bien
        (celui rangé à la préparation, sinon la légende de la fiche), ou None ; `mot_de_passe` : vrai quand le mot de passe
        du bien part avec l'envoi (relu dans la gestion au moment d'envoyer, jamais rangé ici) ; `texte` : le message tel
        qu'il partira (la mise en forme et les remplacements d'envoyer_de_soi_meme), ou None s'il n'y en a pas, ou s'il est
        déjà parti lors d'un essai en panne ; `numero` : None pour un visiteur venu par un logiciel ; `depart` : « en_cours »,
        « incertain », ou None (Visiteurs.envoi_et_issue)."""
        if not attente:
            return None
        numero = attente.get("numero")
        texte = "" if "texte" in (attente.get("partis") or []) else attente.get("texte") or ""
        document = attente.get("document")
        legende = (document.get("legende") or None) if isinstance(document, dict) else None
        return {"nom": attente.get("nom") or None, "numero": None if str(numero).startswith("api:") else numero,
                "sujet": attente.get("sujet") or "",
                "document": (document.get("nom") or None) if isinstance(document, dict) else None,
                "quand": attente.get("quand"), "slug": attente.get("slug") or None,
                "titre": attente.get("titre") or legende, "mot_de_passe": bool(attente.get("secret")),
                "texte": conversations.remplaceur.texte(nettoyer(texte)) or None, "depart": attente.get("depart")}

    def envoi_nomme(a: dict) -> dict:
        """Ce que les réponses de /site/envoi disent d'un envoi parti, arrêté ou refusé : son état, à qui, le bien, s'il porte une
        fiche ; `recherche`, celle que le courtier a visée (proposer_bien_au_client : le numéro seul ne départage pas deux
        clients) ; `incertain`, quand personne ne peut dire que rien n'est parti."""
        numero = None if str(a.get("numero")).startswith("api:") else a.get("numero")
        return {"etat": a["etat"], "nom": a.get("nom") or numero, "numero": numero, "slug": a.get("slug") or None,
                "document": bool(a.get("document")), **{k: a[k] for k in ("recherche", "incertain") if a.get(k)}}

    def issue_rendue(i: dict) -> dict:
        """L'issue d'un envoi, ou l'envoi en route (`fini` null) : `quand`, celui de sa préparation ; `fini`, l'heure où elle a
        été connue ; `par`, panneau (le geste) ou fil (au oui dans la conversation)."""
        return {"quand": i["quand"], **envoi_nomme(i), "par": i["par"], "fini": i.get("fini")}

    @app.get("/site/envoi")
    async def site_envoi(requete: Request):
        """L'envoi préparé pour la personne reliée au compte (lot 4 du panneau, décision 6), que la gestion montre dans « À
        traiter » : par envoyer_a_un_contact ou, dans un tour du panneau, par repondre_visiteur et repondre_partenaire
        (23.12.2026). {envoi: {nom, numero, sujet, document, quand, slug, titre, mot_de_passe, texte, depart} | null, issue},
        `document` le nom de la fiche ou null, `slug` le bien du site à inscrire dans la recherche du client, ou null
        (toujours null pour une réponse), `texte` le message exact ou null (envoi_rendu).

        `depart` : null (rien de tenté, ou un échec sûr) ; `en_cours` (pris, par le geste ou au oui dans la conversation, son
        issue pas encore connue) ; `incertain` (le dernier essai s'est arrêté sans qu'on sache si Meta a pris le message).
        L'envoi se rend, et « Envoyer » marche, 30 jours s'il a été préparé dans le panneau ou déjà rendu ici dans ses 15
        minutes ; sinon il expire à 15 minutes (visiteurs.encore_rendu).

        `issue` : la dernière connue, sept jours après `fini`, ou null (issue_rendue), sans le texte du message ; `etat` :
        envoye | ouverture | echec | bloque | plafond | annule | change. Un envoi remis à envoyer n'en a pas."""
        if (refus := cle_du_site(requete)) is not None:
            return refus
        personne, refus = await personne_du_panneau(requete, "GET", "/site/envoi")
        if refus is not None:
            return refus
        envoi, issue = await relations.visiteurs.envoi_et_issue(personne)
        return JSONResponse({"envoi": envoi_rendu(envoi), "issue": issue and issue_rendue(issue)}, headers=sans_cache())

    @app.post("/site/envoi")
    async def site_envoi_geste(requete: Request):
        """« Envoyer » ou « Annuler » l'envoi préparé, depuis « À traiter » (lot 4 du panneau, décision 6) : {geste, quand?}, le
        geste de Visiteurs.geste. envoyer : le cœur de l'outil confirmer_envoi, ses contrôles (plafond du jour, fenêtre de 24
        heures et modèle d'ouverture), sans celui du « même tour » ni celui des notes lues ; le bien n'est pas inscrit dans la
        recherche du client, la gestion l'inscrit elle-même. annuler : l'envoi est effacé, rien ne part. Rend {etat, nom, numero,
        slug, document, recherche?, incertain?} (envoi_nomme) ; etat :
        envoye, ouverture : parti, ou annoncé par le modèle d'ouverture.
        echec : rien n'est parti (fenêtre de 24 heures sans modèle d'ouverture, ou qui le refuse, gestion qui refuse le mot de
        passe, refus de Meta, connexion jamais ouverte), ni ne partira de lui-même : l'envoi reste tel qu'il était, `quand`
        compris, et le même geste réessaie ; une partie déjà partie (le texte avant la fiche) est marquée et ne repart pas, et
        l'envoi n'est compté au jour qu'une fois. Rien n'est remis si un autre envoi a été préparé entre-temps, ou si tout est
        parti.
        incertain : coupé après le départ de la requête, ou une panne que Meta n'explique pas : elle a pu prendre le message ;
        l'envoi reste comme pour echec. Au-delà des 24 heures, on ne sait pas si l'annonce est partie : tout est gardé pour la
        réponse de la personne, et rien n'est remis.
        bloque (un numéro bloqué depuis la préparation), plafond (celui du jour), change (la question ou la demande réglée
        entre-temps, le bien changé) : rien ne part, l'envoi est effacé.
        annule : effacé. aucun : rien de préparé, ou il y a trop longtemps ; nom, numero et slug à null.
        `incertain: true` : annulé ou refusé après un essai incertain, ou une partie déjà partie.
        Pas un tour : ni débit ni plafond de tours. La signature porte sur le corps reçu, tel quel.

        Une réponse à un visiteur ou à un partenaire, préparée dans le panneau (Visiteurs._confirmer_une_reponse) : ni plafond
        du jour ni modèle d'ouverture, donc jamais `plafond` ; `ouverture` : gardée jusqu'à son prochain message (plus de 24
        heures), ou son prochain passage (un visiteur venu par un logiciel).

        `quand` (facultatif, un nombre) : le `quand` de l'envoi que la gestion a montré, tel que GET /site/envoi le rend. Il
        nomme l'envoi que le geste confirme ou annule (à la milliseconde), tant qu'il se rend encore, sans la limite des 15
        minutes. L'envoi préparé n'a pas ce `quand` : rien ne part, rien n'est effacé ; s'il est celui de l'envoi en route ou de
        la dernière issue, la réponse est cette issue (issue_rendue) avec `deja: true`, `etat` à en_cours tant qu'elle n'est pas
        connue, sinon `aucun`. Sans lui : l'envoi préparé depuis moins de 15 minutes, et ni en_cours, ni incertain (echec), ni
        change (aucun)."""
        if licence_echue():
            return erreur(503, "licence échue")
        donnees, brut, refus = await site_brut(requete, corps_max=CORPS_CONVERSATION)
        if refus is not None:
            return refus
        quand = donnees.get("quand") if isinstance(donnees, dict) else None
        if (not isinstance(donnees, dict) or set(donnees) - {"quand"} != {"geste"} or donnees["geste"] not in ("envoyer", "annuler")
                or ("quand" in donnees and (isinstance(quand, bool) or not isinstance(quand, (int, float))
                                            or not math.isfinite(quand)))
                or brut is None):
            return erreur(400, "corps : {geste: envoyer ou annuler, quand?: un nombre}")
        personne, refus = await personne_du_panneau(requete, "POST", "/site/envoi", brut)
        if refus is not None:
            return refus
        envoi = await relations.visiteurs.geste(personne, donnees["geste"], quand)
        if envoi is None:
            rendu = {"etat": "aucun", "nom": None, "numero": None, "slug": None}
        else:
            rendu = {**issue_rendue(envoi), "deja": True} if envoi.get("deja") else envoi_nomme(envoi)
        return JSONResponse(rendu, headers=sans_cache())

    @app.post("/site/match")
    async def site_match(requete: Request):
        """Un bien envoyé au client depuis l'écran Match de la gestion (24.12.2026) : {cle, slug, numero, langue, variables,
        texte}, le corps signé tel quel. Rend {etat, motif} sans attendre l'envoi (BienAuClient.envoyer) : la fiche se
        compose et le message part en tâche de fond, chaque état est poussé à la gestion. Pas un tour : ni débit ni plafond de
        tours ; le plafond d'envois du jour est celui des envois d'Alix."""
        if licence_echue():
            return erreur(503, "licence échue")
        donnees, brut, refus = await site_brut(requete, corps_max=CORPS_CONVERSATION)
        if refus is not None:
            return refus
        if brut is None:
            return erreur(400, "corps : du JSON en UTF-8")
        personne, refus = await personne_du_panneau(requete, "POST", "/site/match", brut)
        if refus is not None:
            return refus
        if conf.whatsapp is None or not relations.bien_au_client.ouvert(personnes.compte(personne)):
            return erreur(404, "introuvable")
        from packs.immobilier.bien_au_client import lire_corps
        from packs.immobilier.gestion import GestionErreur

        try:
            rendu = await relations.bien_au_client.envoyer(personne, lire_corps(donnees))
        except ValueError as e:
            return erreur(400, str(e)[:200])
        except GestionErreur:
            return erreur(502, "gestion du site injoignable")
        if rendu is None:
            return erreur(409, "clé déjà prise")
        return JSONResponse(rendu, headers=sans_cache())

    # Les services des annonces : ceux de l'agent, ou ceux des relations passées à creer (essais).
    services_fiche = services if services is not None else getattr(getattr(relations, "reseau", None), "s", None)

    @app.get("/site/fiche-pdf")
    async def site_fiche_pdf(requete: Request, slug: str = "", version: str = "", langue: str = ""):
        """La fiche PDF d'une annonce, pour le bouton « Télécharger le PDF » de la gestion du site (10.12.2026) : le même
        chemin que fiche_pdf pour une annonce du site, rien n'est envoyé sur WhatsApp. Le compte de gestion est `compte`
        s'il est l'un des comptes de GESTIONNAIRES, sinon le premier ; ses coordonnées vont sur la version « marque »."""
        s = services_fiche
        if s is None or not s.modele_fiche or len(cle_site) < 32:
            return erreur(404, "introuvable")
        jeton = (requete.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        if not hmac.compare_digest(jeton.encode(), cle_site.encode()):
            return erreur(401, "clé refusée")
        if not re.fullmatch(r"[a-z0-9-]{1,120}", slug) or version not in ("marque", "anonyme") or langue not in ("fr", "en"):
            return erreur(400, "slug, version (marque ou anonyme), langue (fr ou en)")
        comptes = list(dict.fromkeys(s.personnes.gestionnaires.values()))
        if not comptes:
            return erreur(404, "introuvable")
        # Le compte arrive dans l'en-tête X-Gestion-Compte : ni nom ni adresse dans l'URL, qui finit dans les journaux.
        compte = (requete.headers.get("x-gestion-compte") or "").strip()
        compte = compte if compte in comptes else comptes[0]
        from packs.immobilier.annonces import fiche_du_site
        from packs.immobilier.gestion import GestionErreur

        try:
            await s.gestion.appel(compte, "GET", f"/annonces/{slug}")
            pdf, nom, _ = await fiche_du_site(s, compte, slug, version, langue, sans_prix=False)
        except Exception as e:
            cause = e if isinstance(e, GestionErreur) else e.__cause__
            if isinstance(cause, GestionErreur) and cause.statut == 404:
                return erreur(404, "annonce inconnue")
            log.error("fiche PDF du site non composée (%s, %s) : %s", conf.id, slug, _message(cause or e))
            return erreur(502, "fiche non composée")
        return Response(bytes(pdf), media_type="application/pdf",
                        headers={"content-disposition": f'attachment; filename="{nom}"', "cache-control": "no-store"})

    @app.post("/site/fiche-pdf")
    async def site_fiche_apercu(requete: Request, carte: str = ""):
        """La carte des pages d'un brouillon de fiche, pour l'éditeur de la gestion du site (étape 5 du plan de la fiche
        PDF, 17.12.2026) : ?carte=1, corps {slug, version, langue, fiche}, `fiche` les six champs en cours d'édition,
        composés par-dessus l'annonce (apercu_du_site) avec les mêmes filets que le PDF, sans rien écrire. Rend {pages,
        hauteur_utile, carte, photos}. Le compte, la clé et les refus comme GET /site/fiche-pdf ; une fiche que le
        compositeur ou le contrôle anonyme refuse : 422 avec sa raison."""
        s = services_fiche
        if s is None or not s.modele_fiche or len(cle_site) < 32:
            return erreur(404, "introuvable")
        jeton = (requete.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        if not hmac.compare_digest(jeton.encode(), cle_site.encode()):
            return erreur(401, "clé refusée")
        if carte != "1":
            return erreur(400, "carte=1")
        # La porte exige content-length, mais rien ne garantit qu'il survive au passage par l'objet de l'agent jusqu'au
        # conteneur (un corps peut y arriver découpé, sans longueur) : annoncée, elle est vérifiée d'abord ; dans tous
        # les cas, la lecture s'arrête au-delà de BROUILLON_FICHE_OCTETS.
        longueur = requete.headers.get("content-length")
        if longueur is not None and not longueur.isdigit():
            return erreur(400, "longueur illisible")
        if longueur is not None and int(longueur) > BROUILLON_FICHE_OCTETS:
            return erreur(413, "fiche trop grosse")
        morceaux, lus = [], 0
        async for morceau in requete.stream():
            lus += len(morceau)
            if lus > BROUILLON_FICHE_OCTETS:
                return erreur(413, "fiche trop grosse")
            morceaux.append(morceau)
        brut = b"".join(morceaux)
        try:
            corps = garde.lire_json(brut)
        except ValueError:
            corps = None
        if not isinstance(corps, dict):
            return erreur(400, "corps : {slug, version, langue, fiche}")
        slug, version, langue = corps.get("slug"), corps.get("version"), corps.get("langue")
        if (not isinstance(slug, str) or not re.fullmatch(r"[a-z0-9-]{1,120}", slug) or version not in ("marque", "anonyme")
                or langue not in ("fr", "en")):
            return erreur(400, "slug, version (marque ou anonyme), langue (fr ou en)")
        comptes = list(dict.fromkeys(s.personnes.gestionnaires.values()))
        if not comptes:
            return erreur(404, "introuvable")
        compte = (requete.headers.get("x-gestion-compte") or "").strip()
        compte = compte if compte in comptes else comptes[0]
        from packs.immobilier import fiche as fiches_mod
        from packs.immobilier.annonces import BrouillonIllisible, apercu_du_site
        from packs.immobilier.gestion import GestionErreur

        try:
            apercu = await apercu_du_site(s, compte, slug, version, langue, corps.get("fiche"))
        except BrouillonIllisible as e:
            return erreur(400, str(e))
        except fiches_mod.FicheRefusee as e:
            return erreur(422, "fiche refusée", {"cache-control": "no-store"}, raison=e.raison)
        except Exception as e:
            cause = e if isinstance(e, GestionErreur) else e.__cause__
            if isinstance(cause, GestionErreur) and cause.statut == 404:
                return erreur(404, "annonce inconnue")
            log.error("aperçu de fiche non composé (%s, %s) : %s", conf.id, slug, _message(cause or e))
            return erreur(502, "fiche non composée")
        return JSONResponse(apercu, headers={"cache-control": "no-store"})

    # La remise au propre d'un texte dicté : le modèle principal en service, une consigne à part (noyau/dictee_consigne.py).
    remettre = remettre or dictees.remise(lambda: _redactrice(conversations.conf, cles))
    bornes_jeton = dictees.Bornes(dictees.DEBITS_JETON, rendus=(2,))
    bornes_propre = dictees.Bornes(dictees.DEBITS_PROPRE)

    def qui_dicte(requete: Request) -> tuple[list[str], str] | None:
        """Ce que la demande engage : le client, et le compte de la gestion (X-Gestion-Compte, facultatif) ; None s'il est
        mal formé. Le compte va au journal condensé (8 caractères), jamais son adresse ni le texte."""
        compte = (requete.headers.get("x-gestion-compte") or "").strip()
        if compte and not dictees.FORME_COMPTE.fullmatch(compte):
            return None
        return ["client", *([f"compte:{compte}"] if compte else [])], dictees.condense(compte)

    def trop_de_dictees(attente: int, route: str, compte: str) -> JSONResponse:
        log.warning("dictée : débit atteint (%s, %s, compte %s)", conf.id, route, compte)
        return erreur(429, "trop de demandes", attente=attente, entetes={**sans_garde, "retry-after": str(attente)})

    def mots_du_corps(donnees: dict) -> list[str] | None:
        brut = donnees.get("mots")
        return None if brut is not None and not isinstance(brut, list) else dictees.mots_retenus(brut)

    @app.post("/site/dictee")
    async def site_dictee(requete: Request):
        """Une session de dictée en direct pour l'éditeur des notes de la gestion (étape 6, 14.12.2026) : un jeton à usage
        unique de Scribe Realtime, pris avec la clé ElevenLabs du conteneur (jamais donnée à la gestion), l'adresse
        WebSocket qui le porte et les mots-clés retenus, que la page envoie à l'ouverture (update_keyterms)."""
        donnees, refus = await site(requete, relations_requises=False)
        if refus is not None:
            return refus
        if conversations.voie is None:
            return erreur(404, "introuvable")
        mots, engage = mots_du_corps(donnees), qui_dicte(requete)
        if mots is None or engage is None:
            return erreur(400, "mots : une liste de textes ; X-Gestion-Compte : une adresse e-mail ou rien")
        qui, compte = engage
        if attente := bornes_jeton.prendre(qui):
            return trop_de_dictees(attente, "jeton", compte)
        try:
            j = await dictees.jeton(conversations.voie, dictees.DUREE_S)
        except dictees.JetonRefuse as e:  # le statut d'ElevenLabs seul, jamais sa réponse
            bornes_jeton.rendre(qui)
            log.error("dictée : pas de jeton (%s, compte %s) : %s", conf.id, compte, e)
            return erreur(502, "dictée indisponible", entetes=sans_garde)
        return JSONResponse({"jeton": j, "adresse": dictees.adresse(conversations.voie.reglages.serveur, j), "mots": mots,
                             "duree": dictees.DUREE_S}, headers=sans_garde)

    @app.post("/site/dictee/propre")
    async def site_dictee_propre(requete: Request):
        """Un texte dicté remis au propre (étape 6) : rendu seul, ou 502 quand le modèle échoue ou rend un texte vide ou
        bien plus long que le texte dicté ; rien n'est gardé."""
        donnees, refus = await site(requete, relations_requises=False, corps_max=dictees.CORPS_MAX)
        if refus is not None:
            return refus
        texte, mots = donnees.get("texte"), mots_du_corps(donnees)
        if not isinstance(texte, str) or not texte.strip() or len(texte) > dictees.TEXTE_MAX:
            return erreur(400, f"texte : de 1 à {dictees.TEXTE_MAX} caractères")
        engage = qui_dicte(requete)
        if mots is None or engage is None:
            return erreur(400, "mots : une liste de textes ; X-Gestion-Compte : une adresse e-mail ou rien")
        qui, compte = engage
        if attente := bornes_propre.prendre(qui):
            return trop_de_dictees(attente, "propre", compte)
        propre = await remettre(texte.strip(), mots)
        if propre is None:
            log.warning("dictée : texte non remis au propre (%s, compte %s)", conf.id, compte)
            return erreur(502, "texte non remis au propre", entetes=sans_garde)
        return JSONResponse({"texte": propre}, headers=sans_garde)

    cle_vocal = env.get("VOCAL_CLE", "")

    @app.post("/vocal")
    async def vocal(requete: Request):
        """Un vocal que l'agent dit de lui-même à un gestionnaire, à la demande de l'équipe (ancienne route /vocal d'Alix FSP) :
        jamais en texte. Rend « parti », « attente » (hors des 24 heures : il part à son prochain message), « echec » ou
        « sans voix »."""
        if licence_echue():
            return erreur(503, "licence échue")
        if len(cle_vocal) < 32 or conf.whatsapp is None:
            return erreur(404, "introuvable")
        jeton = (requete.headers.get("authorization") or "").removeprefix("Bearer ").strip()
        if not hmac.compare_digest(jeton.encode(), cle_vocal.encode()):
            return erreur(401, "clé refusée")
        corps = await requete.body()
        if len(corps) > entree_api.CORPS_MAX:
            return erreur(413, "requête trop grosse")
        try:
            donnees = garde.lire_json(corps)
        except ValueError:
            return erreur(400, "corps : du JSON")
        numero = str((donnees or {}).get("numero") or "").strip() if isinstance(donnees, dict) else ""
        texte = str((donnees or {}).get("texte") or "").strip()[:4000] if isinstance(donnees, dict) else ""
        compte = personnes.compte(numero) if numero and not numero.startswith("api:") else None
        if not compte or not texte:  # seulement à un gestionnaire, jamais à un visiteur
            return erreur(400, "numero (un gestionnaire) et texte")
        from .whatsapp import chiffres

        etat = await conversations.vocal_de_soi_meme(f"+{chiffres(numero)}", texte)
        return JSONResponse({"etat": etat}, status_code=200 if etat in ("parti", "attente") else 503)

    def interne(requete: Request) -> bool:
        jeton = requete.headers.get("x-megga-interne", "")
        return bool(jeton_interne) and hmac.compare_digest(jeton.encode(), jeton_interne.encode())

    @app.post("/interne/rappels")
    async def interne_rappels(requete: Request):
        if not interne(requete):
            return Response("refusé", status_code=401)
        return await conversations.envoyer_rappels_echus(time.time())

    @app.post("/interne/enveloppe")
    async def interne_enveloppe(requete: Request):
        """{vide} : les conversations du mois sont épuisées, l'agent ne répond plus aux visiteurs ; ou elles ne le sont plus."""
        if not interne(requete):
            return Response("refusé", status_code=401)
        vide = (await corps_json(requete)).get("vide")
        if not isinstance(vide, bool):
            return erreur(400, "vide : vrai ou faux")
        conversations.plafond.suspendu = vide
        return {"vide": vide}

    @app.post("/interne/vider")
    async def interne_vider(requete: Request):
        if not interne(requete):
            return Response("refusé", status_code=401)
        return {"restantes": await finir_les_tours(delai_vider)}

    # L'entretien d'une conversation, par la porte (jeton interne) : la repartir à neuf, voir et annuler ses rappels
    # (audit du 17.11.2026 : des affirmations fausses restées dans l'historique, un rappel en double).
    PERSONNE = re.compile(r"\+\d{6,20}")
    # Une personne à effacer : un numéro, ou une personne d'un logiciel (noyau/api.py : api:<logiciel>:<identifiant>).
    PERSONNE_OU_API = re.compile(r"\+\d{6,20}|api:[a-z0-9][a-z0-9-]{0,19}:[A-Za-z0-9._-]{1,40}")

    async def corps_json(requete: Request) -> dict:
        try:
            d = garde.lire_json(await requete.body() or b"{}")
        except ValueError:
            return {}
        return d if isinstance(d, dict) else {}

    un_effacement = asyncio.Lock()  # un à la fois : un fil au plus attend la base, quel que soit leur nombre

    @app.post("/interne/effacer")
    async def interne_effacer(requete: Request):
        """L'effacement d'une personne (plan, 5.9), demandé par la porte, qui l'a déjà inscrite au registre
        d'effacements : toutes ses lignes, dans toutes les tables, puis la recopie confirmée (une écriture critique)."""
        if not interne(requete):
            return Response("refusé", status_code=401)
        personne = str((await corps_json(requete)).get("personne") or "")
        if not PERSONNE_OU_API.fullmatch(personne):
            return erreur(400, "personne : un numéro au format +41… ou un identifiant d'API")
        from . import effacement

        demande = time.time()  # ce qu'un gestionnaire pose sur elle depuis reste, pendant l'attente d'un tour aussi

        def de_la_base(avant: float | None = None) -> dict:
            try:
                traces.vider()  # les spans encore en attente d'écriture sont dans la base avant l'effacement
                return effacement.effacer(url, personne, avant, demande)
            finally:
                stockage.oublier_en_memoire(url, personne, base_traces)

        @contextlib.asynccontextmanager
        async def a_son_tour():
            """Un tour de cette personne en cours va au bout d'abord ; un tour qui arrive attend."""
            async with conversations._a_son_tour(personne), un_effacement:
                yield

        async def passer(dernier: bool = False) -> dict:
            """Un passage : la base, puis la mémoire, vidée même si la base refuse ; son compte du jour, au dernier passage seulement
            (la reprise n'y touche pas : ce que la mémoire garde ensuite, la personne l'a laissé en revenant)."""
            async with a_son_tour():
                try:
                    return await asyncio.to_thread(conversations.plafond.effacer, personne, de_la_base, dernier)
                finally:
                    conversations.oublier_en_memoire(personne)
                    personnes.oublier(personne)
                    for tour in [t for t, e in tours_du_panneau.items() if e["personne"] == personne and e["fini"] is not None]:
                        del tours_du_panneau[tour]

        tables = await passer()
        limite = time.time() + effacement.MARGE_S

        async def reprendre() -> None:
            """Le dernier passage, refusé par la base et rejoué : les lignes d'avant la fin du premier, avec la marge du registre. Ce
            qu'une personne revenue a écrit depuis reste."""
            async with a_son_tour():
                await asyncio.to_thread(de_la_base, limite)

        # Ce qui s'écrit encore pour elle hors du tour (le fil noté plus tard, un message en regroupement, un envoi en
        # route) : d'autres passages ensuite (relecture de la phase 3). Le dernier se rejoue si la base le refuse ; avant lui,
        # le suivant prend la suite.
        async def plus_tard(delai: float, dernier: bool):
            await asyncio.sleep(delai)
            if not await conversations.essayer("passage d'effacement refusé", passer, dernier) and dernier:
                conversations.insister("passage d'effacement refusé", reprendre)
        # Hors des tâches des tours : un arrêt n'attend pas ces passages (au pire, le rejeu du registre s'en charge).
        for i, delai in enumerate(EFFACEMENT_REPASSE_S, 1):
            t = asyncio.create_task(plus_tard(delai, i == len(EFFACEMENT_REPASSE_S)))
            EN_FOND.add(t)
            t.add_done_callback(EN_FOND.discard)
        try:
            confirme = await asyncio.to_thread(base_locale.confirmer, url)
        except base_locale.RecopieNonConfirmee as e:
            log.warning("effacement fait, %s", e)
            return JSONResponse({"tables": tables, "confirme": False}, status_code=503)
        return {"tables": tables, "confirme": confirme is not None}

    @app.post("/interne/exporter")
    async def interne_exporter(requete: Request):
        """Un export chiffré de la base vers le seau des exports (plan, 5.4 et 5.11), demandé par la porte une fois par
        jour : {genre, effacements} ; rend {cle, octets, lignes, duree_s}. Sous l'option B seulement."""
        if not interne(requete):
            return Response("refusé", status_code=401)
        if not sous_litestream:
            return erreur(409, "export chiffré : sous l'option B seulement")
        corps = await corps_json(requete)
        from . import sauvegarde

        try:
            # La clé publique de la demande (celle de la porte au moment de l'export), sinon celle du démarrage.
            cle = str(corps.get("cle_publique") or env.get("MEGGA_SAUVEGARDES_CLE", ""))
            return await asyncio.to_thread(sauvegarde.sauvegarder, url, str(corps.get("genre") or ""), cle, corps.get("effacements") or {}, conf.id)
        except (sauvegarde.ErreurSauvegarde, ValueError, OSError) as e:
            log.error("export en échec : %s", _message(e))
            return erreur(503, f"export en échec : {str(e)[:120]}")

    @app.post("/interne/oublier")
    async def interne_oublier(requete: Request):
        if not interne(requete):
            return Response("refusé", status_code=401)
        personne = str((await corps_json(requete)).get("personne") or "")
        if not PERSONNE.fullmatch(personne):
            return erreur(400, "personne : un numéro au format +41…")
        await conversations.oublier(personne)
        return {"oubliee": True}

    # Le pont avec le clone d'un gestionnaire (docs/pont-agent-clone.md), par la porte (jeton interne) : elle lit les
    # questions à déposer et à fermer chez les clones, et rapporte la réponse validée, rendue au visiteur sans modèle.
    @app.get("/interne/pont/questions")
    async def interne_pont_questions(requete: Request):
        if not interne(requete):
            return Response("refusé", status_code=401)
        if relations is None:
            return {"ouvertes": [], "closes": []}
        return await relations.visiteurs.questions_du_pont(time.time())

    @app.post("/interne/pont/reponse")
    async def interne_pont_reponse(requete: Request):
        if not interne(requete):
            return Response("refusé", status_code=401)
        d = await corps_json(requete)
        ref, reponse = str(d.get("ref") or "").strip(), d.get("reponse")
        if relations is None or not re.fullmatch(r"[A-Za-z0-9]{1,8}\.\d{1,12}\.[0-9A-Fa-f]{8}", ref):
            return erreur(404, "introuvable")
        if not isinstance(reponse, str):
            return erreur(400, "reponse : un texte, 1 500 caractères au plus")
        try:
            return {"etat": await relations.visiteurs.repondre_par_le_pont(ref, reponse)}
        except ValueError:  # vide, ou trop longue une fois nettoyée : elle ne partira pas, la porte ne la rapporte plus
            return erreur(400, "reponse : un texte, 1 500 caractères au plus")
        except Exception as e:
            # L'envoi a échoué et la question est rouverte : la porte rapporte la réponse à son passage suivant. Le
            # journal ne garde que la classe de l'erreur, jamais son texte (il peut porter celui de Meta).
            log.error("réponse du pont non remise : %s", type(e).__name__)
            # `incertain` : le visiteur l'a peut-être reçue. La porte attend alors une heure, le temps qu'une panne de Meta passe.
            return erreur(503, "envoi impossible, à rapporter de nouveau", incertain=depart_incertain(e))

    @app.get("/interne/rappels/{personne}")
    async def interne_rappels_de(personne: str, requete: Request):
        if not interne(requete):
            return Response("refusé", status_code=401)
        if not PERSONNE.fullmatch(personne) or rappels is None:
            return erreur(404, "introuvable")
        lignes = await asyncio.to_thread(rappels.lister, personne)
        return {"rappels": [{"id": l["id"], "quand": l["quand"], "texte": l["texte"]} for l in lignes]}

    @app.post("/interne/rappels/annuler")
    async def interne_rappels_annuler(requete: Request):
        if not interne(requete):
            return Response("refusé", status_code=401)
        d = await corps_json(requete)
        personne, ident = str(d.get("personne") or ""), str(d.get("id") or "").strip()
        if not PERSONNE.fullmatch(personne) or not ident or rappels is None:
            return erreur(400, "personne et id")
        return {"annule": bool(await asyncio.to_thread(rappels.annuler, personne, ident))}

    def lisible(requete: Request) -> Response | None:
        if not interne(requete):
            return Response("refusé", status_code=401)
        if lecture is None or journal is None or fil is None:
            return Response("suivi indisponible", status_code=503)
        return None

    def borne(valeur: str | None, defaut: int, maximum: int) -> int:
        try:
            return max(1, min(int(valeur or defaut), maximum))
        except ValueError:
            return defaut

    def date(valeur: str | None) -> float:
        try:
            return max(0.0, float(valeur or 0))
        except ValueError:
            return 0.0

    @app.get("/interne/suivi")
    async def interne_suivi(requete: Request):
        if (refus := lisible(requete)) is not None:
            return refus
        depuis = date(requete.query_params.get("depuis"))
        tours = await asyncio.to_thread(lecture.tours, depuis)
        totaux = await asyncio.to_thread(journal.totaux, depuis)
        valeurs = {g: await asyncio.to_thread(journal.valeurs, g, depuis) for g in suivi_agent.DELAIS}
        attente = await asyncio.to_thread(rappels.en_attente) if rappels is not None else 0
        return suivi_agent.resumer(conf, tours, totaux, attente, depuis, valeurs)

    @app.get("/interne/releve")
    async def interne_releve(requete: Request):
        if (refus := lisible(requete)) is not None:
            return refus
        jours = suivi_agent.jours_utc(borne(requete.query_params.get("jours"), 2, suivi_agent.JOURS_RELEVE), time.time())
        tours = await asyncio.to_thread(lecture.tours, jours[0][1])
        journaux = {j: await asyncio.to_thread(journal.totaux, debut, fin) for j, debut, fin in jours}
        valeurs = {j: {g: await asyncio.to_thread(journal.valeurs, g, debut, fin) for g in suivi_agent.DELAIS} for j, debut, fin in jours}
        attente = await asyncio.to_thread(rappels.en_attente) if rappels is not None else 0
        releve = suivi_agent.releve(conf, tours, journaux, jours, attente, version_image.carte(), valeurs)
        # Les envois refusés par Meta de la période, chacun avec sa clé : la porte les range au journal central du moteur.
        releve["envois_refuses"] = suivi_agent.envois_refuses(await asyncio.to_thread(journal.evenements, "envoi_refuse", jours[0][1], 100))
        if sous_litestream:  # les SLI de la base du jour (plan, 5.12) : des nombres seulement
            base = base_locale.RELEVE.carte()
            with contextlib.suppress(Exception):
                d = await asyncio.to_thread(base_locale.etat, url, None)
                base.update(octets=d["octets"], disque_libre_octets=d["disque_libre_octets"])
            releve["base"] = base
        return releve

    @app.get("/interne/suivi/conversations")
    async def interne_conversations(requete: Request):
        if (refus := lisible(requete)) is not None:
            return refus
        limite = borne(requete.query_params.get("limite"), 50, 200)
        # Le fil d'abord ; les tours d'Agno pour les conversations d'avant le fil.
        source = lecture if await asyncio.to_thread(fil.vide) else fil
        return {"conversations": await asyncio.to_thread(source.conversations, limite)}

    @app.get("/interne/suivi/conversations/{personne}")
    async def interne_echanges(personne: str, requete: Request):
        if (refus := lisible(requete)) is not None:
            return refus
        if not suivi_agent.PERSONNE.fullmatch(personne):
            return Response("personne", status_code=400)
        limite = borne(requete.query_params.get("limite"), 50, 200)
        messages = await asyncio.to_thread(fil.messages, personne, limite)
        if not messages:
            messages = await asyncio.to_thread(lecture.messages, personne, limite, EXCUSE)
        return {"personne": personne, "messages": [suivi_agent.message_lisible(m) for m in messages]}

    @app.get("/interne/suivi/alertes")
    async def interne_alertes(requete: Request):
        if (refus := lisible(requete)) is not None:
            return refus
        return {"alertes": await asyncio.to_thread(journal.alertes, date(requete.query_params.get("depuis")))}

    def cles_lisibles(requete: Request) -> Response | None:
        if not interne(requete):
            return Response("refusé", status_code=401)
        if cles_api is None:
            return Response("base absente", status_code=503)
        return None

    @app.get("/interne/cles")
    async def interne_cles(requete: Request):
        if (refus := cles_lisibles(requete)) is not None:
            return refus
        return {"cles": await asyncio.to_thread(cles_api.lister)}

    @app.post("/interne/cles")
    async def interne_ajouter_cle(requete: Request):
        """Une clé créée par l'atelier : son empreinte seulement, la clé ne vient jamais jusqu'ici."""
        if (refus := cles_lisibles(requete)) is not None:
            return refus
        try:
            d = garde.lire_json(await requete.body())
            ident, logiciel, empreinte = d["id"], d["logiciel"], d["empreinte"]
            debit, jour = entree_api.par_minute(d.get("par_minute")), entree_api.par_jour(d.get("par_jour"))
        except (ValueError, KeyError, TypeError):
            return erreur(400, "{id, logiciel, empreinte, par_minute, par_jour}")
        if not (isinstance(ident, str) and entree_api.IDENT_CLE.fullmatch(ident) and isinstance(logiciel, str)
                and entree_api.LOGICIEL.fullmatch(logiciel) and isinstance(empreinte, str) and entree_api.EMPREINTE.fullmatch(empreinte)):
            return erreur(400, "{id, logiciel, empreinte, par_minute, par_jour}")
        if not await asyncio.to_thread(cles_api.ajouter, ident, logiciel, empreinte, debit, par_jour=jour):
            return erreur(409, "clé déjà enregistrée")
        return {"id": ident, "logiciel": logiciel, "par_minute": debit, "par_jour": jour}

    @app.delete("/interne/cles/{ident}")
    async def interne_retirer_cle(ident: str, requete: Request):
        if (refus := cles_lisibles(requete)) is not None:
            return refus
        if not entree_api.IDENT_CLE.fullmatch(ident):
            return erreur(400, "identifiant de clé")
        return {"id": ident, "retiree": await asyncio.to_thread(cles_api.retirer, ident)}

    # Les traces d'Agno, dans la base de l'agent, réduites à leur structure avant l'écriture (noyau/traces.py).
    from agno.agent import Agent

    base_traces = agent.db if isinstance(agent, Agent) else None
    traces_voulues = (env.get("TRACES") or "oui").strip().lower() != "non"
    if base_traces is not None and traces_voulues:
        traces.activer(base_traces)

    @app.get("/interne/diagnostics")
    async def interne_diagnostics(requete: Request):
        """Nos contrôles, sans appel de modèle ni de réseau : chacun PASS, WARN ou FAIL, le pire fait le verdict."""
        if not interne(requete):
            return Response("refusé", status_code=401)
        return await asyncio.to_thread(diagnostiquer)

    def diagnostiquer() -> dict:
        controles = []

        def noter(nom: str, statut: str, detail: str) -> None:
            controles.append({"nom": nom, "statut": statut, "detail": detail})

        try:
            with stockage.moteur(url).connect() as c:
                c.execute(text("SELECT 1"))
            noter("base", "PASS", "répond")
        except Exception as e:  # le type seul : le message d'un pilote peut porter l'adresse de la base
            noter("base", "FAIL", type(e).__name__)
        if not traces_voulues:
            noter("traces", "PASS", "coupées")
        else:
            noter("traces", "PASS" if traces.actives() else "WARN", "actives" if traces.actives() else "inactives")
        purge = traces.DERNIERE_PURGE
        if purge is None:
            noter("purge", "WARN", "jamais")
        else:
            noter("purge", "PASS" if time.time() - purge < 2 * 86400 else "WARN", f"il y a {int(time.time() - purge)} s")
        for role, nom in (("modele_principal", conf.modeles.principal), ("modele_secours", conf.modeles.secours)):
            if not nom:
                continue
            cle = "ANTHROPIC_API_KEY" if nom.startswith("claude-") else "DEEPSEEK_API_KEY" if nom.startswith("deepseek-") else None
            posee = bool(cle and cles.get(cle))
            noter(role, "PASS" if posee else ("FAIL" if role == "modele_principal" else "WARN"), "clé posée" if posee else "clé absente")
        outils = len(getattr(agent, "tools", None) or []) if isinstance(agent, Agent) else 0
        noter("outils", "PASS" if outils else "WARN", str(outils))
        rang = {"PASS": 0, "WARN": 1, "FAIL": 2}
        return {"statut": max((c["statut"] for c in controles), key=rang.__getitem__), "controles": controles}

    if env.get("JWT_VERIFICATION_KEY"):
        from agno.os import AgentOS
        from agno.os.authz import Authorization

        os.environ.setdefault("JWT_VERIFICATION_KEY", env["JWT_VERIFICATION_KEY"])
        # Le jeton d'AgentOS ne protège que l'API d'AgentOS : nos routes ont leur propre garde (signature
        # de Meta, clé du logiciel, jeton interne), et /sante sert aux sondes.
        propres = [r.path for r in app.routes if hasattr(r, "path")]
        exclues = sorted({p.split("{", 1)[0] + "*" if "{" in p else p for p in propres})
        return AgentOS(agents=[agent], base_app=app, authorization=Authorization(excluded_route_paths=exclues),
                       telemetry=False).get_app()
    return app


def principal() -> None:
    import uvicorn

    logging.basicConfig(level=logging.INFO)
    # Sous Litestream, une requête qui traîne ne retient pas l'arrêt au-delà de 5 s (la dernière recopie attend).
    fin = {"timeout_graceful_shutdown": 5} if os.environ.get("MEGGA_RECOPIE") == "1" else {}
    uvicorn.run(creer(), host="0.0.0.0", port=int(os.environ.get("PORT", "8080")), access_log=False, **fin)
