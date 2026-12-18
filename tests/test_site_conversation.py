"""Le panneau d'Alix de la gestion du site (lot 1 du panneau, 18.12.2026) : POST et GET /site/conversation. Le compte de
la gestion arrive signé par elle (X-Gestion-Compte, clé SITE_PANNEAU_CLE) et se relie à sa personne par SITE_COMPTES ;
le tour passe par repondre_api, rien ne part sur WhatsApp, et le fil est celui de la conversation WhatsApp. Numéros et
clés d'essai seulement."""

import asyncio
import hashlib
import hmac
import json
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from noyau import panneau, stockage
from noyau.app import creer
from noyau.config import Gestion as ReglageGestion
from noyau.roles import lire_comptes_du_site
from noyau.tour import Conversations
from packs.immobilier.gestion import Gestion
from test_app import FauxAgent, attendre
from test_lot7_4 import CLE_SITE, CONF_WA, GREG, SECRET, VISITEUR, FauxExp, Monde

CLE = {"authorization": f"Bearer {CLE_SITE}"}
CLE_PANNEAU = "p" * 40
COMPTES = {"julien-essai": GREG, "visiteur-essai": VISITEUR}


def signe(compte="julien-essai", methode="GET", texte=None, exp=None, cle=CLE_PANNEAU) -> dict:
    """L'en-tête X-Gestion-Compte comme la gestion le fabrique (gestion/alix.mjs, compteSigne), avec la clé du site."""
    exp = int(time.time()) + 120 if exp is None else exp
    empreinte = "" if texte is None else hashlib.sha256(texte.encode()).hexdigest()
    signature = hmac.new(cle.encode(), f"v1\n{compte}\n{exp}\n{methode}\n{empreinte}".encode(), hashlib.sha256).hexdigest()
    return {**CLE, "x-gestion-compte": f"v1:{compte}:{exp}:{signature}"}


def lire(t, requete="", compte="julien-essai", **autres):
    return t.get(f"/site/conversation{requete}", headers=signe(compte, "GET", **autres))


def serveur(tmp_path, comptes=json.dumps(COMPTES), reponse="Douze biens à Cologny.", cle_panneau=CLE_PANNEAU, rappels=False):
    url = f"sqlite:///{tmp_path}/a.db"
    m = Monde(f"sqlite:///{tmp_path}/fsp.db")
    agents = {n: FauxAgent(reponse) for n in ("gestionnaire", "partenaire", "visiteur")}
    exp = FauxExp()
    env = {"CLIENT_CONFIG": json.dumps(CONF_WA.model_dump(mode="json")), "DATABASE_URL": url, "META_APP_SECRET": SECRET,
           "INTERNE_TOKEN": "interne", "GESTIONNAIRES": json.dumps({GREG: "greg@agence.ch"}), "SITE_CLE": CLE_SITE}
    if comptes is not None:
        env["SITE_COMPTES"] = comptes
    if cle_panneau is not None:
        env["SITE_PANNEAU_CLE"] = cle_panneau
    autres = {"rappels": stockage.Rappels(url)} if rappels else {}
    app = creer(env, agent=FauxAgent("public"), agents=agents, expediteur=exp, attente=0.01, relations=m.relations, **autres)
    return app, agents, exp, url


def ecrire(t, corps, entetes=None, compte="julien-essai"):
    """Un POST ; sans en-têtes donnés, la clé du site et le compte signé pour le texte du corps."""
    if entetes is None:
        texte = corps.get("texte") if isinstance(corps, dict) else None
        entetes = signe(compte, "POST", texte if isinstance(texte, str) else "")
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
        # Le compte signé ne remplace pas la clé du site.
        sans_cle = {"x-gestion-compte": signe(methode="POST", texte="Bonjour")["x-gestion-compte"]}
        assert ecrire(t, {"texte": "Bonjour"}, sans_cle).status_code == 401
        assert ecrire(t, {"texte": "Bonjour"}, {**sans_cle, "authorization": "Bearer " + "x" * 40}).status_code == 401
        assert t.get("/site/conversation", headers={"x-gestion-compte": signe()["x-gestion-compte"]}).status_code == 401
        assert t.get("/site/conversation", headers={**signe(), "authorization": "Bearer " + "x" * 40}).status_code == 401
    assert agents["gestionnaire"].appels == [] and exp.envois == []


def test_compte_inconnu_403(tmp_path):
    app, agents, _, _ = serveur(tmp_path)
    with TestClient(app) as t:
        r = ecrire(t, {"texte": "Bonjour"}, compte="inconnu")
        assert r.status_code == 403 and r.json() == {"erreur": "compte refusé"}
        assert lire(t, compte="inconnu").status_code == 403
        # Un numéro n'a pas la forme d'un compte : l'en-tête est mal formé, jamais pris pour une personne.
        assert ecrire(t, {"texte": "Bonjour"}, compte=GREG).status_code == 403
        # Le compte ne passe plus dans le corps, ni rien d'autre que le texte.
        assert ecrire(t, {"compte": "julien-essai", "texte": "Bonjour"}).status_code == 400
        assert ecrire(t, {"texte": "Bonjour", "personne": GREG}).status_code == 400
    assert agents["gestionnaire"].appels == []


def test_compte_non_gestionnaire_403(tmp_path):
    app, agents, _, _ = serveur(tmp_path)
    with TestClient(app) as t:
        assert ecrire(t, {"texte": "Bonjour"}, compte="visiteur-essai").status_code == 403
        assert lire(t, compte="visiteur-essai").status_code == 403
    assert all(a.appels == [] for a in agents.values())


def test_sans_reglage_ou_reglage_illisible_aucun_compte(tmp_path):
    for i, comptes in enumerate((None, "pas du json")):
        (tmp_path / str(i)).mkdir()
        app, _, _, _ = serveur(tmp_path / str(i), comptes=comptes)
        with TestClient(app) as t:  # l'agent démarre quand même
            assert t.get("/sante").status_code == 200
            assert ecrire(t, {"texte": "Bonjour"}).status_code == 403


def test_tour_rendu(tmp_path):
    app, agents, exp, url = serveur(tmp_path)
    with TestClient(app) as t:
        r = ecrire(t, {"texte": "  Combien de biens à Cologny ?  "})
        t.portal.call(attendre(app))
        assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
        j = r.json()
        assert j["reponse"] == "Douze biens à Cologny." and set(j) == {"reponse", "id", "quand", "cartes"}
        assert j["cartes"] == []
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
        h = lire(t).json()
        assert h["suite"] is None
        assert [(m["de"], m["texte"]) for m in h["messages"]] == [("greg", "Combien de biens à Cologny ?"), ("alix", "Douze biens à Cologny.")]
        assert h["messages"][1]["id"] == j["id"] and h["messages"][1]["quand"] == j["quand"]


TOUR = "0123456789abcdef0123456789abcdef"


class AgentQuiLitLaGestion(FauxAgent):
    """Un tour dont les outils appellent la gestion : une vraie Gestion, sur un transport simulé."""

    def __init__(self, reponse):
        super().__init__(reponse)
        self.recues: list[httpx.Request] = []
        self.gestion = Gestion(ReglageGestion(url="https://gestion.essai.test"), "cle-essai",
                               transport=httpx.MockTransport(self._repondre))

    def _repondre(self, requete):
        self.recues.append(requete)
        return httpx.Response(200, json={"ok": True})

    async def arun(self, texte, user_id=None, session_id=None, metadata=None):
        await self.gestion.appel("compte-essai", "GET", "/annonces/villa-a")
        await asyncio.to_thread(asyncio.run, self.gestion.appel("compte-essai", "PUT", "/annonces/villa-a/visibilite",
                                                                corps={"masquee": True}))
        panneau.noter_chemin("/clients/recherches/r1")
        await self.gestion.appel("compte-essai", "GET", "/resume")
        return await super().arun(texte, user_id, session_id, metadata)


def test_tour_hors_forme_400(tmp_path):
    app, agents, _, _ = serveur(tmp_path)
    with TestClient(app) as t:
        for tour in ("", "0123", TOUR.upper(), TOUR + "0", TOUR[:-1] + "g", 12, None, [TOUR], " " + TOUR[1:]):
            r = ecrire(t, {"texte": "Bonjour", "tour": tour})
            assert r.status_code == 400 and r.json() == {"erreur": "tour : 32 caractères hexadécimaux"}, tour
    assert agents["gestionnaire"].appels == []


def test_champ_inconnu_400(tmp_path):
    app, agents, _, _ = serveur(tmp_path)
    with TestClient(app) as t:
        for corps in ({"texte": "Bonjour", "tour": TOUR, "cartes": []}, {"texte": "Bonjour", "compte": "julien-essai"},
                      {"tour": TOUR}):
            assert ecrire(t, corps).status_code == 400, corps
    assert agents["gestionnaire"].appels == []


def test_cartes_rendues(tmp_path):
    app, agents, exp, _ = serveur(tmp_path)
    agent = agents["gestionnaire"] = AgentQuiLitLaGestion("Le bien est masqué.")
    app.state.conversations.agents["gestionnaire"] = agent
    with TestClient(app) as t:
        r = ecrire(t, {"texte": "Masque la villa A", "tour": TOUR})
        t.portal.call(attendre(app))
    assert r.status_code == 200, r.text
    assert r.json()["cartes"] == [{"genre": "bien", "ref": "villa-a"}, {"genre": "client", "ref": "r1"}]
    assert [q.headers.get("x-alix-tour") for q in agent.recues] == [TOUR, TOUR, TOUR]
    assert exp.envois == []


def test_sans_tour_cartes_vides(tmp_path):
    app, agents, _, _ = serveur(tmp_path)
    agent = agents["gestionnaire"] = AgentQuiLitLaGestion("Le bien est masqué.")
    app.state.conversations.agents["gestionnaire"] = agent
    with TestClient(app) as t:
        r = ecrire(t, {"texte": "Masque la villa A"})
        t.portal.call(attendre(app))
    assert r.status_code == 200 and r.json()["cartes"] == []
    # Sans tour, la requête à la gestion est celle d'avant le panneau.
    assert len(agent.recues) == 3 and all("x-alix-tour" not in q.headers for q in agent.recues)


def test_tour_en_echec_503(tmp_path):
    app, agents, exp, _ = serveur(tmp_path)
    agents["gestionnaire"].erreur = RuntimeError("panne")
    with TestClient(app) as t:
        r = ecrire(t, {"texte": "Bonjour"})
        t.portal.call(attendre(app))
    assert r.status_code == 503 and r.json()["reponse"] and exp.envois == []


def test_historique_pagine(tmp_path):
    app, _, _, url = serveur(tmp_path)
    fil = stockage.Fil(url)
    debut = time.time() - 10_000
    for i in range(35):
        fil.noter(GREG, "recu" if i % 2 == 0 else "envoye", "texte" if i % 3 else "vocal", f"message {i}", debut + i * 10)
    # Ce que le panneau ne montre pas : une fiche, un modèle Meta, une liste, un média, un vocal sans transcription, un
    # autre numéro.
    for k, (sens, genre, texte) in enumerate((("envoye", "document", "villa.pdf"), ("envoye", "modele", "un message attend"),
                                              ("envoye", "liste", "Villa A | Villa B"), ("recu", "image", "[média 1]"),
                                              ("recu", "vocal", ""))):
        fil.noter(GREG, sens, genre, texte, debut + 5 + k * 50)
    fil.noter(VISITEUR, "recu", "texte", "Je cherche une villa", debut + 400)
    with TestClient(app) as t:
        r = lire(t)
        assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
        p1 = r.json()
        assert [m["texte"] for m in p1["messages"]] == [f"message {i}" for i in range(5, 35)]
        assert p1["messages"][0] == {"id": p1["messages"][0]["id"], "de": "alix", "texte": "message 5", "quand": debut + 50}
        assert {m["de"] for m in p1["messages"]} == {"greg", "alix"}
        assert p1["suite"] == debut + 50
        p2 = lire(t, f"?avant={p1['suite']}").json()
        assert [m["texte"] for m in p2["messages"]] == [f"message {i}" for i in range(5)]
        assert [m["de"] for m in p2["messages"]] == ["greg", "alix", "greg", "alix", "greg"]
        assert p2["suite"] is None
        for mauvais in ("abc", "-1", "0", "nan", "inf"):
            assert lire(t, f"?avant={mauvais}").status_code == 400, mauvais


def test_debit_429(tmp_path, monkeypatch):
    app, agents, exp, _ = serveur(tmp_path)
    monkeypatch.setattr(Conversations, "debit_libre", lambda self, personne, role: False)
    monkeypatch.setattr(Conversations, "debit_attente", lambda self, personne, role: 42)
    with TestClient(app) as t:
        r = ecrire(t, {"texte": "Bonjour"})
    assert r.status_code == 429 and r.headers["retry-after"] == "42" and r.json()["attente"] == 42
    assert agents["gestionnaire"].appels == [] and exp.envois == []


def test_texte_4001_400_et_4000_passe(tmp_path):
    app, agents, _, _ = serveur(tmp_path)
    with TestClient(app) as t:
        for texte in ("", "   \n ", "a" * 4001, "😀" * 4001):
            assert ecrire(t, {"texte": texte}).status_code == 400, len(texte)
        assert agents["gestionnaire"].appels == []
        for texte in ("a" * 4000, "😀" * 4000):  # en points de code, comme la gestion ; 16 000 octets en UTF-8
            assert ecrire(t, {"texte": texte}).status_code == 200
            t.portal.call(attendre(app))
    assert len(agents["gestionnaire"].appels) == 2


def test_sans_cle_du_site_404(tmp_path):
    url = f"sqlite:///{tmp_path}/a.db"
    m = Monde(f"sqlite:///{tmp_path}/fsp.db")
    env = {"CLIENT_CONFIG": json.dumps(CONF_WA.model_dump(mode="json")), "DATABASE_URL": url, "META_APP_SECRET": SECRET,
           "INTERNE_TOKEN": "interne", "GESTIONNAIRES": json.dumps({GREG: "greg@agence.ch"}), "SITE_COMPTES": json.dumps(COMPTES),
           "SITE_PANNEAU_CLE": CLE_PANNEAU}
    app2 = creer(env, agent=FauxAgent("public"), agents={n: FauxAgent("x") for n in ("gestionnaire", "partenaire", "visiteur")},
                 expediteur=FauxExp(), attente=0.01, relations=m.relations)
    with TestClient(app2) as t:
        assert ecrire(t, {"texte": "Bonjour"}).status_code == 404
        assert lire(t).status_code == 404


def test_compte_signe(tmp_path):
    """Le compte ne se croit que signé par la gestion, pour cette méthode, ce texte et maintenant ; un seul refus."""
    app, agents, exp, _ = serveur(tmp_path)
    maintenant = int(time.time())
    with TestClient(app) as t:
        # La clé du site seule, sans en-tête : ce que détient un site public. Ni POST ni GET.
        assert ecrire(t, {"texte": "Bonjour"}, CLE).status_code == 403
        assert t.get("/site/conversation", headers=CLE).status_code == 403
        # Le compte dans l'adresse, comme avant : ignoré.
        assert t.get("/site/conversation?compte=julien-essai", headers=CLE).status_code == 403
        # La signature d'un autre compte, rejouée pour celui-ci.
        autre = signe("visiteur-essai")["x-gestion-compte"].split(":")
        assert t.get("/site/conversation", headers={**CLE, "x-gestion-compte": ":".join([autre[0], "julien-essai", *autre[2:]])}).status_code == 403
        # Signée avec la clé du site, ou une autre.
        assert lire(t, cle=CLE_SITE).status_code == 403
        assert lire(t, cle="q" * 40).status_code == 403
        # Échue, ou trop loin dans le futur ; juste dans la limite, elle passe.
        assert lire(t, exp=maintenant - 2).status_code == 403
        assert lire(t, exp=maintenant + 400).status_code == 403
        assert lire(t, exp=maintenant + 290).status_code == 200
        # Une échéance changée sans resigner.
        bon = signe()["x-gestion-compte"].split(":")
        assert t.get("/site/conversation", headers={**CLE, "x-gestion-compte": ":".join([bon[0], bon[1], str(int(bon[2]) + 1), bon[3]])}).status_code == 403
        # Un POST dont le texte n'est pas celui qui a été signé.
        assert ecrire(t, {"texte": "Bonjour"}, signe(methode="POST", texte="Bonsoir")).status_code == 403
        # Un GET signé, rejoué en POST ; un POST signé, rejoué en GET.
        assert ecrire(t, {"texte": "Bonjour"}, signe(methode="GET")).status_code == 403
        assert t.get("/site/conversation", headers=signe(methode="POST", texte="Bonjour")).status_code == 403
        # Mal formé : version, majuscules, signature courte, deux-points en trop.
        for mauvais in ("v2:julien-essai:{e}:{s}", "v1:Julien-essai:{e}:{s}", "v1:julien-essai:{e}:{s}"[:-3] + "abc", "v1:julien-essai:{e}:{s}:x",
                        "v1:julien-essai:0{e}:{s}", "v1:julien-essai:{e}:{S}"):
            valeur = mauvais.format(e=bon[2], s=bon[3], S=bon[3].upper())
            r = t.get("/site/conversation", headers={**CLE, "x-gestion-compte": valeur})
            assert r.status_code == 403 and r.json() == {"erreur": "compte refusé"}, valeur
        # Le bon en-tête passe, et les refus ne disent jamais lequel.
        assert lire(t).status_code == 200
    assert all(a.appels == [] for a in agents.values()) and exp.envois == []


def test_cle_du_panneau_absente_courte_ou_cle_du_site_ferme(tmp_path):
    for i, cle in enumerate((None, "", "p" * 31, CLE_SITE)):
        (tmp_path / str(i)).mkdir()
        app, agents, _, _ = serveur(tmp_path / str(i), cle_panneau=cle)
        with TestClient(app) as t:  # l'agent démarre quand même
            assert t.get("/sante").status_code == 200
            # Même signé avec la clé posée (ou la clé du site), le panneau refuse.
            signee = cle or CLE_PANNEAU
            assert ecrire(t, {"texte": "Bonjour"}, signe(methode="POST", texte="Bonjour", cle=signee)).status_code == 403, cle
            assert lire(t, cle=signee).status_code == 403, cle
        assert agents["gestionnaire"].appels == []


# Lot 3 du panneau : la trace d'une action (POST /site/conversation/trace) et les rappels de la personne (GET /site/rappels).

def tracer(t, corps, compte="julien-essai", entetes=None):
    """Un POST de trace ; sans en-têtes donnés, la clé du site et le compte signé pour le texte du corps."""
    if entetes is None:
        texte = corps.get("texte") if isinstance(corps, dict) else None
        entetes = signe(compte, "POST", texte if isinstance(texte, str) else "")
    return t.post("/site/conversation/trace", content=json.dumps(corps, ensure_ascii=False).encode(),
                  headers={**entetes, "content-type": "application/json"})


def test_trace_ajoutee_au_fil(tmp_path):
    app, agents, exp, url = serveur(tmp_path)
    with TestClient(app) as t:
        r = tracer(t, {"texte": "  Villa A masquée.  "})
        assert r.status_code == 200, r.text
        assert r.headers["cache-control"] == "no-store"
        j = r.json()
        assert set(j) == {"id", "quand"} and isinstance(j["id"], str) and isinstance(j["quand"], float)
        # Rendue par le fil du panneau, comme un message d'Alix, sous l'identifiant rendu.
        h = lire(t).json()
        assert h["messages"] == [{"id": j["id"], "de": "alix", "texte": "Villa A masquée.", "quand": j["quand"]}]
        t.portal.call(attendre(app))
    # Ni tour d'agent, ni envoi WhatsApp, ni fenêtre de 24 heures ouverte.
    assert all(a.appels == [] for a in agents.values()) and exp.envois == []
    assert stockage.Contacts(url).dernier(GREG) is None
    assert [(m["sens"], m["genre"]) for m in stockage.Fil(url).messages(GREG)] == [("envoye", "texte")]


def test_trace_compte_refuse_403(tmp_path):
    app, agents, exp, url = serveur(tmp_path)
    with TestClient(app) as t:
        for compte in ("inconnu", "visiteur-essai"):
            r = tracer(t, {"texte": "Villa A masquée."}, compte=compte)
            assert r.status_code == 403 and r.json() == {"erreur": "compte refusé"}, compte
        # Signée pour un autre texte, ou pour un GET ; la clé du site seule.
        assert tracer(t, {"texte": "Villa A masquée."}, entetes=signe(methode="POST", texte="Villa B")).status_code == 403
        assert tracer(t, {"texte": "Villa A masquée."}, entetes=signe(methode="GET")).status_code == 403
        assert tracer(t, {"texte": "Villa A masquée."}, entetes=CLE).status_code == 403
        assert tracer(t, {"texte": "Villa A masquée."}, entetes={**signe(methode="POST", texte="Villa A masquée."),
                                                              "authorization": "Bearer " + "x" * 40}).status_code == 401
        t.portal.call(attendre(app))
    assert stockage.Fil(url).messages(GREG) == [] and exp.envois == []


def test_trace_texte_501_400(tmp_path):
    app, _, _, url = serveur(tmp_path)
    with TestClient(app) as t:
        for texte in ("", "   ", "a" * 501, "😀" * 501, 12, None):
            r = tracer(t, {"texte": texte})
            assert r.status_code == 400 and r.json() == {"erreur": "texte : de 1 à 500 caractères"}, texte
        assert tracer(t, {"texte": "a" * 500}).status_code == 200
        assert tracer(t, {"texte": "😀" * 500}).status_code == 200
        t.portal.call(attendre(app))
    assert len(stockage.Fil(url).messages(GREG)) == 2


def test_trace_champ_inconnu_400(tmp_path):
    app, _, _, url = serveur(tmp_path)
    with TestClient(app) as t:
        for corps in ({"texte": "Villa A masquée.", "tour": TOUR}, {"texte": "Villa A masquée.", "personne": GREG},
                      {"texte": "Villa A masquée.", "sens": "recu"}, {}):
            r = tracer(t, corps)
            assert r.status_code == 400, corps
        t.portal.call(attendre(app))
    assert stockage.Fil(url).messages(GREG) == []


def test_trace_debit_429(tmp_path, monkeypatch):
    app, _, _, url = serveur(tmp_path)
    monkeypatch.setattr(Conversations, "debit_libre", lambda self, personne, role: False)
    monkeypatch.setattr(Conversations, "debit_attente", lambda self, personne, role: 42)
    with TestClient(app) as t:
        r = tracer(t, {"texte": "Villa A masquée."})
        assert r.status_code == 429 and r.headers["retry-after"] == "42" and r.json()["attente"] == 42
    assert stockage.Fil(url).messages(GREG) == []


def test_rappel_envoye_dans_le_fil_du_panneau(tmp_path):
    app, _, _, url = serveur(tmp_path)
    fil = stockage.Fil(url)
    debut = time.time() - 1000
    fil.noter(GREG, "recu", "texte", "Rappelle-moi d'appeler le notaire", debut)
    fil.noter(GREG, "envoye", "rappel", "Rappel : appeler le notaire.", debut + 10)
    fil.noter(GREG, "envoye", "modele", "un message attend", debut + 20)
    with TestClient(app) as t:
        h = lire(t).json()
    assert [(m["de"], m["texte"]) for m in h["messages"]] == [
        ("greg", "Rappelle-moi d'appeler le notaire"), ("alix", "Rappel : appeler le notaire.")]


def lire_rappels(t, compte="julien-essai", **autres):
    return t.get("/site/rappels", headers=signe(compte, "GET", **autres))


def test_rappels_de_la_personne(tmp_path):
    app, _, _, url = serveur(tmp_path, rappels=True)
    rappels = stockage.Rappels(url)
    maintenant = time.time()
    jour = 86_400
    attente = rappels.ajouter(GREG, maintenant + jour, "Appeler le notaire")
    envoye = rappels.ajouter(GREG, maintenant - 2 * jour, "Relancer M. Durand")
    rappels.marquer(envoye, "envoye")
    differe = rappels.ajouter(GREG, maintenant - 3600, "Visite de la villa A")
    rappels.marquer(differe, "differe")
    ancien = rappels.ajouter(GREG, maintenant - 8 * jour, "Signer le mandat")
    rappels.marquer(ancien, "envoye")
    annule = rappels.ajouter(GREG, maintenant + 2 * jour, "Rendez-vous annulé")
    rappels.annuler(GREG, annule)
    rappels.ajouter(VISITEUR, maintenant + jour, "Rappel d'un visiteur")
    with TestClient(app) as t:
        r = lire_rappels(t)
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    assert r.json() == {"rappels": [
        {"id": attente, "texte": "Appeler le notaire", "quand": maintenant + jour, "etat": "attente"},
        {"id": differe, "texte": "Visite de la villa A", "quand": maintenant - 3600, "etat": "differe"},
        {"id": envoye, "texte": "Relancer M. Durand", "quand": maintenant - 2 * jour, "etat": "envoye"}],
        "heure": CONF_WA.rappels.heure}


def test_rappels_rendent_l_heure_du_client(tmp_path):
    """L'heure d'un rappel sans heure dite (rappels.heure) : la gestion y reporte « Plus tard » d'une ligne d'« À traiter »."""
    app, _, _, _ = serveur(tmp_path, rappels=True)
    app.state.conversations.conf = app.state.conversations.conf.model_copy(
        update={"rappels": app.state.conversations.conf.rappels.model_copy(update={"heure": "09:00"})})
    with TestClient(app) as t:
        assert lire_rappels(t).json()["heure"] == "09:00"


def test_rappels_au_plus_50(tmp_path):
    app, _, _, url = serveur(tmp_path, rappels=True)
    rappels = stockage.Rappels(url)
    maintenant = time.time()
    for i in range(55):
        rappels.ajouter(GREG, maintenant + i * 60, f"rappel {i}")
    with TestClient(app) as t:
        liste = lire_rappels(t).json()["rappels"]
    assert [x["texte"] for x in liste] == [f"rappel {i}" for i in range(54, 4, -1)]


def test_rappels_403(tmp_path):
    app, _, _, url = serveur(tmp_path, rappels=True)
    stockage.Rappels(url).ajouter(GREG, time.time() + 3600, "Appeler le notaire")
    with TestClient(app) as t:
        for compte in ("inconnu", "visiteur-essai"):
            r = lire_rappels(t, compte=compte)
            assert r.status_code == 403 and r.json() == {"erreur": "compte refusé"}, compte
        assert t.get("/site/rappels", headers=CLE).status_code == 403
        assert t.get("/site/rappels", headers=signe(methode="POST", texte="")).status_code == 403
        assert t.get("/site/rappels", headers={**signe(), "authorization": "Bearer " + "x" * 40}).status_code == 401
        assert t.post("/site/rappels", headers=signe(methode="POST", texte="")).status_code == 405
