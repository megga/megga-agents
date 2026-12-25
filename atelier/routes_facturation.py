"""La facturation des entreprises (25.12.2026), montée par atelier/app.py : le contrat du palier Entreprise, l'abonnement payé
sur facture, le changement de prix, la résiliation et la liste des factures.

  GET  /clients/{id}/contrat                    MEGGA : le contrat de l'entreprise, et s'il est en cours
  PUT  /clients/{id}/contrat                    MEGGA : {contrat, abonnement} écrits ensemble ; l'abonnement passe « sur-contrat »
  POST /clients/{id}/stripe/facturer            MEGGA : ouvre l'abonnement payé sur facture, sans carte ; {echeance_jours} hors contrat
  POST /clients/{id}/stripe/resilier            MEGGA : {quand: "fin" | "maintenant"} arrête l'encaissement chez Stripe
  POST /clients/{id}/stripe/reprendre           MEGGA : retire une résiliation prévue pour la fin de la période
  GET  /clients/{id}/factures                   MEGGA ou le client (son espace) : ses factures, lues chez Stripe
  POST /clients/{id}/factures/{facture}/payee   MEGGA : une facture réglée hors de Stripe (un virement reçu)

Stripe encaisse, l'atelier suit : un abonnement relié ne change de prix, ne se résilie et ne se retire que si Stripe a
d'abord dit oui (`changer_chez_stripe`, que PUT /clients/{id}/abonnement appelle aussi). Rien ne se coupe tout seul pour une
entreprise en retard : MEGGA le voit (retard_depuis, et la mesure d'alerte « retard_paiement ») et décide.

La TVA n'est pas calculée ici : les montants partent hors taxe, et les taux se règlent chez Stripe.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import time
from types import SimpleNamespace
from typing import Literal

import httpx
from fastapi import APIRouter, Body, Depends
from pydantic import Field, ValidationError

from . import regles as regles_atelier
from .forfaits import SUR_CONTRAT, Abonnement, Abonnements, Contrat, Strict, achat_de, forfait_du_client, lire_catalogue
from .regles import Refus
from .routes_stripe import RESERVEE_S, delier, fermer_session, geste_client, montant
from .stripe import Stripe, StripeErreur, periode_fin

log = logging.getLogger("megga.atelier")

FACTURE = re.compile(r"in_[A-Za-z0-9]{1,90}")
# Un abonnement encore vivant chez Stripe : il encaisse, ou il attend un paiement.
VIVANTS = ("active", "past_due", "unpaid", "trialing", "incomplete", "paused")


class Echeance(Strict):
    echeance_jours: int = Field(default=30, ge=1, le=90)


class Resiliation(Strict):
    quand: Literal["fin", "maintenant"]


def facture_vue(o: dict, maintenant: float) -> dict:
    """Une facture de Stripe telle qu'elle se montre : son numéro, ses dates, ce qu'il reste à payer, sa page et son PDF."""
    devise = str(o.get("currency") or "").upper()
    brut, echeance = o.get("status"), o.get("due_date")
    statut = {"draft": "brouillon", "paid": "payee", "void": "annulee", "uncollectible": "irrecouvrable"}.get(brut, "a_payer")
    if statut == "a_payer":
        if isinstance(echeance, int) and echeance < maintenant:
            statut = "en_retard"
        elif o.get("collection_method") != "send_invoice" and (o.get("attempt_count") or 0) > 0:
            statut = "refusee"  # la carte a été refusée

    def lien(x) -> str | None:
        return x if isinstance(x, str) and x.startswith("https://") else None

    return {"id": o["id"], "numero": o.get("number"), "quand": o.get("created"), "echeance": echeance, "statut": statut,
            "montant": montant(int(o.get("total") or 0), devise), "reste": montant(int(o.get("amount_remaining") or 0), devise),
            "devise": devise, "lien": lien(o.get("hosted_invoice_url")), "pdf": lien(o.get("invoice_pdf"))}


def monter(r: APIRouter, *, identite, megga, bd, reglages, abonnements: Abonnements, client_de, stripe: Stripe | None,
           fiche_de, devises=lambda: {}, figer_devise=lambda ident, devise=None: None) -> SimpleNamespace:
    """`fiche_de(ident)` : la fiche de l'entreprise et son pays. Rend `changer_chez_stripe`, pour routes_forfaits."""

    def branche() -> Stripe:
        if stripe is None:
            raise Refus(503, "Stripe n'est pas branché (STRIPE_CLE)")
        return stripe

    async def chez_stripe(appel):
        """Un appel à Stripe ; son refus, ou son silence, devient un refus de l'atelier."""
        try:
            return await appel
        except StripeErreur as e:
            raise Refus(409 if e.statut == 409 else 502, f"Stripe : {e.message}") from e
        except httpx.HTTPError as e:
            raise Refus(502, "Stripe ne répond pas : réessayez") from e

    def lire(modele, corps, quoi: str):
        try:
            return modele.model_validate(corps)
        except ValidationError as e:
            raise Refus(422, f"{quoi} invalide", regles_atelier.erreurs(e)) from e

    async def changer_chez_stripe(ident: str, a: Abonnement, contrat: Contrat | None, confirme: bool) -> None:
        """Avant d'écrire un abonnement que Stripe encaisse déjà : son nouveau prix part d'abord chez Stripe, et seulement
        confirmé. Un refus de Stripe laisse tout comme avant."""
        s, avant = await bd(abonnements.stripe, ident), (await bd(abonnements.tous)).get(ident)
        if avant is None or not s.get("abonnement"):
            return
        if a.statut != avant.statut and a.statut in ("essai", "parti"):
            raise Refus(409, "Stripe encaisse cet abonnement : résiliez-le d'abord")
        catalogue = await bd(lire_catalogue, reglages)
        devise = (await bd(devises)).get(ident) or catalogue.devise
        f = forfait_du_client(catalogue, a, contrat)
        if f is None:
            raise Refus(409, "forfait retiré")
        voulu = achat_de(f, a, devise)
        if voulu is None:
            raise Refus(409, f"aucun prix en {devise} pour ce forfait")
        ancien_f = forfait_du_client(catalogue, avant, await bd(abonnements.contrat, ident))
        ancien = achat_de(ancien_f, avant, devise) if ancien_f else None
        if not confirme:
            if voulu == ancien:
                return  # le seuil, la date : rien qui change ce que Stripe encaisse
            raise Refus(409, "Stripe encaisse cet abonnement : confirmez son nouveau prix")
        if voulu == (s.get("preleve") or ancien):
            return
        if voulu["prix"] <= 0:
            raise Refus(409, "un prix à zéro ne s'encaisse pas : résiliez plutôt l'abonnement")
        annuel = a.rythme == "annuel"
        await chez_stripe(branche().changer_prix(s["abonnement"], ident, f"{f.nom}, {'annuel' if annuel else 'mensuel'}",
                                                 voulu["prix"], devise, annuel, f.id))
        await bd(abonnements.fusionner_stripe, ident, {"preleve": voulu},
                 lambda actuel: actuel.get("abonnement") == s["abonnement"])

    @r.get("/clients/{ident}/contrat")
    def lire_contrat(ident: str, qui=Depends(identite)):
        megga(qui)
        client_de(qui, ident)
        a, c = abonnements.tous().get(ident), abonnements.contrat(ident)
        return {"client": ident, "contrat": c.model_dump() if c else None, "en_cours": bool(c and a and a.forfait == SUR_CONTRAT)}

    @r.put("/clients/{ident}/contrat")
    async def regler_contrat(ident: str, qui=Depends(identite), corps: dict = Body(...), confirme: bool = False):
        """Le contrat et l'abonnement qui le porte, écrits ensemble. La devise est celle de l'entreprise, jamais choisie ici."""
        megga(qui)
        fiche_client = await bd(client_de, qui, ident)
        if set(corps) - {"contrat", "abonnement"} or not all(isinstance(corps.get(k), dict) for k in ("contrat", "abonnement")):
            raise Refus(422, "contrat : {contrat, abonnement}")
        devise = (await bd(devises)).get(ident) or (await bd(lire_catalogue, reglages)).devise
        c = lire(Contrat, {**corps["contrat"], "devise": devise}, "contrat")
        a = lire(Abonnement, {**corps["abonnement"], "forfait": SUR_CONTRAT}, "abonnement")
        s = await bd(abonnements.stripe, ident)
        encaissement = (s.get("encaissement") or "carte") if s.get("abonnement") else None
        if encaissement and c.paiement != encaissement:
            raise Refus(409, "Stripe encaisse déjà cette entreprise " + ("sur facture" if encaissement == "facture" else "par carte")
                        + " : résiliez d'abord pour changer de moyen de paiement")
        await bd(figer_devise, ident, devise)
        await changer_chez_stripe(ident, a, c, confirme)
        if encaissement == "facture":  # ses prochaines factures : l'échéance, le bon de commande et la fiche du moment
            fiche = await bd(fiche_de, ident)
            if fiche.get("responsable_email"):
                await chez_stripe(branche().completer_client(s["client"], identite_de_facturation(fiche_client, ident, fiche, c)))
            if c.echeance_jours != s.get("echeance_jours"):
                await chez_stripe(branche().changer_echeance(s["abonnement"], c.echeance_jours))
                await bd(abonnements.fusionner_stripe, ident, {"echeance_jours": c.echeance_jours},
                         lambda actuel: actuel.get("abonnement") == s["abonnement"])
        await bd(abonnements.regler, ident, a, c)
        return {"client": ident, "contrat": c.model_dump(), "abonnement": a.model_dump()}

    @r.post("/clients/{ident}/stripe/facturer", status_code=201)
    async def facturer(ident: str, qui=Depends(identite), corps: dict | None = Body(None)):
        """Ouvre l'abonnement payé sur facture : Stripe émet et envoie une facture par période, à payer sous l'échéance."""
        megga(qui)
        c = await bd(client_de, qui, ident)
        branche()
        hors_contrat = lire(Echeance, corps or {}, "facturation")
        a = (await bd(abonnements.tous)).get(ident)
        if a is None:
            raise Refus(409, "aucun abonnement : choisissez d'abord un forfait")
        catalogue, contrat = await bd(lire_catalogue, reglages), await bd(abonnements.contrat, ident)
        contrat = contrat if a.forfait == SUR_CONTRAT else None
        f = forfait_du_client(catalogue, a, contrat)
        if f is None:
            raise Refus(409, "forfait retiré")
        if contrat and contrat.paiement == "carte":
            raise Refus(409, "ce contrat se paie par carte : envoyez le lien de paiement")
        devise = (await bd(devises)).get(ident) or catalogue.devise
        vendu = achat_de(f, a, devise)
        if vendu is None:
            raise Refus(409, f"aucun prix en {devise} pour ce forfait")
        if vendu["prix"] <= 0:
            raise Refus(409, "un prix à zéro ne se facture pas")
        fiche = await bd(fiche_de, ident)
        if not fiche.get("responsable_email"):
            raise Refus(409, "l'e-mail du responsable manque dans la fiche : la facture lui est envoyée")
        await bd(figer_devise, ident, devise)
        echeance = contrat.echeance_jours if contrat else hors_contrat.echeance_jours

        # Une seule ouverture à la fois, d'où qu'elle vienne : la réservation que prend aussi le lien de paiement.
        debut = time.time()
        pris = await bd(abonnements.fusionner_stripe, ident, {"reservee": debut},
                        lambda actuel: not actuel.get("abonnement") and (actuel.get("reservee") or 0) < debut - RESERVEE_S)
        if pris is None:
            deja = (await bd(abonnements.stripe, ident)).get("abonnement")
            raise Refus(409, "Stripe encaisse déjà cet abonnement" if deja else "un paiement s'ouvre déjà : réessayez dans un instant")
        try:
            await chez_stripe(fermer_session(branche(), ident, pris.get("session") or {}))
            client_stripe = pris.get("client") or await chez_stripe(branche().client(ident, c.get("description")))
            if not pris.get("client"):
                await bd(abonnements.fusionner_stripe, ident, {"client": client_stripe})
            await chez_stripe(branche().completer_client(client_stripe, identite_de_facturation(c, ident, fiche, contrat)))
            ouvert = await retrouver_ou_ouvrir(ident, client_stripe, f, vendu, echeance, contrat, pris)
            sub = ouvert["id"]
            ecrit = await bd(abonnements.fusionner_stripe, ident, {
                "abonnement": sub, "periode_fin": periode_fin(ouvert), "session": None, "reservee": None, "encaissement": "facture", "echeance_jours": echeance,
                "preleve": vendu, "fin_prevue": None, "courriel": fiche["responsable_email"],
                **({"mise_en_service_facturee": True} if contrat and contrat.mise_en_service > 0 else {})},
                lambda actuel: actuel.get("reservee") == debut and actuel.get("abonnement") in (None, sub))
            if ecrit is None:
                # La réservation a été reprise par un autre geste : celui-ci n'écrit rien. Si un autre abonnement a été relié,
                # celui-ci se résilie avant sa première facture ; sinon il sera retrouvé au prochain essai, jamais doublé.
                autre = (await bd(abonnements.stripe, ident)).get("abonnement")
                if autre and autre != sub:
                    log.warning("abonnement Stripe %s de %s ouvert en trop, résilié", sub, ident)
                    await chez_stripe(branche().annuler_abonnement(sub))
                raise Refus(409, "un autre paiement s'est ouvert au même moment : relisez l'abonnement avant de réessayer")
            await bd(abonnements.statut, ident, "actif", int(debut))
        finally:
            await bd(abonnements.fusionner_stripe, ident, {"reservee": None}, lambda actuel: actuel.get("reservee") == debut)
        return {"client": ident, "abonnement": sub, "echeance_jours": echeance, "envoyee_a": fiche["responsable_email"]}

    def identite_de_facturation(c: dict, ident: str, fiche: dict, contrat: Contrat | None) -> dict:
        mentions = [{"name": n, "value": v} for n, v in (("Bon de commande", contrat.bon_de_commande if contrat else None),
                                                         ("TVA du client", fiche.get("tva"))) if v]
        adresse = {"line1": fiche.get("adresse"), "postal_code": fiche.get("code_postal"), "city": fiche.get("ville"),
                   "country": fiche.get("pays")}
        return {"name": c.get("description") or ident, "email": fiche["responsable_email"],
                **({"address": adresse} if any(adresse.values()) else {}),
                # Une liste vide efface les mentions d'avant (un bon de commande retiré).
                "invoice_settings": {"custom_fields": mentions or ""}}

    async def retrouver_ou_ouvrir(ident: str, client_stripe: str, f, vendu: dict, echeance: int, contrat: Contrat | None, s: dict) -> dict:
        """L'abonnement de cette entreprise chez Stripe. Déjà ouvert par un essai interrompu avant d'être écrit ici, il se
        retrouve ; sinon il s'ouvre."""
        ouverts = [x for x in await chez_stripe(branche().abonnements_de(client_stripe))
                   if x.get("status") in VIVANTS and (x.get("metadata") or {}).get("client") == ident]
        if ouverts:
            meme = ouverts[0].get("collection_method") == "send_invoice" and (ouverts[0].get("metadata") or {}).get("achat") == empreinte(vendu)
            if len(ouverts) == 1 and meme:
                log.warning("abonnement Stripe %s de %s retrouvé, ouvert par un essai interrompu", ouverts[0]["id"], ident)
                return ouverts[0]
            raise Refus(409, "un autre abonnement de cette entreprise est ouvert chez Stripe : vérifiez-le dans Stripe avant d'en ouvrir un")
        annuel = vendu["rythme"] == "annuel"
        mise_en_service = contrat.mise_en_service if contrat and not s.get("mise_en_service_facturee") else 0
        # La clé change après une résiliation : le même achat, rouvert, est un nouvel abonnement.
        cle = hashlib.sha256(json.dumps([ident, vendu, echeance, mise_en_service, s.get("resilies") or []], sort_keys=True).encode()).hexdigest()[:32]
        return await chez_stripe(branche().abonnement_sur_facture(
            client_stripe, ident, f"{f.nom}, {'annuel' if annuel else 'mensuel'}", vendu["prix"], vendu["devise"], annuel, f.id,
            echeance, mise_en_service, f"facturer-{cle}", empreinte(vendu)))

    def empreinte(vendu: dict) -> str:
        return hashlib.sha256(json.dumps(vendu, sort_keys=True).encode()).hexdigest()[:16]

    @r.post("/clients/{ident}/stripe/resilier")
    async def resilier(ident: str, qui=Depends(identite), corps: dict = Body(...)):
        """Arrête l'encaissement : à la fin de la période déjà facturée, ou tout de suite (sans remboursement)."""
        megga(qui)
        await bd(client_de, qui, ident)
        quand = lire(Resiliation, corps, "résiliation").quand
        sub = (await bd(abonnements.stripe, ident)).get("abonnement")
        if not sub:
            raise Refus(409, "Stripe n'encaisse rien pour cette entreprise")
        if quand == "fin":
            fin = await chez_stripe(branche().programmer_fin(sub, True))
            await poser_fin(ident, sub, fin)
            return {"client": ident, "resilie": False, "fin_prevue": fin}
        try:
            await branche().annuler_abonnement(sub)
        except StripeErreur as e:
            # Déjà résilié chez Stripe (l'événement n'est pas encore lu) : délié ici aussi. Sinon, rien ne change.
            if (await chez_stripe(branche().lire_abonnement(sub))).get("status") != "canceled":
                raise Refus(502, f"Stripe : {e.message}") from e
        except httpx.HTTPError as e:
            raise Refus(502, "Stripe ne répond pas : réessayez") from e
        await bd(delier, abonnements, ident, sub, False)
        await bd(abonnements.statut, ident, "parti")
        return {"client": ident, "resilie": True, "fin_prevue": None}

    @r.post("/clients/{ident}/stripe/reprendre")
    async def reprendre(ident: str, qui=Depends(identite)):
        megga(qui)
        await bd(client_de, qui, ident)
        s = await bd(abonnements.stripe, ident)
        if not s.get("abonnement") or not s.get("fin_prevue"):
            raise Refus(409, "aucune résiliation prévue")
        fin = await chez_stripe(branche().programmer_fin(s["abonnement"], False))
        await poser_fin(ident, s["abonnement"], fin)
        return {"client": ident, "fin_prevue": fin}

    async def poser_fin(ident: str, sub: str, fin: int | None) -> None:
        await bd(abonnements.fusionner_stripe, ident, {"fin_prevue": fin, "fin_quand": int(time.time())},
                 lambda actuel: actuel.get("abonnement") == sub)

    @r.get("/clients/{ident}/factures")
    async def factures(ident: str, qui=Depends(identite)):
        """Les 24 dernières factures, lues chez Stripe à chaque fois : aucun événement à attendre. Les brouillons et les
        factures à zéro ne se montrent qu'à MEGGA."""
        await bd(client_de, qui, ident)  # un client : le sien seulement
        geste_client(qui)
        client_stripe = (await bd(abonnements.stripe, ident)).get("client")
        if stripe is None or not client_stripe:
            return {"client": ident, "factures": []}
        lues = [facture_vue(o, time.time()) for o in await chez_stripe(stripe.factures_de(client_stripe))]
        if qui.role != "megga":
            lues = [f for f in lues if f["statut"] != "brouillon" and f["montant"] > 0]
        return {"client": ident, "factures": lues}

    @r.post("/clients/{ident}/factures/{facture}/payee")
    async def noter_payee(ident: str, facture: str, qui=Depends(identite)):
        """Un virement reçu : la facture passe payée chez Stripe. L'abonnement suit par l'événement de Stripe, comme une carte."""
        megga(qui)
        await bd(client_de, qui, ident)
        client_stripe = (await bd(abonnements.stripe, ident)).get("client")
        if not client_stripe or not FACTURE.fullmatch(facture):
            raise Refus(404, "facture inconnue")
        o = await chez_stripe(branche().lire_facture(facture))
        if o.get("customer") != client_stripe:  # celle d'une autre entreprise
            raise Refus(404, "facture inconnue")
        if o.get("status") != "open":
            raise Refus(409, "cette facture n'attend pas de paiement")
        return {"client": ident, "facture": facture_vue(await chez_stripe(branche().noter_payee(facture)), time.time())}

    return SimpleNamespace(changer_chez_stripe=changer_chez_stripe)
