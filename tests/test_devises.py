"""Plusieurs devises (07.12.2026) : la devise de chaque entreprise, un prix saisi par devise, les factures et leur taux."""

import asyncio
import time
from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient

from atelier import devises
from atelier.app import creer as creer_atelier
from atelier.forfaits import Abonnement, Abonnements, Catalogue, prix_du_mois, prix_en, vue
from atelier.stripe import Stripe
from test_forfaits import CATALOGUE, ESSENTIEL
from test_alertes import PorteAlertes
from test_lot5 import ADMIN, MEGGA, nouveau_client
from test_releve import AUJOURDHUI
from test_stripe import FauxStripe, evenement

PRIX = {"CHF": 180, "EUR": 170, "USD": 200}
TROIS = {**CATALOGUE, "forfaits": [{**ESSENTIEL, "prix_devises": PRIX,
                                    "recharge": {"conversations": 100, "prix_devises": {"CHF": 90, "EUR": 85}}}]}


def test_devise_proposee_d_apres_le_pays():
    assert [devises.proposee(p) for p in ("CH", "li", "FR", "DE", "BG", "MC", "US", "GB", "JP", None, "")] == [
        "CHF", "CHF", "EUR", "EUR", "EUR", "EUR", "USD", "CHF", "CHF", "CHF", "CHF"]
    # La fiche d'abord, puis la devise du catalogue d'avant si elle se vend, puis le pays.
    assert devises.de("USD", "CH", "EUR") == "USD"
    assert devises.de(None, "FR", "USD") == "USD" and devises.de("", "FR", "CHF") == "CHF"
    assert devises.de(None, "FR", "GBP") == "EUR" and devises.de(None, "FR", None) == "EUR" and devises.de("GBP", "US", "JPY") == "USD"


@pytest.fixture
def atelier(tmp_path):
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db"}, porte=PorteAlertes()))
    nouveau_client(t)
    return t


def test_la_devise_dans_la_fiche_sinon_celle_du_catalogue_sinon_celle_du_pays(atelier):
    t = atelier
    lu = t.get("/atelier/clients/exemple", headers=MEGGA).json()
    assert lu["fiche"]["devise"] is None and lu["devise"] == "USD"  # ni devise ni pays : celle du catalogue (USD par défaut)
    t.put("/atelier/clients/exemple/pays", headers=MEGGA, json={"pays": "FR"})
    assert t.get("/atelier/clients/exemple", headers=MEGGA).json()["devise"] == "USD"  # le catalogue passe avant le pays
    # Un catalogue dans une devise qu'on ne vend pas : la proposition du pays.
    assert t.put("/atelier/forfaits", headers=MEGGA, json={**CATALOGUE, "devise": "GBP"}).status_code == 200
    assert t.get("/atelier/clients/exemple", headers=MEGGA).json()["devise"] == "EUR"
    assert t.get("/atelier/clients", headers=MEGGA).json()["clients"][0]["devise"] == "EUR"
    assert t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"devise": "USD"}).json()["fiche"]["devise"] == "USD"
    lu = t.get("/atelier/clients/exemple", headers=MEGGA).json()
    assert lu["fiche"]["devise"] == "USD" and lu["devise"] == "USD" and lu["pays"] == "FR"
    for faux in ("GBP", "usd", 1):
        assert t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"devise": faux}).status_code == 422, faux
    # Vidée : celle du catalogue revient (ici GBP, qu'on ne vend pas : le pays).
    t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"devise": None})
    assert t.get("/atelier/clients/exemple", headers=MEGGA).json()["devise"] == "EUR"


def test_un_catalogue_d_avant_garde_sa_devise_unique():
    c = Catalogue.model_validate(CATALOGUE)  # devise USD, prix_mensuel 290, recharge 120 : rien d'autre
    f = c.forfaits[0]
    assert f.prix_devises == {"USD": 290} and f.recharge.prix_devises == {"USD": 120}
    assert prix_en(f, "USD") == 290 and prix_en(f, "CHF") is None and prix_en(f.recharge, "EUR") is None
    assert prix_du_mois(f, "annuel", "CHF") is None and prix_du_mois(f, "annuel", "USD") == 232
    assert prix_du_mois(f, "mensuel") == 290  # l'ancien appel, sans devise
    # Les prix saisis par devise font foi ; celui de la devise du catalogue se reporte sur l'ancien champ.
    n = Catalogue.model_validate(TROIS).forfaits[0]
    assert n.prix_devises == PRIX and n.prix_mensuel == 200 and n.recharge.prix_devises == {"CHF": 90, "EUR": 85}
    assert n.recharge.prix == 0  # pas de prix en USD : l'ancien champ n'en invente pas
    with pytest.raises(ValueError):
        Catalogue.model_validate({**CATALOGUE, "forfaits": [{**ESSENTIEL, "prix_devises": {"GBP": 1}}]})
    with pytest.raises(ValueError):
        Catalogue.model_validate({**CATALOGUE, "forfaits": [{**ESSENTIEL, "prix_devises": {"CHF": -1}}]})


def test_les_prix_des_autres_devises_arrivent_quand_on_les_saisit(atelier):
    t = atelier
    t.post("/atelier/clients/exemple/versions/1/activer", headers=MEGGA, json={"forcer": True})
    assert t.put("/atelier/forfaits", headers=MEGGA, json=CATALOGUE).status_code == 200  # d'avant : USD seulement
    assert t.get("/atelier/forfaits", headers=MEGGA).json()["forfaits"][0]["prix_devises"] == {"USD": 290}
    t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"devise": "CHF"})
    t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={"forfait": "essentiel", "statut": "actif", "debut": AUJOURDHUI})
    c = t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]
    # Le client est réglé en CHF : aucun prix en CHF, rien de compté, jamais un prix converti.
    assert c["devise"] == "CHF" and c["prix_manquant"] and c["revenu"] == 0 and c["revenu_par_devise"] == {}
    assert t.put("/atelier/forfaits", headers=MEGGA, json=TROIS).status_code == 200
    c = t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]
    assert c["devise"] == "CHF" and not c["prix_manquant"] and c["revenu"] == 180 and c["revenu_par_devise"] == {"CHF": 180}
    # Une recharge ajoutée à la main : dans la devise du client.
    t.post("/atelier/clients/exemple/recharges", headers=MEGGA, json={"conversations": 100, "prix": 90})
    v = t.get("/atelier/abonnements", headers=MEGGA).json()
    assert v["clients"][0]["revenu"] == 270 and v["totaux"]["revenu_par_devise"] == {"CHF": 270}
    f = t.get("/atelier/factures", headers=MEGGA).json()["factures"]
    assert [(x["genre"], x["devise"], x["montant"], x["reglement"]) for x in f] == [("recharge", "CHF", 90, None)]
    # Son abonnement, tel que le client le voit : dans sa devise.
    vu = t.get("/atelier/clients/exemple/abonnement", headers=MEGGA).json()
    assert vu["devise"] == "CHF" and vu["prix_du_mois"] == 180


def test_vue_par_devise_et_marge_dans_la_devise_du_releve():
    cat = Catalogue.model_validate(TROIS)
    abos = {"a": Abonnement(forfait="essentiel", statut="actif", debut="2026-11-01"),
            "b": Abonnement(forfait="essentiel", statut="actif", debut="2026-11-01")}
    releve = {"devise": "USD", "clients": [{"id": "a", "jours": {"2026-11-02": {"personnes": 3, "cout": 10}}}]}
    # Une recharge d'avant, sans devise : celle du catalogue (USD), à côté du forfait en EUR.
    recharges = [{"client": "a", "quand": 1793750400.0, "conversations": 100, "prix": 120}]
    v = vue(cat, abos, recharges, releve, date(2026, 11, 20), None, {"a": "EUR", "b": "USD"})
    a, b = v["clients"]
    assert a["devise"] == "EUR" and a["revenu"] == 170 and a["revenu_par_devise"] == {"EUR": 170, "USD": 120}
    assert a["marge"] is None  # deux devises, et le relevé en USD : la console convertit
    # Les recharges se comptent par devise : aucune dans la devise du client, une en USD.
    assert a["recharges"]["prix"] == 0 and a["recharges"]["prix_par_devise"] == {"USD": 120}
    assert b["recharges"] == {"nombre": 0, "conversations": 0, "prix": 0, "prix_par_devise": {}}
    assert b["devise"] == "USD" and b["revenu"] == 200 and b["marge"] == 200
    assert v["totaux"]["revenu_par_devise"] == {"EUR": 170, "USD": 320} and v["totaux"]["revenu"] is None


def test_les_factures_de_stripe_une_fois_chacune(tmp_path):
    faux = FauxStripe()
    from test_stripe import SECRET

    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db", "STRIPE_CLE": "sk_test_essai",
                                  "STRIPE_SIGNATURE": SECRET}, porte=PorteAlertes(), transport_stripe=httpx.MockTransport(faux)))
    nouveau_client(t)
    t.put("/atelier/forfaits", headers=MEGGA, json=TROIS)
    t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"devise": "EUR"})
    t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={"forfait": "essentiel", "statut": "essai", "debut": AUJOURDHUI})
    # Le lien de paiement : au prix saisi en EUR, en EUR.
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=MEGGA).status_code == 200
    session = next(c for m, p, c, _ in faux.appels if p == "/v1/checkout/sessions")
    assert session["line_items[0][price_data][currency]"] == "eur" and session["line_items[0][price_data][unit_amount]"] == "17000"
    evenement(t, "checkout.session.completed", {"mode": "subscription", "subscription": "sub_1", "customer": "cus_1",
                                                "payment_status": "paid", "metadata": {"client": "exemple"}})
    facture = {"id": "in_9", "customer": "cus_1", "subscription": "sub_1", "currency": "eur", "amount_paid": 17000,
               "amount_due": 17000, "status_transitions": {"paid_at": 1796000000}}
    refusee = {**facture, "amount_paid": 0}
    assert evenement(t, "invoice.payment_failed", refusee).status_code == 200
    assert evenement(t, "invoice.paid", facture).status_code == 200
    assert evenement(t, "invoice.paid", facture).status_code == 200  # relivrée sous un autre identifiant
    assert evenement(t, "invoice.payment_failed", refusee).status_code == 200  # arrivée en retard : jamais refusée après payée
    base = Abonnements(f"sqlite:///{tmp_path}/a.db")
    lues = base.factures(0)
    assert [(x["id"], x["statut"], x["devise"], x["montant"], x["genre"], x["forfait"]) for x in lues] == [
        ("in_9", "payee", "EUR", 170.0, "abonnement", "essentiel")]
    assert lues[0]["quand"] == 1796000000
    # Une facture d'essai à zéro n'est pas une rentrée.
    evenement(t, "invoice.paid", {**facture, "id": "in_0", "amount_paid": 0})
    assert [x["id"] for x in base.factures(0)] == ["in_9"]


class Reglements:
    """Le faux Stripe des règlements : une facture d'avant (charge), et une d'après la version basil (invoice_payments)."""

    def __init__(self):
        self.appels = []

    def __call__(self, r: httpx.Request):
        p = r.url.path
        self.appels.append(p)
        if p == "/v1/invoices/in_ancienne":
            return httpx.Response(200, json={"id": "in_ancienne", "charge": "ch_1"})
        if p == "/v1/invoices/in_basil":
            return httpx.Response(200, json={"id": "in_basil"})
        if p == "/v1/invoices/in_attente":
            return httpx.Response(200, json={"id": "in_attente"})
        if p == "/v1/invoice_payments":
            if r.url.params.get("invoice") == "in_basil":
                return httpx.Response(200, json={"data": [{"status": "paid", "payment": {"type": "payment_intent", "payment_intent": "pi_2"}}]})
            return httpx.Response(200, json={"data": []})
        if p == "/v1/payment_intents/pi_2":
            return httpx.Response(200, json={"id": "pi_2", "latest_charge": "ch_2"})
        if p == "/v1/charges/ch_1":
            assert r.url.params.get("expand[0]") == "balance_transaction"
            return httpx.Response(200, json={"balance_transaction": {"amount": 16000, "currency": "chf", "exchange_rate": 0.941176}})
        if p == "/v1/charges/ch_2":
            return httpx.Response(200, json={"balance_transaction": {"amount": 18000, "currency": "chf", "exchange_rate": None}})
        return httpx.Response(404, json={"error": {"message": "inconnu"}})


def test_le_reglement_se_lit_dans_la_transaction_du_paiement():
    s = Stripe("sk_test_essai", httpx.MockTransport(Reglements()))
    assert asyncio.run(s.reglement("in_ancienne")) == {"devise": "CHF", "montant": 160.0, "taux": 0.941176}
    assert asyncio.run(s.reglement("in_basil")) == {"devise": "CHF", "montant": 180.0, "taux": 1.0}  # même devise
    assert asyncio.run(s.reglement("in_attente")) is None  # pas encore payée : relue plus tard


def test_les_factures_gardent_leur_reglement(tmp_path):
    faux = Reglements()
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db", "STRIPE_CLE": "sk_test_essai",
                                  "STRIPE_SIGNATURE": "whsec_essai"}, porte=PorteAlertes(), transport_stripe=httpx.MockTransport(faux)))
    nouveau_client(t)
    base = Abonnements(f"sqlite:///{tmp_path}/a.db")
    for fid, quand in (("in_ancienne", 1796000000.0), ("in_attente", 1796000100.0)):
        base.noter_facture({"id": fid, "client": "exemple", "quand": quand, "genre": "abonnement", "statut": "payee",
                            "devise": "EUR", "montant": 170.0, "forfait": "essentiel"})
    lues = {f["id"]: f for f in t.get("/atelier/factures?jours=400", headers=MEGGA).json()["factures"]}
    assert lues["in_ancienne"]["reglement"] == {"devise": "CHF", "montant": 160.0, "taux": 0.941176}
    assert lues["in_attente"]["reglement"] is None
    lus = len(faux.appels)
    t.get("/atelier/factures?jours=400", headers=MEGGA)
    assert "/v1/charges/ch_1" not in faux.appels[lus:]  # gardé : jamais relu
    # Sans règlement trouvé (aucun paiement par carte) : essayée une fois, puis relue un jour plus tard au plus tôt.
    assert "/v1/invoices/in_attente" not in faux.appels[lus:]
    assert base.sans_reglement(5) == [] and base.sans_reglement(5, time.time() + 86_401) == ["in_attente"]
    assert "reglement_essaye" not in lues["in_attente"]
    base.poser_reglement("in_ancienne", "USD", 1.0, 2.0)  # jamais réécrit
    assert base.factures(0)[1]["taux"] == 0.941176
    assert t.get("/atelier/factures", headers={"authorization": "Bearer x"}).status_code in (401, 403)


def test_stripe_injoignable_les_factures_se_rendent_sans_reglement(tmp_path):
    def coupe(requete: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("injoignable", request=requete)

    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db", "STRIPE_CLE": "sk_test_essai",
                                  "STRIPE_SIGNATURE": "whsec_essai"}, porte=PorteAlertes(), transport_stripe=httpx.MockTransport(coupe)))
    nouveau_client(t)
    Abonnements(f"sqlite:///{tmp_path}/a.db").noter_facture({"id": "in_1", "client": "exemple", "quand": time.time(), "genre": "abonnement",
                                                             "statut": "payee", "devise": "EUR", "montant": 170.0, "forfait": "essentiel"})
    r = t.get("/atelier/factures", headers=MEGGA)
    assert r.status_code == 200
    assert [(f["id"], f["reglement"]) for f in r.json()["factures"]] == [("in_1", None)]


def test_un_client_d_avant_garde_la_devise_du_catalogue_son_prix_et_son_lien(tmp_path):
    """Au déploiement : un client sans devise dans sa fiche, en France, avec le catalogue d'avant en USD, reste en USD."""
    faux = FauxStripe()
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db", "STRIPE_CLE": "sk_test_essai",
                                  "STRIPE_SIGNATURE": "whsec_essai"}, porte=PorteAlertes(), transport_stripe=httpx.MockTransport(faux)))
    nouveau_client(t)
    t.post("/atelier/clients/exemple/versions/1/activer", headers=MEGGA, json={"forcer": True})
    assert t.put("/atelier/forfaits", headers=MEGGA, json=CATALOGUE).status_code == 200  # USD, un seul prix
    t.put("/atelier/clients/exemple/pays", headers=MEGGA, json={"pays": "FR"})
    t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={"forfait": "essentiel", "statut": "essai", "debut": AUJOURDHUI})
    lu = t.get("/atelier/clients/exemple", headers=MEGGA).json()
    # L'abonnement écrit la devise du moment dans la fiche : USD, celle du catalogue d'avant, jamais l'EUR du pays.
    assert lu["fiche"]["devise"] == "USD" and lu["pays"] == "FR" and lu["devise"] == "USD"
    c = t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]
    assert c["devise"] == "USD" and not c["prix_manquant"]
    vu = t.get("/atelier/clients/exemple/abonnement", headers=MEGGA).json()
    assert vu["devise"] == "USD" and vu["prix_du_mois"] == 290 and vu["peut_payer"]
    r = t.post("/atelier/clients/exemple/stripe/lien", headers=MEGGA)
    assert r.status_code == 200
    session = next(corps for m, p, corps, _ in faux.appels if p == "/v1/checkout/sessions")
    assert session["line_items[0][price_data][currency]"] == "usd" and session["line_items[0][price_data][unit_amount]"] == "29000"


def test_la_devise_ne_change_plus_des_qu_on_paie(tmp_path):
    """Un abonnement ou une facture payée : la devise effective reste ; l'écrire telle quelle passe, le pays ne la change pas."""
    url = f"sqlite:///{tmp_path}/a.db"
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": url}, porte=PorteAlertes()))
    nouveau_client(t)
    assert t.put("/atelier/forfaits", headers=MEGGA, json={**CATALOGUE, "devise": "GBP"}).status_code == 200  # le pays décide
    t.put("/atelier/clients/exemple/pays", headers=MEGGA, json={"pays": "FR"})
    t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={"forfait": "essentiel", "statut": "actif", "debut": AUJOURDHUI})
    r = t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"devise": "CHF"})
    assert r.status_code == 409 and "EUR" in r.json()["erreur"]
    assert t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"devise": None}).status_code == 200  # toujours EUR
    assert t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"devise": "EUR", "ville": "Lyon"}).status_code == 200
    t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"devise": None})
    # Un autre pays : la devise du moment entre dans la fiche avant, et reste.
    assert t.put("/atelier/clients/exemple/pays", headers=MEGGA, json={"pays": "US"}).status_code == 200
    lu = t.get("/atelier/clients/exemple", headers=MEGGA).json()
    assert lu["pays"] == "US" and lu["fiche"]["devise"] == "EUR" and lu["devise"] == "EUR"
    assert t.put("/atelier/clients/exemple/pays", headers=MEGGA, json={"pays": "XX"}).status_code == 422
    # L'abonnement retiré, une facture payée suffit.
    assert t.delete("/atelier/clients/exemple/abonnement", headers=MEGGA).status_code == 200
    assert t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"devise": "USD"}).status_code == 200  # rien payé
    Abonnements(url).noter_facture({"id": "in_1", "client": "exemple", "quand": time.time(), "genre": "recharge",
                                    "statut": "payee", "devise": "USD", "montant": 90.0, "forfait": None})
    assert t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"devise": "CHF"}).status_code == 409
    assert t.get("/atelier/clients/exemple", headers=MEGGA).json()["devise"] == "USD"


def test_la_devise_d_un_payeur_ne_suit_plus_le_catalogue(tmp_path):
    """L'abonnement écrit la devise dans la fiche ; un payeur d'avant sans devise la reçoit quand celle du catalogue change."""
    url = f"sqlite:///{tmp_path}/a.db"
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": url}, porte=PorteAlertes()))
    nouveau_client(t)
    assert t.put("/atelier/forfaits", headers=MEGGA, json={**CATALOGUE, "devise": "CHF"}).status_code == 200
    t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={"forfait": "essentiel", "statut": "actif", "debut": AUJOURDHUI})
    assert t.get("/atelier/clients/exemple", headers=MEGGA).json()["fiche"]["devise"] == "CHF"
    # Un payeur sans devise dans sa fiche (une facture payée d'avant ce changement) : figé au changement du catalogue.
    t.delete("/atelier/clients/exemple/abonnement", headers=MEGGA)
    t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"devise": None})
    Abonnements(url).noter_facture({"id": "in_1", "client": "exemple", "quand": time.time(), "genre": "recharge",
                                    "statut": "payee", "devise": "CHF", "montant": 90.0, "forfait": None})
    assert t.get("/atelier/clients/exemple", headers=MEGGA).json()["fiche"]["devise"] is None
    assert t.put("/atelier/forfaits", headers=MEGGA, json={**CATALOGUE, "devise": "EUR"}).status_code == 200
    lu = t.get("/atelier/clients/exemple", headers=MEGGA).json()
    assert lu["fiche"]["devise"] == "CHF" and lu["devise"] == "CHF"
