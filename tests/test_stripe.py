"""Stripe (21.11.2026) : lien de paiement, événements signés, recharge prélevée sous le seuil ; sans réseau (un faux Stripe)."""

import hashlib
import hmac
import json
import os
import time
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs

import httpx
import pytest
from fastapi.testclient import TestClient

from atelier.app import creer as creer_atelier
from atelier.stripe import _aplatir, centimes, verifier_signature
from test_alertes import PorteAlertes
from test_forfaits import CATALOGUE
from test_lot5 import ADMIN, MEGGA, jeton_client, nouveau_client
from test_releve import AUJOURDHUI

SECRET = "whsec_essai"


class FauxStripe:
    def __init__(self):
        self.appels, self.payer = [], "paid"
        self.fermer, self.etat, self.annuler = 200, "open", 200  # les réponses de expire, de GET session et de DELETE
        self.pendant_session = None
        self.creer = 200  # la réponse de la création d'une session  # appelé pendant la création d'une session : un webhook qui arrive au même moment
        # Les événements que rend GET /v1/events (le rattrapage au démarrage de l'atelier, phase 5 de la base), dans l'ordre
        # de leur création ; et la réponse de cette route.
        self.evenements: list[dict] = []
        self.lister = 200

    def liste(self, r: httpx.Request) -> httpx.Response:
        """GET /v1/events comme Stripe : les plus récents d'abord, filtrés par types[] et created[gte], par pages
        (limit, starting_after)."""
        if self.lister != 200:
            # Comme Stripe : une clé refusée est citée en partie dans le message (jamais à garder ni à montrer).
            message = "Invalid API Key provided: sk_test_****sai" if self.lister == 401 else "indisponible"
            return httpx.Response(self.lister, json={"error": {"message": message}})
        q = r.url.params
        genres = {v for k, v in q.multi_items() if k.startswith("types[")}
        depuis = int(q.get("created[gte]") or 0)
        tries = [e for e in reversed(self.evenements) if (not genres or e["type"] in genres) and e["created"] >= depuis]
        tries.sort(key=lambda e: -e["created"])  # stable : à la même seconde, le dernier créé d'abord
        apres = q.get("starting_after")
        if apres:
            tries = tries[[e["id"] for e in tries].index(apres) + 1:]
        n = int(q.get("limit") or 10)
        return httpx.Response(200, json={"object": "list", "data": tries[:n], "has_more": len(tries) > n})

    def __call__(self, r: httpx.Request):
        corps = {k: v[0] for k, v in parse_qs(r.content.decode()).items()}
        self.appels.append((r.method, r.url.path, corps, r.headers.get("idempotency-key")))
        p = r.url.path
        if r.method == "GET" and p == "/v1/events":
            return self.liste(r)
        if p == "/v1/customers":
            return httpx.Response(200, json={"id": "cus_1"})
        if p == "/v1/checkout/sessions":
            if self.creer != 200:
                return httpx.Response(self.creer, json={"error": {"message": "indisponible"}})
            if self.pendant_session:
                self.pendant_session()
            n = sum(1 for _, q, _, _ in self.appels if q == "/v1/checkout/sessions")
            return httpx.Response(200, json={"id": f"cs_{n}", "url": f"https://checkout.stripe.com/c/pay/cs_{n}"})
        if p.startswith("/v1/checkout/sessions/") and p.endswith("/expire"):
            if self.fermer != 200:
                return httpx.Response(self.fermer, json={"error": {"message": "Only open sessions can be expired."}})
            return httpx.Response(200, json={"id": p.split("/")[4], "status": "expired"})
        if r.method == "GET" and p.startswith("/v1/checkout/sessions/"):
            return httpx.Response(200, json={"id": p.split("/")[4], "status": self.etat})
        if r.method == "DELETE" and p.startswith("/v1/subscriptions/"):
            if self.annuler != 200:
                return httpx.Response(self.annuler, json={"error": {"message": "indisponible"}})
            return httpx.Response(200, json={"id": p.split("/")[3], "status": "canceled"})
        if p == "/v1/billing_portal/sessions":
            return httpx.Response(200, json={"url": "https://billing.stripe.com/p/session/1"})
        if p == "/v1/subscriptions/sub_1":
            return httpx.Response(200, json={"id": "sub_1", "default_payment_method": "pm_1"})
        if p == "/v1/invoices":
            return httpx.Response(200, json={"id": "in_1", "status": "draft"})
        if p == "/v1/invoiceitems" or p.endswith("/finalize"):
            return httpx.Response(200, json={"id": "ii_1"})
        if p.endswith("/pay"):
            if self.payer == "refus":
                return httpx.Response(402, json={"error": {"message": "Your card was declined."}})
            return httpx.Response(200, json={"id": "in_1", "status": self.payer})
        return httpx.Response(404, json={"error": {"message": "inconnu"}})


def signer(corps: bytes, t: int | None = None) -> str:
    t = t or int(time.time())
    return f"t={t},v1=" + hmac.new(SECRET.encode(), f"{t}.".encode() + corps, hashlib.sha256).hexdigest()


def evenement(t, genre: str, objet: dict, ident: str | None = None, cree: int | None = None):
    """Un événement de Stripe signé, envoyé à l'atelier. Chacun a son identifiant (comme chez Stripe), sauf `ident` donné :
    le même événement relivré ; `cree` : l'heure de sa création chez Stripe (created)."""
    e = {"id": ident or f"evt_{os.urandom(8).hex()}", "object": "event", "type": genre, "data": {"object": objet}}
    if cree is not None:
        e["created"] = cree
    corps = json.dumps(e).encode()
    return t.post("/stripe", content=corps, headers={"stripe-signature": signer(corps)})


@pytest.fixture
def atelier(tmp_path):
    faux = FauxStripe()
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db", "STRIPE_CLE": "sk_test_essai",
                                  "STRIPE_SIGNATURE": SECRET}, porte=PorteAlertes(), transport_stripe=httpx.MockTransport(faux)))
    t.stripe = faux
    nouveau_client(t)
    t.post("/atelier/clients/exemple/versions/1/activer", headers=MEGGA, json={"forcer": True})
    t.put("/atelier/forfaits", headers=MEGGA, json=CATALOGUE)
    t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={"forfait": "essentiel", "statut": "essai", "debut": AUJOURDHUI,
                                                                      "rythme": "annuel", "seuil_recharge": 250})
    return t


def test_signature():
    corps = b'{"a":1}'
    verifier_signature(corps, signer(corps), SECRET)
    for mauvais in ("", "t=1", signer(b"autre")):
        with pytest.raises(ValueError):
            verifier_signature(corps, mauvais, SECRET)
    with pytest.raises(ValueError):  # trop vieux : un rejeu ne passe pas
        verifier_signature(corps, signer(corps, int(time.time()) - 600), SECRET)


def test_formulaire_et_centimes():
    assert _aplatir({"a": {"b": [{"c": 1}]}, "d": True, "e": None}) == [("a[b][0][c]", "1"), ("d", "true")]
    assert centimes(232.5, "CHF") == 23250 and centimes(100, "JPY") == 100


def test_lien_puis_paiement(atelier):
    t = atelier
    r = t.post("/atelier/clients/exemple/stripe/lien", headers=MEGGA)
    assert r.status_code == 200 and r.json()["url"].startswith("https://checkout.stripe.com/")
    session = next(c for m, p, c, _ in t.stripe.appels if p == "/v1/checkout/sessions")
    assert session["mode"] == "subscription" and session["line_items[0][price_data][recurring][interval]"] == "year"
    assert session["line_items[0][price_data][unit_amount]"] == "278400"  # 232 × 12
    assert session["subscription_data[metadata][client]"] == "exemple" and session["line_items[0][price_data][currency]"] == "usd"
    # Le paiement : Stripe envoie l'événement, l'abonnement est relié et passe actif.
    # Relié mais pas encore payé : l'essai continue.
    evenement(t, "checkout.session.completed", {"mode": "subscription", "customer": "cus_1", "subscription": "sub_1",
                                               "payment_status": "unpaid", "metadata": {"client": "exemple"}})
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["abonnement"]["statut"] == "essai"
    assert evenement(t, "checkout.session.completed", {"mode": "subscription", "customer": "cus_1", "subscription": "sub_1",
                                                       "payment_status": "paid", "metadata": {"client": "exemple"}}).json() == {"recu": True}
    c = t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]
    assert c["abonnement"]["statut"] == "actif" and c["stripe"] == {
        "relie": True, "recharge_en_cours": False, "encaissement": "carte", "fin_prevue": None, "periode_fin": None,
        "mise_en_service_facturee": False, "deja_facture": True, "ecart_prix": None}
    # Déjà abonné par Stripe : un second lien créerait un second abonnement, payé deux fois.
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=MEGGA).status_code == 409
    # Un paiement refusé : en retard ; puis payé : actif ; résilié : parti.
    evenement(t, "invoice.payment_failed", {"customer": "cus_1", "metadata": {}})
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["abonnement"]["statut"] == "retard"
    evenement(t, "invoice.paid", {"customer": "cus_1", "metadata": {}})
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["abonnement"]["statut"] == "actif"
    assert t.post("/atelier/clients/exemple/stripe/portail", headers=MEGGA).json()["url"].startswith("https://billing.stripe.com/")
    evenement(t, "customer.subscription.deleted", {"id": "sub_1", "customer": "cus_1", "metadata": {}})
    c = t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]
    assert c["abonnement"]["statut"] == "parti" and not c["stripe"]["relie"]


def test_evenement_non_signe_refuse(atelier):
    corps = json.dumps({"type": "checkout.session.completed", "data": {"object": {}}}).encode()
    assert atelier.post("/stripe", content=corps, headers={"stripe-signature": "t=1,v1=00"}).status_code == 400
    assert atelier.post("/stripe", content=corps).status_code == 400


def test_recharge_sous_le_seuil(atelier):
    t = atelier
    t.post("/atelier/clients/exemple/stripe/lien", headers=MEGGA)
    evenement(t, "checkout.session.completed", {"mode": "subscription", "customer": "cus_1", "subscription": "sub_1",
                                               "payment_status": "paid", "metadata": {"client": "exemple"}})
    # 200 conversations dans le forfait, 4 consommées aujourd'hui : reste 196, sous le seuil de 250.
    r = t.post("/atelier/recharges/evaluer", headers=MEGGA).json()
    assert r == {"branche": True, "recharges": [{"client": "exemple", "resultat": "paid"}]}
    facture = next(c for m, p, c, _ in t.stripe.appels if m == "POST" and p == "/v1/invoices")
    assert facture["metadata[type]"] == "recharge" and facture["default_payment_method"] == "pm_1"
    assert facture["auto_advance"] == "false"  # un brouillon resté vide ne se finalise jamais seul
    ligne = next(c for m, p, c, _ in t.stripe.appels if p == "/v1/invoiceitems")
    assert ligne["amount"] == "12000" and ligne["invoice"] == "in_1"
    assert all(idem and idem.startswith("recharge-exemple-") for m, p, c, idem in t.stripe.appels if m == "POST" and p.startswith("/v1/invoice"))
    c = t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]
    assert c["enveloppe"] == 300 and c["recharges"]["nombre"] == 1
    # L'événement de la même facture ne la recompte pas.
    evenement(t, "invoice.paid", {"id": "in_1", "customer": "cus_1", "currency": "usd", "amount_paid": 12000,
                                  "metadata": {"type": "recharge", "client": "exemple", "conversations": "100"}})
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["enveloppe"] == 300
    # Une facture de recharge à zéro (un brouillon resté vide) n'ajoute rien.
    evenement(t, "invoice.paid", {"id": "in_vide", "customer": "cus_1", "currency": "usd", "amount_paid": 0,
                                  "metadata": {"type": "recharge", "client": "exemple", "conversations": "100"}})
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["enveloppe"] == 300
    # Encore sous le seuil, mais une tentative par heure au plus : rien de plus.
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == []


def test_recharge_refusee_puis_plafond(atelier):
    t = atelier
    t.stripe.payer = "refus"
    t.post("/atelier/clients/exemple/stripe/lien", headers=MEGGA)
    evenement(t, "checkout.session.completed", {"mode": "subscription", "customer": "cus_1", "subscription": "sub_1",
                                               "payment_status": "paid", "metadata": {"client": "exemple"}})
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "refusée"}]
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["enveloppe"] == 200  # rien de compté


def test_sans_stripe_et_droits(tmp_path):
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db"}, porte=PorteAlertes()))
    nouveau_client(t)
    t.put("/atelier/forfaits", headers=MEGGA, json=CATALOGUE)
    t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={"forfait": "essentiel", "debut": AUJOURDHUI})
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=MEGGA).status_code == 503
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json() == {"branche": False, "recharges": []}
    assert t.post("/stripe", content=b"{}").status_code == 503
    # Le client à travers la console passe (lot E4.3) : ici, Stripe n'est pas branché ; un jeton confié à un logiciel, jamais.
    assert t.post("/atelier/clients/exemple/stripe/lien", headers={**MEGGA, "x-megga-client": "exemple"}).status_code == 503
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=jeton_client(t)).status_code == 403


def test_le_client_voit_son_abonnement_et_paie_lui_meme(atelier):
    """Lot E4.3 : le client, à travers la console, lit son abonnement (jamais le revenu, le coût ni la marge de MEGGA), ouvre
    une seule session de paiement, puis son portail ; jamais ceux d'un autre client, jamais par un jeton de logiciel."""
    t = atelier
    client = {**MEGGA, "x-megga-client": "exemple"}
    vu = t.get("/atelier/clients/exemple/abonnement", headers=client).json()
    assert vu["forfait"] == "Essentiel" and vu["statut"] == "essai" and vu["rythme"] == "annuel" and vu["enveloppe"] == 200
    assert vu["stripe"] == {"relie": False, "encaissement": None, "fin_prevue": None} and vu["devise"] == "USD" and vu["peut_payer"] and not vu["peut_gerer"]
    assert not {"revenu", "cout", "marge"} & set(vu) and "seuil_recharge" not in json.dumps(vu)
    assert t.post("/atelier/clients/exemple/stripe/portail", headers=client).status_code == 409  # pas encore payé
    for chemin in ("stripe/lien", "stripe/portail"):
        assert t.post(f"/atelier/clients/exemple/{chemin}", headers=jeton_client(t)).status_code == 403
    retour = {"retour": "https://console.megga.ai/accueil/exemple/abonnement"}
    premier = t.post("/atelier/clients/exemple/stripe/lien", headers=client, json=retour).json()["url"]
    # Deux clics, deux onglets : la même session, jamais une seconde (deux abonnements payés).
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=client, json=retour).json()["url"] == premier
    sessions = [c for m, p, c, _ in t.stripe.appels if p == "/v1/checkout/sessions"]
    assert len(sessions) == 1 and sessions[0]["success_url"] == retour["retour"] and int(sessions[0]["expires_at"]) > time.time()
    # Un rythme changé par MEGGA entre-temps : une autre session, au nouveau prix ; l'ancienne ne resert plus.
    t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={"forfait": "essentiel", "rythme": "mensuel", "statut": "essai", "debut": AUJOURDHUI})
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=client, json=retour).status_code == 200
    assert len([p for _, p, _, _ in t.stripe.appels if p == "/v1/checkout/sessions"]) == 2
    # et l'ancienne est fermée chez Stripe : elle ne peut plus être payée en plus de la nouvelle.
    assert [p for _, p, _, _ in t.stripe.appels if p.endswith("/expire")] == ["/v1/checkout/sessions/cs_1/expire"]
    # Une adresse de retour qui n'est pas son écran : celle de MEGGA.
    t.post("/atelier/clients/exemple/stripe/portail", headers=client, json={"retour": "https://pieges.test/x"})
    evenement(t, "checkout.session.completed", {"mode": "subscription", "customer": "cus_1", "subscription": "sub_1",
                                               "payment_status": "paid", "metadata": {"client": "exemple"}})
    vu = t.get("/atelier/clients/exemple/abonnement", headers=client).json()
    assert vu["stripe"] == {"relie": True, "encaissement": "carte", "fin_prevue": None} and vu["peut_gerer"] and not vu["peut_payer"]
    assert t.post("/atelier/clients/exemple/stripe/portail", headers=client, json=retour).json()["url"].startswith("https://billing.stripe.com/")
    portail = [c for m, p, c, _ in t.stripe.appels if p == "/v1/billing_portal/sessions"][-1]
    assert portail["return_url"] == retour["retour"]
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=client).status_code == 409  # pas de second abonnement
    # Un second abonnement payé malgré tout n'écrase jamais le premier ; résilier l'autre ne touche pas le sien.
    t.stripe.annuler = 500  # Stripe en panne : le webhook répond 503, Stripe renverra l'événement
    second = {"mode": "subscription", "customer": "cus_1", "subscription": "sub_2", "payment_status": "paid",
              "metadata": {"client": "exemple", "forfait": "essentiel"}}
    assert evenement(t, "checkout.session.completed", second).status_code == 503
    t.stripe.annuler = 200
    assert evenement(t, "checkout.session.completed", second).status_code == 200
    # Il est annulé tout de suite chez Stripe (plus aucun prélèvement) ; le premier abonnement n'est jamais touché.
    annules = [(m, p) for m, p, _, _ in t.stripe.appels if m == "DELETE"]
    assert annules == [("DELETE", "/v1/subscriptions/sub_2")] * 2
    # Un abonnement d'un autre produit (sans forfait de nos liens) n'est jamais annulé.
    evenement(t, "checkout.session.completed", {**second, "subscription": "sub_3", "metadata": {"client": "exemple"}})
    assert len([m for m, _, _, _ in t.stripe.appels if m == "DELETE"]) == 2
    evenement(t, "invoice.payment_failed", {"customer": "cus_1", "subscription": "sub_2", "metadata": {}})
    evenement(t, "customer.subscription.updated", {"id": "sub_2", "customer": "cus_1", "status": "past_due", "metadata": {}})
    evenement(t, "customer.subscription.deleted", {"id": "sub_2", "customer": "cus_1", "metadata": {}})
    c = t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]
    assert c["stripe"]["relie"] and c["abonnement"]["statut"] == "actif"
    autre = {"id": "autre-client", "entreprise": "Autre", "zone": "europe", "numero_id": "100000000000099"}
    assert t.post("/atelier/clients", headers=MEGGA, json={"gabarit": "generaliste", "client": autre, "nom_agent": "Max"}).status_code == 201
    chez_autre = {**MEGGA, "x-megga-client": "autre-client"}
    for chemin in ("stripe/lien", "stripe/portail"):
        assert t.post(f"/atelier/clients/exemple/{chemin}", headers=chez_autre).status_code == 404
    assert t.get("/atelier/clients/exemple/abonnement", headers=chez_autre).status_code == 404
    assert t.get("/atelier/clients/autre-client/abonnement", headers=chez_autre).status_code == 404  # aucun abonnement


def test_une_session_deja_payee_n_en_ouvre_pas_une_autre_et_le_webhook_n_est_jamais_efface(atelier):
    t = atelier
    client = {**MEGGA, "x-megga-client": "exemple"}
    t.post("/atelier/clients/exemple/stripe/lien", headers=client)
    t.stripe.fermer, t.stripe.etat = 400, "complete"
    # Déjà payée, la session ne se ferme plus : le forfait ne change pas sous ce qui vient d'être payé.
    mensuel = {"forfait": "essentiel", "rythme": "mensuel", "statut": "essai", "debut": AUJOURDHUI}
    assert t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json=mensuel).status_code == 409
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["abonnement"]["rythme"] == "annuel"
    # Le prix du catalogue change ; l'ancienne session, déjà payée : 409, aucune nouvelle session.
    plus_cher = json.loads(json.dumps(CATALOGUE))
    plus_cher["forfaits"][[f["id"] for f in plus_cher["forfaits"]].index("essentiel")]["prix_mensuel"] = 999
    assert t.put("/atelier/forfaits", headers=MEGGA, json=plus_cher).status_code == 200
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=client).status_code == 409
    t.stripe.etat = "open"  # pas fermée et toujours payable (Stripe en panne) : refus aussi, jamais deux sessions payables
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=client).status_code == 502
    assert len([p for _, p, _, _ in t.stripe.appels if p == "/v1/checkout/sessions"]) == 1
    # Fermée de son côté (expirée) : une nouvelle session ; le webhook qui relie un abonnement au même moment reste écrit.
    t.stripe.etat = "expired"
    t.stripe.pendant_session = lambda: evenement(t, "checkout.session.completed", {
        "mode": "subscription", "customer": "cus_1", "subscription": "sub_1", "payment_status": "paid", "metadata": {"client": "exemple"}})
    # La nouvelle session n'est pas rendue (409) et se ferme : elle ne sera jamais payée en plus.
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=client).status_code == 409
    c = t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]
    assert c["stripe"]["relie"]
    assert [p for _, p, _, _ in t.stripe.appels if p.endswith("/expire")][-1] == "/v1/checkout/sessions/cs_2/expire"


def test_un_client_qui_paie_autrement_ne_paie_pas_par_carte(atelier):
    t = atelier
    client = {**MEGGA, "x-megga-client": "exemple"}
    t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={"forfait": "essentiel", "statut": "actif", "debut": AUJOURDHUI})
    assert not t.get("/atelier/clients/exemple/abonnement", headers=client).json()["peut_payer"]
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=client).status_code == 409


def test_un_ancien_paiement_rejoue_apres_une_resiliation_ne_reactive_rien(atelier):
    t = atelier
    paye = {"mode": "subscription", "customer": "cus_1", "subscription": "sub_1", "payment_status": "paid",
            "metadata": {"client": "exemple", "forfait": "essentiel"}}
    evenement(t, "checkout.session.completed", paye)
    evenement(t, "customer.subscription.deleted", {"id": "sub_1", "customer": "cus_1", "metadata": {}})
    # Stripe renvoie encore, des heures plus tard, le paiement et la facture de l'abonnement résilié.
    evenement(t, "checkout.session.completed", paye)
    evenement(t, "invoice.paid", {"customer": "cus_1", "subscription": "sub_1", "metadata": {}})
    c = t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]
    assert c["abonnement"]["statut"] == "parti" and not c["stripe"]["relie"]
    assert not [m for m, _, _, _ in t.stripe.appels if m == "DELETE"]  # déjà résilié : rien à annuler


def test_une_session_en_cours_ailleurs_n_en_ouvre_pas_une_seconde(atelier, tmp_path, monkeypatch):
    """Un autre processus de l'atelier crée la session (réservation en base) : on l'attend, jamais une seconde à côté ;
    une réservation abandonnée (processus tombé) n'est plus tenue après RESERVEE_S."""
    from atelier import routes_stripe
    from atelier.forfaits import Abonnements

    monkeypatch.setattr(routes_stripe, "ATTENTES", 1)
    t = atelier
    base = Abonnements(f"sqlite:///{tmp_path}/a.db")
    client = {**MEGGA, "x-megga-client": "exemple"}
    base.fusionner_stripe("exemple", {"reservee": time.time()})  # l'autre processus est en train de créer
    r = t.post("/atelier/clients/exemple/stripe/lien", headers=client)
    assert r.status_code == 409 and "réessayez" in r.json()["erreur"]
    assert not [p for _, p, _, _ in t.stripe.appels if p == "/v1/checkout/sessions"]
    base.fusionner_stripe("exemple", {"reservee": time.time() - routes_stripe.RESERVEE_S - 1})  # abandonnée
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=client).status_code == 200
    assert base.stripe("exemple").get("reservee") is None  # libérée après la création


def test_les_ecritures_gardees(atelier, tmp_path):
    """Réservation rendue après une erreur de Stripe ; la résiliation d'un autre abonnement, ou d'un abonnement étranger,
    ne touche pas le client ; l'échec d'une ancienne facture de recharge n'efface pas la recharge en cours."""
    from atelier.forfaits import Abonnements

    t = atelier
    base = Abonnements(f"sqlite:///{tmp_path}/a.db")
    client = {**MEGGA, "x-megga-client": "exemple"}
    t.stripe.creer = 500
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=client).status_code == 502
    assert base.stripe("exemple").get("reservee") is None  # rendue malgré l'erreur
    t.stripe.creer = 200
    # Sans abonnement relié, la résiliation d'un abonnement qui n'est pas de nos liens ne le fait pas partir.
    evenement(t, "customer.subscription.deleted", {"id": "sub_9", "customer": "cus_1", "metadata": {}})
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["abonnement"]["statut"] == "essai"
    evenement(t, "checkout.session.completed", {"mode": "subscription", "customer": "cus_1", "subscription": "sub_1",
                                               "payment_status": "paid", "metadata": {"client": "exemple", "forfait": "essentiel"}})
    evenement(t, "customer.subscription.deleted", {"id": "sub_2", "customer": "cus_1", "metadata": {"forfait": "essentiel"}})
    c = t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]
    assert c["abonnement"]["statut"] == "actif" and c["stripe"]["relie"]
    base.fusionner_stripe("exemple", {"recharge_en_cours": {"facture": "in_neuve", "quand": time.time()}})
    evenement(t, "invoice.payment_failed", {"id": "in_vieille", "customer": "cus_1", "metadata": {"type": "recharge", "client": "exemple"}})
    assert base.stripe("exemple")["recharge_en_cours"]["facture"] == "in_neuve"
    evenement(t, "invoice.payment_failed", {"id": "in_neuve", "customer": "cus_1", "metadata": {"type": "recharge", "client": "exemple"}})
    assert base.stripe("exemple")["recharge_en_cours"] is None


class _Litestream(BaseHTTPRequestHandler):
    """La socket de contrôle de Litestream, réduite à POST /sync (noyau/base_locale.py, confirmer)."""

    reponse: dict = {}
    appels: list = []

    def do_POST(self):  # noqa: N802
        _Litestream.appels.append(json.loads(self.rfile.read(int(self.headers["content-length"]))))
        corps = json.dumps(_Litestream.reponse).encode()
        self.send_response(200)
        self.send_header("content-length", str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def log_message(self, *_):
        pass


def test_sous_l_option_b_un_evenement_n_est_acquitte_qu_apres_sa_recopie(atelier, tmp_path, monkeypatch):
    """Phase 3 de la base (ADR-015) : sous l'option B, un événement de Stripe n'est acquitté qu'après sa recopie confirmée
    dans R2 ; sinon 503, et Stripe le renvoie."""
    import socketserver
    import tempfile
    import threading

    chemin = os.path.join(tempfile.mkdtemp(prefix="ls"), "l.sock")  # un chemin de socket court (104 octets sur macOS)

    class Serveur(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
        daemon_threads = True

        def get_request(self):  # BaseHTTPRequestHandler attend une adresse de client
            requete, _ = super().get_request()
            return requete, ("litestream", 0)

    # Le rattrapage du démarrage d'abord (phase 5) : sinon les 503 qui suivent seraient ceux de la route encore fermée, pas
    # ceux de la recopie (relecture de la phase 5).
    assert evenement(atelier, "invoice.paid", {"customer": "cus_1", "metadata": {}}).status_code == 200
    monkeypatch.setenv("MEGGA_RECOPIE", "1")
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path}/a.db")
    monkeypatch.setenv("MEGGA_LITESTREAM_SOCKET", chemin)
    non_confirmee = {"erreur": "recopie non confirmée"}
    # Litestream injoignable : refusé.
    r = evenement(atelier, "invoice.paid", {"customer": "cus_1", "metadata": {}})
    assert r.status_code == 503 and r.json() == non_confirmee
    serveur = Serveur(chemin, _Litestream)
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    try:
        _Litestream.appels = []
        _Litestream.reponse = {"txid": 9, "replicated_txid": 7}  # pas encore dans R2
        r = evenement(atelier, "invoice.paid", {"customer": "cus_1", "metadata": {}})
        assert r.status_code == 503 and r.json() == non_confirmee
        _Litestream.reponse = {"txid": 9, "replicated_txid": 9}
        r = evenement(atelier, "invoice.paid", {"customer": "cus_1", "metadata": {}})
        assert r.status_code == 200 and r.json() == {"recu": True}
        assert _Litestream.appels[-1]["wait"] is True and _Litestream.appels[-1]["path"] == f"{tmp_path}/a.db"
    finally:
        serveur.shutdown()
        serveur.server_close()
