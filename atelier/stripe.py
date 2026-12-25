"""Stripe, pour les forfaits des clients payants (21.11.2026, décision de Julien) : le lien de paiement d'un abonnement, le
portail où le client gère sa carte, les recharges prélevées sous le seuil, et la vérification des événements que Stripe
envoie. Rien d'autre ne part chez Stripe que l'entreprise du client, son identifiant, le forfait et les montants ; et, pour
une entreprise facturée (25.12.2026), ce qu'une facture doit porter : l'e-mail de son responsable, son adresse, son numéro de
TVA et son bon de commande, lus dans sa fiche et son contrat.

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


MISE_EN_SERVICE = "Mise en service"  # sa ligne sur la première facture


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


def periode_fin(abonnement: dict) -> int | None:
    """La fin de la période en cours (secondes), le jour de la prochaine facture. Depuis la version 2025-03-31.basil de l'API,
    elle se lit sur la ligne de l'abonnement, plus sur l'abonnement."""
    lignes = (abonnement.get("items") or {}).get("data") or [{}]
    fin = abonnement.get("current_period_end") or lignes[0].get("current_period_end")
    return fin if isinstance(fin, int) and not isinstance(fin, bool) else None


def fin_de(abonnement: dict) -> int | None:
    """La fin prévue d'un abonnement résilié pour plus tard (secondes), ou None."""
    fin = abonnement.get("cancel_at")
    if isinstance(fin, int) and not isinstance(fin, bool):
        return fin
    return periode_fin(abonnement) if abonnement.get("cancel_at_period_end") else None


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
            if r.status_code in (401, 403):  # la phrase de Stripe cite un bout de la clé : jamais à l'écran ni au journal
                raise StripeErreur(r.status_code, "la clé de Stripe est refusée, ou n'a pas le droit de faire ce geste")
            erreur = (corps.get("error") or {}) if isinstance(corps, dict) else {}
            raise StripeErreur(r.status_code, str(erreur.get("message") or f"Stripe {r.status_code}")[:200])
        return corps

    async def client(self, ident: str, entreprise: str | None) -> str:
        c = await self._appel("POST", "/customers", {"name": entreprise or ident, "metadata": {"client": ident}}, idem=f"client-{ident}")
        return c["id"]

    async def lien_abonnement(self, client_stripe: str, ident: str, nom: str, montant: float, devise: str, annuel: bool,
                              retour: str, forfait: str, expire: int | None = None, mise_en_service: float = 0) -> dict:
        """Le lien de paiement d'un abonnement (Checkout) : le forfait, son prix, son rythme ; le client y saisit sa carte.
        `mise_en_service` : une ligne sans récurrence, que Stripe ne met que sur la première facture."""
        session = await self._appel("POST", "/checkout/sessions", {
            "mode": "subscription",
            "customer": client_stripe,
            "line_items": [{"quantity": 1, "price_data": {
                "currency": devise.lower(), "unit_amount": centimes(montant, devise),
                "recurring": {"interval": "year" if annuel else "month"},
                "product_data": {"name": nom},
            }}, *([{"quantity": 1, "price_data": {
                "currency": devise.lower(), "unit_amount": centimes(mise_en_service, devise), "product_data": {"name": MISE_EN_SERVICE},
            }}] if mise_en_service > 0 else [])],
            "subscription_data": {"metadata": {"client": ident, "forfait": forfait}},
            # « mise_en_service » : la fin de session dit seule qu'elle est payée, même si l'atelier a ouvert un autre lien depuis.
            "metadata": {"client": ident, "forfait": forfait, **({"mise_en_service": "1"} if mise_en_service > 0 else {})},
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

    # La facturation d'une entreprise (25.12.2026) : un abonnement payé sur facture, son prix, sa fin, ses factures.

    async def completer_client(self, client_stripe: str, champs: dict[str, Any]) -> None:
        """Ce que ses factures portent : son nom, son e-mail, son adresse, ses mentions (custom_fields)."""
        await self._appel("POST", f"/customers/{client_stripe}", champs)

    async def lire_abonnement(self, abonnement: str) -> dict:
        return await self._appel("GET", f"/subscriptions/{abonnement}")

    async def abonnements_de(self, client_stripe: str) -> list[dict]:
        """Ses abonnements qui ne sont pas résiliés (Stripe laisse les résiliés de côté sans `status`)."""
        page = await self._appel("GET", "/subscriptions", {"customer": client_stripe, "limit": 100})
        return [a for a in page.get("data") or [] if isinstance(a, dict) and isinstance(a.get("id"), str)]

    async def _produit(self, nom: str, idem: str) -> str:
        """Le prix d'un abonnement créé ou changé par l'API demande un produit déjà là (price_data.product)."""
        return (await self._appel("POST", "/products", {"name": nom}, idem=f"{idem}-produit"))["id"]

    async def abonnement_sur_facture(self, client_stripe: str, ident: str, nom: str, montant: float, devise: str, annuel: bool,
                                     forfait: str, echeance_jours: int, mise_en_service: float, idem: str, achat: str) -> dict:
        """Un abonnement payé sur facture (send_invoice) : Stripe émet une facture par période, à payer sous l'échéance, sans
        carte ; la mise en service part avec la première. Chaque étape porte sa clé d'idempotence ; `achat`, l'empreinte de ce
        qui est vendu, permet de reconnaître un abonnement ouvert par un essai interrompu."""
        produit = await self._produit(nom, idem)
        en_plus = []
        if mise_en_service > 0:
            en_plus = [{"quantity": 1, "price_data": {"currency": devise.lower(), "unit_amount": centimes(mise_en_service, devise),
                                                      "product": await self._produit(MISE_EN_SERVICE, f"{idem}-mise-en-service")}}]
        return await self._appel("POST", "/subscriptions", {
            "customer": client_stripe, "collection_method": "send_invoice", "days_until_due": echeance_jours,
            "items": [{"quantity": 1, "price_data": {"currency": devise.lower(), "unit_amount": centimes(montant, devise),
                                                     "product": produit, "recurring": {"interval": "year" if annuel else "month"}}}],
            "add_invoice_items": en_plus,
            "metadata": {"client": ident, "forfait": forfait, "achat": achat},
        }, idem=f"{idem}-abonnement")

    async def changer_prix(self, abonnement: str, ident: str, nom: str, montant: float, devise: str, annuel: bool, forfait: str,
                           essais: int = 0) -> dict:
        """Le nouveau prix d'un abonnement en cours, au prorata. Au mois, l'écart va sur la prochaine facture ; à l'année,
        elle serait trop loin : il se facture tout de suite. La clé d'idempotence porte le prix remplacé : revenir plus tard à
        un ancien prix refait bien le changement. `essais` : les pannes de Stripe déjà reçues, qui changent la clé."""
        a = await self.lire_abonnement(abonnement)
        lignes = (a.get("items") or {}).get("data") or []
        if len(lignes) != 1:
            raise StripeErreur(409, "cet abonnement a plusieurs lignes : changez-le chez Stripe")
        ancien = (lignes[0].get("price") or {}).get("id") or ""
        rythme = "year" if annuel else "month"
        idem = "prix-" + hashlib.sha256("|".join([abonnement, ancien, forfait, rythme, devise, str(centimes(montant, devise)),
                                                         *([str(essais)] if essais else [])]).encode()).hexdigest()[:32]
        return await self._appel("POST", f"/subscriptions/{abonnement}", {
            "items": [{"id": lignes[0]["id"], "price_data": {"currency": devise.lower(), "unit_amount": centimes(montant, devise),
                                                             "product": await self._produit(nom, idem), "recurring": {"interval": rythme}}}],
            "proration_behavior": "always_invoice" if annuel else "create_prorations",
            "metadata": {"client": ident, "forfait": forfait},
        }, idem=idem)

    async def renommer(self, abonnement: str, nom: str) -> None:
        """Le nom de l'abonnement sur ses prochaines factures : celui de son produit, qui n'est qu'à lui."""
        lignes = ((await self.lire_abonnement(abonnement)).get("items") or {}).get("data") or [{}]
        produit = (lignes[0].get("price") or {}).get("product")
        if isinstance(produit, str) and produit:
            await self._appel("POST", f"/products/{produit}", {"name": nom})

    async def changer_echeance(self, abonnement: str, jours: int) -> None:
        """Le délai de paiement de ses prochaines factures."""
        await self._appel("POST", f"/subscriptions/{abonnement}", {"days_until_due": jours})

    async def programmer_fin(self, abonnement: str, finir: bool) -> int | None:
        """Résilié à la fin de la période déjà facturée, ou cette résiliation retirée ; rend la fin prévue."""
        return fin_de(await self._appel("POST", f"/subscriptions/{abonnement}", {"cancel_at_period_end": finir}))

    async def factures_de(self, client_stripe: str, limite: int = 24) -> list[dict]:
        """Ses factures, les plus récentes d'abord."""
        page = await self._appel("GET", "/invoices", {"customer": client_stripe, "limit": limite})
        return [f for f in page.get("data") or [] if isinstance(f, dict) and isinstance(f.get("id"), str)]

    async def factures_ouvertes(self, client_stripe: str) -> list[dict]:
        """Ses factures émises qui attendent encore de l'argent."""
        page = await self._appel("GET", "/invoices", {"customer": client_stripe, "status": "open", "limit": 100})
        return [f for f in page.get("data") or [] if isinstance(f, dict) and isinstance(f.get("id"), str)]

    async def factures_a_part(self, client_stripe: str, **meta: str) -> list[dict]:
        """Les factures que l'atelier a déjà émises hors de l'abonnement (facture_a_part) et qui portent ces métadonnées, les plus
        récentes d'abord. Un brouillon ne compte pas : il ne part jamais seul."""
        return [f for f in await self.factures_de(client_stripe, 100)
                if f.get("status") != "draft" and all((f.get("metadata") or {}).get(k) == v for k, v in meta.items())]

    async def finaliser(self, facture: str) -> dict:
        """Un brouillon d'abonnement émis sans attendre l'heure que Stripe lui laisse ; Stripe l'envoie et la suit ensuite
        (auto_advance), selon les réglages d'e-mail du compte."""
        return await self._appel("POST", f"/invoices/{facture}/finalize", {"auto_advance": True})

    async def envoyer(self, facture: str) -> dict:
        """Une facture que l'atelier a émise lui-même (une recharge, une mise en service), envoyée par e-mail."""
        return await self._appel("POST", f"/invoices/{facture}/send", {})

    async def lire_facture(self, facture: str) -> dict:
        return await self._appel("GET", f"/invoices/{facture}")

    async def annuler_facture(self, facture: str) -> dict:
        """Une facture émise que plus personne n'a à payer : annulée, elle garde son numéro."""
        return await self._appel("POST", f"/invoices/{facture}/void", {})

    async def noter_payee(self, facture: str) -> dict:
        """Une facture réglée hors de Stripe (un virement reçu) : payée chez Stripe, sans rien prélever."""
        return await self._appel("POST", f"/invoices/{facture}/pay", {"paid_out_of_band": True}, idem=f"payee-{facture}")

    async def facture_a_part(self, client_stripe: str, moyen: str | None, montant: float, devise: str, description: str,
                             metadata: dict[str, Any], idem: str, echeance_jours: int | None = None) -> dict:
        """Une facture d'une seule ligne, hors de l'abonnement (une recharge, une mise en service), émise et pas encore
        réglée : à prélever ensuite sur la carte de l'abonnement (prelever) ; avec `echeance_jours`, à envoyer à l'entreprise
        (envoyer), qui la paie sous cette échéance. Chaque étape porte sa clé d'idempotence : rejouée après une coupure, elle
        ne crée pas une seconde facture."""
        facture = await self._appel("POST", "/invoices", {
            # Finalisée seulement par nous, une fois sa ligne posée : un brouillon resté vide ne part jamais seul.
            "customer": client_stripe, "auto_advance": False,
            **({"collection_method": "charge_automatically"} if echeance_jours is None else
               {"collection_method": "send_invoice", "days_until_due": echeance_jours}),
            "pending_invoice_items_behavior": "exclude", "currency": devise.lower(), "description": description,
            "default_payment_method": moyen, "metadata": metadata,
        }, idem=f"{idem}-facture")
        await self._appel("POST", "/invoiceitems", {
            "customer": client_stripe, "invoice": facture["id"], "amount": centimes(montant, devise), "currency": devise.lower(),
            "description": description,
        }, idem=f"{idem}-ligne")
        return await self._appel("POST", f"/invoices/{facture['id']}/finalize", {}, idem=f"{idem}-finale")

    async def prelever(self, facture: str, idem: str) -> dict:
        return await self._appel("POST", f"/invoices/{facture}/pay", {}, idem=f"{idem}-paiement")
