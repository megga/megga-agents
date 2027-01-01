"""Les routes de l'agent d'accueil des entreprises (atelier/accueil.py), montées par atelier/app.py.

  GET   /clients/{id}/accueil       ce que l'agent d'accueil a noté : notes, modèle, prénom, dernier brouillon, et la
                                    présentation qu'il en tire (la console les montre en cartes et dans « Réglages »)
  POST  /clients/{id}/accueil       un tour de la conversation, en AG-UI (RunAgentInput) : la réponse au fil de l'eau
  PUT   /clients/{id}/accueil/reglages  {sujet, texte} ou {prenom} : corriger d'un geste ce qui est noté (lot E4.2) ;
                                    un texte vide efface la note ; mêmes règles que les outils de l'agent
  POST  /clients/{id}/accueil/preparer  le brouillon tiré de ce qui est noté, comme preparer_agent (lot E4.2)

MEGGA ou le client lui-même. Un tour coûte des jetons de modèle comme un essai : borné par client et par jour.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
import uuid
from collections import defaultdict

from fastapi import APIRouter, Body, Depends
from fastapi.responses import StreamingResponse
from pydantic import ValidationError


import asyncio

import httpx

from noyau import composio

from . import accueil, gabarits, propositions, regles, routes_propositions
from .regles import Refus

log = logging.getLogger("megga.atelier")
TOURS_PAR_JOUR = 200
PREPARATIONS_PAR_JOUR = 50  # depuis les Réglages : chacune lit Composio (la clé de MEGGA) et écrit une version
COMPOSIO_DELAI = 8.0  # secondes pour lire les comptes branchés, au début d'un tour
MODELE = "claude-sonnet-5-5"
MESSAGE_MAX = 4000  # comme l'essai
CORPS_MAX = 5_000_000  # ce que la console envoie d'un tour : tout l'historique AG-UI, résultats d'outils compris ;
# seul le dernier message sert (texte_du_tour), la borne ne fait qu'écarter l'abus
# Ni tiret long ni point médian dans ce qui part, caractère par caractère : le flux arrive en morceaux.
ARTEFACTS = str.maketrans({"\u2014": ",", "\u2013": "-", "\u00b7": ","})


def texte_du_tour(corps: dict) -> str:
    """Le seul texte que l'agent d'accueil reçoit : celui du dernier message de la personne. Pas d'image, de document ni
    d'adresse (Agno irait les chercher lui-même, depuis l'atelier), ni outils, contexte ou état venus de la console :
    l'historique, lui, est dans la session d'Agno."""
    messages = corps.get("messages") if isinstance(corps.get("messages"), list) else []
    dernier = next((m for m in reversed(messages) if isinstance(m, dict) and m.get("role") == "user"), None)
    contenu = (dernier or {}).get("content")
    if isinstance(contenu, list):  # des parties : seulement le texte
        contenu = "\n".join(p.get("text", "") for p in contenu if isinstance(p, dict) and p.get("type") == "text")
    if not isinstance(contenu, str) or not contenu.strip() or len(contenu) > MESSAGE_MAX:
        raise Refus(400, f"message : un texte de 1 à {MESSAGE_MAX} caractères")
    return contenu


def monter(r: APIRouter, *, identite, bd, client_de, versions, reglages, zone_en_service, cles: dict, db_agno,
           principal=None, cle_composio: str | None = None, transport_composio=None, refus_client=None,
           voix_gardee=None) -> None:
    tours_du_jour: dict[tuple[str, str], int] = {}  # en mémoire : l'atelier est un seul processus
    preparations_du_jour: dict[tuple[str, str], int] = {}
    verrous: dict[str, threading.Lock] = defaultdict(threading.Lock)  # l'état d'un client : une écriture à la fois

    def etat_de(ident: str) -> dict:
        return accueil.lu(reglages.lire(accueil.cle(ident)))

    async def branchees_de(ident: str, offre: propositions.Propositions) -> frozenset[str] | None:
        """Les boîtes de Composio où ce client a branché un compte, lues au début du tour ; rien si l'offre n'a pas
        d'outil ; None si Composio n'est pas réglé ou ne répond pas à temps (la préparation est alors refusée plutôt que de retirer à
        l'agent des outils qu'il a)."""
        if not offre.outils:
            return frozenset()
        if not cle_composio:
            log.warning("Composio non réglé (COMPOSIO_API_KEY) : comptes branchés illisibles")
            return None
        try:
            lus = await asyncio.wait_for(composio.comptes(cle_composio, ident, transport=transport_composio), COMPOSIO_DELAI)
            return frozenset(routes_propositions.branchees(lus))
        except (composio.ComposioErreur, httpx.HTTPError, TimeoutError) as e:
            log.warning("Composio injoignable pour l'accueil de %s : %s", ident, composio.genre(e))
            return None

    def preparer(qui, ident: str, etat: dict, offre: propositions.Propositions | None = None,
                 branchees: frozenset[str] | None = frozenset()) -> dict:
        """Le brouillon tiré de l'état : une nouvelle version, d'après la dernière, aux règles de POST /gabarit."""
        base = versions.derniere(ident)
        if base is None:
            raise Refus(404, "aucune version de base")
        if base["config"].get("zone") not in regles.ZONES_PORTE:
            raise Refus(409, "l'accueil prépare seulement les agents servis par Cloudflare (Europe, États-Unis) pour l'instant")
        offre = offre or propositions.Propositions()
        if branchees is None and (etat.get("outils") or base.get("accueil")):
            raise Refus(503, "les comptes branchés ne répondent pas pour l'instant : réessayez dans un instant")
        # Sans nouveau choix, la voix ne change pas : celle de la base ; pour un client, celle que sa mise en service acceptera.
        voix = (voix_gardee(ident, base["config"]) if voix_gardee and qui.role == "client"
                else propositions.voix_de(base["config"]))
        ch, ajoutes = accueil.changements(etat, base["config"], qui.role, offre, branchees, base.get("accueil"), {"voix": voix})
        conf = regles.valider(regles.fusionner(base["config"], ch))
        regles.verifier_zone(conf, zone_en_service(ident))
        # Qui le met en service (le client lui-même, ou MEGGA quand la version change un réglage de MEGGA) : calculé avant
        # d'écrire la version, qui porte avec elle les outils que l'accueil y ajoute (atelier/versions.py).
        raison = refus_client(ident, conf.model_dump(mode="json"), versions.courante(ident)) if refus_client else None
        v = versions.ajouter(conf, qui.role, base["version"], accueil=ajoutes)
        branches, a_brancher = accueil.outils_choisis(etat, offre, branchees)
        return {"version": v["version"], "manques": regles.manques(conf), "outils_branches": branches, "a_brancher": a_brancher,
                "mise_en_service": "megga" if raison else "client"}

    def regler(ident: str, corps: dict) -> dict:
        """Une note corrigée (ou effacée par un texte vide), ou le prénom, aux règles de noter et nommer_agent."""
        if not isinstance(corps, dict) or set(corps) not in ({"sujet", "texte"}, {"prenom"}):
            raise Refus(400, "{sujet, texte} ou {prenom}")
        with verrous[ident]:
            etat = etat_de(ident)
            if "prenom" in corps:
                p = " ".join(corps["prenom"].split()) if isinstance(corps["prenom"], str) else ""
                if not accueil.PRENOM.fullmatch(p) or re.search(r"[\u2014\u2013\u00b7]", p):
                    raise Refus(400, "un prénom de 1 à 40 lettres")
                etat["prenom"] = p
            else:
                sujet, texte = corps["sujet"], corps["texte"]
                if sujet not in accueil.SUJETS and sujet != accueil.TON:
                    raise Refus(400, "sujet : " + ", ".join([*accueil.SUJETS, accueil.TON]))
                if isinstance(texte, str) and not texte.strip():
                    etat["notes"].pop(sujet, None)
                else:
                    etat["notes"][sujet] = accueil.note_propre(sujet, texte)
            reglages.ecrire(accueil.cle(ident), etat)
        return etat

    @r.put("/clients/{ident}/accueil/reglages")
    async def corriger(ident: str, qui=Depends(identite), corps: dict = Body(...)):
        await bd(client_de, qui, ident)
        etat = await bd(regler, ident, corps)
        return {**etat, "presentation": accueil.presentation(etat["notes"])}

    @r.post("/clients/{ident}/accueil/preparer")
    async def preparer_depuis_notes(ident: str, qui=Depends(identite)):
        """Le brouillon de ce qui est noté, par le même outil que l'agent d'accueil (ses manques, ses règles, ses verrous)."""
        await bd(client_de, qui, ident)
        jour = time.strftime("%Y-%m-%d")
        n = preparations_du_jour.get((ident, jour), 0)
        if n >= PREPARATIONS_PAR_JOUR:
            raise Refus(429, f"{PREPARATIONS_PAR_JOUR} préparations par jour au plus : la suite demain")
        preparations_du_jour[(ident, jour)] = n + 1
        zone = await bd(zone_en_service, ident) or ((await bd(versions.derniere, ident) or {}).get("config") or {}).get("zone")
        offre = await bd(propositions.lire, reglages)
        branchees = await branchees_de(ident, offre)
        outils = accueil.outils(lambda: etat_de(ident), lambda e: reglages.ecrire(accueil.cle(ident), e), zone,
                                lambda e: preparer(qui, ident, e, offre, branchees), verrous[ident], offre, branchees)
        preparer_agent = next(o for o in outils if o.__name__ == "preparer_agent")
        r = json.loads(await bd(preparer_agent))
        if "erreur" in r:
            # Un manque se corrige à l'écran (409) ; le reste (une panne, des comptes injoignables) n'est pas de son fait.
            panne = r["erreur"].startswith(("un souci technique", "les comptes branchés ne répondent pas"))
            raise Refus(503 if panne else 409, r["erreur"])
        return r

    @r.get("/clients/{ident}/accueil")
    async def lire(ident: str, qui=Depends(identite)):
        await bd(client_de, qui, ident)
        etat = await bd(etat_de, ident)
        # Les noms de ce que l'accueil a choisi (lot E4, Réglages) : le modèle, la voix et les outils, tels que le client les a vus.
        offre = await bd(propositions.lire, reglages)
        voix = offre.une_voix(etat.get("voix") or "")
        noms = {"modele": gabarits.MODELES[etat["modele"]]["titre"] if etat.get("modele") in gabarits.MODELES else None,
                "voix": voix.nom if voix else None,
                "outils": [o.titre for i in etat.get("outils") or [] if (o := offre.un_outil(i)) is not None]}
        return {**etat, "presentation": accueil.presentation(etat["notes"]), "noms": noms}

    @r.post("/clients/{ident}/accueil")
    async def tour(ident: str, qui=Depends(identite), corps: dict = Body(...)):
        from ag_ui.core import EventType, RunAgentInput, RunErrorEvent, UserMessage
        from ag_ui.encoder import EventEncoder
        from agno.agent import Agent
        from agno.os.interfaces.agui.router import run_entity

        from noyau.agent import CONTEXTE_DU_TOUR, crochet_contexte, modele

        c = await bd(client_de, qui, ident)
        if len(json.dumps(corps, ensure_ascii=False)) > CORPS_MAX:
            raise Refus(413, "un tour trop long")
        try:
            recu = RunAgentInput.model_validate(corps)
        except ValidationError as e:
            raise Refus(400, "un tour AG-UI (RunAgentInput) est attendu") from e
        texte = texte_du_tour(corps)
        # La personne corrige aussi ses notes à l'écran (Réglages) : l'agent part de celles d'aujourd'hui. Comme le Contexte du
        # tour de l'agent des clients (noyau/agent.py) : après le texte, marqué pour le cache, puis retiré de l'historique
        # (crochet_contexte) ; les consignes restent fixes.
        notes = (await bd(etat_de, ident))["notes"]
        avec_notes = (f"{texte}{CONTEXTE_DU_TOUR}Current notes, which the person can also edit on screen; start from them"
                      f" when you call `noter`: {json.dumps(notes, ensure_ascii=False)}" if notes else texte)
        jour = time.strftime("%Y-%m-%d")
        n = tours_du_jour.get((ident, jour), 0)
        if n >= TOURS_PAR_JOUR:
            raise Refus(429, f"{TOURS_PAR_JOUR} messages par jour au plus avec l'accueil : la suite demain")
        tours_du_jour[(ident, jour)] = n + 1
        zone = await bd(zone_en_service, ident) or ((await bd(versions.derniere, ident) or {}).get("config") or {}).get("zone")
        offre = await bd(propositions.lire, reglages)
        branchees = await branchees_de(ident, offre)
        outils = accueil.outils(lambda: etat_de(ident), lambda e: reglages.ecrire(accueil.cle(ident), e), zone,
                                lambda e: preparer(qui, ident, e, offre, branchees), verrous[ident], offre, branchees)
        entreprise = c.get("description") or ident
        # Le fil d'un client ne peut jamais être celui d'un autre : son identifiant le préfixe, quoi qu'envoie la console.
        # Rien d'autre que le texte ne passe (texte_du_tour).
        entree = RunAgentInput(thread_id=f"{ident}:{recu.thread_id}"[:200], run_id=recu.run_id, state=None, tools=[],
                               context=[], forwarded_props={},
                               messages=[UserMessage(id=uuid.uuid4().hex, role="user", content=avec_notes)])
        if principal is None:
            m = modele(MODELE, cles, cache=True)
            # Un outil à la fois : deux outils du même pas partent ensemble, et la préparation pourrait passer avant une
            # note (relecture du 21.11.2026). Claude n'en demande alors qu'un par réponse.
            m.request_params = {**(getattr(m, "request_params", None) or {}),
                                "tool_choice": {"type": "auto", "disable_parallel_tool_use": True}}
        agent = Agent(
            name="Accueil MEGGA",
            model=principal if principal is not None else m,
            instructions=[*accueil.CONSIGNES, f"The business is called {entreprise}."],
            tools=outils,
            db=db_agno,
            add_history_to_context=True,
            num_history_runs=30,
            markdown=False,
            telemetry=False,
            post_hooks=[crochet_contexte],
        )
        encodeur = EventEncoder()

        async def flux():
            async for evenement in run_entity(agent, entree, user_id=f"accueil:{ident}"):
                if evenement.type == EventType.RAW:  # les détails d'Agno (modèle, identifiants) restent côté MEGGA
                    continue
                if evenement.type == EventType.RUN_ERROR:  # l'erreur technique reste dans le journal de l'atelier
                    log.warning("accueil de %s en échec : %s", ident, str(evenement.message)[:300])
                    evenement = RunErrorEvent(message="Un souci est survenu. Réessayez dans un instant.")
                if evenement.type == EventType.TEXT_MESSAGE_CONTENT:
                    evenement = evenement.model_copy(update={"delta": evenement.delta.translate(ARTEFACTS)})
                yield encodeur.encode(evenement)

        return StreamingResponse(flux(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})

