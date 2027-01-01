"""Les routes de ce que l'accueil propose au client (atelier/propositions.py), montées par atelier/app.py.

  GET   /propositions                           les voix et les outils proposés (tous ; MEGGA voit aussi le réglage complet
                                                et son empreinte)
  PUT   /propositions                           MEGGA : {voix: [{id, nom, description?}], outils: [{id, titre, description,
                                                auth_config, boite, outils}], empreinte?} ; l'empreinte de la lecture d'où part
                                                ce réglage : 409 si les listes ont changé depuis ; sans elle, il les remplace
  POST  /clients/{id}/voix/{voix}/extrait       un extrait de cette voix (audio/mpeg), dit avec le prénom et l'entreprise du
                                                client, dans sa langue ; jamais un texte venu de la requête
  GET   /clients/{id}/outils                    les outils proposés et, pour ce client, ceux qu'il a déjà branchés
  POST  /clients/{id}/outils/{outil}/lien       {retour?} le lien de Composio où le client branche lui-même son compte
  DELETE /clients/{id}/outils/{outil}/compte    son compte débranché : l'agent ne peut plus s'en servir dès maintenant

Le client lui-même ou MEGGA. Les extraits coûtent des caractères d'ElevenLabs : bornés par client et par jour.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time

import httpx
from fastapi import APIRouter, Body, Depends
from fastapi.responses import Response

from noyau import composio
from noyau.config import Voix

from . import accueil, propositions
from .regles import Refus

log = logging.getLogger("megga.atelier")
EXTRAITS_PAR_JOUR = 40
# Le retour après le branchement : une page de MEGGA seulement (la console), jamais une adresse choisie par l'appelant.
RETOUR = re.compile(r"^https://([a-z0-9-]+\.)*megga\.ai(/\S{0,500})?$")


def branchees(comptes: list[dict]) -> set[str]:
    """Les boîtes d'outils de Composio où le client a un compte connecté et actif."""
    return {str(c.get("boite")) for c in comptes if str(c.get("etat") or "").upper() == "ACTIVE" and c.get("boite")}


def complet(p: propositions.Propositions) -> dict:
    """Ce que MEGGA lit en plus : le réglage entier, et l'empreinte à renvoyer avec un changement."""
    return {"reglage": p.model_dump(), "empreinte": p.empreinte()}


def monter(r: APIRouter, *, identite, megga, bd, client_de, versions, reglages, cle_elevenlabs: str | None,
           cle_composio: str | None, transport_elevenlabs=None, transport_composio=None) -> None:
    extraits = propositions.Extraits(cle_elevenlabs, transport_elevenlabs)
    verrou = asyncio.Lock()  # un réglage à la fois : l'empreinte se vérifie sur les listes que l'écriture remplace
    extraits_du_jour: dict[tuple[str, str], int] = {}  # en mémoire : l'atelier est un seul processus

    def composio_cle() -> str:
        if not cle_composio:
            raise Refus(503, "Composio non réglé (COMPOSIO_API_KEY)")
        return cle_composio

    @r.get("/propositions")
    async def lire(qui=Depends(identite)):
        p = await bd(propositions.lire, reglages)
        return {**p.publiques(), **(complet(p) if qui.role == "megga" else {})}

    @r.put("/propositions")
    async def regler(qui=Depends(identite), corps: dict = Body(...)):
        megga(qui)
        lue = corps.pop("empreinte", None)
        p = propositions.valider(corps)
        async with verrou:
            if lue is not None and lue != (await bd(propositions.lire, reglages)).empreinte():
                raise Refus(409, "les voix ou les outils proposés ont changé depuis cette lecture : relisez-les, puis recommencez")
            await bd(reglages.ecrire, propositions.CLE, p.model_dump())
        return {**p.publiques(), **complet(p)}

    @r.post("/clients/{ident}/voix/{voix}/extrait")
    async def extrait(ident: str, voix: str, qui=Depends(identite)):
        await bd(client_de, qui, ident)
        p = await bd(propositions.lire, reglages)
        if p.une_voix(voix) is None:
            raise Refus(404, "voix inconnue : choisir une voix proposée")
        base = (await bd(versions.derniere, ident) or {}).get("config") or {}
        etat = await bd(reglages.lire, accueil.cle(ident)) or {}
        prenom = etat.get("prenom") or base.get("nom_agent") or "Lea"
        texte = propositions.phrase(prenom, base.get("entreprise") or ident, base.get("langue") or "fr")
        entetes = {"Cache-Control": "no-store"}  # le prénom peut changer : jamais rejoué par le navigateur
        if (garde := extraits.garde(voix, texte)) is not None:
            return Response(content=garde, media_type="audio/mpeg", headers=entetes)
        jour = time.strftime("%Y-%m-%d")
        n = extraits_du_jour.get((ident, jour), 0)
        if n >= EXTRAITS_PAR_JOUR:
            raise Refus(429, f"{EXTRAITS_PAR_JOUR} extraits par jour au plus : la suite demain")
        extraits_du_jour[(ident, jour)] = n + 1
        reglage_voix = Voix.model_validate({**(base.get("voix") or {}), "voix": voix, "par_langue": {}})
        audio = await extraits.dire(voix, texte, base.get("langue") or "fr", reglage_voix)
        return Response(content=audio, media_type="audio/mpeg", headers=entetes)

    @r.get("/clients/{ident}/outils")
    async def outils(ident: str, qui=Depends(identite)):
        await bd(client_de, qui, ident)
        p = await bd(propositions.lire, reglages)
        if not p.outils:
            return {"client": ident, "outils": []}
        try:
            boites = branchees(await composio.comptes(composio_cle(), ident, transport=transport_composio))
        except (composio.ComposioErreur, httpx.HTTPError) as e:
            log.warning("Composio injoignable : %s", composio.genre(e))
            raise Refus(502, "Composio injoignable") from e
        return {"client": ident, "outils": [{"id": o.id, "titre": o.titre, "description": o.description,
                                             "branche": o.boite in boites} for o in p.outils]}

    @r.post("/clients/{ident}/outils/{outil}/lien", status_code=201)
    async def lien(ident: str, outil: str, qui=Depends(identite), corps: dict | None = Body(None)):
        """Le lien où le client branche lui-même son compte : seulement pour un outil que MEGGA propose."""
        await bd(client_de, qui, ident)
        p = await bd(propositions.lire, reglages)
        o = p.un_outil(outil)
        if o is None:
            raise Refus(404, "outil inconnu : choisir un outil proposé")
        retour = (corps or {}).get("retour")
        if retour is not None and (not isinstance(retour, str) or not RETOUR.fullmatch(retour)):
            raise Refus(400, "retour : une adresse https de MEGGA")
        try:
            lu = await composio.lien(composio_cle(), ident, o.auth_config, retour, transport=transport_composio)
        except (composio.ComposioErreur, httpx.HTTPError) as e:
            log.warning("Composio injoignable : %s", composio.genre(e))
            raise Refus(502, "Composio injoignable") from e
        return {"client": ident, "outil": o.id, "lien": lu["lien"], "expire": lu.get("expire")}

    @r.delete("/clients/{ident}/outils/{outil}/compte")
    async def debrancher(ident: str, outil: str, qui=Depends(identite)):
        """Débrancher le compte de cet outil. La configuration de l'agent ne change pas : l'outil répond qu'aucun compte n'est
        connecté, jusqu'à ce que le client le reconnecte ou prépare une version sans lui."""
        await bd(client_de, qui, ident)
        o = (await bd(propositions.lire, reglages)).un_outil(outil)
        if o is None:
            raise Refus(404, "outil inconnu : choisir un outil proposé")
        try:
            n = await composio.debrancher(composio_cle(), ident, o.boite, transport=transport_composio)
        except (composio.ComposioErreur, httpx.HTTPError, TimeoutError) as e:
            log.warning("Composio, débranchement en échec : %s", composio.genre(e))
            raise Refus(502, "le compte n'est peut-être pas débranché : relisez, puis recommencez") from e
        return {"client": ident, "outil": o.id, "comptes": n}
