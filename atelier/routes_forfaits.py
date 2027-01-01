"""Les routes des forfaits et des clients payants (MEGGA seulement), montées par atelier/app.py.

  GET    /forfaits                         le catalogue : devise, multiplicateur visé, forfaits ; `proposes`, ceux que les entreprises voient
  PUT    /forfaits                         remplace le catalogue (et `proposes`, s'il est donné) ; un forfait encore pris par un client ne se retire pas
  GET    /abonnements                      les clients payants et leur mois en cours, d'après le relevé chiffré
  PUT    /clients/{id}/abonnement          l'abonnement du client (forfait, rythme, statut, début, seuil de recharge) ; un prix
                                           que Stripe encaisse déjà ne change que confirmé (?prix=, le montant vu), chez Stripe d'abord
  DELETE /clients/{id}/abonnement          retire un abonnement saisi par erreur (un client qui part passe « parti ») ; jamais
                                           un abonnement que Stripe encaisse
  GET    /clients/{id}/offres              les forfaits proposés, dans la devise du client, et sa demande ; MEGGA ou le client
  PUT    /clients/{id}/demande-forfait     {forfait, rythme} le forfait qu'il demande ; rien d'autre ne change
  DELETE /clients/{id}/demande-forfait     il retire sa demande, ou MEGGA l'écarte
  POST   /clients/{id}/recharges           {conversations, prix} une recharge achetée hors Stripe, dans la devise du client

Chaque client a sa devise (atelier/devises.py) : son forfait, ses recharges et ses factures y restent.
"""

from __future__ import annotations

import asyncio
import time
from datetime import datetime, timezone

from fastapi import APIRouter, Body, Depends
from pydantic import ValidationError

from . import regles as regles_atelier
from .forfaits import (CLE, CLE_PROPOSES, SUR_CONTRAT, Abonnement, Abonnements, Catalogue, Recharge, forfait_du_client, lire_catalogue, lire_proposes, prix_du_mois, prix_en,
                       prix_preleve, vue)
from .regles import Refus
from . import depassement as d
from .releves import JOURS_LUS_MAX

# Un mois d'abonnement tient en 31 jours : le relevé et les recharges sont lus sur cette fenêtre.
JOURS_DU_MOIS = 31


def monter(r: APIRouter, *, identite, megga, bd, reglages, abonnements: Abonnements, client_de, rassembler_tout,
           regler_abonnement_paye, verifier_retrait, devises=lambda: {}, figer_devise=lambda ident, devise=None: None,
           figer_devises_des_payeurs=lambda: None, etat_depassement=lambda ident, ligne, client: None, avant_retrait=None) -> None:
    """`devises()` : la devise de chaque client ({client: CHF, EUR ou USD}), celle de sa fiche ou de son pays.
    `figer_devise(ident)` l'écrit dans sa fiche dès qu'il paie ; `figer_devises_des_payeurs()` le fait pour tous les payeurs,
    avant un changement de devise du catalogue. `regler_abonnement_paye` (routes_facturation.regler) : écrit l'abonnement, son
    prix d'abord chez Stripe s'il l'encaisse ; `verifier_retrait(ident)` refuse de retirer celui que Stripe encaisse."""
    assert JOURS_DU_MOIS <= JOURS_LUS_MAX

    def invalide(e: ValidationError, quoi: str) -> Refus:
        return Refus(422, f"{quoi} invalide", regles_atelier.erreurs(e))

    @r.get("/forfaits")
    def forfaits(qui=Depends(identite)):
        megga(qui)
        return {**lire_catalogue(reglages).model_dump(), "proposes": lire_proposes(reglages)}

    @r.put("/forfaits")
    def regler_forfaits(qui=Depends(identite), corps: dict = Body(...)):
        megga(qui)
        proposes = corps.pop("proposes", None)  # absent (une console d'avant) : ce choix ne change pas
        if proposes is not None and not (isinstance(proposes, list) and all(isinstance(x, str) for x in proposes)):
            raise Refus(422, "proposes : une liste d'identifiants de forfaits")
        try:
            c = Catalogue.model_validate(corps)
        except ValidationError as e:
            raise invalide(e, "catalogue") from e
        gardes = {f.id for f in c.forfaits}
        if SUR_CONTRAT in gardes:
            raise Refus(422, f"« {SUR_CONTRAT} » est réservé aux contrats d'entreprise")
        gardes.add(SUR_CONTRAT)  # ses chiffres sont dans le contrat du client, pas au catalogue
        pris = sorted({a.forfait for a in abonnements.tous().values()} - gardes)
        if pris:
            raise Refus(409, "forfait encore pris par un client : " + ", ".join(pris))
        if c.devise != lire_catalogue(reglages).devise:
            figer_devises_des_payeurs()
        reglages.ecrire(CLE, c.model_dump())
        # Un forfait retiré du catalogue sort aussi de cette liste : son identifiant repris plus tard ne se montrerait pas tout seul.
        voulus = lire_proposes(reglages) if proposes is None else proposes
        reglages.ecrire(CLE_PROPOSES, [f.id for f in c.forfaits if f.id in voulus])
        return {**c.model_dump(), "proposes": lire_proposes(reglages)}

    @r.get("/abonnements")
    async def payants(qui=Depends(identite)):
        megga(qui)
        catalogue, tous = await bd(lire_catalogue, reglages), await bd(abonnements.tous)
        recharges = await bd(abonnements.recharges, time.time() - (JOURS_DU_MOIS + 1) * 86400)
        try:
            releve, lisible = await rassembler_tout(JOURS_DU_MOIS), True
        except Refus:  # la porte ne répond pas : les abonnements restent, sans les conversations ni les coûts
            releve, lisible = {}, False
        sortie = vue(catalogue, tous, recharges, releve, datetime.now(timezone.utc).date(), await bd(abonnements.tous_stripe),
                     await bd(devises), await bd(abonnements.contrats))
        # Les forfaits demandés, de la plus ancienne demande à la plus récente, abonnés ou non.
        demandes = sorted(({"client": c, **x} for c, x in (await bd(abonnements.demandes)).items()), key=lambda x: x["quand"])
        sortie["catalogue"] = {**sortie["catalogue"], "proposes": await bd(lire_proposes, reglages)}
        return {**sortie, "releve_lisible": lisible, "demandes": demandes}

    def offres_de(ident: str) -> dict:
        catalogue, a = lire_catalogue(reglages), abonnements.tous().get(ident)
        devise = devises().get(ident) or catalogue.devise
        # Sous contrat, ses prix sont les siens : le catalogue ne s'applique pas.
        proposes = [] if a and a.forfait == SUR_CONTRAT else lire_proposes(reglages)
        forfaits = [f for f in catalogue.forfaits if f.id in proposes and prix_en(f, devise) is not None]
        demande = abonnements.demandes().get(ident)
        if demande:  # même si ce forfait n'est plus proposé : sa demande attend toujours, et il doit pouvoir la retirer
            demande["nom"] = next((f.nom for f in catalogue.forfaits if f.id == demande["forfait"]), demande["forfait"])
        return {"devise": devise, "actuel": {"forfait": a.forfait, "rythme": a.rythme} if a and a.statut != "parti" else None, "demande": demande,
                "forfaits": [{"id": f.id, "nom": f.nom, "conversations": f.conversations,
                              "prix": {"mensuel": prix_du_mois(f, "mensuel", devise), "annuel": prix_du_mois(f, "annuel", devise)}} for f in forfaits]}

    @r.get("/clients/{ident}/offres")
    async def offres(ident: str, qui=Depends(identite)):
        """Ce que le client peut demander : jamais le prix visé, le coût ni la marge de MEGGA."""
        await bd(client_de, qui, ident)
        return await bd(offres_de, ident)

    @r.put("/clients/{ident}/demande-forfait")
    async def demander_forfait(ident: str, qui=Depends(identite), corps: dict = Body(...)):
        await bd(client_de, qui, ident)
        o = await bd(offres_de, ident)
        forfait, rythme = corps.get("forfait"), corps.get("rythme")
        if set(corps) != {"forfait", "rythme"} or rythme not in ("mensuel", "annuel") or not any(f["id"] == forfait for f in o["forfaits"]):
            raise Refus(422, "forfait ou rythme inconnu")
        if not await bd(abonnements.demander, ident, forfait, rythme):
            raise Refus(409, "c'est déjà votre forfait, ou votre contrat")
        return await bd(offres_de, ident)

    @r.delete("/clients/{ident}/demande-forfait")
    async def oublier_demande(ident: str, qui=Depends(identite)):
        await bd(client_de, qui, ident)
        await bd(abonnements.oublier_demande, ident)
        return await bd(offres_de, ident)

    @r.get("/clients/{ident}/abonnement")
    async def mon_abonnement(ident: str, qui=Depends(identite)):
        """L'abonnement d'un client tel qu'il le voit (lot E4.3) : son forfait, son statut, son mois en cours (enveloppe,
        conversations, reste), s'il paie par Stripe ; jamais le revenu, le coût ni la marge de MEGGA. MEGGA ou le client."""
        await bd(client_de, qui, ident)
        tous = await bd(abonnements.tous)
        if ident not in tous:
            raise Refus(404, "aucun abonnement")
        catalogue = await bd(lire_catalogue, reglages)
        recharges = await bd(abonnements.recharges, time.time() - (JOURS_DU_MOIS + 1) * 86400)
        try:  # borné : une porte lente laisse l'écran sans les conversations, jamais sans l'abonnement
            releve, lisible = await asyncio.wait_for(rassembler_tout(JOURS_DU_MOIS), 5), True
        except (Refus, TimeoutError):
            releve, lisible = {}, False
        s = await bd(abonnements.stripe, ident)
        devise = (await bd(devises)).get(ident) or catalogue.devise
        a, contrat = tous[ident], await bd(abonnements.contrat, ident)
        ligne = vue(catalogue, {ident: a}, recharges, releve, datetime.now(timezone.utc).date(),
                    {ident: s}, {ident: devise}, {ident: contrat} if contrat else {})["clients"][0]
        f = forfait_du_client(catalogue, a, contrat)
        affiche, preleve = prix_du_mois(f, a.rythme, devise) if f else None, prix_preleve(s, devise)
        sur_facture = a.forfait == SUR_CONTRAT and contrat is not None and contrat.paiement == "facture"
        garde = d.garde(s.get("usage") or {}, ligne["mois"]["debut"], f.conversations if f else 0)
        return {"client": ident, "forfait": f.nom if f else None, "rythme": a.rythme, "statut": a.statut,
                # Ce qu'il paie vraiment, même si le prix du catalogue a changé depuis.
                "prix_du_mois": affiche if preleve is None else preleve, "devise": devise,
                "mois": ligne["mois"], "enveloppe": ligne["enveloppe"] + garde, "consommees": ligne["consommees"] if lisible else None,
                "reste": ligne["reste"] + garde if lisible else None, "recharges": ligne["recharges"]["nombre"],
                "recharges_conversations": ligne["recharges"]["conversations"],
                "stripe": {k: ligne["stripe"][k] for k in ("relie", "encaissement", "fin_prevue")},
                "retard_depuis": ligne["retard_depuis"],
                # Son choix une fois ses conversations épuisées, et ce que le mois lui coûte déjà (atelier/depassement.py).
                "depassement": await bd(etat_depassement, ident, ligne,
                                        next((c for c in releve.get("clients") or [] if c["id"] == ident), None)),
                # Payer par carte : pas encore d'abonnement Stripe, en essai ou parti, un forfait connu ; gérer : déjà client de Stripe.
                "peut_payer": affiche is not None and not s.get("abonnement") and a.statut in ("essai", "parti") and not sur_facture,
                "peut_gerer": bool(s.get("client")) and (bool(s.get("abonnement")) or a.statut == "parti")}

    @r.put("/clients/{ident}/abonnement")
    async def regler_abonnement(ident: str, qui=Depends(identite), corps: dict = Body(...), prix: float | None = None):
        """`prix` : le montant de la période que l'écran a montré, quand Stripe encaisse déjà et que ce montant change."""
        megga(qui)
        c = await bd(client_de, qui, ident)
        try:
            a = Abonnement.model_validate(corps)
        except ValidationError as e:
            raise invalide(e, "abonnement") from e
        contrat = await bd(abonnements.contrat, ident)
        if forfait_du_client(await bd(lire_catalogue, reglages), a, contrat) is None:
            raise Refus(422, "aucun contrat pour cette entreprise" if a.forfait == SUR_CONTRAT else f"forfait inconnu : {a.forfait}")
        await bd(figer_devise, ident)
        await regler_abonnement_paye(ident, c, a, prix)
        return {"client": ident, **(await bd(abonnements.tous)).get(ident, a).model_dump()}

    @r.delete("/clients/{ident}/abonnement")
    async def retirer_abonnement(ident: str, qui=Depends(identite)):
        megga(qui)
        await bd(client_de, qui, ident)
        # Retiré ici, Stripe continuerait de l'encaisser sans que personne ne le voie.
        await verifier_retrait(ident)
        if avant_retrait is not None:
            await avant_retrait(ident)
        if not await bd(abonnements.retirer, ident):
            raise Refus(404, "aucun abonnement")
        return {"client": ident, "retire": True}

    @r.post("/clients/{ident}/recharges", status_code=201)
    def recharger(ident: str, qui=Depends(identite), corps: dict = Body(...)):
        megga(qui)
        client_de(qui, ident)
        if ident not in abonnements.tous():
            raise Refus(409, "aucun abonnement : une recharge s'ajoute à un forfait")
        try:
            p = Recharge.model_validate(corps)
        except ValidationError as e:
            raise invalide(e, "recharge") from e
        return abonnements.recharger(ident, p.conversations, p.prix, "manuel", devise=devises().get(ident) or lire_catalogue(reglages).devise)
