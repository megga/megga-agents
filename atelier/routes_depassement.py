"""Le dépassement des conversations du mois (atelier/depassement.py), monté par atelier/app.py.

  GET /depassement, PUT /depassement   MEGGA : la marge et les taux de change
  PUT /clients/{id}/depassement        {choix: "usage" | "arret"} MEGGA, ou l'entreprise depuis son espace

Le reste se fait au passage de la porte, toutes les 5 minutes (POST /recharges/evaluer, routes_stripe) : `passage`.
"""

from __future__ import annotations

import logging
import time
from datetime import date, datetime, timezone
from types import SimpleNamespace

import httpx
from fastapi import APIRouter, Body, Depends
from pydantic import ValidationError

from . import depassement as d
from . import regles
from .forfaits import Abonnements, _epoch, forfait_du_client, lire_catalogue, vue
from .porte import PorteErreur
from .regles import Refus
from .releves import JOURS_LUS_MAX
from .stripe import Stripe, StripeErreur
from .suivi_stripe import envoyer_ou_retenir

log = logging.getLogger("megga.atelier")
JOURS_DU_MOIS = 31
ECHEANCE_J = 30  # l'échéance d'une facture envoyée quand le contrat n'en dit pas


def monter(r: APIRouter, *, identite, megga, bd, reglages, abonnements: Abonnements, client_de, rassembler_tout, versions,
           lire_tarifs, porte, stripe: Stripe | None, geste_client, devises=lambda: {}) -> SimpleNamespace:
    """Rend `passage` (le travail périodique), `etat_client` (ce que l'entreprise voit) et `exiger_choix` (avant de payer)."""

    @r.get("/depassement")
    def lire(qui=Depends(identite)):
        megga(qui)
        return {**d.lire_reglage(reglages).model_dump(), "devise_tarifs": lire_tarifs().devise}

    @r.put("/depassement")
    def regler(qui=Depends(identite), corps: dict = Body(...)):
        megga(qui)
        try:
            x = d.Reglage.model_validate(corps)
        except ValidationError as e:
            raise Refus(422, "réglage du dépassement invalide", regles.erreurs(e)) from e
        if x.devise_couts != lire_tarifs().devise:
            raise Refus(409, f"les taux partent de la devise des tarifs : {lire_tarifs().devise}")
        reglages.ecrire(d.CLE, x.model_dump())
        return {**x.model_dump(), "devise_tarifs": x.devise_couts}

    def indisponible(ident: str) -> str | None:
        """Pourquoi le choix ne se propose pas à cette entreprise ; None : il se propose."""
        a = abonnements.tous().get(ident)
        if a is None:
            return "aucun abonnement"
        if stripe is None or porte is None:
            return "Stripe ou la porte ne sont pas branchés"
        f = forfait_du_client(lire_catalogue(reglages), a, abonnements.contrat(ident))
        if f is None or f.conversations <= 0:
            return "le forfait n'a pas de conversations comprises"
        v = versions.en_service(ident)
        conf = (v or {}).get("config") or {}
        if conf.get("zone") not in regles.ZONES_PORTE:
            return "l'agent n'est pas en service chez MEGGA"
        modele, tarifs = str((conf.get("modeles") or {}).get("principal") or ""), lire_tarifs()
        if not modele.startswith(d.GOOGLE):
            return "l'agent ne tourne pas sur un modèle de Google"
        if modele not in tarifs.modeles:
            return "le modèle de l'agent n'a pas de tarif"
        devise = devises().get(ident) or lire_catalogue(reglages).devise
        x = d.lire_reglage(reglages)
        if x.marge is None:
            return "la marge du paiement à l'usage n'est pas réglée"
        if d.taux_vers(x, tarifs.devise, devise) is None:
            return f"aucun taux de change de {tarifs.devise} vers {devise}"
        return None

    @r.put("/clients/{ident}/depassement")
    async def choisir(ident: str, qui=Depends(identite), corps: dict = Body(...)):
        await bd(client_de, qui, ident)  # un client : le sien seulement
        geste_client(qui)
        try:
            choix = d.Choix.model_validate(corps).choix
        except ValidationError as e:
            raise Refus(422, "choix invalide", regles.erreurs(e)) from e
        if raison := await bd(indisponible, ident):
            raise Refus(409, f"choix indisponible : {raison}" if qui.role == "megga" else "ce choix n'est pas proposé pour votre agent")
        ecrit = await bd(abonnements.fusionner_stripe, ident, lambda actuel: {
            "usage": {**(actuel.get("usage") or {}), "choix": choix, "quand": int(time.time()), "par": qui.role}})
        if ecrit is None:
            raise Refus(404, "aucun abonnement")
        if choix == "usage" and ecrit.get("suspendu"):  # l'agent reprend tout de suite ; sinon, au passage suivant
            await taire(ident, False)
        return {"client": ident, "choix": choix}

    async def taire(ident: str, oui: bool) -> bool:
        """L'agent cesse de répondre aux visiteurs, ou reprend ; noté seulement une fois la porte d'accord."""
        try:
            await porte.enveloppe(ident, oui)
        except PorteErreur as e:
            log.warning("agent de %s non %s, à reprendre : porte %s", ident, "suspendu" if oui else "repris", e.statut)
            return False
        await bd(abonnements.fusionner_stripe, ident, {"suspendu": oui})
        return True

    def exiger_choix(ident: str) -> None:
        """L'entreprise choisit avant de payer, quand le choix se propose."""
        if not (abonnements.stripe(ident).get("usage") or {}).get("choix") and indisponible(ident) is None:
            raise Refus(409, "choisissez d'abord ce qui se passe quand vos conversations du mois sont épuisées")

    def etat_client(ident: str, ligne: dict, client: dict | None) -> dict:
        """Ce que l'entreprise voit : son choix, s'il se propose, et ce que le mois en cours lui coûte
        déjà. Jamais la marge ni le coût : MEGGA seule les voit."""
        s, x, tarifs = abonnements.stripe(ident), d.lire_reglage(reglages), lire_tarifs()
        u, nombre, montant = s.get("usage") or {}, None, None
        taux = d.taux_vers(x, tarifs.devise, ligne["devise"])
        if client is not None and u.get("mois") == ligne["mois"]["debut"]:
            nombre, cout, sans_tarif = d.cout_des_rangs(client, u["mois"], u["fin"], ligne["enveloppe"], d.tranches_de(u), tarifs)
            montant = d.montant_du(cout, taux, x.marge) if taux is not None and x.marge is not None and not sans_tarif else None
        return {"choix": u.get("choix"), "disponible": indisponible(ident) is None, "suspendu": bool(s.get("suspendu")),
                "conversations": nombre, "montant": montant}

    async def clore(ident: str, u: dict, a, s: dict, client: dict, devise: str) -> dict | None:
        """Un mois fini : ce qu'il doit, posé avec l'ouverture du suivant dans la même écriture, pour n'être facturé qu'une fois.
        None : rien à facturer. Un tarif ou un taux qui manque garde le mois ouvert, et le dit."""
        x, tarifs = await bd(d.lire_reglage, reglages), await bd(lire_tarifs)
        debut, fin = _epoch(date.fromisoformat(u["mois"])), _epoch(date.fromisoformat(u["fin"]))
        achats = sum(q["conversations"] for q in await bd(abonnements.recharges, debut) if q["client"] == ident and q["quand"] < fin)
        nombre, cout, sans_tarif = d.cout_des_rangs(client, u["mois"], u["fin"], (u.get("conversations") or 0) + achats,
                                                    d.tranches_de(u), tarifs)
        taux = d.taux_vers(x, tarifs.devise, devise)
        meme = lambda actuel: actuel.get("usage") == s.get("usage") and not actuel.get("usage_a_facturer")  # noqa: E731
        if nombre and (sans_tarif or taux is None or x.marge is None or u.get("conversations") is None):
            attente = f"tarif manquant : {', '.join(sans_tarif)}" if sans_tarif else (
                f"taux manquant : {tarifs.devise} vers {devise}" if taux is None else
                "marge non réglée" if x.marge is None else "conversations comprises inconnues")
            if u.get("attente") != attente:
                log.warning("dépassement de %s, mois du %s, à facturer plus tard : %s", ident, u["mois"], attente)
                await bd(abonnements.fusionner_stripe, ident, {"usage": {**u, "attente": attente}}, meme)
            return None
        du = d.montant_du(cout, taux, x.marge) if nombre else 0
        facture = None
        if du >= d.MINIMUM:
            sur_carte = s.get("abonnement") and s["abonnement"] == u.get("abonnement") and s.get("encaissement") != "facture"
            facture = {"cle": f"usage-{ident}-{u['mois']}", "mois": u["mois"], "fin": u["fin"], "montant": du, "devise": devise,
                       "conversations": nombre, "abonnement": u.get("abonnement"),
                       # Résilié depuis, ou payé sur facture : envoyée, jamais une carte prélevée après une résiliation.
                       "echeance_jours": None if sur_carte else s.get("echeance_jours") or ECHEANCE_J}
        elif du > 0:
            log.info("dépassement de %s, mois du %s : %.2f %s, sous le minimum de Stripe, non facturé", ident, u["mois"], du, devise)
        pose = await bd(abonnements.fusionner_stripe, ident, {"usage": d.rouvrir(u, a), **({"usage_a_facturer": facture} if facture else {})}, meme)
        return facture if pose is not None else None

    async def facturer(ident: str, f: dict) -> str:
        """La facture d'un mois clos, émise puis réglée ou envoyée. Elle reste « à facturer » tant que Stripe n'a pas dit qu'elle
        existe ; cherchée par sa clé avant d'être créée, elle ne naît jamais deux fois."""
        s = await bd(abonnements.stripe, ident)
        facture, change = None, {"usage_a_facturer": None}
        try:
            facture = next(iter(await stripe.factures_a_part(s["client"], cle=f["cle"])), None)
            if facture is None:
                moyen = None if f["echeance_jours"] else await stripe.moyen_de_paiement(f["abonnement"])
                facture = await stripe.facture_a_part(
                    s["client"], moyen, f["montant"], f["devise"],
                    f"{f['conversations']} conversations au-delà du forfait, mois du {date.fromisoformat(f['mois']):%d.%m.%Y}",
                    {"type": "usage", "client": ident, "conversations": f["conversations"], "mois": f["mois"], "cle": f["cle"]},
                    idem=f["cle"], echeance_jours=f["echeance_jours"])
            if facture.get("status") in ("void", "uncollectible"):
                resultat = "annulée"  # par MEGGA, dans Stripe
            elif facture.get("status") == "paid":
                resultat = "paid"
            elif f["echeance_jours"]:
                await envoyer_ou_retenir(stripe, abonnements, bd, ident, facture["id"])
                resultat, change["factures_a_voir"] = "envoyée", True
            else:
                resultat = (await stripe.prelever(facture["id"], f["cle"])).get("status") or "envoyée"
        except httpx.HTTPError as e:
            log.warning("dépassement de %s sans réponse de Stripe, à finir : %s", ident, type(e).__name__)
            return "à finir"
        except StripeErreur as e:
            # Seul un refus de la carte, une fois la facture émise, la termine : elle reste à payer chez Stripe.
            if facture is None or e.statut not in (400, 402):
                log.warning("dépassement de %s à finir : %s", ident, e.message)
                return "à finir"
            log.warning("dépassement de %s : carte refusée, facture %s à payer", ident, facture["id"])
            resultat = "refusée"
        change["usage_facture"] = {k: f[k] for k in ("mois", "montant", "devise", "conversations")} | {
            "facture": facture["id"], "resultat": resultat}
        await bd(abonnements.fusionner_stripe, ident, change, lambda actuel: (actuel.get("usage_a_facturer") or {}).get("cle") == f["cle"])
        return resultat

    async def prevenir(ident: str, s: dict, choix: str, ligne: dict) -> None:
        """Un e-mail par palier et par mois, à l'adresse donnée à Stripe. Sans adresse, MEGGA voit l'entreprise « proche »."""
        m = d.message(choix, ligne["enveloppe"], ligne["reste"])
        if m is None or not s.get("courriel"):
            return
        cle = f"{ligne['mois']['debut']}:{choix}:{m[0]}"
        if cle in (s.get("usage_prevenus") or []):
            return
        try:
            await porte.courriel(s["courriel"], m[1], m[2])
        except PorteErreur as e:
            log.warning("e-mail du dépassement de %s non envoyé : porte %s", ident, e.statut)
            if e.statut != 0 or e.sans_effet:
                return  # pas parti : au passage suivant ; une réponse perdue compte comme partie
        await bd(abonnements.fusionner_stripe, ident, lambda actuel: {"usage_prevenus": [*(actuel.get("usage_prevenus") or []), cle][-6:]})

    async def passage() -> list[dict]:
        """Toutes les 5 minutes : les factures à finir, les mois à clore, puis les agents à suspendre ou à reprendre."""
        faites: list[dict] = []
        tous_stripe = await bd(abonnements.tous_stripe)
        for ident, s in tous_stripe.items():
            if s.get("usage_a_facturer"):
                faites.append({"client": ident, "resultat": await facturer(ident, s["usage_a_facturer"])})
        suivis = {i: s for i, s in tous_stripe.items() if s.get("usage")}
        if not suivis or porte is None:
            return faites
        maintenant, aujourdhui = time.time(), datetime.now(timezone.utc).date()
        ages = [(aujourdhui - date.fromisoformat(s["usage"]["mois"])).days + 1 for s in suivis.values() if s["usage"].get("mois")]
        try:
            releve = await rassembler_tout(min(JOURS_LUS_MAX, max([JOURS_DU_MOIS, *ages])))
        except Refus:
            return faites  # sans le relevé, rien ne se compte, rien ne se coupe
        clients = {c["id"]: c for c in releve.get("clients") or []}
        catalogue, tous, contrats, lues = (await bd(lire_catalogue, reglages), await bd(abonnements.tous),
                                           await bd(abonnements.contrats), await bd(devises))
        recharges = await bd(abonnements.recharges, maintenant - (JOURS_DU_MOIS + 1) * 86_400)
        lignes = {x["client"]: x for x in vue(catalogue, {i: tous[i] for i in suivis if i in tous}, recharges, releve, aujourdhui,
                                             tous_stripe, lues, contrats)["clients"]}
        for ident, s in suivis.items():
            a, client, ligne = tous.get(ident), clients.get(ident), lignes.get(ident)
            if a is None or client is None or ligne is None:
                continue
            try:
                await suivre(ident, s, a, client, ligne, forfait_du_client(catalogue, a, contrats.get(ident)), aujourdhui, maintenant, faites)
            except Exception as e:  # noqa: BLE001 (une entreprise illisible n'arrête pas les autres)
                log.error("dépassement de %s en échec : %s", ident, type(e).__name__)
        return faites

    async def suivre(ident, s, a, client, ligne, f, aujourdhui, maintenant, faites) -> None:
        u = d.avancer(s["usage"], a, s, f.conversations if f else None, client, aujourdhui)
        if u != s["usage"]:
            ecrit = await bd(abonnements.fusionner_stripe, ident, {"usage": u}, lambda actuel: actuel.get("usage") == s["usage"])
            if ecrit is None:
                return  # le choix vient de changer : au passage suivant
            s = ecrit
        if d.pret_a_clore(u, client, maintenant) and not s.get("usage_a_facturer"):
            facture = await clore(ident, u, a, s, client, ligne["devise"])
            if facture:
                faites.append({"client": ident, "resultat": await facturer(ident, facture)})
        if a.statut == "parti":
            return  # une entreprise partie garde l'état de son agent
        choix = u.get("choix")
        voulu = f is not None and d.doit_se_taire(choix, ligne["enveloppe"], ligne["reste"])
        if voulu != bool(s.get("suspendu")):
            # Relu juste avant : l'entreprise a pu choisir l'usage pendant ce passage.
            if ((await bd(abonnements.stripe, ident)).get("usage") or {}).get("choix") != choix or not await taire(ident, voulu):
                return
            faites.append({"client": ident, "resultat": "agent suspendu" if voulu else "agent repris"})
        if choix and a.statut in ("essai", "actif", "retard"):
            await prevenir(ident, s, choix, ligne)

    return SimpleNamespace(passage=passage, etat_client=etat_client, exiger_choix=exiger_choix)
