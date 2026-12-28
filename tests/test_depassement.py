"""Les conversations du mois épuisées (atelier/depassement.py) : le paiement à l'usage, au tarif de MEGGA, ou l'arrêt."""

import time
from datetime import date, datetime, timedelta, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

from atelier import depassement as d
from atelier.app import creer as creer_atelier
from atelier.couts import Tarifs
from atelier.forfaits import Abonnement, Abonnements
from atelier.porte import PorteErreur
from noyau.garde import Plafond
from test_alertes import PorteAlertes
from test_forfaits import CATALOGUE
from test_lot5 import ADMIN, MEGGA, jeton_client, nouveau_client
from test_stripe import SECRET, FauxStripe, evenement

GEMINI = "gemini-4-carbon"
TARIFS = {"devise": "USD", "modeles": {GEMINI: {"entree": 1, "sortie": 10}, "claude-sonnet-5-5": {"entree": 100, "sortie": 100}}}
JOUR = datetime.now(timezone.utc).date()


def jour(personnes, entree=0, modele=GEMINI, **autres):
    return {"personnes": personnes, "modeles": {modele: {"entree": entree, "sortie": 0}, **autres}, "journal": {}}


def relevé(jours, **autres):
    return {"id": "exemple", "releve_le": time.time(), "etat": {}, "jours": jours, **autres}


# Le calcul


def test_le_cout_des_conversations_au_dela_de_l_enveloppe():
    t = Tarifs.model_validate(TARIFS)
    c = relevé({"2026-11-01": jour(8, 8_000_000), "2026-11-02": jour(4, 4_000_000), "2026-11-03": jour(0, 9_000_000),
                "2026-11-04": jour(2, 6_000_000), "2026-12-01": jour(50, 50_000_000)})
    # Enveloppe de 10 : la moitié du 2 novembre (2 sur 4), puis tout le 4. Rien du 1er, d'un jour sans personne, du mois suivant.
    assert d.cout_des_rangs(c, "2026-11-01", "2026-12-01", 10, [[0, None]], t) == (4, pytest.approx(2 + 6), [])
    # Une recharge de 3 conversations arrivée après : autant de moins à payer.
    assert d.cout_des_rangs(c, "2026-11-01", "2026-12-01", 13, [[0, None]], t) == (1, pytest.approx(3), [])
    # Choisi au rang 11, retiré au rang 13 : seulement ces deux-là, jamais celles d'avant le choix.
    assert d.cout_des_rangs(c, "2026-11-01", "2026-12-01", 10, [[11, 13]], t) == (2, pytest.approx(1 + 3), [])
    # Deux tranches ne comptent pas deux fois une conversation.
    assert d.cout_des_rangs(c, "2026-11-01", "2026-12-01", 10, [[0, 11], [11, None]], t)[:2] == (4, pytest.approx(8))


def test_seuls_les_modeles_de_google_se_refacturent_et_un_tarif_absent_se_dit():
    t = Tarifs.model_validate(TARIFS)
    c = relevé({"2026-11-01": jour(2, 2_000_000, **{"claude-sonnet-5-5": {"entree": 9_000_000, "sortie": 0}})})
    assert d.cout_des_rangs(c, "2026-11-01", "2026-12-01", 0, [[0, None]], t) == (2, pytest.approx(2), [])
    c = relevé({"2026-11-01": jour(2, 5, modele="gemini-inconnu")})
    assert d.cout_des_rangs(c, "2026-11-01", "2026-12-01", 0, [[0, None]], t)[2] == ["gemini-inconnu"]


def test_la_marge_le_taux_et_le_mois():
    assert d.montant_du(100, 1, 10) == 110 and d.montant_du(10, 0.8, 10) == 8.8
    r = d.Reglage(taux={"CHF": 0.8})
    assert r.marge is None and d.taux_vers(r, "USD", "CHF") == 0.8 and d.taux_vers(r, "USD", "USD") == 1
    assert d.taux_vers(r, "USD", "EUR") is None and d.taux_vers(r, "EUR", "CHF") is None  # jamais un taux d'une autre devise
    assert d.mois_suivant(date(2026, 1, 31), date(2026, 2, 28)) == date(2026, 3, 31)
    assert d.mois_suivant(date(2026, 1, 31), date(2026, 2, 27)) == date(2026, 2, 28)
    assert d.mois_suivant(date(2025, 12, 10), date(2026, 1, 5)) == date(2026, 1, 10)


def test_les_tranches_suivent_le_choix_et_l_abonnement():
    a = Abonnement(forfait="essentiel", statut="actif", debut="2026-11-01")
    s, j = {"abonnement": "sub_1"}, date(2026, 11, 5)
    c = relevé({"2026-11-01": jour(5)})
    u = d.avancer({"choix": "usage"}, a, s, 200, c, j)
    assert (u["mois"], u["fin"], u["depuis"], u["conversations"], u["abonnement"]) == ("2026-11-01", "2026-12-01", 5, 200, "sub_1")
    assert d.avancer(u, a, s, 200, c, j) == u  # rien n'a changé : rien à écrire
    c = relevé({"2026-11-01": jour(5), "2026-11-05": jour(3)})
    v = d.avancer({**u, "choix": "arret"}, a, s, 200, c, j)
    assert v["tranches"] == [[5, 8]] and v["depuis"] is None
    # Résilié : ce qui était dû le reste, plus rien ne s'ajoute.
    assert d.avancer(u, a.model_copy(update={"statut": "parti"}), {}, 200, c, j)["tranches"] == [[5, 8]]
    # En essai, ou sans abonnement chez Stripe : personne à facturer.
    assert d.avancer({"choix": "usage"}, a.model_copy(update={"statut": "essai"}), s, 200, c, j)["depuis"] is None
    assert d.avancer({"choix": "usage"}, a, {}, 200, c, j)["depuis"] is None
    # Un mois fini n'avance plus ; le suivant commence où il finit.
    assert d.avancer(u, a, s, 999, c, date(2026, 12, 1)) == u
    w = d.rouvrir({**u, "attente": "x"}, a)
    assert (w["mois"], w["fin"], w["depuis"], w["tranches"], "attente" in w) == ("2026-12-01", "2027-01-01", 0, [], False)
    assert d.rouvrir(v, a)["depuis"] is None


def test_un_mois_ne_se_clot_qu_avec_un_releve_d_apres_sa_fin():
    u = {"mois": "2026-11-01", "fin": "2026-12-01"}
    fin = datetime(2026, 12, 1, tzinfo=timezone.utc).timestamp()
    assert not d.pret_a_clore(u, {"releve_le": fin + 60}, fin + 7200)
    assert d.pret_a_clore(u, {"releve_le": fin + 3600}, fin + 7200)
    assert not d.pret_a_clore(u, {"releve_le": fin - 1}, fin + 2 * 86400) and d.pret_a_clore(u, {"releve_le": fin - 1}, fin + 3 * 86400)


# Le parcours


class Porte(PorteAlertes):
    def __init__(self):
        super().__init__()
        self.enveloppes, self.panne = [], False

    async def enveloppe(self, ident, vide):
        if self.panne:
            raise PorteErreur(503, "conteneur injoignable")
        self.enveloppes.append((ident, vide))
        return {"vide": vide}


@pytest.fixture
def t(tmp_path):
    faux, porte = FauxStripe(), Porte()
    url = f"sqlite:///{tmp_path}/a.db"
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": url, "STRIPE_CLE": "sk_test_essai", "STRIPE_SIGNATURE": SECRET},
                                 porte=porte, transport_stripe=httpx.MockTransport(faux)))
    t.stripe, t.porte, t.db = faux, porte, Abonnements(url)
    nouveau_client(t, modeles={"principal": GEMINI, "secours": None})
    t.post("/atelier/clients/exemple/versions/1/activer", headers=MEGGA, json={"forcer": True})
    t.put("/atelier/forfaits", headers=MEGGA, json=CATALOGUE)
    t.put("/atelier/tarifs", headers=MEGGA, json=TARIFS)
    t.put("/atelier/depassement", headers=MEGGA, json={"marge": 10})
    t.debut = JOUR - timedelta(days=3)
    t.put("/atelier/clients/exemple/abonnement", headers=MEGGA,
          json={"forfait": "essentiel", "statut": "essai", "debut": t.debut.isoformat(), "seuil_recharge": 500})
    porte.client = relevé({JOUR.isoformat(): jour(4, 4_000_000)})
    return t


def payer(t):
    assert evenement(t, "checkout.session.completed", {
        "mode": "subscription", "customer": "cus_1", "subscription": "sub_1", "payment_status": "paid",
        "customer_details": {"email": "clinique@example.com"}, "metadata": {"client": "exemple"}}).status_code == 200


def choisir(t, choix, qui=MEGGA):
    return t.put("/atelier/clients/exemple/depassement", headers=qui, json={"choix": choix})


def passer(t):
    r = t.post("/atelier/recharges/evaluer", headers=MEGGA)
    assert r.status_code == 200, r.text
    return r.json()


def usage(t):
    return t.db.stripe("exemple").get("usage")


def factures(t):
    return [c for m, p, c, _ in t.stripe.appels if m == "POST" and p == "/v1/invoices"]


def mois_fini(t, jours, **etat):
    """Le mois suivi a fini hier ; `jours` : le relevé de ce mois-là."""
    fin = JOUR - timedelta(days=1)
    mois = fin - timedelta(days=30)
    t.db.fusionner_stripe("exemple", {"usage": {**(usage(t) or {}), "choix": "usage", "mois": mois.isoformat(), "fin": fin.isoformat(),
                                                "tranches": [], "depuis": 0, "conversations": 200, "abonnement": "sub_1", **etat}})
    t.porte.client = relevé({(mois + timedelta(days=i)).isoformat(): v for i, v in enumerate(jours)})
    return mois


def test_le_reglage(t):
    assert t.get("/atelier/depassement", headers=MEGGA).json() == {"marge": 10, "devise_couts": "USD", "taux": {}, "devise_tarifs": "USD"}
    assert t.put("/atelier/depassement", headers=MEGGA, json={"marge": 10, "devise_couts": "EUR"}).status_code == 409
    for mauvais in ({"marge": -1}, {"taux": {"CHF": 0}}, {"taux": {"GBP": 1}}):
        assert t.put("/atelier/depassement", headers=MEGGA, json=mauvais).status_code == 422
    assert t.put("/atelier/depassement", headers=MEGGA, json={"marge": 10, "taux": {"CHF": 0.8}}).json()["taux"] == {"CHF": 0.8}
    assert t.get("/atelier/depassement", headers=jeton_client(t)).status_code == 403


def test_l_entreprise_choisit_avant_de_payer(t):
    client = jeton_client(t)
    vu = t.get("/atelier/clients/exemple/abonnement", headers=client).json()["depassement"]
    assert vu == {"choix": None, "disponible": True, "suspendu": False, "conversations": None, "montant": None}
    assert choisir(t, "autre").status_code == 422
    assert choisir(t, "usage", jeton_client(t)).status_code == 403  # un jeton confié à un logiciel ne choisit pas
    assert choisir(t, "usage").json() == {"client": "exemple", "choix": "usage"}
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["depassement"]["choix"] == "usage"


def test_le_lien_du_client_attend_son_choix(t, monkeypatch):
    from atelier import routes_stripe
    monkeypatch.setattr(routes_stripe, "geste_client", lambda qui: None)  # comme depuis la console
    client = jeton_client(t)
    r = t.post("/atelier/clients/exemple/stripe/lien", headers=client)
    assert r.status_code == 409 and "choisissez" in r.json()["erreur"]
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=MEGGA).status_code == 200  # MEGGA envoie un lien comme avant
    assert choisir(t, "arret").status_code == 200
    assert t.post("/atelier/clients/exemple/stripe/lien", headers=client).status_code == 200


@pytest.mark.parametrize("casser, raison", [
    (lambda t: t.put("/atelier/tarifs", headers=MEGGA, json={"devise": "USD", "modeles": {}}), "tarif"),
    (lambda t: t.put("/atelier/tarifs", headers=MEGGA, json={**TARIFS, "devise": "EUR"}), "taux"),
    (lambda t: t.put("/atelier/depassement", headers=MEGGA, json={}), "marge"),
])
def test_le_choix_ne_se_propose_que_s_il_peut_se_facturer(t, casser, raison):
    casser(t)
    r = choisir(t, "usage")
    assert r.status_code == 409 and raison in r.json()["erreur"]
    assert t.get("/atelier/clients/exemple/abonnement", headers=MEGGA).json()["depassement"]["disponible"] is False


def test_sans_choix_rien_ne_change(t):
    payer(t)
    t.porte.client = relevé({JOUR.isoformat(): jour(500, 1)})
    r = passer(t)
    assert "depassements" not in r and t.porte.enveloppes == [] and usage(t) is None
    assert r["recharges"] == [{"client": "exemple", "resultat": "paid"}]  # la recharge automatique d'avant marche toujours


def test_un_mois_se_facture_une_fois_au_cout_plus_la_marge(t):
    payer(t)
    mois = mois_fini(t, [jour(150, 1), jour(100, 100_000_000)])  # 250 pour 200 : la moitié du second jour, 50 USD
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "paid"}]
    (f,) = factures(t)
    assert f["metadata[type]"] == "usage" and f["metadata[conversations]"] == "50" and f["default_payment_method"] == "pm_1"
    ligne = next(c for m, p, c, _ in t.stripe.appels if p == "/v1/invoiceitems")
    assert ligne["amount"] == "5500" and ligne["currency"] == "usd"
    cles = [i for m, p, c, i in t.stripe.appels if m == "POST" and p.startswith("/v1/invoice")]
    assert cles and all(i.startswith(f"usage-exemple-{mois.isoformat()}") for i in cles)
    s = t.db.stripe("exemple")
    assert s["usage_a_facturer"] is None and s["usage_facture"]["montant"] == 55 and s["usage"]["mois"] == (JOUR - timedelta(days=1)).isoformat()
    assert "depassements" not in passer(t) and len(factures(t)) == 1
    # Son paiement est une rentrée : ni l'enveloppe ni le statut ne bougent.
    evenement(t, "invoice.paid", {"id": "in_1", "customer": "cus_1", "currency": "usd", "amount_paid": 5500,
                                  "metadata": {"type": "usage", "client": "exemple", "conversations": "50"}})
    (r,) = t.get("/atelier/factures", headers=MEGGA).json()["factures"]
    assert (r["genre"], r["montant"], r["statut"]) == ("usage", 55, "payee")
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["enveloppe"] == 200


def test_sans_reponse_de_stripe_la_facture_reste_a_finir(t, monkeypatch):
    payer(t)
    mois_fini(t, [jour(300, 300_000_000)])
    vrai = FauxStripe.__call__
    monkeypatch.setattr(FauxStripe, "__call__", lambda self, r: httpx.Response(500, json={"error": {"message": "panne"}})
                        if r.url.path == "/v1/invoiceitems" else vrai(self, r))
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "à finir"}]
    assert t.db.stripe("exemple")["usage_a_facturer"]["montant"] == 110
    monkeypatch.setattr(FauxStripe, "__call__", vrai)
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "paid"}]
    assert len({i for m, p, c, i in t.stripe.appels if m == "POST" and p == "/v1/invoices"}) == 1  # la même clé d'idempotence


def test_une_facture_deja_emise_se_retrouve(t, monkeypatch):
    payer(t)
    mois = mois_fini(t, [jour(300, 300_000_000)])
    vrai = FauxStripe.__call__

    def avec(self, r):
        if r.method == "GET" and r.url.path == "/v1/invoices":
            return httpx.Response(200, json={"data": [{"id": "in_9", "status": "open", "metadata": {"cle": f"usage-exemple-{mois.isoformat()}"}}]})
        return vrai(self, r)
    monkeypatch.setattr(FauxStripe, "__call__", avec)
    assert passer(t)["depassements"][0]["resultat"] == "paid"
    assert factures(t) == [] and any(p == "/v1/invoices/in_9/pay" for _, p, _, _ in t.stripe.appels)


def test_une_carte_refusee_laisse_la_facture_a_payer(t):
    payer(t)
    mois_fini(t, [jour(300, 300_000_000)])
    t.stripe.payer = "refus"
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "refusée"}]
    assert "depassements" not in passer(t)  # jamais prélevée en boucle


def test_apres_une_resiliation_la_facture_s_envoie(t):
    payer(t)
    mois_fini(t, [jour(300, 300_000_000)], depuis=None, tranches=[[0, 300]])
    t.db.fusionner_stripe("exemple", {"abonnement": None, "encaissement": None})
    t.db.statut("exemple", "parti")
    vus = passer(t)["depassements"]
    assert vus == [{"client": "exemple", "resultat": "envoyée"}]
    (f,) = factures(t)
    assert f["collection_method"] == "send_invoice" and f["days_until_due"] == "30"
    assert not any(p.endswith("/pay") for _, p, _, _ in t.stripe.appels)


def test_un_petit_montant_ne_se_facture_pas_et_un_tarif_absent_attend(t):
    payer(t)
    mois_fini(t, [jour(201, 1_000_000)])
    assert "depassements" not in passer(t) and factures(t) == [] and usage(t)["mois"] == (JOUR - timedelta(days=1)).isoformat()
    mois = mois_fini(t, [jour(300, 300_000_000, modele="gemini-inconnu")])
    assert "depassements" not in passer(t) and usage(t)["mois"] == mois.isoformat() and "gemini-inconnu" in usage(t)["attente"]
    assert "gemini-inconnu" in t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["depassement"]["attente"]
    t.put("/atelier/tarifs", headers=MEGGA, json={**TARIFS, "modeles": {**TARIFS["modeles"], "gemini-inconnu": {"entree": 1, "sortie": 1}}})
    assert passer(t)["depassements"][0]["resultat"] == "paid" and "attente" not in usage(t)


def test_l_arret_suspend_puis_l_usage_reprend(t):
    payer(t)
    assert choisir(t, "arret").status_code == 200
    t.porte.client = relevé({JOUR.isoformat(): jour(190, 1)})
    r = passer(t)
    assert t.porte.enveloppes == [] and r["recharges"] == []  # il reste 10 conversations ; et plus de recharge automatique
    assert [c[1] for c in t.porte.courriels] == ["Vos conversations du mois sont bientôt épuisées"]
    t.porte.client = relevé({JOUR.isoformat(): jour(203, 203_000_000)})
    t.porte.panne = True
    assert "depassements" not in passer(t) and not t.db.stripe("exemple").get("suspendu")  # la porte n'a pas répondu : à reprendre
    t.porte.panne = False
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "agent suspendu"}]
    assert passer(t).get("depassements") is None and t.porte.enveloppes == [("exemple", True)]
    assert [c[0] for c in t.porte.courriels] == ["clinique@example.com"] * 2  # un e-mail par palier, jamais deux fois
    assert choisir(t, "usage").status_code == 200
    assert t.porte.enveloppes[-1] == ("exemple", False)  # tout de suite
    passer(t)
    assert usage(t)["depuis"] == 203  # les trois conversations d'avant le choix ne se paient pas
    t.porte.client = relevé({JOUR.isoformat(): jour(206, 206_000_000)})
    vu = t.get("/atelier/clients/exemple/abonnement", headers=MEGGA).json()["depassement"]
    assert (vu["conversations"], vu["montant"], vu["suspendu"]) == (3, 3.3, False)


def test_le_mois_suivant_l_agent_reprend(t):
    payer(t)
    choisir(t, "arret")
    t.db.fusionner_stripe("exemple", {"suspendu": True})
    t.porte.client = relevé({JOUR.isoformat(): jour(0)})
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "agent repris"}]


def test_la_marge_ne_se_dit_jamais_a_une_entreprise(t):
    t.put("/atelier/depassement", headers=MEGGA, json={"marge": 37.5})
    payer(t)
    choisir(t, "usage")
    t.porte.client = relevé({JOUR.isoformat(): jour(300, 300_000_000)})
    passer(t)
    vu = t.get("/atelier/clients/exemple/abonnement", headers=jeton_client(t)).text
    assert t.porte.courriels and "marge" not in vu and "37" not in vu
    for _, sujet, texte in t.porte.courriels:
        assert not any(x in (sujet + texte).lower() for x in ("marge", "37", "coût", "google"))
    mois_fini(t, [jour(300, 300_000_000)])
    passer(t)
    envoye = str([c for m, _, c, _ in t.stripe.appels if m == "POST"]).lower()
    assert "usage-exemple" in envoye and "marge" not in envoye and "37.5" not in envoye


def test_sans_releve_rien_ne_se_coupe(t):
    payer(t)
    choisir(t, "arret")

    async def muet(jours):
        raise PorteErreur(0, "sans réponse")
    t.porte.releves = muet
    assert "depassements" not in passer(t) and t.porte.enveloppes == []


# Le moteur


def test_l_agent_suspendu_repond_encore_aux_gens_du_client():
    p = Plafond(par_role={"gestionnaire": 5})
    assert p.libre("+41", "public") is None
    p.suspendu = True
    assert p.libre("+41", "public") == "enveloppe" and p.libre("+41", "partenaire") == "enveloppe"
    assert p.libre("+42", "gestionnaire") is None
    p.suspendu = False
    assert p.libre("+41", "public") is None
