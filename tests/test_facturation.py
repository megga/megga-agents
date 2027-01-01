"""La facturation des entreprises (25.12.2026) : contrat, abonnement payé sur facture, changement de prix, résiliation,
factures, retard. Sans réseau : un faux Stripe qui garde ses abonnements et ses factures."""

import json
import time
from urllib.parse import parse_qsl

import httpx
import pytest
from fastapi.testclient import TestClient

from atelier import alertes, routes_stripe, suivi_stripe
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
        self.appels, self.abonnements, self.factures, self.cles, self.produits, self.sessions = [], {}, {}, {}, {}, {}
        self.en_panne: dict[str, int] = {}  # le chemin : la réponse
        self.apres = None  # appelé après la création d'un abonnement (une coupure, un autre geste au même moment)
        self.panne_envoi: str | None = None  # le chemin d'un envoi (POST) en panne ; il se lit encore
        self.refus_envoi: str | None = None  # le chemin d'un envoi refusé (refus_statut)
        self.refus_statut = 400
        self.gardees: dict[str, int] = {}  # les erreurs que Stripe rejoue sous leur clé, un jour au moins
        self.coupe: str | None = None  # le chemin d'un envoi que Stripe exécute, et dont la réponse se perd, une fois

    def corps(self, methode, chemin):
        return [c for m, p, c, _ in self.appels if m == methode and p == chemin]

    def __call__(self, r: httpx.Request):
        c, p, cle = dict(parse_qsl(r.content.decode(), keep_blank_values=True)), r.url.path.removeprefix("/v1"), r.headers.get("idempotency-key")
        self.appels.append((r.method, p, c, cle))
        if statut := self.gardees.get(cle) or self.en_panne.get(p) or \
                (500 if r.method == "POST" and p == self.panne_envoi else self.refus_statut if r.method == "POST" and p == self.refus_envoi else 0):
            if cle and statut not in (401, 403, 409, 429):
                self.gardees[cle] = statut
            return httpx.Response(statut, json={"error": {"message": "indisponible"}})
        if cle and cle in self.cles:
            return httpx.Response(200, json=self.cles[cle])
        rendu = self.repondre(r, c, p)
        if rendu is None:
            return httpx.Response(404, json={"error": {"message": f"No such object: {p}"}})
        if cle:
            self.cles[cle] = json.loads(json.dumps(rendu))
        if r.method == "POST" and p == self.coupe:
            self.coupe = None
            raise httpx.ReadTimeout("coupé")
        if self.apres and r.method == "POST" and p == "/subscriptions":
            self.apres()
        return httpx.Response(200, json=rendu)

    def prix(self, c):
        return {"id": f"price_{len(self.appels)}", "unit_amount": int(c["items[0][price_data][unit_amount]"]),
                "currency": c["items[0][price_data][currency]"], "product": c["items[0][price_data][product]"],
                "recurring": {"interval": c["items[0][price_data][recurring][interval]"], "interval_count": 1}}

    def nouvelle_facture(self, client, jours, sub=None):
        ident = f"in_{len(self.factures) + 1}"
        self.factures[ident] = {"id": ident, "customer": client, "status": "draft", "collection_method": "send_invoice", "currency": "chf",
                                "due_date": int(time.time()) + jours * 86400,
                                **({"parent": {"subscription_details": {"subscription": sub}}} if sub else {})}
        return ident

    def repondre(self, r, c, p):
        m, morceaux = r.method, p.strip("/").split("/")
        if p == "/events":
            return {"data": [], "has_more": False}
        if p == "/customers":
            return {"id": "cus_1"}
        if p.startswith("/customers/"):
            return {"id": morceaux[1]}
        if morceaux[0] == "products":
            ident = morceaux[1] if len(morceaux) > 1 else f"prod_{len(self.produits) + 1}"
            self.produits[ident] = c["name"]
            return {"id": ident}
        if p == "/checkout/sessions":
            return {"id": f"cs_{len(self.appels)}", "url": "https://checkout.stripe.com/c/pay/1"}
        if p.endswith("/expire"):
            return {"id": morceaux[2], "status": "expired"}
        if m == "GET" and p.startswith("/checkout/sessions/"):
            return {"id": morceaux[2], "status": self.sessions.get(morceaux[2], "open")}
        if p == "/subscriptions" and m == "GET":
            return {"data": [a for a in self.abonnements.values() if a["status"] != "canceled" and a["customer"] == r.url.params["customer"]]}
        if p == "/subscriptions":
            ident = f"sub_{len(self.abonnements) + 1}"
            self.abonnements[ident] = {
                "id": ident, "customer": c["customer"], "status": "active", "collection_method": c["collection_method"],
                "metadata": {k[9:-1]: v for k, v in c.items() if k.startswith("metadata[")},
                "items": {"data": [{"id": "si_1", "price": self.prix(c), "current_period_end": FIN}]}}
            # Comme Stripe : la première facture naît en brouillon, et y reste une heure.
            self.abonnements[ident]["latest_invoice"] = premiere = self.nouvelle_facture(c["customer"], int(c["days_until_due"]), ident)
            self.factures[premiere]["total"] = sum(int(v) for k, v in c.items() if k.endswith("[price_data][unit_amount]"))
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
                a.setdefault("metadata", {}).update({k[9:-1]: v for k, v in c.items() if k.startswith("metadata[")})
                a["items"]["data"][0]["price"] = self.prix(c)
                if c["proration_behavior"] == "always_invoice":  # le prorata facturé tout de suite : un brouillon de plus
                    a["latest_invoice"] = self.nouvelle_facture(a["customer"], 30, a["id"])
            return a
        if p == "/invoices" and m == "GET":
            q = r.url.params
            return {"data": [f for f in reversed(self.factures.values()) if f["customer"] == q["customer"] and q.get("status") in (None, f["status"])]}
        if p == "/invoices":
            ident = f"in_{len(self.factures) + 1}"
            self.factures[ident] = {"id": ident, "customer": c["customer"], "status": "draft", "collection_method": c["collection_method"],
                                    "currency": c["currency"], "total": 0, "metadata": {k[9:-1]: v for k, v in c.items() if k.startswith("metadata[")}}
            return self.factures[ident]
        if p == "/invoiceitems":
            self.factures[c["invoice"]]["total"] += int(c["amount"])
            return {"id": "ii_1"}
        if morceaux[0] == "invoices" and morceaux[1] in self.factures:
            f = self.factures[morceaux[1]]
            if p.endswith(("/finalize", "/send")):
                f["status"] = "open"
            if p.endswith("/pay"):
                f["status"] = "paid"
            if p.endswith("/void"):
                f["status"] = "void"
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


def abonner(t, forfait="essentiel", prix=None, **autres):
    return t.put(f"{B}/abonnement" + ("" if prix is None else f"?prix={prix}"), headers=MEGGA, json={**ABO, "forfait": forfait, **autres})


def facturer(t, **autres):
    """« Faire payer sur facture », comme l'écran : l'aperçu lu, puis redit."""
    vu = t.get(f"{B}/stripe/apercu", headers=MEGGA)
    if vu.status_code != 200:
        return vu
    corps = {k: v for k, v in vu.json().items() if k in ("prix", "mise_en_service", "courriel")}
    return t.post(f"{B}/stripe/facturer", headers=MEGGA, json={**corps, **autres})


def changer_contrat(t, contrat=None, abonnement=None, **vu):
    return t.put(f"{B}/contrat", headers=MEGGA, params=vu,
                 json={"contrat": {**CONTRAT, **(contrat or {})}, "abonnement": {**ABO, "statut": "actif", **(abonnement or {})}})


def relire(t):
    """Le passage de la porte, une heure plus tard : les factures se relisent chez Stripe."""
    t.base.fusionner_stripe("exemple", {"factures_a_voir": True})
    return t.post("/atelier/recharges/evaluer", headers=MEGGA)


def emises(t, genre):
    """Les factures à part que l'entreprise a vraiment à payer, ou qu'elle a payées."""
    return [f["id"] for f in t.stripe.factures.values() if f["status"] in ("open", "paid") and (f.get("metadata") or {}).get("type") == genre]


def resilier_dans_stripe(t, sub="sub_1", evenement_lu=True):
    t.stripe.abonnements[sub]["status"] = "canceled"
    if evenement_lu:
        evenement(t, "customer.subscription.deleted", {"id": sub, "customer": "cus_1", "metadata": {"client": "exemple", "forfait": "sur-contrat"}})


def mises_en_service(t):
    return [c for _, p, c, _ in t.stripe.appels if "add_invoice_items[0][price_data][unit_amount]" in c
            or (p == "/invoices" and c.get("metadata[type]") == "mise-en-service")]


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
        assert t.get(f"{B}/stripe/apercu", headers=h).status_code == 403
        for geste, corps in (("stripe/facturer", {}), ("stripe/prix", {"prix": 1}), ("stripe/resilier", {"quand": "maintenant"}), ("stripe/reprendre", {}),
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
    r = facturer(t)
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
    assert facturer(t).status_code == 409
    assert len(t.stripe.abonnements) == 1 and t.base.stripe("exemple").get("reservee") is None


def test_un_forfait_du_catalogue_se_facture_aussi(atelier):
    t = atelier
    abonner(t, rythme="annuel")
    assert facturer(t, echeance_jours=0).status_code == 422
    assert facturer(t, echeance_jours=10).json()["echeance_jours"] == 10
    s = t.stripe.corps("POST", "/subscriptions")[0]
    assert s["items[0][price_data][unit_amount]"] == str(round(349 * 0.8 * 12 * 100)) and s["items[0][price_data][recurring][interval]"] == "year"
    assert "add_invoice_items[0][price_data][unit_amount]" not in s


def test_facturer_refuse_ce_qui_manque(atelier):
    t = atelier
    assert facturer(t).status_code == 409  # aucun abonnement
    sous_contrat(t, {"paiement": "carte"})
    assert "carte" in facturer(t).json()["erreur"]
    sous_contrat(t)
    t.patch(f"{B}/fiche", headers=MEGGA, json={"responsable_email": None})
    assert "e-mail" in facturer(t).json()["erreur"]
    assert not [p for m, p, _, _ in t.stripe.appels if m == "POST"]  # rien n'est parti chez Stripe


def test_un_essai_interrompu_se_retrouve_sans_doubler(atelier):
    """La base n'a pas pu noter l'abonnement ouvert chez Stripe : le geste refait le retrouve, il n'en ouvre pas un second."""
    t = atelier
    sous_contrat(t)

    def coupure():
        raise httpx.ReadTimeout("coupé")
    t.stripe.apres = coupure
    assert facturer(t).status_code == 502
    assert not ligne(t)["stripe"]["relie"] and t.base.stripe("exemple").get("reservee") is None and len(t.stripe.abonnements) == 1
    t.stripe.apres = None
    t.stripe.cles.clear()  # un jour plus tard : les clés d'idempotence de Stripe ne protègent plus
    assert facturer(t).json()["abonnement"] == "sub_1"
    assert len(t.stripe.abonnements) == 1
    # Un abonnement ouvert à un autre prix ne se relie jamais tout seul.
    t.base.fusionner_stripe("exemple", {"abonnement": None})
    sous_contrat(t, {"prix_mensuel": 4000})
    r = facturer(t)
    assert r.status_code == 409 and "résiliez-le dans Stripe" in r.json()["erreur"] and len(t.stripe.abonnements) == 1


def test_un_autre_abonnement_relie_pendant_l_ouverture(atelier):
    """Le client a payé par carte pendant que MEGGA ouvrait la facture : le second se résilie, le premier reste."""
    t = atelier
    sous_contrat(t)
    t.stripe.apres = lambda: t.base.fusionner_stripe("exemple", {"abonnement": "sub_carte", "encaissement": "carte"})
    r = facturer(t)
    assert r.status_code == 409 and "in_1" in r.json()["erreur"]  # sa facture est partie : MEGGA sait laquelle annuler
    assert t.stripe.abonnements["sub_1"]["status"] == "canceled" and t.base.stripe("exemple")["abonnement"] == "sub_carte"


def test_une_reservation_tenue_ailleurs_arrete_l_ouverture(atelier):
    t = atelier
    sous_contrat(t)
    t.base.fusionner_stripe("exemple", {"reservee": time.time()})
    assert facturer(t).status_code == 409 and not t.stripe.appels
    assert changer_contrat(t).status_code == 409 and abonner(t).status_code == 409 and t.delete(f"{B}/abonnement", headers=MEGGA).status_code == 409
    t.base.fusionner_stripe("exemple", {"reservee": time.time() - routes_stripe.RESERVEE_S - 1})
    assert facturer(t).status_code == 201


def test_la_session_ouverte_se_ferme_avant_la_facture(atelier):
    t = atelier
    abonner(t)
    assert t.post(f"{B}/stripe/lien", headers=MEGGA).status_code == 200
    session = t.base.stripe("exemple")["session"]["id"]
    assert facturer(t).status_code == 201
    assert t.stripe.corps("POST", f"/checkout/sessions/{session}/expire")


def test_la_mise_en_service_ne_se_facture_qu_une_fois(atelier):
    t = atelier
    sous_contrat(t)
    facturer(t)
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    assert facturer(t).json()["abonnement"] == "sub_2"
    premiere, seconde = t.stripe.corps("POST", "/subscriptions")
    assert "add_invoice_items[0][price_data][unit_amount]" in premiere and "add_invoice_items[0][price_data][unit_amount]" not in seconde


def test_la_premiere_facture_part_sans_attendre(atelier):
    """Stripe la laisse une heure en brouillon, et une résiliation l'effacerait : elle s'émet à l'ouverture."""
    t = atelier
    sous_contrat(t)
    facturer(t)
    assert t.stripe.factures["in_1"]["status"] == "open" and t.stripe.corps("POST", "/invoices/in_1/finalize") == [{"auto_advance": "true"}]
    # Pas émise : rien n'est relié, et le geste refait reprend le même abonnement.
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    t.stripe.en_panne = {"/invoices/in_2/finalize": 500}
    assert facturer(t).status_code == 502 and not ligne(t)["stripe"]["relie"]
    t.stripe.en_panne = {}
    assert facturer(t).json()["abonnement"] == "sub_2" and t.stripe.factures["in_2"]["status"] == "open" and len(t.stripe.abonnements) == 2


def test_rien_ne_part_sans_avoir_ete_vu(atelier):
    t = atelier
    sous_contrat(t)
    vu = t.get(f"{B}/stripe/apercu", headers=MEGGA).json()
    assert vu == {"client": "exemple", "forfait": "Entreprise", "rythme": "mensuel", "prix": 3500, "devise": "CHF", "mise_en_service": 7500,
                  "total": 11000, "courriel": "compta@exemple.ch", "echeance_jours": 45}
    assert t.post(f"{B}/stripe/facturer", headers=MEGGA, json={}).status_code == 422
    for autre in ({"prix": 3499}, {"mise_en_service": 0}, {"courriel": "ailleurs@exemple.ch"}):
        r = facturer(t, **autre)
        assert r.status_code == 409 and "changé" in r.json()["erreur"], autre
    sous_contrat(t, {"prix_mensuel": 4000})  # changé après l'ouverture de la page
    assert facturer(t, prix=3500).status_code == 409
    assert not [p for m, p, _, _ in t.stripe.appels if m == "POST"] and t.base.stripe("exemple").get("reservee") is None


def test_un_abonnement_ouvert_puis_coupe_bloque_le_reste(atelier):
    """Il facture déjà chez Stripe sans être relié ici : ni carte en plus, ni retrait, jusqu'à ce qu'il soit repris."""
    t = atelier
    abonner(t)

    def coupure():
        raise httpx.ReadTimeout("coupé")
    t.stripe.apres = coupure
    assert facturer(t).status_code == 502
    t.stripe.apres = None
    for h in (CLIENT, MEGGA):
        assert t.post(f"{B}/stripe/lien", headers=h).status_code == 409
    assert t.delete(f"{B}/abonnement", headers=MEGGA).status_code == 409 and not t.stripe.corps("POST", "/checkout/sessions")
    # D'autres conditions que celles de l'abonnement ouvert : jamais relié en les croyant appliquées.
    assert facturer(t, echeance_jours=60).status_code == 409
    # Résilié dans Stripe : tout se rouvre.
    t.stripe.abonnements["sub_1"]["status"] = "canceled"
    assert t.post(f"{B}/stripe/lien", headers=CLIENT).status_code == 200


def test_un_lien_ouvert_ne_se_paie_plus_a_l_ancien_prix(atelier):
    t = atelier
    sous_contrat(t, {"paiement": "carte"})
    t.post(f"{B}/stripe/lien", headers=MEGGA)
    session = t.base.stripe("exemple")["session"]["id"]
    sous_contrat(t, {"paiement": "carte", "bon_de_commande": "PO-2"})  # rien de ce qui se paie : il reste
    assert t.base.stripe("exemple")["session"]["id"] == session
    sous_contrat(t, {"paiement": "carte", "prix_mensuel": 4000})
    assert t.stripe.corps("POST", f"/checkout/sessions/{session}/expire") and not t.base.stripe("exemple")["session"]
    t.post(f"{B}/stripe/lien", headers=MEGGA)
    abonner(t)  # revenu au catalogue
    assert not t.base.stripe("exemple")["session"]


def test_un_lien_se_ferme_quand_le_contrat_passe_sur_facture(atelier):
    t = atelier
    sous_contrat(t, {"paiement": "carte"})
    t.post(f"{B}/stripe/lien", headers=CLIENT)
    session = t.base.stripe("exemple")["session"]["id"]
    sous_contrat(t)  # au même prix
    assert t.stripe.corps("POST", f"/checkout/sessions/{session}/expire") and not t.base.stripe("exemple")["session"]


def test_un_lien_qui_a_attendu_vend_le_contrat_d_aujourd_hui(atelier, monkeypatch):
    t = atelier
    sous_contrat(t, {"paiement": "carte"})
    t.base.fusionner_stripe("exemple", {"reservee": time.time()})  # MEGGA enregistre un autre prix au même moment

    async def attendre(_):
        t.base.regler("exemple", t.base.tous()["exemple"], t.base.contrat("exemple").model_copy(update={"prix_mensuel": 4200}))
        t.base.fusionner_stripe("exemple", {"reservee": None})
    monkeypatch.setattr(routes_stripe.asyncio, "sleep", attendre)
    assert t.post(f"{B}/stripe/lien", headers=CLIENT).status_code == 200
    assert t.stripe.corps("POST", "/checkout/sessions")[0]["line_items[0][price_data][unit_amount]"] == "420000"


def test_une_mise_en_service_payee_se_sait_meme_apres_un_autre_lien(atelier):
    t = atelier
    sous_contrat(t, {"paiement": "carte"})
    t.post(f"{B}/stripe/lien", headers=CLIENT)
    meta = {k[9:-1]: v for k, v in t.stripe.corps("POST", "/checkout/sessions")[0].items() if k.startswith("metadata[")}
    t.base.fusionner_stripe("exemple", {"session": {"id": "cs_autre", "url": "https://x", "expire": 0, "achat": {}}})
    evenement(t, "checkout.session.completed", {"id": "cs_payee", "mode": "subscription", "customer": "cus_1", "subscription": "sub_9",
                                               "payment_status": "paid", "metadata": meta})
    assert ligne(t)["stripe"]["mise_en_service_facturee"]


def test_un_achat_deja_paye_ne_change_plus(atelier):
    """Le client a payé le lien, l'événement n'est pas encore arrivé : le forfait ne change pas sous ses pieds."""
    t = atelier
    sous_contrat(t, {"paiement": "carte"})
    t.post(f"{B}/stripe/lien", headers=MEGGA)
    session = t.base.stripe("exemple")["session"]["id"]
    t.stripe.en_panne = {f"/checkout/sessions/{session}/expire": 400}
    t.stripe.sessions = {session: "complete"}
    assert changer_contrat(t, {"paiement": "carte", "prix_mensuel": 4000}).status_code == 409
    assert t.get(f"{B}/contrat", headers=MEGGA).json()["contrat"]["prix_mensuel"] == 3500


def test_la_mise_en_service_d_un_client_deja_encaisse(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    r = changer_contrat(t, prix=3500)
    assert r.status_code == 409 and "mise en service" in r.json()["erreur"] and not mises_en_service(t)
    assert changer_contrat(t, prix=3500, mise_en_service=7000).status_code == 409
    assert changer_contrat(t, prix=3500, mise_en_service=7500).status_code == 200
    f = t.stripe.corps("POST", "/invoices")[0]
    assert f["collection_method"] == "send_invoice" and f["days_until_due"] == "45" and f["metadata[type]"] == "mise-en-service"
    assert t.stripe.corps("POST", "/invoiceitems")[0]["amount"] == "750000" and t.stripe.corps("POST", "/invoices/in_2/send")
    assert ligne(t)["stripe"]["mise_en_service_facturee"] and changer_contrat(t, {"bon_de_commande": "PO-2"}).status_code == 200
    assert len(mises_en_service(t)) == 1
    # Payée : une rentrée. Annulée chez Stripe : à facturer de nouveau, sur une autre facture.
    evenement(t, "invoice.paid", {"id": "in_2", "customer": "cus_1", "amount_paid": 750000, "currency": "chf",
                                 "metadata": {"type": "mise-en-service", "client": "exemple"}})
    assert t.get("/atelier/factures", headers=MEGGA).json()["factures"][0]["montant"] == 7500
    t.stripe.factures["in_2"]["status"] = "void"
    relire(t)
    assert not ligne(t)["stripe"]["mise_en_service_facturee"]
    assert changer_contrat(t, mise_en_service=7500).status_code == 200 and len(mises_en_service(t)) == 2


def test_la_mise_en_service_par_carte_se_preleve(atelier):
    t = atelier
    abonner(t, statut="actif")
    t.stripe.abonnements["sub_9"] = {"id": "sub_9", "customer": "cus_1", "status": "active", "default_payment_method": "pm_1",
                                     "items": {"data": [{"id": "si_1", "price": {"id": "price_1"}}]}}
    t.base.fusionner_stripe("exemple", {"client": "cus_1", "abonnement": "sub_9", "encaissement": "carte"})
    t.stripe.en_panne = {"/invoices/in_1/pay": 402}  # la carte refusée : la facture existe, elle ne se refait pas
    assert changer_contrat(t, {"paiement": "carte"}, prix=3500, mise_en_service=7500).status_code == 200
    assert t.stripe.corps("POST", "/invoices")[0]["default_payment_method"] == "pm_1" and not t.stripe.corps("POST", "/invoices/in_1/send")
    assert changer_contrat(t, {"paiement": "carte"}).status_code == 200 and len(mises_en_service(t)) == 1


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
    facturer(t)
    # Le seuil et la date ne changent rien à ce qui est encaissé.
    assert abonner(t, statut="actif", seuil_recharge=50).status_code == 200 and not t.stripe.corps("POST", "/subscriptions/sub_1")
    r = abonner(t, "pro", statut="actif")
    assert r.status_code == 409 and "confirmez" in r.json()["erreur"] and ligne(t)["abonnement"]["forfait"] == "essentiel"
    # Stripe refuse : rien ne change ici non plus.
    t.stripe.en_panne = {"/subscriptions/sub_1": 500}
    assert abonner(t, "pro", 790, statut="actif").status_code == 502 and ligne(t)["abonnement"]["forfait"] == "essentiel"
    t.stripe.en_panne = {}
    assert abonner(t, "pro", 790, statut="actif").status_code == 200
    c = t.stripe.corps("POST", "/subscriptions/sub_1")[-1]
    assert c["items[0][id]"] == "si_1" and c["items[0][price_data][unit_amount]"] == "79000" and c["proration_behavior"] == "create_prorations"
    assert c["metadata[forfait]"] == "pro" and ligne(t)["revenu"] == 790
    # À l'année, l'écart se facture tout de suite : la prochaine facture serait trop loin.
    assert abonner(t, "essentiel", 3350.4, statut="actif", rythme="annuel").status_code == 200
    c = t.stripe.corps("POST", "/subscriptions/sub_1")[-1]
    assert c["proration_behavior"] == "always_invoice" and c["items[0][price_data][recurring][interval]"] == "year"
    # Revenir au premier prix refait bien le changement : la clé porte le prix remplacé.
    n = len(t.stripe.corps("POST", "/subscriptions/sub_1"))
    abonner(t, "pro", 790, statut="actif")
    cles = [k for m, p, _, k in t.stripe.appels if m == "POST" and p == "/subscriptions/sub_1"]
    assert len(cles) == n + 1 and len(set(cles[1:])) == n


def test_un_prix_change_au_catalogue_ne_change_pas_ce_qui_est_encaisse(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    t.put("/atelier/forfaits", headers=MEGGA, json={"devise": "CHF", "forfaits": [
        {"id": "essentiel", "nom": "Essentiel", "prix_mensuel": 399, "conversations": 300}]})
    l = ligne(t)
    assert l["revenu"] == 349 and l["stripe"]["ecart_prix"] == 349  # ce que Stripe encaisse, et l'écart signalé
    assert t.get(f"{B}/abonnement", headers=CLIENT).json()["prix_du_mois"] == 349
    assert abonner(t, statut="actif", seuil_recharge=20).status_code == 200 and ligne(t)["revenu"] == 349
    # Le nouveau prix s'applique d'un geste confirmé, sans changer de forfait.
    assert t.post(f"{B}/stripe/prix", headers=MEGGA, json={"prix": 349}).status_code == 409  # un prix qu'il n'a pas vu
    assert t.post(f"{B}/stripe/prix", headers=MEGGA, json={"prix": 399}).json() == {"client": "exemple", "change": True}
    assert ligne(t)["revenu"] == 399 and ligne(t)["stripe"]["ecart_prix"] is None


def test_changer_un_contrat_en_cours(atelier):
    t = atelier
    sous_contrat(t)
    facturer(t)
    nouveau = {"prix_mensuel": 4200, "echeance_jours": 60, "bon_de_commande": None}
    for vu in ({}, {"prix": 3500}):  # rien de confirmé, ou un autre montant que celui qui partirait
        assert changer_contrat(t, nouveau, **vu).status_code == 409
    assert t.get(f"{B}/contrat", headers=MEGGA).json()["contrat"]["prix_mensuel"] == 3500 and not t.stripe.corps("POST", "/subscriptions/sub_1")
    assert changer_contrat(t, nouveau, prix=4200).status_code == 200
    changements = t.stripe.corps("POST", "/subscriptions/sub_1")
    # L'échéance d'abord : une facture née du nouveau prix la porte déjà.
    assert changements[0] == {"days_until_due": "60"} and changements[1]["items[0][price_data][unit_amount]"] == "420000"
    assert t.stripe.corps("POST", "/customers/cus_1")[-1]["invoice_settings[custom_fields][0][value]"] == "CHE-123.456.789 TVA"
    assert ligne(t)["revenu"] == 4200 and t.base.stripe("exemple")["echeance_jours"] == 60
    # Passer à la carte demande de résilier d'abord : Stripe encaisse déjà sur facture.
    assert changer_contrat(t, {**nouveau, "paiement": "carte"}).status_code == 409


def test_le_prix_d_un_client_d_avant_se_lit_chez_stripe(atelier):
    """Relié avant que le prix encaissé soit gardé : « appliquer le prix » compare à ce que Stripe encaisse, pas au catalogue."""
    t = atelier
    abonner(t, statut="actif")
    prix = {"id": "price_1", "unit_amount": 34900, "currency": "chf", "recurring": {"interval": "month", "interval_count": 1}}
    t.stripe.abonnements["sub_9"] = {"id": "sub_9", "customer": "cus_1", "status": "active", "metadata": {"client": "exemple"},
                                     "items": {"data": [{"id": "si_1", "price": prix}]}}
    t.base.fusionner_stripe("exemple", {"client": "cus_1", "abonnement": "sub_9"})
    t.put("/atelier/forfaits", headers=MEGGA, json={"devise": "CHF", "forfaits": [
        {"id": "essentiel", "nom": "Essentiel", "prix_mensuel": 399, "conversations": 300}]})
    relire(t)
    assert ligne(t)["stripe"]["ecart_prix"] == 349 and ligne(t)["revenu"] == 349
    assert t.post(f"{B}/stripe/prix", headers=MEGGA, json={"prix": 399}).json()["change"]
    assert t.stripe.corps("POST", "/subscriptions/sub_9")[0]["items[0][price_data][unit_amount]"] == "39900" and ligne(t)["revenu"] == 399


def test_la_facture_d_un_changement_a_l_annee_part_tout_de_suite(atelier):
    t = atelier
    abonner(t, rythme="annuel")
    facturer(t)
    t.stripe.en_panne = {"/invoices/in_2/finalize": 500}  # Stripe a changé le prix, sa facture reste en brouillon
    assert abonner(t, "pro", 9480, statut="actif", rythme="annuel").status_code == 200 and t.stripe.factures["in_2"]["status"] == "draft"
    t.stripe.en_panne = {}
    relire(t)
    assert t.stripe.factures["in_2"]["status"] == "open" and not t.base.stripe("exemple")["a_emettre"]


def test_un_changement_de_prix_sans_reponse_se_voit(atelier):
    """Stripe a changé le prix, sa réponse s'est perdue : l'atelier relit ce qu'il encaisse, et l'écart avec le contrat s'affiche."""
    t = atelier
    sous_contrat(t)
    facturer(t)
    t.stripe.coupe = "/subscriptions/sub_1"
    assert changer_contrat(t, None, {"rythme": "annuel"}, prix=42000).status_code == 502
    assert t.base.stripe("exemple")["preleve"] is None
    t.post("/atelier/recharges/evaluer", headers=MEGGA)
    l = ligne(t)
    assert l["abonnement"]["rythme"] == "mensuel" and l["stripe"]["ecart_prix"] == 3500  # le même prix par mois, mais à l'année
    assert changer_contrat(t, None, {"rythme": "annuel"}, prix=42000).status_code == 200 and ligne(t)["stripe"]["ecart_prix"] is None
    # Un refus de Stripe, lui, rend l'ancien prix aussitôt.
    t.stripe.en_panne = {"/products": 400}
    assert changer_contrat(t, {"prix_mensuel": 4000}, {"rythme": "annuel"}, prix=48000).status_code == 502
    assert t.base.stripe("exemple")["preleve"]["prix"] == 42000


def test_un_prix_relu_pendant_un_changement_sans_reponse_se_relit(atelier):
    """Un passage relit l'ancien prix pendant l'appel, puis la réponse se perd : ce que Stripe encaisse se voit quand même."""
    t = atelier
    sous_contrat(t, {"mise_en_service": 0})
    facturer(t)
    vrai, fait = t.stripe.repondre, []

    def repondre(r, c, p):
        if p == "/products" and not fait:
            fait.append(1)
            relire(t)
        return vrai(r, c, p)
    t.stripe.repondre, t.stripe.coupe = repondre, "/subscriptions/sub_1"
    assert changer_contrat(t, {"mise_en_service": 0, "prix_mensuel": 4000}, prix=4000).status_code == 502 and fait
    relire(t)
    assert ligne(t)["contrat"]["prix_mensuel"] == 3500 and ligne(t)["stripe"]["ecart_prix"] == 4000


@pytest.mark.parametrize("encaissement", ["facture", "carte"])
def test_un_changement_de_prix_en_panne_abouti_apres_un_autre_se_voit(atelier, encaissement):
    """Le premier échoue, un second passe, puis Stripe finit le premier : ce qu'il encaisse vraiment se voit."""
    t = atelier
    abonner(t)
    facturer(t)
    t.base.fusionner_stripe("exemple", {"encaissement": encaissement})
    t.stripe.panne_envoi = "/subscriptions/sub_1"
    assert abonner(t, "pro", prix=790, statut="actif").status_code == 502
    t.stripe.panne_envoi = None
    premier = t.stripe.corps("POST", "/subscriptions/sub_1")[0]
    assert abonner(t, "essentiel", prix=3350.4, statut="actif", rythme="annuel").status_code == 200 and ligne(t)["stripe"]["ecart_prix"] is None
    t.stripe.repondre(httpx.Request("POST", "https://api.stripe.com"), premier, "/subscriptions/sub_1")
    relire(t)
    assert ligne(t)["stripe"]["ecart_prix"] == 790


@pytest.mark.parametrize("reste", [3600, -1])
def test_un_prix_en_doute_se_relit_un_jour_puis_une_derniere_fois(atelier, reste):
    """Un changement abouti après la dernière relecture de la journée se voit encore ; ensuite, plus rien ne se relit."""
    t = atelier
    abonner(t)
    facturer(t)
    t.base.fusionner_stripe("exemple", {"encaissement": "carte", "prix_en_doute": time.time() - suivi_stripe.PANNE_S + reste})
    t.stripe.abonnements["sub_1"]["items"]["data"][0]["price"]["unit_amount"] = 79000  # Stripe finit après coup
    assert suivi_stripe.a_suivre(t.base.stripe("exemple"))
    relire(t)
    s = t.base.stripe("exemple")
    assert s["preleve"]["prix"] == 790 and suivi_stripe.a_suivre(s) is (reste > 0) and bool(s["prix_en_doute"]) is (reste > 0)


@pytest.mark.parametrize("cas", ["illisible", "inconnu"])
def test_une_derniere_lecture_sans_prix_termine_le_doute_et_le_dit(atelier, caplog, cas):
    """Le reste du client se relit quand même, et rien ne se relit sans fin."""
    t = atelier
    abonner(t)
    facturer(t)
    t.base.fusionner_stripe("exemple", {"prix_en_doute": 1.0})
    if cas == "illisible":
        t.stripe.abonnements["sub_1"]["items"]["data"] *= 2
    else:
        t.stripe.en_panne = {"/subscriptions/sub_1": 404}
    avant = len(t.stripe.corps("GET", "/invoices"))
    relire(t)
    assert t.base.stripe("exemple")["prix_en_doute"] is None and "illisible chez Stripe" in caplog.text
    assert len(t.stripe.corps("GET", "/invoices")) > avant


def test_un_abonnement_delie_ne_laisse_pas_de_doute(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    t.base.fusionner_stripe("exemple", {"prix_en_doute": time.time()})
    assert t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"}).status_code == 200
    s = t.base.stripe("exemple")
    assert s["abonnement"] is None and s["prix_en_doute"] is None


def test_un_prix_relu_en_doute_ne_retire_pas_un_doute_plus_recent(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    t.base.fusionner_stripe("exemple", {"prix_en_doute": 1.0})
    vrai, neuf = t.stripe.repondre, time.time()

    def repondre(r, c, p):
        if p == "/subscriptions/sub_1":  # un autre changement commence pendant la lecture
            t.base.fusionner_stripe("exemple", {"prix_en_doute": neuf})
        return vrai(r, c, p)
    t.stripe.repondre = repondre
    relire(t)
    assert t.base.stripe("exemple")["prix_en_doute"] == neuf


def test_un_arret_avant_que_stripe_finisse_laisse_le_doute(atelier):
    """L'atelier s'arrête pendant l'appel, un passage relit encore l'ancien prix, puis Stripe finit : l'écart se voit."""
    t = atelier
    sous_contrat(t, {"mise_en_service": 0})
    facturer(t)
    vrai, retenu = t.stripe.repondre, []

    def arret(r, c, p):
        if r.method == "POST" and p == "/subscriptions/sub_1":
            retenu.append(c)
            raise RuntimeError("l'atelier s'arrête")
        return vrai(r, c, p)
    t.stripe.repondre = arret
    with pytest.raises(RuntimeError):
        changer_contrat(t, {"mise_en_service": 0, "prix_mensuel": 4000}, prix=4000)
    t.stripe.repondre = vrai
    relire(t)
    assert t.base.stripe("exemple")["preleve"]["prix"] == 3500
    vrai(httpx.Request("POST", "https://api.stripe.com"), retenu[0], "/subscriptions/sub_1")
    relire(t)
    assert ligne(t)["stripe"]["ecart_prix"] == 4000


@pytest.mark.parametrize("avant", [None, 5000.0])
def test_une_reponse_de_stripe_rend_le_doute_d_avant(atelier, avant):
    """Un changement répondu, accepté ou refusé, ne laisse pas de doute à lui, et ne retire pas celui d'un changement d'avant."""
    t = atelier
    avant = avant and time.time() - avant
    sous_contrat(t, {"mise_en_service": 0})
    facturer(t)
    t.base.fusionner_stripe("exemple", {"prix_en_doute": avant})
    assert changer_contrat(t, {"mise_en_service": 0, "prix_mensuel": 4000}, prix=4000).status_code == 200
    assert t.base.stripe("exemple")["prix_en_doute"] == avant
    t.stripe.en_panne = {"/products": 400}
    assert changer_contrat(t, {"mise_en_service": 0, "prix_mensuel": 5000}, prix=5000).status_code == 502
    s = t.base.stripe("exemple")
    assert s["prix_en_doute"] == avant and s["preleve"]["prix"] == 4000


@pytest.mark.parametrize("age", [0, suivi_stripe.PANNE_S + 60])
def test_dans_le_doute_le_meme_prix_se_redemande_a_stripe(atelier, age):
    """A échoue, B passe, A aboutit après coup : redemander B avant toute relecture le remet chez Stripe, même après un jour si
    la dernière lecture n'est pas passée."""
    t = atelier
    abonner(t)
    facturer(t)
    t.stripe.panne_envoi = "/subscriptions/sub_1"
    assert abonner(t, "pro", prix=790, statut="actif").status_code == 502
    t.stripe.panne_envoi = None
    premier = t.stripe.corps("POST", "/subscriptions/sub_1")[0]
    b = {"prix": 3350.4, "statut": "actif", "rythme": "annuel"}
    assert abonner(t, "essentiel", **b).status_code == 200
    t.stripe.repondre(httpx.Request("POST", "https://api.stripe.com"), premier, "/subscriptions/sub_1")
    t.base.fusionner_stripe("exemple", lambda s: {"prix_en_doute": s["prix_en_doute"] - age})
    appels = len(t.stripe.corps("POST", "/subscriptions/sub_1"))
    assert abonner(t, "essentiel", **b).status_code == 200
    assert len(t.stripe.corps("POST", "/subscriptions/sub_1")) == appels + 1
    assert t.stripe.abonnements["sub_1"]["items"]["data"][0]["price"]["unit_amount"] == 335040


def test_un_prix_change_pendant_la_relecture_reste(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    t.base.fusionner_stripe("exemple", {"prix_en_doute": time.time()})
    vrai, neuf = t.stripe.repondre, {**t.base.stripe("exemple")["preleve"], "prix": 790.0}

    def repondre(r, c, p):
        lu = json.loads(json.dumps(vrai(r, c, p)))
        if p == "/subscriptions/sub_1":  # lu avant ce changement, écrit après
            t.base.fusionner_stripe("exemple", {"preleve": neuf})
        return lu
    t.stripe.repondre = repondre
    relire(t)
    assert t.base.stripe("exemple")["preleve"] == neuf


def test_un_arret_pendant_un_changement_de_prix_se_voit(atelier):
    t = atelier
    sous_contrat(t, {"mise_en_service": 0})
    facturer(t)
    vrai = t.stripe.repondre

    def arret(r, c, p):
        x = vrai(r, c, p)
        if r.method == "POST" and p == "/subscriptions/sub_1":
            raise RuntimeError("l'atelier s'arrête")
        return x
    t.stripe.repondre = arret
    with pytest.raises(RuntimeError):
        changer_contrat(t, {"mise_en_service": 0, "prix_mensuel": 4000}, prix=4000)
    t.stripe.repondre = vrai
    relire(t)
    assert ligne(t)["stripe"]["ecart_prix"] == 4000


def test_un_changement_coupe_puis_repris_ne_change_pas_le_prix_deux_fois(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    t.stripe.coupe = "/subscriptions/sub_1"
    assert abonner(t, "pro", prix=790, statut="actif").status_code == 502
    relire(t)
    assert abonner(t, "pro", prix=790, statut="actif").status_code == 200
    assert len(t.stripe.corps("POST", "/subscriptions/sub_1")) == 1 and ligne(t)["abonnement"]["forfait"] == "pro"


@pytest.mark.parametrize("coupe", ["/invoices", "/invoiceitems", "/invoices/in_2/finalize"])
@pytest.mark.parametrize("change", [{}, {"echeance_jours": 60}])
def test_une_mise_en_service_coupee_ne_part_qu_une_fois(atelier, coupe, change):
    t = atelier
    abonner(t)
    facturer(t)
    t.stripe.coupe = coupe
    r = changer_contrat(t, prix=3500, mise_en_service=7500)
    assert r.status_code == 502 and "le contrat est enregistré" in r.json()["erreur"]
    assert t.get(f"{B}/contrat", headers=MEGGA).json()["contrat"]["mise_en_service"] == 7500 and ligne(t)["stripe"]["ecart_prix"] is None
    t.stripe.cles.clear()  # un jour plus tard : les clés d'idempotence ne protègent plus
    assert changer_contrat(t, change, mise_en_service=7500).status_code == 200
    assert len(emises(t, "mise-en-service")) == 1 and t.base.stripe("exemple")["mise_en_service_facturee"] == emises(t, "mise-en-service")[0]
    assert len([p for m, p, _, _ in t.stripe.appels if p.endswith("/send")]) == 1


def test_une_mise_en_service_annulee_se_redemande_a_la_reouverture(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    t.stripe.coupe = "/invoices/in_2/finalize"
    changer_contrat(t, prix=3500, mise_en_service=7500)
    t.stripe.factures["in_2"]["status"] = "void"
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    assert facturer(t).status_code == 201 and len(mises_en_service(t)) == 2


@pytest.mark.parametrize("statut", ["open", "paid"])
def test_une_mise_en_service_coupee_ne_se_redemande_pas_a_la_reouverture(atelier, statut):
    """Émise à part, sa réponse perdue, puis l'abonnement résilié : le suivant ne la demande pas une seconde fois."""
    t = atelier
    abonner(t)
    facturer(t)
    t.stripe.coupe = "/invoices/in_2/finalize"
    changer_contrat(t, prix=3500, mise_en_service=7500)
    assert not ligne(t)["stripe"]["mise_en_service_facturee"]  # la page le dit
    t.stripe.factures["in_2"]["status"] = statut
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    r = facturer(t)
    assert r.status_code == 409 and "in_2" in r.json()["erreur"] and len(t.stripe.abonnements) == 1
    assert len(t.stripe.corps("POST", "/invoices/in_2/send")) == (1 if statut == "open" else 0)
    assert t.get(f"{B}/stripe/apercu", headers=MEGGA).json()["total"] == 3500
    assert facturer(t).status_code == 201 and len(mises_en_service(t)) == 1


def test_un_lien_de_paiement_ne_redemande_pas_une_mise_en_service_emise(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    t.stripe.coupe = "/invoices/in_2/finalize"
    changer_contrat(t, prix=3500, mise_en_service=7500)
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    sous_contrat(t, {"paiement": "carte"})
    assert t.post(f"{B}/stripe/lien", headers=MEGGA).status_code == 200
    session = t.stripe.corps("POST", "/checkout/sessions")[0]
    assert session["line_items[0][price_data][unit_amount]"] == "350000" and "line_items[1][price_data][unit_amount]" not in session


def test_une_mise_en_service_refusee_par_un_abonnement_resilie_le_dit(atelier):
    t = atelier
    sous_contrat(t, {"mise_en_service": 0})
    facturer(t)
    vrai, fait = t.stripe.repondre, []

    def repondre(r, c, p):
        if p == "/customers/cus_1" and not fait:
            fait.append(1)
            resilier_dans_stripe(t)
        return vrai(r, c, p)
    t.stripe.repondre = repondre
    e = changer_contrat(t, mise_en_service=7500).json()["erreur"]
    assert "vient d'être résilié" in e and "Enregistrez-le de nouveau" not in e and not emises(t, "mise-en-service")


def test_un_refus_corrige_ne_se_rejoue_pas_un_jour(atelier):
    """Stripe rejoue son refus sous la même clé : rien n'est né, l'essai corrigé en prend une autre."""
    t = atelier
    abonner(t)
    for chemin in ("/products", "/subscriptions"):
        t.stripe.refus_envoi = chemin
        assert facturer(t).status_code == 502
    t.stripe.refus_envoi = None
    assert facturer(t).status_code == 201 and len(t.stripe.abonnements) == 1
    t.stripe.refus_envoi = "/subscriptions/sub_1"
    assert abonner(t, "pro", prix=790, statut="actif").status_code == 502
    t.stripe.refus_envoi = None
    assert abonner(t, "pro", prix=790, statut="actif").status_code == 200 and t.base.stripe("exemple")["preleve"]["prix"] == 790
    t.stripe.refus_envoi = "/invoices"
    assert changer_contrat(t, prix=3500, mise_en_service=7500).status_code == 502
    t.stripe.refus_envoi = None
    assert changer_contrat(t, mise_en_service=7500).status_code == 200 and len(emises(t, "mise-en-service")) == 1


@pytest.mark.parametrize("aboutie", [True, False])
def test_une_ouverture_en_panne_ne_s_ouvre_pas_deux_fois(atelier, aboutie):
    """Une panne ne dit pas si l'abonnement est né : la clé reste, et Stripe rejoue sa panne tant qu'il la garde."""
    t = atelier
    abonner(t)
    t.stripe.panne_envoi = "/subscriptions"
    r = facturer(t)
    assert r.status_code == 502 and "en panne (indisponible)" in r.json()["erreur"] and "demain" in r.json()["erreur"]
    t.stripe.panne_envoi = None
    assert facturer(t).status_code == 502 and not t.stripe.abonnements and ligne(t)["stripe"]["deja_facture"]
    if aboutie:  # Stripe finit l'opération après coup
        t.stripe.repondre(httpx.Request("POST", "https://api.stripe.com"), t.stripe.corps("POST", "/subscriptions")[0], "/subscriptions")
    else:
        t.stripe.gardees.clear()  # le lendemain
    assert facturer(t).json()["abonnement"] == "sub_1" and len(t.stripe.abonnements) == 1


@pytest.mark.parametrize("voie", ["autre échéance", "lien de MEGGA", "lien du client"])
def test_apres_une_ouverture_en_panne_rien_d_autre_ne_s_ouvre(atelier, voie):
    """Elle peut encore aboutir : une autre ouverture ferait deux abonnements. Un jour plus tard, elle n'aboutira plus."""
    t = atelier
    abonner(t)
    t.stripe.panne_envoi = "/subscriptions"
    facturer(t)
    facturer(t)  # la même, reprise : sa première date se garde
    t.stripe.panne_envoi = None

    def geste():
        return facturer(t, echeance_jours=10) if voie == "autre échéance" else t.post(f"{B}/stripe/lien", headers=CLIENT if "client" in voie else MEGGA)
    r = geste()
    assert r.status_code == 409 and ("écrivez à MEGGA" if "client" in voie else "attendez demain") in r.json()["erreur"]
    assert not t.stripe.abonnements and not t.stripe.corps("POST", "/checkout/sessions")
    t.base.fusionner_stripe("exemple", {"panne": {**t.base.stripe("exemple")["panne"], "quand": time.time() - routes_stripe.PANNE_S - 1}})
    assert geste().status_code in (200, 201)


def test_une_ouverture_en_panne_garde_sa_premiere_date(atelier):
    t = atelier
    abonner(t)
    t.stripe.panne_envoi = "/subscriptions"
    facturer(t)
    panne = t.base.stripe("exemple")["panne"]
    t.base.fusionner_stripe("exemple", {"panne": {**panne, "quand": panne["quand"] - 5000}})
    facturer(t)
    assert t.base.stripe("exemple")["panne"]["quand"] == panne["quand"] - 5000
    t.base.fusionner_stripe("exemple", {"panne": {**panne, "quand": 1.0}})  # un nouvel essai, le lendemain : une nouvelle panne
    facturer(t)
    assert t.base.stripe("exemple")["panne"]["quand"] >= panne["quand"]


@pytest.mark.parametrize("fin", ["reliée puis résiliée", "résiliée dans Stripe"])
def test_une_panne_denouee_n_arrete_plus_rien(atelier, fin):
    t = atelier
    abonner(t)
    t.stripe.panne_envoi = "/subscriptions"
    facturer(t)
    t.stripe.panne_envoi = None
    t.stripe.repondre(httpx.Request("POST", "https://api.stripe.com"), t.stripe.corps("POST", "/subscriptions")[0], "/subscriptions")
    if fin == "reliée puis résiliée":
        assert facturer(t).status_code == 201
        t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    else:
        resilier_dans_stripe(t)
    assert not t.base.stripe("exemple").get("panne") and facturer(t, echeance_jours=10).json()["abonnement"] == "sub_2"


def test_une_recharge_en_panne_garde_sa_cle(atelier):
    t = atelier
    sous_contrat(t, {"conversations": 4}, {"seuil_recharge": 2})
    facturer(t)
    t.stripe.panne_envoi = "/invoiceitems"
    for _ in range(3):
        assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "à finir"}]
    assert [f["status"] for f in t.stripe.factures.values()].count("draft") == 1  # un seul brouillon, jamais trois
    t.stripe.panne_envoi = None
    t.stripe.gardees.clear()
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "open"}]
    assert len(emises(t, "recharge")) == 1


def par_carte(t):
    sous_contrat(t, {"paiement": "carte", "mise_en_service": 0}, {"statut": "actif"})
    prix = {"id": "price_1", "unit_amount": 350000, "currency": "chf", "recurring": {"interval": "month", "interval_count": 1}}
    t.stripe.abonnements["sub_9"] = {"id": "sub_9", "customer": "cus_1", "status": "active", "default_payment_method": "pm_1",
                                     "metadata": {"client": "exemple", "forfait": SUR_CONTRAT}, "items": {"data": [{"id": "si_1", "price": prix}]}}
    t.base.fusionner_stripe("exemple", {"client": "cus_1", "abonnement": "sub_9", "encaissement": "carte",
                                        "preleve": {"forfait": SUR_CONTRAT, "rythme": "mensuel", "prix": 3500.0, "devise": "CHF"}})


def mise_par_carte_coupee(t):
    """Un contrat payé par carte, sa mise en service émise à part et coupée avant d'être prélevée, puis l'abonnement résilié."""
    par_carte(t)
    t.stripe.coupe = "/invoices/in_1/finalize"
    assert changer_contrat(t, {"paiement": "carte"}, mise_en_service=7500).status_code == 502
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    assert t.stripe.factures["in_1"]["status"] == "open" and t.stripe.factures["in_1"]["collection_method"] == "charge_automatically"


@pytest.mark.parametrize("qui", ["megga", "client"])
def test_une_mise_en_service_par_carte_coupee_se_redemande_au_lien(atelier, qui):
    """Jamais prélevée, elle ne le serait plus : annulée, elle passe dans le paiement suivant."""
    t = atelier
    mise_par_carte_coupee(t)
    assert t.post(f"{B}/stripe/lien", headers=MEGGA if qui == "megga" else CLIENT).status_code == 200
    assert t.stripe.corps("POST", "/checkout/sessions")[0]["line_items[1][price_data][unit_amount]"] == "750000"
    assert t.stripe.factures["in_1"]["status"] == "void" and not ligne(t)["stripe"]["mise_en_service_facturee"]


def test_une_mise_en_service_par_carte_coupee_se_redemande_sur_facture(atelier):
    t = atelier
    mise_par_carte_coupee(t)
    sous_contrat(t)
    assert facturer(t).status_code == 201 and t.stripe.factures["in_1"]["status"] == "void" and t.stripe.factures["in_2"]["total"] == 1100000


@pytest.mark.parametrize("statut", [500, 429, 401, 0])
def test_un_prelevement_sans_reponse_ne_perd_pas_la_mise_en_service(atelier, statut):
    """Ni notée ni oubliée : la page le dit, et le contrat enregistré de nouveau prélève la même facture, une fois."""
    t = atelier
    par_carte(t)
    if statut:
        t.stripe.refus_envoi, t.stripe.refus_statut = "/invoices/in_1/pay", statut
    else:
        t.stripe.coupe = "/invoices/in_1/pay"  # prélevée, sans que l'atelier le sache
    r = changer_contrat(t, {"paiement": "carte"}, mise_en_service=7500)
    assert r.status_code in (409, 502) and "pas sa mise en service" in r.json()["erreur"] and not ligne(t)["stripe"]["mise_en_service_facturee"]
    t.stripe.refus_envoi = None
    t.stripe.gardees.clear()  # le lendemain
    assert changer_contrat(t, {"paiement": "carte"}, mise_en_service=7500).status_code == 200 and ligne(t)["stripe"]["mise_en_service_facturee"]
    assert t.stripe.factures["in_1"]["status"] == "paid" and len(emises(t, "mise-en-service")) == 1
    assert len(t.stripe.corps("POST", "/invoices/in_1/pay")) == (2 if statut else 1)


def test_une_mise_en_service_deja_payee_ne_se_renvoie_pas(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    t.stripe.coupe = "/invoices/in_2/finalize"
    changer_contrat(t, prix=3500, mise_en_service=7500)
    t.stripe.factures["in_2"]["status"] = "paid"
    assert changer_contrat(t, mise_en_service=7500).status_code == 200 and ligne(t)["stripe"]["mise_en_service_facturee"]
    assert not t.stripe.corps("POST", "/invoices/in_2/send")


def test_une_carte_refusee_laisse_la_mise_en_service_a_payer(atelier):
    t = atelier
    par_carte(t)
    t.stripe.refus_envoi, t.stripe.refus_statut = "/invoices/in_1/pay", 402
    assert changer_contrat(t, {"paiement": "carte"}, mise_en_service=7500).status_code == 200
    assert ligne(t)["stripe"]["mise_en_service_facturee"] and t.stripe.factures["in_1"]["status"] == "open"


@pytest.mark.parametrize("voie", ["facturer", "lien de MEGGA", "lien du client"])
def test_une_mise_en_service_emise_a_un_autre_montant_ne_part_pas(atelier, voie):
    """Émise à 7500, le contrat dit maintenant 5000 : MEGGA l'annule, rien ne s'envoie avant."""
    t = atelier
    abonner(t)
    facturer(t)
    t.stripe.coupe = "/invoices/in_2/finalize"
    changer_contrat(t, prix=3500, mise_en_service=7500)
    changer_contrat(t, {"mise_en_service": 5000}, mise_en_service=5000)
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    if voie == "facturer":
        r = facturer(t)
    else:
        sous_contrat(t, {"paiement": "carte", "mise_en_service": 5000})
        r = t.post(f"{B}/stripe/lien", headers=MEGGA if voie == "lien de MEGGA" else CLIENT)
    assert r.status_code == 409 and ("écrivez à MEGGA" if voie == "lien du client" else "demande déjà 7500 CHF") in r.json()["erreur"]
    assert not t.stripe.corps("POST", "/invoices/in_2/send") and not ligne(t)["stripe"]["mise_en_service_facturee"]
    assert len(t.stripe.abonnements) == 1 and not t.stripe.corps("POST", "/checkout/sessions")


def test_une_mise_en_service_deja_emise_ne_change_pas_de_montant(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    t.stripe.coupe = "/invoices/in_2/finalize"
    changer_contrat(t, prix=3500, mise_en_service=7500)
    r = changer_contrat(t, {"mise_en_service": 7000}, mise_en_service=7000)
    assert r.status_code == 409 and "in_2" in r.json()["erreur"] and "7500 CHF" in r.json()["erreur"] and len(emises(t, "mise-en-service")) == 1
    t.stripe.factures["in_2"]["status"] = "void"
    assert changer_contrat(t, {"mise_en_service": 7000}, mise_en_service=7000).status_code == 200 and emises(t, "mise-en-service") == ["in_3"]


def test_une_mise_en_service_annulee_se_refacture_toujours(atelier):
    """Payée par carte, ou après une résiliation : sa facture se suit aussi, sans abonnement payé sur facture."""
    t = atelier
    sous_contrat(t)
    facturer(t)
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    assert t.get(f"{B}/stripe/apercu", headers=MEGGA).json()["mise_en_service"] == 0
    t.stripe.factures["in_1"]["status"] = "void"
    t.post("/atelier/recharges/evaluer", headers=MEGGA)
    assert t.get(f"{B}/stripe/apercu", headers=MEGGA).json()["mise_en_service"] == 7500


def test_resilier_attend_la_fin_d_un_autre_geste(atelier):
    t = atelier
    sous_contrat(t)
    facturer(t)
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "fin"})
    vrai, refus = t.stripe.repondre, []

    def repondre(r, c, p):
        if p == "/customers/cus_1" and not refus:
            refus.append(t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"}).json()["erreur"])
            refus.append(t.post(f"{B}/stripe/reprendre", headers=MEGGA).json()["erreur"])
        return vrai(r, c, p)
    t.stripe.repondre = repondre
    assert changer_contrat(t, {"bon_de_commande": "PO-9"}).status_code == 200
    assert len(refus) == 2 and all("un autre geste est en cours" in x for x in refus)
    assert ligne(t)["stripe"]["relie"] and t.stripe.abonnements["sub_1"]["status"] == "active"


def test_une_resiliation_lue_pendant_un_contrat_reste(atelier):
    """L'événement de Stripe n'attend pas la réservation : le contrat s'enregistre, sans rendre « actif » ni rien facturer."""
    t = atelier
    sous_contrat(t, {"mise_en_service": 0})
    facturer(t)
    vrai, fait = t.stripe.repondre, []

    def repondre(r, c, p):
        if p == "/customers/cus_1" and not fait:
            fait.append(1)
            resilier_dans_stripe(t)
        return vrai(r, c, p)
    t.stripe.repondre = repondre
    r = changer_contrat(t, mise_en_service=7500)
    assert r.status_code == 409 and "résilié" in r.json()["erreur"] and not emises(t, "mise-en-service")
    l = ligne(t)
    assert l["abonnement"]["statut"] == "parti" and l["revenu"] == 0 and l["contrat"]["mise_en_service"] == 7500


def test_une_resiliation_lue_pendant_un_changement_de_forfait_reste(atelier):
    """Payée par carte : la page envoyait « actif », l'abonnement vient d'être résilié."""
    t = atelier
    abonner(t, "essentiel", 349, statut="actif")
    prix = {"id": "price_1", "unit_amount": 34900, "currency": "chf", "recurring": {"interval": "month", "interval_count": 1}}
    t.stripe.abonnements["sub_9"] = {"id": "sub_9", "customer": "cus_1", "status": "active", "metadata": {"client": "exemple"},
                                     "items": {"data": [{"id": "si_1", "price": prix}]}}
    t.base.fusionner_stripe("exemple", {"client": "cus_1", "abonnement": "sub_9", "encaissement": "carte"})
    vrai = t.stripe.repondre

    def repondre(r, c, p):
        x = vrai(r, c, p)
        if p == "/subscriptions/sub_9" and r.method == "POST":
            t.stripe.repondre = vrai
            resilier_dans_stripe(t, "sub_9")
        return x
    t.stripe.repondre = repondre
    r = abonner(t, "pro", 790, statut="actif")
    assert r.status_code == 200 and r.json()["statut"] == "parti" and ligne(t)["revenu"] == 0


def test_deux_prix_en_meme_temps(atelier):
    """Deux membres enregistrent : le second attend, l'atelier et Stripe ne se séparent jamais."""
    t = atelier
    sous_contrat(t)
    facturer(t)
    vrai, codes = t.stripe.repondre, []

    def repondre(r, c, p):
        if p == "/subscriptions/sub_1" and c.get("items[0][price_data][unit_amount]") == "420000":
            codes.append(changer_contrat(t, {"prix_mensuel": 5000}, prix=5000).status_code)
        return vrai(r, c, p)
    t.stripe.repondre = repondre
    assert changer_contrat(t, {"prix_mensuel": 4200}, prix=4200).status_code == 200 and codes == [409]
    assert ligne(t)["revenu"] == 4200 and t.stripe.abonnements["sub_1"]["items"]["data"][0]["price"]["unit_amount"] == 420000


def test_le_nom_du_contrat_suit_sur_les_factures(atelier):
    t = atelier
    sous_contrat(t)
    facturer(t)
    produit = t.stripe.abonnements["sub_1"]["items"]["data"][0]["price"]["product"]
    assert changer_contrat(t, {"nom": "Entreprise Genève"}).status_code == 200
    assert t.stripe.produits[produit] == "Entreprise Genève, mensuel" and not t.stripe.corps("POST", "/subscriptions/sub_1")


def test_une_adresse_changee_arrive_chez_stripe(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    n = len(t.stripe.corps("POST", "/customers/cus_1"))
    fiche = lambda **c: t.patch(f"{B}/fiche", headers=MEGGA, json=c)  # noqa: E731
    assert fiche(responsable_telephone="+41 22 000 00 00").status_code == 200 and len(t.stripe.corps("POST", "/customers/cus_1")) == n
    assert fiche(responsable_email=None).status_code == 409  # ses factures n'auraient plus d'adresse
    t.stripe.en_panne = {"/customers/cus_1": 500}
    assert fiche(responsable_email="finances@exemple.ch").status_code == 502
    assert t.get(B, headers=MEGGA).json()["fiche"]["responsable_email"] == "compta@exemple.ch"  # Stripe d'abord
    t.stripe.en_panne = {}
    assert fiche(responsable_email="finances@exemple.ch").status_code == 200
    assert t.stripe.corps("POST", "/customers/cus_1")[-1]["email"] == "finances@exemple.ch"


def test_un_champ_vide_le_pays_et_le_bon_de_commande_suivent_chez_stripe(atelier):
    t = atelier
    sous_contrat(t)
    facturer(t)
    envoye = lambda: t.stripe.corps("POST", "/customers/cus_1")[-1]  # noqa: E731
    t.patch(f"{B}/fiche", headers=MEGGA, json={"adresse": None})
    assert envoye()["address[line1]"] == "" and envoye()["address[city]"] == "Genève"
    assert t.put(f"{B}/pays", headers=MEGGA, json={"pays": "FR"}).json()["pays"] == "FR" and envoye()["address[country]"] == "FR"
    assert envoye()["invoice_settings[custom_fields][0][value]"] == "PO-2027-14"
    assert abonner(t, prix=349, statut="actif").status_code == 200  # revenu au catalogue : le bon de commande était celui du contrat
    assert envoye()["invoice_settings[custom_fields][0][value]"] == "CHE-123.456.789 TVA"


def test_les_montants_se_disent_au_centime(atelier):
    t = atelier
    for trop_fin in ({"prix_mensuel": 99.999}, {"mise_en_service": 100.005}, {"recharge": {"conversations": 10, "prix": 1.234}}):
        assert t.put(f"{B}/contrat", headers=MEGGA, json={"contrat": {**CONTRAT, **trop_fin}, "abonnement": ABO}).status_code == 422
    sous_contrat(t, {"prix_mensuel": 12345.67}, {"rythme": "annuel"})
    assert "148148,04 CHF" in facturer(t, prix=1).json()["erreur"]


def test_la_cle_de_stripe_ne_se_dit_jamais(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    t.stripe.en_panne = {"/invoices": 401}
    r = t.get(f"{B}/factures", headers=MEGGA)
    assert r.status_code == 502 and "indisponible" not in r.json()["erreur"] and "clé" in r.json()["erreur"]


# La fin


def test_une_facture_payee_apres_la_resiliation_reste_une_rentree(atelier):
    t = atelier
    sous_contrat(t)
    facturer(t)
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    evenement(t, "invoice.paid", {"id": "in_1", "customer": "cus_1", "subscription": "sub_1", "amount_paid": 350000, "currency": "chf"})
    assert t.get("/atelier/factures", headers=MEGGA).json()["factures"][0]["montant"] == 3500
    assert ligne(t)["abonnement"]["statut"] == "parti"


def test_un_abonnement_encaisse_ne_se_retire_pas_a_la_main(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    assert t.delete(f"{B}/abonnement", headers=MEGGA).status_code == 409
    for statut in ("parti", "essai"):
        assert abonner(t, statut=statut).status_code == 409
        assert abonner(t, statut=statut, prix=349).status_code == 409
    assert ligne(t)["abonnement"]["statut"] == "actif"
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    assert t.delete(f"{B}/abonnement", headers=MEGGA).status_code == 409


def test_un_dossier_deja_facture_se_garde(atelier):
    """Retiré puis ressaisi, il perdrait ses abonnements résiliés : Stripe rejouerait le premier, ou refacturerait la mise en service."""
    t = atelier
    sous_contrat(t)
    assert not ligne(t)["stripe"]["deja_facture"]
    facturer(t)
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    r = t.delete(f"{B}/abonnement", headers=MEGGA)
    assert r.status_code == 409 and "déjà facturé" in r.json()["erreur"] and ligne(t)["stripe"]["deja_facture"]
    # L'erreur de saisie se corrige dans le contrat ; le nouvel abonnement est un vrai, sans seconde mise en service.
    sous_contrat(t, {"conversations": 6000})
    assert facturer(t).json()["abonnement"] == "sub_2" and t.stripe.abonnements["sub_2"]["status"] == "active" and len(mises_en_service(t)) == 1


def test_retirer_ferme_le_lien_encore_ouvert(atelier):
    t = atelier
    sous_contrat(t, {"paiement": "carte"})
    t.post(f"{B}/stripe/lien", headers=MEGGA)
    session = t.base.stripe("exemple")["session"]["id"]
    assert t.delete(f"{B}/abonnement", headers=MEGGA).status_code == 200 and t.stripe.corps("POST", f"/checkout/sessions/{session}/expire")


def test_une_ouverture_coupee_puis_resiliee_ne_se_facture_pas_deux_fois(atelier):
    """Sa première facture, que Stripe émet une heure plus tard, demande déjà le mois et la mise en service."""
    t = atelier
    sous_contrat(t)
    t.stripe.coupe = "/subscriptions"
    assert facturer(t).status_code == 502
    sous_contrat(t, {"echeance_jours": 30})  # d'autres conditions : la reprise dit quoi résilier et quoi annuler
    r = facturer(t)
    assert r.status_code == 409 and "in_1" in r.json()["erreur"]
    t.stripe.factures["in_1"].update(status="open", number="MEGGA-0001")
    resilier_dans_stripe(t)
    r = facturer(t)
    assert r.status_code == 409 and "MEGGA-0001" in r.json()["erreur"] and len(t.stripe.abonnements) == 1
    for h in (CLIENT, MEGGA):  # la même facture, payée par carte en plus
        sous_contrat(t, {"paiement": "carte"}, {"statut": "essai"})
        t.base.statut("exemple", "essai")
        r = t.post(f"{B}/stripe/lien", headers=h)
        assert r.status_code == 409 and "MEGGA-0001" in r.json()["erreur"]
    t.stripe.factures["in_1"]["status"] = "void"
    sous_contrat(t)
    assert facturer(t).json()["abonnement"] == "sub_2"


def coupee_payee_resiliee(t, evenement_lu=True, **contrat):
    sous_contrat(t, contrat)
    t.stripe.coupe = "/subscriptions"
    facturer(t)
    t.stripe.factures["in_1"].update(status="paid", number="MEGGA-0001", created=int(time.time()))
    resilier_dans_stripe(t, evenement_lu=evenement_lu)


@pytest.mark.parametrize("evenement_lu", [True, False])
def test_une_ouverture_coupee_payee_puis_resiliee_se_dit_une_fois(atelier, evenement_lu):
    """Le mois et la mise en service déjà payés : MEGGA le sait avant de facturer encore, et la mise en service ne repart pas."""
    t = atelier
    coupee_payee_resiliee(t, evenement_lu)
    r = facturer(t)
    assert r.status_code == 409 and "MEGGA-0001" in r.json()["erreur"] and len(t.stripe.abonnements) == 1
    assert t.get(f"{B}/stripe/apercu", headers=MEGGA).json()["mise_en_service"] == 0
    assert facturer(t).json()["abonnement"] == "sub_2" and len(mises_en_service(t)) == 1


@pytest.mark.parametrize("evenement_lu", [True, False])
def test_une_fois_dite_le_meme_achat_ouvre_un_abonnement_neuf(atelier, evenement_lu):
    """Même prix, même contrat : sans une clé neuve, Stripe rendrait l'abonnement résilié."""
    t = atelier
    coupee_payee_resiliee(t, evenement_lu, mise_en_service=0)
    assert facturer(t).status_code == 409
    assert facturer(t).json()["abonnement"] == "sub_2"


def test_une_ouverture_coupee_payee_deux_mois_garde_sa_mise_en_service(atelier):
    """La facture la plus récente ne demande que le mois ; la première portait la mise en service."""
    t = atelier
    coupee_payee_resiliee(t)
    t.stripe.nouvelle_facture("cus_1", 45, "sub_1")
    t.stripe.factures["in_2"].update(status="paid", number="MEGGA-0002", created=int(time.time()) + 31 * 86400, total=350000)
    dit = facturer(t).json()["erreur"]
    assert "MEGGA-0002, MEGGA-0001" in dit and "La mise en service y était comprise" in dit
    assert t.get(f"{B}/stripe/apercu", headers=MEGGA).json()["mise_en_service"] == 0
    assert facturer(t).json()["abonnement"] == "sub_2" and len(mises_en_service(t)) == 1


def test_une_mise_en_service_ajoutee_depuis_reste_a_facturer(atelier):
    """La facture payée ne demandait que le mois."""
    t = atelier
    coupee_payee_resiliee(t, mise_en_service=0)
    sous_contrat(t)
    r = facturer(t)
    assert r.status_code == 409 and "mise en service" not in r.json()["erreur"]
    assert t.get(f"{B}/stripe/apercu", headers=MEGGA).json()["mise_en_service"] == 7500


def test_la_facture_payee_d_un_abonnement_relie_n_arrete_pas_une_reprise(atelier):
    t = atelier
    sous_contrat(t, {"mise_en_service": 0})
    facturer(t)
    t.stripe.factures["in_1"].update(status="paid", created=int(time.time()))
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    t.stripe.panne_envoi = "/subscriptions"
    assert facturer(t).status_code == 502
    t.stripe.panne_envoi = None
    t.stripe.gardees.clear()  # le lendemain
    assert facturer(t).status_code == 201


def test_la_meme_au_lien_de_paiement(atelier):
    t = atelier
    coupee_payee_resiliee(t)
    sous_contrat(t, {"paiement": "carte"}, {"statut": "essai"})
    t.base.statut("exemple", "essai")
    for h, mot in ((CLIENT, "écrivez à MEGGA"), (CLIENT, "écrivez à MEGGA"), (MEGGA, "MEGGA-0001")):  # le client ne la solde pas
        r = t.post(f"{B}/stripe/lien", headers=h)
        assert r.status_code == 409 and mot in r.json()["erreur"]
    assert t.post(f"{B}/stripe/lien", headers=MEGGA).status_code == 200


@pytest.mark.parametrize(("autres", "arrete"), [({}, True), ({"created": 1000}, False), ({"collection_method": "charge_automatically"}, False)])
def test_seule_la_facture_de_l_ouverture_coupee_arrete(atelier, autres, arrete):
    t = atelier
    coupee_payee_resiliee(t)
    t.stripe.factures["in_1"].update(autres)
    assert ("MEGGA-0001" in (facturer(t).json().get("erreur") or "")) is arrete


@pytest.mark.parametrize("chemin", ["/customers/cus_1", "/subscriptions"])
def test_une_ouverture_que_stripe_refuse_se_retire_encore(atelier, chemin):
    """Rien n'est ouvert, rien n'est facturé : l'abonnement se retire. Une réponse perdue, elle, le garde."""
    t = atelier
    abonner(t)
    t.stripe.refus_envoi = chemin
    assert facturer(t).status_code == 502 and not t.stripe.factures and not ligne(t)["stripe"]["deja_facture"]
    t.stripe.refus_envoi = None
    assert t.delete(f"{B}/abonnement", headers=MEGGA).status_code == 200
    abonner(t, "pro")
    t.stripe.coupe = "/subscriptions"
    facturer(t)
    t.stripe.refus_envoi = "/customers/cus_1"
    facturer(t)
    assert ligne(t)["stripe"]["deja_facture"]
    resilier_dans_stripe(t, evenement_lu=False)  # refusée ensuite : le doute d'avant reste
    t.stripe.refus_envoi = "/subscriptions"
    assert facturer(t).status_code == 502 and ligne(t)["stripe"]["deja_facture"] and t.delete(f"{B}/abonnement", headers=MEGGA).status_code == 409


@pytest.mark.parametrize("statut", [409, 429])
def test_une_ouverture_que_stripe_fait_attendre_garde_son_dossier(atelier, statut):
    """« Attendez » n'est pas un refus : la même demande est peut-être en train d'aboutir."""
    t = atelier
    abonner(t)
    t.stripe.refus_envoi, t.stripe.refus_statut = "/subscriptions", statut
    facturer(t)
    assert ligne(t)["stripe"]["deja_facture"] and t.delete(f"{B}/abonnement", headers=MEGGA).status_code == 409


def test_une_ouverture_garde_la_date_de_la_premiere(atelier):
    """La facture née à la première tentative se cherche depuis elle, pas depuis la dernière."""
    t = atelier
    coupee_payee_resiliee(t)
    avant = time.time() - 9000
    t.base.fusionner_stripe("exemple", {"ouverture": avant})
    t.stripe.factures["in_1"].update(created=int(avant), status="void")
    t.stripe.panne_envoi = "/subscriptions"
    assert facturer(t).status_code == 502 and t.base.stripe("exemple")["ouverture"] == avant
    t.stripe.factures["in_1"]["status"] = "paid"
    assert "MEGGA-0001" in facturer(t).json()["erreur"]


def test_un_refus_tardif_n_efface_pas_l_ouverture_d_un_autre_geste(atelier):
    t = atelier
    abonner(t)
    vrai = t.stripe.repondre

    def repondre(r, c, p):
        if r.method == "POST" and p == "/products":  # la réservation a expiré : un autre geste l'a prise, et ouvre
            t.base.fusionner_stripe("exemple", {"reservee": 1.0, "ouverture": 2.0})
            t.stripe.refus_envoi = "/subscriptions"
        return vrai(r, c, p)
    t.stripe.repondre = repondre
    assert facturer(t).status_code == 502 and t.base.stripe("exemple")["ouverture"] == 2.0


def test_un_abonnement_rejoue_par_stripe_et_deja_resilie_ne_se_relie_pas(atelier):
    """Le même achat sous la même clé : Stripe rend sa réponse d'alors, « active », pour un abonnement résilié depuis."""
    t = atelier
    sous_contrat(t)
    t.stripe.coupe = "/subscriptions"
    facturer(t)
    resilier_dans_stripe(t, evenement_lu=False)
    r = facturer(t)
    assert r.status_code == 409 and "recommencez" in r.json()["erreur"] and not ligne(t)["stripe"]["relie"]
    assert facturer(t).json()["abonnement"] == "sub_2" and t.stripe.abonnements["sub_2"]["status"] == "active"


def test_la_facture_d_un_abonnement_relie_puis_resilie_n_empeche_rien(atelier):
    t = atelier
    sous_contrat(t)
    facturer(t)
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    assert t.stripe.factures["in_1"]["status"] == "open" and facturer(t).status_code == 201


def test_resilier_a_la_fin_de_la_periode_puis_reprendre(atelier):
    t = atelier
    abonner(t)
    assert t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "fin"}).status_code == 409  # rien d'encaissé
    facturer(t)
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
    facturer(t)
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
    facturer(t)
    t.stripe.abonnements["sub_1"]["status"] = "canceled"
    assert t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"}).json()["resilie"]
    assert not ligne(t)["stripe"]["relie"]


def test_la_resiliation_faite_au_portail_se_voit(atelier):
    t = atelier
    abonner(t)
    facturer(t)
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
    facturer(t)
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
    facturer(t)
    t.stripe.factures = {"in_1": facture(), "in_2": facture(id="in_2", status="draft"), "in_3": facture(id="in_3", total=0),
                         "in_4": facture(id="in_4", customer="cus_autre")}
    vues = t.get(f"{B}/factures", headers=CLIENT).json()["factures"]
    assert [f["id"] for f in vues] == ["in_1"] and vues[0]["montant"] == 3500 and vues[0]["numero"] == "MEGGA-0001"
    assert [f["id"] for f in t.get(f"{B}/factures", headers=MEGGA).json()["factures"]] == ["in_3", "in_2", "in_1"]
    t.stripe.en_panne = {"/invoices": 500}
    assert t.get(f"{B}/factures", headers=CLIENT).status_code == 502


def test_un_virement_recu_paie_la_facture(atelier):
    t = atelier
    abonner(t)
    facturer(t)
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
    facturer(t)
    evenement(t, "invoice.paid", {"id": "in_1", "customer": "cus_1", "subscription": "sub_1", "currency": "chf", **paye})
    f = t.get("/atelier/factures", headers=MEGGA).json()["factures"]
    assert len(f) == 1 and f[0]["montant"] == 3500 and f[0]["statut"] == "payee"


def test_la_recharge_d_une_entreprise_facturee_part_sur_facture(atelier):
    t = atelier
    sous_contrat(t, {"conversations": 4}, {"seuil_recharge": 2})  # quatre personnes servies aujourd'hui : l'enveloppe est vide
    facturer(t)
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "open"}]
    f = t.stripe.corps("POST", "/invoices")[0]
    assert f["collection_method"] == "send_invoice" and f["days_until_due"] == "45" and "default_payment_method" not in f
    assert t.stripe.corps("POST", "/invoices/in_2/send") and not t.stripe.corps("POST", "/invoices/in_2/pay")
    assert ligne(t)["enveloppe"] == 1004 and not ligne(t)["stripe"]["recharge_en_cours"]
    # Une seule recharge, même réévaluée ; son paiement, plus tard, ne la recompte pas.
    t.base.fusionner_stripe("exemple", {"derniere_tentative": 0})
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == []
    evenement(t, "invoice.paid", {"id": "in_2", "customer": "cus_1", "amount_paid": 60000, "currency": "chf",
                                 "metadata": {"type": "recharge", "client": "exemple", "conversations": "1000"}})
    assert ligne(t)["enveloppe"] == 1004


def test_une_recharge_dont_l_envoi_echoue_ne_se_refacture_pas(atelier):
    t = atelier
    sous_contrat(t, {"conversations": 4}, {"seuil_recharge": 2})
    facturer(t)
    t.stripe.en_panne = {"/invoices/in_2/send": 500}
    t.post("/atelier/recharges/evaluer", headers=MEGGA)
    assert t.base.stripe("exemple")["a_envoyer"] == ["in_2"] and ligne(t)["enveloppe"] == 1004  # due, donc comptée
    t.stripe.en_panne = {}
    t.base.fusionner_stripe("exemple", {"derniere_tentative": 0})
    t.post("/atelier/recharges/evaluer", headers=MEGGA)
    assert len(t.stripe.corps("POST", "/invoices")) == 1 and len(t.stripe.corps("POST", "/invoices/in_2/send")) == 2
    assert not t.base.stripe("exemple")["a_envoyer"]


@pytest.mark.parametrize("coupe", ["/invoices", "/invoiceitems", "/invoices/in_2/finalize", "/invoices/in_2/send"])
@pytest.mark.parametrize("un_jour", [False, True])
def test_une_recharge_coupee_ne_se_facture_pas_deux_fois(atelier, coupe, un_jour):
    """Stripe a émis la facture, sa réponse s'est perdue : le passage suivant la retrouve, au prix d'alors, et la compte une fois."""
    t = atelier
    sous_contrat(t, {"conversations": 4}, {"seuil_recharge": 2})
    facturer(t)
    t.stripe.coupe = coupe
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).status_code == 200
    if un_jour:
        t.stripe.cles.clear()
        t.base.fusionner_stripe("exemple", {"derniere_tentative": time.time() - 90_000})
    assert changer_contrat(t, {"conversations": 4, "recharge": {"conversations": 500, "prix": 900}}, {"seuil_recharge": 2}).status_code == 200
    for _ in range(2):
        assert t.post("/atelier/recharges/evaluer", headers=MEGGA).status_code == 200
    assert len(emises(t, "recharge")) == 1 and t.stripe.factures[emises(t, "recharge")[0]]["total"] == 60000
    assert ligne(t)["enveloppe"] == 1004 and not t.base.stripe("exemple")["recharge_a_finir"]


@pytest.mark.parametrize(("statut", "resultat"), [(500, "à finir"), (409, "à finir"), (429, "à finir"), (400, "refusée"), (401, "refusée")])
def test_une_recharge_que_stripe_refuse_ou_fait_attendre(atelier, statut, resultat):
    """Un refus la termine ; une panne ou un « attendez » la garde, et le passage suivant la finit."""
    t = atelier
    sous_contrat(t, {"conversations": 4}, {"seuil_recharge": 2})
    facturer(t)
    t.stripe.en_panne = {"/invoices": statut}
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": resultat}]
    t.stripe.en_panne = {}
    t.stripe.gardees.clear()  # la panne gardée sous sa clé : le lendemain
    suite = t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"]
    assert suite == ([] if resultat == "refusée" else [{"client": "exemple", "resultat": "open"}])


@pytest.mark.parametrize("statut", [401, 403])
def test_une_cle_refusee_n_use_pas_les_recharges_du_mois(atelier, statut):
    t = atelier
    sous_contrat(t, {"conversations": 4}, {"seuil_recharge": 2})
    facturer(t)
    t.stripe.refus_envoi, t.stripe.refus_statut = "/invoices", statut
    for _ in range(routes_stripe.RECHARGES_MAX + 1):
        t.base.fusionner_stripe("exemple", {"derniere_tentative": 0})
        assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "refusée"}]
    t.stripe.refus_envoi = None
    t.base.fusionner_stripe("exemple", {"derniere_tentative": 0})
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "open"}]
    assert len(emises(t, "recharge")) == 1


def test_un_vrai_refus_compte_parmi_les_recharges_du_mois(atelier):
    t = atelier
    sous_contrat(t, {"conversations": 4}, {"seuil_recharge": 2})
    facturer(t)
    t.stripe.refus_envoi = "/invoices"
    resultats = []
    for _ in range(routes_stripe.RECHARGES_MAX + 1):
        t.base.fusionner_stripe("exemple", {"derniere_tentative": 0})
        resultats += [x["resultat"] for x in t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"]]
    assert resultats == ["refusée"] * routes_stripe.RECHARGES_MAX + ["plafond du mois"]


def test_une_cle_refusee_au_prelevement_reprend_la_meme_facture(atelier):
    """Émise, puis la clé refusée au prélèvement : la tentative suivante prélève celle-là, sans en émettre une autre."""
    t = atelier
    par_carte(t)
    changer_contrat(t, {"paiement": "carte", "mise_en_service": 0, "conversations": 4}, {"seuil_recharge": 2})
    t.stripe.refus_envoi, t.stripe.refus_statut = "/invoices/in_1/pay", 401
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "refusée"}]
    t.stripe.refus_envoi = None
    t.stripe.cles.clear()  # deux jours plus tard, Stripe a oublié les clés
    t.base.fusionner_stripe("exemple", {"derniere_tentative": 0})
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "paid"}]
    assert emises(t, "recharge") == ["in_1"]


def test_un_seuil_retire_arrete_la_recharge_a_finir(atelier):
    t = atelier
    sous_contrat(t, {"conversations": 4}, {"seuil_recharge": 2})
    facturer(t)
    t.stripe.panne_envoi = "/invoiceitems"
    t.post("/atelier/recharges/evaluer", headers=MEGGA)
    assert changer_contrat(t, {"conversations": 4}, {"seuil_recharge": None}).status_code == 200
    t.stripe.panne_envoi = None
    t.stripe.gardees.clear()
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "abandonnée"}]
    assert not emises(t, "recharge") and not t.base.stripe("exemple")["recharge_a_finir"]


@pytest.mark.parametrize("statut", [400, 401, 403, 404])
def test_une_recherche_refusee_n_oublie_pas_une_recharge_emise(atelier, statut):
    """Émise, sa réponse perdue ; puis Stripe refuse de lire (la clé changée) : elle reste à finir, jamais une seconde facture."""
    t = atelier
    sous_contrat(t, {"conversations": 4}, {"seuil_recharge": 2})
    facturer(t)
    t.stripe.coupe = "/invoices/in_2/finalize"
    t.post("/atelier/recharges/evaluer", headers=MEGGA)
    t.stripe.en_panne = {"/invoices": statut}
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "à finir"}]
    t.stripe.en_panne = {}
    t.base.fusionner_stripe("exemple", {"derniere_tentative": 0})
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "open"}]
    assert len(emises(t, "recharge")) == 1 and ligne(t)["enveloppe"] == 1004


def test_une_recharge_payee_avant_sa_reprise_ne_se_renvoie_pas(atelier):
    t = atelier
    sous_contrat(t, {"conversations": 4}, {"seuil_recharge": 2})
    facturer(t)
    t.stripe.coupe = "/invoices/in_2/finalize"
    t.post("/atelier/recharges/evaluer", headers=MEGGA)
    t.stripe.factures["in_2"]["status"] = "paid"
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "paid"}]
    assert ligne(t)["enveloppe"] == 1004 and not t.stripe.corps("POST", "/invoices/in_2/send")


def test_stripe_muet_aucune_recharge_ne_se_decide(atelier):
    t = atelier
    sous_contrat(t, {"conversations": 4}, {"seuil_recharge": 2})
    facturer(t)
    vrai = t.stripe.repondre

    def muet(r, c, p):
        if p.startswith(("/invoices", "/subscriptions")):  # les événements se lisent encore, les abonnements non
            raise httpx.ConnectError("muet")
        return vrai(r, c, p)
    t.stripe.repondre = muet
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json() == {"branche": True, "recharges": [], "attente": "stripe"}
    t.stripe.repondre = vrai
    assert not t.base.stripe("exemple").get("recharge_a_finir")


def test_une_recharge_coupee_puis_resiliee_ou_annulee(atelier):
    t = atelier
    sous_contrat(t, {"conversations": 4}, {"seuil_recharge": 2})
    facturer(t)
    t.stripe.coupe = "/invoices"  # le brouillon seul : rien n'est émis
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "à finir"}]
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "abandonnée"}]
    assert not emises(t, "recharge") and t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == []
    # Émise, puis annulée par MEGGA dans Stripe : ni renvoyée, ni comptée.
    facturer(t)
    t.base.fusionner_stripe("exemple", {"derniere_tentative": 0})
    vrai = t.stripe.repondre

    def repondre(r, c, p):
        x = vrai(r, c, p)
        if p.endswith("/finalize"):
            x["status"] = "void"
            t.stripe.coupe = p
        return x
    t.stripe.repondre = repondre
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "à finir"}]
    t.stripe.repondre = vrai
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "annulée"}]
    assert ligne(t)["enveloppe"] == 4


def test_une_recharge_par_carte_coupee_ne_preleve_qu_une_fois(atelier):
    t = atelier
    sous_contrat(t, {"conversations": 4, "paiement": "carte"}, {"seuil_recharge": 2, "statut": "actif"})
    prix = {"id": "price_1", "unit_amount": 350000, "currency": "chf", "recurring": {"interval": "month", "interval_count": 1}}
    t.stripe.abonnements["sub_9"] = {"id": "sub_9", "customer": "cus_1", "status": "active", "default_payment_method": "pm_1",
                                     "metadata": {"client": "exemple"}, "items": {"data": [{"id": "si_1", "price": prix}]}}
    t.base.fusionner_stripe("exemple", {"client": "cus_1", "abonnement": "sub_9", "encaissement": "carte"})
    t.stripe.coupe = "/invoices/in_1/pay"  # prélevée, sans que l'atelier le sache
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "à finir"}]
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "paid"}]
    assert len(t.stripe.corps("POST", "/invoices/in_1/pay")) == 1 and ligne(t)["enveloppe"] == 1004
    # Coupée avant d'être prélevée, puis résiliée : la carte n'est plus touchée.
    t.base.fusionner_stripe("exemple", {"derniere_tentative": 0, "tentatives": {}, "recharge_a_finir": {
        "cle": "recharge-x", "abonnement": "sub_9", "mois": "2026-12-01", "prix": 600, "devise": "CHF", "conversations": 1000, "echeance_jours": None}})
    t.stripe.factures["in_9"] = {"id": "in_9", "customer": "cus_1", "status": "open", "currency": "chf", "metadata": {"type": "recharge", "cle": "recharge-x"}}
    t.post(f"{B}/stripe/resilier", headers=MEGGA, json={"quand": "maintenant"})
    t.stripe.refus_envoi = "/invoices/in_9/void"  # pas annulée : elle reste à finir, jamais oubliée
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "à finir"}]
    t.stripe.refus_envoi = None
    assert t.post("/atelier/recharges/evaluer", headers=MEGGA).json()["recharges"] == [{"client": "exemple", "resultat": "abandonnée"}]
    assert not t.stripe.corps("POST", "/invoices/in_9/pay") and t.stripe.factures["in_9"]["status"] == "void"  # rien ne reste à payer


# Le retard


def test_le_retard_se_lit_sur_les_factures_et_previent_megga(atelier):
    """Stripe juge l'abonnement sur sa dernière facture : une plus ancienne échue ne fait pas de « past_due »."""
    t = atelier
    abonner(t)
    facturer(t)
    relire(t)
    assert ligne(t)["retard_depuis"] is None and ligne(t)["abonnement"]["statut"] == "actif"
    il_y_a = int(time.time()) - 8 * 86400
    t.stripe.factures = {"in_0": facture(id="in_0", due_date=il_y_a + 86400), "in_1": facture(due_date=il_y_a), "in_2": facture(id="in_2")}
    relire(t)
    assert ligne(t)["retard_depuis"] == il_y_a and ligne(t)["abonnement"]["statut"] == "retard"  # l'échéance, pas le jour de la lecture
    assert t.get(f"{B}/abonnement", headers=CLIENT).json()["retard_depuis"] == il_y_a
    t.post("/atelier/alertes/evaluer", headers=MEGGA)
    etat = next(e for e in t.get("/atelier/alertes", headers=MEGGA).json()["etats"] if e["regle"] == "retard")
    assert etat["etat"] == "alerte" and etat["valeur"] == 9
    # La plus récente payée n'efface pas le retard de l'autre ; ni l'abonnement que Stripe dit « active ».
    t.stripe.factures["in_2"]["status"] = t.stripe.factures["in_0"]["status"] = "paid"
    t0 = int(time.time()) + 5
    evenement(t, "invoice.paid", {"id": "in_2", "customer": "cus_1", "subscription": "sub_1", "amount_paid": 34900, "currency": "chf"}, cree=t0)
    assert ligne(t)["retard_depuis"] == il_y_a  # avant même la relecture : un événement seul n'efface rien
    evenement(t, "customer.subscription.updated", {"id": "sub_1", "customer": "cus_1", "status": "active", "metadata": {"client": "exemple"}}, cree=t0)
    assert ligne(t)["retard_depuis"] == il_y_a
    t.post("/atelier/recharges/evaluer", headers=MEGGA)
    assert ligne(t)["retard_depuis"] == il_y_a
    # L'échue payée par virement : le retard s'efface aussitôt.
    assert t.post(f"{B}/factures/in_1/payee", headers=MEGGA).status_code == 200
    assert ligne(t)["retard_depuis"] is None and ligne(t)["abonnement"]["statut"] == "actif" and "retard_depuis" not in t.base.stripe("exemple")
    t.post("/atelier/alertes/evaluer", headers=MEGGA)
    assert next(e for e in t.get("/atelier/alertes", headers=MEGGA).json()["etats"] if e["regle"] == "retard")["etat"] == "ok"


def test_le_retard_d_une_entreprise_sans_agent_en_service_previent_aussi(tmp_path):
    """Facturée avant l'activation : la porte ne la connaît pas encore, son retard se juge quand même, et rien d'autre."""
    faux, porte, url = StripeQuiGarde(), PorteAlertes(), f"sqlite:///{tmp_path}/a.db"
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": url}, porte=porte, transport_stripe=httpx.MockTransport(faux)))
    t.base = Abonnements(url)
    t.post("/atelier/clients", headers=MEGGA, json={"config": conf_exemple()})
    t.put("/atelier/forfaits", headers=MEGGA, json=CATALOGUE)
    porte.client = {**porte.client, "id": "autre"}
    t.base.regler("exemple", Abonnement(forfait="essentiel", statut="retard", debut=AUJOURDHUI))
    t.base.fusionner_stripe("exemple", {"retard_depuis": int(time.time()) - 20 * 86400})
    t.post("/atelier/alertes/evaluer", headers=MEGGA)
    etats = [e for e in t.get("/atelier/alertes", headers=MEGGA).json()["etats"] if e["client"] == "exemple"]
    assert [(e["regle"], e["etat"], e["valeur"]) for e in etats] == [("retard", "alerte", 21)]


def test_un_envoi_refuse_n_empeche_pas_de_lire_le_retard(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    t.stripe.en_panne = {"/invoices/in_2/send": 400}
    changer_contrat(t, prix=3500, mise_en_service=7500)
    t.stripe.factures["in_1"]["due_date"] = 1000
    relire(t)
    assert ligne(t)["retard_depuis"] == 1000 and t.base.stripe("exemple")["a_envoyer"] == ["in_2"]
    del t.stripe.factures["in_2"]  # supprimée dans Stripe : plus rien à envoyer
    t.stripe.en_panne = {}
    relire(t)
    assert not t.base.stripe("exemple")["a_envoyer"]


def test_un_arret_entre_le_lien_et_le_statut_se_rattrape(atelier, monkeypatch):
    t = atelier
    sous_contrat(t)

    def arret(*a, **k):
        raise RuntimeError("arrêté")
    with monkeypatch.context() as m, pytest.raises(RuntimeError):
        m.setattr(Abonnements, "statut", arret)
        facturer(t)
    assert ligne(t)["stripe"]["relie"] and ligne(t)["abonnement"]["statut"] == "essai"
    relire(t)
    assert ligne(t)["abonnement"]["statut"] == "actif" and ligne(t)["revenu"] == 3500


def test_une_resiliation_pendant_la_lecture_du_retard_reste(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    t.stripe.factures["in_1"]["due_date"] = 1000
    vrai = t.stripe.repondre

    def repondre(r, c, p):
        x = vrai(r, c, p)
        if p == "/invoices" and r.method == "GET":
            t.stripe.repondre = vrai
            resilier_dans_stripe(t)
        return x
    t.stripe.repondre = repondre
    relire(t)
    assert ligne(t)["abonnement"]["statut"] == "parti"


def test_une_carte_refusee_avant_l_echeance_n_est_pas_un_retard(atelier):
    t = atelier
    sous_contrat(t)
    facturer(t)
    evenement(t, "invoice.payment_failed", {"id": "in_1", "customer": "cus_1", "subscription": "sub_1", "amount_due": 350000, "currency": "chf"},
              cree=int(time.time()) + 5)
    assert t.get("/atelier/factures", headers=MEGGA).json()["factures"][0]["statut"] == "refusee"
    assert ligne(t)["abonnement"]["statut"] == "actif" and ligne(t)["retard_depuis"] is None
    t.post("/atelier/recharges/evaluer", headers=MEGGA)
    assert ligne(t)["abonnement"]["statut"] == "actif" and ligne(t)["retard_depuis"] is None


def test_une_panne_de_stripe_ne_change_aucun_statut(atelier):
    t = atelier
    abonner(t)
    facturer(t)
    t.stripe.factures["in_1"]["due_date"] = 1000
    t.stripe.en_panne = {"/invoices": 500}
    assert relire(t).status_code == 200 and ligne(t)["abonnement"]["statut"] == "actif"
    t.stripe.en_panne = {}
    relire(t)
    assert ligne(t)["abonnement"]["statut"] == "retard"


def test_une_page_ouverte_avant_le_retard_ne_l_efface_pas(atelier):
    t = atelier
    sous_contrat(t)
    facturer(t)
    t.stripe.factures["in_1"]["due_date"] = 1000
    relire(t)
    assert changer_contrat(t, {"bon_de_commande": "PO-2"}, {"statut": "actif"}).status_code == 200  # le statut de la page, périmé
    assert ligne(t)["retard_depuis"] == 1000 and ligne(t)["abonnement"]["statut"] == "retard"
    r = abonner(t, "essentiel", 349, statut="actif", seuil_recharge=5)  # revenu au catalogue depuis la même page
    assert r.json()["statut"] == "retard" and ligne(t)["retard_depuis"] == 1000 and ligne(t)["abonnement"]["seuil_recharge"] == 5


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
    assert facturer(t).status_code == 503
    assert t.get(f"{B}/factures", headers=CLIENT).json() == {"client": "exemple", "factures": []}
