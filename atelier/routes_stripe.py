"""Les routes de Stripe (21.11.2026), montées par atelier/app.py.

  POST /atelier/clients/{id}/stripe/lien     MEGGA ou le client (lot E4.3) : le lien de paiement de son abonnement (Checkout)
  POST /atelier/clients/{id}/stripe/portail  MEGGA ou le client (lot E4.3) : son portail (sa carte, ses factures, la résiliation)
  POST /atelier/recharges/evaluer            MEGGA : prélève une recharge pour chaque client sous son seuil ; la porte
                                             l'appelle toutes les 5 minutes, après les alertes
  POST /stripe                               Stripe : ses événements, signés (paiement, échec, résiliation, recharge)

Le statut d'un abonnement suit Stripe : payé, actif ; échec de paiement, en retard ; résilié, parti. Une recharge n'est
comptée qu'une fois sa facture payée (l'événement), une seule fois par facture. Garde-fous : une tentative par heure et par
client, RECHARGES_MAX tentatives par mois d'abonnement, rien sans un seuil choisi ni une carte enregistrée.

Le premier abonnement vraiment payé d'un client récompense son parrainage (atelier/parrainage.py) ; les courriels partent
après, depuis la route du webhook, sans jamais la faire échouer. La fin du paiement garde l'adresse donnée à Stripe.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import time
from collections import defaultdict
from datetime import datetime, timezone

from fastapi import APIRouter, Body, Depends, Request
from fastapi.responses import JSONResponse

from noyau import base_locale

from .avertir import COURRIEL
from .forfaits import Abonnements, lire_catalogue, prix_du_mois, vue
from .parrainage import Parrainages, envoyer
from .regles import Refus
from .stripe import SANS_CENTIMES, Stripe, StripeErreur, verifier_signature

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


SECOND_ABONNEMENT = "second abonnement ignoré"  # ce que traiter rend ; la route du webhook l'annule alors chez Stripe
# Une création de session réservée en base par un processus de l'atelier : tenue au plus ce temps, plus long que tous ses
# appels à Stripe (quatre au plus, 30 s chacun) ; son auteur n'écrit sa session que s'il la tient encore.
RESERVEE_S = 150
ATTENTES = 20  # un autre processus crée la session : on la guette 20 fois, toutes les demi-secondes
RESILIES = 5  # les abonnements résiliés retenus : Stripe ne rejoue un événement que trois jours


def adresse(o: dict) -> dict:
    """L'adresse que l'entreprise a donnée à Stripe en payant, si elle en est une : les courriels du parrainage."""
    a = (o.get("customer_details") or {}).get("email")
    return {"courriel": a} if isinstance(a, str) and len(a) <= 254 and COURRIEL.fullmatch(a) else {}


def traiter(evenement: dict, abonnements: Abonnements, parrainages: Parrainages | None = None,
            a_prevenir: list | None = None) -> str:
    """Un événement de Stripe appliqué aux abonnements ; rend ce qui a été fait (pour le journal), sans rien de privé.
    Les courriels du parrainage à envoyer s'ajoutent à `a_prevenir` (envoyés par la route, hors de cette fonction)."""

    def recompenser() -> None:
        # Le premier abonnement payé : le parrainage du client, s'il en a un ; rejoué sans effet.
        if parrainages is not None:
            messages = parrainages.recompenser(client)
            if a_prevenir is not None:
                a_prevenir.extend(messages)

    genre = evenement.get("type") or ""
    o = (evenement.get("data") or {}).get("object") or {}
    meta = o.get("metadata") or {}
    client = meta.get("client") if meta.get("client") in abonnements.tous() else abonnements.par_client_stripe(o.get("customer") or "")
    if client is None:
        return "client inconnu"
    s = abonnements.stripe(client)
    recharge = meta.get("type") == "recharge"
    if genre == "checkout.session.completed" and o.get("mode") == "subscription":
        sub = o.get("subscription")
        if sub in (s.get("resilies") or []):
            return "abonnement résilié rejoué"  # Stripe renvoie un ancien paiement : jamais relié de nouveau, jamais « actif »
        relie = abonnements.fusionner_stripe(client, {"client": o.get("customer"), "abonnement": sub, "session": None,
                                                      **adresse(o)},
                                             garde=lambda actuel: (not actuel.get("abonnement") or actuel["abonnement"] == sub)
                                             and sub not in (actuel.get("resilies") or []))
        if relie is None:
            # Un second abonnement payé (deux sessions ouvertes) : jamais écrasé ; annulé tout de suite par la route du webhook,
            # MEGGA rembourse le premier paiement (journal de l'atelier).
            log.warning("second abonnement Stripe pour %s : %s", client, sub)
            return SECOND_ABONNEMENT
        # Actif seulement une fois payé : un paiement encore en attente passe par invoice.paid.
        if o.get("payment_status") in ("paid", "no_payment_required"):
            abonnements.statut(client, "actif")
        if o.get("payment_status") == "paid":  # jamais un essai gratuit
            recompenser()
        return "abonnement relié"
    if genre == "invoice.paid" and recharge:
        if int(o.get("amount_paid") or 0) <= 0:  # une facture à zéro n'achète rien (un brouillon resté vide)
            return "recharge à zéro ignorée"
        devise = (o.get("currency") or "usd").upper()
        abonnements.recharger(client, int(meta.get("conversations") or 0), montant(int(o.get("amount_paid") or 0), devise),
                              "stripe", reference=o.get("id"))
        facture = o.get("id")
        abonnements.fusionner_stripe(client, lambda actuel: {
            # la boucle des recharges ne la reposera pas « en cours » si elle arrive après (les 3 dernières)
            "factures_reglees": [*[x for x in actuel.get("factures_reglees") or [] if x != facture], facture][-3:],
            **({"recharge_en_cours": None} if (actuel.get("recharge_en_cours") or {}).get("facture") == facture else {})})
        return "recharge payée"
    if genre == "invoice.payment_failed" and recharge:
        facture = o.get("id")
        abonnements.fusionner_stripe(client, lambda actuel: {
            "factures_reglees": [*[x for x in actuel.get("factures_reglees") or [] if x != facture], facture][-3:],
            "recharge_echec": {"quand": time.time(), "facture": facture},
            # seulement la recharge en cours de cette facture : l'échec d'une ancienne ne l'efface pas
            **({"recharge_en_cours": None} if (actuel.get("recharge_en_cours") or {}).get("facture") == facture else {})})
        return "recharge refusée"
    # Les événements d'un autre abonnement (un second payé malgré tout, puis ignoré) ne changent jamais le statut du client.
    dorigine = o.get("id") if genre.startswith("customer.subscription.") else o.get("subscription")
    if dorigine and (dorigine in (s.get("resilies") or []) or (s.get("abonnement") and dorigine != s["abonnement"])):
        return "autre abonnement ignoré"
    if genre == "invoice.paid":
        abonnements.statut(client, "actif")
        # Une facture de l'abonnement relié, vraiment payée (pas un essai à zéro) : le paiement attendu d'une session
        # « unpaid », ou le même premier paiement que la fin de session (rejoué sans effet).
        if dorigine and dorigine == s.get("abonnement") and int(o.get("amount_paid") or 0) > 0:
            recompenser()
        return "mois payé"
    if genre == "invoice.payment_failed":
        abonnements.statut(client, "retard")
        return "paiement refusé"
    if genre == "customer.subscription.updated":
        etat = o.get("status")
        if etat in ("past_due", "unpaid"):
            abonnements.statut(client, "retard")
        elif etat == "active":
            abonnements.statut(client, "actif")
        return f"abonnement {etat}"
    if genre == "customer.subscription.deleted":
        fin = o.get("id")
        # Le sien ; ou, sans abonnement relié, un abonnement de nos liens (metadata.forfait) : jamais celui d'un autre produit.
        ecrit = abonnements.fusionner_stripe(
            client, lambda actuel: {"abonnement": None,
                                    "resilies": [*[x for x in actuel.get("resilies") or [] if x != fin], fin][-RESILIES:]},
            garde=lambda actuel: actuel.get("abonnement") == fin or (not actuel.get("abonnement") and bool(meta.get("forfait"))))
        if ecrit is None:
            return "autre abonnement ignoré"
        abonnements.statut(client, "parti")
        return "abonnement résilié"
    return "ignoré"


def monter(app, r: APIRouter, *, identite, megga, bd, reglages, abonnements: Abonnements, client_de, rassembler_tout,
           stripe: Stripe | None, secret: str | None, parrainages: Parrainages | None = None, porte=None) -> None:
    verrou = asyncio.Lock()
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
        a = (await bd(abonnements.tous)).get(ident)
        if a is None:
            raise Refus(409, "aucun abonnement : choisissez d'abord un forfait")
        if (await bd(abonnements.stripe, ident)).get("abonnement"):
            # Un second lien créerait un second abonnement, payé deux fois : le portail change la carte ou résilie.
            raise Refus(409, "déjà abonné par Stripe : passez par le portail du client")
        if qui.role == "client" and a.statut in ("actif", "retard"):
            raise Refus(409, "votre abonnement est réglé autrement : écrivez à MEGGA pour payer par carte")
        catalogue = await bd(lire_catalogue, reglages)
        f = next((x for x in catalogue.forfaits if x.id == a.forfait), None)
        if f is None:
            raise Refus(409, "forfait retiré")
        annuel = a.rythme == "annuel"
        prix = round(prix_du_mois(f, a.rythme) * (12 if annuel else 1), 2)
        retour = retour_client(qui, ident, corps, catalogue.retour_paiement)
        # La session ne resert que pour le même achat : un forfait, un rythme ou un prix changé entre-temps en ouvre une autre.
        # (l'adresse de retour, longue, en empreinte : la ligne stripe reste courte)
        achat = {"forfait": f.id, "rythme": a.rythme, "prix": prix, "devise": catalogue.devise,
                 "retour": hashlib.sha256(retour.encode()).hexdigest()[:16]}
        async with sessions[ident]:  # deux clics, deux onglets : une seule session de paiement ouverte à la fois
            def reutilisable(etat: dict) -> str | None:
                o = etat.get("session") or {}
                return o["url"] if o.get("url") and o.get("expire", 0) > time.time() + 60 and o.get("achat") == achat else None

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
                if url := reutilisable(pris):  # relu sous la réservation : une session écrite juste avant
                    return {"client": ident, "url": url}
                if pris.get("abonnement"):  # relié entre-temps : aucune session à créer
                    raise Refus(409, "votre paiement est déjà reçu : votre abonnement apparaît dans un instant")
                ouverte = pris.get("session") or {}
                if ouverte.get("id") and ouverte.get("expire", 0) > time.time():
                    # Un autre achat (forfait, rythme, prix changés) : l'ancienne session se ferme, elle ne sera jamais payée en plus.
                    try:
                        await branche().expirer_session(ouverte["id"])
                    except StripeErreur as e:
                        # Pas fermée : déjà payée (son abonnement arrive), ou Stripe en panne. Jamais une seconde session ouverte
                        # à côté d'une première encore payable.
                        log.warning("session Stripe %s non fermée pour %s : %s", ouverte["id"], ident, e.message)
                        try:
                            etat = await branche().etat_session(ouverte["id"])
                        except StripeErreur as e2:
                            raise erreur(e2) from e2
                        if etat == "complete":
                            raise Refus(409, "votre paiement est déjà reçu : votre abonnement apparaît dans un instant")
                        if etat != "expired":
                            raise erreur(e) from e
                try:
                    s = await client_stripe(ident, c.get("description"))
                    expire = int(time.time()) + SESSION_S
                    session = await branche().lien_abonnement(s["client"], ident, f"{f.nom}, {'annuel' if annuel else 'mensuel'}", prix,
                                                              catalogue.devise, annuel, retour, f.id, expire)
                except StripeErreur as e:
                    raise erreur(e) from e
                url = session["url"]
                # Seulement la session, et la réservation rendue dans la même écriture ; jamais si un abonnement a été relié
                # pendant ce temps (le webhook), ni si la réservation n'est plus la sienne (tenue trop longtemps, reprise).
                ecrit = await bd(abonnements.fusionner_stripe, ident,
                                 {"session": {"id": session["id"], "url": url, "expire": expire, "achat": achat}, "reservee": None},
                                 lambda actuel: not actuel.get("abonnement") and actuel.get("reservee") == debut)
                if ecrit is None:  # cette session ne sera jamais payée en plus : elle se ferme
                    try:
                        await branche().expirer_session(session["id"])
                    except StripeErreur as e:
                        log.warning("session Stripe %s non fermée pour %s : %s", session["id"], ident, e.message)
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
        async with verrou:
            return {"branche": True, "recharges": await recharger_sous_le_seuil()}

    async def recharger_sous_le_seuil() -> list[dict]:
        catalogue, tous, tous_stripe = await bd(lire_catalogue, reglages), await bd(abonnements.tous), await bd(abonnements.tous_stripe)
        recharges = await bd(abonnements.recharges, time.time() - (JOURS_DU_MOIS + 1) * 86400)
        try:
            releve = await rassembler_tout(JOURS_DU_MOIS)
        except Refus:
            return []  # sans le relevé, on ne sait pas qui est sous son seuil : rien n'est prélevé
        v = vue(catalogue, tous, recharges, releve, datetime.now(timezone.utc).date(), tous_stripe)
        forfaits = {f.id: f for f in catalogue.forfaits}
        maintenant, faites = time.time(), []
        for ligne in v["clients"]:
            ident, a = ligne["client"], tous[ligne["client"]]
            s, f = tous_stripe.get(ident) or {}, forfaits.get(a.forfait)
            if (a.statut != "actif" or a.seuil_recharge is None or f is None or f.recharge is None or not s.get("abonnement")
                    or ligne["reste"] > a.seuil_recharge):
                continue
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
            pose = await bd(abonnements.fusionner_stripe, ident, {"derniere_tentative": maintenant, "tentatives": {mois: tentatives + 1}},
                            lambda actuel: actuel.get("abonnement") == avant.get("abonnement")
                            and actuel.get("derniere_tentative", 0) == avant.get("derniere_tentative", 0))
            if pose is None:
                continue
            s = pose
            change: dict = {}
            meta = {"type": "recharge", "client": ident, "conversations": f.recharge.conversations, "mois": mois}
            try:
                moyen = await stripe.moyen_de_paiement(s["abonnement"])
                facture = await stripe.facturer_recharge(
                    s["client"], moyen, f.recharge.prix, catalogue.devise, f"Recharge de {f.recharge.conversations} conversations",
                    meta, idem=f"recharge-{ident}-{mois}-{tentatives + 1}")
                change["recharge_en_cours"] = {"facture": facture.get("id"), "quand": maintenant}
                if facture.get("status") == "paid":  # payée tout de suite : comptée, l'événement ne la recomptera pas
                    await bd(abonnements.recharger, ident, f.recharge.conversations, f.recharge.prix, "stripe",
                             None, facture.get("id"))
                    change["recharge_en_cours"] = None
                faites.append({"client": ident, "resultat": facture.get("status") or "envoyée"})
            except StripeErreur as e:
                change["recharge_echec"] = {"quand": maintenant, "message": e.message}
                faites.append({"client": ident, "resultat": "refusée"})
                log.warning("recharge de %s refusée : %s", ident, e.message)
            # Seulement ce que cette recharge change : une résiliation ou un paiement arrivés pendant ce temps restent ; une
            # facture déjà réglée par son événement (arrivé avant cette écriture) n'est jamais reposée « en cours ».
            if change:
                await bd(abonnements.fusionner_stripe, ident, lambda actuel: {
                    k: v for k, v in change.items()
                    if not (k == "recharge_en_cours" and v and v.get("facture") in (actuel.get("factures_reglees") or []))})
        return faites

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
        a_prevenir: list[dict] = []
        fait = await bd(traiter, e, abonnements, parrainages, a_prevenir)
        log.info("Stripe %s : %s", e.get("type"), fait)
        # Une écriture critique (plan de la base chez Cloudflare, 5.5) : sous l'option B, l'événement n'est acquitté
        # qu'après sa recopie confirmée dans R2. Sinon, 503 : Stripe le renvoie, et son traitement se rejoue sans
        # doublon (une recharge par facture, un abonnement relié une fois).
        confirme = True
        try:
            await asyncio.to_thread(base_locale.confirmer)
        except base_locale.RecopieNonConfirmee as err:
            log.warning("Stripe %s traité mais %s : non acquitté", e.get("type"), err)
            confirme = False
        # Les e-mails du parrainage partent même sans la recopie confirmée : le rejeu ne les rendrait plus, les crédits
        # étant déjà donnés. Si la base est perdue avant sa recopie, le rejeu les redonne et les renvoie une fois de plus.
        await envoyer(porte, a_prevenir)
        if not confirme:
            return JSONResponse({"erreur": "recopie non confirmée"}, status_code=503)
        o = (e.get("data") or {}).get("object") or {}
        second = o.get("subscription")
        # Seulement un abonnement payé par nos liens (metadata.forfait, posé par lien_abonnement) : jamais celui d'un autre produit.
        if fait == SECOND_ABONNEMENT and stripe is not None and isinstance(second, str) and (o.get("metadata") or {}).get("forfait"):
            try:  # plus aucun prélèvement sur le second ; le remboursement de son premier paiement reste à MEGGA
                await stripe.annuler_abonnement(second)
                log.warning("second abonnement Stripe %s annulé : à rembourser", second)
            except StripeErreur as err:
                if err.statut >= 500 or err.statut == 429:  # passager : Stripe renverra l'événement
                    log.warning("second abonnement Stripe %s non annulé, nouvel essai : %s", second, err.message)
                    return JSONResponse({"erreur": "Stripe indisponible"}, status_code=503)
                log.warning("second abonnement Stripe %s non annulé (déjà annulé ?) : %s", second, err.message)
        return {"recu": True}

