"""Les routes du parrainage des entreprises (27.11.2026, docs/parrainage.md), montées par atelier/app.py.

  GET  /clients/{id}/parrainage          MEGGA ou le client : son code, un message prêt à envoyer, les montants, ses nombres,
                                         son parrain (son état seulement), s'il peut encore saisir un code
  POST /clients/{id}/parrainage/code     MEGGA ou le client : un nouveau code, l'ancien cesse de valoir
  PUT  /clients/{id}/parrain             MEGGA ou le client : {code} le rattacher à un parrain, avant tout paiement
  GET  /parrainages                      MEGGA : le réglage, les totaux, tous les parrainages
  PUT  /parrainage                       MEGGA : le réglage (actif, conversations du parrain et du filleul, plafond annuel)
  POST /parrainages/{filleul}/refuser    MEGGA : refuser un parrainage encore inscrit
  PUT  /parrainage/codes/{client}        MEGGA : {suspendu} suspendre ou rétablir le code d'un client

La récompense part de Stripe (atelier/routes_stripe.py), au premier abonnement payé du filleul.
"""

from __future__ import annotations

from fastapi import APIRouter, Body, Depends
from pydantic import ValidationError

from . import regles as regles_atelier
from .parrainage import Parrainages, envoyer_apres_recopie
from .regles import Refus


def monter(r: APIRouter, *, identite, megga, bd, client_de, parrainages: Parrainages, porte) -> None:

    @r.get("/clients/{ident}/parrainage")
    async def mon_parrainage(ident: str, qui=Depends(identite)):
        await bd(client_de, qui, ident)  # un client : le sien seulement
        return await bd(parrainages.vue_client, ident)

    @r.post("/clients/{ident}/parrainage/code")
    async def changer_code(ident: str, qui=Depends(identite)):
        await bd(client_de, qui, ident)
        await bd(parrainages.changer_code, ident)
        return await bd(parrainages.vue_client, ident)

    @r.put("/clients/{ident}/parrain")
    async def saisir_parrain(ident: str, qui=Depends(identite), corps: dict = Body(...)):
        await bd(client_de, qui, ident)
        fait = await bd(parrainages.rattacher, ident, corps.get("code"))
        await envoyer_apres_recopie(porte, fait["a_prevenir"])
        return await bd(parrainages.vue_client, ident)

    @r.get("/parrainages")
    async def tous(qui=Depends(identite)):
        megga(qui)
        return await bd(parrainages.vue_megga)

    @r.put("/parrainage")
    def regler(qui=Depends(identite), corps: dict = Body(...)):
        megga(qui)
        try:
            return parrainages.regler(corps).model_dump()
        except ValidationError as e:
            raise Refus(422, "réglage du parrainage invalide", regles_atelier.erreurs(e)) from e

    @r.post("/parrainages/{filleul}/refuser")
    def refuser(filleul: str, qui=Depends(identite)):
        megga(qui)
        return parrainages.refuser(filleul)

    @r.put("/parrainage/codes/{client}")
    def suspendre(client: str, qui=Depends(identite), corps: dict = Body(...)):
        megga(qui)
        client_de(qui, client)
        suspendu = corps.get("suspendu")
        if not isinstance(suspendu, bool):
            raise Refus(400, "suspendu : true ou false")
        return parrainages.suspendre(client, suspendu)
