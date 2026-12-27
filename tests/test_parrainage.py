"""Le parrainage des entreprises (27.11.2026, docs/parrainage.md) : les codes, le rattachement, la récompense au premier
abonnement payé (par les événements de Stripe), le plafond, les garde-fous, les gestes de MEGGA, le réglage et les courriels
(une fausse porte)."""

import httpx
import pytest
from fastapi.testclient import TestClient

from atelier.app import creer as creer_atelier
from atelier.forfaits import Abonnement, Abonnements
from atelier.parrainage import ALPHABET, Parrainages, Reglage, debut_de_l_annee
from test_alertes import PorteAlertes
from test_forfaits import CATALOGUE
from test_lot5 import ADMIN, MEGGA, jeton_client, nouveau_client
from test_releve import AUJOURDHUI
from test_stripe import SECRET, FauxStripe, evenement

PARRAIN = {**MEGGA, "x-megga-client": "exemple"}


def chez(ident):
    return {**MEGGA, "x-megga-client": ident}


@pytest.fixture
def atelier(tmp_path):
    porte = PorteAlertes()
    url = f"sqlite:///{tmp_path}/a.db"
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": url, "STRIPE_CLE": "sk_test_essai",
                                  "STRIPE_SIGNATURE": SECRET}, porte=porte, transport_stripe=httpx.MockTransport(FauxStripe())))
    t.porte, t.url = porte, url
    nouveau_client(t)
    t.put("/atelier/forfaits", headers=MEGGA, json=CATALOGUE)
    abonner(t, "exemple")
    # Le parrain a payé, avec son adresse : ses courriels du parrainage partent là.
    payer(t, "exemple", "cus_p", "sub_p", courriel="parrain@exemple.ch")
    t.porte.courriels.clear()
    return t


def abonner(t, ident, statut="essai"):
    r = t.put(f"/atelier/clients/{ident}/abonnement", headers=MEGGA, json={"forfait": "essentiel", "statut": statut, "debut": AUJOURDHUI})
    assert r.status_code == 200, r.text


def creer_filleul(t, ident, numero, parrain=None):
    corps = {"gabarit": "generaliste", "nom_agent": "Max",
             "client": {"id": ident, "entreprise": f"Entreprise {ident}", "zone": "europe", "numero_id": numero}}
    if parrain is not None:
        corps["parrain"] = parrain
    r = t.post("/atelier/clients", headers=MEGGA, json=corps)
    assert r.status_code == 201, r.text
    abonner(t, ident)
    return r.json()


def payer(t, ident, client_stripe, sub, statut="paid", courriel=None):
    o = {"mode": "subscription", "customer": client_stripe, "subscription": sub, "payment_status": statut,
         "metadata": {"client": ident, "forfait": "essentiel"}}
    if courriel is not None:
        o["customer_details"] = {"email": courriel}
    r = evenement(t, "checkout.session.completed", o)
    assert r.status_code == 200, r.text
    return r


def code_de(t, ident="exemple"):
    return t.get(f"/atelier/clients/{ident}/parrainage", headers=chez(ident)).json()["code"]


def offertes(t) -> dict[str, list[str]]:
    """Les recharges du parrainage, par client : leurs références."""
    sortie: dict[str, list[str]] = {}
    for r in Abonnements(t.url).recharges(0):
        if r["source"] == "parrainage":
            assert r["prix"] == 0 and r["conversations"] == 100
            sortie.setdefault(r["client"], []).append(r["reference"])
    return sortie


def resume(d: dict) -> str:
    """Un e-mail du parrainage en bref : son identifiant (maquette des e-mails) et les conversations qu'il annonce."""
    return f"{d['id']} {d['conversations']}" if "conversations" in d else d["id"]


def sujets(t):
    """Les e-mails confiés à la porte : (adresse, résumé). Ils partent tous avec le lien de l'espace des clients."""
    assert all(d["lien"] == "https://app.megga.ai" for _, _, d in t.porte.courriels)
    return [(a, resume(d)) for a, _, d in t.porte.courriels]


def test_le_code_et_la_vue_du_client(atelier):
    t = atelier
    vu = t.get("/atelier/clients/exemple/parrainage", headers=PARRAIN).json()
    assert len(vu["code"]) == 8 and set(vu["code"]) <= set(ALPHABET)
    assert vu["code"] in vu["message"] and "100 conversations" in vu["message"]
    assert vu["reglage"] == {"actif": True, "conversations_parrain": 100, "conversations_filleul": 100, "plafond_annuel": 10}
    assert vu["annee"] == {"recompenses": 0, "restants": 10} and vu["inscrits"] == 0 and vu["recompenses"] == 0
    assert vu["suspendu"] is False and vu["parrain"] is None
    assert vu["peut_saisir"] is False  # il a déjà payé
    # Le même code à chaque lecture, pour MEGGA comme pour le client, par la console ou par son jeton.
    assert code_de(t) == vu["code"] == t.get("/atelier/clients/exemple/parrainage", headers=MEGGA).json()["code"]
    assert t.get("/atelier/clients/exemple/parrainage", headers=jeton_client(t)).json()["code"] == vu["code"]
    # Changer de code : l'ancien cesse de valoir.
    nouveau = t.post("/atelier/clients/exemple/parrainage/code", headers=PARRAIN).json()["code"]
    assert nouveau != vu["code"] and code_de(t) == nouveau
    creer_filleul(t, "f1", "100000000000011")
    assert t.put("/atelier/clients/f1/parrain", headers=chez("f1"), json={"code": vu["code"]}).status_code == 404
    # Un client ne voit jamais le parrainage d'un autre.
    assert t.get("/atelier/clients/exemple/parrainage", headers=chez("f1")).status_code == 404
    assert t.post("/atelier/clients/exemple/parrainage/code", headers=chez("f1")).status_code == 404
    assert t.put("/atelier/clients/exemple/parrain", headers=chez("f1"), json={"code": nouveau}).status_code == 404


def test_le_rattachement_et_ses_refus(atelier):
    t = atelier
    code = code_de(t)
    creer_filleul(t, "f1", "100000000000011")
    vu = t.get("/atelier/clients/f1/parrainage", headers=chez("f1")).json()
    assert vu["peut_saisir"] and vu["parrain"] is None
    assert t.put("/atelier/clients/f1/parrain", headers=chez("f1"), json={"code": "ABC"}).status_code == 422
    assert t.put("/atelier/clients/f1/parrain", headers=chez("f1"), json={"code": 12345678}).status_code == 422
    assert t.put("/atelier/clients/f1/parrain", headers=chez("f1"), json={"code": "ZZZZZZZZ"}).status_code == 404
    # Son propre code ne vaut pas.
    propre = code_de(t, "f1")
    r = t.put("/atelier/clients/f1/parrain", headers=chez("f1"), json={"code": propre})
    assert r.status_code == 422 and "propre" in r.json()["erreur"]
    # Le bon code, saisi en minuscules avec des espaces : rattaché ; le parrain est prévenu, sans nom.
    r = t.put("/atelier/clients/f1/parrain", headers=chez("f1"), json={"code": f" {code[:4].lower()} {code[4:]} "})
    assert r.status_code == 200, r.text
    assert r.json()["parrain"] == {"etat": "inscrit"} and not r.json()["peut_saisir"]
    assert sujets(t) == [("parrain@exemple.ch", "e-inscrit 100")]
    assert "Entreprise f1" not in str(t.porte.courriels[0][2]) and "f1" not in str(t.porte.courriels[0][2])
    vu = t.get("/atelier/clients/exemple/parrainage", headers=PARRAIN).json()
    assert vu["inscrits"] == 1 and vu["recompenses"] == 0
    # Un seul parrain, pour toujours.
    assert t.put("/atelier/clients/f1/parrain", headers=chez("f1"), json={"code": code}).status_code == 409
    # Un client qui a déjà payé ne se rattache plus : abonnement Stripe relié, ou réglé à la main comme payant.
    creer_filleul(t, "f2", "100000000000012")
    payer(t, "f2", "cus_2", "sub_2")
    r = t.put("/atelier/clients/f2/parrain", headers=chez("f2"), json={"code": code})
    assert r.status_code == 409 and "premier paiement" in r.json()["erreur"]
    assert t.get("/atelier/clients/f2/parrainage", headers=chez("f2")).json()["peut_saisir"] is False
    creer_filleul(t, "f3", "100000000000013")
    abonner(t, "f3", "actif")
    assert t.put("/atelier/clients/f3/parrain", headers=chez("f3"), json={"code": code}).status_code == 409
    # MEGGA peut saisir le code pour le client.
    creer_filleul(t, "f4", "100000000000014")
    assert t.put("/atelier/clients/f4/parrain", headers=MEGGA, json={"code": code}).status_code == 200


def test_la_creation_avec_un_code(atelier):
    t = atelier
    code = code_de(t)
    r = creer_filleul(t, "f1", "100000000000011", parrain=code)
    assert r["parrainage"] == "rattache" and "parrainage_motif" not in r
    assert t.get("/atelier/clients/f1/parrainage", headers=chez("f1")).json()["parrain"] == {"etat": "inscrit"}
    assert len(t.porte.courriels) == 1
    # Un code inconnu n'empêche jamais la création : ignoré, et la réponse le dit.
    r = creer_filleul(t, "f2", "100000000000012", parrain="ZZZZZZZZ")
    assert r["parrainage"] == "ignore" and "inconnu" in r["parrainage_motif"]
    r = creer_filleul(t, "f3", "100000000000013", parrain="??")
    assert r["parrainage"] == "ignore"
    assert "parrainage" not in creer_filleul(t, "f4", "100000000000014")
    assert t.get("/atelier/clients/f2/parrainage", headers=chez("f2")).json()["peut_saisir"]


def test_la_recompense_au_premier_paiement_une_seule_fois(atelier):
    t = atelier
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    t.porte.courriels.clear()
    # Relié sans être payé, ou un essai gratuit : rien.
    payer(t, "f1", "cus_1", "sub_1", statut="unpaid", courriel="filleul@f1.ch")
    assert offertes(t) == {}
    # Une recharge payée n'est jamais le premier abonnement.
    evenement(t, "invoice.paid", {"id": "in_r", "customer": "cus_1", "amount_paid": 500, "subscription": "sub_1",
                                  "metadata": {"type": "recharge", "client": "f1", "conversations": "100"}})
    # Une facture à zéro (un essai) non plus, ni celle d'un autre abonnement.
    evenement(t, "invoice.paid", {"id": "in_0", "customer": "cus_1", "amount_paid": 0, "subscription": "sub_1", "metadata": {}})
    evenement(t, "invoice.paid", {"id": "in_x", "customer": "cus_1", "amount_paid": 29000, "subscription": "sub_9", "metadata": {}})
    assert offertes(t) == {} and t.porte.courriels == []
    assert t.get("/atelier/clients/f1/parrainage", headers=chez("f1")).json()["parrain"] == {"etat": "inscrit"}
    # La facture de l'abonnement relié, payée : les deux sont crédités, chacun prévenu.
    evenement(t, "invoice.paid", {"id": "in_1", "customer": "cus_1", "amount_paid": 29000, "subscription": "sub_1", "metadata": {}})
    assert offertes(t) == {"f1": ["parrainage:f1:filleul"], "exemple": ["parrainage:f1:parrain"]}
    assert sujets(t) == [("filleul@f1.ch", "e-filleul 100"),
                         ("parrain@exemple.ch", "e-parrain 100")]
    filleul, parrain = t.porte.courriels[0][2], t.porte.courriels[1][2]
    assert filleul == {"id": "e-filleul", "conversations": 100, "code": code_de(t, "f1"), "lien": "https://app.megga.ai"}  # son propre code
    assert parrain == {"id": "e-parrain", "conversations": 100, "recompenses": 1, "plafond": 10, "lien": "https://app.megga.ai"}
    assert "f1" not in str(parrain)
    vu = t.get("/atelier/clients/exemple/parrainage", headers=PARRAIN).json()
    assert vu["annee"] == {"recompenses": 1, "restants": 9} and vu["recompenses"] == 1 and vu["inscrits"] == 1
    assert t.get("/atelier/clients/f1/parrainage", headers=chez("f1")).json()["parrain"] == {"etat": "recompense"}
    # L'événement relivré, et la fin de session du même paiement : rien de plus, aucun courriel.
    evenement(t, "invoice.paid", {"id": "in_1", "customer": "cus_1", "amount_paid": 29000, "subscription": "sub_1", "metadata": {}})
    payer(t, "f1", "cus_1", "sub_1")
    evenement(t, "invoice.paid", {"id": "in_2", "customer": "cus_1", "amount_paid": 29000, "subscription": "sub_1", "metadata": {}})
    assert offertes(t) == {"f1": ["parrainage:f1:filleul"], "exemple": ["parrainage:f1:parrain"]}
    assert len(t.porte.courriels) == 2
    # Les conversations offertes s'ajoutent à l'enveloppe du mois, comme une recharge.
    lignes = {c["client"]: c for c in t.get("/atelier/abonnements", headers=MEGGA).json()["clients"]}
    assert lignes["f1"]["recharges"]["conversations"] == 200 and lignes["exemple"]["recharges"]["conversations"] == 100


# Sous l'option B, les e-mails de la récompense attendent la recopie confirmée des crédits (phase 5 de la base) :
# tests/test_atelier_base.py, sur les deux moteurs.


def test_la_fin_du_paiement_recompense_et_garde_l_adresse(atelier):
    t = atelier
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    payer(t, "f1", "cus_1", "sub_1", courriel="Compta@F1.ch")
    assert Abonnements(t.url).stripe("f1")["courriel"] == "Compta@F1.ch"
    assert set(offertes(t)) == {"f1", "exemple"}
    # Une adresse qui n'en est pas une n'est pas gardée ; sans adresse, pas de courriel, la récompense est là quand même.
    creer_filleul(t, "f2", "100000000000012", parrain=code_de(t))
    t.porte.courriels.clear()
    payer(t, "f2", "cus_2", "sub_2", courriel="pas une adresse")
    assert "courriel" not in Abonnements(t.url).stripe("f2")
    assert "f2" in offertes(t) and sujets(t) == [("parrain@exemple.ch", "e-parrain 100")]
    # Un essai gratuit (aucun paiement) ne récompense pas.
    creer_filleul(t, "f3", "100000000000013", parrain=code_de(t))
    payer(t, "f3", "cus_3", "sub_3", statut="no_payment_required")
    assert "f3" not in offertes(t)


def test_une_remise_arretee_a_mi_chemin_se_reprend(atelier, monkeypatch):
    t = atelier
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    t.porte.courriels.clear()
    vrai, pannes = Abonnements.recharger, {"n": 1}

    def recharger(self, client, conversations, prix, source, quand=None, reference=None, **k):
        if reference == "parrainage:f1:parrain" and pannes["n"]:
            pannes["n"] -= 1
            raise RuntimeError("base injoignable")
        return vrai(self, client, conversations, prix, source, quand, reference, **k)

    monkeypatch.setattr(Abonnements, "recharger", recharger)
    with pytest.raises(RuntimeError):
        payer(t, "f1", "cus_1", "sub_1", courriel="filleul@f1.ch")
    assert offertes(t) == {"f1": ["parrainage:f1:filleul"]}
    # Stripe relivre : le crédit du parrain est repris, celui du filleul n'est pas donné deux fois. Les deux sont prévenus :
    # l'e-mail du filleul, dû depuis son crédit, n'est plus perdu (phase 5 de la base).
    payer(t, "f1", "cus_1", "sub_1", courriel="filleul@f1.ch")
    assert offertes(t) == {"f1": ["parrainage:f1:filleul"], "exemple": ["parrainage:f1:parrain"]}
    assert sujets(t) == [("filleul@f1.ch", "e-filleul 100"),
                         ("parrain@exemple.ch", "e-parrain 100")]


def test_le_plafond_de_l_annee(atelier):
    t = atelier
    assert t.put("/atelier/parrainage", headers=MEGGA, json={"plafond_annuel": 1}).json()["plafond_annuel"] == 1
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    creer_filleul(t, "f2", "100000000000012", parrain=code_de(t))
    payer(t, "f1", "cus_1", "sub_1")
    t.porte.courriels.clear()
    payer(t, "f2", "cus_2", "sub_2", courriel="filleul@f2.ch")
    # Le filleul reçoit les siennes ; le parrain, au plafond, rien, et le sait.
    assert offertes(t) == {"f1": ["parrainage:f1:filleul"], "exemple": ["parrainage:f1:parrain"], "f2": ["parrainage:f2:filleul"]}
    assert t.get("/atelier/clients/f2/parrainage", headers=chez("f2")).json()["parrain"] == {"etat": "plafond"}
    assert [s for _, s in sujets(t)] == ["e-filleul 100", "e-plafond"]
    assert t.porte.courriels[1][2] == {"id": "e-plafond", "plafond": 1, "lien": "https://app.megga.ai"}
    vu = t.get("/atelier/clients/exemple/parrainage", headers=PARRAIN).json()
    assert vu["annee"] == {"recompenses": 1, "restants": 0} and vu["inscrits"] == 2
    payer(t, "f2", "cus_2", "sub_2")  # relivré : toujours rien pour le parrain, aucun courriel
    assert offertes(t)["exemple"] == ["parrainage:f1:parrain"] and len(t.porte.courriels) == 2
    # Une inscription au plafond : l'e-mail ne promet pas de conversations. Sous le plafond, le champ n'est pas donné.
    t.porte.courriels.clear()
    creer_filleul(t, "f3", "100000000000013", parrain=code_de(t))
    assert t.put("/atelier/parrainage", headers=MEGGA, json={"plafond_annuel": 2}).status_code == 200
    creer_filleul(t, "f4", "100000000000014", parrain=code_de(t))
    commun = {"id": "e-inscrit", "conversations": 100, "lien": "https://app.megga.ai"}
    assert [d for _, _, d in t.porte.courriels] == [{**commun, "plein": True}, commun]


def test_l_annee_civile_en_utc():
    assert debut_de_l_annee(1798761599.0) == 1767225600.0  # 31.12.2026 23:59:59 UTC : le 1er janvier 2026
    assert debut_de_l_annee(1798761600.0) == 1798761600.0  # 1er janvier 2027, minuit UTC


def test_le_meme_client_stripe_est_refuse(atelier):
    t = atelier
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    t.porte.courriels.clear()
    payer(t, "f1", "cus_p", "sub_1")  # payé par le même client Stripe que son parrain
    assert offertes(t) == {} and t.porte.courriels == []
    vu = t.get("/atelier/parrainages", headers=MEGGA).json()
    assert vu["parrainages"][0] | {"cree_le": 0, "paye_le": 0} == {"filleul": "f1", "parrain": "exemple", "etat": "refuse",
                                                                   "motif": "meme_client", "cree_le": 0, "paye_le": 0}


def test_les_gestes_de_megga(atelier):
    t = atelier
    code = code_de(t)
    creer_filleul(t, "f1", "100000000000011", parrain=code)
    creer_filleul(t, "f2", "100000000000012", parrain=code)
    # Réservé à MEGGA.
    for methode, chemin, corps in (("get", "/atelier/parrainages", None), ("put", "/atelier/parrainage", {"actif": False}),
                                   ("post", "/atelier/parrainages/f1/refuser", None),
                                   ("put", "/atelier/parrainage/codes/exemple", {"suspendu": True})):
        assert t.request(methode, chemin, headers=PARRAIN, json=corps).status_code == 403
    # Refuser un parrainage encore inscrit : personne ne sera crédité.
    assert t.post("/atelier/parrainages/f1/refuser", headers=MEGGA).json() == {"filleul": "f1", "etat": "refuse", "motif": "megga"}
    assert t.post("/atelier/parrainages/f1/refuser", headers=MEGGA).status_code == 409
    assert t.post("/atelier/parrainages/inconnu/refuser", headers=MEGGA).status_code == 404
    payer(t, "f1", "cus_1", "sub_1")
    payer(t, "f2", "cus_2", "sub_2")
    assert set(offertes(t)) == {"f2", "exemple"}
    assert t.post("/atelier/parrainages/f2/refuser", headers=MEGGA).status_code == 409  # déjà récompensé
    # Suspendre un code : il ne vaut plus, le client n'en crée pas d'autre ; puis le rétablir.
    assert t.put("/atelier/parrainage/codes/exemple", headers=MEGGA, json={"suspendu": "oui"}).status_code == 400
    assert t.put("/atelier/parrainage/codes/inconnu", headers=MEGGA, json={"suspendu": True}).status_code == 404
    r = t.put("/atelier/parrainage/codes/exemple", headers=MEGGA, json={"suspendu": True}).json()
    assert r == {"client": "exemple", "code": code, "suspendu": True}
    vu = t.get("/atelier/clients/exemple/parrainage", headers=PARRAIN).json()
    assert vu["suspendu"] and vu["code"] == code and vu["message"] is None
    assert t.post("/atelier/clients/exemple/parrainage/code", headers=PARRAIN).status_code == 409
    creer_filleul(t, "f3", "100000000000013")
    assert t.put("/atelier/clients/f3/parrain", headers=chez("f3"), json={"code": code}).status_code == 404
    totaux = t.get("/atelier/parrainages", headers=MEGGA).json()
    assert totaux["suspendus"] == ["exemple"]
    t.put("/atelier/parrainage/codes/exemple", headers=MEGGA, json={"suspendu": False})
    assert t.put("/atelier/clients/f3/parrain", headers=chez("f3"), json={"code": code}).status_code == 200
    # Un client jamais venu chercher son code peut être suspendu d'avance.
    assert t.put("/atelier/parrainage/codes/f3", headers=MEGGA, json={"suspendu": True}).json()["suspendu"]
    # Les totaux et la liste : trois codes (exemple, f2 qui a reçu le sien avec ses conversations, f3).
    vu = t.get("/atelier/parrainages", headers=MEGGA).json()
    assert vu["totaux"] == {"codes": 3, "inscrits": 1, "recompenses": 1, "plafond": 0, "refuses": 1, "conversations_donnees": 200}
    assert vu["reglage"]["actif"] and vu["suspendus"] == ["f3"]
    assert {(p["filleul"], p["etat"]) for p in vu["parrainages"]} == {("f1", "refuse"), ("f2", "recompense"), ("f3", "inscrit")}
    assert set(vu["parrainages"][0]) == {"filleul", "parrain", "etat", "motif", "cree_le", "paye_le"}


def test_le_reglage(atelier):
    t = atelier
    assert t.get("/atelier/parrainages", headers=MEGGA).json()["reglage"] == Reglage().model_dump()
    for mauvais in ({"plafond_annuel": -1}, {"conversations_parrain": "100"}, {"actif": "false"}, {"autre": 1},
                    {"conversations_filleul": 10_000_000}):
        r = t.put("/atelier/parrainage", headers=MEGGA, json=mauvais)
        assert r.status_code == 422 and r.json()["details"], mauvais
    r = t.put("/atelier/parrainage", headers=MEGGA, json={"conversations_parrain": 50, "conversations_filleul": 150})
    assert r.json() == {"actif": True, "conversations_parrain": 50, "conversations_filleul": 150, "plafond_annuel": 10}
    vu = t.get("/atelier/clients/exemple/parrainage", headers=PARRAIN).json()
    assert vu["reglage"]["conversations_parrain"] == 50 and "150 conversations" in vu["message"]
    # Fermé : aucun rattachement, aucune récompense ; le parrainage reste inscrit et se récompense une fois rouvert.
    code = code_de(t)
    creer_filleul(t, "f1", "100000000000011", parrain=code)
    t.put("/atelier/parrainage", headers=MEGGA, json={"actif": False})
    creer_filleul(t, "f2", "100000000000012")
    r = t.put("/atelier/clients/f2/parrain", headers=chez("f2"), json={"code": code})
    assert r.status_code == 409 and "fermé" in r.json()["erreur"]
    assert creer_filleul(t, "f3", "100000000000013", parrain=code)["parrainage"] == "ignore"
    assert t.get("/atelier/clients/f2/parrainage", headers=chez("f2")).json()["peut_saisir"] is False
    payer(t, "f1", "cus_1", "sub_1")
    assert offertes(t) == {} and t.get("/atelier/clients/f1/parrainage", headers=chez("f1")).json()["parrain"] == {"etat": "inscrit"}
    t.put("/atelier/parrainage", headers=MEGGA, json={"actif": True})
    payer(t, "f1", "cus_1", "sub_1")  # relivré
    recharges = [r for r in Abonnements(t.url).recharges(0) if r["source"] == "parrainage"]
    assert {(r["client"], r["conversations"]) for r in recharges} == {("f1", 150), ("exemple", 50)}


def test_un_courriel_en_panne_n_empeche_rien(atelier):
    t = atelier

    async def en_panne(a, donnees, theme="clair"):
        raise RuntimeError("porte injoignable")

    t.porte.courriel_gabarit = en_panne
    r = creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    assert r["parrainage"] == "rattache"
    assert payer(t, "f1", "cus_1", "sub_1", courriel="filleul@f1.ch").json() == {"recu": True}
    assert set(offertes(t)) == {"f1", "exemple"}


def test_l_effacement(tmp_path):
    url = f"sqlite:///{tmp_path}/p.db"

    class Reglages:
        def __init__(self):
            self.v = {}

        def lire(self, cle):
            return self.v.get(cle)

        def ecrire(self, cle, valeur):
            self.v[cle] = valeur

    abonnements = Abonnements(url)
    p = Parrainages(url, Reglages(), abonnements)
    a, b = p.code("a")["code"], p.code("b")["code"]
    p.rattacher("b", a)
    p.rattacher("c", b)
    p.effacer("b")
    vu = p.vue_megga()
    # Son code et son parrainage comme filleul disparaissent ; celui où il était parrain reste, sans lui.
    assert [(x["filleul"], x["parrain"]) for x in vu["parrainages"]] == [("c", None)]
    assert vu["totaux"]["codes"] == 1
    assert p.code("b")["code"] != b
    # Sans parrain, le filleul reçoit encore les siennes au paiement.
    abonnements.regler("c", Abonnement(forfait="essentiel", statut="essai", debut=AUJOURDHUI))
    assert p.recompenser("c") == "recompense"
    assert p.a_envoyer(p.dus()) == []  # aucune adresse : aucun courriel
    assert [(r["client"], r["reference"]) for r in abonnements.recharges(0)] == [("c", "parrainage:c:filleul")]


def test_la_porte_accepte_et_rend_les_e_mails_de_l_atelier():
    """Le contrat avec la porte (porte/src/alertes.js, courrielValide) : chaque e-mail que l'atelier prépare, parrainage
    et alerte d'une règle, passe sa vérification et se rend avec le gabarit, sans aucune image de l'ancien domaine."""
    import json
    import shutil
    import subprocess
    from pathlib import Path

    from atelier.alertes import Regle, message
    from atelier.parrainage import donnees_filleul, donnees_inscription, donnees_parrain, donnees_plafond
    from test_alertes import client

    if not shutil.which("node"):
        pytest.skip("Node absent")
    r = Reglage()
    regle = Regle(id="cout", nom="Coût du jour", mesure="cout", comparaison=">", alerte=50, avertissement=20)
    tous = [donnees_inscription(r), donnees_filleul(r, "ABCD2345", 100), donnees_parrain(r, 3, 100), donnees_plafond(r),
            message(regle, "nouveau", "alerte", client(), 84.0, "CHF")["courriel"],
            message(regle, "retabli", "ok", client(), 3.0, "CHF")["courriel"],
            message(regle, "nouveau", "sans_donnees", client(), None, "CHF")["courriel"]]
    programme = """
const { courrielValide, messageDuCourriel } = await import("./src/alertes.js");
for (const donnees of JSON.parse(process.argv[1])) {
  const c = courrielValide({ a: "a@exemple.ch", donnees, theme: "clair" });
  if (!c) throw new Error("refusé : " + donnees.id);
  const m = messageDuCourriel(c);
  if (!m.html || /megga\\.ch/.test(m.html + m.text)) throw new Error("rendu : " + donnees.id);
  console.log(donnees.id, m.subject);
}"""
    racine = Path(__file__).resolve().parent.parent
    sortie = subprocess.run(["node", "--input-type=module", "-e", programme, json.dumps(tous)], cwd=racine / "porte",
                            capture_output=True, text=True, timeout=60)
    assert sortie.returncode == 0, sortie.stderr[-2000:]
    assert [l.split(" ")[0] for l in sortie.stdout.splitlines()] == [d["id"] for d in tous]
