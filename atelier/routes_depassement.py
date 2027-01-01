"""Le dépassement des conversations du mois (atelier/depassement.py), monté par atelier/app.py.

  GET /depassement, PUT /depassement   MEGGA : la marge et les taux de change
  PUT /clients/{id}/depassement        {choix: "usage" | "arret", plafond?} MEGGA, ou l'entreprise depuis son espace
  DELETE /clients/{id}/depassement/{mois}  MEGGA : ce mois a été facturé à la main, il n'est plus à clore

Le reste se fait au passage de la porte, toutes les 5 minutes (POST /recharges/evaluer, routes_stripe) : `passage`.
"""

from __future__ import annotations

import asyncio
import logging
import time
from datetime import date, datetime, timezone
from types import SimpleNamespace

import httpx
from fastapi import APIRouter, Body, Depends
from pydantic import ValidationError

from noyau import stockage
from noyau.config import Modeles

from . import depassement as d
from . import regles
from .forfaits import PAYANTS, Abonnements, _epoch, forfait_du_client, lire_catalogue, vue
from .porte import PorteErreur
from .regles import Refus
from .releves import JOURS_LUS_MAX
from .stripe import Stripe, StripeErreur
from .suivi_stripe import envoyer_ou_retenir

log = logging.getLogger("megga.atelier")
JOURS_DU_MOIS = 31
TROP_ANCIEN = "relevé trop ancien, à facturer à la main"
ECHEANCE_J = 30  # l'échéance d'une facture envoyée quand le contrat n'en dit pas


def monter(r: APIRouter, *, identite, megga, bd, reglages, abonnements: Abonnements, client_de, rassembler_tout, versions,
           lire_tarifs, porte, stripe: Stripe | None, geste_client, devises=lambda: {}) -> SimpleNamespace:
    """Rend `passage` (le travail périodique), `etat_client` (ce que l'entreprise voit), `exiger_choix`
    (avant de payer) et `avant_retrait` (un agent suspendu reprend avant que son abonnement parte)."""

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
        if x.marge is None and any((s.get("usage") or {}).get("choix") == "usage" or (s.get("usage") or {}).get("a_clore")
                                   for s in abonnements.tous_stripe().values()):
            raise Refus(409, "des entreprises paient à l'usage : la marge se change, elle ne se vide pas")
        reglages.ecrire(d.CLE, x.model_dump())
        return {**x.model_dump(), "devise_tarifs": x.devise_couts}

    def indisponible(ident: str) -> str | None:
        """Pourquoi le choix ne se propose pas à cette entreprise ; None : il se propose."""
        a = abonnements.tous().get(ident)
        if a is None:
            return "aucun abonnement"
        if stripe is None or porte is None:
            return "Stripe ou la porte ne sont pas branchés"
        if a.statut in PAYANTS and not abonnements.stripe(ident).get("abonnement"):
            return "l'entreprise paie hors de Stripe"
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
        # Tous ses modèles de Google, le petit et le secours compris : un seul sans tarif, et la dépense ne se connaît plus.
        m = Modeles(**{k: v for k, v in conf["modeles"].items() if k in ("principal", "secours", "oral", "fil")})
        if sans := sorted({x for x in (modele, m.secours, m.petit(), m.du_fil(), m.juge()) if x and x.startswith(d.GOOGLE)} - set(tarifs.modeles)):
            return f"des modèles de l'agent n'ont pas de tarif : {', '.join(sans)}"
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
            x = d.Choix.model_validate(corps)
        except ValidationError as e:
            raise Refus(422, "choix invalide", regles.erreurs(e)) from e
        choix = x.choix
        # Revenir à l'arrêt, ou changer son plafond, reste toujours possible : un tarif ou un taux retiré n'enferme personne dans le paiement à l'usage.
        deja = (await bd(abonnements.stripe, ident)).get("usage") or {}
        if not (deja.get("choix") and choix in ("arret", deja["choix"])) and (raison := await bd(indisponible, ident)):
            raise Refus(409, f"choix indisponible : {raison}" if qui.role == "megga" else "ce choix n'est pas proposé pour votre agent")
        quand, statut = int(time.time()), getattr((await bd(abonnements.tous)).get(ident), "statut", None)

        a = (await bd(abonnements.tous)).get(ident)
        f = a and forfait_du_client(await bd(lire_catalogue, reglages), a, await bd(abonnements.contrat, ident))
        demande = None if x.plafond is None else round(x.plafond, 2)
        change_plafond = choix == "usage" and "plafond" in x.model_fields_set

        def au_present(u: dict) -> dict:
            """Un mois fini que le passage n'a pas encore tourné : ce choix vaut pour le suivant, jamais pour lui."""
            while a and u.get("mois") and datetime.now(timezone.utc).date().isoformat() >= u["fin"]:
                u = d.rouvrir(u, a) | ({"conversations": f.conversations} if f else {})
            return u

        def nouveau(actuel: dict) -> bool:
            u = actuel.get("usage") or {}
            return choix != u.get("choix") or change_plafond and demande != u.get("plafond")

        def change(actuel: dict) -> dict:
            u = au_present(actuel.get("usage") or {})
            avant = u.get("plafond")
            if change_plafond and demande is not None and avant is not None and demande < avant and u.get("depense_inconnue") and u.get("plafond_rang") is not None:
                # Deux plafonds abaissés de suite sans tarif : le premier rang ne dirait plus ce qui est dû entre les deux.
                raise Refus(409, "le plafond ne peut pas baisser pour l'instant, la dépense du mois se calcule encore")
            if change_plafond and demande is not None and avant is not None and avant < demande <= (u.get("depense") or 0):
                raise Refus(409, f"{d.en_clair(u['depense'], devise)} sont déjà dépensés ce mois-ci : choisissez un plafond plus haut")
            u = {**u, "choix": choix, "quand": quand, "par": qui.role}
            if statut in ("essai", "parti"):  # noté ici : l'entreprise paie souvent aussitôt, avant le premier passage
                u[statut] = True
            if change_plafond:
                u = d.regler_plafond(u, demande)
            u["historique"] = [*(u.get("historique") or []), {"choix": choix, "quand": quand, "par": qui.role,
                                                              **({"plafond": u["plafond"]} if u.get("plafond") is not None else {})}][-20:]
            if choix == "usage" and actuel.get("suspendu") and u.get("mois") and u.get("depuis") is None:
                # Un agent suspendu reprend à l'instant : ce qui suit se paie dès maintenant, sans attendre le passage.
                u |= {"depuis": u.get("rang") or 0, "abonnement": actuel.get("abonnement")}
            return {"usage": u}
        if not nouveau(await bd(abonnements.stripe, ident)):
            return {"client": ident, "choix": choix, "plafond": deja.get("plafond")}  # le même choix : rien à noter, aucun passage dérangé
        devise = (await bd(devises)).get(ident) or (await bd(lire_catalogue, reglages)).devise
        ecrit = await bd(abonnements.fusionner_stripe, ident, change)
        if ecrit is None:
            raise Refus(404, "aucun abonnement")
        if choix == "usage" and ecrit.get("suspendu") and not d.impaye(ecrit, time.time()) and not d.plafond_atteint(ecrit["usage"]):  # l'agent reprend tout de suite ; sinon, au passage suivant
            await taire(ident, False)
        return {"client": ident, "choix": choix, "plafond": ecrit["usage"].get("plafond")}

    @r.delete("/clients/{ident}/depassement/{mois}")
    def regle_a_la_main(ident: str, mois: str, qui=Depends(identite)):
        """MEGGA a facturé elle-même un mois que l'atelier ne peut plus clore (relevé trop ancien) : il quitte les mois à clore."""
        megga(qui)
        client_de(qui, ident)
        est_la = lambda actuel: any(m["mois"] == mois and m.get("attente") == TROP_ANCIEN for m in (actuel.get("usage") or {}).get("a_clore") or [])  # noqa: E731
        if abonnements.fusionner_stripe(ident, lambda actuel: {"usage": {**actuel["usage"], "a_clore": [
                m for m in actuel["usage"]["a_clore"] if m["mois"] != mois]}}, est_la) is None:
            raise Refus(404, "aucun mois à facturer à la main à cette date")
        return {"client": ident, "mois": mois, "regle": True}

    serrure = asyncio.Lock()

    async def taire(ident: str, oui: bool, vu: dict | None = None) -> bool | None:
        """L'agent cesse de répondre aux visiteurs, ou reprend. La porte garde l'ordre même quand le conteneur ne répond pas :
        « doute » s'écrit avant l'appel, et ne devient vrai ou faux qu'avec sa réponse. Tant qu'il reste, le passage redemande.
        Un ordre à la fois, et pour un arrêt, le choix relu (`vu` : celui de ce passage) : l'entreprise a pu reprendre l'usage,
        ou relever son plafond, entre-temps ; None : c'est le cas, et rien n'est demandé."""
        async with serrure:
            if oui:
                actuel = (await bd(abonnements.stripe, ident)).get("usage") or {}
                if any(actuel.get(k) != (vu or {}).get(k) for k in ("choix", "plafond", "quand")):
                    return None
            await bd(abonnements.fusionner_stripe, ident, {"suspendu": "doute"})
            try:
                await porte.enveloppe(ident, oui)
            except PorteErreur as e:
                log.warning("agent de %s non %s, à redemander : porte %s", ident, "suspendu" if oui else "repris", e.statut)
                return False
            await bd(abonnements.fusionner_stripe, ident, {"suspendu": oui})
            return True

    async def avant_retrait(ident: str) -> None:
        """L'abonnement retiré, plus rien ne ferait reprendre un agent suspendu : il reprend d'abord."""
        if (await bd(abonnements.stripe, ident)).get("suspendu") and not (porte is not None and await taire(ident, False)):
            raise Refus(502, "l'agent est suspendu et ne reprend pas : réessayez dans un instant")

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
        if client is not None and u.get("mois") == ligne["mois"]["debut"] and ligne["enveloppe"] > 0:
            nombre, cout, sans_tarif = d.cout_des_rangs(client, u["mois"], u["fin"], d.comprises(u) + ligne["recharges"]["conversations"],
                                                        d.tranches_de(u), tarifs)
            if taux is not None and x.marge is not None and not sans_tarif:
                achats = ligne["recharges"]["conversations"]
                montant = d.au_plus(d.montant_du(cout, taux, x.marge), u, lambda r: d.depense(u, client, achats, tarifs, taux, x.marge, r))
        return {"choix": u.get("choix"), "disponible": indisponible(ident) is None, "suspendu": s.get("suspendu") is True,
                "impaye": d.impaye(s, time.time()), "plafond": u.get("plafond"), "plafond_atteint": d.plafond_atteint(u),
                "conversations": nombre, "montant": montant}

    async def clore(ident: str, m: dict, s: dict, client: dict, devise: str, aujourdhui: date) -> dict | None:
        """Un mois fini : ce qu'il doit, posé en même temps qu'il quitte les mois à clore, pour n'être facturé qu'une fois. Rend
        la facture, ou None. Un tarif, un taux ou la marge qui manquent le gardent à clore, et le disent."""
        x, tarifs, u = await bd(d.lire_reglage, reglages), await bd(lire_tarifs), s["usage"]
        debut, fin = _epoch(date.fromisoformat(m["mois"])), _epoch(date.fromisoformat(m["fin"]))
        achats = sum(q["conversations"] for q in await bd(abonnements.recharges, debut) if q["client"] == ident and q["quand"] < fin)
        nombre, cout, sans_tarif = d.cout_des_rangs(client, m["mois"], m["fin"], d.comprises(m) + achats, m["tranches"], tarifs)
        if not m.get("conversations"):
            nombre = 0  # un forfait sans enveloppe ne se dépasse pas
        taux = d.taux_vers(x, tarifs.devise, devise)
        autres = [y for y in u["a_clore"] if y["mois"] != m["mois"]]
        meme = lambda actuel: actuel.get("usage") == u and not actuel.get("usage_a_facturer")  # noqa: E731
        attente = (TROP_ANCIEN if (aujourdhui - date.fromisoformat(m["mois"])).days >= JOURS_LUS_MAX else
                   None if not nombre else
                   f"tarif manquant : {', '.join(sans_tarif)}" if sans_tarif else
                   f"taux manquant : {tarifs.devise} vers {devise}" if taux is None else
                   "marge non réglée" if x.marge is None else None)
        if attente:
            if m.get("attente") != attente:
                log.warning("dépassement de %s, mois du %s, à facturer plus tard : %s", ident, m["mois"], attente)
                await bd(abonnements.fusionner_stripe, ident,
                         {"usage": {**u, "a_clore": [{**y, "attente": attente} if y["mois"] == m["mois"] else y for y in u["a_clore"]]}}, meme)
            return None
        entier = d.montant_du(cout, taux, x.marge) if nombre else 0
        du = d.au_plus(entier, m, lambda r: d.depense(m, client, achats, tarifs, taux, x.marge, r)) if nombre else 0
        facture = None
        if du >= d.MINIMUM:
            facture = {"cle": f"usage-{ident}-{m['mois']}", "mois": m["mois"], "fin": m["fin"], "montant": du, "devise": devise,
                       "conversations": nombre, "abonnement": m.get("abonnement"), "plafonnee": du < entier,
                       "echeance_jours": None if sur_carte(s, m.get("abonnement")) else s.get("echeance_jours") or ECHEANCE_J}
        elif nombre:
            log.info("dépassement de %s, mois du %s : %.2f %s, sous le minimum de Stripe, non facturé", ident, m["mois"], du, devise)
        pose = await bd(abonnements.fusionner_stripe, ident,
                        {"usage": {**u, "a_clore": autres}, **({"usage_a_facturer": facture} if facture else {})}, meme)
        return facture if pose is not None else None

    def sur_carte(s: dict, abonnement: str | None) -> bool:
        """La carte ne se prélève que pour l'abonnement qui a fait la dépense, encore en cours : résilié depuis, ou payé sur
        facture, la facture s'envoie."""
        return bool(abonnement) and s.get("abonnement") == abonnement and s.get("encaissement") != "facture"

    async def facturer(ident: str, f: dict) -> str:
        """La facture d'un mois clos, émise puis réglée ou envoyée. Elle reste « à facturer » tant que Stripe n'a pas dit qu'elle
        existe ; cherchée par sa clé avant d'être créée, elle ne naît jamais deux fois."""
        s = await bd(abonnements.stripe, ident)
        meme = lambda actuel, cle=f["cle"]: (actuel.get("usage_a_facturer") or {}).get("cle") == cle  # noqa: E731
        facture, resultat = None, None
        try:
            facture = next(iter(await stripe.factures_a_part(s["client"], cle=f["cle"])), None)
            if not f["echeance_jours"] and not sur_carte(s, f["abonnement"]) and (facture or {}).get("status") in (None, "open"):
                # Résiliée depuis la clôture : celle de la carte s'annule, une autre s'envoie, sous une autre clé.
                f = {**f, "cle": f"{f['cle']}-envoi", "echeance_jours": s.get("echeance_jours") or ECHEANCE_J,
                     "remplace": facture and facture["id"]}  # notée avant d'être annulée : une panne ici ne perd pas la dette
                if await bd(abonnements.fusionner_stripe, ident, {"usage_a_facturer": f}, meme) is None:
                    return "à finir"
                meme = lambda actuel, cle=f["cle"]: (actuel.get("usage_a_facturer") or {}).get("cle") == cle  # noqa: E731
                facture = None
            if f.get("remplace") and facture is None:
                avant = await stripe.lire_facture(f["remplace"])
                if avant.get("status") == "open":
                    await stripe.annuler_facture(avant["id"])
                elif avant.get("status") == "paid":
                    facture = avant  # réglée entre-temps : rien d'autre à envoyer
            if facture is None:
                moyen = None if f["echeance_jours"] else await stripe.moyen_de_paiement(f["abonnement"])
                facture = await stripe.facture_a_part(
                    s["client"], moyen, f["montant"], f["devise"],
                    f"{f['conversations']} conversations au-delà du forfait, mois du {date.fromisoformat(f['mois']):%d.%m.%Y}"
                    + (", au plafond choisi" if f.get("plafonnee") else ""),
                    {"type": "usage", "client": ident, "conversations": f["conversations"], "mois": f["mois"], "cle": f["cle"]},
                    idem=f["cle"], echeance_jours=f["echeance_jours"])
            if facture.get("status") in ("void", "uncollectible"):
                resultat = "annulée"  # par MEGGA, dans Stripe
            elif facture.get("status") == "paid":
                resultat = "paid"
            elif f["echeance_jours"]:
                await envoyer_ou_retenir(stripe, abonnements, bd, ident, facture["id"])
                resultat = "envoyée"
            else:
                resultat = (await stripe.prelever(facture["id"], f["cle"])).get("status") or "open"
        except httpx.HTTPError as e:
            log.warning("dépassement de %s sans réponse de Stripe, à finir : %s", ident, type(e).__name__)
            return "à finir"
        except StripeErreur as e:
            # Seul un refus de la carte, une fois la facture émise, la termine : elle reste à payer chez Stripe.
            if facture is None or e.statut not in (400, 402):
                log.warning("dépassement de %s à finir : %s", ident, stockage.message(e))
                await bd(abonnements.fusionner_stripe, ident, {"usage_a_facturer": {**f, "erreur": e.message}}, meme)
                return "à finir"
            log.warning("dépassement de %s : carte refusée, facture %s à payer", ident, facture["id"])
            resultat = "refusée"
        note = {k: f[k] for k in ("mois", "montant", "devise", "conversations")} | {"facture": facture["id"], "resultat": resultat}
        des = time.time() + (f["echeance_jours"] or 0) * 86_400
        await bd(abonnements.fusionner_stripe, ident, lambda actuel: {
            "usage_a_facturer": None, "usage_facture": note,
            **({"factures_a_voir": True} if resultat == "envoyée" else {}),
            **({} if resultat in ("paid", "annulée") else
               {"usage_impayes": [*(actuel.get("usage_impayes") or []), {"facture": facture["id"], "des": des}]})}, meme)
        return resultat

    async def revoir_les_impayes(ident: str, s: dict, maintenant: float) -> None:
        """Les factures d'usage échues, relues chez Stripe : réglées ou annulées, elles n'arrêtent plus rien."""
        for x in [x for x in s.get("usage_impayes") or [] if x["des"] <= maintenant]:
            if (await stripe.lire_facture(x["facture"])).get("status") not in ("open", "draft"):
                await bd(abonnements.fusionner_stripe, ident, lambda actuel, f=x["facture"]: {
                    "usage_impayes": [y for y in actuel.get("usage_impayes") or [] if y["facture"] != f]})

    async def prevenir(ident: str, s: dict, choix: str, enveloppe: int, reste: int, mois: str, du: bool, devise: str) -> None:
        """Un e-mail par palier et par mois, à l'adresse donnée à Stripe. Sans adresse, MEGGA voit l'entreprise « proche »."""
        m = (None if du else d.message_plafond(s["usage"], devise)) or d.message(choix, enveloppe, reste, du)
        if m is None or not s.get("courriel"):
            return
        cle = f"{mois}:{'du' if du else choix}:{m[0]}"
        if cle in (s.get("usage_prevenus") or []):
            return
        try:
            await porte.courriel(s["courriel"], m[1], m[2])
        except PorteErreur as e:
            log.warning("e-mail du dépassement de %s non envoyé : porte %s", ident, e.statut)
            if e.statut != 0 or e.sans_effet:
                return  # pas parti : au passage suivant ; une réponse perdue compte comme partie
        await bd(abonnements.fusionner_stripe, ident, lambda actuel: {"usage_prevenus": [*(actuel.get("usage_prevenus") or []), cle][-12:]})

    async def passage(avec_stripe: bool = True) -> list[dict]:
        """Toutes les 5 minutes : les factures à finir, les mois à clore, puis les agents à suspendre ou à reprendre. Sans
        `avec_stripe` (Stripe ne répond pas), seulement ce qui se fait sans lui : un agent n'attend pas Stripe pour reprendre."""
        faites: list[dict] = []
        tous_stripe = await bd(abonnements.tous_stripe)
        for ident, s in tous_stripe.items() if avec_stripe else ():
            try:
                if s.get("usage_a_facturer"):
                    faites.append({"client": ident, "resultat": await facturer(ident, s["usage_a_facturer"])})
                await revoir_les_impayes(ident, s, time.time())
            except Exception as e:  # noqa: BLE001 (une entreprise en panne n'arrête pas les autres)
                log.error("factures d'usage de %s en échec : %s", ident, type(e).__name__)
        tous_stripe = await bd(abonnements.tous_stripe)
        suivis = {i: s for i, s in tous_stripe.items() if s.get("usage")}
        if not suivis or porte is None:
            return faites
        maintenant, aujourdhui = time.time(), datetime.now(timezone.utc).date()
        ages = [(aujourdhui - date.fromisoformat(m["mois"])).days + 1 for s in suivis.values()
                for m in [s["usage"], *(s["usage"].get("a_clore") or [])] if m.get("mois")]
        try:
            releve = await rassembler_tout(min(JOURS_LUS_MAX, max([JOURS_DU_MOIS, *ages])))
        except Refus:
            return faites  # sans le relevé, rien ne se compte, rien ne se coupe
        clients = {c["id"]: c for c in releve.get("clients") or []}
        catalogue, tous, contrats, lues = (await bd(lire_catalogue, reglages), await bd(abonnements.tous),
                                           await bd(abonnements.contrats), await bd(devises))
        recharges = await bd(abonnements.recharges, maintenant - (JOURS_DU_MOIS + 1) * 86_400)
        prix = await bd(d.lire_reglage, reglages), await bd(lire_tarifs)
        lignes = {x["client"]: x for x in vue(catalogue, {i: tous[i] for i in suivis if i in tous}, recharges, releve, aujourdhui,
                                             tous_stripe, lues, contrats)["clients"]}
        for ident, s in suivis.items():
            a, client, ligne = tous.get(ident), clients.get(ident), lignes.get(ident)
            if a is None or client is None or ligne is None:
                continue
            try:
                for _ in range(3):  # un choix redit en boucle ne retient pas l'agent en marche
                    if not await suivre(ident, s, a, client, ligne, forfait_du_client(catalogue, a, contrats.get(ident)), aujourdhui,
                                        maintenant, faites, avec_stripe, recharges, prix):
                        break
                    s = await bd(abonnements.stripe, ident)
                    if not s.get("usage"):
                        break
            except Exception as e:  # noqa: BLE001 (une entreprise illisible n'arrête pas les autres)
                log.error("dépassement de %s en échec : %s", ident, type(e).__name__)
        return faites

    async def suivre(ident, s, a, client, ligne, f, aujourdhui, maintenant, faites, avec_stripe, recharges, prix) -> bool | None:
        """Un passage pour une entreprise ; vrai : son choix a changé entre-temps, à refaire tout de suite."""
        u = d.avancer(s["usage"], a, s, f.conversations if f else None, client, aujourdhui)
        if u.get("plafond") is not None:
            debut, fin, (x, tarifs) = _epoch(date.fromisoformat(u["mois"])), _epoch(date.fromisoformat(u["fin"])), prix
            achats = sum(q["conversations"] for q in recharges if q["client"] == ident and debut <= q["quand"] < fin)
            taux, suivi = d.taux_vers(x, tarifs.devise, ligne["devise"]), u
            u = d.noter_depense(u, client.get("releve_le") or 0, lambda r: d.depense(suivi, client, achats, tarifs, taux, x.marge, r))
            if u.get("depense_inconnue") and not s["usage"].get("depense_inconnue"):
                log.warning("plafond de %s impossible à suivre : un tarif, un taux ou la marge manque", ident)
        if u != s["usage"]:
            ecrit = await bd(abonnements.fusionner_stripe, ident, {"usage": u}, lambda actuel: actuel.get("usage") == s["usage"])
            if ecrit is None:
                return True  # le choix vient de changer : à refaire
            s = ecrit
        for m in u.get("a_clore") or []:
            if s.get("usage_a_facturer"):
                break  # une facture à la fois
            if d.pret_a_clore(m, client, maintenant):
                facture = await clore(ident, m, s, client, ligne["devise"], aujourdhui)
                if facture and avec_stripe:
                    faites.append({"client": ident, "resultat": await facturer(ident, facture)})
                s = await bd(abonnements.stripe, ident)
                if not s.get("usage"):
                    return
        if a.statut == "parti":
            return  # une entreprise partie garde l'état de son agent
        choix, du = u.get("choix"), d.impaye(s, maintenant)
        if du and not avec_stripe:
            return  # peut-être réglée depuis : son agent garde son état jusqu'à la réponse de Stripe
        # Ce que l'entreprise a vraiment devant elle : son forfait du moment, plus ce que ce mois garde (forfait baissé, essai).
        garde = d.garde(u, ligne["mois"]["debut"], f.conversations if f else 0)
        enveloppe, reste = ligne["enveloppe"] + garde, ligne["reste"] + garde
        voulu = f is not None and d.paye(a, s) and (d.doit_se_taire("arret" if du and choix else choix, enveloppe, reste) or d.plafond_atteint(u))
        if voulu != (s.get("suspendu") or False):
            if not (fait := await taire(ident, voulu, u)):
                return fait is None
            faites.append({"client": ident, "resultat": "agent suspendu" if voulu else "agent repris"})
        if choix and d.paye(a, s):
            await prevenir(ident, s, choix, enveloppe, reste, u["mois"], du and choix == "usage", ligne["devise"])

    return SimpleNamespace(passage=passage, etat_client=etat_client, exiger_choix=exiger_choix, avant_retrait=avant_retrait)
