"""La facturation des entreprises (25.12.2026) : contrat, abonnement payé sur facture, changement de prix, résiliation,
factures, retard. Sans réseau : un faux Stripe qui garde ses abonnements et ses factures."""

import json
import time
from urllib.parse import parse_qsl

import httpx
import pytest
from fastapi.testclient import TestClient

from atelier import alertes, routes_stripe
from atelier.app import creer as creer_atelier
from atelier.forfaits import SUR_CONTRAT, Abonnement, Abonnements, Contrat
from atelier.routes_facturation import facture_vue
from atelier.stripe import fin_de
from test_alertes import PorteAlertes
from test_forfaits import CATALOGUE
from test_lot5 import ADMIN, MEGGA, conf_exemple, jeton_client
from test_releve import AUJOURDHUI
from test_stripe import SECRET, evenement

CLIENT = {**MEGGA, "x-megga-client": "exemple"}
FIN = int(time.time()) + 20 * 86400
CONTRAT = {"nom": "Entreprise", "prix_mensuel": 3500, "conversations": 5000, "mise_en_service": 7500, "echeance_jours": 45,
           "bon_de_commande": "PO-2027-14", "recharge": {"conversations": 1000, "prix": 600}}
ABO = {"rythme": "mensuel", "statut": "essai", "debut": AUJOURDHUI}
B = "/atelier/clients/exemple"


class StripeQuiGarde:
    """Les abonnements et les factures d'un compte Stripe d'essai, avec ses refus et ses clés d'idempotence."""

    def __init__(self):
        self.appels, self.abonnements, self.factures, self.cles = [], {}, {}, {}
        self.en_panne: dict[str, int] = {}  # le chemin : la réponse
        self.apres = None  # appelé après la création d'un abonnement (une coupure, un autre geste au même moment)

    def corps(self, methode, chemin):
        return [c for m, p, c, _ in self.appels if m == methode and p == chemin]

    def __call__(self, r: httpx.Request):
        c, p, cle = dict(parse_qsl(r.content.decode(), keep_blank_values=True)), r.url.path.removeprefix("/v1"), r.headers.get("idempotency-key")
        self.appels.append((r.method, p, c, cle))
        if p in self.en_panne:
            return httpx.Response(self.en_panne[p], json={"error": {"message": "indisponible"}})
        if cle and cle in self.cles:
            return httpx.Response(200, json=self.cles[cle])
        rendu = self.repondre(r, c, p)
        if rendu is None:
            return httpx.Response(404, json={"error": {"message": f"No such object: {p}"}})
        if cle:
            self.cles[cle] = json.loads(json.dumps(rendu))
        if self.apres and r.method == "POST" and p == "/subscriptions":
            self.apres()
        return httpx.Response(200, json=rendu)

    def repondre(self, r, c, p):
        m, morceaux = r.method, p.strip("/").split("/")
        if p == "/events":
            return {"data": [], "has_more": False}
        if p == "/customers":
            return {"id": "cus_1"}
        if p.startswith("/customers/"):
            return {"id": morceaux[1]}
        if p == "/products":
            return {"id": "prod_" + str(len(self.appels))}
        if p == "/checkout/sessions":
            return {"id": f"cs_{len(self.appels)}", "url": "https://checkout.stripe.com/c/pay/1"}
        if p.endswith("/expire"):
            return {"id": morceaux[2], "status": "expired"}
        if p == "/subscriptions" and m == "GET":
            return {"data": [a for a in self.abonnements.values() if a["status"] != "canceled" and a["customer"] == r.url.params["customer"]]}
        if p == "/subscriptions":
            ident = f"sub_{len(self.abonnements) + 1}"
            self.abonnements[ident] = {
                "id": ident, "customer": c["customer"], "status": "active", "collection_method": c["collection_method"],
                "metadata": {k[9:-1]: v for k, v in c.items() if k.startswith("metadata[")},
                "items": {"data": [{"id": "si_1", "price": {"id": "price_1"}, "current_period_end": FIN}]}}
            return self.abonnements[ident]
        if morceaux[0] == "subscriptions" and morceaux[1] in self.abonnements:
            a = self.abonnements[morceaux[1]]
            if m == "DELETE":
                if a["status"] == "canceled":
                    return None
                a["status"] = "canceled"
            if c.get("cancel_at_period_end"):
                a["cancel_at_period_end"] = c["cancel_at_period_end"] == "true"
            if c.get("items[0][price_data][unit_amount]"):
                a["items"]["data"][0]["price"]["id"] = f"price_{len(self.appels)}"
            return a
        if p == "/invoices" and m == "GET":
            return {"data": [f for f in self.factures.values() if f["customer"] == r.url.params["customer"]]}
        if p == "/invoices":
            ident = f"in_{len(self.factures) + 1}"
            self.factures[ident] = {"id": ident, "customer": c["customer"], "status": "draft", "collection_method": c["collection_method"],
                                    "currency": c["currency"]}
            return self.factures[ident]
        if p == "/invoiceitems":
            return {"id": "ii_1"}
        if morceaux[0] == "invoices" and morceaux[1] in self.factures:
            f = self.factures[morceaux[1]]
            if p.endswith(("/finalize", "/send")):
                f["status"] = "open"
            if p.endswith("/pay"):
                f["status"] = "paid"
            return f
        return None


@pytest.fixture
def atelier(tmp_path):
    faux = StripeQuiGarde()
    url = f"sqlite:///{tmp_path}/a.db"
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": url, "STRIPE_CLE": "sk_test_essai", "STRIPE_SIGNATURE": SECRET},
                                 porte=PorteAlertes(), transport_stripe=httpx.MockTransport(faux)))
    t.stripe, t.base = faux, Abonnements(url)
    assert t.post("/atelier/clients", headers=MEGGA, json={"config": conf_exemple()}).status_code == 201
    t.post(f"{B}/versions/1/activer", headers=MEGGA, json={"forcer": True})
    t.patch(f"{B}/fiche", headers=MEGGA, json={"responsable_email": "compta@exemple.ch", "adresse": "Rue du Rhône 1", "ville": "Genève",
                                              "code_postal": "1204", "tva": "CHE-123.456.789 TVA", "devise": "CHF"})
    t.put("/atelier/forfaits", headers=MEGGA, json={"devise": "CHF", "forfaits": [
        {"id": "essentiel", "nom": "Essentiel", "prix_mensuel": 349, "conversations": 300, "remise_annuelle": 20},
        {"id": "pro", "nom": "Pro", "prix_mensuel": 790, "conversations": 800}]})
    return t


def sous_contrat(t, contrat=None, abonnement=None):
    r = t.put(f"{B}/contrat", headers=MEGGA, json={"contrat": {**CONTRAT, **(contrat or {})}, "abonnement": {**ABO, **(abonnement or {})}})
    assert r.status_code == 200, r.text
    return r.json()


def ligne(t):
    return t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]


def abonner(t, forfait="essentiel", confirme=False, **autres):
    return t.put(f"{B}/abonnement" + ("?confirme=true" if confirme else ""), headers=MEGGA, json={**ABO, "forfait": forfait, **autres})


# Le contrat


def test_un_contrat_se_compte_comme_un_forfait(atelier):
    t = atelier
    assert t.get(f"{B}/contrat", headers=MEGGA).json() == {"client": "exemple", "contrat": None, "en_cours": False}
    c = sous_contrat(t, abonnement={"statut": "actif", "seuil_recharge": 500})["contrat"]
    assert c["devise"] == "CHF" and c["paiement"] == "facture"  # la devise de l'entreprise, jamais choisie dans le contrat
    l = ligne(t)
    assert l["enveloppe"] == 5000 and l["revenu"] == 3500 and l["forfait_nom"] == "Entreprise" and not l["forfait_inconnu"]
    assert l["contrat"]["bon_de_commande"] == "PO-2027-14" and l["abonnement"]["forfait"] == SUR_CONTRAT
    assert t.get(f"{B}/contrat", headers=MEGGA).json()["en_cours"]
    # Revenu à un forfait du catalogue : le contrat reste écrit, sans plus compter.
    assert abonner(t).status_code == 200
    assert ligne(t)["contrat"] is None and ligne(t)["enveloppe"] == 300
    assert not t.get(f"{B}/contrat", headers=MEGGA).json()["en_cours"]
    # Le catalogue se règle encore quand un client est sous contrat, et l'identifiant réservé ne s'y prend pas.
    abonner(t, SUR_CONTRAT)
    assert t.put("/atelier/forfaits", headers=MEGGA, json={"devise": "CHF", "forfaits": []}).status_code == 200
    r = t.put("/atelier/forfaits", headers=MEGGA, json={"devise": "CHF", "forfaits": [{"id": SUR_CONTRAT, "nom": "X", "conversations": 1}]})
    assert r.status_code == 422


def test_contrat_refuse_ce_qui_ne_va_pas(atelier):
    t = atelier
    for faux in ({"prix_mensuel": 0}, {"echeance_jours": 0}, {"echeance_jours": 91}, {"paiement": "cheque"}, {"inconnu": 1},
                 {"bon_de_commande": "ligne\nautre"}, {"recharge": {"conversations": 10, "prix": 0}}):
        r = t.put(f"{B}/contrat", headers=MEGGA, json={"contrat": {**CONTRAT, **faux}, "abonnement": ABO})
        assert r.status_code == 422 and r.json()["details"], faux
    assert t.put(f"{B}/contrat", headers=MEGGA, json={"contrat": CONTRAT}).status_code == 422
    assert t.get(f"{B}/contrat", headers=MEGGA).json()["contrat"] is None  # rien d'écrit à moitié
    assert abonner(t, SUR_CONTRAT).status_code == 422  # aucun contrat : pas d'abonnement dessus


def test_ces_gestes_sont_a_megga_seule(atelier):
    t = atelier
    sous_contrat(t)
    for h in (CLIENT, jeton_client(t)):
        assert t.get(f"{B}/contrat", headers=h).status_code == 403
        assert t.put(f"{B}/contrat", headers=h, json={"contrat": CONTRAT, "abonnement": ABO}).status_code == 403
        for geste, corps in (("stripe/facturer", {}), ("stripe/resilier", {"quand": "maintenant"}), ("stripe/reprendre", {}),
                             ("factures/in_1/payee", {})):
            assert t.post(f"{B}/{geste}", headers=h, json=corps).status_code == 403, geste
    # Ses factures : le client dans son espace, jamais un jeton confié à un logiciel, jamais celles d'un autre.
    assert t.get(f"{B}/factures", headers=CLIENT).status_code == 200
    assert t.get(f"{B}/factures", headers=jeton_client(t)).status_code == 403
    assert t.get("/atelier/clients/autre/factures", headers=CLIENT).status_code == 404
    assert not t.stripe.appels


def test_une_table_d_avant_recoit_la_colonne_du_contrat(tmp_path):
    import sqlite3

    chemin = tmp_path / "vieille.db"
    with sqlite3.connect(chemin) as c:
        c.execute("CREATE TABLE megga_abonnements (client TEXT PRIMARY KEY NOT NULL, valeur TEXT NOT NULL, stripe TEXT, maj_le REAL NOT NULL) STRICT")
        c.execute("INSERT INTO megga_abonnements VALUES ('a', ?, NULL, 1)", (json.dumps(Abonnement(forfait="essentiel", debut="2026-11-01").model_dump()),))
    b = Abonnements(f"sqlite:///{chemin}")
    assert b.tous()["a"].forfait == "essentiel" and b.contrats() == {} and b.contrat("a") is None
    b.regler("a", b.tous()["a"], Contrat(prix_mensuel=10, devise="CHF", conversations=1))
    assert b.contrat("a").prix_mensuel == 10
    b.regler("a", b.tous()["a"])  # un abonnement réglé sans contrat ne l'efface pas
    assert b.contrat("a") is not None


# L'abonnement payé sur facture


def test_ouvrir_un_abonnement_sur_facture(atelier):
    t = atelier
    sous_contrat(t)
    r = t.post(f"{B}/stripe/facturer", headers=MEGGA)
    assert r.status_code == 201 and r.json() == {"client": "exemple", "abonnement": "sub_1", "echeance_jours": 45, "envoyee_a": "compta@exemple.ch"}
    s = t.stripe.corps("POST", "/subscriptions")[0]
    assert s["collection_method"] == "send_invoice" and s["days_until_due"] == "45"
    assert s["items[0][price_data][unit_amount]"] == "350000" and s["items[0][price_data][currency]"] == "chf"
    assert s["items[0][price_data][recurring][interval]"] == "month" and s["metadata[client]"] == "exemple"
    assert s["add_invoice_items[0][price_data][unit_amount]"] == "750000"  # la mise en service, sur la première facture
    fiche = t.stripe.corps("POST", "/customers/cus_1")[0]
    assert fiche["email"] == "compta@exemple.ch" and fiche["address[city]"] == "Genève"
    assert fiche["invoice_settings[custom_fields][0][value]"] == "PO-2027-14"
    assert fiche["invoice_settings[custom_fields][1][value]"] == "CHE-123.456.789 TVA"
    l = ligne(t)
    assert l["abonnement"]["statut"] == "actif" and l["stripe"]["relie"] and l["stripe"]["encaissement"] == "facture"
    # Un second geste n'ouvre rien de plus.
    assert t.post(f"{B}/stripe/facturer", headers=MEGGA).status_code == 409
    assert len(t.stripe.abonnements) == 1 and t.base.stripe("exemple").get("reservee") is None


def test_un_forfait_du_catalogue_se_facture_aussi(atelier):
    t = atelier
    abonner(t, rythme="annuel")
    assert t.post(f"{B}/stripe/facturer", headers=MEGGA, json={"echeance_jours": 0}).status_code == 422
    assert t.post(f"{B}/stripe/facturer", headers=MEGGA, json={"echeance_jours": 10}).json()["echeance_jours"] == 10
    s = t.stripe.corps("POST", "/subscriptions")[0]
    assert s["items[0][price_data][unit_amount]"] == str(round(349 * 0.8 * 12 * 100)) and s["items[0][price_data][recurring][interval]"] == "year"
    assert "add_invoice_items[0][price_data][unit_amount]" not in s


def test_facturer_refuse_ce_qui_manque(atelier):
    t = atelier
    assert t.post(f"{B}/stripe/facturer", headers=MEGGA).status_code == 409  # aucun abonnement
    sous_contrat(t, {"paiement": "carte"})
    assert "carte" in t.post(f"{B}/stripe/facturer", headers=MEGGA).json()["erreur"]
    sous_contrat(t)
    t.patch(f"{B}/fiche", headers=MEGGA, json={"responsable_email": None})
    assert "e-mail" in t.post(f"{B}/stripe/facturer", headers=MEGGA).json()["erreur"]
    assert not t.stripe.appels  # rien n'est parti chez Stripe


def test_un_essai_interrompu_se_retrouve_sans_doubler(atelier):
    """La base n'a pas pu noter l'abonnement ouvert chez Stripe : le geste refait le retrouve, il n'en ouvre pas un second."""
    t = atelier
    sous_contrat(t)

    def coupure():
        raise httpx.ReadTimeout("coupé")
    t.stripe.apres = coupure
    assert t.post(f"{B}/stripe/facturer", headers=MEGGA).status_code == 502
    assert not ligne(t)["stripe"]["relie"] and t.base.stripe("exemple").get("reservee") is None and len(t.stripe.abonnements) == 1
    t.stripe.apres = None
    t.stripe.cles.clear()  # un jour plus tard : les clés d'idempotence de Stripe ne protègent plus
    assert t.post(f"{B}/stripe/facturer", headers=MEGGA).json()["abonnement"] == "sub_1"
    assert len(t.stripe.abonnements) == 1
    # Un abonnement ouvert à un autre prix ne se relie jamais tout seul.
    t.base.fusionner_stripe("exemple", {"abonnement": None})
    sous_contrat(t, {"prix_mensuel": 4000})
    r = t.post(f"{B}/stripe/facturer", headers=MEGGA)
    assert r.status_code == 409 and "vérifiez" in r.json()["erreur"] and len(t.stripe.abonnements) == 1


def test_un_autre_abonnement_relie_pendant_l_ouverture(atelier):
    """Le client a payé par carte pendant que MEGGA ouvrait la facture : le second se résilie, le premier reste."""
    t = atelier
    sous_contrat(t)
    t.stripe.apres = lambda: t.base.fusionner_stripe("exemple", {"abonnement": "sub_carte", "encaissement": "carte"})
    assert t.post(f"{B}/stripe/facturer", headers=MEGGA).status_code == 409
    assert t.stripe.abonnements["sub_1"]["status"] == "canceled" and t.base.stripe("exemple")["abonnement"] == "sub_carte"


def test_une_reservation_tenue_ailleurs_arrete_l_ouverture(atelier):
    t = atelier
    sous_contrat(t)
    t.base.fusionner_stripe("exemple", {"reservee": time.time()})
    assert t.post(f"{B}/stripe/facturer", headers=MEGGA).status_code == 409 and not t.stripe.appels
    t.base.fusionner_stripe("exemple", {"reservee": time.time() - routes_stripe.RESERVEE_S - 1})
    assert t.post(f"{B}/stripe/facturer", headers=MEGGA).status_code == 201


def test_la_session_ouverte_se_ferme_avant_la_facture(atelier):
    t = atelier
    abonner(t)
    assert t.post(f"{B}/stripe/lien", headers=MEGGA).status_code == 200
    session = t.base.stripe("exemple")["session"]["id"]
    assert t.post(f"{B}/stripe/facturer", headers=MEGGA).status_code == 201
    assert t.stripe.corps("POST", f"/checkout/sessions/{session}/expire")


def test_la_mise_en_service_ne_se_facture_qu_une_fois(atelier):
    t = atelier
    sous_contrat(t)
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    assert t.post(f"{B}/stripe/facturer", headers=MEGGA).json()["abonnement"] == "sub_2"
    premiere, seconde = t.stripe.corps("POST", "/subscriptions")
    assert "add_invoice_items[0][price_data][unit_amount]" in premiere and "add_invoice_items[0][price_data][unit_amount]" not in seconde


def test_un_contrat_par_carte_garde_le_prix_et_la_mise_en_service(atelier):
    t = atelier
    sous_contrat(t, {"paiement": "carte"})
    vu = t.get(f"{B}/abonnement", headers=CLIENT).json()
    assert vu["forfait"] == "Entreprise" and vu["prix_du_mois"] == 3500 and vu["peut_payer"]
    assert t.post(f"{B}/stripe/lien", headers=CLIENT).status_code == 200
    s = t.stripe.corps("POST", "/checkout/sessions")[0]
    assert s["line_items[0][price_data][unit_amount]"] == "350000" and s["line_items[1][price_data][unit_amount]"] == "750000"
    assert "line_items[1][price_data][recurring][interval]" not in s
    evenement(t, "checkout.session.completed", {"id": t.base.stripe("exemple")["session"]["id"], "mode": "subscription", "customer": "cus_1",
                                               "subscription": "sub_9", "payment_status": "paid", "metadata": {"client": "exemple"}})
    s = t.base.stripe("exemple")
    assert s["preleve"] == {"forfait": SUR_CONTRAT, "rythme": "mensuel", "prix": 3500, "devise": "CHF"} and s["mise_en_service_facturee"]
    # Sous un contrat payé sur facture, le client n'a rien à payer par carte.
    t.base.fusionner_stripe("exemple", {"abonnement": None})
    sous_contrat(t)
    assert not t.get(f"{B}/abonnement", headers=CLIENT).json()["peut_payer"]
    assert t.post(f"{B}/stripe/lien", headers=CLIENT).status_code == 409


# Le prix d'un abonnement en cours


def test_un_prix_ne_change_que_confirme_et_chez_stripe_d_abord(atelier):
    t = atelier
    abonner(t)
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    # Le seuil et la date ne changent rien à ce qui est encaissé.
    assert abonner(t, statut="actif", seuil_recharge=50).status_code == 200 and not t.stripe.corps("POST", "/subscriptions/sub_1")
    r = abonner(t, "pro", statut="actif")
    assert r.status_code == 409 and "confirmez" in r.json()["erreur"] and ligne(t)["abonnement"]["forfait"] == "essentiel"
    # Stripe refuse : rien ne change ici non plus.
    t.stripe.en_panne = {"/subscriptions/sub_1": 500}
    assert abonner(t, "pro", confirme=True, statut="actif").status_code == 502 and ligne(t)["abonnement"]["forfait"] == "essentiel"
    t.stripe.en_panne = {}
    assert abonner(t, "pro", confirme=True, statut="actif").status_code == 200
    c = t.stripe.corps("POST", "/subscriptions/sub_1")[-1]
    assert c["items[0][id]"] == "si_1" and c["items[0][price_data][unit_amount]"] == "79000" and c["proration_behavior"] == "create_prorations"
    assert c["metadata[forfait]"] == "pro" and ligne(t)["revenu"] == 790
    # À l'année, l'écart se facture tout de suite : la prochaine facture serait trop loin.
    abonner(t, "essentiel", confirme=True, statut="actif", rythme="annuel")
    c = t.stripe.corps("POST", "/subscriptions/sub_1")[-1]
    assert c["proration_behavior"] == "always_invoice" and c["items[0][price_data][recurring][interval]"] == "year"
    # Revenir au premier prix refait bien le changement : la clé porte le prix remplacé.
    n = len(t.stripe.corps("POST", "/subscriptions/sub_1"))
    abonner(t, "pro", confirme=True, statut="actif")
    cles = [k for m, p, _, k in t.stripe.appels if m == "POST" and p == "/subscriptions/sub_1"]
    assert len(cles) == n + 1 and len(set(cles[1:])) == n


def test_un_prix_change_au_catalogue_ne_change_pas_ce_qui_est_encaisse(atelier):
    t = atelier
    abonner(t)
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    t.put("/atelier/forfaits", headers=MEGGA, json={"devise": "CHF", "forfaits": [
        {"id": "essentiel", "nom": "Essentiel", "prix_mensuel": 399, "conversations": 300}]})
    l = ligne(t)
    assert l["revenu"] == 349 and l["stripe"]["ecart_prix"] == 349  # ce que Stripe encaisse, et l'écart signalé
    assert t.get(f"{B}/abonnement", headers=CLIENT).json()["prix_du_mois"] == 349
    assert abonner(t, statut="actif", seuil_recharge=20).status_code == 200 and ligne(t)["revenu"] == 349
    # Le nouveau prix s'applique d'un geste confirmé, sans changer de forfait.
    assert abonner(t, confirme=True, statut="actif").status_code == 200
    assert ligne(t)["revenu"] == 399 and ligne(t)["stripe"]["ecart_prix"] is None


def test_changer_un_contrat_en_cours(atelier):
    t = atelier
    sous_contrat(t)
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    corps = {"contrat": {**CONTRAT, "prix_mensuel": 4200, "echeance_jours": 60, "bon_de_commande": None}, "abonnement": {**ABO, "statut": "actif"}}
    assert t.put(f"{B}/contrat", headers=MEGGA, json=corps).status_code == 409
    assert t.get(f"{B}/contrat", headers=MEGGA).json()["contrat"]["prix_mensuel"] == 3500
    assert t.put(f"{B}/contrat?confirme=true", headers=MEGGA, json=corps).status_code == 200
    changements = t.stripe.corps("POST", "/subscriptions/sub_1")
    assert changements[0]["items[0][price_data][unit_amount]"] == "420000" and changements[1] == {"days_until_due": "60"}
    assert t.stripe.corps("POST", "/customers/cus_1")[-1]["invoice_settings[custom_fields][0][value]"] == "CHE-123.456.789 TVA"
    assert ligne(t)["revenu"] == 4200 and t.base.stripe("exemple")["echeance_jours"] == 60
    # Passer à la carte demande de résilier d'abord : Stripe encaisse déjà sur facture.
    corps["contrat"]["paiement"] = "carte"
    assert t.put(f"{B}/contrat?confirme=true", headers=MEGGA, json=corps).status_code == 409


# La fin


def test_un_abonnement_encaisse_ne_se_retire_pas_a_la_main(atelier):
    t = atelier
    abonner(t)
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    assert t.delete(f"{B}/abonnement", headers=MEGGA).status_code == 409
    for statut in ("parti", "essai"):
        assert abonner(t, statut=statut).status_code == 409
        assert abonner(t, statut=statut, confirme=True).status_code == 409
    assert ligne(t)["abonnement"]["statut"] == "actif"
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    assert t.delete(f"{B}/abonnement", headers=MEGGA).status_code == 200


def test_resilier_a_la_fin_de_la_periode_puis_reprendre(atelier):
    t = atelier
    abonner(t)
    assert t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "fin"}).status_code == 409  # rien d'encaissé
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    assert t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "demain"}).status_code == 422
    assert t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "fin"}).json() == {"client": "exemple", "resilie": False, "fin_prevue": FIN}
    assert ligne(t)["stripe"]["fin_prevue"] == FIN and ligne(t)["abonnement"]["statut"] == "actif"
    assert t.get(f"{B}/abonnement", headers=CLIENT).json()["stripe"]["fin_prevue"] == FIN
    assert t.post(f"{B}/stripe/reprendre", headers=MEGGA).json()["fin_prevue"] is None
    assert ligne(t)["stripe"]["fin_prevue"] is None
    assert t.post(f"{B}/stripe/reprendre", headers=MEGGA).status_code == 409


def test_resilier_tout_de_suite(atelier):
    t = atelier
    abonner(t)
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    t.stripe.en_panne = {"/subscriptions/sub_1": 500}  # Stripe en panne : rien ne change
    assert t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"}).status_code == 502
    assert ligne(t)["stripe"]["relie"]
    t.stripe.en_panne = {}
    assert t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"}).json()["resilie"]
    assert ligne(t)["abonnement"]["statut"] == "parti" and not ligne(t)["stripe"]["relie"]
    # L'événement de Stripe, lu ensuite, ne change plus rien ; un paiement en retard du même abonnement non plus.
    evenement(t, "customer.subscription.deleted", {"id": "sub_1", "customer": "cus_1", "metadata": {"client": "exemple", "forfait": "essentiel"}})
    evenement(t, "invoice.paid", {"id": "in_9", "customer": "cus_1", "subscription": "sub_1", "amount_paid": 100, "currency": "chf"})
    assert ligne(t)["abonnement"]["statut"] == "parti"


def test_deja_resilie_chez_stripe(atelier):
    """L'événement n'est pas encore lu : le geste délie ici aussi, au lieu de rester bloqué."""
    t = atelier
    abonner(t)
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    t.stripe.abonnements["sub_1"]["status"] = "canceled"
    assert t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"}).json()["resilie"]
    assert not ligne(t)["stripe"]["relie"]


def test_la_resiliation_faite_au_portail_se_voit(atelier):
    t = atelier
    abonner(t)
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    objet = {"id": "sub_1", "customer": "cus_1", "status": "active", "metadata": {"client": "exemple"}}
    t0 = int(time.time())
    evenement(t, "customer.subscription.updated", {**objet, "cancel_at_period_end": True, "cancel_at": FIN}, cree=t0 + 10)
    assert ligne(t)["stripe"]["fin_prevue"] == FIN
    evenement(t, "customer.subscription.updated", objet, cree=t0 + 5)  # plus ancien, livré après : il ne l'efface pas
    assert ligne(t)["stripe"]["fin_prevue"] == FIN
    evenement(t, "customer.subscription.updated", {**objet, "id": "sub_autre"}, cree=t0 + 20)
    assert ligne(t)["stripe"]["fin_prevue"] == FIN
    evenement(t, "customer.subscription.updated", objet, cree=t0 + 20)
    assert ligne(t)["stripe"]["fin_prevue"] is None


def test_la_prochaine_facture_suit_la_periode_de_stripe(atelier):
    t = atelier
    abonner(t)
    assert ligne(t)["stripe"].get("periode_fin") is None
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    assert ligne(t)["stripe"]["periode_fin"] == FIN  # dès l'ouverture, d'après l'abonnement créé
    suivante, t0 = FIN + 31 * 86400, int(time.time())
    objet = {"id": "sub_1", "customer": "cus_1", "status": "active", "metadata": {"client": "exemple"}}
    evenement(t, "customer.subscription.updated", {**objet, "items": {"data": [{"current_period_end": suivante}]}}, cree=t0 + 10)
    assert ligne(t)["stripe"]["periode_fin"] == suivante
    evenement(t, "customer.subscription.updated", {**objet, "current_period_end": FIN}, cree=t0 + 5)  # plus ancien
    evenement(t, "customer.subscription.updated", objet, cree=t0 + 20)  # sans période : la dernière connue reste
    assert ligne(t)["stripe"]["periode_fin"] == suivante
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    assert ligne(t)["stripe"]["periode_fin"] is None


def test_la_fin_se_lit_dans_les_deux_formes_de_l_api():
    assert fin_de({"cancel_at": 5}) == 5 and fin_de({}) is None and fin_de({"cancel_at_period_end": False, "current_period_end": 9}) is None
    assert fin_de({"cancel_at_period_end": True, "current_period_end": 9}) == 9
    assert fin_de({"cancel_at_period_end": True, "items": {"data": [{"current_period_end": 7}]}}) == 7


# Les factures


def facture(**autres):
    return {"id": "in_1", "customer": "cus_1", "number": "MEGGA-0001", "status": "open", "currency": "chf", "total": 350000,
            "amount_remaining": 350000, "created": 1000, "due_date": int(time.time()) + 86400, "collection_method": "send_invoice",
            "hosted_invoice_url": "https://invoice.stripe.com/i/1", "invoice_pdf": "https://pay.stripe.com/invoice/1/pdf", **autres}


def test_les_statuts_d_une_facture():
    m = time.time()
    dit = lambda **k: facture_vue(facture(**k), m)["statut"]  # noqa: E731
    assert dit() == "a_payer" and dit(due_date=int(m) - 5) == "en_retard" and dit(status="paid", due_date=int(m) - 5) == "payee"
    assert dit(status="draft") == "brouillon" and dit(status="void") == "annulee" and dit(status="uncollectible") == "irrecouvrable"
    assert dit(collection_method="charge_automatically", due_date=None, attempt_count=2) == "refusee"
    assert facture_vue(facture(hosted_invoice_url="javascript:alert(1)"), m)["lien"] is None


def test_l_entreprise_lit_ses_factures_et_megga_les_siennes(atelier):
    t = atelier
    abonner(t)
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    t.stripe.factures = {"in_1": facture(), "in_2": facture(id="in_2", status="draft"), "in_3": facture(id="in_3", total=0),
                         "in_4": facture(id="in_4", customer="cus_autre")}
    vues = t.get(f"{B}/factures", headers=CLIENT).json()["factures"]
    assert [f["id"] for f in vues] == ["in_1"] and vues[0]["montant"] == 3500 and vues[0]["numero"] == "MEGGA-0001"
    assert [f["id"] for f in t.get(f"{B}/factures", headers=MEGGA).json()["factures"]] == ["in_1", "in_2", "in_3"]
    t.stripe.en_panne = {"/invoices": 500}
    assert t.get(f"{B}/factures", headers=CLIENT).status_code == 502


def test_un_virement_recu_paie_la_facture(atelier):
    t = atelier
    abonner(t)
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    t.stripe.factures = {"in_1": facture(), "in_4": facture(id="in_4", customer="cus_autre")}
    for inconnue in ("in_4", "in_7x", "sub_1"):  # celle d'une autre entreprise, inconnue, pas une facture
        assert t.post(f"{B}/factures/{inconnue}/payee", headers=MEGGA).status_code in (404, 502), inconnue
    assert t.stripe.factures["in_4"]["status"] == "open"
    assert t.post(f"{B}/factures/in_1/payee", headers=MEGGA).json()["facture"]["statut"] == "payee"
    assert t.stripe.corps("POST", "/invoices/in_1/pay") == [{"paid_out_of_band": "true"}]
    assert t.post(f"{B}/factures/in_1/payee", headers=MEGGA).status_code == 409  # déjà payée


@pytest.mark.parametrize("paye", [{"amount_paid": 350000}, {"amount_paid": 0, "amount_due": 350000, "paid_out_of_band": True}])
def test_un_virement_compte_dans_les_rentrees(atelier, paye):
    """Les deux formes de l'API de Stripe : le virement dans amount_paid, ou dit à part par paid_out_of_band."""
    t = atelier
    abonner(t)
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    evenement(t, "invoice.paid", {"id": "in_1", "customer": "cus_1", "subscription": "sub_1", "currency": "chf", **paye})
    f = t.get("/atelier/factures", headers=MEGGA).json()["factures"]
    assert len(f) == 1 and f[0]["montant"] == 3500 and f[0]["statut"] == "payee"


def test_la_recharge_d_une_entreprise_facturee_part_sur_facture(atelier):
    t = atelier
    sous_contrat(t, {"conversations": 4}, {"seuil_recharge": 2})  # quatre personnes servies aujourd'hui : l'enveloppe est vide
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "open"}]
    f = t.stripe.corps("POST", "/invoices")[0]
    assert f["collection_method"] == "send_invoice" and f["days_until_due"] == "45" and "default_payment_method" not in f
    assert t.stripe.corps("POST", "/invoices/in_1/send") and not t.stripe.corps("POST", "/invoices/in_1/pay")
    assert ligne(t)["enveloppe"] == 1004 and not ligne(t)["stripe"]["recharge_en_cours"]
    # Une seule recharge, même réévaluée ; son paiement, plus tard, ne la recompte pas.
    t.base.fusionner_stripe("exemple", {"derniere_tentative": 0})
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == []
    evenement(t, "invoice.paid", {"id": "in_1", "customer": "cus_1", "amount_paid": 60000, "currency": "chf",
                                 "metadata": {"type": "recharge", "client": "exemple", "conversations": "1000"}})
    assert ligne(t)["enveloppe"] == 1004


# Le retard


def test_le_retard_est_date_et_previent_megga(atelier):
    t = atelier
    abonner(t)
    t.post(f"{B}/stripe/facturer", headers=MEGGA)
    assert ligne(t)["retard_depuis"] is None
    il_y_a = int(time.time()) - 8 * 86400
    t.base.fusionner_stripe("exemple", {"statut_quand": il_y_a - 1})
    objet = {"id": "sub_1", "customer": "cus_1", "metadata": {"client": "exemple"}}
    evenement(t, "customer.subscription.updated", {**objet, "status": "past_due"}, cree=il_y_a)
    evenement(t, "customer.subscription.updated", {**objet, "status": "past_due"}, cree=il_y_a + 86400)
    assert ligne(t)["retard_depuis"] == il_y_a  # le premier jour, pas le dernier rappel
    assert t.get(f"{B}/abonnement", headers=CLIENT).json()["retard_depuis"] == il_y_a
    t.post("/atelier/alertes/evaluer", headers=MEGGA)
    etat = next(e for e in t.get("/atelier/alertes", headers=MEGGA).json()["etats"] if e["regle"] == "retard")
    assert etat["etat"] == "alerte" and etat["valeur"] == 9
    evenement(t, "invoice.paid", {"id": "in_1", "customer": "cus_1", "subscription": "sub_1", "amount_paid": 34900, "currency": "chf"})
    assert ligne(t)["retard_depuis"] is None and "retard_depuis" not in t.base.stripe("exemple")
    t.post("/atelier/alertes/evaluer", headers=MEGGA)
    assert next(e for e in t.get("/atelier/alertes", headers=MEGGA).json()["etats"] if e["regle"] == "retard")["etat"] == "ok"


def test_le_retard_se_date_aussi_a_la_main(atelier):
    t = atelier
    abonner(t, statut="retard")
    assert abs(ligne(t)["retard_depuis"] - time.time()) < 5
    abonner(t, statut="actif")
    assert ligne(t)["retard_depuis"] is None
    assert alertes.mesurer({"retard_depuis": 0}, "retard_paiement", 1, 100) == 0
    assert alertes.mesurer({"retard_depuis": 100}, "retard_paiement", 1, 100) == 1


def test_sans_stripe(tmp_path):
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db"}, porte=PorteAlertes()))
    t.post("/atelier/clients", headers=MEGGA, json={"config": conf_exemple()})
    t.put("/atelier/forfaits", headers=MEGGA, json=CATALOGUE)
    assert abonner(t).status_code == 200
    assert t.post(f"{B}/stripe/facturer", headers=MEGGA).status_code == 503
    assert t.get(f"{B}/factures", headers=CLIENT).json() == {"client": "exemple", "factures": []}
