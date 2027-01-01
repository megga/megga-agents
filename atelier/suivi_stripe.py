"""Ce que l'atelier relit chez Stripe sans attendre d'événement (25.12.2026), au passage de la porte (POST /recharges/evaluer).

Pour une entreprise payée sur facture, le retard se lit sur ses factures : une facture ouverte dont l'échéance est passée. Les
événements ne suffisent pas. Stripe juge un abonnement sur sa dernière facture seulement (réglage par défaut du compte) : avec 45
jours d'échéance et une facture par mois, la dernière n'est jamais échue et l'abonnement resterait « actif » ; payer la dernière
effacerait le retard d'une plus ancienne. Une facture payée ou refusée demande une relecture au passage suivant ; sinon, une
par heure et par client.

Au même passage : le prix que Stripe encaisse, s'il n'est pas connu (un abonnement d'avant le 25.12.2026, ou un changement de prix
resté sans réponse) ; une facture restée en brouillon ou pas encore envoyée après une panne ; une mise en service annulée chez
Stripe, qui redevient à facturer, quel que soit le moyen de paiement et même après une résiliation.
"""

from __future__ import annotations

import logging
import time

import httpx

from noyau import stockage

from .forfaits import Abonnements
from .stripe import SANS_CENTIMES, Stripe, StripeErreur

log = logging.getLogger("megga.atelier")

# Un abonnement encore vivant chez Stripe : il encaisse, ou il attend un paiement.
VIVANTS = ("active", "past_due", "unpaid", "trialing", "incomplete", "paused")
SUIVI_S = 3600  # entre deux relectures d'un même client, quand rien ne l'a demandée
PANNE_S = 24 * 3600  # après une panne de Stripe, le temps où il peut encore finir ce qu'il a commencé
SUIVIS_MAX = 10  # clients relus par passage (toutes les 5 minutes)


def prix_lu(abonnement: dict, forfait: str) -> dict | None:
    """Ce qu'un abonnement encaisse vraiment, sous la forme de forfaits.achat_de ; None s'il ne se lit pas comme les nôtres. Son
    forfait est celui que l'abonnement porte chez Stripe ; `forfait`, pour un abonnement qui n'en porte pas."""
    lignes = (abonnement.get("items") or {}).get("data") or []
    prix = (lignes[0].get("price") or {}) if len(lignes) == 1 else {}
    centimes, devise = prix.get("unit_amount"), str(prix.get("currency") or "").upper()
    recurrence = prix.get("recurring") or {}
    rythme = {"month": "mensuel", "year": "annuel"}.get(recurrence.get("interval"))
    if not isinstance(centimes, int) or isinstance(centimes, bool) or len(devise) != 3 or rythme is None or recurrence.get("interval_count", 1) != 1:
        return None
    return {"forfait": (abonnement.get("metadata") or {}).get("forfait") or forfait, "rythme": rythme,
            "prix": float(centimes) if devise in SANS_CENTIMES else round(centimes / 100, 2), "devise": devise}


async def ouverture_interrompue(stripe: Stripe | None, ident: str, s: dict) -> bool:
    """Un abonnement sur facture ouvert chez Stripe par un geste coupé avant d'être relié ici : il facture déjà. Rien d'autre ne
    doit s'ouvrir, ni la ligne se retirer, tant qu'il n'est pas repris (« Faire payer sur facture » le retrouve)."""
    if stripe is None or not s.get("ouverture") or not s.get("client") or s.get("abonnement"):
        return False
    return any(a.get("status") in VIVANTS and (a.get("metadata") or {}).get("client") == ident
               for a in await stripe.abonnements_de(s["client"]))


def abonnement_de_la_facture(o: dict) -> str | None:
    """L'abonnement d'une facture : invoice.subscription, ou, depuis la version 2025-03-31.basil de l'API (docs.stripe.com,
    changelog/basil/2025-03-31), parent.subscription_details.subscription (relecture de la branche entière de la base,
    29.11.2026). Le webhook suit la version de son point d'accès, GET /v1/events celle du compte à la création de
    l'événement : les deux formes peuvent arriver (relecture de la phase 5)."""
    parent = o.get("parent") if isinstance(o.get("parent"), dict) else {}
    details = parent.get("subscription_details") if isinstance(parent.get("subscription_details"), dict) else {}
    sub = o.get("subscription") or details.get("subscription")
    if isinstance(sub, dict):  # un objet développé
        sub = sub.get("id")
    return sub if isinstance(sub, str) and sub else None


def prix_en_doute(s: dict) -> bool:
    """Un changement de prix resté sans réponse : Stripe peut encore le finir, même après un autre. Le prix se relit un jour, puis
    une dernière fois (suivre)."""
    return time.time() - (s.get("prix_en_doute") or 0) < PANNE_S


def jamais_relie(s: dict, facture: dict) -> str | None:
    """L'abonnement de cette facture, s'il n'a jamais été relié ici."""
    relies = {*(s.get("resilies") or []), s.get("abonnement")} - set(s.get("resilies_sans_lien") or [])
    sub = abonnement_de_la_facture(facture)
    return sub if sub and sub not in relies else None


async def facture_en_trop(stripe: Stripe, s: dict) -> str | None:
    """Une facture encore à payer d'un abonnement jamais relié ici (une ouverture coupée, puis résiliée dans Stripe) : son numéro.
    Elle demande déjà le mois et la mise en service : rien d'autre ne s'ouvre tant qu'elle n'est pas annulée. Celle d'un
    abonnement relié puis résilié reste due, et n'empêche rien."""
    for f in await stripe.factures_ouvertes(s["client"]) if s.get("client") else []:
        if jamais_relie(s, f):
            return f.get("number") or f["id"]
    return None


async def payees_en_trop(stripe: Stripe, s: dict) -> list[dict]:
    """Les mêmes, déjà payées (une par période, si l'abonnement a duré). Seulement après une ouverture coupée, et depuis elle : la
    facture d'un second abonnement payé par carte, ou d'un abonnement résilié il y a longtemps, n'en est pas une."""
    if not s.get("ouverture") or not s.get("client"):
        return []
    return [f for f in await stripe.factures_de(s["client"], 100)
            if f.get("status") == "paid" and f.get("collection_method") == "send_invoice" and jamais_relie(s, f)
            and (f.get("created") or s["ouverture"]) >= s["ouverture"] - 60]


async def envoyer_ou_retenir(stripe: Stripe, abonnements: Abonnements, bd, ident: str, facture: str) -> None:
    """Une facture émise est due, même si son e-mail n'est pas parti : l'envoi se reprend au passage suivant, et rien ne se
    facture une seconde fois."""
    try:
        await stripe.envoyer(facture)
    except (StripeErreur, httpx.HTTPError) as e:
        log.warning("facture %s de %s non envoyée, à reprendre : %s", facture, ident, stockage.message(e))
        await bd(abonnements.fusionner_stripe, ident, lambda actuel: {
            "a_envoyer": [*[x for x in actuel.get("a_envoyer") or [] if x != facture], facture], "factures_a_voir": True})


def a_suivre(s: dict) -> bool:
    facture = s.get("encaissement") == "facture" and s.get("client")
    return bool(facture or s.get("a_emettre") or s.get("a_envoyer") or (s.get("abonnement") and (not s.get("preleve") or s.get("prix_en_doute")))
                or isinstance(s.get("mise_en_service_facturee"), str))


async def suivre(stripe: Stripe, abonnements: Abonnements, bd, ident: str) -> None:
    """Un client relu chez Stripe. Une erreur de Stripe remonte : le reste attend le passage suivant."""
    s, a = await bd(abonnements.stripe, ident), (await bd(abonnements.tous)).get(ident)
    if a is None:
        return
    if s.get("factures_a_voir"):  # effacée avant de lire : un paiement arrivé pendant la lecture la repose
        await bd(abonnements.fusionner_stripe, ident, {"factures_a_voir": None})
    for cle, geste in (("a_emettre", stripe.finaliser), ("a_envoyer", stripe.envoyer)):
        for facture in s.get(cle) or []:
            try:
                etat = (await stripe.lire_facture(facture)).get("status")
                if etat == ("draft" if cle == "a_emettre" else "open"):
                    await geste(facture)
            except StripeErreur as e:
                if e.statut != 404:  # reprise au passage suivant ; le reste de ce client, son retard surtout, se lit quand même
                    log.warning("facture %s de %s à reprendre : %s", facture, ident, stockage.message(e))
                    continue
            await bd(abonnements.fusionner_stripe, ident,
                     lambda actuel, cle=cle, facture=facture: {cle: [x for x in actuel.get(cle) or [] if x != facture]})
    sub = s.get("abonnement")
    if sub and (not s.get("preleve") or s.get("prix_en_doute")):
        fini = s.get("prix_en_doute") and not prix_en_doute(s)  # jugé avant de lire : cette lecture-ci vient après le jour entier
        try:
            lu = prix_lu(await stripe.lire_abonnement(sub), a.forfait)
        except StripeErreur as e:
            if e.statut != 404:
                raise
            lu = None  # inconnu de Stripe : ses factures se relisent quand même
        if lu is None:
            log.warning("prix de l'abonnement %s de %s illisible chez Stripe : à regarder là-bas", sub, ident)
        else:
            await bd(abonnements.fusionner_stripe, ident, {"preleve": lu},
                     lambda actuel: actuel.get("abonnement") == sub and actuel.get("preleve") == s.get("preleve"))
        if fini:
            await bd(abonnements.fusionner_stripe, ident, {"prix_en_doute": None},
                     lambda actuel: actuel.get("prix_en_doute") == s["prix_en_doute"])
    mise = s.get("mise_en_service_facturee")
    if isinstance(mise, str):  # sa facture : payée, elle est close ; annulée chez Stripe, elle reste à facturer
        etat = (await stripe.lire_facture(mise)).get("status")
        if etat in ("paid", "void"):
            await bd(abonnements.fusionner_stripe, ident,
                     {"mise_en_service_facturee": True} if etat == "paid" else {"mise_en_service_facturee": None, "mise_en_service_annulee": mise},
                     lambda actuel: actuel.get("mise_en_service_facturee") == mise)
    if s.get("encaissement") != "facture" or not s.get("client") or not sub:
        return
    maintenant = time.time()
    echues = [f["due_date"] for f in await stripe.factures_ouvertes(s["client"])
              if isinstance(f.get("due_date"), int) and f["due_date"] < maintenant]
    if (await bd(abonnements.stripe, ident)).get("abonnement") != sub:
        return  # résilié pendant la lecture : il ne redevient ni « actif » ni « en retard »
    if echues:
        await bd(abonnements.statut, ident, "retard", None, min(echues))
    elif a.statut != "actif":  # un retard payé ; ou « essai », l'atelier arrêté entre le lien et le statut à l'ouverture
        await bd(abonnements.statut, ident, "actif")


async def suivre_tous(stripe: Stripe, abonnements: Abonnements, bd, vus: dict[str, float]) -> bool:
    """Les clients à relire à ce passage, les plus anciennement vus d'abord. `vus` : l'heure de leur dernière relecture, en
    mémoire (un redémarrage les relit tous). Rend faux si Stripe ne répond pas."""
    maintenant, tous = time.time(), await bd(abonnements.tous_stripe)
    dus = sorted((i for i, s in tous.items() if a_suivre(s) and (s.get("factures_a_voir") or maintenant - vus.get(i, 0) >= SUIVI_S)),
                 key=lambda i: vus.get(i, 0))
    for ident in dus[:SUIVIS_MAX]:
        vus[ident] = maintenant
        try:
            await suivre(stripe, abonnements, bd, ident)
        except StripeErreur as e:
            log.warning("factures de %s non relues : %s", ident, stockage.message(e))
        except httpx.HTTPError as e:  # Stripe ne répond pas : inutile d'insister pour les suivants
            log.warning("Stripe ne répond pas, factures non relues : %s", type(e).__name__)
            return False
    return True
