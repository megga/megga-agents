"""La facturation des entreprises (25.12.2026), montée par atelier/app.py : le contrat du palier Entreprise, l'abonnement payé
sur facture, le changement de prix, la résiliation et la liste des factures.

  GET  /clients/{id}/contrat                    MEGGA : le contrat de l'entreprise, et s'il est en cours
  PUT  /clients/{id}/contrat                    MEGGA : {contrat, abonnement} écrits ensemble ; l'abonnement passe « sur-contrat »
  GET  /clients/{id}/stripe/apercu              MEGGA : ce que la première facture demandera, et à qui elle part
  POST /clients/{id}/stripe/facturer            MEGGA : ouvre l'abonnement payé sur facture, sans carte ; le corps redit l'aperçu
  POST /clients/{id}/stripe/prix                MEGGA : {prix} applique le prix d'aujourd'hui de son forfait, qui a changé depuis
  POST /clients/{id}/stripe/resilier            MEGGA : {quand: "fin" | "maintenant"} arrête l'encaissement chez Stripe
  POST /clients/{id}/stripe/reprendre           MEGGA : retire une résiliation prévue pour la fin de la période
  GET  /clients/{id}/factures                   MEGGA ou le client (son espace) : ses factures, lues chez Stripe
  POST /clients/{id}/factures/{facture}/payee   MEGGA : une facture réglée hors de Stripe (un virement reçu)

Stripe encaisse, l'atelier suit : un abonnement relié ne change de prix, ne se résilie et ne se retire que si Stripe a
d'abord dit oui (`regler`, que PUT /clients/{id}/abonnement appelle aussi). Rien ne se coupe tout seul pour une entreprise en
retard : MEGGA le voit (retard_depuis, et la mesure d'alerte « retard_paiement ») et décide.

Un montant ne part chez Stripe que si MEGGA l'a vu : l'écran redit le montant qu'il a montré, et l'atelier refuse (409) s'il en
calcule un autre. Un seul geste à la fois par client (`reservation`, la même que prend le lien de paiement) ; un événement de
Stripe, lui, n'attend pas : ce qu'il a changé se relit au moment d'écrire.

Un geste coupé ne facture pas deux fois. Avant d'émettre, l'atelier regarde ce que Stripe a déjà : l'abonnement ouvert par un essai
interrompu se retrouve, une mise en service déjà émise se reprend, et la facture d'un abonnement jamais relié ici arrête tout.
Après une panne de Stripe (5xx), la clé d'idempotence reste la même : l'opération a pu aboutir quand même (`creer`).

La TVA n'est ni calculée ni ajoutée : les factures partent hors taxe. Un réglage du compte Stripe n'y suffirait pas ; il faut
l'envoyer avec chaque abonnement et chaque facture, une fois le régime de MEGGA connu.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import time
from contextlib import asynccontextmanager
from types import SimpleNamespace
from typing import Literal

import httpx
from fastapi import APIRouter, Body, Depends
from pydantic import Field, ValidationError

from noyau import stockage

from . import regles as regles_atelier
from .forfaits import SUR_CONTRAT, Abonnement, Abonnements, Contrat, Strict, achat_de, deja_facture, forfait_du_client, lire_catalogue
from .regles import Refus
from .routes_stripe import (PANNE_S, RESERVEE_S, delier, dire, fermer_session, geste_client, mise_en_service_retrouvee, montant,
                            ouverture_en_panne, payee_en_trop_notee)
from .stripe import MISE_EN_SERVICE, Stripe, StripeErreur, periode_fin
from .suivi_stripe import VIVANTS, envoyer_ou_retenir, facture_en_trop, payees_en_trop, prix_lu, suivre

log = logging.getLogger("megga.atelier")

FACTURE = re.compile(r"in_[A-Za-z0-9]{1,90}")
# Les champs de la fiche que portent les factures.
FACTURATION = ("responsable_email", "adresse", "code_postal", "ville", "tva", "pays")


class Ouverture(Strict):
    """Ce que MEGGA a vu avant d'envoyer la première facture (l'aperçu), et l'échéance choisie hors contrat."""
    prix: float
    mise_en_service: float
    courriel: str = Field(max_length=254)
    echeance_jours: int = Field(default=30, ge=1, le=90)


class Prix(Strict):
    prix: float


class Resiliation(Strict):
    quand: Literal["fin", "maintenant"]


def refus_net(e: Refus) -> bool:
    """Un refus de Stripe, sans doute possible : rien n'est né. Un 409 ou un 429 demande d'attendre, un 5xx ne dit rien."""
    return isinstance(e.__cause__, StripeErreur) and e.__cause__.statut < 500 and e.__cause__.statut not in (409, 429)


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
    """`fiche_de(ident)` : la fiche de l'entreprise et son pays. Rend `regler` et `verifier_retrait`, l'abonnement réglé ou
    retiré par MEGGA (routes_forfaits), et `avant_fiche`, avant une fiche changée (app)."""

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

    async def creer(ident: str, appel):
        """Un appel qui peut faire naître une facture. Stripe garde sa réponse sous la clé d'idempotence, un jour au moins, même un
        refus. Un refus net n'a rien créé : il est compté (« refus »), et le geste corrigé prend une autre clé. Après une panne
        (5xx), l'opération a pu aboutir, ou aboutira plus tard : la clé reste, une neuve la ferait deux fois."""
        try:
            return await chez_stripe(appel)
        except Refus as e:
            if refus_net(e):
                await bd(abonnements.fusionner_stripe, ident, lambda actuel: {"refus": (actuel.get("refus") or 0) + 1})
            elif isinstance(e.__cause__, StripeErreur) and e.__cause__.statut >= 500:
                raise Refus(502, f"Stripe est en panne ({e.__cause__.message}). Réessayez sans rien changer ; si l'erreur reste, "
                                 "recommencez demain") from e.__cause__
            raise

    def lire(modele, corps, quoi: str):
        try:
            return modele.model_validate(corps)
        except ValidationError as e:
            raise Refus(422, f"{quoi} invalide", regles_atelier.erreurs(e)) from e

    @asynccontextmanager
    async def reservation(ident: str):
        """Un seul geste à la fois sur ce que Stripe encaisse pour un client, d'où qu'il vienne : deux membres, deux onglets, le
        lien de paiement du client. Rend l'état de Stripe tel que réservé ; vide sans abonnement (rien à protéger encore)."""
        if ident not in await bd(abonnements.tous):
            yield {}
            return
        debut = time.time()
        pris = await bd(abonnements.fusionner_stripe, ident, {"reservee": debut},
                        lambda actuel: (actuel.get("reservee") or 0) < debut - RESERVEE_S)
        if pris is None:
            raise Refus(409, "un autre geste est en cours sur ce paiement : réessayez dans un instant, ou dans sept minutes si l'atelier "
                             "vient de redémarrer")
        try:
            yield pris
        finally:
            await bd(abonnements.fusionner_stripe, ident, {"reservee": None}, lambda actuel: actuel.get("reservee") == debut)

    # Le prix d'un abonnement que Stripe encaisse déjà

    async def prevoir(ident: str, a: Abonnement, contrat: Contrat | None, prix_vu: float | None) -> SimpleNamespace | None:
        """Le nouveau prix qu'un abonnement relié demande chez Stripe, sans rien lui envoyer ; None, rien à y changer. Refuse un
        prix que MEGGA n'a pas vu : `prix_vu`, le montant de la période que l'écran a montré, ou None s'il n'a rien confirmé."""
        s, avant = await bd(abonnements.stripe, ident), (await bd(abonnements.tous)).get(ident)
        if avant is None or not s.get("abonnement"):
            return None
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
        if prix_vu is None and ancien_f and voulu == achat_de(ancien_f, avant, devise):
            return None  # le seuil, la date : rien qui change ce que Stripe encaisse
        # Dans le doute, le prix gardé peut dater : un changement resté sans réponse a pu aboutir depuis. Il se relit avant de conclure.
        connu = None if s.get("prix_en_doute") else s.get("preleve")
        if voulu == (connu or await lire_le_prix(ident, s["abonnement"], avant.forfait)):
            return None
        if prix_vu is None:
            raise Refus(409, "Stripe encaisse cet abonnement : confirmez son nouveau prix")
        deja_vu(prix_vu, voulu["prix"], devise)
        if voulu["prix"] <= 0:
            raise Refus(409, "un prix à zéro ne s'encaisse pas : résiliez plutôt l'abonnement")
        return SimpleNamespace(abonnement=s["abonnement"], forfait=f, voulu=voulu)

    async def lire_le_prix(ident: str, sub: str, forfait: str) -> dict | None:
        """Le prix que Stripe encaisse, lu chez lui : celui d'un abonnement relié avant qu'on le garde, ou un prix en doute."""
        lu = prix_lu(await chez_stripe(branche().lire_abonnement(sub)), forfait)
        if lu:
            await bd(abonnements.fusionner_stripe, ident, {"preleve": lu}, lambda actuel: actuel.get("abonnement") == sub)
        return lu

    def deja_vu(vu: float, voulu: float, devise: str) -> None:
        if round(vu, 2) != voulu:
            raise Refus(409, f"le montant a changé depuis l'ouverture de la page : {dire(voulu, devise)}. Relisez-la avant de confirmer")

    async def appliquer(ident: str, p: SimpleNamespace) -> None:
        """Le nouveau prix chez Stripe, gardé aussitôt ; puis la facture qu'il a fait naître, s'il y en a une (à l'année, ou en
        changeant de rythme), émise sans attendre. Restée en brouillon, elle se reprend au passage suivant (suivi_stripe).

        Pendant l'appel, le prix encaissé n'est plus connu : sans réponse de Stripe, il se relit chez lui, et l'écart avec le
        contrat se voit. Un refus de Stripe rend l'ancien. Le doute se pose avant l'appel : un atelier arrêté en route le garde. Une
        réponse le retire, mais jamais celui d'un changement d'avant."""
        annuel, sub = p.voulu["rythme"] == "annuel", p.abonnement
        le_meme = lambda actuel: actuel.get("abonnement") == sub  # noqa: E731
        s = await bd(abonnements.stripe, ident)
        await bd(abonnements.fusionner_stripe, ident, {"preleve": None, "prix_en_doute": time.time(), "factures_a_voir": True}, le_meme)
        doute = {"prix_en_doute": s.get("prix_en_doute")}

        async def changer() -> dict:
            try:
                return await branche().changer_prix(sub, ident, nom_facture(p.forfait, p.voulu), p.voulu["prix"], p.voulu["devise"],
                                                    annuel, p.forfait.id, s.get("refus") or 0)
            except (StripeErreur, httpx.HTTPError) as e:
                refuse = isinstance(e, StripeErreur) and e.statut < 500
                # Sans réponse : à relire, même si un passage a relu l'ancien prix pendant l'appel.
                await bd(abonnements.fusionner_stripe, ident, {"preleve": s.get("preleve"), **doute} if refuse else
                         {"preleve": None, "prix_en_doute": time.time()}, le_meme)
                raise
        change = await creer(ident, changer())
        derniere, fin = change.get("latest_invoice"), periode_fin(change)
        await bd(abonnements.fusionner_stripe, ident, lambda actuel: {
            "preleve": p.voulu, **doute, **({"periode_fin": fin} if fin else {}),
            **({"a_emettre": [*[x for x in actuel.get("a_emettre") or [] if x != derniere], derniere], "factures_a_voir": True}
               if isinstance(derniere, str) else {})}, le_meme)
        if isinstance(derniere, str):
            await relire(ident)

    async def relire(ident: str) -> None:
        """Ses factures relues tout de suite ; Stripe en panne, le passage suivant les relira."""
        try:
            await suivre(branche(), abonnements, bd, ident)
        except (StripeErreur, httpx.HTTPError) as e:
            log.warning("factures de %s non relues : %s", ident, stockage.message(e))

    async def fermer_ancien_lien(ident: str, s: dict, a: Abonnement, contrat: Contrat | None) -> None:
        """Un lien de paiement encore ouvert ne se paie plus à l'ancien prix : il se ferme dès que l'achat change, ou que le
        contrat se paie sur facture."""
        o = s.get("session") or {}
        if stripe is None or not o.get("id"):
            return
        catalogue = await bd(lire_catalogue, reglages)
        f = forfait_du_client(catalogue, a, contrat)
        achat = achat_de(f, a, (await bd(devises)).get(ident) or catalogue.devise) if f else None
        mise = contrat.mise_en_service if contrat and a.forfait == SUR_CONTRAT and not s.get("mise_en_service_facturee") else 0
        ouvert = {k: v for k, v in (o.get("achat") or {}).items() if k != "retour"}
        sur_facture = contrat is not None and a.forfait == SUR_CONTRAT and contrat.paiement == "facture"
        if achat is not None and not sur_facture and ouvert == {**achat, **({"mise_en_service": mise} if mise > 0 else {})}:
            return
        await chez_stripe(fermer_session(stripe, ident, o))
        await bd(abonnements.fusionner_stripe, ident, {"session": None}, lambda actuel: (actuel.get("session") or {}).get("id") == o["id"])

    async def regler(ident: str, c: dict, a: Abonnement, prix_vu: float | None) -> None:
        """L'abonnement réglé par MEGGA : son nouveau prix d'abord chez Stripe s'il l'encaisse, puis ici. Un refus de Stripe
        laisse tout comme avant. `c` : l'entreprise (client_de)."""
        async with reservation(ident) as s:
            contrat, avant = await bd(abonnements.contrat, ident), (await bd(abonnements.tous)).get(ident)
            p = await prevoir(ident, a, contrat, prix_vu)
            await fermer_ancien_lien(ident, s, a, contrat)
            if s.get("abonnement") and s.get("encaissement") == "facture" and avant and avant.forfait != a.forfait:
                # Entrée dans un contrat ou sortie : ses factures portent ou ne portent plus le bon de commande.
                await mettre_au_nom(ident, s, c, await bd(fiche_de, ident), contrat if a.forfait == SUR_CONTRAT else None)
            if p:
                await appliquer(ident, p)
            await bd(abonnements.regler, ident, a, None, s.get("abonnement"))

    @r.post("/clients/{ident}/stripe/prix")
    async def appliquer_le_prix(ident: str, qui=Depends(identite), corps: dict = Body(...)):
        """Le prix du forfait a changé depuis : l'abonnement passe au prix d'aujourd'hui, sans rien changer d'autre."""
        megga(qui)
        await bd(client_de, qui, ident)
        prix = lire(Prix, corps, "prix").prix
        async with reservation(ident):
            a = (await bd(abonnements.tous)).get(ident)
            if a is None or not (await bd(abonnements.stripe, ident)).get("abonnement"):
                raise Refus(409, "Stripe n'encaisse rien pour cette entreprise")
            p = await prevoir(ident, a, await bd(abonnements.contrat, ident), prix)
            if p:
                await appliquer(ident, p)
        return {"client": ident, "change": p is not None}

    # Le contrat

    @r.get("/clients/{ident}/contrat")
    def lire_contrat(ident: str, qui=Depends(identite)):
        megga(qui)
        client_de(qui, ident)
        a, c = abonnements.tous().get(ident), abonnements.contrat(ident)
        return {"client": ident, "contrat": c.model_dump() if c else None, "en_cours": bool(c and a and a.forfait == SUR_CONTRAT)}

    @r.put("/clients/{ident}/contrat")
    async def regler_contrat(ident: str, qui=Depends(identite), corps: dict = Body(...), prix: float | None = None,
                             mise_en_service: float | None = None):
        """Le contrat et l'abonnement qui le porte, écrits ensemble. La devise est celle de l'entreprise, jamais choisie ici, et
        le statut reste celui en base (une page ouverte avant un retard ne l'efface pas). Si Stripe encaisse déjà : `prix`, le
        montant de la période que l'écran a montré, et `mise_en_service`, celle qui part tout de suite sur sa propre facture."""
        megga(qui)
        fiche_client = await bd(client_de, qui, ident)
        if set(corps) - {"contrat", "abonnement"} or not all(isinstance(corps.get(k), dict) for k in ("contrat", "abonnement")):
            raise Refus(422, "contrat : {contrat, abonnement}")
        devise = (await bd(devises)).get(ident) or (await bd(lire_catalogue, reglages)).devise
        c = lire(Contrat, {**corps["contrat"], "devise": devise}, "contrat")
        a = lire(Abonnement, {**corps["abonnement"], "forfait": SUR_CONTRAT}, "abonnement")
        async with reservation(ident) as s:
            avant, contrat_avant = (await bd(abonnements.tous)).get(ident), await bd(abonnements.contrat, ident)
            if avant:
                a = a.model_copy(update={"statut": avant.statut})
            sub = s.get("abonnement")
            encaissement = (s.get("encaissement") or "carte") if sub else None
            if encaissement and c.paiement != encaissement:
                raise Refus(409, "Stripe encaisse déjà cette entreprise " + ("sur facture" if encaissement == "facture" else "par carte")
                            + " : résiliez d'abord pour changer de moyen de paiement")
            p = await prevoir(ident, a, c, prix)
            mise = c.mise_en_service if sub and not s.get("mise_en_service_facturee") else 0
            if mise > 0:
                if mise_en_service is None:
                    raise Refus(409, "Stripe encaisse déjà cette entreprise : confirmez la mise en service, facturée tout de suite")
                deja_vu(mise_en_service, mise, devise)
            await bd(figer_devise, ident, devise)
            await fermer_ancien_lien(ident, s, a, c)
            # Ce que ses factures portent d'abord, le prix ensuite : une facture née du nouveau prix a déjà la bonne échéance.
            if encaissement == "facture":
                await mettre_au_nom(ident, s, fiche_client, await bd(fiche_de, ident), c)
                if c.echeance_jours != s.get("echeance_jours"):
                    await chez_stripe(branche().changer_echeance(sub, c.echeance_jours))
                    await bd(abonnements.fusionner_stripe, ident, {"echeance_jours": c.echeance_jours},
                             lambda actuel: actuel.get("abonnement") == sub)
            if p:
                await appliquer(ident, p)
            elif sub and contrat_avant and contrat_avant.nom != c.nom:
                await chez_stripe(branche().renommer(sub, nom_facture(c.forfait(), {"rythme": a.rythme})))
            # Le contrat s'écrit dès que Stripe encaisse son prix : la mise en service, à part, peut échouer sans séparer les deux.
            await bd(abonnements.regler, ident, a, c)
            if mise > 0:
                try:
                    await facturer_mise_en_service(ident, {**s, "echeance_jours": c.echeance_jours}, mise, devise)
                except Refus as e:
                    if (await bd(abonnements.stripe, ident)).get("abonnement") != sub:
                        raise Refus(409, "le contrat est enregistré, mais l'abonnement vient d'être résilié chez Stripe : la mise en service "
                                         "se facturera avec le prochain") from e
                    raise Refus(e.statut, f"le contrat est enregistré, pas sa mise en service ({e.message}). Enregistrez-le de nouveau "
                                          "pour la facturer") from e
            a = (await bd(abonnements.tous)).get(ident, a)
        return {"client": ident, "contrat": c.model_dump(), "abonnement": a.model_dump()}

    async def facturer_mise_en_service(ident: str, s: dict, mise: float, devise: str) -> None:
        """La mise en service d'un contrat signé alors que Stripe encaisse déjà : sur sa propre facture, tout de suite. Émise, elle
        est due et ne se refacture pas ; une carte refusée se voit dans ses factures. Sans réponse au prélèvement, elle n'est pas
        notée. Déjà émise par un geste coupé, elle se reprend ; à un autre montant, MEGGA l'annule d'abord."""
        if (await bd(abonnements.stripe, ident)).get("abonnement") != s["abonnement"]:
            raise Refus(409, "l'abonnement vient d'être résilié chez Stripe")
        sur_facture = s.get("encaissement") == "facture"
        # Annulée chez Stripe puis refacturée : une autre facture, sous une autre clé.
        echeance = s["echeance_jours"] if sur_facture else None
        cle = hashlib.sha256(json.dumps([s["abonnement"], mise, devise, echeance, s.get("mise_en_service_annulee"),
                                         s.get("refus")]).encode()).hexdigest()[:32]
        idem = f"mise-en-service-{cle}"
        emises = await chez_stripe(branche().factures_a_part(s["client"], type="mise-en-service"))
        facture = next((f for f in emises if f.get("status") != "void"), None)
        if facture is None:
            moyen = None if sur_facture else await chez_stripe(branche().moyen_de_paiement(s["abonnement"]))
            facture = await creer(ident, branche().facture_a_part(
                s["client"], moyen, mise, devise, MISE_EN_SERVICE, {"type": "mise-en-service", "client": ident}, idem, echeance_jours=echeance))
        elif (deja := montant(int(facture.get("total") or 0), devise)) != mise:
            raise Refus(409, f"la facture {facture.get('number') or facture['id']} demande déjà {dire(deja, devise)} : annulez-la dans Stripe "
                             "pour en changer le montant")
        if facture.get("status") != "paid" and not sur_facture:
            try:
                await creer(ident, branche().prelever(facture["id"], idem))
            except Refus as e:
                if not isinstance(e.__cause__, StripeErreur) or e.__cause__.statut != 402:
                    raise
                log.warning("mise en service de %s, carte refusée : %s", ident, stockage.message(e.__cause__))
        await bd(abonnements.fusionner_stripe, ident, {"mise_en_service_facturee": facture["id"]})
        if facture.get("status") != "paid" and sur_facture:
            await envoyer_ou_retenir(branche(), abonnements, bd, ident, facture["id"])

    # L'abonnement payé sur facture

    async def a_facturer(qui, ident: str) -> SimpleNamespace:
        """Ce que la première facture demandera et à qui elle part, ou le refus qui dit ce qui manque."""
        megga(qui)
        c = await bd(client_de, qui, ident)
        branche()
        a, s = (await bd(abonnements.tous)).get(ident), await bd(abonnements.stripe, ident)
        if a is None:
            raise Refus(409, "aucun abonnement : choisissez d'abord un forfait")
        if s.get("abonnement"):
            raise Refus(409, "Stripe encaisse déjà cet abonnement")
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
        return SimpleNamespace(client=c, contrat=contrat, forfait=f, devise=devise, vendu=vendu, fiche=fiche,
                               mise=contrat.mise_en_service if contrat and not s.get("mise_en_service_facturee") else 0)

    @r.get("/clients/{ident}/stripe/apercu")
    async def apercu(ident: str, qui=Depends(identite)):
        """Ce que « Faire payer sur facture » enverra, tel que l'atelier le calcule : l'écran le montre, puis le redit."""
        v = await a_facturer(qui, ident)
        return {"client": ident, "forfait": v.forfait.nom, "rythme": v.vendu["rythme"], "prix": v.vendu["prix"], "devise": v.devise,
                "mise_en_service": v.mise, "total": round(v.vendu["prix"] + v.mise, 2), "courriel": v.fiche["responsable_email"],
                "echeance_jours": v.contrat.echeance_jours if v.contrat else None}

    @r.post("/clients/{ident}/stripe/facturer", status_code=201)
    async def facturer(ident: str, qui=Depends(identite), corps: dict = Body(...)):
        """Ouvre l'abonnement payé sur facture, et émet sa première facture : Stripe en envoie une par période, à payer sous
        l'échéance. Le corps redit ce que l'aperçu a montré : un montant ou une adresse changés entre-temps arrêtent tout."""
        megga(qui)
        vu = lire(Ouverture, corps, "facturation")
        async with reservation(ident) as pris:
            v = await a_facturer(qui, ident)
            deja_vu(vu.prix, v.vendu["prix"], v.devise)
            deja_vu(vu.mise_en_service, v.mise, v.devise)
            courriel = v.fiche["responsable_email"]
            if vu.courriel != courriel:
                raise Refus(409, f"l'adresse de facturation a changé : {courriel}. Relisez-la avant de confirmer")
            if v.mise > 0 and (emise := await chez_stripe(mise_en_service_retrouvee(branche(), abonnements, bd, ident, pris, v.mise))):
                raise Refus(409, f"la mise en service est déjà sur la facture {emise} : elle ne se refacture pas. Relisez le montant avant "
                                 "de confirmer")
            await bd(figer_devise, ident, v.devise)
            echeance, debut = v.contrat.echeance_jours if v.contrat else vu.echeance_jours, pris["reservee"]
            await chez_stripe(fermer_session(branche(), ident, pris.get("session") or {}))
            client_stripe = pris.get("client") or await chez_stripe(branche().client(ident, v.client.get("description")))
            await bd(abonnements.fusionner_stripe, ident, {"client": client_stripe, "session": None})
            await chez_stripe(branche().completer_client(client_stripe, identite_de_facturation(v.client, ident, v.fiche, v.contrat)))
            ouvert = await retrouver_ou_ouvrir(ident, client_stripe, v, echeance, pris)
            sub, premiere = ouvert["id"], ouvert.get("latest_invoice")
            # Stripe laisse la première facture en brouillon une heure, et une résiliation dans cette heure l'effacerait, mise en
            # service comprise : elle s'émet tout de suite.
            if isinstance(premiere, str) and (await chez_stripe(branche().lire_facture(premiere))).get("status") == "draft":
                await chez_stripe(branche().finaliser(premiere))
            ecrit = await bd(abonnements.fusionner_stripe, ident, {
                "abonnement": sub, "periode_fin": periode_fin(ouvert), "ouverture": None, "encaissement": "facture",
                "echeance_jours": echeance, "preleve": v.vendu, "fin_prevue": None, "courriel": courriel,
                **({"mise_en_service_facturee": premiere if isinstance(premiere, str) else True} if v.mise > 0 else {})},
                lambda actuel: actuel.get("reservee") == debut and actuel.get("abonnement") in (None, sub))
            if ecrit is None:
                # La réservation a été reprise par un autre geste : celui-ci n'écrit rien. Si un autre abonnement a été relié,
                # celui-ci se résilie ; sinon il sera retrouvé au prochain essai, jamais doublé.
                autre = (await bd(abonnements.stripe, ident)).get("abonnement")
                if autre and autre != sub:
                    log.warning("abonnement Stripe %s de %s ouvert en trop, résilié ; sa facture %s est à annuler", sub, ident, premiere)
                    await chez_stripe(branche().annuler_abonnement(sub))
                    raise Refus(409, "un autre paiement s'est ouvert au même moment : celui-ci est résilié. Annulez sa facture "
                                     f"{await numero_de(premiere)} dans Stripe : l'entreprise l'a peut-être déjà reçue")
                raise Refus(409, "un autre paiement s'est ouvert au même moment : relisez l'abonnement avant de réessayer")
            await bd(abonnements.statut, ident, "actif", int(debut))
        return {"client": ident, "abonnement": sub, "echeance_jours": echeance, "envoyee_a": courriel}

    def nom_facture(f, vendu: dict) -> str:
        return f"{f.nom}, {'annuel' if vendu['rythme'] == 'annuel' else 'mensuel'}"

    def identite_de_facturation(c: dict, ident: str, fiche: dict, contrat: Contrat | None) -> dict:
        mentions = [{"name": n, "value": v} for n, v in (("Bon de commande", contrat.bon_de_commande if contrat else None),
                                                         ("TVA du client", fiche.get("tva"))) if v]
        # Un champ vidé part vide : absent, Stripe garderait l'ancien.
        adresse = {k: fiche.get(v) or "" for k, v in (("line1", "adresse"), ("postal_code", "code_postal"), ("city", "ville"),
                                                      ("country", "pays"))}
        return {"name": c.get("description") or ident, "email": fiche["responsable_email"],
                "address": adresse if any(adresse.values()) else "",
                # Une liste vide efface les mentions d'avant (un bon de commande retiré).
                "invoice_settings": {"custom_fields": mentions or ""}}

    async def mettre_au_nom(ident: str, s: dict, c: dict, fiche: dict, contrat: Contrat | None) -> None:
        """Ce que ses prochaines factures portent : son nom, son adresse, son bon de commande."""
        if fiche.get("responsable_email"):
            await chez_stripe(branche().completer_client(s["client"], identite_de_facturation(c, ident, fiche, contrat)))

    async def numero_de(facture) -> str:
        """Le numéro d'une facture tel que MEGGA le lit dans Stripe ; son identifiant s'il ne se lit pas."""
        try:
            return (await branche().lire_facture(facture)).get("number") or facture
        except (StripeErreur, httpx.HTTPError):
            return str(facture or "")

    async def retrouver_ou_ouvrir(ident: str, client_stripe: str, v: SimpleNamespace, echeance: int, s: dict) -> dict:
        """L'abonnement de cette entreprise chez Stripe. Déjà ouvert par un essai interrompu avant d'être écrit ici, il se
        retrouve, aux mêmes conditions exactement ; sinon il s'ouvre."""
        nom = nom_facture(v.forfait, v.vendu)
        # Tout ce qui est vendu : le prix, la mise en service, l'échéance et le nom porté par la facture.
        achat = json.dumps([v.vendu, v.mise, echeance, nom], sort_keys=True)
        empreinte = hashlib.sha256(achat.encode()).hexdigest()[:16]
        ouverts = [x for x in await chez_stripe(branche().abonnements_de(client_stripe))
                   if x.get("status") in VIVANTS and (x.get("metadata") or {}).get("client") == ident]
        if ouverts:
            meme = ouverts[0].get("collection_method") == "send_invoice" and (ouverts[0].get("metadata") or {}).get("achat") == empreinte
            if len(ouverts) == 1 and meme:
                log.warning("abonnement Stripe %s de %s retrouvé, ouvert par un essai interrompu", ouverts[0]["id"], ident)
                return ouverts[0]
            raise Refus(409, "un autre abonnement de cette entreprise est ouvert chez Stripe : résiliez-le dans Stripe et annulez sa facture "
                             f"{await numero_de(ouverts[0].get('latest_invoice'))} avant d'en ouvrir un")
        if trop := await chez_stripe(facture_en_trop(branche(), {**s, "client": client_stripe})):
            raise Refus(409, f"la facture {trop} d'une ouverture interrompue attend un paiement : annulez-la dans Stripe, puis recommencez")
        if payees := await chez_stripe(payees_en_trop(branche(), {**s, "client": client_stripe})):
            raise await chez_stripe(payee_en_trop_notee(branche(), abonnements, bd, ident, payees))
        # « ouverture » : écrite avant d'ouvrir. Un geste coupé après la réponse de Stripe laisse un abonnement qui facture sans être
        # relié : ni un lien de paiement ni un retrait ne passent tant qu'il l'est. La plus ancienne se garde.
        await bd(abonnements.fusionner_stripe, ident, {"ouverture": s.get("ouverture") or s["reservee"]})
        # La clé change après une résiliation : le même achat, rouvert, est un nouvel abonnement.
        cle = hashlib.sha256(json.dumps([ident, achat, s.get("resilies") or [], s.get("refus")]).encode()).hexdigest()[:32]
        if ouverture_en_panne(s, cle):
            raise Refus(409, "Stripe n'a pas dit si l'ouverture demandée pendant sa panne a abouti : reprenez-la aux mêmes conditions et à la "
                             "même échéance, ou attendez demain")
        try:
            ouvert = await creer(ident, branche().abonnement_sur_facture(
                client_stripe, ident, nom, v.vendu["prix"], v.vendu["devise"], v.vendu["rythme"] == "annuel", v.forfait.id,
                echeance, v.mise, f"facturer-{cle}", empreinte))
        except Refus as e:
            if refus_net(e):  # rien n'est ouvert, rien n'est facturé
                await bd(abonnements.fusionner_stripe, ident, {"ouverture": s.get("ouverture")},
                         lambda actuel: actuel.get("reservee") == s["reservee"])
            elif isinstance(e.__cause__, StripeErreur) and e.__cause__.statut >= 500:
                panne = s.get("panne") or {}
                quand = panne["quand"] if panne.get("cle") == cle and time.time() - panne["quand"] < PANNE_S else time.time()
                await bd(abonnements.fusionner_stripe, ident, {"panne": {"cle": cle, "quand": quand}})
            raise
        # Sous une clé déjà servie, Stripe rend sa réponse d'alors : l'abonnement a pu être résilié depuis. Relu, il se dit vivant ou
        # non ; résilié, il rejoint les autres, et la clé suivante en ouvre un vrai.
        ouvert = await chez_stripe(branche().lire_abonnement(ouvert["id"]))
        if ouvert.get("status") not in VIVANTS:
            await bd(delier, abonnements, ident, ouvert["id"], True)
            raise Refus(409, "l'abonnement ouvert par un essai interrompu a été résilié dans Stripe : recommencez pour en ouvrir un nouveau")
        return ouvert

    async def avant_fiche(ident: str, c: dict, changements: dict) -> None:
        """Une fiche changée alors que Stripe facture : ses prochaines factures partent à la bonne adresse. Stripe d'abord ; son
        refus laisse la fiche comme avant."""
        s = await bd(abonnements.stripe, ident)
        if stripe is None or not s.get("abonnement") or s.get("encaissement") != "facture" or not set(changements) & set(FACTURATION):
            return
        fiche = {**await bd(fiche_de, ident), **changements}
        if not fiche.get("responsable_email"):
            raise Refus(409, "l'e-mail du responsable reste : ses factures lui sont envoyées")
        a = (await bd(abonnements.tous)).get(ident)
        contrat = await bd(abonnements.contrat, ident) if a and a.forfait == SUR_CONTRAT else None
        await mettre_au_nom(ident, s, c, fiche, contrat)
        await bd(abonnements.fusionner_stripe, ident, {"courriel": fiche["responsable_email"]})

    @r.post("/clients/{ident}/stripe/resilier")
    async def resilier(ident: str, qui=Depends(identite), corps: dict = Body(...)):
        """Arrête l'encaissement : à la fin de la période déjà facturée, ou tout de suite (sans remboursement)."""
        megga(qui)
        await bd(client_de, qui, ident)
        quand = lire(Resiliation, corps, "résiliation").quand
        async with reservation(ident):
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
        async with reservation(ident):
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
        """Un virement reçu : la facture passe payée chez Stripe ; sa rentrée se compte par l'événement, comme une carte."""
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
        payee = facture_vue(await chez_stripe(branche().noter_payee(facture)), time.time())
        await relire(ident)  # le retard s'efface s'il ne reste rien d'échu
        return {"client": ident, "facture": payee}

    async def verifier_retrait(ident: str) -> None:
        s = await bd(abonnements.stripe, ident)
        if s.get("abonnement") or (s.get("reservee") or 0) > time.time() - RESERVEE_S:
            raise Refus(409, "Stripe encaisse cet abonnement : résiliez-le d'abord")
        if deja_facture(s) or await bd(abonnements.a_paye, ident):
            raise Refus(409, "Stripe a déjà facturé cette entreprise : son abonnement ne se retire pas, il reste « parti ». Pour le corriger, "
                             "changez son forfait ou son contrat")
        if stripe is not None:  # un lien encore ouvert se paierait sans que personne ne le voie
            await chez_stripe(fermer_session(stripe, ident, s.get("session") or {}))

    return SimpleNamespace(regler=regler, avant_fiche=avant_fiche, verifier_retrait=verifier_retrait)
