"""Les routes des forfaits et des clients payants (MEGGA seulement), montées par atelier/app.py.

  GET    /forfaits                         le catalogue : devise, multiplicateur visé, forfaits
  PUT    /forfaits                         remplace le catalogue ; un forfait encore pris par un client ne se retire pas
  GET    /abonnements                      les clients payants et leur mois en cours, d'après le relevé chiffré
  PUT    /clients/{id}/abonnement          l'abonnement du client (forfait, rythme, statut, début, seuil de recharge)
  DELETE /clients/{id}/abonnement          retire un abonnement saisi par erreur (un client qui part passe « parti »)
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
from .forfaits import CLE, Abonnement, Abonnements, Catalogue, Recharge, lire_catalogue, prix_du_mois, vue
from .regles import Refus
from .releves import JOURS_LUS_MAX

# Un mois d'abonnement tient en 31 jours : le relevé et les recharges sont lus sur cette fenêtre.
JOURS_DU_MOIS = 31


def monter(r: APIRouter, *, identite, megga, bd, reglages, abonnements: Abonnements, client_de, rassembler_tout,
           devises=lambda: {}, figer_devise=lambda ident, devise=None: None, figer_devises_des_payeurs=lambda: None) -> None:
    """`devises()` : la devise de chaque client ({client: CHF, EUR ou USD}), celle de sa fiche ou de son pays.
    `figer_devise(ident)` l'écrit dans sa fiche dès qu'il paie ; `figer_devises_des_payeurs()` le fait pour tous les payeurs,
    avant un changement de devise du catalogue."""
    assert JOURS_DU_MOIS <= JOURS_LUS_MAX

    def invalide(e: ValidationError, quoi: str) -> Refus:
        return Refus(422, f"{quoi} invalide", regles_atelier.erreurs(e))

    @r.get("/forfaits")
    def forfaits(qui=Depends(identite)):
        megga(qui)
        return lire_catalogue(reglages).model_dump()

    @r.put("/forfaits")
    def regler_forfaits(qui=Depends(identite), corps: dict = Body(...)):
        megga(qui)
        try:
            c = Catalogue.model_validate(corps)
        except ValidationError as e:
            raise invalide(e, "catalogue") from e
        gardes = {f.id for f in c.forfaits}
        pris = sorted({a.forfait for a in abonnements.tous().values()} - gardes)
        if pris:
            raise Refus(409, "forfait encore pris par un client : " + ", ".join(pris))
        if c.devise != lire_catalogue(reglages).devise:
            figer_devises_des_payeurs()
        reglages.ecrire(CLE, c.model_dump())
        return c.model_dump()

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
                     await bd(devises))
        return {**sortie, "releve_lisible": lisible}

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
        ligne = vue(catalogue, {ident: tous[ident]}, recharges, releve, datetime.now(timezone.utc).date(),
                    {ident: s}, {ident: devise})["clients"][0]
        a = tous[ident]
        f = next((x for x in catalogue.forfaits if x.id == a.forfait), None)
        return {"client": ident, "forfait": f.nom if f else None, "rythme": a.rythme, "statut": a.statut,
                "prix_du_mois": prix_du_mois(f, a.rythme, devise) if f else None, "devise": devise,
                "mois": ligne["mois"], "enveloppe": ligne["enveloppe"], "consommees": ligne["consommees"] if lisible else None,
                "reste": ligne["reste"] if lisible else None, "recharges": ligne["recharges"]["nombre"],
                "stripe": {"relie": ligne["stripe"]["relie"]},
                # Payer par carte : pas encore d'abonnement Stripe, en essai ou parti, un forfait connu ; gérer : déjà client de Stripe.
                "peut_payer": f is not None and prix_du_mois(f, a.rythme, devise) is not None and not s.get("abonnement")
                and a.statut in ("essai", "parti"),
                "peut_gerer": bool(s.get("client")) and (bool(s.get("abonnement")) or a.statut == "parti")}

    @r.put("/clients/{ident}/abonnement")
    def regler_abonnement(ident: str, qui=Depends(identite), corps: dict = Body(...)):
        megga(qui)
        client_de(qui, ident)
        try:
            a = Abonnement.model_validate(corps)
        except ValidationError as e:
            raise invalide(e, "abonnement") from e
        if a.forfait not in {f.id for f in lire_catalogue(reglages).forfaits}:
            raise Refus(422, f"forfait inconnu : {a.forfait}")
        figer_devise(ident)
        abonnements.regler(ident, a)
        return {"client": ident, **a.model_dump()}

    @r.delete("/clients/{ident}/abonnement")
    def retirer_abonnement(ident: str, qui=Depends(identite)):
        megga(qui)
        client_de(qui, ident)
        if not abonnements.retirer(ident):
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
