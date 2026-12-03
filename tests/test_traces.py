"""Lot 1 du plan Agno : les traces d'un tour (la structure seule), leur purge, leur effacement, nos diagnostics."""

import asyncio
import json
import time
from types import SimpleNamespace

import jwt
import pytest
from agno.agent import Agent
from agno.models.openai import OpenAIChat
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from openai.types.chat import ChatCompletion
from sqlalchemy import create_engine, text

from noyau import app as noyau_app, effacement, stockage, traces
from noyau.app import creer
from test_app import FauxExpediteur
from test_effacement import CLE
from test_lot6_api import SANS_WHATSAPP, nouvelle_cle

SECRET = "sk-ant-api03-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"


def heure_de_zurich() -> str:
    """L'heure à Zurich."""
    return f"Il est midi. {SECRET}"  # un outil qui laisse filer un secret : masqué aussi


def completion(n: int, appels=(("heure_de_zurich", "{}"),)) -> ChatCompletion:
    """La réponse d'un modèle compatible OpenAI : les appels d'outils, puis le texte."""
    if n == 1 and appels:
        message = {"role": "assistant", "content": None, "tool_calls": [
            {"id": f"appel-{i}", "type": "function", "function": {"name": nom, "arguments": args}}
            for i, (nom, args) in enumerate(appels)]}
    else:
        message = {"role": "assistant", "content": "Il est midi."}
    return ChatCompletion.model_validate({"id": f"c{n}", "object": "chat.completion", "created": 0, "model": "faux",
                                          "choices": [{"index": 0, "finish_reason": "stop", "message": message}]})


class FauxClient:
    """Le client d'un modèle, sans réseau : le modèle passe par les vraies méthodes d'Agno, que l'instrumentation suit."""

    def __init__(self, appels):
        self.n = 0
        self.appels = appels
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self.creer))

    async def creer(self, **_):
        self.n += 1
        return completion(self.n, self.appels)


def modele_outil(appels=(("heure_de_zurich", "{}"),)):
    client = FauxClient(appels)
    m = OpenAIChat(id="faux", api_key="essai")
    m.get_async_client = lambda: client
    return m


NOM, TELEPHONE, IBAN = "Marguerite Duplessis", "+41 79 555 12 34", "CH93 0076 2011 6238 5295 7"
PERSONNE = "dossier-41795551234"  # un identifiant d'API (il lui faut une lettre) qui porte le numéro


@pytest.fixture(autouse=True)
def sans_cle_jwt(monkeypatch):
    monkeypatch.setenv("JWT_VERIFICATION_KEY", "x")  # noté, pour que la fin de l'essai rende l'environnement d'avant
    monkeypatch.delenv("JWT_VERIFICATION_KEY")


def serveur(tmp_path, appels=(("heure_de_zurich", "{}"),), outils=(heure_de_zurich,), nom=None, **env):
    url = f"sqlite:///{tmp_path}/client.db"
    agent = Agent(id="exemple", name=nom, model=modele_outil(appels), tools=list(outils), db=stockage.base_agno(url), telemetry=False)
    app = creer({"CLIENT_CONFIG": json.dumps(SANS_WHATSAPP), "DATABASE_URL": url, "INTERNE_TOKEN": "interne", **env},
                agent=agent, expediteur=FauxExpediteur(), attente=0.01)
    return TestClient(app), url, agent.db


def un_tour(t, url, personne=PERSONNE, vider=True):
    _, entete = nouvelle_cle(url)
    texte = f"Je suis {NOM}, {TELEPHONE}, IBAN {IBAN}, ma clé {SECRET}. Quelle heure ?"
    assert t.post("/api/messages", headers=entete, json={"personne": personne, "texte": texte}).status_code == 200
    if vider:
        traces.vider()


def lignes(url, table):
    """Les lignes d'une table, aucune si elle n'existe pas (rien n'y a jamais été écrit)."""
    with create_engine(url).connect() as c:
        if not c.execute(text("select 1 from sqlite_master where type = 'table' and name = :n"), {"n": table}).first():
            return []
        return [dict(l) for l in c.execute(text(f"select * from {table}")).mappings()]


def test_un_tour_ne_laisse_que_la_structure(tmp_path):
    t, url, _ = serveur(tmp_path)
    un_tour(t, url)
    spans, traces_ = lignes(url, "agno_spans"), lignes(url, "agno_traces")
    genres = {json.loads(s["attributes"]).get("openinference.span.kind") for s in spans}
    assert {"AGENT", "LLM", "TOOL"} <= genres
    assert len({s["trace_id"] for s in spans}) == 1 and len(traces_) == 1  # un même trace_id
    assert traces_[0]["user_id"] is None and traces_[0]["session_id"] is None and traces_[0]["run_id"]
    outil = next(json.loads(s["attributes"]) for s in spans if s["name"] == "heure_de_zurich")
    assert outil["tool.name"] == "heure_de_zurich"
    assert any(json.loads(s["attributes"]).get("llm.model_name") == "faux" for s in spans)
    brut = json.dumps([spans, traces_], ensure_ascii=False, default=str)
    for interdit in (NOM, "Duplessis", TELEPHONE, "555 12 34", PERSONNE, "5551234", IBAN, "CH93", SECRET, "sk-ant", "Il est midi", "Quelle heure"):
        assert interdit not in brut, interdit


def test_le_masquage_en_filet_ouvre_le_json():
    v = json.dumps({"a": [f"clé {SECRET}"]})
    assert SECRET not in traces.masquer(v) and json.loads(traces.masquer(v))["a"][0].startswith("clé ")
    assert traces.structure({"input.value": "x", "tool.name": SECRET, "llm.token_count.total": 3}) == {
        "tool.name": "[masqué]", "llm.token_count.total": 3}


def test_purge_une_vieille_trace_et_ses_spans_meme_recents(tmp_path):
    t, url, base = serveur(tmp_path)
    un_tour(t, url)
    un_tour(t, url, personne="autre")
    assert traces.purger(base, jours=30) == 0
    vieille, recente = [l["trace_id"] for l in lignes(url, "agno_traces")]
    with create_engine(url).begin() as c:  # une seule trace vieillie ; ses spans restent récents
        c.execute(text("update agno_traces set created_at = '2000-01-01T00:00:00+00:00' where trace_id = :t"), {"t": vieille})
    assert traces.purger(base, jours=30) == 1
    assert [l["trace_id"] for l in lignes(url, "agno_traces")] == [recente]
    restes = {s["trace_id"] for s in lignes(url, "agno_spans")}
    assert restes == {recente} and len(lignes(url, "agno_spans")) >= 2


def outil_qui_casse() -> str:
    """Un outil en panne."""
    raise ValueError(f"{NOM} au {TELEPHONE} introuvable")


def outil_type(age: int) -> str:
    """Un outil qui attend un nombre."""
    return str(age)


def test_le_texte_des_erreurs_ne_reste_pas(tmp_path):
    mauvais = json.dumps({"age": {"nom": NOM, "tel": TELEPHONE}})
    t, url, _ = serveur(tmp_path, appels=(("outil_qui_casse", "{}"), ("outil_type", mauvais)), outils=(outil_qui_casse, outil_type))
    un_tour(t, url)
    spans = lignes(url, "agno_spans")
    assert {s["name"] for s in spans} >= {"outil_qui_casse", "outil_type"}
    assert any(s["status_code"] == "ERROR" for s in spans if s["name"] == "outil_qui_casse")
    assert all(s["status_message"] is None for s in spans)
    brut = json.dumps([spans, lignes(url, "agno_traces")], ensure_ascii=False, default=str)
    for interdit in (NOM, "Duplessis", TELEPHONE, "555 12 34", "introuvable"):
        assert interdit not in brut, interdit


def test_les_agents_annexes_ne_sont_pas_traces(tmp_path, monkeypatch):
    t, url, _ = serveur(tmp_path)
    monkeypatch.setattr(noyau_app, "modele", lambda *a, **k: modele_outil(appels=()))
    conf = noyau_app.configuration.lire("clients/exemple.yaml")
    async def annexes():
        await noyau_app._reecriture(conf, {})("Bonjour")
        await noyau_app._resumeur(conf, {})("Résume.", "Bonjour")
        await noyau_app._juge(conf, {})("Bonjour", "sobre")
        await noyau_app._descripteur(conf, {})([])
        traces.vider()
    asyncio.run(annexes())
    traces.vider()
    assert lignes(url, "agno_spans") == [] and lignes(url, "agno_traces") == []
    un_tour(t, url)  # le témoin : l'agent principal, lui, est tracé
    assert lignes(url, "agno_traces")


def test_effacer_juste_apres_un_tour_sans_attendre_l_export(tmp_path):
    t, url, _ = serveur(tmp_path)
    un_tour(t, url, vider=False)  # les spans attendent encore leur lot (5 s)
    r = t.post("/interne/effacer", headers={"x-megga-interne": "interne"}, json={"personne": f"api:dossier:{PERSONNE}"})
    assert r.status_code in (200, 503)  # 503 : la recopie de la base n'est pas confirmée, hors Litestream
    traces.vider()
    assert lignes(url, "agno_traces") == [] and lignes(url, "agno_spans") == []


def test_fastapi_ne_trace_pas_les_requetes(tmp_path):
    t, _, _ = serveur(tmp_path)
    assert traces.actives()
    assert not t.app._native_telemetry.enabled()


def test_traces_coupees(tmp_path):
    t, url, base = serveur(tmp_path, TRACES="non")
    with t:
        r = t.get("/interne/diagnostics", headers={"x-megga-interne": "interne"}).json()
    assert next(c for c in r["controles"] if c["nom"] == "traces") == {"nom": "traces", "statut": "PASS", "detail": "coupées"}
    assert traces.purger(base) == 0
    with create_engine(url).connect() as c:
        noms = {n for (n,) in c.execute(text("select name from sqlite_master where type = 'table'"))}
    assert "agno_traces" not in noms and "agno_spans" not in noms


def test_une_seule_base_de_traces_par_processus(tmp_path):
    autre = stockage.base_agno(f"sqlite:///{tmp_path}/autre.db")
    serveur(tmp_path)
    assert traces.activer(stockage.base_agno(f"sqlite:///{tmp_path}/client.db"))  # la même base : rien ne change
    with pytest.raises(RuntimeError, match="une autre base"):
        traces.activer(autre)
    traces.remettre_a_zero()
    assert traces.activer(autre)


def test_traces_jours():
    assert traces.jours(None) == 30 and traces.jours("7") == 7 and traces.jours("365") == 365
    for faux in ("0", "366", "-3", "trente", "1.5"):
        assert traces.jours(faux) == 30


@pytest.mark.parametrize("rejeu", [False, True])
def test_l_effacement_emporte_les_traces_et_leurs_spans(tmp_path, rejeu):
    t, url, _ = serveur(tmp_path)
    un_tour(t, url)
    un_tour(t, url, personne="autre")
    personne = f"api:dossier:{PERSONNE}"
    assert len(lignes(url, "agno_traces")) == 2
    if rejeu:
        assert effacement.rejouer(url, CLE, [effacement.empreinte(CLE, personne)])["effacees"] == 1
    else:
        comptes = effacement.effacer(url, personne)
        assert comptes["agno_traces"] == 1 and comptes["agno_spans"] >= 3 and comptes["agno_runs"] == 1
    restes = lignes(url, "agno_traces")
    assert len(restes) == 1  # celle de l'autre personne reste
    assert {s["trace_id"] for s in lignes(url, "agno_spans")} == {restes[0]["trace_id"]}
    for table in ("agno_runs", "agno_sessions"):
        assert not [l for l in lignes(url, table) if PERSONNE in json.dumps(l, default=str)]


def test_diagnostics(tmp_path):
    traces.DERNIERE_PURGE = None
    t, url, base = serveur(tmp_path, ANTHROPIC_API_KEY="cle-anthropic-essai", DEEPSEEK_API_KEY="cle-deepseek-essai")
    with t:  # le démarrage lance la purge
        assert t.get("/interne/diagnostics").status_code == 401
        for _ in range(100):  # la purge du démarrage tourne sur un fil à part
            r = t.get("/interne/diagnostics", headers={"x-megga-interne": "interne"})
            if r.json()["controles"][2]["detail"] != "jamais":
                break
            time.sleep(0.02)
        assert "cle-anthropic-essai" not in r.text and "cle-deepseek-essai" not in r.text
        d = {c["nom"]: c for c in r.json()["controles"]}
        assert {n: c["statut"] for n, c in d.items()} == {"base": "PASS", "traces": "PASS", "purge": "PASS",
                                                          "modele_principal": "PASS", "modele_secours": "PASS", "outils": "PASS"}
        assert r.json()["statut"] == "PASS" and d["outils"]["detail"] == "1"
        (tmp_path / "client.db").unlink()
        (tmp_path / "client.db").mkdir()  # la base devient illisible
        stockage.moteur(url).dispose()
        r = t.get("/interne/diagnostics", headers={"x-megga-interne": "interne"}).json()
        assert r["statut"] == "FAIL"
        assert next(c for c in r["controles"] if c["nom"] == "base") == {"nom": "base", "statut": "FAIL", "detail": "OperationalError"}


def test_sans_cle_ni_routes_d_agentos(tmp_path):
    t, _, _ = serveur(tmp_path)
    assert t.get("/traces").status_code == 404
    assert t.get("/sante").status_code == 200


def test_avec_cle_et_jeton_l_api_d_agentos_repond(tmp_path):
    privee = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    publique = privee.public_key().public_bytes(serialization.Encoding.PEM,
                                                serialization.PublicFormat.SubjectPublicKeyInfo).decode()
    t, _, _ = serveur(tmp_path, JWT_VERIFICATION_KEY=publique)
    jeton = jwt.encode({"sub": "console", "scopes": ["agent_os:admin"], "exp": int(time.time()) + 300}, privee, algorithm="RS256")
    assert t.get("/traces").status_code == 401
    assert t.get("/traces", headers={"authorization": f"Bearer {jeton}"}).status_code == 200


async def outil_lent() -> str:
    """Un outil plus lent que le délai de l'API."""
    await asyncio.sleep(1.5)
    return "ok"


def sans_run_id(url):
    return [l for l in lignes(url, "agno_traces") if not l["run_id"]]


def test_un_tour_coupe_par_le_delai_n_ecrit_rien(tmp_path):
    t, url, _ = serveur(tmp_path, appels=(("outil_lent", "{}"),), outils=(outil_lent,))
    t.app.state.conversations.delai_api = 0.3
    _, entete = nouvelle_cle(url)
    t.post("/api/messages", headers=entete, json={"personne": PERSONNE, "texte": f"{NOM} ?"})
    time.sleep(2)  # le tour coupé finit quand même, en fond
    traces.vider()
    assert lignes(url, "agno_traces") == [] and lignes(url, "agno_spans") == []
    effacement.effacer(url, f"api:dossier:{PERSONNE}")
    assert lignes(url, "agno_traces") == [] and lignes(url, "agno_spans") == []


VU_PENDANT = []


async def outil_qui_regarde() -> str:
    """Pendant le tour : les spans déjà finis partent, mais attendent leur racine hors de la base."""
    await asyncio.to_thread(traces.vider)
    VU_PENDANT.append(len(lignes(URL_COURANTE[0], "agno_spans")))
    return "ok"


URL_COURANTE = []


def test_les_enfants_attendent_leur_racine(tmp_path):
    t, url, _ = serveur(tmp_path, appels=(("outil_qui_regarde", "{}"),), outils=(outil_qui_regarde,))
    URL_COURANTE[:] = [url]
    VU_PENDANT.clear()
    un_tour(t, url)
    assert VU_PENDANT == [0]  # le premier appel du modèle était fini et exporté, rien n'était écrit
    spans = lignes(url, "agno_spans")
    assert len(spans) >= 4 and {s["trace_id"] for s in spans} == {lignes(url, "agno_traces")[0]["trace_id"]}
    assert not sans_run_id(url) and traces._MASQUEE.attente == {}


async def outil_debordant() -> str:
    """Pendant le tour, d'autres tours le poussent hors du tri (débordement)."""
    await asyncio.to_thread(traces.vider)
    for i in range(traces._TRI.GARDE + 1):
        traces._TRI.gardees[format(i + 1, "032x")] = None
        while len(traces._TRI.gardees) > traces._TRI.GARDE:
            traces._TRI.gardees.popitem(last=False)
    return "ok"


def test_debordement_du_tri_rien_de_partiel(tmp_path, monkeypatch):
    monkeypatch.setattr(traces._TRI, "GARDE", 2)
    t, url, _ = serveur(tmp_path, appels=(("outil_debordant", "{}"),), outils=(outil_debordant,))
    un_tour(t, url)
    assert lignes(url, "agno_traces") == [] and lignes(url, "agno_spans") == []
    assert traces._MASQUEE.attente == {}


def test_la_purge_emporte_les_spans_orphelins_et_vieux(tmp_path):
    t, url, base = serveur(tmp_path)
    un_tour(t, url)
    un_tour(t, url, personne="autre")
    une, autre = [l["trace_id"] for l in lignes(url, "agno_traces")]
    vieux = next(s["span_id"] for s in lignes(url, "agno_spans") if s["trace_id"] == autre)
    with create_engine(url).begin() as c:
        c.execute(text("delete from agno_traces where trace_id = :t"), {"t": une})  # ses spans deviennent orphelins
        c.execute(text("update agno_spans set created_at = '2000-01-01T00:00:00+00:00' where span_id = :s"), {"s": vieux})
    assert traces.purger(base, jours=30) == 0  # aucune trace vieille
    restes = lignes(url, "agno_spans")
    assert restes and {s["trace_id"] for s in restes} == {autre} and vieux not in {s["span_id"] for s in restes}


def test_le_nom_de_l_agent_ne_reste_pas(tmp_path):
    t, url, _ = serveur(tmp_path, nom="Marguerite Duplessis")
    un_tour(t, url)
    noms = {s["name"] for s in lignes(url, "agno_spans")}
    assert "agent.arun" in noms and lignes(url, "agno_traces")[0]["name"] == "agent.arun"
    brut = json.dumps([lignes(url, "agno_spans"), lignes(url, "agno_traces")], ensure_ascii=False, default=str)
    assert "Marguerite" not in brut and "Duplessis" not in brut


def test_remettre_a_zero_vide_le_tri():
    traces._TRI.gardees["0" * 32] = None
    traces._MASQUEE.attente["0" * 32] = []
    traces.remettre_a_zero()
    assert not traces._TRI.gardees and not traces._MASQUEE.attente
