"""Stripe, pour les forfaits des clients payants (21.11.2026, décision de Julien) : le lien de paiement d'un abonnement, le
portail où le client gère sa carte, les recharges prélevées sous le seuil, et la vérification des événements que Stripe
envoie. Rien d'autre ne part chez Stripe que l'entreprise du client, son identifiant, le forfait et les montants.

L'API est appelée directement (formulaires encodés, https://docs.stripe.com/api), sans le SDK : quelques appels suffisent.
La clé (STRIPE_CLE) et le secret de signature des événements (STRIPE_SIGNATURE) se posent dans l'objet de l'atelier par la
porte (PUT /admin/atelier/secrets) ; Julien les pose lui-même. Sans clé, les routes de Stripe répondent 503.
"""

from __future__ import annotations

import hashlib
import hmac
import time
from typing import Any
from urllib.parse import urlencode

import httpx

API = "https://api.stripe.com/v1"
# Un événement plus vieux est refusé : un rejeu ne passe pas (la tolérance de Stripe).
TOLERANCE_S = 300
# Le rattrapage au démarrage (phase 5 de la base) : des pages de 100 événements, au plus ce nombre de pages (20 000
# événements) ; au-delà, il échoue plutôt que de tourner sans fin.
PAGES_MAX = 200


def adresse_api(env: dict) -> str:
    """L'adresse de l'API : celle de Stripe ; MEGGA_STRIPE_API, pour les essais de bout en bout, seulement vers ce poste
    (la clé part avec chaque appel : jamais vers un autre hôte)."""
    import re

    autre = (env.get("MEGGA_STRIPE_API") or "").rstrip("/")
    return autre if re.fullmatch(r"http://(127\.0\.0\.1|localhost):[0-9]{2,5}/v1", autre) else API
# Les devises sans centimes chez Stripe (https://docs.stripe.com/currencies#zero-decimal), parmi celles qu'on peut vendre.
SANS_CENTIMES = frozenset({"JPY", "KRW", "VND", "CLP", "XOF", "XAF"})


class StripeErreur(Exception):
    def __init__(self, statut: int, message: str):
        super().__init__(message)
        self.statut = statut
        self.message = message


def centimes(montant: float, devise: str) -> int:
    """Le montant dans la plus petite unité de la devise, comme Stripe l'attend."""
    return int(round(montant)) if devise.upper() in SANS_CENTIMES else int(round(montant * 100))


def _aplatir(donnees: dict, prefixe: str = "") -> list[tuple[str, str]]:
    """Un dictionnaire en champs de formulaire à la manière de Stripe : a[b][0][c]=v."""
    sortie: list[tuple[str, str]] = []
    for k, v in donnees.items():
        cle = f"{prefixe}[{k}]" if prefixe else str(k)
        if v is None:
            continue
        if isinstance(v, dict):
            sortie += _aplatir(v, cle)
        elif isinstance(v, (list, tuple)):
            for i, x in enumerate(v):
                sortie += _aplatir(x, f"{cle}[{i}]") if isinstance(x, dict) else [(f"{cle}[{i}]", str(x))]
        elif isinstance(v, bool):
            sortie.append((cle, "true" if v else "false"))
        else:
            sortie.append((cle, str(v)))
    return sortie


def verifier_signature(corps: bytes, entete: str, secret: str, maintenant: float | None = None) -> None:
    """L'en-tête Stripe-Signature (t=…,v1=…) : un HMAC-SHA256 de « t.corps » avec le secret de signature, récent.
    Lève ValueError si la signature manque, ne correspond pas, ou est trop vieille."""
    morceaux = [p.split("=", 1) for p in (entete or "").split(",") if "=" in p]
    t = next((v for k, v in morceaux if k == "t"), "")
    signatures = [v for k, v in morceaux if k == "v1"]
    if not t.isdigit() or not signatures:
        raise ValueError("signature absente")
    if abs((maintenant or time.time()) - int(t)) > TOLERANCE_S:
        raise ValueError("événement trop vieux")
    attendue = hmac.new(secret.encode(), t.encode() + b"." + corps, hashlib.sha256).hexdigest()
    if not any(hmac.compare_digest(attendue, s) for s in signatures):
        raise ValueError("signature fausse")


class Stripe:
    def __init__(self, cle: str, transport: httpx.AsyncBaseTransport | None = None, api: str = API):
        self._cle = cle
        self._transport = transport
        self._api = api

    async def _appel(self, methode: str, chemin: str, donnees: dict | None = None, idem: str | None = None) -> dict:
        entetes = {"authorization": f"Bearer {self._cle}"}
        if idem:
            entetes["idempotency-key"] = idem  # rejoué, Stripe rend la même réponse sans refaire l'opération
        champs = _aplatir(donnees or {})
        if methode == "POST":
            entetes["content-type"] = "application/x-www-form-urlencoded"
        async with httpx.AsyncClient(transport=self._transport, timeout=30) as c:
            r = await c.request(methode, self._api + chemin, headers=entetes, content=urlencode(champs) if methode == "POST" else None,
                                params=champs if methode == "GET" else None)
        try:
            corps = r.json()
        except ValueError:
            corps = {}
        if r.status_code >= 400:
            erreur = (corps.get("error") or {}) if isinstance(corps, dict) else {}
            raise StripeErreur(r.status_code, str(erreur.get("message") or f"Stripe {r.status_code}")[:200])
        return corps

    async def client(self, ident: str, entreprise: str | None) -> str:
        c = await self._appel("POST", "/customers", {"name": entreprise or ident, "metadata": {"client": ident}}, idem=f"client-{ident}")
        return c["id"]

    async def lien_abonnement(self, client_stripe: str, ident: str, nom: str, montant: float, devise: str, annuel: bool,
                              retour: str, forfait: str, expire: int | None = None) -> dict:
        """Le lien de paiement d'un abonnement (Checkout) : le forfait, son prix, son rythme ; le client y saisit sa carte."""
        session = await self._appel("POST", "/checkout/sessions", {
            "mode": "subscription",
            "customer": client_stripe,
            "line_items": [{"quantity": 1, "price_data": {
                "currency": devise.lower(), "unit_amount": centimes(montant, devise),
                "recurring": {"interval": "year" if annuel else "month"},
                "product_data": {"name": nom},
            }}],
            "subscription_data": {"metadata": {"client": ident, "forfait": forfait}},
            "metadata": {"client": ident, "forfait": forfait},
            "success_url": retour,
            "cancel_url": retour,
            **({"expires_at": expire} if expire else {}),
        })
        return {"id": session["id"], "url": session["url"]}

    async def expirer_session(self, session: str) -> None:
        """Ferme une session de paiement encore ouverte : elle ne peut plus être payée."""
        await self._appel("POST", f"/checkout/sessions/{session}/expire")

    async def etat_session(self, session: str) -> str:
        """L'état d'une session de paiement : open, complete ou expired."""
        return str((await self._appel("GET", f"/checkout/sessions/{session}")).get("status") or "")

    async def annuler_abonnement(self, abonnement: str) -> None:
        """Annule un abonnement tout de suite (un second, payé par erreur) : plus aucun prélèvement ; le remboursement reste à MEGGA."""
        await self._appel("DELETE", f"/subscriptions/{abonnement}")

    async def evenements(self, depuis: int, genres: tuple[str, ...]) -> list[dict]:
        """Les événements de ces genres créés depuis `depuis` (secondes), du plus ancien au plus récent (GET /v1/events :
        30 jours au plus, les plus récents d'abord, par pages de 100). À la même seconde, l'ordre de Stripe est gardé."""
        tous: list[dict] = []
        apres = None
        for _ in range(PAGES_MAX):
            page = await self._appel("GET", "/events", {"created": {"gte": int(depuis)}, "types": list(genres), "limit": 100,
                                                        "starting_after": apres})
            donnees = [e for e in page.get("data") or [] if isinstance(e, dict) and isinstance(e.get("id"), str)]
            tous += donnees
            if not page.get("has_more") or not donnees:
                return list(reversed(tous))
            apres = donnees[-1]["id"]
        raise StripeErreur(0, f"plus de {PAGES_MAX} pages d'événements à rattraper")

    async def portail(self, client_stripe: str, retour: str) -> str:
        """Le portail du client : sa carte, ses factures, la résiliation."""
        return (await self._appel("POST", "/billing_portal/sessions", {"customer": client_stripe, "return_url": retour}))["url"]

    async def moyen_de_paiement(self, abonnement: str) -> str | None:
        """La carte de l'abonnement, celle que la recharge prélève."""
        a = await self._appel("GET", f"/subscriptions/{abonnement}")
        pm = a.get("default_payment_method")
        return pm.get("id") if isinstance(pm, dict) else pm

    async def reglement(self, facture: str) -> dict | None:
        """Ce que le paiement d'une facture a réglé, d'après la transaction de son paiement chez Stripe : la devise du compte,
        le montant réglé dans cette devise (avant les frais) et le taux du jour (exchange_rate ; 1 dans la même devise).
        Aucune autre source de taux. None : pas encore de paiement lisible. La facture porte `charge` avant la version
        2025-03-31.basil de l'API ; depuis, ses paiements se lisent par /invoice_payments."""
        f = await self._appel("GET", f"/invoices/{facture}")
        charge = f.get("charge")
        charge = charge.get("id") if isinstance(charge, dict) else charge
        if not isinstance(charge, str) or not charge:
            charge = None
            paiements = await self._appel("GET", "/invoice_payments", {"invoice": facture, "limit": 10})
            for p in paiements.get("data") or []:
                if not isinstance(p, dict) or p.get("status") != "paid":
                    continue
                paiement = p.get("payment") or {}
                charge = paiement.get("charge")
                if not charge and isinstance(paiement.get("payment_intent"), str):
                    charge = (await self._appel("GET", f"/payment_intents/{paiement['payment_intent']}")).get("latest_charge")
                charge = charge.get("id") if isinstance(charge, dict) else charge
                if isinstance(charge, str) and charge:
                    break
            else:
                return None
        if not isinstance(charge, str) or not charge:
            return None
        t = (await self._appel("GET", f"/charges/{charge}", {"expand": ["balance_transaction"]})).get("balance_transaction")
        if not isinstance(t, dict) or not isinstance(t.get("amount"), int) or not isinstance(t.get("currency"), str):
            return None  # une transaction pas encore écrite (un paiement en attente) : relue la fois suivante
        devise = t["currency"].upper()
        taux = t.get("exchange_rate")
        return {"devise": devise, "montant": float(t["amount"]) if devise in SANS_CENTIMES else round(t["amount"] / 100, 2),
                "taux": float(taux) if isinstance(taux, (int, float)) and taux > 0 else 1.0}

    async def facturer_recharge(self, client_stripe: str, moyen: str | None, montant: float, devise: str, description: str,
                                metadata: dict[str, Any], idem: str) -> dict:
        """Une facture d'un paquet de recharge, prélevée tout de suite sur la carte de l'abonnement. Chaque étape porte sa
        clé d'idempotence : rejouée après une coupure, elle ne crée ni ne prélève une seconde fois."""
        facture = await self._appel("POST", "/invoices", {
            # Finalisée seulement par nous, une fois sa ligne posée : un brouillon resté vide ne part jamais seul.
            "customer": client_stripe, "collection_method": "charge_automatically", "auto_advance": False,
            "pending_invoice_items_behavior": "exclude", "currency": devise.lower(), "description": description,
            "default_payment_method": moyen, "metadata": metadata,
        }, idem=f"{idem}-facture")
        await self._appel("POST", "/invoiceitems", {
            "customer": client_stripe, "invoice": facture["id"], "amount": centimes(montant, devise), "currency": devise.lower(),
            "description": description,
        }, idem=f"{idem}-ligne")
        await self._appel("POST", f"/invoices/{facture['id']}/finalize", {}, idem=f"{idem}-finale")
        return await self._appel("POST", f"/invoices/{facture['id']}/pay", {}, idem=f"{idem}-paiement")
