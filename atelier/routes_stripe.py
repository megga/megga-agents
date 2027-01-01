"""Les routes de Stripe (21.11.2026), montées par atelier/app.py.

  POST /atelier/clients/{id}/stripe/lien     MEGGA ou le client (lot E4.3) : le lien de paiement de son abonnement (Checkout)
  POST /atelier/clients/{id}/stripe/portail  MEGGA ou le client (lot E4.3) : son portail (sa carte, ses factures, la résiliation)
  POST /atelier/recharges/evaluer            MEGGA : prélève une recharge pour chaque client sous son seuil ; la porte
                                             l'appelle toutes les 5 minutes, après les alertes
  POST /stripe                               Stripe : ses événements, signés (paiement, échec, résiliation, recharge)
  GET  /atelier/stripe/rattrapage            MEGGA : l'état du rattrapage des événements depuis le démarrage (phase 5 de la base)
  GET  /atelier/factures?jours=31             MEGGA : les factures payées ou refusées, et les recharges ajoutées à la main,
                                             chacune dans sa devise, avec le taux que son paiement a réglé

Chaque client paie dans sa devise (atelier/devises.py) : le lien, la recharge et la facture la portent, au prix saisi dans
cette devise (jamais converti) ; sans prix dans sa devise, ni lien ni recharge. Chaque facture payée garde ce que Stripe a
réglé (la transaction de son paiement : la devise du compte, le montant, le taux du jour), lu une fois après coup.

Le statut d'un abonnement suit Stripe : payé, actif ; échec de paiement, en retard ; résilié, parti. Une recharge n'est
comptée qu'une fois sa facture payée (l'événement), une seule fois par facture. Garde-fous : une tentative par heure et par
client, RECHARGES_MAX tentatives par mois d'abonnement, rien sans un seuil choisi ni une carte enregistrée.

Le premier abonnement vraiment payé d'un client récompense son parrainage (atelier/parrainage.py) ; les courriels partent
après, depuis la route du webhook, sans jamais la faire échouer. La fin du paiement garde l'adresse donnée à Stripe.

Sur l'option B de la base (phase 5 ; docs/base-cloudflare/README.md, 6.4, et ADR-015), un événement est une écriture
critique, et Stripe ne garantit ni l'ordre ni l'unicité des livraisons :
- chaque événement est traité une seule fois, par son identifiant (atelier/evenements.py) ; relivré, il est acquitté
  sans être retraité ;
- jamais un statut plus ancien sur un plus récent (Abonnements.statut, avec l'heure de création de l'événement) ;
- il n'est acquitté qu'après sa recopie confirmée dans R2 ; ce qui sort de l'atelier (les e-mails du parrainage,
  l'annulation d'un second abonnement) ne part qu'après elle ;
- au démarrage, le rattrapage relit les événements manqués (GET /v1/events : un gel, une restauration), du plus ancien au
  plus récent, et la route attend qu'il ait réussi.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import time
from collections import defaultdict
from datetime import datetime, timezone
from types import SimpleNamespace

import httpx
from fastapi import APIRouter, Body, Depends, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DBAPIError, DisconnectionError, InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as AttenteDuPool

from noyau import base_locale, stockage

from .avertir import COURRIEL
from .evenements import Evenements
from .forfaits import SUR_CONTRAT, Abonnements, achat_de, forfait_du_client, lire_catalogue, prix_en, vue
from .parrainage import Parrainages, envoyer_dus
from .regles import Refus
from .stripe import SANS_CENTIMES, Stripe, StripeErreur, fin_de, periode_fin, verifier_signature
from .suivi_stripe import (PANNE_S, abonnement_de_la_facture, envoyer_ou_retenir, facture_en_trop, ouverture_interrompue, payees_en_trop,
                           prix_lu, suivre_tous)

log = logging.getLogger("megga.atelier")

RECHARGES_MAX = 5  # tentatives de recharge automatique par client et par mois d'abonnement
ECART_S = 3600  # entre deux tentatives pour un même client
EN_COURS_S = 24 * 3600  # une recharge sans réponse de Stripe au-delà est oubliée
TAILLE_EVENEMENT = 256 * 1024
JOURS_DU_MOIS = 31
SESSION_S = 1800  # une session de paiement ouverte au client : la plus courte que Stripe accepte ; rendue telle quelle d'ici là


def retour_client(qui, ident: str, corps: dict | None, defaut: str) -> str:
    """Où Stripe ramène : pour la console au nom du client, son écran Abonnement (une adresse https qui finit par le sien),
    sinon l'adresse de MEGGA (catalogue)."""
    r = (corps or {}).get("retour")
    if getattr(qui, "console", False) and isinstance(r, str) and r.startswith("https://") and r.endswith(f"/accueil/{ident}/abonnement"):
        return r
    return defaut


def geste_client(qui) -> None:
    """Payer et gérer son paiement : MEGGA, ou le client à travers la console, jamais un jeton confié à un logiciel."""
    if qui.role != "megga" and not getattr(qui, "console", False):
        raise Refus(403, "le paiement se gère depuis l'espace du client")


def montant(centimes: int, devise: str) -> float:
    return float(centimes) if devise.upper() in SANS_CENTIMES else round(centimes / 100, 2)


def dire(somme: float, devise: str) -> str:
    """Un montant dans une phrase de refus : 3500 CHF, 148148,04 CHF."""
    return f"{somme:.2f}".removesuffix(".00").replace(".", ",") + f" {devise}"


SECOND_ABONNEMENT = "second abonnement ignoré"  # ce que traiter rend ; la route du webhook l'annule alors chez Stripe
# Ce que devient ce résultat au registre, une fois l'annulation tentée : faite, ou refusée pour de bon (déjà annulé ?).
SECOND_ANNULE = "second abonnement annulé"
SECOND_NON_ANNULE = "second abonnement non annulé"
# Les genres d'événements que traiter sait appliquer : ceux que le rattrapage relit chez Stripe.
GENRES = ("checkout.session.completed", "invoice.paid", "invoice.payment_failed", "customer.subscription.updated",
          "customer.subscription.deleted")
# La route attend la fin du rattrapage au plus ce temps ; au-delà, 503 (Stripe relivrera).
ATTENTE_RATTRAPAGE_S = 8.0
# Un rattrapage en échec (Stripe ou R2 injoignables) se réessaie, de plus en plus tard.
REESSAIS_RATTRAPAGE_S = (5, 15, 30, 60, 120, 300)
# Un geste sur ce que Stripe encaisse, réservé en base par un processus de l'atelier (une session, une facture, un prix) : tenu
# au plus ce temps, plus long que tous ses appels à Stripe (treize au plus, 30 s chacun, pour un contrat) ; une session et un
# abonnement ne s'écrivent que si leur auteur tient encore la réservation.
RESERVEE_S = 400
ATTENTES = 20  # un autre processus crée la session : on la guette 20 fois, toutes les demi-secondes
RESILIES = 5  # les abonnements résiliés retenus : Stripe ne rejoue un événement que trois jours
REGLEMENTS_MAX = 5  # les règlements lus chez Stripe à chaque lecture des factures, au plus
REGLEMENTS_S = 8.0  # et en ce temps au plus : la page ne les attend pas plus


def adresse(o: dict) -> dict:
    """L'adresse que l'entreprise a donnée à Stripe en payant, si elle en est une : les courriels du parrainage."""
    a = (o.get("customer_details") or {}).get("email")
    return {"courriel": a} if isinstance(a, str) and len(a) <= 254 and COURRIEL.fullmatch(a) else {}


def centimes_payes(o: dict) -> int:
    """Ce qu'une facture payée a rapporté. Un virement noté à la main compte dans amount_paid depuis la version
    2025-03-31.basil de l'API de Stripe ; avant, la facture le disait à part (paid_out_of_band) et amount_paid restait à zéro."""
    paye = int(o.get("amount_paid") or 0)
    return paye if paye > 0 or o.get("paid_out_of_band") is not True else int(o.get("amount_due") or 0)


def delier(abonnements: Abonnements, client: str, fin: str | None, le_notre: bool) -> bool:
    """Un abonnement Stripe terminé : délié du client et retenu parmi les résiliés (un événement en retard ne le relie plus).
    Le sien ; ou, sans abonnement relié, un abonnement de nos liens (`le_notre`), jamais celui d'un autre produit."""
    return abonnements.fusionner_stripe(
        client, lambda actuel: {"abonnement": None, "encaissement": None, "preleve": None, "prix_en_doute": None,
                                "fin_prevue": None, "periode_fin": None, "panne": None,  # l'ouverture en panne avait abouti
                                "resilies": [*[x for x in actuel.get("resilies") or [] if x != fin], fin][-RESILIES:],
                                # Résilié pendant qu'aucun n'était relié : jamais relié (le signal de sa fin de session).
                                **({} if actuel.get("abonnement") == fin else {"resilies_sans_lien": [
                                    *[x for x in actuel.get("resilies_sans_lien") or [] if x != fin], fin][-RESILIES:]})},
        garde=lambda actuel: actuel.get("abonnement") == fin or (not actuel.get("abonnement") and le_notre)) is not None


async def fermer_session(stripe: Stripe, ident: str, ouverte: dict) -> None:
    """Une session de paiement encore ouverte se ferme : elle ne sera jamais payée en plus. Déjà payée : 409."""
    if not ouverte.get("id") or ouverte.get("expire", 0) <= time.time():
        return
    try:
        await stripe.expirer_session(ouverte["id"])
    except StripeErreur as e:
        # Pas fermée : déjà payée (son abonnement arrive), ou Stripe en panne. Jamais une seconde session ouverte
        # à côté d'une première encore payable.
        log.warning("session Stripe %s non fermée pour %s : %s", ouverte["id"], ident, stockage.message(e))
        etat = await stripe.etat_session(ouverte["id"])
        if etat == "complete":
            raise Refus(409, "un paiement est déjà reçu : l'abonnement apparaît dans un instant") from e
        if etat != "expired":
            raise


def ouverture_en_panne(s: dict, cle: str | None = None) -> bool:
    """Une ouverture sur facture que Stripe n'a ni faite ni refusée (5xx), et qui peut encore aboutir : seule la même (`cle`) se
    reprend, une autre ferait deux abonnements."""
    panne = s.get("panne") or {}
    return bool(panne) and panne.get("cle") != cle and time.time() - panne.get("quand", 0) < PANNE_S


async def payee_en_trop_notee(stripe: Stripe, abonnements: Abonnements, bd, ident: str, factures: list[dict]) -> Refus:
    """Les factures payées d'une ouverture coupée puis résiliée (payees_en_trop) : notées, elles n'arrêtent qu'une fois ; le même
    geste, refait, ouvre un abonnement neuf. Celle qui demandait plus que sa période portait la mise en service, qui ne se
    refacture pas. Rend le refus à dire à MEGGA."""
    incluse = None
    for sub in dict.fromkeys(abonnement_de_la_facture(f) for f in factures):
        prix = prix_lu(await stripe.lire_abonnement(sub), "")
        incluse = incluse or next((f["id"] for f in factures if prix is not None and abonnement_de_la_facture(f) == sub
                                   and montant(int(f.get("total") or 0), prix["devise"]) > prix["prix"]), None)
        await bd(delier, abonnements, ident, sub, True)
    await bd(abonnements.fusionner_stripe, ident, {"ouverture": None, **({"mise_en_service_facturee": incluse} if incluse else {})})
    numeros = ", ".join(f.get("number") or f["id"] for f in factures)
    return Refus(409, f"une ouverture interrompue est déjà payée (facture {numeros}), et son abonnement résilié dans Stripe. C'est noté. "
                      + ("La mise en service y était comprise : elle ne se redemandera pas, même remboursée. " if incluse else "")
                      + "Recommencez pour facturer une nouvelle période")


async def mise_en_service_retrouvee(stripe: Stripe, abonnements: Abonnements, bd, ident: str, s: dict, mise: float,
                                    megga: bool = True) -> str | None:
    """Une mise en service émise à part dont la réponse s'est perdue, retrouvée avant d'ouvrir un abonnement qui la demanderait
    encore : notée, et envoyée si elle se paie sur facture. Rend son numéro et son montant. À un autre montant, MEGGA l'annule d'abord. Celle
    d'une carte n'a pas été prélevée, et ne le sera plus : annulée, l'abonnement suivant la demande."""
    if not s.get("client"):
        return None
    facture = next((f for f in await stripe.factures_a_part(s["client"], type="mise-en-service") if f.get("status") != "void"), None)
    if facture is None:
        return None
    numero, due = facture.get("number") or facture["id"], facture.get("status") == "open"
    if due and facture.get("collection_method") != "send_invoice":
        await stripe.annuler_facture(facture["id"])
        return None
    devise = str(facture.get("currency") or "").upper()
    deja = montant(int(facture.get("total") or 0), devise)
    if due and deja != mise:
        raise Refus(409, f"la facture {numero} demande déjà {dire(deja, devise)} : annulez-la dans Stripe pour en changer le montant"
                         if megga else f"la facture {numero} attend déjà un paiement : écrivez à MEGGA")
    await bd(abonnements.fusionner_stripe, ident, {"mise_en_service_facturee": facture["id"]})
    if due:
        await envoyer_ou_retenir(stripe, abonnements, bd, ident, facture["id"])
    return f"{numero}, {dire(deja, devise)}"


def traiter(evenement: dict, abonnements: Abonnements, parrainages: Parrainages | None = None, rejuge: bool = False) -> str:
    """Un événement de Stripe appliqué aux abonnements ; rend ce qui a été fait (pour le journal), sans rien de privé.
    Les e-mails du parrainage dus sont marqués dans la base (Parrainages.recompenser) et partent après la recopie confirmée
    (Parrainages.a_envoyer, depuis la route), jamais d'ici. Un statut ne s'applique que si l'événement n'est pas plus ancien
    que celui qui a posé le statut courant (Abonnements.statut, `quand`)."""

    def recompenser() -> None:
        # Le premier abonnement payé : le parrainage du client, s'il en a un ; rejoué sans effet.
        if parrainages is not None:
            parrainages.recompenser(client)

    genre = evenement.get("type") or ""
    cree = evenement.get("created")
    quand = cree if isinstance(cree, int) and not isinstance(cree, bool) else None
    o = (evenement.get("data") or {}).get("object") or {}
    meta = o.get("metadata") or {}
    client = meta.get("client") if meta.get("client") in abonnements.tous() else abonnements.par_client_stripe(o.get("customer") or "")
    if client is None:
        return "client inconnu"
    s = abonnements.stripe(client)
    recharge = meta.get("type") == "recharge"
    # Payée sur facture : son retard se lit sur ses factures (suivi_stripe), au passage suivant, pas sur un seul événement.
    sur_facture = s.get("encaissement") == "facture"

    def a_voir() -> None:
        abonnements.fusionner_stripe(client, {"factures_a_voir": True})

    if meta.get("type") == "mise-en-service" and genre in ("invoice.paid", "invoice.payment_failed"):
        # La mise en service d'un contrat, facturée à part de l'abonnement : une rentrée, jamais le statut de l'abonnement.
        noter_facture(abonnements, client, o, "abonnement", "payee" if genre == "invoice.paid" else "refusee", quand)
        a_voir()
        return "mise en service payée" if genre == "invoice.paid" else "mise en service refusée"
    if meta.get("type") == "usage" and genre in ("invoice.paid", "invoice.payment_failed"):
        # Les conversations au-delà du forfait (atelier/depassement.py) : une rentrée, jamais le statut ni l'enveloppe.
        noter_facture(abonnements, client, o, "usage", "payee" if genre == "invoice.paid" else "refusee", quand)
        a_voir()
        return "dépassement payé" if genre == "invoice.paid" else "dépassement refusé"
    if genre == "checkout.session.completed" and o.get("mode") == "subscription":
        sub = o.get("subscription")
        if sub in (s.get("resilies") or []):
            # Jamais relié de nouveau, jamais « actif ». Signalé seulement pour un abonnement résilié sans avoir jamais été
            # relié (resilies_sans_lien : sa fin de session jamais lue, l'ordre de Stripe n'étant pas garanti) ; jugé second
            # au rejugement, son paiement est à rembourser (relecture des dernières rondes).
            if o.get("payment_status") == "paid" and sub in (s.get("resilies_sans_lien") or []):
                autres = [x for x in [s.get("abonnement"), *(s.get("resilies") or [])] if x and x != sub]
                log.warning("abonnement Stripe %s de %s résilié avant que sa fin de session soit lue : %s", sub, client,
                            "un second paiement, à rembourser" if rejuge else
                            "à vérifier (un second paiement à rembourser ?)" if autres else "à vérifier")
            return "abonnement résilié rejoué"
        if sub in (s.get("seconds_resilies") or []):
            # Un second abonnement de nos liens, résilié avant que sa fin de session soit lue (l'ordre de Stripe n'est pas
            # garanti) : jamais relié ; son paiement reste à rembourser par MEGGA, comme pour un second annulé (relecture de
            # la troisième ronde : il disparaissait sans un mot).
            log.warning("second abonnement Stripe pour %s : %s, déjà résilié%s", client, sub,
                        " : à rembourser" if o.get("payment_status") == "paid" else "")
            return "second abonnement résilié"
        def lien(actuel: dict) -> dict:
            # Rejugé et relié maintenant (un second, le premier résilié) : son histoire repart de l'heure de sa fin de
            # session, posée dans la transaction même du lien ; un statut plus récent écrit ensuite (sa résiliation, une mise
            # à jour) garde la main par le garde ordinaire (relecture des rondes : le statut forcé l'effaçait).
            neuf = rejuge and isinstance(quand, int) and actuel.get("abonnement") != sub
            # Ce que cette session a vendu : le prix que Stripe encaisse, et la mise en service, facturée une seule fois.
            session = actuel.get("session") or {}
            vendu = (session.get("achat") or {}) if session.get("id") and session.get("id") == o.get("id") else {}
            achat = {"preleve": {k: vendu.get(k) for k in ("forfait", "rythme", "prix", "devise")}} if vendu else {}
            if vendu.get("mise_en_service") or meta.get("mise_en_service"):  # dit par la session, même si une autre a suivi
                achat["mise_en_service_facturee"] = True
            if actuel.get("abonnement") != sub:
                achat = {"encaissement": "carte", "fin_prevue": None, "preleve": None, **achat}
            return {"client": o.get("customer"), "abonnement": sub, "session": None, **adresse(o), **achat,
                    **({"statut_quand": quand} if neuf else {})}

        relie = abonnements.fusionner_stripe(client, lien,
                                             garde=lambda actuel: (not actuel.get("abonnement") or actuel["abonnement"] == sub)
                                             and sub not in (actuel.get("resilies") or [])
                                             and sub not in (actuel.get("seconds_resilies") or []))
        if relie is None:
            # Résilié entre la lecture et le lien (noté parmi les résiliés) : rejugé sur l'état relu, sans annulation inutile
            # (relecture de la cinquième ronde).
            relu = abonnements.stripe(client)
            if sub in (relu.get("seconds_resilies") or []) or sub in (relu.get("resilies") or []):
                return traiter(evenement, abonnements, parrainages, rejuge)
            # Un second abonnement payé (deux sessions ouvertes) : jamais écrasé ; annulé tout de suite par la route du webhook,
            # MEGGA rembourse le premier paiement (journal de l'atelier).
            log.warning("second abonnement Stripe pour %s : %s", client, sub)
            return SECOND_ABONNEMENT
        # Actif seulement une fois payé : un paiement encore en attente passe par invoice.paid.
        if o.get("payment_status") in ("paid", "no_payment_required"):
            abonnements.statut(client, "actif", quand)
        if o.get("payment_status") == "paid":  # jamais un essai gratuit
            recompenser()
        return "abonnement relié"
    if genre == "invoice.paid" and recharge:
        if centimes_payes(o) <= 0:  # une facture à zéro n'achète rien (un brouillon resté vide)
            return "recharge à zéro ignorée"
        devise = (o.get("currency") or "usd").upper()
        abonnements.recharger(client, int(meta.get("conversations") or 0), montant(centimes_payes(o), devise),
                              "stripe", reference=o.get("id"), devise=devise)
        noter_facture(abonnements, client, o, "recharge", "payee", quand)
        if sur_facture:
            a_voir()
        facture = o.get("id")
        abonnements.fusionner_stripe(client, lambda actuel: {
            # la boucle des recharges ne la reposera pas « en cours » si elle arrive après (les 3 dernières)
            "factures_reglees": [*[x for x in actuel.get("factures_reglees") or [] if x != facture], facture][-3:],
            **({"recharge_en_cours": None} if (actuel.get("recharge_en_cours") or {}).get("facture") == facture else {})})
        return "recharge payée"
    if genre == "invoice.payment_failed" and recharge:
        noter_facture(abonnements, client, o, "recharge", "refusee", quand)
        facture = o.get("id")
        abonnements.fusionner_stripe(client, lambda actuel: {
            "factures_reglees": [*[x for x in actuel.get("factures_reglees") or [] if x != facture], facture][-3:],
            "recharge_echec": {"quand": time.time(), "facture": facture},
            # seulement la recharge en cours de cette facture : l'échec d'une ancienne ne l'efface pas
            **({"recharge_en_cours": None} if (actuel.get("recharge_en_cours") or {}).get("facture") == facture else {})})
        return "recharge refusée"
    # Les événements d'un autre abonnement (un second payé malgré tout, puis ignoré) ne changent jamais le statut du client.
    dorigine = o.get("id") if genre.startswith("customer.subscription.") else abonnement_de_la_facture(o)
    # Un abonnement résilié, relié autrefois ou second (relecture de la quatrième ronde : un événement en retard d'un second
    # résilié rendait « actif » un client sans abonnement).
    resilie = dorigine in (s.get("resilies") or []) or dorigine in (s.get("seconds_resilies") or [])
    if dorigine and (resilie or (s.get("abonnement") and dorigine != s["abonnement"])):
        if genre == "customer.subscription.deleted" and meta.get("forfait") and not resilie:
            # Un second abonnement de nos liens, résilié sans avoir été relié : noté à part (seconds_resilies), jamais relié
            # ensuite, et sa fin de session, lue après, le signale à rembourser (relecture des deux dernières rondes). Écrit
            # seulement si un autre abonnement est encore relié ; sinon (relié ou délié entre-temps), rejugé sur l'état du
            # moment.
            ecrit = abonnements.fusionner_stripe(
                client, lambda actuel: {"seconds_resilies": [*[x for x in actuel.get("seconds_resilies") or [] if x != dorigine],
                                                             dorigine][-RESILIES:]},
                garde=lambda actuel: bool(actuel.get("abonnement")) and actuel.get("abonnement") != dorigine)
            if ecrit is None:
                return traiter(evenement, abonnements, parrainages, rejuge)
            return "second abonnement résilié"
        if genre == "invoice.paid" and dorigine in (s.get("resilies") or []) and dorigine not in (s.get("resilies_sans_lien") or []):
            # Une facture émise avant la résiliation et payée après : une rentrée, qui ne rend pas l'abonnement « actif ».
            noter_facture(abonnements, client, o, "abonnement", "payee", quand)
            return "facture d'un abonnement résilié payée"
        return "autre abonnement ignoré"
    if genre == "invoice.paid":
        if sur_facture:
            a_voir()
        else:
            abonnements.statut(client, "actif", quand)
        if dorigine:  # une facture d'un abonnement (les autres sont écartés plus haut)
            noter_facture(abonnements, client, o, "abonnement", "payee", quand)
        # Une facture de l'abonnement relié, vraiment payée (pas un essai à zéro) : le paiement attendu d'une session
        # « unpaid », ou le même premier paiement que la fin de session (rejoué sans effet).
        if dorigine and dorigine == s.get("abonnement") and centimes_payes(o) > 0:
            recompenser()
        return "mois payé"
    if genre == "invoice.payment_failed":
        if sur_facture:  # une carte refusée sur la page d'une facture : elle n'est en retard qu'à son échéance
            a_voir()
        else:
            abonnements.statut(client, "retard", quand)
        if dorigine:  # une facture d'un abonnement (les autres sont écartés plus haut)
            noter_facture(abonnements, client, o, "abonnement", "refusee", quand)
        return "paiement refusé"
    if genre == "customer.subscription.updated":
        etat = o.get("status")
        if etat in ("past_due", "unpaid"):
            abonnements.statut(client, "retard", quand)
        elif etat == "active" and sur_facture:
            a_voir()
        elif etat == "active":
            abonnements.statut(client, "actif", quand)
        # Résilié pour la fin de sa période (le portail, ou MEGGA), ou cette résiliation retirée ; une période nouvelle change le
        # jour de la prochaine facture. Jamais d'un événement plus ancien que le dernier qui l'a dit.
        dates = {"fin_prevue": fin_de(o), "periode_fin": periode_fin(o) or s.get("periode_fin")}
        if dorigine == s.get("abonnement") and any(v != s.get(k) for k, v in dates.items()):
            abonnements.fusionner_stripe(
                client, {**dates, **({"fin_quand": quand} if quand is not None else {})},
                garde=lambda actuel: actuel.get("abonnement") == dorigine and (quand is None or quand >= (actuel.get("fin_quand") or 0)))
        return f"abonnement {etat}"
    if genre == "customer.subscription.deleted":
        # Le sien ; ou, sans abonnement relié, un abonnement de nos liens (metadata.forfait) : jamais celui d'un autre produit.
        if not delier(abonnements, client, o.get("id"), bool(meta.get("forfait"))):
            return "autre abonnement ignoré"
        abonnements.statut(client, "parti", quand)
        return "abonnement résilié"
    return "ignoré"


def noter_facture(abonnements: Abonnements, client: str, o: dict, genre: str, statut: str, quand: int | None) -> None:
    """Une facture de Stripe gardée pour la console (Rentrées) : sa devise, son montant (payé, ou dû s'il est refusé), son
    forfait. Une facture à zéro (un essai, un brouillon vide) n'est pas une rentrée."""
    fid, devise = o.get("id"), str(o.get("currency") or "").upper()
    centimes = centimes_payes(o) if statut == "payee" else int(o.get("amount_due") or 0)
    if not isinstance(fid, str) or not fid or len(devise) != 3 or centimes <= 0:
        return
    paye = ((o.get("status_transitions") or {}).get("paid_at") if statut == "payee" else None)
    instant = paye if isinstance(paye, int) and not isinstance(paye, bool) else quand
    a = abonnements.tous().get(client)
    abonnements.noter_facture({"id": fid[:100], "client": client, "quand": float(instant or time.time()), "genre": genre,
                               "statut": statut, "devise": devise, "montant": montant(centimes, devise),
                               "forfait": a.forfait if a else None})


def passagere(erreur: BaseException) -> bool:
    """Une erreur de la base ou du réseau (une connexion perdue, une base occupée, un délai) : elle passera. Le rattrapage
    échoue alors et se réessaie ; seul un événement que l'atelier ne sait pas appliquer est sauté (relecture de la ronde :
    une erreur passagère sautait l'événement, et la fenêtre de relecture pouvait passer au-delà de lui pour toujours)."""
    if isinstance(erreur, (OperationalError, InterfaceError, DisconnectionError, AttenteDuPool, OSError)):
        return True
    # Les classes SQLSTATE de Postgres qui disent l'état de la base, pas la valeur : la connexion (08), une transaction en
    # lecture seule (25 : une base Neon dont le droit d'écriture n'a pas été rendu, ADR-018), un conflit (40), les
    # ressources (53), une intervention (57), le système (58) (relecture de la seconde ronde).
    origine = getattr(erreur, "orig", None)
    etat = getattr(origine, "sqlstate", None) or getattr(origine, "pgcode", None)
    return isinstance(erreur, DBAPIError) and isinstance(etat, str) and etat[:2] in ("08", "25", "40", "53", "57", "58")


def appliquer(evenement: dict, abonnements: Abonnements, parrainages: Parrainages | None = None,
              registre: Evenements | None = None) -> str:
    """Un événement traité une seule fois, par son identifiant (atelier/evenements.py) : déjà au registre, son résultat
    d'alors, sans le retraiter ; sinon traité, puis noté. Une autre livraison au même instant le traite aussi (traiter se
    rejoue sans doublon) ; la première notée reste."""
    ident = evenement.get("id")
    suivi = registre is not None and isinstance(ident, str) and 0 < len(ident) <= 255
    if suivi:
        deja = registre.fait(ident)
        if deja == SECOND_ABONNEMENT:
            # Une annulation encore à faire : rejugée sur l'état du moment (le premier abonnement a pu être résilié depuis ;
            # traiter se rejoue sans doublon), jamais une décision figée (relecture de la phase 5).
            # Relié maintenant, son histoire repart de l'heure de l'événement, posée avec le lien (traiter) : son statut
            # passe le garde, la résiliation du premier étant plus récente (relecture des rondes).
            fait = traiter(evenement, abonnements, parrainages, rejuge=True)
            if fait != SECOND_ABONNEMENT:
                registre.changer(ident, fait, si=SECOND_ABONNEMENT)
            return fait
        if deja is not None:
            return deja
    fait = traiter(evenement, abonnements, parrainages)
    if suivi:
        registre.noter(ident, evenement.get("type") or "", evenement.get("created"), fait)
    return fait

def monter(app, r: APIRouter, *, identite, megga, bd, reglages, abonnements: Abonnements, client_de, rassembler_tout,
           stripe: Stripe | None, secret: str | None, registre: Evenements, parrainages: Parrainages | None = None,
           porte=None, devises=lambda: {}, figer_devise=lambda ident, devise=None: None, depassements=None) -> SimpleNamespace:
    """Les routes de Stripe ; rend le rattrapage (boucle, à lancer au démarrage du serveur, et son état, pour /sante).
    `devises()` : la devise de chaque client ({client: CHF, EUR ou USD})."""
    verrou = asyncio.Lock()
    vus: dict[str, float] = {}  # la dernière relecture des factures de chaque client (suivi_stripe)
    sessions: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)  # par client, à part des recharges

    def branche() -> Stripe:
        if stripe is None:
            raise Refus(503, "Stripe n'est pas branché (STRIPE_CLE)")
        return stripe

    async def client_stripe(ident: str, entreprise: str | None) -> dict:
        s = await bd(abonnements.stripe, ident)
        if not s.get("client"):
            s = await bd(abonnements.fusionner_stripe, ident, {"client": await branche().client(ident, entreprise)})
        return s

    def erreur(e: StripeErreur) -> Refus:
        return Refus(502, f"Stripe : {e.message}")

    @r.post("/clients/{ident}/stripe/lien")
    async def lien(ident: str, qui=Depends(identite), corps: dict | None = Body(None)):
        c = await bd(client_de, qui, ident)  # un client : le sien seulement
        geste_client(qui)

        async def vente() -> SimpleNamespace:
            """Ce que le lien vend, d'après l'abonnement et le contrat du moment ; ou le refus qui dit pourquoi il ne s'ouvre pas."""
            a, s = (await bd(abonnements.tous)).get(ident), await bd(abonnements.stripe, ident)
            if a is None:
                raise Refus(409, "aucun abonnement : choisissez d'abord un forfait")
            if s.get("abonnement"):
                # Un second lien créerait un second abonnement, payé deux fois : le portail change la carte ou résilie.
                raise Refus(409, "déjà abonné par Stripe : passez par le portail du client")
            if qui.role == "client" and a.statut in ("actif", "retard"):
                raise Refus(409, "votre abonnement est réglé autrement : écrivez à MEGGA pour payer par carte")
            catalogue, contrat = await bd(lire_catalogue, reglages), await bd(abonnements.contrat, ident)
            f = forfait_du_client(catalogue, a, contrat)
            if f is None:
                raise Refus(409, "forfait retiré")
            contrat = contrat if a.forfait == SUR_CONTRAT else None
            if qui.role == "client" and contrat and contrat.paiement == "facture":
                raise Refus(409, "votre contrat se paie sur facture : rien à régler par carte")
            devise = (await bd(devises)).get(ident) or catalogue.devise
            await bd(figer_devise, ident, devise)  # le prix montré est dans cette devise : elle ne bouge plus
            vendu = achat_de(f, a, devise)
            if vendu is None:  # jamais un prix converti d'une autre devise
                raise Refus(409, f"aucun prix en {devise} pour ce forfait")
            # La mise en service d'un contrat part avec le premier paiement, une seule fois.
            mise = 0 if contrat is None or s.get("mise_en_service_facturee") else contrat.mise_en_service
            retour = retour_client(qui, ident, corps, catalogue.retour_paiement)
            # La session ne resert que pour le même achat : un forfait, un rythme, un prix ou une devise changés entre-temps en
            # ouvrent une autre. (l'adresse de retour, longue, en empreinte : la ligne stripe reste courte)
            achat = {**vendu, "retour": hashlib.sha256(retour.encode()).hexdigest()[:16], **({"mise_en_service": mise} if mise > 0 else {})}
            return SimpleNamespace(forfait=f, annuel=a.rythme == "annuel", devise=devise, prix=vendu["prix"], mise=mise, retour=retour, achat=achat)

        v = await vente()
        if qui.role == "client" and depassements is not None:
            await bd(depassements.exiger_choix, ident)
        async with sessions[ident]:  # deux clics, deux onglets : une seule session de paiement ouverte à la fois
            def reutilisable(etat: dict) -> str | None:
                o = etat.get("session") or {}
                return o["url"] if o.get("url") and o.get("expire", 0) > time.time() + 60 and o.get("achat") == v.achat else None

            if url := reutilisable(await bd(abonnements.stripe, ident)):
                return {"client": ident, "url": url}
            # Un autre processus de l'atelier crée peut-être la même session : une réservation en base, une seule à la fois.
            # On la guette ; libre ou abandonnée entre-temps, on la reprend.
            for tour in range(ATTENTES + 1):
                debut = time.time()
                pris = await bd(abonnements.fusionner_stripe, ident, {"reservee": debut},
                                lambda actuel: (actuel.get("reservee") or 0) < debut - RESERVEE_S)
                if pris is not None:
                    break
                if tour == ATTENTES:
                    raise Refus(409, "un paiement s'ouvre déjà : réessayez dans un instant")
                await asyncio.sleep(0.5)
                if url := reutilisable(await bd(abonnements.stripe, ident)):
                    return {"client": ident, "url": url}
            try:
                if pris.get("abonnement"):  # relié entre-temps : aucune session à créer
                    raise Refus(409, "votre paiement est déjà reçu : votre abonnement apparaît dans un instant")
                v = await vente()  # relue sous la réservation : MEGGA a pu changer le contrat pendant l'attente
                if url := reutilisable(pris):  # relu sous la réservation : une session écrite juste avant
                    return {"client": ident, "url": url}
                try:
                    if await ouverture_interrompue(stripe, ident, pris):  # il serait facturé, et payé par carte en plus
                        raise Refus(409, "cette entreprise est déjà facturée chez Stripe : reprenez « Faire payer sur facture »"
                                    if qui.role == "megga" else "votre abonnement sur facture s'ouvre : écrivez à MEGGA")
                    if ouverture_en_panne(pris):
                        raise Refus(409, "Stripe n'a pas dit si l'abonnement sur facture demandé pendant sa panne a abouti : reprenez « Faire "
                                         "payer sur facture » aux mêmes conditions, ou attendez demain"
                                    if qui.role == "megga" else "votre abonnement sur facture s'ouvre : écrivez à MEGGA")
                    if pris.get("ouverture") and (trop := await facture_en_trop(branche(), pris)):
                        raise Refus(409, f"la facture {trop} attend déjà un paiement : annulez-la dans Stripe avant d'envoyer un lien"
                                    if qui.role == "megga" else f"la facture {trop} attend déjà un paiement : écrivez à MEGGA")
                    if payees := await payees_en_trop(branche(), pris):
                        if qui.role != "megga":
                            raise Refus(409, "une facture de votre abonnement est déjà payée : écrivez à MEGGA")
                        raise await payee_en_trop_notee(branche(), abonnements, bd, ident, payees)
                    if v.mise > 0 and await mise_en_service_retrouvee(branche(), abonnements, bd, ident, pris, v.mise, qui.role == "megga"):
                        v = await vente()  # déjà sur sa propre facture : le lien ne la demande plus
                    # Un autre achat (forfait, rythme, prix changés) : l'ancienne session se ferme.
                    await fermer_session(branche(), ident, pris.get("session") or {})
                    s = await client_stripe(ident, c.get("description"))
                    expire = int(time.time()) + SESSION_S
                    session = await branche().lien_abonnement(s["client"], ident, f"{v.forfait.nom}, {'annuel' if v.annuel else 'mensuel'}", v.prix,
                                                              v.devise, v.annuel, v.retour, v.forfait.id, expire, v.mise)
                except StripeErreur as e:
                    raise erreur(e) from e
                url = session["url"]
                # Seulement la session, et la réservation rendue dans la même écriture ; jamais si un abonnement a été relié
                # pendant ce temps (le webhook), ni si la réservation n'est plus la sienne (tenue trop longtemps, reprise).
                ecrit = await bd(abonnements.fusionner_stripe, ident,
                                 {"session": {"id": session["id"], "url": url, "expire": expire, "achat": v.achat}, "reservee": None},
                                 lambda actuel: not actuel.get("abonnement") and actuel.get("reservee") == debut)
                if ecrit is None:  # cette session ne sera jamais payée en plus : elle se ferme
                    try:
                        await branche().expirer_session(session["id"])
                    except StripeErreur as e:
                        log.warning("session Stripe %s non fermée pour %s : %s", session["id"], ident, stockage.message(e))
                    raise Refus(409, "votre paiement est déjà reçu : votre abonnement apparaît dans un instant")
            finally:
                await bd(abonnements.fusionner_stripe, ident, {"reservee": None}, lambda actuel: actuel.get("reservee") == debut)
        return {"client": ident, "url": url}

    @r.post("/clients/{ident}/stripe/portail")
    async def portail(ident: str, qui=Depends(identite), corps: dict | None = Body(None)):
        await bd(client_de, qui, ident)  # un client : le sien seulement
        geste_client(qui)
        s = await bd(abonnements.stripe, ident)
        if not s.get("client"):
            raise Refus(409, "ce client n'a pas encore payé par Stripe")
        try:
            url = await branche().portail(s["client"], retour_client(qui, ident, corps, (await bd(lire_catalogue, reglages)).retour_paiement))
        except StripeErreur as e:
            raise erreur(e) from e
        return {"client": ident, "url": url}

    @r.post("/recharges/evaluer")
    async def evaluer_recharges(qui=Depends(identite)):
        megga(qui)
        if stripe is None:
            return {"branche": False, "recharges": []}
        if verrou.locked():
            return {"branche": True, "recharges": [], "deja_en_cours": True}
        # Rien n'est prélevé avant le rattrapage : la base peut avoir reculé (une restauration), et une clé d'idempotence
        # de plus d'un jour ne protège plus d'un second prélèvement chez Stripe (relecture de la phase 5).
        if not await attendre(ATTENTE_RATTRAPAGE_S):
            return {"branche": True, "recharges": [], "attente": "rattrapage"}
        async with verrou:
            joint = await suivre_tous(stripe, abonnements, bd, vus)
            if not joint:  # un agent suspendu n'attend pas Stripe pour reprendre
                usages = await passer_les_depassements(False)
                return {"branche": True, "recharges": [], "attente": "stripe", **({"depassements": usages} if usages else {})}
            reprises = await reprendre_les_recharges()
            usages = await passer_les_depassements(True)
            return {"branche": True, "recharges": [*reprises, *await recharger_sous_le_seuil()], **({"depassements": usages} if usages else {})}

    async def passer_les_depassements(avec_stripe: bool) -> list[dict]:
        """Le dépassement des conversations du mois : son échec n'arrête pas les recharges."""
        try:
            return await depassements.passage(avec_stripe) if depassements is not None else []
        except Exception as e:  # noqa: BLE001
            log.error("dépassements en échec : %s", type(e).__name__)
            return []

    async def reprendre_les_recharges() -> list[dict]:
        """Les recharges décidées dont Stripe n'a pas dit la fin (une coupure, l'atelier arrêté) : finies avant d'en décider d'autres."""
        return [{"client": ident, "resultat": await finir_recharge(ident, s["recharge_a_finir"], reprise=True)}
                for ident, s in (await bd(abonnements.tous_stripe)).items() if s.get("recharge_a_finir")]

    async def finir_recharge(ident: str, r: dict, reprise: bool = False) -> str:
        """Une recharge décidée (`r`, gardée dans « recharge_a_finir » avant le premier appel) : sa facture émise, réglée ou
        envoyée, puis comptée. Sans réponse de Stripe, elle reste à finir : la même facture se retrouve au passage suivant,
        jamais une seconde. Un refus de Stripe la termine, sauf pendant cette recherche ou une annulation : la facture peut
        exister, ou rester à payer. Après une panne (5xx), la clé d'idempotence reste la même (`creer`, routes_facturation)."""
        s, a = await bd(abonnements.stripe, ident), (await bd(abonnements.tous)).get(ident)
        change: dict = {"recharge_a_finir": None}
        certain, rendue = not reprise, False
        try:
            facture = next(iter(await stripe.factures_a_part(s["client"], cle=r["cle"])), None)
            certain = True
            arretee = s.get("abonnement") != r["abonnement"] or a is None or a.seuil_recharge is None
            if arretee and (facture is None or (not r["echeance_jours"] and facture.get("status") == "open")):
                resultat = "abandonnée"  # résilié, ou le seuil retiré, entre-temps : aucune facture ne naît, aucune carte n'est prélevée
                if facture is not None:  # émise pour la carte : elle ne reste pas « à payer » chez le client
                    certain = False
                    await stripe.annuler_facture(facture["id"])
            elif facture is not None and facture.get("status") in ("void", "uncollectible"):
                resultat = "annulée"  # par MEGGA, dans Stripe
            else:
                if facture is None:
                    moyen = None if r["echeance_jours"] else await stripe.moyen_de_paiement(s["abonnement"])
                    facture = await stripe.facture_a_part(
                        s["client"], moyen, r["prix"], r["devise"], f"Recharge de {r['conversations']} conversations",
                        {"type": "recharge", "client": ident, "conversations": r["conversations"], "mois": r["mois"], "cle": r["cle"]},
                        idem=r["cle"], echeance_jours=r["echeance_jours"])
                if facture.get("status") != "paid" and r["echeance_jours"]:
                    await envoyer_ou_retenir(stripe, abonnements, bd, ident, facture["id"])
                elif facture.get("status") != "paid":
                    facture = await stripe.prelever(facture["id"], r["cle"])
                change["recharge_en_cours"] = {"facture": facture.get("id"), "quand": time.time()}
                # Payée tout de suite, ou envoyée à une entreprise facturée, qui la paie à l'échéance : comptée maintenant,
                # l'événement de son paiement ne la recomptera pas (sa référence).
                if facture.get("status") == "paid" or r["echeance_jours"]:
                    await bd(abonnements.recharger, ident, r["conversations"], r["prix"], "stripe", None, facture.get("id"), None, r["devise"])
                    change["recharge_en_cours"] = None
                resultat = facture.get("status") or "envoyée"
        except httpx.HTTPError as e:
            log.warning("recharge de %s sans réponse de Stripe, à finir : %s", ident, type(e).__name__)
            return "à finir"
        except StripeErreur as e:
            if not certain or e.statut >= 500 or e.statut in (409, 429):  # Stripe ne dit pas si elle est émise, ou demande d'attendre
                log.warning("recharge de %s à finir : %s", ident, stockage.message(e))
                return "à finir"
            change["recharge_echec"] = {"quand": time.time(), "message": e.message}
            rendue = e.statut in (401, 403)  # la clé de MEGGA, pas le client : la tentative ne compte pas dans celles du mois
            log.warning("recharge de %s refusée : %s", ident, stockage.message(e))
            resultat = "refusée"
        # Seulement ce que cette recharge change : une résiliation ou un paiement arrivés pendant ce temps restent ; une
        # facture déjà réglée par son événement (arrivé avant cette écriture) n'est jamais reposée « en cours ».
        await bd(abonnements.fusionner_stripe, ident, lambda actuel: {
            **{k: v for k, v in change.items()
               if not (k == "recharge_en_cours" and v and v.get("facture") in (actuel.get("factures_reglees") or []))},
            **({"tentatives": {r["mois"]: max(0, (actuel.get("tentatives") or {}).get(r["mois"], 1) - 1)}} if rendue else {})})
        return resultat

    async def recharger_sous_le_seuil() -> list[dict]:
        catalogue, tous, tous_stripe = await bd(lire_catalogue, reglages), await bd(abonnements.tous), await bd(abonnements.tous_stripe)
        recharges = await bd(abonnements.recharges, time.time() - (JOURS_DU_MOIS + 1) * 86400)
        try:
            releve = await rassembler_tout(JOURS_DU_MOIS)
        except Refus:
            return []  # sans le relevé, on ne sait pas qui est sous son seuil : rien n'est prélevé
        lues = await bd(devises)
        contrats = await bd(abonnements.contrats)
        v = vue(catalogue, tous, recharges, releve, datetime.now(timezone.utc).date(), tous_stripe, lues, contrats)
        maintenant, faites = time.time(), []
        for ligne in v["clients"]:
            ident, a = ligne["client"], tous[ligne["client"]]
            s, f = tous_stripe.get(ident) or {}, forfait_du_client(catalogue, a, contrats.get(ident))
            devise = ligne["devise"]
            if (a.statut != "actif" or a.seuil_recharge is None or f is None or f.recharge is None or not s.get("abonnement")
                    or ligne["reste"] > a.seuil_recharge or prix_en(f.recharge, devise) is None):
                continue  # sans prix de la recharge dans la devise du client : jamais un prix converti
            if (s.get("usage") or {}).get("choix"):
                continue  # l'entreprise a choisi : le paiement à l'usage remplace la recharge, et l'arrêt n'en veut pas
            prix_recharge = prix_en(f.recharge, devise)
            en_cours = s.get("recharge_en_cours") or {}
            if en_cours and maintenant - en_cours.get("quand", 0) < EN_COURS_S:
                continue
            if maintenant - s.get("derniere_tentative", 0) < ECART_S:
                continue
            mois = ligne["mois"]["debut"]
            tentatives = (s.get("tentatives") or {}).get(mois, 0)
            if tentatives >= RECHARGES_MAX:
                faites.append({"client": ident, "resultat": "plafond du mois"})
                continue
            # La tentative posée avant de prélever, sous garde : le même abonnement, toujours actif, aucune recharge en cours
            # posée entre-temps ; une résiliation arrivée depuis le relevé arrête tout (jamais une carte prélevée après).
            if (await bd(abonnements.tous)).get(ident, a).statut != "actif":
                continue
            avant = s
            r = {"cle": f"recharge-{ident}-{mois}-{tentatives + 1}", "abonnement": s["abonnement"], "mois": mois, "prix": prix_recharge,
                 "devise": devise, "conversations": f.recharge.conversations,
                 # Payée sur facture : son échéance ; vide, la carte de l'abonnement est prélevée.
                 "echeance_jours": (s.get("echeance_jours") or 30) if s.get("encaissement") == "facture" else None}
            pose = await bd(abonnements.fusionner_stripe, ident,
                            {"derniere_tentative": maintenant, "tentatives": {mois: tentatives + 1}, "recharge_a_finir": r},
                            lambda actuel: actuel.get("abonnement") == avant.get("abonnement") and not actuel.get("recharge_a_finir")
                            and actuel.get("derniere_tentative", 0) == avant.get("derniere_tentative", 0))
            if pose is None:
                continue
            faites.append({"client": ident, "resultat": await finir_recharge(ident, r)})
        return faites

    # Ce qui ne se fait qu'une fois la recopie confirmée (ADR-015) : rien ne sort de l'atelier pour une écriture qu'une
    # panne pourrait encore effacer.

    async def annuler_second(e: dict) -> bool:
        """Le second abonnement payé (deux sessions ouvertes) annulé chez Stripe : plus aucun prélèvement ; le remboursement
        de son premier paiement reste à MEGGA. Seulement un abonnement payé par nos liens (metadata.forfait, posé par
        lien_abonnement), jamais celui d'un autre produit. Le résultat entre au registre : relivré, l'événement n'annule plus
        rien. Rend faux si Stripe est indisponible (à reprendre)."""
        o = (e.get("data") or {}).get("object") or {}
        second, ident = o.get("subscription"), e.get("id")
        if stripe is None or not isinstance(second, str) or not (o.get("metadata") or {}).get("forfait"):
            return True
        try:
            await stripe.annuler_abonnement(second)
            log.warning("second abonnement Stripe %s annulé : à rembourser", second)
            fin = SECOND_ANNULE
        except StripeErreur as err:
            if err.statut >= 500 or err.statut == 429:  # passager : Stripe renverra l'événement
                log.warning("second abonnement Stripe %s non annulé, nouvel essai : %s", second, stockage.message(err))
                return False
            log.warning("second abonnement Stripe %s non annulé (déjà annulé ?) : %s", second, stockage.message(err))
            fin = SECOND_NON_ANNULE
        if isinstance(ident, str) and ident:
            await bd(registre.changer, ident, fin, SECOND_ABONNEMENT)
        return True

    async def avant_recopie() -> list:
        """Les e-mails du parrainage dus, relevés avant la confirmation : seuls ceux-là partent après elle. Une erreur ici les
        laisse dus pour la confirmation suivante, sans faire échouer l'événement (relecture de la ronde)."""
        if parrainages is None:
            return []
        try:
            return await bd(parrainages.dus)
        except Exception as e:  # noqa: BLE001
            log.warning("courriels du parrainage non relevés : %s", type(e).__name__)
            return []

    async def apres_recopie(faits: list[tuple[dict, str]], dus: list) -> bool:
        """Les e-mails du parrainage relevés avant la recopie (dus), puis l'annulation des seconds abonnements ; faux si une
        annulation est à reprendre."""
        await envoyer_dus(porte, parrainages, dus)
        ok = True
        for e, fait in faits:
            if fait == SECOND_ABONNEMENT:
                ok = await annuler_second(e) and ok
        return ok

    # Le rattrapage au démarrage (plan, 6.4) : les événements qu'un gel (503), une restauration ou un retour arrière ont fait
    # manquer, relus chez Stripe. Sans la clé de Stripe, rien à relire.
    # « ouvert » : la route sert ; « rattrape » : le rattrapage a réussi. Une clé sans droit sur les événements (401, 403)
    # ne se réparera pas seule : le rattrapage est alors impossible, et la route ouvre quand même (comme avant la phase 5),
    # plutôt que de refuser tous les paiements ; /sante le dit (relecture de la phase 5).
    etat = {"ouvert": stripe is None, "rattrape": False, "en_cours": False, "erreur": None, "lus": 0, "traites": 0, "sautes": []}

    async def rattraper() -> None:
        depuis = await bd(registre.depuis)
        liste = await stripe.evenements(depuis, GENRES)
        faits, traites, en_echec = [], 0, []
        for e in liste:  # du plus ancien au plus récent
            deja = await bd(registre.fait, e["id"])
            try:
                fait = deja if deja not in (None, SECOND_ABONNEMENT) else await bd(appliquer, e, abonnements, parrainages, registre)
            except Exception as err:  # noqa: BLE001
                if passagere(err):
                    raise  # la base, le réseau : le rattrapage échoue, réessayé ; jamais un événement sauté
                # Un événement que traiter ne sait pas appliquer : sauté, jamais noté (retenté au rattrapage suivant, et par
                # les relances de Stripe, qui reçoivent 500 comme avant) ; il ne bloque ni les autres ni la route (relecture).
                log.warning("rattrapage : l'événement %s de Stripe n'a pas pu être traité (%s) : sauté", e["id"], type(err).__name__)
                en_echec.append(e["id"])
                continue
            traites += deja is None
            faits.append((e, fait))
        dus = await avant_recopie()
        await asyncio.to_thread(base_locale.confirmer)
        if not await apres_recopie(faits, dus):
            raise StripeErreur(503, "un second abonnement reste à annuler")
        await bd(registre.purger)
        etat.update(lus=len(liste), traites=traites, sautes=en_echec[:20])
        if traites:
            log.warning("rattrapage des événements de Stripe : %d traité(s) sur %d relu(s)", traites, len(liste))

    async def une_fois() -> bool:
        # Un seul passage à la fois (la boucle du démarrage, une route) : un autre en cours est attendu, jamais doublé (deux
        # passages ensemble annulaient deux fois un second abonnement ; relecture de la phase 5). Sur une même boucle
        # asyncio, le test et la pose qui suivent ne sont séparés par aucune attente.
        while etat["en_cours"]:
            await asyncio.sleep(0.05)
        if etat["ouvert"]:
            return True
        etat["en_cours"] = True
        try:
            await rattraper()
            sautes = etat.get("sautes") or []
            etat.update(ouvert=True, rattrape=True,
                        erreur=f"{len(sautes)} événement(s) sauté(s), à reprendre : {', '.join(sautes)}"[:200] if sautes else None)
            return True
        except StripeErreur as e:
            if e.statut in (401, 403):  # le message de Stripe cite une partie de la clé : jamais gardé
                etat.update(ouvert=True, erreur=f"rattrapage impossible : la clé de Stripe n'a pas le droit de lire les événements ({e.statut})")
                log.error("%s", etat["erreur"])
                return True
            etat["erreur"], dit = f"Stripe : {e.message[:120]}", stockage.message(e)
        except base_locale.RecopieNonConfirmee as e:
            etat["erreur"], dit = str(e)[:120], stockage.message(e)
        except Exception as e:  # noqa: BLE001 (la base, le réseau : un nouvel essai plus tard ; jamais une valeur au journal)
            etat["erreur"], dit = stockage.genre(e), stockage.message(e)
        finally:
            etat["en_cours"] = False
        log.warning("rattrapage des événements de Stripe en échec : %s", dit)
        return False

    async def attendre(delai: float) -> bool:
        """La route ouverte : tout de suite si elle l'est, sinon le rattrapage mené ici (ou attendu s'il est en cours), `delai`
        au plus."""
        if etat["ouvert"]:
            return True
        try:
            return await asyncio.wait_for(une_fois(), delai)
        except asyncio.TimeoutError:
            return False

    @r.get("/factures")
    async def factures(qui=Depends(identite), jours: int = 31):
        """MEGGA : les factures de Stripe (payées, refusées) et les recharges ajoutées à la main depuis `jours` jours, les plus
        récentes d'abord, chacune dans sa devise. Le règlement d'une facture payée (la devise du compte, le montant, le taux
        du jour) se lit chez Stripe la première fois qu'on la lit ici, puis reste gardé avec elle."""
        megga(qui)
        jours = max(1, min(jours, 400))
        if stripe is not None:
            try:
                await asyncio.wait_for(lire_reglements(), REGLEMENTS_S)
            except asyncio.TimeoutError:
                pass  # le reste se lira la prochaine fois
        depuis = time.time() - jours * 86400
        catalogue = await bd(lire_catalogue, reglages)
        lignes = [{**f, "reglement": ({"devise": f["devise_reglement"], "montant": f["montant_regle"], "taux": f["taux"]}
                                       if f["taux"] is not None else None)}
                  for f in await bd(abonnements.factures, depuis)]
        for f in lignes:
            for k in ("devise_reglement", "montant_regle", "taux", "reglement_essaye"):
                f.pop(k, None)
        # Les recharges hors Stripe (ajoutées par MEGGA) : des rentrées aussi, sans règlement lu.
        for x in await bd(abonnements.recharges, depuis):
            if x["source"] == "stripe" or not x["prix"]:
                continue
            lignes.append({"id": f"recharge-{x['id']}", "client": x["client"], "quand": x["quand"], "genre": "recharge",
                           "statut": "payee", "devise": x.get("devise") or catalogue.devise, "montant": x["prix"],
                           "forfait": None, "reglement": None})
        lignes.sort(key=lambda f: -f["quand"])
        return {"factures": lignes}

    async def lire_reglements() -> None:
        for fid in await bd(abonnements.sans_reglement, REGLEMENTS_MAX):
            try:
                lu = await branche().reglement(fid)
            except StripeErreur as e:
                log.warning("règlement de la facture %s illisible : %s", fid, stockage.message(e))
                await bd(abonnements.reglement_essaye, fid)
                continue
            except httpx.HTTPError as e:  # Stripe injoignable : les factures se rendent quand même, le règlement attendra
                log.warning("règlement de la facture %s illisible : %s", fid, type(e).__name__)
                return
            if lu is None:  # aucun paiement par carte, ou une transaction pas encore écrite : relue dans un jour
                await bd(abonnements.reglement_essaye, fid)
            else:
                await bd(abonnements.poser_reglement, fid, lu["devise"], lu["montant"], lu["taux"])

    @r.get("/stripe/rattrapage")
    async def etat_du_rattrapage(qui=Depends(identite)):
        """MEGGA : où en est le rattrapage des événements de Stripe depuis le démarrage (la route ouverte, le rattrapage fait,
        la dernière erreur, les événements relus et traités) ; à lire après une bascule de l'atelier (déroulé 12)."""
        megga(qui)
        return {k: etat[k] for k in ("ouvert", "rattrape", "erreur", "lus", "traites")}

    async def boucle() -> None:
        """Au démarrage du serveur : le rattrapage, réessayé de plus en plus tard jusqu'à réussir ; la route l'attend."""
        n = 0
        while not await une_fois():
            await asyncio.sleep(REESSAIS_RATTRAPAGE_S[min(n, len(REESSAIS_RATTRAPAGE_S) - 1)])
            n += 1

    @app.post("/stripe")
    async def evenement(requete: Request):
        """Un événement de Stripe : pas de jeton, une signature (STRIPE_SIGNATURE)."""
        if not secret:
            return JSONResponse({"erreur": "Stripe n'est pas branché"}, status_code=503)
        corps = bytearray()
        async for morceau in requete.stream():
            corps += morceau
            if len(corps) > TAILLE_EVENEMENT:
                return JSONResponse({"erreur": "événement trop gros"}, status_code=413)
        try:
            verifier_signature(bytes(corps), requete.headers.get("stripe-signature", ""), secret)
            e = json.loads(bytes(corps))
        except ValueError as err:
            log.warning("événement Stripe refusé : %s", err)
            return JSONResponse({"erreur": "signature"}, status_code=400)
        if not isinstance(e, dict):
            return JSONResponse({"erreur": "événement illisible"}, status_code=400)
        # La route n'ouvre qu'après le rattrapage : les événements manqués passent d'abord, dans l'ordre.
        if not await attendre(ATTENTE_RATTRAPAGE_S):
            return JSONResponse({"erreur": "rattrapage des événements en cours"}, status_code=503)
        fait = await bd(appliquer, e, abonnements, parrainages, registre)
        log.info("Stripe %s : %s", e.get("type"), fait)
        dus = await avant_recopie()
        # Une écriture critique (plan de la base chez Cloudflare, 5.5) : sous l'option B, l'événement n'est acquitté
        # qu'après sa recopie confirmée dans R2. Sinon, 503 : Stripe le renvoie ; déjà au registre, il n'est pas retraité,
        # et ce qui suit la recopie (les e-mails, l'annulation) se fait à ce moment-là, une seule fois.
        try:
            await asyncio.to_thread(base_locale.confirmer)
        except base_locale.RecopieNonConfirmee as err:
            log.warning("Stripe %s traité mais %s : non acquitté", e.get("type"), err)
            return JSONResponse({"erreur": "recopie non confirmée"}, status_code=503)
        if not await apres_recopie([(e, fait)], dus):
            return JSONResponse({"erreur": "Stripe indisponible"}, status_code=503)
        return {"recu": True}

    return SimpleNamespace(boucle=boucle, etat=etat)
