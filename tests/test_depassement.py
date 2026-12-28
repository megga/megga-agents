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
TARIFS = {"devise": "USD", "modeles": {GEMINI: {"entree": 1, "sortie": 10}, "claude-sonnet-5-5": {"entree": 100, "sortie": 100},
                                         "gemini-3.5-flash-lite": {"entree": 0.1, "sortie": 1}}}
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
    # Revenu à l'arrêt : fermée seulement par un relevé pris après ce choix.
    tard = {**u, "choix": "arret", "quand": c["releve_le"] + 60}
    assert d.avancer(tard, a, s, 200, c, j)["depuis"] == 5
    v = d.avancer(tard, a, s, 200, {**c, "releve_le": c["releve_le"] + 60}, j)
    assert v["tranches"] == [[5, 8]] and v["depuis"] is None
    # Résilié : ce qui était dû le reste, plus rien ne s'ajoute.
    assert d.avancer(u, a.model_copy(update={"statut": "parti"}), {}, 200, c, j)["tranches"] == [[5, 8]]
    # En essai, ou sans abonnement chez Stripe : personne à facturer.
    assert d.avancer({"choix": "usage"}, a.model_copy(update={"statut": "essai"}), s, 200, c, j)["depuis"] is None
    assert d.avancer({"choix": "usage"}, a, {}, 200, c, j)["depuis"] is None
    # Un mois fini passe aux mois à clore, avec son forfait à lui ; le suivant commence où il finit.
    w = d.avancer(u, a, s, 999, c, date(2026, 12, 1))
    assert (w["mois"], w["fin"], w["depuis"], w["tranches"], w["conversations"]) == ("2026-12-01", "2027-01-01", 0, [], 999)
    assert w["a_clore"] == [{"mois": "2026-11-01", "fin": "2026-12-01", "conversations": 200, "offertes": 0, "abonnement": "sub_1", "tranches": [[5, None]]}]
    x = d.avancer(w, a, s, 999, c, date(2027, 1, 1))
    assert [m["mois"] for m in x["a_clore"]] == ["2026-11-01", "2026-12-01"]  # le premier attend encore : le second n'attend pas
    assert d.avancer({"choix": "arret"}, a, s, 200, c, j)["depuis"] is None
    assert "a_clore" not in d.avancer({"choix": "arret"}, a, s, 200, c, j)


def test_les_mois_se_suivent_sans_trou_meme_si_la_date_de_debut_change():
    for depart in (1, 15, 28, 29, 30, 31):
        a, s = Abonnement(forfait="essentiel", statut="actif", debut=f"2026-01-{depart:02d}"), {"abonnement": "s"}
        u = d.avancer({"choix": "usage"}, a, s, 1, relevé({}), date(2026, 1, 31))
        for _ in range(30):
            fin = u["fin"]
            u = d.avancer(u, a, s, 1, relevé({}), date.fromisoformat(fin))
            assert u["mois"] == fin and 27 < (date.fromisoformat(u["fin"]) - date.fromisoformat(fin)).days < 32
    u = d.rouvrir({"mois": "2027-01-15", "fin": "2027-02-15", "depuis": None}, a.model_copy(update={"debut": "2027-04-10"}))
    assert u["fin"] == "2027-03-15"


def test_un_forfait_baisse_et_l_essai_ne_se_font_pas_payer():
    a, s, j = Abonnement(forfait="essentiel", statut="actif", debut="2026-11-01"), {"abonnement": "s"}, date(2026, 11, 20)
    u = d.avancer({"choix": "usage"}, a, s, 1000, relevé({"2026-11-01": jour(0)}), j)
    u = d.avancer(u, a, s, 200, relevé({"2026-11-01": jour(600)}), j)
    assert d.comprises(u) == 1000 and d.garde(u, "2026-11-01", 200) == 800 and d.garde(u, "2026-12-01", 200) == 0
    assert d.comprises(d.avancer(u, a, s, 200, relevé({}), date(2026, 12, 1))) == 200  # le mois suivant, le nouveau forfait
    # 190 conversations d'essai, puis le paiement : les 200 achetées commencent là.
    c = relevé({"2026-11-01": jour(190)})
    u = d.avancer({"choix": "usage"}, a.model_copy(update={"statut": "essai"}), {}, 200, c, j)
    u = d.avancer(u, a, s, 200, c, j)
    assert (d.comprises(u), u["depuis"], "essai" in u) == (390, 190, False)
    assert d.comprises({"conversations": 0, "offertes": 50}) == 0
    # Le forfait de l'essai, ramené plus bas avant le paiement, n'a jamais été payé.
    u = d.avancer({"choix": "usage"}, a.model_copy(update={"statut": "essai"}), {}, 5000, c, j)
    assert d.comprises(d.avancer(u, a, s, 200, c, j)) == 390


def test_un_retour_dans_le_meme_mois_ouvre_un_forfait_neuf():
    a, s, j = Abonnement(forfait="essentiel", statut="actif", debut="2026-11-01"), {"abonnement": "s"}, date(2026, 11, 20)
    parti, c = a.model_copy(update={"statut": "parti"}), relevé({"2026-11-01": jour(200)})
    u = d.avancer(d.avancer({"choix": "arret"}, a, s, 200, c, j), parti, {}, 200, c, j)
    assert d.comprises(d.avancer(u, a, {"abonnement": "s2"}, 200, c, j)) == 400
    # Des conversations déjà dues à l'usage ne s'effacent pas en résiliant puis en revenant.
    u = d.avancer({"choix": "usage"}, a, s, 200, relevé({}), j)
    c = relevé({"2026-11-01": jour(400)})
    u = d.avancer(d.avancer(u, parti, {}, 200, c, j), a, {"abonnement": "s2"}, 200, c, j)
    assert d.comprises(u) == 200 and u["tranches"] == [[0, 400]]
    # Rien n'était dû : le second forfait s'ajoute au premier.
    c = relevé({"2026-11-01": jour(150)})
    u = d.avancer({"choix": "usage"}, a, s, 200, relevé({}), j)
    u = d.avancer(d.avancer(u, parti, {}, 200, c, j), a, {"abonnement": "s2"}, 200, c, j)
    assert d.comprises(u) == 350


def test_les_bords_du_calcul():
    a, s, j = Abonnement(forfait="essentiel", statut="actif", debut="2026-11-01"), {"abonnement": "s"}, date(2026, 11, 20)
    c = relevé({"2026-11-01": jour(5)}, releve_le=1000)
    # Résiliée juste après être revenue à l'arrêt : la tranche se ferme sans attendre un relevé de plus.
    assert d.avancer({"choix": "arret", "quand": 2000, "mois": "2026-11-01", "fin": "2026-12-01", "depuis": 2},
                     a.model_copy(update={"statut": "parti"}), {}, 200, c, j)["tranches"] == [[2, 5]]
    # Même avec un relevé à l'heure, un mois ne se clôt pas avant une heure ; sans tranche ouverte, le suivant n'en ouvre pas.
    fin = datetime(2026, 12, 1, tzinfo=timezone.utc).timestamp()
    assert not d.pret_a_clore({"fin": "2026-12-01"}, {"releve_le": fin + 3600}, fin + 3599)
    assert d.rouvrir({"mois": "2026-11-01", "fin": "2026-12-01", "depuis": None}, a)["depuis"] is None
    assert not d.doit_se_taire("arret", 0, 0) and d.doit_se_taire("arret", 10, 0) and not d.doit_se_taire("usage", 10, 0)
    assert s


def test_les_paliers_du_paiement_a_l_usage():
    assert d.message("usage", 100, 1) is None and d.message("usage", 0, -5) is None
    assert [d.message("usage", 100, 100 - n)[0] for n in (100, 199, 200, 350, 500, 1200)] == ["vide", "vide", "x2", "x3", "x5", "x10"]
    assert "facture" in d.message("usage", 100, 0, True)[2] and d.message("usage", 100, 0, True)[1] == d.message("arret", 100, 0)[1]


def test_le_plafond_borne_la_facture_mais_n_efface_pas_ce_qui_est_deja_depense():
    libre = {"choix": "usage", "tranches": [], "depuis": None}
    assert d.regler_plafond(libre, 50)["garanti"] == 50  # rien de dépensé : il vaut aussitôt
    ouvert = {**libre, "depuis": 0, "quand": 100}
    haut = d.regler_plafond({**ouvert, "plafond": 50, "garanti": 50}, 80)
    assert haut["garanti"] == 80 and "plafond_a_revoir" not in haut
    au = lambda montant: lambda r: montant if r is None else min(montant, r)  # noqa: E731 (un par conversation)
    for avant, garanti, montant, attendu in ((None, None, 30, 30), (80, 80, 30, 30), (80, 80, 95, 80), (80, 80, 5, 10)):
        bas = {**d.regler_plafond({**ouvert, "plafond": avant, "garanti": garanti}, 10), "rang": montant}
        assert bas["garanti"] == garanti and bas["plafond"] == 10
        assert d.noter_depense(bas, 99, au(montant))["garanti"] == garanti  # un relevé d'avant ce choix ne dit pas tout
        revu = d.noter_depense(bas, 100, au(montant))
        assert revu["garanti"] == attendu and "plafond_a_revoir" not in revu and "plafond_rang" not in revu
        assert d.noter_depense(revu, 200, au(500))["garanti"] == attendu  # la suite ne s'ajoute plus
        # Un tarif manque : le rang se note quand même, et la suite, une fois chiffrée, ne s'ajoute pas non plus.
        aveugle = d.noter_depense(bas, 100, lambda r: None)
        assert aveugle["plafond_rang"] == montant and aveugle["depense_inconnue"]
        assert d.regler_plafond(aveugle, 9)["plafond_rang"] == montant and "plafond_a_revoir" not in d.regler_plafond(aveugle, 9)
        chiffre = d.noter_depense({**aveugle, "rang": 500}, 200, au(500))
        assert chiffre["garanti"] == attendu and "depense_inconnue" not in chiffre
    # Une recharge fait baisser la dépense : la facture suivante revient au plafond.
    assert d.noter_depense({**ouvert, "plafond": 50, "garanti": 110}, 200, au(11))["garanti"] == 50
    assert "plafond_rang" not in d.regler_plafond({**aveugle, "garanti": 20}, 30)
    assert d.regler_plafond(haut, None)["garanti"] is None and d.au_plus(99, {}, au(99)) == 99 and d.au_plus(99, {"garanti": 50}, au(99)) == 50


def test_le_mois_suivant_repart_du_plafond_choisi():
    a = Abonnement(forfait="essentiel", statut="actif", debut="2026-11-01")
    u = d.rouvrir({"choix": "usage", "mois": "2026-11-01", "fin": "2026-12-01", "tranches": [], "depuis": 0, "plafond": 10, "garanti": 30,
                   "depense": 30, "plafond_a_revoir": True, "rang": 7}, a)
    assert (u["a_clore"][0]["garanti"], u["a_clore"][0]["plafond"], u["a_clore"][0]["plafond_rang"]) == (30, 10, 7) and u["garanti"] == 10 and "depense" not in u and "plafond_a_revoir" not in u
    assert not d.plafond_atteint(u)


def test_la_depense_ne_s_invente_pas():
    t, u = Tarifs.model_validate(TARIFS), {"mois": "2026-11-01", "fin": "2026-12-01", "depuis": 0, "conversations": 10}
    c = relevé({"2026-11-01": jour(20, 20_000_000)})
    assert d.depense(u, c, 0, t, 1, 10) == 11 and d.depense(u, c, 4, t, 1, 10) == 6.6
    assert d.depense(u, c, 0, t, 1, 10, 14) == 4.4 and d.depense({**u, "depuis": None, "tranches": [[0, 12], [15, 20]]}, c, 0, t, 1, 10, 16) == 3.3
    assert d.depense({**u, "conversations": 0}, c, 0, t, 1, 10) == 0  # un forfait sans enveloppe ne se dépasse pas
    assert d.depense(u, c, 0, t, None, 10) is None and d.depense(u, c, 0, t, 1, None) is None
    assert d.depense(u, relevé({"2026-11-01": jour(20, 5, modele="gemini-inconnu")}), 0, t, 1, 10) is None
    # Revenue à l'arrêt, l'entreprise garde ses conversations comprises : son ancien plafond n'y touche pas.
    assert d.plafond_atteint({"choix": "usage", "plafond": 5, "depense": 5}) and not d.plafond_atteint({"choix": "arret", "plafond": 5, "depense": 5})


def test_les_e_mails_du_plafond():
    u = {"choix": "usage", "plafond": 410, "depense": 327.99}
    assert d.message_plafond(u, "CHF") is None and d.message_plafond({**u, "choix": "arret", "depense": 500}, "CHF") is None
    assert d.message_plafond({"choix": "usage", "depense": 9}, "CHF") is None
    proche, atteint = d.message_plafond({**u, "depense": 328.5}, "CHF"), d.message_plafond({**u, "depense": 410}, "CHF")
    assert d.message_plafond({**u, "depense": 500, "plafond_a_revoir": True}, "CHF") is None
    assert "facturées 450 CHF" in d.message_plafond({**u, "depense": 500, "garanti": 450}, "CHF")[2]
    assert "328,50 CHF" in proche[2] and "410 CHF" in proche[2] and proche[0] != atteint[0]
    assert "ne répond plus" in atteint[1] and d.message_plafond({**u, "plafond": 500, "depense": 500}, "CHF")[0] != atteint[0]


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


def choisir(t, choix, qui=MEGGA, **autres):
    return t.put("/atelier/clients/exemple/depassement", headers=qui, json={"choix": choix, **autres})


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
                                                "tranches": [], "depuis": 0, "conversations": 200, "abonnement": "sub_1", "a_clore": [], **etat}})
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
    assert vu == {"choix": None, "disponible": True, "suspendu": False, "impaye": False, "plafond": None, "plafond_atteint": False, "conversations": None, "montant": None}
    assert choisir(t, "autre").status_code == 422
    assert t.put("/atelier/clients/voisin/depassement", headers=client, json={"choix": "usage"}).status_code == 404  # jamais pour une autre
    assert choisir(t, "usage", jeton_client(t)).status_code == 403  # un jeton confié à un logiciel ne choisit pas
    assert choisir(t, "usage").json() == {"client": "exemple", "choix": "usage", "plafond": None}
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
    (lambda t: t.put("/atelier/tarifs", headers=MEGGA, json={"devise": "USD", "modeles": {GEMINI: TARIFS["modeles"][GEMINI]}}), "flash-lite"),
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
    assert "depassements" not in passer(t) and len(factures(t)) == 1 and not s.get("usage_impayes")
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


def test_une_facture_refusee_arrete_le_paiement_a_l_usage_jusqu_au_reglement(t, monkeypatch):
    test_une_carte_refusee_laisse_la_facture_a_payer(t)
    t.stripe.payer = "paid"
    etat = {"status": "open"}
    vrai = FauxStripe.__call__
    monkeypatch.setattr(FauxStripe, "__call__", lambda self, r: httpx.Response(200, json={"id": r.url.path.split("/")[-1], **etat})
                        if r.method == "GET" and r.url.path.startswith("/v1/invoices/") else vrai(self, r))
    hier = (JOUR - timedelta(days=1)).isoformat()
    t.db.fusionner_stripe("exemple", {"usage": {**usage(t), "mois": t.debut.isoformat()}})
    t.porte.client = relevé({hier: jour(150, 1)})
    passer(t)
    assert t.porte.enveloppes == []  # ses conversations comprises restent à lui
    t.porte.client = relevé({hier: jour(260, 1)})
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "agent suspendu"}]
    assert t.porte.courriels[-1][1] == "Votre agent ne répond plus aux visiteurs" and "facture" in t.porte.courriels[-1][2]
    vu = t.get("/atelier/clients/exemple/abonnement", headers=MEGGA).json()["depassement"]
    assert vu["impaye"] is True and vu["suspendu"] is True
    assert choisir(t, "usage").status_code == 200 and t.porte.enveloppes == [("exemple", True)]  # redemander l'usage ne suffit pas
    etat["status"] = "paid"
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "agent repris"}]
    assert t.db.stripe("exemple")["usage_impayes"] == []


def test_alterner_les_choix_ne_donne_rien_gratuitement(t):
    payer(t)
    choisir(t, "arret")
    t.porte.client = relevé({JOUR.isoformat(): jour(200, 200_000_000)}, releve_le=time.time() - 60)
    passer(t)
    assert t.porte.enveloppes == [("exemple", True)]
    choisir(t, "usage")
    choisir(t, "arret")  # avant tout passage
    passer(t)  # le relevé est d'avant : la tranche reste ouverte, l'agent se tait
    assert usage(t)["depuis"] == 200 and t.porte.enveloppes[-1] == ("exemple", True)
    t.porte.client = relevé({JOUR.isoformat(): jour(240, 240_000_000)}, releve_le=time.time() + 5)
    passer(t)
    assert usage(t)["tranches"] == [[200, 240]] and usage(t)["depuis"] is None
    vu = t.get("/atelier/clients/exemple/abonnement", headers=MEGGA).json()["depassement"]
    assert vu["conversations"] == 40 and vu["montant"] == 44


def test_un_arret_sans_reponse_s_annule_quand_meme(t):
    """La porte a pris l'ordre, puis le conteneur a échoué : l'agent pourrait se taire sans que personne ne le reprenne."""
    payer(t)
    choisir(t, "arret")
    t.porte.client = relevé({JOUR.isoformat(): jour(203, 1)})
    t.porte.panne = True
    passer(t)
    assert t.get("/atelier/clients/exemple/abonnement", headers=MEGGA).json()["depassement"]["suspendu"] is False
    t.porte.panne = False
    choisir(t, "usage")
    assert t.porte.enveloppes == [("exemple", False)] and t.db.stripe("exemple")["suspendu"] is False


def test_l_essai_ne_s_arrete_pas_et_n_entame_pas_le_mois_paye(t):
    choisir(t, "arret")
    t.porte.client = relevé({JOUR.isoformat(): jour(250, 1)})
    passer(t)
    assert t.porte.enveloppes == [] and t.porte.courriels == []
    payer(t)
    passer(t)
    vu = t.get("/atelier/clients/exemple/abonnement", headers=MEGGA).json()
    assert (vu["enveloppe"], vu["consommees"], vu["reste"]) == (450, 250, 200) and t.porte.enveloppes == []


@pytest.mark.parametrize("statut", ["essai", "parti"])
def test_payer_juste_apres_avoir_choisi(t, statut):
    t.db.statut("exemple", statut)
    t.porte.client = relevé({JOUR.isoformat(): jour(250, 1)})
    choisir(t, "arret")
    payer(t)  # aucun passage entre les deux
    passer(t)
    assert t.porte.enveloppes == [] and usage(t)["offertes"] == 250


def test_le_client_ne_lit_pas_ses_jetons_par_modele(t):
    async def suivi(ident, chemin="", **p):
        return {"modeles": {GEMINI: {"entree": 5, "sortie": 5}}, "personnes": 3}
    t.porte.suivi = suivi
    assert "modeles" in t.get("/atelier/clients/exemple/suivi?jours=7", headers=MEGGA).json()["activite"]
    vu = t.get("/atelier/clients/exemple/suivi?jours=7", headers=jeton_client(t))
    assert vu.status_code == 200 and vu.json()["activite"] == {"personnes": 3}


def test_partie_ou_sans_adresse(t):
    payer(t)
    choisir(t, "arret")
    t.db.fusionner_stripe("exemple", {"courriel": None})
    t.porte.client = relevé({JOUR.isoformat(): jour(200, 1)})
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "agent suspendu"}] and t.porte.courriels == []
    assert not usage(t).get("usage_prevenus") and not t.db.stripe("exemple").get("usage_prevenus")
    # Résiliée, elle garde l'état de son agent : partir ne le fait pas reparler gratuitement.
    t.db.fusionner_stripe("exemple", {"abonnement": None})
    t.db.statut("exemple", "parti")
    assert "depassements" not in passer(t) and t.porte.enveloppes == [("exemple", True)]


def test_l_abonnement_retire_fait_reprendre_l_agent(t):
    choisir(t, "arret")
    t.db.fusionner_stripe("exemple", {"suspendu": True})
    t.porte.panne = True
    assert t.delete("/atelier/clients/exemple/abonnement", headers=MEGGA).status_code == 502
    t.porte.panne = False
    assert t.delete("/atelier/clients/exemple/abonnement", headers=MEGGA).status_code == 200
    assert t.porte.enveloppes == [("exemple", False)]


def test_revenir_a_l_arret_reste_toujours_possible(t):
    payer(t)
    choisir(t, "usage")
    assert t.put("/atelier/depassement", headers=MEGGA, json={}).status_code == 409  # la marge ne se vide pas sous une entreprise à l'usage
    t.put("/atelier/tarifs", headers=MEGGA, json={"devise": "USD", "modeles": {}})
    assert choisir(t, "arret").status_code == 200 and choisir(t, "usage").status_code == 409
    assert [x["choix"] for x in usage(t)["historique"]] == ["usage", "arret"]


def test_payee_hors_de_stripe_le_choix_ne_se_propose_pas(t):
    t.db.statut("exemple", "actif")
    assert "hors de Stripe" in choisir(t, "usage").json()["erreur"]


def test_sans_stripe_l_agent_reprend_quand_meme(t, monkeypatch):
    payer(t)
    choisir(t, "arret")
    passer(t)
    t.db.fusionner_stripe("exemple", {"suspendu": True})
    from atelier import routes_stripe

    async def muet(*a):
        return False
    monkeypatch.setattr(routes_stripe, "suivre_tous", muet)
    r = passer(t)
    assert r["attente"] == "stripe" and r["depassements"] == [{"client": "exemple", "resultat": "agent repris"}]
    # Une facture échue qu'on ne peut pas relire : rien ne se coupe.
    t.db.fusionner_stripe("exemple", {"usage_impayes": [{"facture": "in_1", "des": 1}]})
    t.porte.client = relevé({JOUR.isoformat(): jour(500, 1)})
    assert "depassements" not in passer(t)


def test_une_entreprise_en_panne_n_arrete_pas_les_recharges(t, monkeypatch):
    payer(t)
    t.db.fusionner_stripe("exemple", {"usage_a_facturer": {"cle": "x"}})
    assert passer(t)["recharges"] == [{"client": "exemple", "resultat": "paid"}]


def test_resiliee_entre_la_cloture_et_la_facture_la_carte_n_est_pas_prelevee(t, monkeypatch):
    payer(t)
    mois = mois_fini(t, [jour(300, 300_000_000)])
    vrai, etat = FauxStripe.__call__, {"emise": False}

    def panne(self, r):
        if r.url.path.endswith("/pay"):
            etat["emise"] = True
            return httpx.Response(500, json={"error": {"message": "panne"}})
        if r.method == "GET" and r.url.path == "/v1/invoices" and etat["emise"]:
            return httpx.Response(200, json={"data": [{"id": "in_9", "status": "open", "metadata": {"cle": f"usage-exemple-{mois.isoformat()}"}}]})
        if r.url.path == "/v1/invoices/in_9":
            return httpx.Response(200, json={"id": "in_9", "status": etat.get("in_9", "open")})
        if r.url.path == "/v1/invoices/in_9/void":
            vrai(self, r)
            etat["in_9"] = "void"
            return httpx.Response(500, json={"error": {"message": "réponse perdue"}})
        return vrai(self, r)
    monkeypatch.setattr(FauxStripe, "__call__", panne)
    assert passer(t)["depassements"][0]["resultat"] == "à finir"
    t.db.fusionner_stripe("exemple", {"abonnement": None})
    t.db.statut("exemple", "parti")
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "à finir"}]  # annulée, la réponse perdue
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "envoyée"}]  # la dette n'est pas perdue
    assert any(p == "/v1/invoices/in_9/void" for _, p, _, _ in t.stripe.appels)
    f = factures(t)[-1]
    assert f["collection_method"] == "send_invoice" and f["metadata[cle]"] == f"usage-exemple-{mois.isoformat()}-envoi"
    assert t.db.stripe("exemple")["usage_impayes"][0]["des"] > time.time() + 29 * 86_400


def test_payee_sur_facture_l_usage_s_envoie_et_seules_ses_recharges_comptent(t):
    payer(t)
    mois = mois_fini(t, [jour(300, 300_000_000)])
    t.db.fusionner_stripe("exemple", {"encaissement": "facture", "echeance_jours": 45})
    quand = datetime.combine(mois + timedelta(days=2), datetime.min.time(), timezone.utc).timestamp()
    t.db.recharger("exemple", 40, 1, "manuel", quand)
    t.db.recharger("autre", 60, 1, "manuel", quand)
    passer(t)
    f = factures(t)[-1]
    assert f["collection_method"] == "send_invoice" and f["days_until_due"] == "45" and f["metadata[conversations]"] == "60"


def test_un_mois_en_attente_ne_fait_pas_payer_apres_une_resiliation(t):
    """Un tarif manque : le mois reste à clore, et le suivant continue de suivre le choix et la résiliation."""
    payer(t)
    mois_fini(t, [jour(300, 300_000_000, modele="gemini-inconnu")])
    passer(t)
    t.db.fusionner_stripe("exemple", {"abonnement": None})
    t.db.statut("exemple", "parti")
    passer(t)
    u = usage(t)
    assert len(u["a_clore"]) == 1 and u["depuis"] is None and u["tranches"] == []


def test_un_releve_trop_ancien_se_facture_a_la_main(t):
    payer(t)
    vieux = JOUR - timedelta(days=100)
    t.db.fusionner_stripe("exemple", {"usage": {"choix": "usage", "mois": vieux.isoformat(), "fin": (vieux + timedelta(days=30)).isoformat(),
                                                "tranches": [], "depuis": 0, "conversations": 200, "abonnement": "sub_1"}})
    passer(t)
    assert factures(t) == [] and "à la main" in usage(t)["a_clore"][0]["attente"]
    route = f"/atelier/clients/exemple/depassement/{usage(t)['a_clore'][0]['mois']}"
    assert t.delete(route, headers=jeton_client(t)).status_code == 403
    assert t.delete(route, headers=MEGGA).status_code == 200 and usage(t)["a_clore"] == []
    assert t.delete(route, headers=MEGGA).status_code == 404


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
    assert "depassements" not in passer(t) and usage(t)["a_clore"][0]["mois"] == mois.isoformat() and "gemini-inconnu" in usage(t)["a_clore"][0]["attente"]
    assert "gemini-inconnu" in t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["depassement"]["attente"]
    assert t.delete(f"/atelier/clients/exemple/depassement/{mois.isoformat()}", headers=MEGGA).status_code == 404  # il attend un tarif : la dette reste
    t.put("/atelier/tarifs", headers=MEGGA, json={**TARIFS, "modeles": {**TARIFS["modeles"], "gemini-inconnu": {"entree": 1, "sortie": 1}}})
    assert passer(t)["depassements"][0]["resultat"] == "paid" and usage(t)["a_clore"] == []


def test_l_arret_suspend_puis_l_usage_reprend(t):
    payer(t)
    assert choisir(t, "arret").status_code == 200
    t.porte.client = relevé({JOUR.isoformat(): jour(190, 1)})
    r = passer(t)
    assert t.porte.enveloppes == [] and r["recharges"] == []  # il reste 10 conversations ; et plus de recharge automatique
    assert [c[1] for c in t.porte.courriels] == ["Vos conversations du mois sont bientôt épuisées"]
    t.porte.client = relevé({JOUR.isoformat(): jour(203, 203_000_000)})
    t.porte.panne = True
    assert "depassements" not in passer(t) and t.db.stripe("exemple")["suspendu"] == "doute"  # la porte n'a pas répondu : à reprendre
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


def vu_par_le_client(t):
    return t.get("/atelier/clients/exemple/abonnement", headers=jeton_client(t)).json()["depassement"]


def test_l_agent_s_arrete_au_plafond_et_reprend_s_il_est_releve(t):
    payer(t)
    client = {**MEGGA, "x-megga-client": "exemple"}
    for faux in (0, 0.5, -5, 1_000_001, "beaucoup"):
        assert choisir(t, "usage", client, plafond=faux).status_code == 422
    assert choisir(t, "usage", client, plafond=20).json()["plafond"] == 20
    t.porte.client = relevé({JOUR.isoformat(): jour(200, 0)}, releve_le=time.time() + 5)
    passer(t)
    assert t.porte.enveloppes == []
    # 215 conversations pour 200 comprises : 15 à 1 USD, plus 10 % ; 80 % du plafond passés.
    t.porte.client = relevé({JOUR.isoformat(): jour(215, 215_000_000)}, releve_le=time.time() + 5)
    passer(t)
    assert t.porte.enveloppes == [] and t.porte.courriels[-1][1] == "Votre plafond est bientôt atteint"
    t.porte.client = relevé({JOUR.isoformat(): jour(230, 230_000_000)}, releve_le=time.time() + 5)
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "agent suspendu"}]
    passer(t)
    assert t.porte.enveloppes == [("exemple", True)] and [c[1] for c in t.porte.courriels].count("Votre plafond est atteint, votre agent ne répond plus aux visiteurs") == 1
    vu = vu_par_le_client(t)
    assert (vu["plafond"], vu["plafond_atteint"], vu["suspendu"], vu["montant"]) == (20, True, True, 20)  # 33 dépensés, 20 à payer
    ligne = t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["depassement"]
    assert (ligne["plafond"], ligne["plafond_atteint"]) == (20, True)
    # Redire le même choix, ou un plafond encore trop bas, ne fait pas reparler l'agent.
    avant = usage(t)
    assert choisir(t, "usage").json()["plafond"] == 20 and choisir(t, "usage", plafond=20).status_code == 200 and usage(t) == avant
    refus = choisir(t, "usage", client, plafond=33)
    assert refus.status_code == 409 and "33 USD" in refus.json()["erreur"]
    choisir(t, "arret", client)
    assert choisir(t, "usage", client, plafond=30).status_code == 409  # l'arrêt n'est pas un détour
    assert choisir(t, "usage", client).status_code == 200
    assert t.porte.enveloppes == [("exemple", True)] and vu_par_le_client(t)["montant"] == 20
    choisir(t, "usage", plafond=50)
    assert t.porte.enveloppes[-1] == ("exemple", False)
    assert "depassements" not in passer(t) and vu_par_le_client(t)["montant"] == 33


def test_un_plafond_abaisse_arrete_l_agent_sans_effacer_la_depense(t):
    payer(t)
    choisir(t, "usage")
    passer(t)
    t.porte.client = relevé({JOUR.isoformat(): jour(230, 230_000_000)}, releve_le=time.time() + 5)
    passer(t)
    choisir(t, "usage", plafond=5)
    passer(t)
    assert t.porte.enveloppes == [("exemple", True)] and usage(t)["garanti"] == 33 and vu_par_le_client(t)["montant"] == 33
    choisir(t, "usage", plafond=None)  # plus de plafond : il reprend
    assert t.porte.enveloppes[-1] == ("exemple", False) and usage(t)["garanti"] is None


def test_la_facture_ne_depasse_pas_le_plafond(t):
    payer(t)
    mois_fini(t, [jour(150, 1), jour(100, 100_000_000)], plafond=20, garanti=20)  # 55 USD dépensés
    passer(t)
    ligne = next(c for m, p, c, _ in t.stripe.appels if p == "/v1/invoiceitems")
    assert ligne["amount"] == "2000" and "au plafond choisi" in ligne["description"] and t.db.stripe("exemple")["usage_facture"]["montant"] == 20


def lignes(t):
    return [c["amount"] for m, p, c, _ in t.stripe.appels if p == "/v1/invoiceitems"]


@pytest.mark.parametrize("plafond", [100, None])
def test_un_plafond_change_apres_la_fin_du_mois_ne_vaut_que_pour_le_suivant(t, plafond):
    payer(t)
    mois_fini(t, [jour(150, 1), jour(100, 100_000_000)], plafond=20, garanti=20, depense=20, rang=250)
    assert choisir(t, "usage", plafond=plafond).status_code == 200  # avant le premier passage du mois
    u = usage(t)
    assert u["a_clore"][0]["garanti"] == 20 and u["garanti"] == plafond and u["mois"] == (JOUR - timedelta(days=1)).isoformat() and u["conversations"] == 200
    passer(t)
    assert lignes(t) == ["2000"]


def test_un_forfait_baisse_ne_deborde_pas_sur_le_mois_suivant(t):
    payer(t)
    mois_fini(t, [jour(150, 1)], conversations=900, plafond=20, garanti=20)
    choisir(t, "usage", plafond=30)
    assert usage(t)["conversations"] == 200 and usage(t)["a_clore"][0]["conversations"] == 900


def test_un_premier_plafond_pose_en_fin_de_mois_n_est_pas_perdu(t):
    payer(t)
    # Posé au rang 210, sans relevé depuis : 10 conversations étaient dues, les 40 suivantes ne dépassent pas le plafond.
    mois_fini(t, [jour(150, 1), jour(100, 100_000_000)], plafond=20, garanti=None, plafond_a_revoir=True, rang=210)
    passer(t)
    assert lignes(t) == ["2000"]


def test_redire_ou_changer_son_choix_pendant_le_passage_ne_l_annule_pas(t):
    payer(t)
    choisir(t, "usage", plafond=20)
    passer(t)
    t.porte.client = relevé({JOUR.isoformat(): jour(230, 230_000_000)}, releve_le=time.time() + 5)
    vrai, montants = t.porte.releves, iter((21, 22))

    async def pendant(jours):
        choisir(t, "usage", plafond=next(montants))
        return await vrai(jours)
    t.porte.releves = pendant
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "agent suspendu"}]


def test_un_tarif_retire_se_dit_a_megga(t):
    payer(t)
    choisir(t, "usage", plafond=20)
    passer(t)
    t.porte.client = relevé({JOUR.isoformat(): jour(230, 230_000_000, modele="gemini-inconnu")}, releve_le=time.time() + 5)
    passer(t)
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["depassement"]["plafond_aveugle"] is True
    t.db.fusionner_stripe("exemple", lambda s: {"usage": {**s["usage"], "plafond_rang": 210}})
    assert choisir(t, "usage", plafond=5).status_code == 409 and choisir(t, "usage", plafond=25).status_code == 200
    choisir(t, "usage", plafond=None)
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["clients"][0]["depassement"]["plafond_aveugle"] is False


def test_sous_le_plafond_la_facture_ne_change_pas(t):
    payer(t)
    mois_fini(t, [jour(150, 1), jour(100, 100_000_000)], plafond=400, garanti=400)
    passer(t)
    ligne = next(c for m, p, c, _ in t.stripe.appels if p == "/v1/invoiceitems")
    assert ligne["amount"] == "5500" and "plafond" not in ligne["description"]


def test_une_recharge_retarde_le_plafond_et_le_mois_suivant_il_repart(t):
    payer(t)
    choisir(t, "usage", plafond=20)
    passer(t)
    t.db.recharger("exemple", 25, 1, "manuel")
    t.db.recharger("autre", 500, 1, "manuel")
    t.porte.client = relevé({JOUR.isoformat(): jour(230, 230_000_000)}, releve_le=time.time() + 5)
    passer(t)
    assert usage(t)["depense"] == 5.5 and t.porte.enveloppes == []
    t.db.fusionner_stripe("exemple", lambda s: {"suspendu": True, "usage": {**s["usage"], "depense": 0}})
    t.porte.client = relevé({JOUR.isoformat(): jour(0)}, releve_le=time.time() + 5)
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "agent repris"}]


def test_un_plafond_releve_pendant_le_passage_annule_l_arret(t, monkeypatch):
    payer(t)
    choisir(t, "usage", plafond=20)
    passer(t)
    t.porte.client = relevé({JOUR.isoformat(): jour(230, 230_000_000)}, releve_le=time.time() + 5)
    vrai = d.plafond_atteint

    def pendant(u):
        monkeypatch.setattr(d, "plafond_atteint", vrai)
        t.db.fusionner_stripe("exemple", lambda s: {"usage": {**s["usage"], "plafond": 90}})
        return vrai(u)
    monkeypatch.setattr(d, "plafond_atteint", pendant)
    assert "depassements" not in passer(t) and t.porte.enveloppes == []


def test_un_plafond_abaisse_pendant_le_passage_arrete_l_agent_au_meme_passage(t, monkeypatch):
    payer(t)
    choisir(t, "usage", plafond=20)
    passer(t)
    t.porte.client = relevé({JOUR.isoformat(): jour(230, 230_000_000)}, releve_le=time.time() + 5)
    vrai = d.plafond_atteint

    def pendant(u):
        monkeypatch.setattr(d, "plafond_atteint", vrai)
        t.db.fusionner_stripe("exemple", lambda s: {"usage": {**s["usage"], "plafond": 19}})
        return vrai(u)
    monkeypatch.setattr(d, "plafond_atteint", pendant)
    assert passer(t)["depassements"] == [{"client": "exemple", "resultat": "agent suspendu"}]


def test_le_plafond_se_change_meme_quand_le_choix_ne_se_propose_plus(t):
    payer(t)
    choisir(t, "usage")
    t.put("/atelier/tarifs", headers=MEGGA, json={"devise": "USD", "modeles": {}})
    assert choisir(t, "usage", {**MEGGA, "x-megga-client": "exemple"}, plafond=20).status_code == 200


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
