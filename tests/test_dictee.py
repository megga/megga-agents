"""La dictée en direct de la gestion (étape 6 des notes, 14.12.2026) : POST /site/dictee rend un jeton de Scribe Realtime pris
avec la clé ElevenLabs du conteneur, POST /site/dictee/propre un texte dicté remis au propre par le modèle principal. Ni
ElevenLabs ni le modèle ne sont appelés : des doublures, qui notent ce qui sortirait."""

import json
import logging
from urllib.parse import parse_qs, urlsplit

import httpx
from fastapi.testclient import TestClient

from noyau import dictee
from noyau.app import _redactrice, creer
from noyau.dictee_consigne import CONSIGNE
from noyau.voix import Voie
from test_app import FauxAgent
from test_lot7_4 import CLE_SITE, CONF_WA, FauxExp, GREG, SECRET

CLE = {"authorization": f"Bearer {CLE_SITE}"}
CLE_ELEVEN = "sk_eleven_secrete_0123456789"
JETON = "jt_unique-0123456789_abc"


class FauxEleven:
    """ElevenLabs : note chaque requête, rend `reponse`."""

    def __init__(self, reponse=None):
        self.requetes: list[httpx.Request] = []
        self.reponse = reponse or (lambda r: httpx.Response(200, json={"token": JETON}))

    def __call__(self, r: httpx.Request) -> httpx.Response:
        self.requetes.append(r)
        return self.reponse(r)


def monter(tmp_path, eleven=None, redacteur=None, site=True, voix=True):
    env = {"CLIENT_CONFIG": json.dumps(CONF_WA.model_dump(mode="json")), "DATABASE_URL": f"sqlite:///{tmp_path}/a.db",
           "META_APP_SECRET": SECRET, "INTERNE_TOKEN": "interne", "GESTIONNAIRES": json.dumps({GREG: "greg@agence.ch"})}
    if site:
        env["SITE_CLE"] = CLE_SITE
    eleven = eleven or FauxEleven()
    voie = Voie(CLE_ELEVEN, CONF_WA.voix, client=httpx.AsyncClient(transport=httpx.MockTransport(eleven))) if voix else None
    redacteur = redacteur or FauxAgent("Rappeler Mme Dupont demain.")
    agents = {n: FauxAgent(f"réponse de {n}.") for n in ("gestionnaire", "partenaire", "visiteur")}
    app = creer(env, agent=FauxAgent("public"), agents=agents, expediteur=FauxExp(), voie=voie, attente=0.01,
                remettre=dictee.remise(lambda: redacteur))
    return TestClient(app), eleven, redacteur


# Les mots-clés


def test_les_mots_cles_nettoyes_et_bornes():
    assert dictee.mots_retenus(None) == [] and dictee.mots_retenus("Dupont") == []
    assert dictee.mots_retenus(["  Dupont ", "dupont", "DUPONT", "Conches", 3, None, "", "   ", "Chêne-Bougeries"]) == [
        "Dupont", "Conches", "Chêne-Bougeries"]
    assert dictee.mots_retenus(["Mme  de\tla Rive"]) == ["Mme de la Rive"]
    # 5 mots et 50 caractères par terme ; aucun des caractères refusés par ElevenLabs
    assert dictee.mots_retenus(["un deux trois quatre cinq", "un deux trois quatre cinq six", "a" * 50, "a" * 51]) == [
        "un deux trois quatre cinq", "a" * 50]
    assert dictee.mots_retenus([f"x{c}y" for c in "<>{}[]\\"] + ["R&D"]) == ["R&D"]
    # 100 termes au plus, l'ordre gardé
    cent = dictee.mots_retenus([f"nom{i}" for i in range(150)])
    assert cent == [f"nom{i}" for i in range(100)]
    # 1 000 caractères en tout : ce qui dépasse est coupé
    longs = dictee.mots_retenus([f"{i:02d}" + "b" * 48 for i in range(30)])
    assert len(longs) == 20 and sum(map(len, longs)) == 1000 and longs[0].startswith("00")


def test_l_adresse_porte_le_jeton_encode():
    a = dictee.adresse("https://api.eu.residency.elevenlabs.io", "a/b+c=d&e")
    p = urlsplit(a)
    assert (p.scheme, p.netloc, p.path) == ("wss", "api.eu.residency.elevenlabs.io", "/v1/speech-to-text/realtime")
    assert parse_qs(p.query) == {"model_id": ["scribe_v2_realtime"], "audio_format": ["pcm_16000"], "commit_strategy": ["vad"],
                                 "token": ["a/b+c=d&e"]}
    assert "token=a%2Fb%2Bc%3Dd%26e" in a


# POST /site/dictee


def test_le_jeton_et_son_adresse(tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    t, eleven, _ = monter(tmp_path)
    with t:
        r = t.post("/site/dictee", json={"mots": ["Dupont", "dupont", "Conches", "a<b"]}, headers=CLE)
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    corps = r.json()
    assert set(corps) == {"jeton", "adresse", "mots", "duree"}
    assert corps["jeton"] == JETON and corps["mots"] == ["Dupont", "Conches"] and corps["duree"] == 300
    p = urlsplit(corps["adresse"])
    assert p.scheme == "wss" and p.netloc == urlsplit(CONF_WA.voix.serveur).netloc
    assert parse_qs(p.query)["token"] == [JETON] and parse_qs(p.query)["model_id"] == ["scribe_v2_realtime"]
    # Une requête à ElevenLabs : la bonne route, la durée, la clé dans l'en-tête, jamais dans l'adresse
    (q,) = eleven.requetes
    assert q.method == "POST" and q.url.path == "/v1/single-use-token/realtime_scribe"
    assert dict(q.url.params) == {"max_session_duration_seconds": "300"}
    assert q.headers["xi-api-key"] == CLE_ELEVEN and CLE_ELEVEN not in str(q.url)
    assert CLE_ELEVEN not in caplog.text and JETON not in caplog.text and "jt_unique" not in caplog.text
    assert dict(parse_qs(p.query)) == {"model_id": ["scribe_v2_realtime"], "audio_format": ["pcm_16000"],
                                       "commit_strategy": ["vad"], "token": [JETON]}


def test_sans_mots_et_corps_vide(tmp_path):
    t, *_ = monter(tmp_path)
    with t:
        r = t.post("/site/dictee", json={}, headers=CLE)
        assert r.status_code == 200 and r.json()["mots"] == []
        assert t.post("/site/dictee", json={"mots": None}, headers=CLE).json()["mots"] == []


def test_le_jeton_refuse(tmp_path):
    t, eleven, _ = monter(tmp_path)
    with t:
        assert t.post("/site/dictee", json={}).status_code == 401
        assert t.post("/site/dictee", json={}, headers={"authorization": "Bearer " + "x" * 40}).status_code == 401
        assert t.post("/site/dictee", content=b"pas du json", headers=CLE).status_code == 400
        assert t.post("/site/dictee", content=b"[1]", headers=CLE).status_code == 400
        assert t.post("/site/dictee", json={"mots": "Dupont"}, headers=CLE).status_code == 400
        assert t.post("/site/dictee", content=b'{"mots": ["' + b"a" * 20_000 + b'"]}', headers=CLE).status_code == 413
    assert eleven.requetes == []  # aucun refus n'appelle ElevenLabs
    (tmp_path / "b").mkdir()
    t, eleven, _ = monter(tmp_path / "b", site=False)
    with t:
        assert t.post("/site/dictee", json={}, headers=CLE).status_code == 404
    (tmp_path / "c").mkdir()
    t, *_ = monter(tmp_path / "c", voix=False)
    with t:
        assert t.post("/site/dictee", json={}, headers=CLE).status_code == 404  # pas de clé ElevenLabs


def test_elevenlabs_en_erreur(tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    reponses = [
        lambda r: httpx.Response(401, json={"detail": {"message": f"clé {CLE_ELEVEN} refusée"}}),
        lambda r: httpx.Response(500, text="panne"),
        lambda r: httpx.Response(200, json={"autre": 1}),
        lambda r: httpx.Response(200, text="pas du json"),
        lambda r: httpx.Response(200, json={"token": ""}),
        lambda r: httpx.Response(200, json={"token": "court"}),
        lambda r: httpx.Response(200, json={"token": "abc&model_id=autre"}),
        lambda r: httpx.Response(200, json={"token": "a" * 201}),
        lambda r: httpx.Response(200, json={"token": 12345678}),
    ]

    def coupe(r):
        raise httpx.ConnectError("injoignable", request=r)

    for i, reponse in enumerate([*reponses, coupe]):
        (tmp_path / str(i)).mkdir()
        t, *_ = monter(tmp_path / str(i), eleven=FauxEleven(reponse))
        with t:
            r = t.post("/site/dictee", json={"mots": ["Dupont"]}, headers=CLE)
        assert r.status_code == 502 and r.json() == {"erreur": "dictée indisponible"}, i
        assert r.headers["cache-control"] == "no-store"
    assert "dictée : pas de jeton" in caplog.text
    assert CLE_ELEVEN not in caplog.text and "panne" not in caplog.text  # le statut seul, jamais la réponse


# POST /site/dictee/propre


def test_le_texte_remis_au_propre(tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    redacteur = FauxAgent("  Rappeler Mme Dupont demain à Conches.\n")
    t, eleven, _ = monter(tmp_path, redacteur=redacteur)
    with t:
        r = t.post("/site/dictee/propre", json={"texte": " euh rappeler madame dupond demain euh à conches ",
                                                "mots": ["Dupont", "Conches", "DUPONT", "x{y"]}, headers=CLE)
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    assert r.json() == {"texte": "Rappeler Mme Dupont demain à Conches."}
    # La consigne à part ; le texte dicté et les mots retenus, en données
    (demande, *_), = redacteur.appels
    assert "<dictee>\neuh rappeler madame dupond demain euh à conches\n</dictee>" in demande
    assert "<mots_cles>\nDupont\nConches\n</mots_cles>" in demande
    assert eleven.requetes == []  # la remise au propre n'appelle pas ElevenLabs
    assert "dupond" not in caplog.text  # le texte dicté ne va pas au journal


def test_la_remise_au_propre_sert_sans_clé_elevenlabs(tmp_path):
    t, *_ = monter(tmp_path, voix=False)
    with t:
        assert t.post("/site/dictee/propre", json={"texte": "Rappeler Mme Dupont."}, headers=CLE).status_code == 200


def test_le_texte_refuse(tmp_path):
    t, _, redacteur = monter(tmp_path)
    with t:
        assert t.post("/site/dictee/propre", json={"texte": "x"}).status_code == 401
        assert t.post("/site/dictee/propre", content=b"{", headers=CLE).status_code == 400
        for corps in ({}, {"texte": ""}, {"texte": "   \n "}, {"texte": 12}, {"texte": "a" * 10_001},
                      {"texte": "Bonjour.", "mots": "Dupont"}):
            assert t.post("/site/dictee/propre", json=corps, headers=CLE).status_code == 400, corps
        # 10 000 caractères passent, même de plusieurs octets (le corps porte jusqu'à 64 Kio)
        assert t.post("/site/dictee/propre", json={"texte": "’" * 10_000}, headers=CLE).status_code == 200
        assert t.post("/site/dictee/propre", content=b'{"texte": "' + b"a" * 70_000 + b'"}', headers=CLE).status_code == 413
    assert len(redacteur.appels) == 1
    (tmp_path / "b").mkdir()
    t, *_ = monter(tmp_path / "b", site=False)
    with t:
        assert t.post("/site/dictee/propre", json={"texte": "Bonjour."}, headers=CLE).status_code == 404


def test_la_sortie_du_modele_refusee(tmp_path):
    texte = "Rappeler Mme Dupont demain."  # 27 caractères : 240 au plus en sortie
    for i, redacteur in enumerate([FauxAgent(""), FauxAgent("   \n"), FauxAgent(None), FauxAgent("Texte.", statut="ERROR"),
                                   FauxAgent("Texte.", statut="CANCELLED"), FauxAgent(erreur=RuntimeError("panne")),
                                   FauxAgent("a" * 241)]):
        (tmp_path / str(i)).mkdir()
        t, *_ = monter(tmp_path / str(i), redacteur=redacteur)
        with t:
            r = t.post("/site/dictee/propre", json={"texte": texte}, headers=CLE)
        assert r.status_code == 502 and r.json() == {"erreur": "texte non remis au propre"}, i
        assert r.headers["cache-control"] == "no-store"
    (tmp_path / "juste").mkdir()
    t, *_ = monter(tmp_path / "juste", redacteur=FauxAgent("a" * 240))
    with t:
        assert t.post("/site/dictee/propre", json={"texte": texte}, headers=CLE).json() == {"texte": "a" * 240}


def test_la_redactrice_prend_le_modele_principal_et_la_consigne():
    agent = _redactrice(CONF_WA, {"ANTHROPIC_API_KEY": "cle-essai"})
    assert agent.model.id == CONF_WA.modeles.principal
    assert agent.instructions == [CONSIGNE] and agent.tools in (None, [])


def test_une_cle_fausse_n_appelle_ni_elevenlabs_ni_le_modele(tmp_path):
    t, eleven, redacteur = monter(tmp_path)
    with t:
        for cle in ("", "Bearer court", "Bearer " + "x" * 40, f"Basic {CLE_SITE}"):
            assert t.post("/site/dictee", json={"mots": ["Dupont"]}, headers={"authorization": cle}).status_code == 401
            assert t.post("/site/dictee/propre", json={"texte": "Bonjour."}, headers={"authorization": cle}).status_code == 401
    assert eleven.requetes == [] and redacteur.appels == []


def test_un_nombre_absent_de_la_dictee_est_refuse(tmp_path):
    texte = "Visite le 12 à 14 h 30, prix 1 200 000 francs, 3,5 pièces."
    for i, (sortie, statut) in enumerate([
        ("Visite le 12 à 14 h 30, prix 1 200 000 francs, 3,5 pièces.", 200),
        ("Visite le 12 à 14 h 30, prix 1\u202f200\u202f000 francs, 3,5 pièces.", 200),  # insécables : même nombre
        ("Visite le 12 à 14 h 30, prix 1 200 000 francs.", 502),  # un nombre retiré
        ("Visite le 12 à 14 h 30, prix 1 200 000 francs, 35 pièces.", 502),  # la virgule décimale perdue
        ("Visite le 13 à 14 h 30, prix 1 200 000 francs, 3,5 pièces.", 502),
        ("Visite le 12 à 14 h 30, prix 1 250 000 francs, 3,5 pièces.", 502),
        ("Visite le 12 à 14 h 30, prix 1 200 000 francs, 3,5 pièces, 2 parkings.", 502),
    ]):
        (tmp_path / str(i)).mkdir()
        t, *_ = monter(tmp_path / str(i), redacteur=FauxAgent(sortie))
        with t:
            assert t.post("/site/dictee/propre", json={"texte": texte}, headers=CLE).status_code == statut, sortie
    for i, (dicte, sortie, statut) in enumerate([
        ("Prix 1,25 million.", "Prix 125 millions.", 502),
        ("Prix 125 millions.", "Prix 1,25 million.", 502),
        ("Cherche 2 3 chambres.", "Cherche 2 ou 3 chambres.", 200),
    ]):
        (tmp_path / f"d{i}").mkdir()
        t, *_ = monter(tmp_path / f"d{i}", redacteur=FauxAgent(sortie))
        with t:
            assert t.post("/site/dictee/propre", json={"texte": dicte}, headers=CLE).status_code == statut, sortie
    # Un nombre d'un mot-clé (une adresse, un nom de résidence) compte comme dicté ; absent de la sortie, il ne manque pas
    (tmp_path / "mots").mkdir()
    t, *_ = monter(tmp_path / "mots", redacteur=FauxAgent("Rendez-vous au Parc 2000."))
    with t:
        assert t.post("/site/dictee/propre", json={"texte": "Rendez-vous au parc deux mille.", "mots": ["Parc 2000", "Tour 44"]},
                      headers=CLE).status_code == 200


def test_les_debits_du_jeton(tmp_path, monkeypatch):
    """6 jetons sur 5 minutes par compte, 12 pour le client ; 4 par minute et 30 par heure par compte (Julien, 14.12.2026)."""
    horloge = [1000.0]
    monkeypatch.setattr("noyau.garde.time.monotonic", lambda: horloge[0])
    t, eleven, _ = monter(tmp_path)
    greg, julien = {**CLE, "x-gestion-compte": "greg@agence.ch"}, {**CLE, "x-gestion-compte": "julien@agence.ch"}
    with t:
        # 4 par minute par compte ; l'autre courtier n'est pas bloqué
        for _ in range(4):
            assert t.post("/site/dictee", json={}, headers=greg).status_code == 200
        r = t.post("/site/dictee", json={}, headers=greg)
        assert r.status_code == 429 and r.headers["cache-control"] == "no-store" and 0 < int(r.headers["retry-after"]) <= 60
        assert t.post("/site/dictee", json={}, headers=julien).status_code == 200
        # 6 émis sur 5 minutes par compte : Greg dicte encore deux notes, puis attend
        horloge[0] += 61
        for _ in range(2):
            assert t.post("/site/dictee", json={}, headers=greg).status_code == 200
        r = t.post("/site/dictee", json={}, headers=greg)
        assert r.status_code == 429 and int(r.headers["retry-after"]) > 60
        # 12 émis sur 5 minutes pour le client : Julien en a 1, il en prend 5 ; le treizième est refusé à tous
        for _ in range(4):
            assert t.post("/site/dictee", json={}, headers=julien).status_code == 200
        horloge[0] += 61
        assert t.post("/site/dictee", json={}, headers=julien).status_code == 200
        r = t.post("/site/dictee", json={}, headers=CLE)
        assert r.status_code == 429 and int(r.headers["retry-after"]) > 60
        assert len(eleven.requetes) == 12
        # Un jeton refusé par ElevenLabs ne compte pas parmi les émis
        horloge[0] += 301
        eleven.reponse = lambda r: httpx.Response(503)
        assert t.post("/site/dictee", json={}, headers=greg).status_code == 502
        eleven.reponse = lambda r: httpx.Response(200, json={"token": JETON})
        for _ in range(3):
            assert t.post("/site/dictee", json={}, headers=greg).status_code == 200
        horloge[0] += 61
        for _ in range(3):
            assert t.post("/site/dictee", json={}, headers=greg).status_code == 200
        assert t.post("/site/dictee", json={}, headers=greg).status_code == 429  # 6 émis, le refusé rendu
        # 30 par heure par compte, le jeton refusé compris
        for _ in range(4):
            horloge[0] += 301
            for _ in range(4):
                assert t.post("/site/dictee", json={}, headers=greg).status_code == 200
        horloge[0] += 301  # 29 dans l'heure : un de plus, puis 429
        assert t.post("/site/dictee", json={}, headers=greg).status_code == 200
        r = t.post("/site/dictee", json={}, headers=greg)
        assert r.status_code == 429 and int(r.headers["retry-after"]) > 300
        assert t.post("/site/dictee", json={}, headers=julien).status_code == 200  # Julien n'est pas bloqué
        # Un compte mal formé : 400, rien de compté
        assert t.post("/site/dictee", json={}, headers={**CLE, "x-gestion-compte": "pas une adresse"}).status_code == 400


def test_le_compte_va_au_journal_condense(tmp_path, monkeypatch, caplog):
    horloge = [1000.0]
    monkeypatch.setattr("noyau.garde.time.monotonic", lambda: horloge[0])
    t, _, _ = monter(tmp_path)
    greg = {**CLE, "x-gestion-compte": "greg@agence.ch"}
    with t:
        for _ in range(5):
            t.post("/site/dictee", json={}, headers=greg)
    assert "greg@agence.ch" not in caplog.text and dictee.condense("greg@agence.ch") in caplog.text
    assert len(dictee.condense("greg@agence.ch")) == 8 and dictee.condense("") == "-"


def test_les_debits_par_compte(tmp_path):
    from noyau.dictee import Bornes

    b = Bornes(((2, 60),))
    assert b.prendre(["client", "compte:greg"]) == 0 and b.prendre(["client", "compte:greg"]) == 0
    assert b.prendre(["client", "compte:julien"]) > 0  # le client entier est plein
    b = Bornes(((2, 60),))
    for _ in range(2):
        assert b.prendre(["compte:greg"]) == 0
    assert b.prendre(["client", "compte:greg"]) > 0 and b.prendre(["client", "compte:julien"]) == 0


def test_les_debits_de_la_remise_au_propre(tmp_path, monkeypatch):
    horloge = [1000.0]
    monkeypatch.setattr("noyau.garde.time.monotonic", lambda: horloge[0])
    t, _, redacteur = monter(tmp_path)
    with t:
        for _ in range(10):
            assert t.post("/site/dictee/propre", json={"texte": "Bonjour."}, headers=CLE).status_code == 200
        r = t.post("/site/dictee/propre", json={"texte": "Bonjour."}, headers=CLE)
        assert r.status_code == 429 and int(r.headers["retry-after"]) == 60
        for _ in range(5):
            horloge[0] += 61
            for _ in range(10):
                assert t.post("/site/dictee/propre", json={"texte": "Bonjour."}, headers=CLE).status_code == 200
        horloge[0] += 61
        assert t.post("/site/dictee/propre", json={"texte": "Bonjour."}, headers=CLE).status_code == 429  # 60 par heure
    assert len(redacteur.appels) == 60


def test_une_sortie_coupee_a_la_limite_des_jetons_est_refusee(tmp_path):
    """Une sortie qui atteint les jetons de sortie a été coupée par le modèle : 502, rien d'enregistré à moitié."""
    from types import SimpleNamespace

    class Coupe(FauxAgent):
        def __init__(self, jetons):
            super().__init__("Rappeler Mme Dupont demain.")
            self.jetons = jetons

        async def arun(self, texte, **_):
            sortie = await super().arun(texte)
            sortie.metrics = SimpleNamespace(output_tokens=self.jetons)
            return sortie

    t, _, _ = monter(tmp_path, redacteur=Coupe(dictee.JETONS_SORTIE))
    with t:
        assert t.post("/site/dictee/propre", json={"texte": "euh rappeler madame Dupont demain"}, headers=CLE).status_code == 502
    t, _, _ = monter(tmp_path, redacteur=Coupe(dictee.JETONS_SORTIE - 1))
    with t:
        r = t.post("/site/dictee/propre", json={"texte": "euh rappeler madame Dupont demain"}, headers=CLE)
        assert r.status_code == 200 and r.json() == {"texte": "Rappeler Mme Dupont demain."}
