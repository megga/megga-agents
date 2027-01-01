"""Lot 6.6 : l'entrée par API. Un logiciel parle à l'agent d'un client et reçoit sa réponse, sans WhatsApp."""

import asyncio
import contextlib
import hashlib
import json
import os
import threading
import time
from dataclasses import dataclass

import httpx
import pytest
from agno.metrics import MessageMetrics
from fastapi.testclient import TestClient
from sqlalchemy import inspect

from atelier import regles, routes_cles
from atelier.app import creer as creer_atelier
from atelier.porte import ATTENTE_CLES, Porte, PorteErreur
from noyau import api, cles, config as configuration, garde, pilotage, stockage, suivi
from noyau import app as module_app
from noyau import tour as module_tour
from noyau.agent import construire
from noyau.app import creer
from noyau.garde import Debit, Plafond
from noyau.rappels import outils as outils_rappels
from noyau.whatsapp import Entrant
from test_app import FauxAgent, FauxExpediteur, attendre
from test_lot5 import ADMIN, MEGGA, FaussePorte, FauxModele, conf_exemple, jeton_client, nouveau_client
from test_suivi import ModeleCompte

CONF = configuration.lire("clients/exemple.yaml").model_dump(mode="json")
SANS_WHATSAPP = {k: v for k, v in CONF.items() if k != "whatsapp"}


def agent_api(base_url, conf=None, agent=None, **options):
    """L'agent d'un client, sur une vraie base ; rend (client HTTP, agent, expéditeur, base)."""
    agent = agent or FauxAgent("Bonjour, je suis Alix.")
    exp = FauxExpediteur()
    app = creer({"CLIENT_CONFIG": json.dumps(conf or SANS_WHATSAPP), "DATABASE_URL": base_url, "INTERNE_TOKEN": "interne"},
                agent=agent, expediteur=exp, attente=0.01, **options)
    return TestClient(app), agent, exp, app


def nouvelle_cle(url, logiciel="dossier", par_minute=30, **reglages):
    ident, cle, empreinte = api.nouvelle_cle()
    assert stockage.ClesApi(url).ajouter(ident, logiciel, empreinte, par_minute, **reglages)
    return ident, {"authorization": f"Bearer {cle}"}


@pytest.fixture
def sqlite(tmp_path):
    return f"sqlite:///{tmp_path}/client.db"


# La configuration : WhatsApp facultatif


def test_configuration_sans_whatsapp():
    conf = configuration.lire(SANS_WHATSAPP)
    assert conf.whatsapp is None
    # Un ordre de pilotage n'en dit rien ; avec un numéro, l'ordre reste lisible par l'image précédente.
    assert "whatsapp" not in pilotage.config_a_envoyer(conf)
    avec = pilotage.config_a_envoyer(configuration.lire(CONF))
    assert avec["whatsapp"] == {"numero_id": CONF["whatsapp"]["numero_id"]} and "api" not in json.dumps(avec)


def test_sans_whatsapp_le_webhook_n_existe_pas(sqlite):
    t, *_ = agent_api(sqlite)
    assert t.post("/whatsapp", content=b"{}").status_code == 404
    assert t.get("/whatsapp", params={"hub.mode": "subscribe"}).status_code == 404
    assert t.get("/sante").json()["ok"] is True


# La route


def test_un_message_et_sa_reponse(sqlite):
    t, agent, exp, app = agent_api(sqlite, agent=FauxAgent("Bonjour \u2014 **bienvenue**, ma clé sk-abcdefghijklmnopqrstuvwxyz"))
    _, entete = nouvelle_cle(sqlite)
    r = t.post("/api/messages", headers=entete, json={"personne": "patient-42", "texte": " Bonjour "})
    assert r.status_code == 200, r.text
    # Les mêmes garde-fous que sur WhatsApp : ni tiret long ni secret
    assert r.json() == {"reponse": "Bonjour, *bienvenue*, ma clé [masqué]"}
    # Le même tour : mémoire et session propres à cette personne de ce logiciel, rien sur WhatsApp
    assert agent.appels == [("Bonjour", "api:dossier:patient-42", "api:dossier:patient-42")]
    assert exp.envois == [] and exp.autres == []
    asyncio.run(attendre(app)())
    fil = stockage.Fil(sqlite).messages("api:dossier:patient-42")
    assert [(m["sens"], m["texte"]) for m in fil] == [("recu", "Bonjour"), ("envoye", "Bonjour, *bienvenue*, ma clé [masqué]")]
    assert stockage.Contacts(sqlite).dernier("api:dossier:patient-42") is not None


def test_deux_logiciels_ne_melent_pas_leurs_gens(sqlite):
    t, agent, *_ = agent_api(sqlite)
    _, dossier = nouvelle_cle(sqlite, "dossier")
    _, site = nouvelle_cle(sqlite, "site")
    for entete in (dossier, site):
        assert t.post("/api/messages", headers=entete, json={"personne": "p1", "texte": "x"}).status_code == 200
    assert [a[1] for a in agent.appels] == ["api:dossier:p1", "api:site:p1"]


@pytest.mark.parametrize("personne", ["+41791234567", "41791234567", "079.123.45.67", "079-123-45-67", "42", "", "a" * 41,
                                      "jean dupont", "jean@exemple.ch", "api:x", None, 42])
def test_jamais_un_numero_de_telephone(sqlite, personne):
    t, agent, *_ = agent_api(sqlite)
    _, entete = nouvelle_cle(sqlite)
    r = t.post("/api/messages", headers=entete, json={"personne": personne, "texte": "Bonjour"})
    assert r.status_code == 400 and "personne" in r.json()["erreur"]
    assert agent.appels == []


def test_les_refus(sqlite):
    t, agent, *_ = agent_api(sqlite)
    ident, entete = nouvelle_cle(sqlite)
    bon = {"personne": "p1", "texte": "Bonjour"}
    assert t.post("/api/messages", json=bon).status_code == 401
    assert t.post("/api/messages", headers={"authorization": "Bearer mga_" + "x" * 43}, json=bon).status_code == 401
    assert t.post("/api/messages", headers={"authorization": "Bearer interne"}, json=bon).status_code == 401
    assert t.post("/api/messages", headers=entete, content=b"pas du json").status_code == 400
    assert t.post("/api/messages", headers=entete, json=["p1", "x"]).status_code == 400
    assert t.post("/api/messages", headers=entete, json={**bon, "autre": 1}).status_code == 400
    assert t.post("/api/messages", headers=entete, json={"personne": "p1", "texte": "  "}).status_code == 400
    assert t.post("/api/messages", headers=entete, json={"personne": "p1", "texte": "x" * 4001}).status_code == 400
    assert t.post("/api/messages", headers=entete, content=b" " * (17 * 1024)).status_code == 413
    assert agent.appels == []
    # Une clé retirée ne sert plus, tout de suite
    assert t.post("/api/messages", headers=entete, json=bon).status_code == 200
    stockage.ClesApi(sqlite).retirer(ident)
    assert t.post("/api/messages", headers=entete, json=bon).status_code == 401


def test_un_json_trop_imbrique_est_refuse(sqlite, tmp_path):
    from test_lot7_4 import CLE_SITE, Monde, serveur

    t, agent, *_ = agent_api(sqlite)
    _, entete = nouvelle_cle(sqlite)
    imbrique = b"[" * api.CORPS_MAX  # autant de niveaux que le corps le plus gros accepté
    with pytest.raises(RecursionError):  # plus que le lecteur de Python n'en descend
        json.loads(imbrique)
    r = t.post("/api/messages", headers=entete, content=imbrique)
    assert r.status_code == 400 and r.json() == {"erreur": "corps : du JSON"}
    assert agent.appels == []
    app, *_ = serveur(tmp_path, relations=Monde(f"sqlite:///{tmp_path}/fsp.db").relations)
    r = TestClient(app).post("/site/demande", headers={"authorization": f"Bearer {CLE_SITE}"}, content=imbrique)
    assert r.status_code == 400 and r.json() == {"erreur": "corps : du JSON"}


def test_un_demi_caractere_se_lit_comme_un_caractere_inconnu(sqlite):
    """La moitié d'un emoji, seule : du JSON valide, pas de l'UTF-8."""
    t, agent, _, app = agent_api(sqlite)
    _, entete = nouvelle_cle(sqlite)
    for recu, lu in ((rb"Merci \ud83d !", "Merci \ufffd !"), (rb"Merci \ud83d\ude42", "Merci \U0001f642")):
        agent.appels.clear()
        r = t.post("/api/messages", headers=entete, content=b'{"personne": "p1", "texte": "' + recu + b'"}')
        assert r.status_code == 200, r.text
        assert [a[0] for a in agent.appels] == [lu]
    assert t.post("/api/messages", headers=entete, content=rb'{"personne": "p1", "texte": "\u0000"}').status_code == 400  # rien à lire


def test_les_reponses_de_l_api_ne_se_gardent_pas(sqlite):
    t, *_ = agent_api(sqlite)
    _, entete = nouvelle_cle(sqlite, par_minute=1)
    bon = {"personne": "p1", "texte": "Bonjour"}
    reponses = [t.post("/api/messages", headers=entete, json=bon), t.post("/api/messages", headers=entete, content=b"pas du json"),
                t.post("/api/messages", json=bon), t.post("/api/messages", headers=entete, json=bon)]
    entetes = {r.status_code: (r.headers.get("cache-control"), r.headers.get("x-content-type-options")) for r in reponses}
    assert entetes == {statut: ("no-store", "nosniff") for statut in (200, 400, 401, 429)}
    # L'attente d'un refus reste dite
    assert reponses[3].headers["retry-after"] == str(reponses[3].json()["attente"])


def test_le_debit_par_cle(sqlite):
    t, agent, *_ = agent_api(sqlite)
    _, entete = nouvelle_cle(sqlite, par_minute=2)
    _, autre = nouvelle_cle(sqlite, "site", par_minute=2)
    statuts = [t.post("/api/messages", headers=entete, json={"personne": f"p{i}", "texte": "x"}).status_code for i in range(3)]
    assert statuts == [200, 200, 429]
    r = t.post("/api/messages", headers=entete, json={"personne": "p9", "texte": "x"})
    assert r.status_code == 429 and 1 <= int(r.headers["retry-after"]) <= 60 and r.json()["attente"] == int(r.headers["retry-after"])
    # L'autre clé a son propre débit
    assert t.post("/api/messages", headers=autre, json={"personne": "p1", "texte": "x"}).status_code == 200
    assert len(agent.appels) == 3


def test_le_debit_par_personne(sqlite):
    t, agent, _, app = agent_api(sqlite)
    app.state.conversations.debit = Debit(maximum=1, fenetre=600)
    _, entete = nouvelle_cle(sqlite, par_minute=3)
    assert t.post("/api/messages", headers=entete, json={"personne": "p1", "texte": "x"}).status_code == 200
    # L'attente dite est la vraie (la fenêtre de la personne est de 10 minutes), et le refus n'est pas noté
    for _ in range(3):
        r = t.post("/api/messages", headers=entete, json={"personne": "p1", "texte": "encore"})
        assert r.status_code == 429 and r.json()["erreur"] == "trop de messages pour cette personne"
        assert 590 <= int(r.headers["retry-after"]) <= 600
    asyncio.run(attendre(app)())
    assert [m["texte"] for m in stockage.Fil(sqlite).messages("api:dossier:p1")] == ["x", "Bonjour, je suis Alix."]
    # Les refus pour la personne n'usent pas le débit de la clé (3 par minute) : les autres passent
    assert t.post("/api/messages", headers=entete, json={"personne": "p2", "texte": "x"}).status_code == 200
    assert t.post("/api/messages", headers=entete, json={"personne": "p3", "texte": "x"}).status_code == 200
    assert t.post("/api/messages", headers=entete, json={"personne": "p4", "texte": "x"}).status_code == 429
    assert len(agent.appels) == 3


def plafonds_notes(url):
    """Les plafonds atteints, au journal de l'agent."""
    return sorted(a["detail"] for a in stockage.Journal(url).alertes(0) if a["genre"] == "plafond")


def test_le_plafond_de_l_api_se_regle(sqlite):
    """Avec WhatsApp, l'API a son plafond du jour ; sans lui, celui du client seulement, sauf réglage."""
    regle = {"api": {"par_jour": 40}}
    plafonds = [agent_api(sqlite, conf=c)[3].state.conversations.plafond.api
                for c in (CONF, SANS_WHATSAPP, {**CONF, **regle}, {**SANS_WHATSAPP, **regle}, {**CONF, "api": {}})]
    assert plafonds == [1000, None, 40, 40, 1000]
    for mauvais in (0, 10001):
        with pytest.raises(ValueError, match="par_jour"):
            configuration.lire({**CONF, "api": {"par_jour": mauvais}})
    # Sans réglage, une configuration ne nomme pas la section : une image d'avant la lit toujours
    assert "api" not in configuration.lire(CONF).model_dump()


def test_l_api_ne_prend_pas_la_journee_de_whatsapp(sqlite):
    t, agent, exp, app = agent_api(sqlite, conf={**CONF, "api": {"par_jour": 2}})
    _, entete = nouvelle_cle(sqlite)
    _, autre = nouvelle_cle(sqlite, "site")
    with t:
        # Les clés partagent le plafond de l'API, le même refus que celui de la personne
        reponses = [t.post("/api/messages", headers=h, json={"personne": f"p{i}", "texte": "x"}) for i, h in enumerate((entete, autre, entete, autre))]
        assert [r.status_code for r in reponses] == [200, 200, 429, 429]
        assert reponses[2].json()["erreur"] == "plafond du jour atteint" and reponses[2].headers["retry-after"] == str(reponses[2].json()["attente"])

        async def whatsapp():
            app.state.conversations.recevoir(Entrant(id="w1", de="+41790000000", texte="Bonjour", envoye=time.time(), genre="text"))

        t.portal.call(whatsapp)
        t.portal.call(attendre(app))
    assert len(agent.appels) == 3 and len(exp.envois) == 1
    assert plafonds_notes(sqlite) == ["api"]
    assert stockage.Etats(sqlite).lire("", "plafond:api")["n"] == 2 and stockage.Etats(sqlite).lire("", "plafond:client")["n"] == 3


def test_le_plafond_du_jour_d_une_cle(sqlite):
    t, agent, _, app = agent_api(sqlite)
    _, entete = nouvelle_cle(sqlite, par_jour=2)
    _, autre = nouvelle_cle(sqlite, "site")
    with t:
        statuts = [t.post("/api/messages", headers=h, json={"personne": f"p{i}", "texte": "x"}).status_code
                   for i, h in enumerate((entete, entete, entete, autre, autre, autre))]
    assert statuts == [200, 200, 429, 200, 200, 200]  # une clé sans plafond n'en a pas d'autre que ceux de tous
    assert plafonds_notes(sqlite) == ["cle"]


def test_le_plafond_d_une_cle_survit_au_sommeil(sqlite):
    ident, entete = nouvelle_cle(sqlite, par_jour=1)
    debut, statuts = time.time(), []
    for personne in ("p1", "p2", "p3"):  # le conteneur s'endort après chacune
        t, *_ = agent_api(sqlite)
        with t:
            statuts.append(t.post("/api/messages", headers=entete, json={"personne": personne, "texte": "x"}).status_code)
    assert statuts == [200, 429, 429] and plafonds_notes(sqlite) == ["cle"]
    compte = stockage.Etats(sqlite).lire("", f"plafond:cle:{ident}")
    assert compte["n"] == 1 and debut <= compte["vu"] <= time.time()


async def en_attente(app, entete, personnes, fois, avant_les_tours=lambda: None):
    """`fois` requêtes par personne, toutes arrivées avant le premier tour, puis une de plus ; rend leurs réponses."""
    verrous = app.state.conversations._verrous
    async with (app.router.lifespan_context(app),
                httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://agent") as t):
        def envoyer(personne):
            return t.post("/api/messages", headers=entete, json={"personne": personne, "texte": "x"})

        async with contextlib.AsyncExitStack() as files:
            for p in personnes:
                await files.enter_async_context(app.state.conversations._a_son_tour(f"api:dossier:{p}"))
            envois = [asyncio.create_task(envoyer(p)) for p in personnes for _ in range(fois)]
            while sum(n for _, n in verrous.values()) < len(personnes) * (fois + 1):
                await asyncio.sleep(0.01)
            avant_les_tours()
        return await asyncio.gather(*envois), await envoyer(personnes[0])


@pytest.mark.parametrize("nom, conf, par_jour", [("cle", SANS_WHATSAPP, 2), ("api", {**CONF, "api": {"par_jour": 2}}, None)], ids=["cle", "api"])
def test_des_requetes_ensemble_s_arretent_au_plafond(sqlite, nom, conf, par_jour):
    t, agent, _, app = agent_api(sqlite, conf=conf)
    _, entete = nouvelle_cle(sqlite, par_minute=10, par_jour=par_jour)
    app.state.conversations.debit.maximum = 5
    reponses, suivante = asyncio.run(asyncio.wait_for(en_attente(app, entete, ("p1", "p2"), 5), 30))
    refus = [r for r in reponses if r.status_code != 200]
    assert len(refus) == 8 and len(agent.appels) == 2
    # Dix requêtes ont rempli les débits, huit n'ont pas eu lieu : la suivante trouve de la place, et le plafond
    for r in (*refus, suivante):
        assert r.status_code == 429 and r.json()["erreur"] == "plafond du jour atteint"
        assert r.headers["retry-after"] == str(r.json()["attente"]) and abs(r.json()["attente"] - (86400 - time.time() % 86400)) < 60
    assert plafonds_notes(sqlite) == [nom]


# Le budget de jetons du jour


BUDGET = {"api": {"jetons_jour": 10_000}}  # deux tours de ModeleGourmand le dépassent
UNE_CLE = {"id": "0123456789ab", "par_jour": None}


@dataclass
class ModeleGourmand(ModeleCompte):
    """6 004 jetons neufs par tour : ceux relus du cache n'en sont pas."""

    def _repondre(self, messages):
        r = super()._repondre(messages)
        r.response_usage = MessageMetrics(input_tokens=4, cache_write_tokens=5000, cache_read_tokens=90_000, output_tokens=1000)
        return r


class Lecture(stockage.Suivi):
    """La lecture des tours, qui note ce que chaque mesure demande ; `avant` se joue d'abord (attendre, refuser)."""

    def __init__(self, url, avant=lambda: None):
        super().__init__(url)
        self.mesures, self.avant = [], avant

    def tours(self, depuis, debut="", outils=True):
        self.mesures.append((depuis, debut, outils))
        self.avant()
        return super().tours(depuis, debut, outils)


def agent_compte(url):
    """Un vrai agent d'Agno sur la base du client : ses tours y laissent leurs jetons."""
    return construire(configuration.lire("clients/exemple.yaml"), stockage.base_agno(url),
                      {"ANTHROPIC_API_KEY": "x", "DEEPSEEK_API_KEY": "y"},
                      principal=ModeleGourmand(id="claude-sonnet-5-5", provider="Anthropic"))


def depenser(url, tours=2):
    """Avant le réveil du conteneur, les tours d'une personne d'un logiciel : deux dépassent le budget."""
    agent = agent_compte(url)
    for _ in range(tours):
        asyncio.run(agent.arun("x", user_id="api:dossier:avant", session_id="api:dossier:avant"))


def minuit():
    return time.time() // 86400 * 86400


def envoyer(t, entete, personne):
    return t.post("/api/messages", headers=entete, json={"personne": personne, "texte": "x"})


def par_whatsapp(t, app):
    async def recevoir():
        app.state.conversations.recevoir(Entrant(id="w1", de="+41790000000", texte="Bonjour", envoye=time.time(), genre="text"))

    t.portal.call(recevoir)
    t.portal.call(attendre(app))


def test_l_api_se_regle_champ_par_champ():
    """Un changement de `api` garde les champs qu'il ne nomme pas ; null retire la section."""
    base = {**CONF, "api": {"par_jour": 40, "jetons_jour": 40_000, "connecteurs": ["GMAIL_SEND_EMAIL"]}}
    for ch, attendu in (({"par_jour": 50}, {"par_jour": 50, "jetons_jour": 40_000, "connecteurs": ["GMAIL_SEND_EMAIL"]}),
                        ({"connecteurs": []}, {"par_jour": 40, "jetons_jour": 40_000}), ({}, base["api"])):
        assert regles.appliquer("megga", base, {"api": ch}, None).model_dump(mode="json")["api"] == attendu
    assert regles.appliquer("megga", base, {"api": None}, None).api is None
    assert regles.appliquer("megga", CONF, {"api": {"par_jour": 50}}, None).api.par_jour == 50  # aucune section avant


def test_le_budget_de_jetons_se_regle(sqlite):
    """Dix millions par jour, avec ou sans WhatsApp, sauf réglage ; sans base, rien ne se mesure."""
    regle = {"api": {"jetons_jour": 40_000}}
    budgets = [agent_api(sqlite, conf=c)[3].state.conversations.plafond.jetons_api
               for c in (CONF, SANS_WHATSAPP, {**CONF, **regle}, {**SANS_WHATSAPP, **regle}, {**CONF, "api": {"par_jour": 40}})]
    assert budgets == [10_000_000, 10_000_000, 40_000, 40_000, 10_000_000]
    sans_base = creer({"CLIENT_CONFIG": json.dumps(CONF), "META_APP_SECRET": "s"}, agent=FauxAgent(), expediteur=FauxExpediteur())
    assert sans_base.state.conversations.plafond.jetons_api is None and not sans_base.state.conversations.plafond.a_mesurer()
    for borne in (10_000, 1_000_000_000):
        assert configuration.lire({**CONF, "api": {"jetons_jour": borne}}).model_dump()["api"] == {"par_jour": None, "jetons_jour": borne}
    for mauvais in (9_999, 1_000_000_001):
        with pytest.raises(ValueError, match="jetons_jour"):
            configuration.lire({**CONF, "api": {"jetons_jour": mauvais}})
    # Sans réglage, une configuration ne le nomme pas : une image d'avant la lit toujours
    assert configuration.lire({**CONF, "api": {"par_jour": 40}}).model_dump()["api"] == {"par_jour": 40}


def test_le_budget_de_jetons_arrete_l_api(sqlite, monkeypatch):
    """De bout en bout, sur les jetons qu'Agno a gardés : le refus des autres plafonds, pour tous les logiciels, noté une fois ;
    WhatsApp répond encore."""
    monkeypatch.setattr(garde, "MESURE_JETONS_S", 0.0)
    t, agent, exp, app = agent_api(sqlite, conf={**CONF, **BUDGET}, agent=agent_compte(sqlite))
    _, entete = nouvelle_cle(sqlite)
    _, autre = nouvelle_cle(sqlite, "site")
    with t:
        reponses = [envoyer(t, h, f"p{i}") for i, h in enumerate((entete, autre, entete, autre))]
        assert [r.status_code for r in reponses] == [200, 200, 429, 429]
        for r in reponses[2:]:
            assert r.json() == {"erreur": "plafond du jour atteint", "attente": int(r.headers["retry-after"])}
            assert abs(r.json()["attente"] - (86400 - time.time() % 86400)) < 60
        par_whatsapp(t, app)
    assert len(exp.envois) == 1 and len(agent.model.vus) == 3
    assert plafonds_notes(sqlite) == ["jetons"]


def test_la_mesure_des_jetons_attend_une_minute(sqlite):
    p, t0 = Plafond(jetons_api=10_000), minuit()
    assert p.a_mesurer(t0)
    p.mesurer(100, t0)
    assert not p.a_mesurer(t0 + 60) and p.a_mesurer(t0 + 61)

    lecture = Lecture(sqlite)
    t, _, exp, app = agent_api(sqlite, conf=CONF, lecture=lecture)
    _, entete = nouvelle_cle(sqlite)
    c, mesure = app.state.conversations, (minuit(), "api:", False)
    with t:
        assert [envoyer(t, entete, f"p{i}").status_code for i in range(3)] == [200] * 3
        assert lecture.mesures == [mesure]
        c.plafond._mesuree -= 61
        par_whatsapp(t, app)  # un tour sans clé ne mesure rien : WhatsApp, puis le panneau de la gestion
        assert t.portal.call(c.repondre_api, "+41790000000", "x")[1] is False
        assert len(exp.envois) == 1 and lecture.mesures == [mesure]
        assert envoyer(t, entete, "p3").status_code == 200 and lecture.mesures == [mesure] * 2


def test_le_budget_de_jetons_survit_au_sommeil(sqlite):
    _, entete = nouvelle_cle(sqlite)
    statuts = []
    for i in range(4):  # le conteneur s'endort après chaque requête
        t, *_ = agent_api(sqlite, conf={**SANS_WHATSAPP, **BUDGET}, agent=agent_compte(sqlite))
        with t:
            statuts.append(envoyer(t, entete, f"p{i}").status_code)
    assert statuts == [200, 200, 429, 429] and plafonds_notes(sqlite) == ["jetons"]


def test_au_reveil_les_requetes_attendent_la_mesure(sqlite):
    """Arrivées ensemble sur un budget déjà dépassé, aucune ne passe, et une seule lit la base."""
    depenser(sqlite)
    lecture = Lecture(sqlite, lambda: time.sleep(0.3))
    _, agent, _, app = agent_api(sqlite, conf={**SANS_WHATSAPP, **BUDGET}, lecture=lecture)
    _, entete = nouvelle_cle(sqlite)
    reponses, suivante = asyncio.run(asyncio.wait_for(en_attente(app, entete, ("p1", "p2", "p3"), 3), 30))
    assert [r.status_code for r in (*reponses, suivante)] == [429] * 10
    assert agent.appels == [] and len(lecture.mesures) == 1 and plafonds_notes(sqlite) == ["jetons"]


def test_une_mesure_refusee_ne_casse_pas_le_tour(sqlite, monkeypatch, caplog):
    """Le dernier compte connu vaut, l'échec est noté, et la requête suivante réessaie."""
    monkeypatch.setattr(garde, "MESURE_JETONS_S", 0.0)
    muette = threading.Event()

    def avant():
        if muette.is_set():
            time.sleep(0.3)
            raise OSError("base muette")

    lecture = Lecture(sqlite, avant)
    t, agent, _, app = agent_api(sqlite, conf={**SANS_WHATSAPP, **BUDGET}, agent=agent_compte(sqlite), lecture=lecture)
    _, entete = nouvelle_cle(sqlite)
    p = app.state.conversations.plafond
    with t:
        assert envoyer(t, entete, "p0").status_code == 200
        p.mesurer(5_000, time.time())
        muette.set()
        assert envoyer(t, entete, "p1").status_code == 200 and p._jetons == 5_000
        muette.clear()
        assert envoyer(t, entete, "p2").status_code == 429 and len(lecture.mesures) == 3
    assert len(agent.model.vus) == 2
    assert [r.getMessage() for r in caplog.records if "OSError" in r.getMessage()] == ["jetons du jour non lus : OSError"]


def test_une_mesure_refusee_se_partage(sqlite):
    """Les requêtes arrivées pendant une lecture refusée ne la refont pas l'une après l'autre."""
    def muette():
        time.sleep(0.3)
        raise OSError("base muette")

    lecture = Lecture(sqlite, muette)
    _, agent, _, app = agent_api(sqlite, lecture=lecture)
    _, entete = nouvelle_cle(sqlite)
    reponses, suivante = asyncio.run(asyncio.wait_for(en_attente(app, entete, ("p1", "p2", "p3"), 1), 30))
    assert [r.status_code for r in (*reponses, suivante)] == [200] * 4 and len(lecture.mesures) == 2


def test_une_lecture_sans_reponse_ne_retient_pas_l_api(sqlite, monkeypatch):
    """Passé ATTENTE_JETONS, le tour se fait sur le dernier compte connu ; la lecture continue, seule, et compte à sa fin."""
    monkeypatch.setattr(module_tour, "ATTENTE_JETONS", 0.2, raising=False)
    depenser(sqlite)
    rendue = threading.Event()
    lecture = Lecture(sqlite, lambda: rendue.wait(5))
    t, agent, _, app = agent_api(sqlite, conf={**SANS_WHATSAPP, **BUDGET}, lecture=lecture)
    _, entete = nouvelle_cle(sqlite)
    with t:
        assert [envoyer(t, entete, f"p{i}").status_code for i in range(2)] == [200, 200]
        assert len(agent.appels) == 2 and len(lecture.mesures) == 1
        rendue.set()
        t.portal.call(asyncio.wait, [app.state.conversations._mesure])
        assert envoyer(t, entete, "p2").status_code == 429 and len(lecture.mesures) == 1


def test_les_jetons_se_mesurent_une_fois_le_tour_venu(sqlite, monkeypatch):
    """Deux messages d'une personne arrivés ensemble : le second tient compte de ce que le premier a dépensé."""
    monkeypatch.setattr(garde, "MESURE_JETONS_S", 0.0)
    depenser(sqlite, tours=1)
    _, _, _, app = agent_api(sqlite, conf={**SANS_WHATSAPP, **BUDGET}, agent=agent_compte(sqlite))
    _, entete = nouvelle_cle(sqlite)
    reponses, _ = asyncio.run(asyncio.wait_for(en_attente(app, entete, ("p1",), 2), 30))
    assert sorted(r.status_code for r in reponses) == [200, 429]


def test_une_requete_annulee_laisse_la_mesure_aux_autres():
    lue = threading.Event()
    c = module_tour.Conversations(configuration.lire(SANS_WHATSAPP), FauxAgent(), FauxExpediteur(),
                                  jetons_depuis=lambda depuis: 5_000 if lue.wait(10) else 0)

    async def deux_requetes():
        annulee, autre = (asyncio.create_task(c._mesurer_jetons()) for _ in range(2))
        await asyncio.sleep(0.01)
        annulee.cancel()
        await asyncio.sleep(0.01)
        lue.set()
        await autre
        return annulee.cancelled(), c.plafond._jetons

    assert asyncio.run(deux_requetes()) == (True, 5_000)


def test_le_budget_de_jetons_repart_a_minuit(sqlite):
    p, demain = Plafond(jetons_api=10_000), minuit() + 86400

    def atteint(quand):
        return p.libre("api:dossier:p1", "public", quand, cle=UNE_CLE)

    p.mesurer(10_000, demain - 100)
    assert atteint(demain - 5) == "jetons" and not p.a_mesurer(demain - 5)  # atteint, il ne se relit plus ce jour-là
    p.mesurer(10_000, demain - 10)
    assert p.a_mesurer(demain + 1) and atteint(demain + 1) is None  # moins d'une minute après, mais un autre jour
    p.mesurer(10_000, demain - 1)  # lue avant minuit, rendue après
    assert atteint(demain + 2) is None and p.a_mesurer(demain + 2)
    p.mesurer(10_000, demain + 3)
    assert atteint(demain + 4) == "jetons"
    # Dans la base, les tours d'hier ne comptent pas, ceux d'aujourd'hui dès la première seconde
    depenser(sqlite)
    _, entete = nouvelle_cle(sqlite)
    statuts = []
    for quand in (minuit() - 1, minuit()):
        with stockage.moteur(sqlite).begin() as c:
            c.execute(stockage.text("UPDATE agno_runs SET created_at = :quand"), {"quand": int(quand)})
        t, *_ = agent_api(sqlite, conf={**SANS_WHATSAPP, **BUDGET})
        statuts.append(envoyer(t, entete, "p1").status_code)
    assert statuts == [200, 429]


def test_une_mesure_vaut_pour_le_jour_ou_elle_commence(monkeypatch):
    c = module_tour.Conversations(configuration.lire(SANS_WHATSAPP), FauxAgent(), FauxExpediteur(), jetons_depuis=lambda depuis: 10_000_000)
    demain = minuit() + 86400
    heures = iter([demain - 1, demain + 1])
    with monkeypatch.context() as m:
        m.setattr(time, "time", lambda: next(heures))
        c._lire_jetons()
    assert c.plafond.libre("api:dossier:p1", "public", demain - 1, cle=UNE_CLE) == "jetons"
    assert c.plafond.libre("api:dossier:p1", "public", demain + 1, cle=UNE_CLE) is None


def test_le_compte_ne_redescend_pas_pendant_un_effacement(sqlite, monkeypatch):
    monkeypatch.setattr(garde, "MESURE_JETONS_S", 0.0)
    monkeypatch.setattr(module_app, "EFFACEMENT_REPASSE_S", ())
    t, _, _, app = agent_api(sqlite, conf={**SANS_WHATSAPP, "api": {"jetons_jour": 12_009}}, agent=agent_compte(sqlite))
    _, entete = nouvelle_cle(sqlite)
    p = app.state.conversations.plafond
    with t:
        assert [envoyer(t, entete, "p1").status_code for _ in range(2)] == [200] * 2
        app.state.conversations._lire_jetons()
        assert p._jetons == 12_008
        r = t.post("/interne/effacer", headers={"x-megga-interne": "interne"}, json={"personne": "api:dossier:p1"})
        assert r.status_code == 200 and Lecture(sqlite).tours(0) == []
        app.state.conversations._lire_jetons()
        assert p._jetons == 12_008


def test_le_budget_de_jetons_ne_vaut_que_pour_les_cles():
    p = Plafond(jetons_api=10_000)
    p.mesurer(10_000, time.time())
    assert p.libre("api:dossier:p1", "public", cle=UNE_CLE) == "jetons"
    assert p.libre("+41790000000", "public") is None and p.libre("+41790000000", "gestionnaire") is None


def test_l_enveloppe_vide_arrete_les_requetes_en_attente(sqlite):
    t, agent, _, app = agent_api(sqlite)
    _, entete = nouvelle_cle(sqlite)
    reponses, _ = asyncio.run(asyncio.wait_for(
        en_attente(app, entete, ("p1",), 3, lambda: setattr(app.state.conversations.plafond, "suspendu", True)), 30))
    assert [(r.status_code, r.json()) for r in reponses] == [(503, {"erreur": "cet agent ne répond pas pour le moment"})] * 3
    assert agent.appels == [] and plafonds_notes(sqlite) == []


def test_l_agent_demarre_sans_ses_comptes(sqlite, monkeypatch):
    t, agent, _, app = agent_api(sqlite)
    _, entete = nouvelle_cle(sqlite)

    def muette(*_):
        raise OSError("base muette")

    monkeypatch.setattr(app.state.conversations.plafond.etats, "par_prefixe", muette)
    with t:
        assert t.post("/api/messages", headers=entete, json={"personne": "p1", "texte": "x"}).status_code == 200


@pytest.mark.parametrize("ratees", [0, 4])
def test_la_lecture_des_comptes_se_rejoue_jusqu_a_la_reussite(sqlite, monkeypatch, ratees):
    """En arrière-plan et hors de la boucle, aux délais de REPRISES_S, le dernier répété ; jamais quand le démarrage l'a réussie.
    Réussie, elle efface les lignes des jours passés sans attendre les rappels."""
    _, _, _, app = agent_api(sqlite)
    p, delais, lectures, fils, sleep = app.state.conversations.plafond, [], [], set(), asyncio.sleep
    monkeypatch.setattr(module_tour, "REPRISES_S", (0.001, 0.002))
    p.etats.ecrire("+41790000001", "tours_jour", {"jour": time.strftime("%Y-%m-%d", time.gmtime()), "n": 3})
    p.etats.ecrire("+41790000002", "tours_jour", {"jour": "2026-01-01", "n": 3})
    par_prefixe = p.etats.par_prefixe

    def lire(prefixe):
        lectures.append(prefixe)
        fils.add(threading.current_thread())
        if len(lectures) <= ratees:
            raise OSError("base muette")
        return par_prefixe(prefixe)

    async def dormir(delai, *a):
        if delai in (0.001, 0.002):
            delais.append(delai)
        await sleep(delai, *a)

    async def demarrer():
        async with app.router.lifespan_context(app):
            while not p._compte("+41790000001", "tours_jour") or app.state.conversations.reprises:
                await sleep(0.01)
            await sleep(0.05)

    monkeypatch.setattr(p.etats, "par_prefixe", lire)
    monkeypatch.setattr(asyncio, "sleep", dormir)
    asyncio.run(asyncio.wait_for(demarrer(), 20))
    assert delais == [0.001, 0.002, 0.002, 0.002][:ratees] and lectures == ["tours_jour"] * (ratees + 1) + ["plafond:"]
    assert (p.etats.lire("+41790000002", "tours_jour") is None) == bool(ratees) and threading.main_thread() not in fils


def test_la_purge_d_apres_une_lecture_rejouee_se_rejoue_seule(sqlite, monkeypatch, caplog):
    """La base rend les comptes, puis refuse deux fois la purge : la lecture ne se refait pas, et le journal du conteneur dit laquelle
    a échoué."""
    _, _, _, app = agent_api(sqlite)
    c = app.state.conversations
    p, lectures, purges, par_prefixe, purger = c.plafond, [], [], c.plafond.etats.par_prefixe, c.plafond.purger
    monkeypatch.setattr(module_tour, "REPRISES_S", (0.001,))
    p.etats.ecrire("+41790000002", "tours_jour", {"jour": "2026-01-01", "n": 3})

    def lire(prefixe):
        lectures.append(prefixe)
        if len(lectures) == 1:
            raise OSError("base muette")
        return par_prefixe(prefixe)

    def effacer(*a):
        purges.append(a)
        if len(purges) <= 2:
            raise OSError("base muette")
        return purger(*a)

    async def demarrer():
        async with app.router.lifespan_context(app):
            while len(purges) < 3 or c.reprises:
                await asyncio.sleep(0.01)

    monkeypatch.setattr(p.etats, "par_prefixe", lire)
    monkeypatch.setattr(p, "purger", effacer)
    asyncio.run(asyncio.wait_for(demarrer(), 20))
    assert lectures == ["tours_jour"] * 2 + ["plafond:"] and len(purges) == 3 and p.etats.lire("+41790000002", "tours_jour") is None
    assert [r.getMessage() for r in caplog.records if "OSError" in r.getMessage()] == \
        ["comptes du jour non lus : OSError"] + ["comptes des jours passés non effacés : OSError"] * 2


@pytest.mark.parametrize("quoi", ["comptes", "journal", "journal pendant l'arrêt"])
def test_une_reprise_s_arrete_avec_le_noyau(sqlite, monkeypatch, quoi):
    """L'arrêt n'attend pas l'heure d'une reprise, celle qu'une ligne refusée pendant l'arrêt a lancée comprise."""
    _, _, _, app = agent_api(sqlite)
    c, retenue = app.state.conversations, threading.Event()
    monkeypatch.setattr(module_tour, "REPRISES_S", (3600.0,))

    def muette(*_):
        if quoi == "journal pendant l'arrêt":
            retenue.wait(10)
        raise OSError("base muette")

    async def vivre():
        async with app.router.lifespan_context(app):
            if quoi != "comptes":
                c.noter_plafond("client")
            if quoi == "journal pendant l'arrêt":
                asyncio.get_running_loop().call_later(0.05, retenue.set)
            else:
                while not c.reprises:
                    await asyncio.sleep(0.01)
        await asyncio.sleep(0)
        await asyncio.sleep(0)
        return len(c.reprises), len(c.taches)

    monkeypatch.setattr(*((c.plafond.etats, "par_prefixe") if quoi == "comptes" else (c.journal, "noter")), muette)
    assert asyncio.run(asyncio.wait_for(vivre(), 20)) == (0, 0)


def test_le_debit_libre_et_attente():
    d = Debit(maximum=2, fenetre=60)
    assert d.libre("a", 0) and d.attente("a", 0) == 1
    assert d.permis("a", 0) and d.permis("a", 10)
    assert not d.libre("a", 20) and not d.libre("a", 20)  # regarder ne compte pas
    assert d.attente("a", 20) == 40
    assert d.libre("a", 61) and d.attente("a", 61) == 1


def test_sans_whatsapp_rien_ne_part():
    from noyau.whatsapp import SansWhatsApp

    exp = SansWhatsApp()
    for appel in (exp.texte("p", "x"), exp.modele("p", "m", "fr", []), exp.lu("w"), exp.reaction("p", "w", ""),
                  exp.vocal("p", b"", True), exp.telecharger("m")):
        with pytest.raises(RuntimeError, match="WhatsApp"):
            asyncio.run(appel)
    assert not hasattr(exp, "autre")


def test_avec_l_api_d_agentos_nos_routes_restent_ouvertes(sqlite):
    """JWT_VERIFICATION_KEY ouvre l'API d'AgentOS, gardée par jeton ; nos routes gardent leur propre garde."""
    from agno.agent import Agent

    from test_lot5 import FauxModele

    agent = Agent(id="exemple", model=FauxModele(), telemetry=False)
    _, entete = nouvelle_cle(sqlite)
    app = creer({"CLIENT_CONFIG": json.dumps(CONF), "DATABASE_URL": sqlite, "INTERNE_TOKEN": "interne", "META_APP_SECRET": "s",
                 "JWT_VERIFICATION_KEY": "cle-publique-essai"}, agent=agent, expediteur=FauxExpediteur())
    t = TestClient(app)
    assert t.post("/api/messages", headers=entete, json={"personne": "p1", "texte": "Bonjour"}).status_code == 200
    assert t.get("/sante").status_code == 200
    assert t.post("/whatsapp", content=b"{}").text == "signature"  # la garde de Meta, pas celle d'AgentOS
    assert t.get("/interne/cles", headers={"x-megga-interne": "interne"}).status_code == 200
    assert t.get("/interne/suivi/conversations/api%3Adossier%3Ap1", headers={"x-megga-interne": "interne"}).status_code == 200
    assert t.get("/agents").status_code == 401  # l'API d'AgentOS demande son jeton


def test_un_tour_en_echec(sqlite):
    t, _, _, app = agent_api(sqlite, agent=FauxAgent(erreur=RuntimeError("clé du modèle refusée sk-xxxxxxxxxxxxxxxxxxxx")))
    _, entete = nouvelle_cle(sqlite)
    r = t.post("/api/messages", headers=entete, json={"personne": "p1", "texte": "x"})
    assert r.status_code == 503
    assert r.json() == {"erreur": "l'agent n'a pas pu répondre", "reponse": "Je rencontre un petit souci technique. Je reviens vers vous dès que possible."}
    asyncio.run(attendre(app)())
    assert stockage.Journal(sqlite).totaux(0)["tour_echec"]["nombre"] == 1


def test_une_panne_interne_se_dit_en_json(sqlite):
    class ClesEnPanne:
        def par_empreinte(self, empreinte):
            raise OSError("base injoignable")

    async def tour_en_panne(*_, **__):
        raise RuntimeError("tour interrompu")

    _, entete = nouvelle_cle(sqlite)
    *_, avant_la_cle = agent_api(sqlite, cles_api=ClesEnPanne())
    *_, pendant_le_tour = agent_api(sqlite)
    pendant_le_tour.state.conversations.repondre_api = tour_en_panne
    for app in (avant_la_cle, pendant_le_tour):
        # La réponse telle qu'un logiciel la reçoit
        t = TestClient(app, raise_server_exceptions=False)
        r = t.post("/api/messages", headers=entete, json={"personne": "p1", "texte": "x"})
        assert (r.status_code, r.headers["content-type"]) == (500, "application/json")
        assert r.json() == {"erreur": "l'agent n'a pas pu répondre"}
        assert (r.headers["cache-control"], r.headers["x-content-type-options"]) == ("no-store", "nosniff")


def test_une_panne_interne_dit_son_type_et_son_lieu(sqlite, caplog):
    async def tour_en_panne(*_, **__):
        raise TimeoutError  # une erreur sans texte

    _, entete = nouvelle_cle(sqlite)
    *_, app = agent_api(sqlite)
    app.state.conversations.repondre_api = tour_en_panne
    r = TestClient(app).post("/api/messages", headers=entete, json={"personne": "p1", "texte": "Mon dossier médical"})
    assert r.status_code == 500
    [ligne] = [x.getMessage() for x in caplog.records if "message par API en échec" in x.getMessage()]
    lieu = tour_en_panne.__code__.co_firstlineno + 1
    assert ligne.count("TimeoutError") == 1 and f"test_lot6_api.py:{lieu}" in ligne and "app.py:" in ligne
    assert "médical" not in ligne and "p1" not in ligne


def test_avec_whatsapp_aussi(sqlite):
    """Un client sur WhatsApp peut aussi brancher un logiciel : les deux entrées vivent ensemble."""
    t, agent, *_ = agent_api(sqlite, conf=CONF)
    _, entete = nouvelle_cle(sqlite)
    assert t.post("/api/messages", headers=entete, json={"personne": "p1", "texte": "x"}).status_code == 200
    assert t.post("/whatsapp", content=b"{}").status_code == 401  # sans signature, mais la route existe


def test_pas_de_rappels_par_api(tmp_path):
    rappeler, mes_rappels, _ = outils_rappels(stockage.Rappels(f"sqlite:///{tmp_path}/r.db"), "Europe/Zurich")

    class Contexte:
        user_id = "api:dossier:p1"

    with pytest.raises(ValueError, match="rappels"):
        asyncio.run(rappeler("2030-01-01T09:00", "appeler", run_context=Contexte()))
    with pytest.raises(ValueError, match="rappels"):
        asyncio.run(mes_rappels(run_context=Contexte()))


# Les clés : routes internes (Cloudflare, par l'atelier) et commande (chez le client)


def test_les_cles_par_les_routes_internes(sqlite):
    t, agent, *_ = agent_api(sqlite)
    interne = {"x-megga-interne": "interne"}
    _, cle, empreinte = api.nouvelle_cle()
    corps = {"id": "0123456789ab", "logiciel": "dossier", "empreinte": empreinte, "par_minute": 10}
    assert t.post("/interne/cles", json=corps).status_code == 401
    assert t.post("/interne/cles", headers={"x-megga-interne": "autre"}, json=corps).status_code == 401
    assert t.post("/interne/cles", headers=interne, json=corps).json() == {"id": "0123456789ab", "logiciel": "dossier", "par_minute": 10, "par_jour": None}
    assert t.post("/interne/cles", headers=interne, json=corps).status_code == 409
    for mauvais in ({**corps, "id": "x"}, {**corps, "logiciel": "Dossier Patients"}, {**corps, "empreinte": cle},
                    {**corps, "par_minute": 0}, {**corps, "par_minute": "10"}, {"id": "0123456789ac"}):
        assert t.post("/interne/cles", headers=interne, json=mauvais).status_code == 400
    liste = t.get("/interne/cles", headers=interne).json()["cles"]
    assert [(c["id"], c["logiciel"], c["retiree"]) for c in liste] == [("0123456789ab", "dossier", None)]
    assert "empreinte" not in json.dumps(liste)
    assert t.post("/api/messages", headers={"authorization": f"Bearer {cle}"}, json={"personne": "p1", "texte": "x"}).status_code == 200
    assert t.delete("/interne/cles/0123456789ab", headers=interne).json() == {"id": "0123456789ab", "retiree": True}
    assert t.delete("/interne/cles/0123456789ab", headers=interne).json()["retiree"] is False
    assert t.post("/api/messages", headers={"authorization": f"Bearer {cle}"}, json={"personne": "p1", "texte": "x"}).status_code == 401


def test_les_cles_portent_leur_plafond_du_jour(sqlite):
    t, *_ = agent_api(sqlite)
    interne = {"x-megga-interne": "interne"}
    corps = {"id": "0123456789ab", "logiciel": "dossier", "empreinte": api.nouvelle_cle()[2]}
    r = t.post("/interne/cles", headers=interne, json={**corps, "par_jour": 200})
    assert r.json() == {"id": "0123456789ab", "logiciel": "dossier", "par_minute": 30, "par_jour": 200}
    for mauvais in (0, 10001, "200", True):
        assert t.post("/interne/cles", headers=interne, json={**corps, "id": "0123456789ac", "par_jour": mauvais}).status_code == 400
    # Chez le client, par la commande
    lignes = []
    assert cles.principal(["creer", "site", "5", "--par-jour", "300"], {"DATABASE_URL": sqlite}, lignes.append) == 0
    assert cles.principal(["creer", "caisse", "--par-jour", "400"], {"DATABASE_URL": sqlite}, lignes.append) == 0
    assert cles.principal(["creer", "autre"], {"DATABASE_URL": sqlite}, lignes.append) == 0
    for mauvais in (["--par-jour"], ["--par-jour", "0"], ["--par-jour", "beaucoup"]):
        assert cles.principal(["creer", "site", *mauvais], {"DATABASE_URL": sqlite}, lignes.append) == 2, mauvais
    liste = t.get("/interne/cles", headers=interne).json()["cles"]
    assert [(c["logiciel"], c["par_minute"], c["par_jour"]) for c in liste] == [("dossier", 30, 200), ("site", 5, 300), ("caisse", 30, 400), ("autre", 30, None)]
    lignes.clear()
    assert cles.principal(["lister"], {"DATABASE_URL": sqlite}, lignes.append) == 0
    assert "5/min  300/jour  créée" in lignes[1] and "jour" not in lignes[3]


def test_la_commande_chez_le_client(sqlite):
    lignes = []
    assert cles.principal(["creer", "dossier-patients", "5"], {"DATABASE_URL": sqlite}, lignes.append) == 0
    cle = lignes[-1]
    assert api.CLE.fullmatch(cle)
    ident = lignes[0].split()[1]
    lignes.clear()
    assert cles.principal(["lister"], {"DATABASE_URL": sqlite}, lignes.append) == 0
    assert lignes[0].startswith(f"{ident}  dossier-patients  5/min") and cle not in lignes[0]
    t, agent, *_ = agent_api(sqlite)
    assert t.post("/api/messages", headers={"authorization": f"Bearer {cle}"}, json={"personne": "p1", "texte": "x"}).status_code == 200
    assert cles.principal(["retirer", ident], {"DATABASE_URL": sqlite}, lignes.append) == 0
    assert t.post("/api/messages", headers={"authorization": f"Bearer {cle}"}, json={"personne": "p1", "texte": "x"}).status_code == 401
    # Les refus
    for args in (["creer", "Dossier"], ["creer"], ["creer", "dossier", "0"], ["creer", "dossier", "beaucoup"], ["retirer", "x"], [], ["autre"]):
        assert cles.principal(args, {"DATABASE_URL": sqlite}, lignes.append) == 2, args
    assert cles.principal(["lister"], {}, lignes.append) == 1


# Le suivi et les coûts


def test_le_suivi_compte_les_tours_par_api():
    conf = configuration.lire(SANS_WHATSAPP)
    tours = [{"personne": "41790000000", "quand": 1, "statut": "COMPLETED", "modeles": [{"id": "claude-sonnet-5-5", "input_tokens": 10}]},
             {"personne": "api:dossier:p1", "quand": 2, "statut": "COMPLETED", "modeles": [{"id": "claude-sonnet-5-5", "input_tokens": 5}]}]
    r = suivi.resumer(conf, tours, {}, 0, 0)
    assert (r["tours"], r["tours_api"], r["personnes"], r["modeles"]["claude-sonnet-5-5"]["entree"]) == (2, 1, 2, 15)
    assert suivi.PERSONNE.fullmatch("api:dossier:patient-42") and suivi.PERSONNE.fullmatch("+41790000000")
    for mauvais in ("api:dossier:42", "api:Dossier:p1", "api::p1", "api:dossier:p/1", "abc"):
        assert not suivi.PERSONNE.fullmatch(mauvais), mauvais


def test_le_fil_d_une_personne_par_api(sqlite):
    t, *_ = agent_api(sqlite)
    _, entete = nouvelle_cle(sqlite)
    t.post("/api/messages", headers=entete, json={"personne": "patient-42", "texte": "Bonjour"})
    interne = {"x-megga-interne": "interne"}
    conv = t.get("/interne/suivi/conversations", headers=interne).json()["conversations"]
    assert [c["personne"] for c in conv] == ["api:dossier:patient-42"]
    r = t.get("/interne/suivi/conversations/api%3Adossier%3Apatient-42", headers=interne)
    assert [m["texte"] for m in r.json()["messages"]] == ["Bonjour", "Bonjour, je suis Alix."]


# Les clés dans l'atelier


class PorteAuxCles(FaussePorte):
    """La porte d'essai, avec le conteneur du client qui garde les empreintes."""

    def __init__(self):
        super().__init__()
        self.cles_recues = []
        self.gardees: dict[str, list] = {}

    async def cles(self, ident, methode="GET", chemin="", corps=None):
        self.cles_recues.append((ident, methode, chemin, corps))
        liste = self.gardees.setdefault(ident, [])
        if methode == "POST":
            liste.append({"id": corps["id"], "logiciel": corps["logiciel"], "par_minute": corps["par_minute"], "retiree": None})
            return {"id": corps["id"], "logiciel": corps["logiciel"], "par_minute": corps["par_minute"]}
        if methode == "DELETE":
            for c in liste:
                if c["id"] == chemin[1:]:
                    c["retiree"] = 1.0
            return {"id": chemin[1:], "retiree": True}
        return {"cles": [dict(c) for c in liste]}


@pytest.fixture
def atelier(tmp_path):
    porte = PorteAuxCles()
    app = creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/atelier.db"}, porte=porte,
                        principal_essai=FauxModele())
    t = TestClient(app)
    t.porte = porte
    return t


def en_service(t, ident="exemple", **autres):
    """Un client créé et mis en service : la base de son agent existe, ses clés peuvent s'y garder."""
    nouveau_client(t, id=ident, **autres)
    r = t.post(f"/atelier/clients/{ident}/versions/1/activer", headers=MEGGA, json={"forcer": True})
    assert r.status_code == 200, r.text


def test_l_atelier_cree_une_cle_montree_une_fois(atelier):
    en_service(atelier)
    r = atelier.post("/atelier/clients/exemple/cles", headers=MEGGA, json={"logiciel": "dossier", "par_minute": 120})
    assert r.status_code == 201, r.text
    d = r.json()
    assert api.CLE.fullmatch(d["cle"]) and (d["logiciel"], d["par_minute"]) == ("dossier", 120)
    # Seule l'empreinte part au conteneur ; l'atelier ne garde rien de la clé
    (ident, methode, chemin, corps), = atelier.porte.cles_recues
    assert (ident, methode, corps["id"]) == ("exemple", "POST", d["id"])
    assert corps["empreinte"] == hashlib.sha256(d["cle"].encode()).hexdigest() and d["cle"] not in json.dumps(corps)
    assert [c["id"] for c in atelier.get("/atelier/clients/exemple/cles", headers=MEGGA).json()["cles"]] == [d["id"]]
    assert atelier.delete(f"/atelier/clients/exemple/cles/{d['id']}", headers=MEGGA).json() == {"client": "exemple", "id": d["id"], "retiree": True}


def test_le_client_cree_ses_cles_et_seulement_les_siennes(atelier):
    en_service(atelier)
    en_service(atelier, "voisin", whatsapp={"numero_id": "100000000000077"})
    client = jeton_client(atelier)
    assert atelier.post("/atelier/clients/exemple/cles", headers=client, json={"logiciel": "site"}).json()["par_minute"] == api.PAR_MINUTE
    assert atelier.post("/atelier/clients/voisin/cles", headers=client, json={"logiciel": "site"}).status_code == 404
    assert atelier.post("/atelier/clients/exemple/cles", json={"logiciel": "site"}).status_code == 401
    for mauvais in ({"logiciel": "Mon Site"}, {}, {"logiciel": "site", "par_minute": 601}, {"logiciel": "site", "par_minute": True}):
        assert atelier.post("/atelier/clients/exemple/cles", headers=client, json=mauvais).status_code == 400
    assert atelier.delete("/atelier/clients/exemple/cles/pas-une-cle", headers=client).status_code == 400


def test_le_debit_et_le_nombre_de_cles_du_client_sont_bornes(atelier):
    """Le débit protège la facture des modèles : au-delà du défaut, et au-delà de 5 clés, c'est MEGGA."""
    en_service(atelier)
    client = jeton_client(atelier)
    r = atelier.post("/atelier/clients/exemple/cles", headers=client, json={"logiciel": "site", "par_minute": api.PAR_MINUTE + 1})
    assert r.status_code == 403 and "MEGGA" in r.json()["erreur"]
    ids = [atelier.post("/atelier/clients/exemple/cles", headers=client, json={"logiciel": "site"}).json()["id"]
           for _ in range(api.CLES_CLIENT_MAX)]
    r = atelier.post("/atelier/clients/exemple/cles", headers=client, json={"logiciel": "site"})
    assert r.status_code == 409 and str(api.CLES_CLIENT_MAX) in r.json()["erreur"]
    # Une clé retirée libère une place ; MEGGA n'a pas ces bornes
    atelier.delete(f"/atelier/clients/exemple/cles/{ids[0]}", headers=client)
    assert atelier.post("/atelier/clients/exemple/cles", headers=client, json={"logiciel": "site"}).status_code == 201
    assert atelier.post("/atelier/clients/exemple/cles", headers=MEGGA, json={"logiciel": "site", "par_minute": 600}).status_code == 201


def ensemble(atelier, *demandes):
    """Des demandes parties ensemble, dans une même boucle, comme dans le processus de l'atelier : leurs réponses, dans l'ordre."""
    async def partir():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=atelier.app), base_url="http://atelier") as c:
            return await asyncio.gather(*(c.post(f"/atelier/clients/{ident}/cles", headers=entetes, json={"logiciel": "site"})
                                          for ident, entetes in demandes))
    return asyncio.run(partir())


def ralentir(atelier, monkeypatch, delai):
    """La porte répond après `delai` secondes, comme un conteneur qui se réveille."""
    cles = atelier.porte.cles

    async def lentes(*a, **k):
        await asyncio.sleep(delai)
        return await cles(*a, **k)

    monkeypatch.setattr(atelier.porte, "cles", lentes)


def test_des_creations_simultanees_ne_passent_pas_la_borne(atelier, monkeypatch):
    en_service(atelier)
    en_service(atelier, "voisin", whatsapp={"numero_id": "100000000000077"})
    ralentir(atelier, monkeypatch, 0.01)
    r = ensemble(atelier, *[("exemple", jeton_client(atelier))] * 12, *[("voisin", jeton_client(atelier, "voisin"))] * 2)
    assert sorted(x.status_code for x in r[:12]) == [201] * api.CLES_CLIENT_MAX + [409] * (12 - api.CLES_CLIENT_MAX)
    assert len(atelier.porte.gardees["exemple"]) == api.CLES_CLIENT_MAX
    assert [x.status_code for x in r[12:]] == [201, 201]


def test_un_agent_qui_se_reveille_ne_retient_pas_les_autres(atelier, monkeypatch):
    en_service(atelier)
    en_service(atelier, "voisin", whatsapp={"numero_id": "100000000000077"})
    cles = atelier.porte.cles

    async def lentes(ident, *a, **k):
        await asyncio.sleep(0.3 if ident == "exemple" else 0.01)
        return await cles(ident, *a, **k)

    monkeypatch.setattr(atelier.porte, "cles", lentes)
    ensemble(atelier, ("exemple", jeton_client(atelier)), ("voisin", jeton_client(atelier, "voisin")))
    assert [ident for ident, methode, *_ in atelier.porte.cles_recues if methode == "POST"] == ["voisin", "exemple"]


def test_une_creation_ne_se_fait_pas_apres_son_delai(atelier, monkeypatch):
    """La console cesse d'écouter après l'atelier : une demande restée derrière une autre s'arrête, sans laisser de clé."""
    en_service(atelier)
    ralentir(atelier, monkeypatch, 0.4)  # deux appels par création : la seconde finirait en 1,6 s
    monkeypatch.setattr(routes_cles, "ATTENTE_CLES", 1.2)
    r = ensemble(atelier, *[("exemple", jeton_client(atelier))] * 2)
    assert sorted(x.status_code for x in r) == [201, 504]
    assert len(atelier.porte.gardees["exemple"]) == 1


def test_les_cles_attendent_le_reveil_du_conteneur():
    """Un conteneur endormi répond en 20 à 60 s (porte/src/index.js) ; les autres appels à la porte gardent leur délai."""
    delais = {}

    def repondre(requete: httpx.Request) -> httpx.Response:
        delais[requete.url.path] = requete.extensions["timeout"]["read"]
        return httpx.Response(200, json={"clients": []})

    async def appeler():
        porte = Porte("https://porte.test", ADMIN, transport=httpx.MockTransport(repondre))
        await porte.cles("exemple")
        await porte.etats()

    asyncio.run(appeler())
    assert ATTENTE_CLES > 60
    assert delais == {"/admin/clients/exemple/cles": ATTENTE_CLES, "/admin/clients": 30}


def test_un_refus_du_conteneur_se_dit_simplement(atelier, monkeypatch):
    en_service(atelier)

    async def refuser(*a, **k):
        raise PorteErreur(409, '{"erreur":"clé déjà enregistrée"}')

    monkeypatch.setattr(atelier.porte, "cles", refuser)
    r = atelier.post("/atelier/clients/exemple/cles", headers=jeton_client(atelier), json={"logiciel": "site"})
    assert r.status_code == 409 and "écrivez à MEGGA" in r.json()["erreur"] and "conteneur" not in r.json()["erreur"]


def test_pas_de_cle_avant_la_mise_en_service(atelier):
    nouveau_client(atelier)
    r = atelier.post("/atelier/clients/exemple/cles", headers=MEGGA, json={"logiciel": "dossier"})
    assert r.status_code == 409 and "en service" in r.json()["erreur"]
    assert atelier.porte.cles_recues == []


def test_hors_cloudflare_les_cles_se_creent_chez_le_client(atelier):
    nouveau_client(atelier, id="chez-lui", zone="client", whatsapp={"numero_id": "100000000000078"})
    r = atelier.post("/atelier/clients/chez-lui/cles", headers=MEGGA, json={"logiciel": "dossier"})
    assert r.status_code == 409 and "python -m noyau.cles" in r.json()["erreur"]
    assert atelier.porte.cles_recues == []


def test_un_client_sans_whatsapp_dans_l_atelier(atelier):
    r = atelier.post("/atelier/clients", headers=MEGGA, json={"gabarit": "generaliste", "nom_agent": "Lea",
                                                                "client": {"id": "cabinet", "entreprise": "Cabinet du Lac", "zone": "europe"}})
    assert r.status_code == 201, r.text
    conf = atelier.get("/atelier/clients/cabinet/versions/1", headers=MEGGA).json()["config"]
    assert conf.get("whatsapp") is None


def test_l_image_precedente_ne_recoit_pas_de_configuration_sans_whatsapp():
    from atelier.app import trop_ancienne

    minimum = configuration.SANS_WHATSAPP_SCHEMA
    assert minimum <= stockage.SCHEMA_VERSION  # l'image de ce code sert une configuration sans WhatsApp (depuis la version 2)
    assert trop_ancienne({"version": "0.2.0", "schema": 1}, minimum)
    assert not trop_ancienne({"version": "0.2.0", "schema": 2}, minimum)  # le numéro de version n'y fait rien
    assert not trop_ancienne({"version": "0.4.0", "schema": 3}, minimum)
    for inconnu in (None, {}, {"schema": None}, {"schema": "1"}, {"schema": True}):
        assert not trop_ancienne(inconnu, minimum)  # inconnu : l'installation jugera


# La base : la personne s'élargit (migration 2), lisible par l'image précédente


@pytest.fixture(params=["sqlite"] + (["postgres"] if os.environ.get("TEST_POSTGRES_URL") else []))
def base_neuve(request, tmp_path):
    """Une base à elle seule : sous Postgres, une base créée pour l'essai, puis effacée."""
    if request.param == "sqlite":
        yield f"sqlite:///{tmp_path}/v1.db"
        return
    import uuid

    from sqlalchemy import create_engine, text

    url = os.environ["TEST_POSTGRES_URL"]
    nom = f"essai_{uuid.uuid4().hex[:10]}"
    racine = create_engine(stockage.moteur(url).url, isolation_level="AUTOCOMMIT")
    with racine.connect() as c:
        c.execute(text(f'CREATE DATABASE "{nom}"'))
    try:
        yield url.rsplit("/", 1)[0] + "/" + nom
    finally:
        with stockage._VERROU:
            for cle in [k for k in stockage._MOTEURS if k.endswith("/" + nom)]:
                stockage._MOTEURS.pop(cle).dispose()
        with racine.connect() as c:
            c.execute(text(f'DROP DATABASE IF EXISTS "{nom}" WITH (FORCE)'))
        racine.dispose()


def test_migration_elargit_la_personne(base_neuve):
    base = base_neuve
    e = stockage.moteur(base)
    pg = e.dialect.name == "postgresql"
    stockage.Contacts(base)
    stockage.Fil(base)
    stockage.Rappels(base)
    schema = stockage.SCHEMA if pg else None
    if pg:  # une base de la version 1 : personne en 32 caractères
        with e.begin() as c:
            for table in ("megga_contacts", "megga_rappels", "megga_fil"):
                c.execute(stockage.text(f'ALTER TABLE "{schema}"."{table}" ALTER COLUMN personne TYPE VARCHAR(32)'))
    e2, t = stockage._table_schema(base)
    with e2.begin() as c:
        c.execute(t.delete())
        c.execute(t.insert().values(cle="megga", version=1))
    stockage.Contacts(base).noter("41790000000", 2.0)  # une personne d'avant, gardée
    assert stockage.migrer(base) == stockage.SCHEMA_VERSION  # les étapes 2 à 4
    if pg:
        for table in ("megga_contacts", "megga_rappels", "megga_fil"):
            col = next(c for c in inspect(e).get_columns(table, schema=schema) if c["name"] == "personne")
            assert col["type"].length == stockage.PERSONNE
    longue = api.personne_interne("dossier-patients-ab", "x" * 40)
    stockage.Contacts(base).noter(longue, 1.0)
    assert stockage.Contacts(base).dernier(longue) == 1.0
    assert stockage.Contacts(base).dernier("41790000000") == 2.0
    # L'image précédente démarre encore sur cette base
    assert stockage.migrer(base, version=stockage.SCHEMA_VERSION - 1) == stockage.SCHEMA_VERSION


@pytest.mark.skipif(not os.environ.get("TEST_POSTGRES_URL"), reason="Postgres d'essai absent")
def test_les_cles_sous_postgres():
    url = os.environ["TEST_POSTGRES_URL"]
    c = stockage.ClesApi(url)
    ident, cle, empreinte = api.nouvelle_cle()
    assert c.ajouter(ident, "dossier", empreinte, 5)
    assert not c.ajouter(ident, "dossier", empreinte, 5)
    assert c.par_empreinte(api.empreinte(cle)) == {"id": ident, "logiciel": "dossier", "par_minute": 5, "par_jour": None}
    assert c.retirer(ident) and c.par_empreinte(empreinte) is None


# Seconde relecture


class Lent(FauxAgent):
    async def arun(self, texte, user_id=None, session_id=None, metadata=None):
        self.appels.append((texte, user_id, session_id))
        await asyncio.sleep(5)


def test_un_tour_trop_long_rend_l_excuse_et_libere_la_personne(sqlite):
    t, agent, _, app = agent_api(sqlite, agent=Lent())
    app.state.conversations.delai_api = 0.05
    _, entete = nouvelle_cle(sqlite)
    r = t.post("/api/messages", headers=entete, json={"personne": "p1", "texte": "x"})
    assert r.status_code == 503 and r.json()["erreur"] == "l'agent n'a pas pu répondre"
    asyncio.run(attendre(app)())
    assert stockage.Journal(sqlite).totaux(0)["tour_echec"]["nombre"] == 1
    assert app.state.conversations._verrous == {}  # la personne n'est plus retenue


def test_les_verrous_sont_oublies_apres_le_tour(sqlite):
    t, _, _, app = agent_api(sqlite)
    _, entete = nouvelle_cle(sqlite)
    for i in range(5):
        assert t.post("/api/messages", headers=entete, json={"personne": f"p{i}", "texte": "x"}).status_code == 200
    assert app.state.conversations._verrous == {}


def test_les_tours_d_une_personne_passent_l_un_apres_l_autre():
    from noyau.tour import Conversations

    conv = Conversations(configuration.lire(SANS_WHATSAPP), FauxAgent(), FauxExpediteur())
    actifs, maximum = [], []

    async def tour(i):
        async with conv._a_son_tour("p1"):
            actifs.append(i)
            maximum.append(len(actifs))
            await asyncio.sleep(0.01)
            actifs.remove(i)

    async def tout():
        await asyncio.gather(*(tour(i) for i in range(4)))

    asyncio.run(tout())
    assert max(maximum) == 1 and conv._verrous == {}


def test_le_debit_oublie_les_personnes_silencieuses():
    d = Debit(maximum=2, fenetre=60)
    for i in range(Debit.BALAYAGE - 1):
        d.permis(f"p{i}", 0)
    assert len(d._tours) == Debit.BALAYAGE - 1
    d.permis("nouveau", 100)  # le millième tour balaie ceux sortis de la fenêtre
    assert list(d._tours) == ["nouveau"]
    d.rendre("nouveau")
    assert d.libre("nouveau", 100) and not d._tours["nouveau"]


def test_une_place_de_cle_est_rendue_si_le_tour_n_a_pas_lieu(sqlite):
    t, agent, _, app = agent_api(sqlite)
    _, entete = nouvelle_cle(sqlite, par_minute=1)
    conv = app.state.conversations
    origine = conv.repondre_api

    async def deja_pris(personne, texte, role="public", **_):  # une autre requête de la même personne a pris la dernière place
        return None

    conv.repondre_api = deja_pris
    assert t.post("/api/messages", headers=entete, json={"personne": "p1", "texte": "x"}).status_code == 429
    conv.repondre_api = origine
    assert t.post("/api/messages", headers=entete, json={"personne": "p2", "texte": "x"}).status_code == 200


def test_un_agent_sans_whatsapp_annule_les_rappels_d_avant(sqlite):
    t, _, _, app = agent_api(sqlite, rappels=stockage.Rappels(sqlite))
    rappels = stockage.Rappels(sqlite)
    ident = rappels.ajouter("41790000000", 1.0, "appeler le notaire")
    r = t.post("/interne/rappels", headers={"x-megga-interne": "interne"})
    assert r.json()["echec"] == 1 and r.json()["prochain"] is None
    assert rappels.lister("41790000000") == [] and rappels.en_attente() == 0
    asyncio.run(attendre(app)())
    assert stockage.Journal(sqlite).alertes(0)[0]["detail"] == "sans WhatsApp"
    assert ident


def test_un_rappel_en_echec_est_retente_dans_5_minutes(sqlite):
    class EnPanne(FauxExpediteur):
        async def texte(self, vers, texte):
            raise RuntimeError("Meta injoignable")

    agent = FauxAgent()
    app = creer({"CLIENT_CONFIG": json.dumps(CONF), "DATABASE_URL": sqlite, "INTERNE_TOKEN": "interne"}, agent=agent,
                expediteur=EnPanne(), rappels=stockage.Rappels(sqlite), contacts=stockage.Contacts(sqlite))
    stockage.Contacts(sqlite).noter("41790000000", time.time())  # dans les 24 heures
    stockage.Rappels(sqlite).ajouter("41790000000", time.time() - 60, "appeler")
    r = TestClient(app).post("/interne/rappels", headers={"x-megga-interne": "interne"}).json()
    assert r["echec"] == 1 and r["prochain"] >= time.time() + 290
    # Encore en échec un jour après son heure : abandonné, plus retenté (relecture du 16.11.2026, I10)
    ancien = stockage.Rappels(sqlite).ajouter("41790000000", time.time() - 25 * 3600, "rappeler")
    TestClient(app).post("/interne/rappels", headers={"x-megga-interne": "interne"})
    assert [l["id"] for l in stockage.Rappels(sqlite).lister("41790000000") if l["id"] == ancien] == []


def test_la_commande_ne_montre_pas_une_cle_non_enregistree(sqlite, monkeypatch):
    monkeypatch.setattr(stockage.ClesApi, "ajouter", lambda *a, **k: False)
    lignes = []
    assert cles.principal(["creer", "dossier"], {"DATABASE_URL": sqlite}, lignes.append) == 1
    assert lignes == ["La clé n'a pas pu être enregistrée : réessayez."]
