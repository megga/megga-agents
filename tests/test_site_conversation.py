"""Le panneau d'Alix de la gestion du site (lot 1 du panneau, 18.12.2026) : POST et GET /site/conversation. Le compte de
la gestion se relie à sa personne par SITE_COMPTES ; le tour passe par repondre_api, rien ne part sur WhatsApp, et le
fil est celui de la conversation WhatsApp. Numéros d'essai seulement."""

import json
import time

import pytest
from fastapi.testclient import TestClient

from noyau import stockage
from noyau.app import creer
from noyau.roles import lire_comptes_du_site
from noyau.tour import Conversations
from test_app import FauxAgent, attendre
from test_lot7_4 import CLE_SITE, CONF_WA, GREG, SECRET, VISITEUR, FauxExp, Monde

CLE = {"authorization": f"Bearer {CLE_SITE}"}
COMPTES = {"julien-essai": GREG, "visiteur-essai": VISITEUR}


def serveur(tmp_path, comptes=json.dumps(COMPTES), reponse="Douze biens à Cologny."):
    url = f"sqlite:///{tmp_path}/a.db"
    m = Monde(f"sqlite:///{tmp_path}/fsp.db")
    agents = {n: FauxAgent(reponse) for n in ("gestionnaire", "partenaire", "visiteur")}
    exp = FauxExp()
    env = {"CLIENT_CONFIG": json.dumps(CONF_WA.model_dump(mode="json")), "DATABASE_URL": url, "META_APP_SECRET": SECRET,
           "INTERNE_TOKEN": "interne", "GESTIONNAIRES": json.dumps({GREG: "greg@agence.ch"}), "SITE_CLE": CLE_SITE}
    if comptes is not None:
        env["SITE_COMPTES"] = comptes
    app = creer(env, agent=FauxAgent("public"), agents=agents, expediteur=exp, attente=0.01, relations=m.relations)
    return app, agents, exp, url


def ecrire(t, corps, entetes=CLE):
    brut = corps if isinstance(corps, (bytes, str)) else json.dumps(corps, ensure_ascii=False)
    return t.post("/site/conversation", content=brut.encode() if isinstance(brut, str) else brut,
                  headers={**entetes, "content-type": "application/json"})


def test_le_reglage_des_comptes():
    assert lire_comptes_du_site(None) == {} and lire_comptes_du_site("") == {}
    assert lire_comptes_du_site(json.dumps({"julien-essai": "+41 79 000 00 01"})) == {"julien-essai": GREG}
    for mauvais in ("[]", "pas du json", json.dumps({"Julien Essai": GREG}), json.dumps({"julien-essai": 41790000001}),
                    json.dumps({"julien-essai": "+41"})):
        with pytest.raises(ValueError, match="SITE_COMPTES"):
            lire_comptes_du_site(mauvais)


def test_cle_refusee_401(tmp_path):
    app, agents, exp, _ = serveur(tmp_path)
    with TestClient(app) as t:
        assert ecrire(t, {"compte": "julien-essai", "texte": "Bonjour"}, {}).status_code == 401
        assert ecrire(t, {"compte": "julien-essai", "texte": "Bonjour"}, {"authorization": "Bearer " + "x" * 40}).status_code == 401
        assert t.get("/site/conversation?compte=julien-essai").status_code == 401
        assert t.get("/site/conversation?compte=julien-essai", headers={"authorization": "Bearer " + "x" * 40}).status_code == 401
    assert agents["gestionnaire"].appels == [] and exp.envois == []


def test_compte_inconnu_403(tmp_path):
    app, agents, _, _ = serveur(tmp_path)
    with TestClient(app) as t:
        r = ecrire(t, {"compte": "inconnu", "texte": "Bonjour"})
        assert r.status_code == 403 and r.json() == {"erreur": "compte refusé"}
        assert t.get("/site/conversation?compte=inconnu", headers=CLE).status_code == 403
        assert t.get("/site/conversation", headers=CLE).status_code == 400  # sans compte
        # Un numéro dans le compte n'est jamais pris pour une personne.
        assert ecrire(t, {"compte": GREG, "texte": "Bonjour"}).status_code == 403
        assert ecrire(t, {"compte": ["julien-essai"], "texte": "Bonjour"}).status_code == 400
        # Ni numéro ni autre champ dans le corps.
        assert ecrire(t, {"compte": "julien-essai", "texte": "Bonjour", "personne": GREG}).status_code == 400
    assert agents["gestionnaire"].appels == []


def test_compte_non_gestionnaire_403(tmp_path):
    app, agents, _, _ = serveur(tmp_path)
    with TestClient(app) as t:
        assert ecrire(t, {"compte": "visiteur-essai", "texte": "Bonjour"}).status_code == 403
        assert t.get("/site/conversation?compte=visiteur-essai", headers=CLE).status_code == 403
    assert all(a.appels == [] for a in agents.values())


def test_sans_reglage_ou_reglage_illisible_aucun_compte(tmp_path):
    for i, comptes in enumerate((None, "pas du json")):
        (tmp_path / str(i)).mkdir()
        app, _, _, _ = serveur(tmp_path / str(i), comptes=comptes)
        with TestClient(app) as t:  # l'agent démarre quand même
            assert t.get("/sante").status_code == 200
            assert ecrire(t, {"compte": "julien-essai", "texte": "Bonjour"}).status_code == 403


def test_tour_rendu(tmp_path):
    app, agents, exp, url = serveur(tmp_path)
    with TestClient(app) as t:
        r = ecrire(t, {"compte": "julien-essai", "texte": "  Combien de biens à Cologny ?  "})
        t.portal.call(attendre(app))
        assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
        j = r.json()
        assert j["reponse"] == "Douze biens à Cologny." and set(j) == {"reponse", "id", "quand"}
        # Le tour de la personne du réglage, par le gestionnaire ; rien ne part par l'expéditeur WhatsApp.
        assert agents["gestionnaire"].appels[0][:2] == ("Combien de biens à Cologny ?", GREG)
        assert exp.envois == []
        # Un message du panneau n'ouvre pas la fenêtre de 24 heures de WhatsApp.
        assert stockage.Contacts(url).dernier(GREG) is None
        # Le même fil que WhatsApp : la question, puis la réponse, sous l'identifiant rendu.
        fil = stockage.Fil(url).messages(GREG)
        assert [(m["sens"], m["genre"], m["texte"]) for m in fil] == [
            ("recu", "texte", "Combien de biens à Cologny ?"), ("envoye", "texte", "Douze biens à Cologny.")]
        assert fil[1]["quand"] == j["quand"]
        h = t.get("/site/conversation?compte=julien-essai", headers=CLE).json()
        assert h["suite"] is None
        assert [(m["de"], m["texte"]) for m in h["messages"]] == [("greg", "Combien de biens à Cologny ?"), ("alix", "Douze biens à Cologny.")]
        assert h["messages"][1]["id"] == j["id"] and h["messages"][1]["quand"] == j["quand"]


def test_tour_en_echec_503(tmp_path):
    app, agents, exp, _ = serveur(tmp_path)
    agents["gestionnaire"].erreur = RuntimeError("panne")
    with TestClient(app) as t:
        r = ecrire(t, {"compte": "julien-essai", "texte": "Bonjour"})
        t.portal.call(attendre(app))
    assert r.status_code == 503 and r.json()["reponse"] and exp.envois == []


def test_historique_pagine(tmp_path):
    app, _, _, url = serveur(tmp_path)
    fil = stockage.Fil(url)
    debut = time.time() - 10_000
    for i in range(35):
        fil.noter(GREG, "recu" if i % 2 == 0 else "envoye", "texte" if i % 3 else "vocal", f"message {i}", debut + i * 10)
    # Ce que le panneau ne montre pas : une fiche, un modèle Meta, un rappel, un média, un vocal sans transcription, un
    # autre numéro.
    for k, (sens, genre, texte) in enumerate((("envoye", "document", "villa.pdf"), ("envoye", "modele", "un message attend"),
                                              ("envoye", "rappel", "Appeler le notaire"), ("recu", "image", "[média 1]"),
                                              ("recu", "vocal", ""))):
        fil.noter(GREG, sens, genre, texte, debut + 5 + k * 50)
    fil.noter(VISITEUR, "recu", "texte", "Je cherche une villa", debut + 400)
    with TestClient(app) as t:
        r = t.get("/site/conversation?compte=julien-essai", headers=CLE)
        assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
        p1 = r.json()
        assert [m["texte"] for m in p1["messages"]] == [f"message {i}" for i in range(5, 35)]
        assert p1["messages"][0] == {"id": p1["messages"][0]["id"], "de": "alix", "texte": "message 5", "quand": debut + 50}
        assert {m["de"] for m in p1["messages"]} == {"greg", "alix"}
        assert p1["suite"] == debut + 50
        p2 = t.get(f"/site/conversation?compte=julien-essai&avant={p1['suite']}", headers=CLE).json()
        assert [m["texte"] for m in p2["messages"]] == [f"message {i}" for i in range(5)]
        assert [m["de"] for m in p2["messages"]] == ["greg", "alix", "greg", "alix", "greg"]
        assert p2["suite"] is None
        for mauvais in ("abc", "-1", "0", "nan", "inf"):
            assert t.get(f"/site/conversation?compte=julien-essai&avant={mauvais}", headers=CLE).status_code == 400, mauvais


def test_debit_429(tmp_path, monkeypatch):
    app, agents, exp, _ = serveur(tmp_path)
    monkeypatch.setattr(Conversations, "debit_libre", lambda self, personne, role: False)
    monkeypatch.setattr(Conversations, "debit_attente", lambda self, personne, role: 42)
    with TestClient(app) as t:
        r = ecrire(t, {"compte": "julien-essai", "texte": "Bonjour"})
    assert r.status_code == 429 and r.headers["retry-after"] == "42" and r.json()["attente"] == 42
    assert agents["gestionnaire"].appels == [] and exp.envois == []


def test_texte_4001_400_et_4000_passe(tmp_path):
    app, agents, _, _ = serveur(tmp_path)
    with TestClient(app) as t:
        for texte in ("", "   \n ", "a" * 4001, "😀" * 4001):
            assert ecrire(t, {"compte": "julien-essai", "texte": texte}).status_code == 400, len(texte)
        assert agents["gestionnaire"].appels == []
        for texte in ("a" * 4000, "😀" * 4000):  # en points de code, comme la gestion ; 16 000 octets en UTF-8
            assert ecrire(t, {"compte": "julien-essai", "texte": texte}).status_code == 200
            t.portal.call(attendre(app))
    assert len(agents["gestionnaire"].appels) == 2


def test_sans_cle_du_site_404(tmp_path):
    url = f"sqlite:///{tmp_path}/a.db"
    m = Monde(f"sqlite:///{tmp_path}/fsp.db")
    env = {"CLIENT_CONFIG": json.dumps(CONF_WA.model_dump(mode="json")), "DATABASE_URL": url, "META_APP_SECRET": SECRET,
           "INTERNE_TOKEN": "interne", "GESTIONNAIRES": json.dumps({GREG: "greg@agence.ch"}), "SITE_COMPTES": json.dumps(COMPTES)}
    app2 = creer(env, agent=FauxAgent("public"), agents={n: FauxAgent("x") for n in ("gestionnaire", "partenaire", "visiteur")},
                 expediteur=FauxExp(), attente=0.01, relations=m.relations)
    with TestClient(app2) as t:
        assert ecrire(t, {"compte": "julien-essai", "texte": "Bonjour"}).status_code == 404
        assert t.get("/site/conversation?compte=julien-essai", headers=CLE).status_code == 404
