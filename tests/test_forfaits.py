"""Les forfaits et les clients payants (20.11.2026) : catalogue, abonnement, enveloppe de conversations, marge."""

from datetime import date

import pytest
from fastapi.testclient import TestClient

from atelier.app import creer as creer_atelier
from atelier.forfaits import Abonnement, Catalogue, Forfait, debut_du_mois, prix_du_mois, vue
from test_alertes import PorteAlertes
from test_lot5 import ADMIN, MEGGA, jeton_client, nouveau_client
from test_releve import AUJOURDHUI

ESSENTIEL = {"id": "essentiel", "nom": "Essentiel", "prix_mensuel": 290, "conversations": 200, "remise_annuelle": 20,
             "recharge": {"conversations": 100, "prix": 120}}
CATALOGUE = {"devise": "USD", "multiplicateur": 3, "forfaits": [ESSENTIEL]}


def test_debut_du_mois():
    d = date(2026, 1, 31)
    assert debut_du_mois(d, date(2026, 1, 15)) == d  # avant le début : le début
    assert debut_du_mois(d, date(2026, 2, 28)) == date(2026, 2, 28)  # le 31 tombe au dernier jour de février
    assert debut_du_mois(d, date(2026, 3, 30)) == date(2026, 2, 28)
    assert debut_du_mois(d, date(2026, 3, 31)) == date(2026, 3, 31)
    assert debut_du_mois(date(2025, 12, 10), date(2026, 1, 5)) == date(2025, 12, 10)  # à cheval sur l'année


def test_prix_annuel_remise():
    f = Forfait.model_validate(ESSENTIEL)
    assert prix_du_mois(f, "mensuel") == 290 and prix_du_mois(f, "annuel") == 232


def test_catalogue_refuse_les_doublons():
    with pytest.raises(ValueError):
        Catalogue.model_validate({"forfaits": [ESSENTIEL, ESSENTIEL]})


def test_vue_enveloppe_revenu_marge():
    cat = Catalogue.model_validate(CATALOGUE)
    abos = {"a": Abonnement(forfait="essentiel", statut="actif", debut="2026-11-01", seuil_recharge=50),
            "b": Abonnement(forfait="essentiel", statut="essai", debut="2026-11-10")}
    releve = {"devise": "USD", "clients": [
        {"id": "a", "entreprise": "A SA", "jours": {"2026-10-31": {"personnes": 99, "cout": 9}, "2026-11-02": {"personnes": 120, "cout": 30},
                                                   "2026-11-03": {"personnes": 60, "cout": 15}}},
        {"id": "b", "entreprise": "B SA", "jours": {"2026-11-12": {"personnes": 5, "cout": 1}}}]}
    recharges = [{"client": "a", "quand": 1793750400.0, "conversations": 100, "prix": 120}]  # 2026-11-04 UTC
    v = vue(cat, abos, recharges, releve, date(2026, 11, 20))
    a, b = v["clients"]
    assert a["mois"]["debut"] == "2026-11-01" and a["consommees"] == 180  # le 31 octobre est d'un autre mois
    assert a["enveloppe"] == 300 and a["reste"] == 120 and not a["proche"]
    assert a["revenu"] == 410 and a["cout"] == 45 and a["marge"] == 365
    assert b["revenu"] == 0 and b["consommees"] == 5  # en essai : rien n'est encaissé
    t = v["totaux"]
    assert t["actif"] == 1 and t["essai"] == 1 and t["revenu"] == 410 and t["cout"] == 46  # l'essai coûte aussi
    assert t["marge"] == 364
    # Un abonnement qui commence le mois prochain n'encaisse rien ce mois-ci.
    futur = {"c": Abonnement(forfait="essentiel", statut="actif", debut="2026-12-01")}
    assert vue(cat, futur, [], releve, date(2026, 11, 20))["clients"][0]["revenu"] == 0
    # Proche : sous le seuil choisi.
    abos["a"] = Abonnement(forfait="essentiel", statut="actif", debut="2026-11-01", seuil_recharge=150)
    assert vue(cat, abos, recharges, releve, date(2026, 11, 20))["clients"][0]["proche"]
    # Pas la même devise : aucune marge inventée.
    assert vue(cat, abos, recharges, {**releve, "devise": "CHF"}, date(2026, 11, 20))["totaux"]["marge"] is None


@pytest.fixture
def atelier(tmp_path):
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db"}, porte=PorteAlertes()))
    nouveau_client(t)
    t.post("/atelier/clients/exemple/versions/1/activer", headers=MEGGA, json={"forcer": True})
    return t


def test_routes(atelier):
    t = atelier
    assert t.get("/atelier/forfaits", headers=MEGGA).json()["forfaits"] == []
    assert t.put("/atelier/forfaits", headers=MEGGA, json=CATALOGUE).status_code == 200
    abo = {"forfait": "essentiel", "statut": "actif", "debut": AUJOURDHUI}
    assert t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={**abo, "forfait": "autre"}).status_code == 422
    assert t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={**abo, "debut": "hier"}).status_code == 422
    assert t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json=abo).status_code == 200
    assert t.put("/atelier/forfaits", headers=MEGGA, json={**CATALOGUE, "forfaits": []}).status_code == 409  # encore pris
    assert t.post("/atelier/clients/exemple/recharges", headers=MEGGA, json={"conversations": 100, "prix": 120}).status_code == 201
    v = t.get("/atelier/abonnements", headers=MEGGA).json()
    c = v["clients"][0]
    assert v["releve_lisible"] and c["client"] == "exemple" and c["consommees"] == 4  # les personnes du jour
    assert c["enveloppe"] == 300 and c["revenu"] == 410 and c["recharges"]["nombre"] == 1
    assert t.delete("/atelier/clients/exemple/abonnement", headers=MEGGA).status_code == 200
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["clients"] == []


def test_megga_seulement(atelier):
    t, client_ = atelier, jeton_client(atelier)
    assert t.get("/atelier/abonnements", headers=client_).status_code == 403
    assert t.put("/atelier/forfaits", headers=client_, json=CATALOGUE).status_code == 403
    assert t.put("/atelier/clients/exemple/abonnement", headers=client_, json={}).status_code == 403
    assert t.put("/atelier/clients/inconnu/abonnement", headers=MEGGA, json={}).status_code == 404


PRO = {"id": "pro", "nom": "Pro", "prix_devises": {"USD": 790, "CHF": 800}, "conversations": 800, "remise_annuelle": 20,
       "recharge": {"conversations": 100, "prix_devises": {"CHF": 120}}}
EUROS = {"id": "euros", "nom": "En euros", "prix_devises": {"EUR": 10}, "conversations": 10}


def test_les_offres_et_la_demande_du_client(atelier):
    t, client_ = atelier, jeton_client(atelier)
    lire = lambda: t.get("/atelier/clients/exemple/offres", headers=client_)  # noqa: E731
    demander = lambda **c: t.put("/atelier/clients/exemple/demande-forfait", headers=client_, json=c)  # noqa: E731
    assert lire().json()["forfaits"] == [] and demander(forfait="pro", rythme="mensuel").status_code == 422
    assert t.put("/atelier/forfaits", headers=MEGGA, json={**CATALOGUE, "forfaits": [ESSENTIEL, PRO, EUROS]}).status_code == 200
    # Rien ne se montre avant que MEGGA l'ait voulu ; une console d'avant ne change pas ce choix.
    assert lire().json()["forfaits"] == [] and demander(forfait="pro", rythme="mensuel").status_code == 422
    catalogue = {**CATALOGUE, "forfaits": [ESSENTIEL, PRO, EUROS]}
    r = t.put("/atelier/forfaits", headers=MEGGA, json={**catalogue, "proposes": ["essentiel", "pro", "euros", "inconnu"]})
    assert r.json()["proposes"] == ["essentiel", "pro", "euros"]
    assert t.put("/atelier/forfaits", headers=MEGGA, json=catalogue).json()["proposes"] == ["essentiel", "pro", "euros"]
    assert t.put("/atelier/forfaits", headers=MEGGA, json={**catalogue, "proposes": "pro"}).status_code == 422
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["catalogue"]["proposes"] == ["essentiel", "pro", "euros"]
    # Sans abonnement : les forfaits qui ont un prix dans sa devise, sans repère de prix ni coût.
    o = lire().json()
    assert set(o) == {"devise", "actuel", "demande", "forfaits"} and o["devise"] == "USD" and o["actuel"] is None and o["demande"] is None
    assert [f["id"] for f in o["forfaits"]] == ["essentiel", "pro"]
    assert o["forfaits"][1] == {"id": "pro", "nom": "Pro", "conversations": 800, "prix": {"mensuel": 790, "annuel": 632}}
    for faux in ({"forfait": "euros", "rythme": "mensuel"}, {"forfait": "pro", "rythme": "jamais"}, {"forfait": "pro"},
                 {"forfait": ["pro"], "rythme": "mensuel"}, {"forfait": "pro", "rythme": "mensuel", "prix": 1}):
        assert demander(**faux).status_code == 422
    # Une demande ne change rien d'autre ; refaite, elle garde sa date ; une autre la remplace.
    d = demander(forfait="pro", rythme="annuel").json()["demande"]
    assert (d["forfait"], d["rythme"]) == ("pro", "annuel") and demander(forfait="pro", rythme="annuel").json()["demande"] == d
    v = t.get("/atelier/abonnements", headers=MEGGA).json()
    assert v["clients"] == [] and v["demandes"] == [{"client": "exemple", **{k: d[k] for k in ("forfait", "rythme", "quand")}}]
    demander(forfait="pro", rythme="mensuel")
    # Un autre forfait réglé la laisse ; celui qu'elle demande y répond, et elle ne revient pas ensuite.
    regler = lambda forfait: t.put("/atelier/clients/exemple/abonnement", headers=MEGGA,  # noqa: E731
                                   json={"forfait": forfait, "statut": "actif", "debut": AUJOURDHUI}).status_code
    assert regler("essentiel") == 200 and lire().json()["demande"]["forfait"] == "pro"
    assert demander(forfait="essentiel", rythme="mensuel").status_code == 409  # déjà le sien
    assert regler("pro") == 200 and lire().json()["demande"] is None
    assert regler("essentiel") == 200 and lire().json()["demande"] is None
    # Il la retire lui-même.
    demander(forfait="pro", rythme="mensuel")
    assert t.delete("/atelier/clients/exemple/demande-forfait", headers=client_).json()["demande"] is None
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["demandes"] == []
    # Un forfait qui n'est plus proposé, ou plus au catalogue : sa demande reste la sienne, avec son nom, et il peut la retirer.
    demander(forfait="pro", rythme="mensuel")
    t.put("/atelier/forfaits", headers=MEGGA, json={**catalogue, "proposes": ["essentiel"]})
    assert [f["id"] for f in lire().json()["forfaits"]] == ["essentiel"] and lire().json()["demande"]["nom"] == "Pro"
    t.put("/atelier/forfaits", headers=MEGGA, json={**CATALOGUE, "forfaits": [ESSENTIEL]})
    assert lire().json()["demande"]["nom"] == "pro"
    assert t.delete("/atelier/clients/exemple/demande-forfait", headers=client_).json()["demande"] is None


def test_la_demande_reste_a_son_entreprise(atelier):
    t, client_ = atelier, jeton_client(atelier)
    nouveau_client(t, id="autre", whatsapp={"numero_id": "100000000000009"})
    t.put("/atelier/forfaits", headers=MEGGA, json={**CATALOGUE, "forfaits": [ESSENTIEL, PRO], "proposes": ["essentiel", "pro"]})
    for appel in (t.get("/atelier/clients/autre/offres", headers=client_), t.delete("/atelier/clients/autre/demande-forfait", headers=client_),
                  t.put("/atelier/clients/autre/demande-forfait", headers=client_, json={"forfait": "pro", "rythme": "mensuel"})):
        assert appel.status_code == 404
    assert t.get("/atelier/clients/exemple/offres").status_code == 401


def test_sous_contrat_le_catalogue_ne_s_applique_pas(atelier):
    t, client_ = atelier, jeton_client(atelier)
    t.put("/atelier/forfaits", headers=MEGGA, json={**CATALOGUE, "forfaits": [ESSENTIEL, PRO], "proposes": ["essentiel", "pro"]})
    corps = {"forfait": "pro", "rythme": "mensuel"}
    assert t.put("/atelier/clients/exemple/demande-forfait", headers=client_, json=corps).status_code == 200
    r = t.put("/atelier/clients/exemple/contrat", headers=MEGGA, json={
        "contrat": {"prix_mensuel": 3500, "devise": "USD", "conversations": 4000}, "abonnement": {"statut": "actif", "debut": AUJOURDHUI}})
    assert r.status_code == 200, r.text
    assert t.get("/atelier/abonnements", headers=MEGGA).json()["demandes"] == []  # le contrat y a répondu
    assert t.get("/atelier/clients/exemple/offres", headers=client_).json()["forfaits"] == []
    assert t.put("/atelier/clients/exemple/demande-forfait", headers=client_, json=corps).status_code == 422
