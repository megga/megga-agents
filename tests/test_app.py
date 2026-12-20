import asyncio
import hashlib
import hmac
import json
import time

import pytest
from fastapi.testclient import TestClient

from noyau import config as configuration
from noyau import stockage
from noyau.app import Deja, creer
from attente import finir

SECRET = "secret-essai"
CONF = json.dumps(configuration.lire("clients/exemple.yaml").model_dump())


class Sortie:
    def __init__(self, content, status="COMPLETED"):
        self.content = content
        self.status = status


class FauxAgent:
    def __init__(self, reponse="Bonjour \u2014 bienvenue", erreur=None, statut="COMPLETED"):
        self.appels = []
        self.reponse = reponse
        self.erreur = erreur
        self.statut = statut

    async def arun(self, texte, user_id=None, session_id=None, metadata=None):
        self.appels.append((texte, user_id, session_id))
        if self.erreur:
            raise self.erreur
        return Sortie(self.reponse, self.statut)


class FauxExpediteur:
    def __init__(self):
        self.envois = []
        self.autres = []

    async def texte(self, vers, texte):
        self.envois.append((vers, texte))

    async def lu(self, message_id):
        self.autres.append(("lu", message_id))

    async def reaction(self, vers, message_id, emoji):
        self.autres.append(("reaction", message_id, emoji))


def corps(texte="Bonjour", ident="wamid.1", numero="100000000000001"):
    return json.dumps({
        "object": "whatsapp_business_account",
        "entry": [{"changes": [{"field": "messages", "value": {
            "metadata": {"phone_number_id": numero},
            "messages": [{"from": "41790000000", "id": ident, "type": "text", "timestamp": str(int(time.time())), "text": {"body": texte}}],
        }}]}],
    }).encode()


def signe(c):
    return {"x-hub-signature-256": "sha256=" + hmac.new(SECRET.encode(), c, hashlib.sha256).hexdigest()}


def serveur(agent=None):
    agent = agent or FauxAgent()
    exp = FauxExpediteur()
    app = creer({"CLIENT_CONFIG": CONF, "META_APP_SECRET": SECRET}, agent=agent, expediteur=exp, attente=0.01, seuil_regard=30)
    return app, agent, exp


def attendre(app):
    async def tout():
        await finir(app.state.taches)
    return tout


def test_sante_sans_rien_de_prive():
    app, _, _ = serveur()
    r = TestClient(app).get("/sante")
    from noyau.version import version

    assert r.json() == {"ok": True, "client": "exemple", "zone": "europe", "version": version(), "revision": "inconnue",
                        "config": 1, "schema": stockage.SCHEMA_VERSION, "installation": "megga"}


def test_signature_obligatoire():
    app, agent, _ = serveur()
    c = corps()
    assert TestClient(app).post("/whatsapp", content=c).status_code == 401
    assert TestClient(app).post("/whatsapp", content=c, headers={"x-hub-signature-256": "sha256=" + "0" * 64}).status_code == 401
    assert agent.appels == []


def test_un_message_une_reponse_nettoyee():
    app, agent, exp = serveur()
    with TestClient(app) as t:
        c = corps()
        r = t.post("/whatsapp", content=c, headers=signe(c))
        assert r.text == "reçu 1"
        t.portal.call(attendre(app))
    assert agent.appels == [("Bonjour", "+41790000000", "+41790000000")]
    assert exp.envois == [("+41790000000", "Bonjour, bienvenue")]


def test_doublon_ignore_et_autre_numero_ignore():
    app, agent, _ = serveur()
    with TestClient(app) as t:
        c = corps()
        t.post("/whatsapp", content=c, headers=signe(c))
        r = t.post("/whatsapp", content=c, headers=signe(c))
        assert r.text == "reçu 0"
        autre = corps(numero="999999999", ident="wamid.2")
        assert t.post("/whatsapp", content=autre, headers=signe(autre)).text == "reçu 0"
        t.portal.call(attendre(app))
    assert len(agent.appels) == 1


def test_un_tour_en_echec_ne_casse_rien():
    app, _, exp = serveur(FauxAgent(erreur=RuntimeError("panne")))
    with TestClient(app) as t:
        c = corps()
        assert t.post("/whatsapp", content=c, headers=signe(c)).status_code == 200
        t.portal.call(attendre(app))
        assert t.get("/sante").status_code == 200
    assert len(exp.envois) == 1 and "souci technique" in exp.envois[0][1] and "panne" not in exp.envois[0][1]


def test_deja():
    d = Deja(taille=2)
    assert d.nouveau("a") and not d.nouveau("a")
    d.nouveau("b"), d.nouveau("c")
    assert d.nouveau("a")


def test_erreur_du_modele_jamais_envoyee():
    app, _, exp = serveur(FauxAgent(reponse="Error code: 401 authentication_error", statut="ERROR"))
    with TestClient(app) as t:
        c = corps()
        t.post("/whatsapp", content=c, headers=signe(c))
        t.portal.call(attendre(app))
    assert len(exp.envois) == 1
    assert "401" not in exp.envois[0][1] and "souci technique" in exp.envois[0][1]


def test_les_echecs_de_meta_et_les_messages_rejoues():
    """Relecture du 16.11.2026 (I9, I12) : un envoi refusé après coup par Meta est noté au journal, sans numéro ; un
    message trop vieux aussi ; rejoué par la porte (jeton interne), un message d'une heure est encore lu."""
    journal = []

    class Journal:
        def noter(self, genre, quantite=1, detail="", quand=None):
            journal.append((genre, detail))

    agent = FauxAgent()
    app = creer({"CLIENT_CONFIG": CONF, "META_APP_SECRET": SECRET, "INTERNE_TOKEN": "interne"}, agent=agent,
                expediteur=FauxExpediteur(), attente=0.01, seuil_regard=30, journal=Journal())
    refus = json.dumps({"object": "whatsapp_business_account", "entry": [{"changes": [{"field": "messages", "value": {
        "metadata": {"phone_number_id": "100000000000001"},
        "statuses": [{"status": "failed", "recipient_id": "41790000000", "errors": [{"code": 131026, "title": "Message undeliverable to +41790000000"}]},
                     {"status": "delivered", "recipient_id": "41790000000"}]}}]}]}).encode()

    def vieux(ident):
        d = json.loads(corps(ident=ident))
        d["entry"][0]["changes"][0]["value"]["messages"][0]["timestamp"] = str(int(time.time()) - 3600)
        return json.dumps(d).encode()

    with TestClient(app) as t:
        assert t.post("/whatsapp", content=refus, headers=signe(refus)).text == "reçu 0"
        c = vieux("wamid.vieux")
        assert t.post("/whatsapp", content=c, headers=signe(c)).text == "reçu 0"
        c = vieux("wamid.rejoue")
        faux = {**signe(c), "x-megga-rejoue": "1", "x-megga-interne": "faux"}
        assert t.post("/whatsapp", content=c, headers=faux).text == "reçu 0"  # sans le vrai jeton, pas de rejeu
        assert t.post("/whatsapp", content=c, headers={**signe(c), "x-megga-rejoue": "1", "x-megga-interne": "interne"}).text == "reçu 1"
        t.portal.call(attendre(app))
    assert ("envoi_refuse", "131026 Message undeliverable to …") in journal
    assert [g for g, _ in journal].count("message_ancien") == 2 and len(agent.appels) == 1


def test_au_rejeu_les_messages_d_une_personne_effacee_depuis_ne_sont_ni_lus_ni_repondus():
    """Phase 3 de la base (seconde relecture) : la porte rejoue un webhook gardé en nommant les personnes effacées depuis
    (x-megga-effaces) ; le noyau ne lit pas leurs messages. L'en-tête ne compte qu'au rejeu (jeton interne)."""
    agent = FauxAgent()
    app = creer({"CLIENT_CONFIG": CONF, "META_APP_SECRET": SECRET, "INTERNE_TOKEN": "interne"}, agent=agent,
                expediteur=FauxExpediteur(), attente=0.01, seuil_regard=30)
    with TestClient(app) as t:
        c = corps(ident="wamid.efface")
        rejeu = {**signe(c), "x-megga-rejoue": "1", "x-megga-interne": "interne"}
        assert t.post("/whatsapp", content=c, headers={**rejeu, "x-megga-effaces": "+41790000000"}).text == "reçu 0"
        # Sans rejeu, l'en-tête ne vaut rien ; une autre personne effacée ne change rien à celle-ci.
        c = corps(ident="wamid.direct")
        assert t.post("/whatsapp", content=c, headers={**signe(c), "x-megga-effaces": "+41790000000"}).text == "reçu 1"
        c = corps(ident="wamid.autre")
        rejeu = {**signe(c), "x-megga-rejoue": "1", "x-megga-interne": "interne"}
        assert t.post("/whatsapp", content=c, headers={**rejeu, "x-megga-effaces": "+41799999999"}).text == "reçu 1"
        t.portal.call(attendre(app))
    assert len(agent.appels) >= 1


def test_le_webhook_d_une_personne_effacee_renvoye_par_meta_reste_un_doublon(tmp_path):
    """Relecture des phases 1 à 3 (mineurs) : megga_vus garde l'identifiant de chaque message de Meta, qui porte le numéro
    de son expéditeur. À l'effacement, il est voilé : le numéro n'est plus dans la base, et le même webhook, renvoyé par
    Meta, n'a pas de seconde réponse (retiré, il ferait revenir la personne dans la base)."""
    from test_effacement import identifiants, porte_le_numero, wamid

    url = f"sqlite:///{tmp_path}/client.db"
    stockage.migrer(url)
    agent = FauxAgent()
    app = creer({"CLIENT_CONFIG": CONF, "META_APP_SECRET": SECRET, "INTERNE_TOKEN": "interne", "DATABASE_URL": url}, agent=agent,
                expediteur=FauxExpediteur(), attente=0.01, seuil_regard=30)
    ident = wamid("+41790000000", "A1" * 10)
    with TestClient(app) as t:
        c = corps(ident=ident)
        assert t.post("/whatsapp", content=c, headers=signe(c)).text == "reçu 1"
        t.portal.call(attendre(app))
        assert [i for i in identifiants(url) if porte_le_numero(i, "+41790000000")] == [ident]
        r = t.post("/interne/effacer", json={"personne": "+41790000000"}, headers={"x-megga-interne": "interne"})
        assert r.status_code == 200, r.text
        assert not [i for i in identifiants(url) if porte_le_numero(i, "+41790000000")], "son numéro reste dans megga_vus"
        assert r.json()["tables"]["megga_vus"] == 1
        assert t.post("/whatsapp", content=c, headers=signe(c)).text == "reçu 0"
        t.portal.call(attendre(app))
    assert len(agent.appels) == 1


def test_le_noyau_ne_demarre_pas_sur_la_base_d_un_autre_client(tmp_path):
    """Relecture des phases 1 à 3 (mineurs) : sur une base qui garde un autre propriétaire (une adresse mal réglée), le
    noyau écrivait une erreur au journal, puis servait et écrivait dans la base de l'autre. Il ne démarre pas. Une base
    sans propriétaire reçoit celui du client, qui redémarre ensuite dessus."""
    url = f"sqlite:///{tmp_path}/client.db"
    env = {"CLIENT_CONFIG": CONF, "META_APP_SECRET": SECRET, "DATABASE_URL": url, "ANTHROPIC_API_KEY": "cle-d-essai"}
    creer(env, expediteur=FauxExpediteur())
    assert stockage.proprietaire(url) == "exemple"
    creer(env, expediteur=FauxExpediteur())
    autre = json.dumps({**json.loads(CONF), "id": "autre-client"})
    with pytest.raises(RuntimeError, match="autre propriétaire") as refus:
        creer({**env, "CLIENT_CONFIG": autre}, expediteur=FauxExpediteur())
    assert "client.db" not in str(refus.value) and "sqlite" not in str(refus.value)  # l'erreur ne cite pas l'adresse
    assert stockage.proprietaire(url) == "exemple"


def test_sous_litestream_le_noyau_note_le_txid_chaque_seconde(tmp_path, monkeypatch):
    """Relecture de la phase 4 (R44) : l'âge de la plus vieille écriture pas encore recopiée dépend de l'heure où chaque
    TXID local apparaît ; le noyau le lit chaque seconde (GET /txid, sans forcer de recopie). Sans cette observation,
    l'âge ne se lirait qu'aux relevés, toutes les 5 s, et sous-estimerait le retard d'autant."""
    from noyau import base_locale

    vus: list[float] = []
    monkeypatch.setattr(base_locale, "observer", lambda s, c: vus.append(time.monotonic()))
    monkeypatch.setattr(base_locale, "ecart", lambda s, c: {"ecart_s": 0.0})
    env = {"CLIENT_CONFIG": CONF, "META_APP_SECRET": SECRET, "MEGGA_RECOPIE": "1", "MEGGA_LITESTREAM_SOCKET": str(tmp_path / "l.sock"),
           "DATABASE_URL": f"sqlite:///{tmp_path}/base.db"}
    app = creer(env, agent=FauxAgent(), expediteur=FauxExpediteur(), attente=0.01, seuil_regard=30)
    with TestClient(app):
        time.sleep(3.5)
    assert len(vus) >= 3 and all(b - a < 1.6 for a, b in zip(vus, vus[1:])), vus



# La boîte durable des messages reçus (étude whatsapp-boite.md, PR 346).

class AgentBloque(FauxAgent):
    """Un agent qui ne répond jamais : le noyau s'arrête au milieu du tour."""

    async def arun(self, texte, user_id=None, session_id=None, metadata=None):
        self.appels.append((texte, user_id, session_id))
        await asyncio.Event().wait()


def lignes_de_la_boite(url):
    e = stockage.moteur(url)
    with e.connect() as c:
        return [tuple(r) for r in c.execute(stockage.text("SELECT id, personne FROM megga_entrants"))]


def serveur_sur(url, agent):
    exp = FauxExpediteur()
    app = creer({"CLIENT_CONFIG": CONF, "META_APP_SECRET": SECRET, "INTERNE_TOKEN": "interne", "DATABASE_URL": url}, agent=agent,
                expediteur=exp, attente=0.01, seuil_regard=30, delai_vider=0.1)
    return app, exp


def test_un_message_recu_par_un_noyau_qui_s_arrete_avant_sa_reponse_est_repris_au_demarrage(tmp_path):
    url = f"sqlite:///{tmp_path}/client.db"
    stockage.migrer(url)
    bloque = AgentBloque()
    app, exp = serveur_sur(url, bloque)
    with TestClient(app) as t:
        c = corps(ident="wamid.boite1")
        assert t.post("/whatsapp", content=c, headers=signe(c)).text == "reçu 1"
        assert lignes_de_la_boite(url) == [("wamid.boite1", "+41790000000")], "gardé avant le « reçu »"
        for _ in range(200):  # le tour est parti, l'agent ne répond pas
            if bloque.appels:
                break
            time.sleep(0.01)
        assert bloque.appels
    assert exp.envois == []
    with stockage.moteur(url).connect() as c:
        assert c.execute(stockage.text("SELECT essais FROM megga_entrants")).scalar() == 1, "le tour commencé compte un essai"
    # Le noyau d'après : il reprend le message et y répond, puis la boîte est vide.
    agent = FauxAgent()
    app2, exp2 = serveur_sur(url, agent)
    with TestClient(app2) as t:
        for _ in range(500):  # 5 s au plus : sans reprise, l'essai échoue au lieu d'attendre
            if exp2.envois:
                break
            time.sleep(0.01)
    assert agent.appels == [("Bonjour", "+41790000000", "+41790000000")]
    assert exp2.envois == [("+41790000000", "Bonjour, bienvenue")]
    assert lignes_de_la_boite(url) == []


def test_un_message_repondu_quitte_la_boite_et_un_doublon_n_y_revient_pas(tmp_path):
    url = f"sqlite:///{tmp_path}/client.db"
    stockage.migrer(url)
    agent = FauxAgent()
    app, exp = serveur_sur(url, agent)
    with TestClient(app) as t:
        c = corps(ident="wamid.boite2")
        assert t.post("/whatsapp", content=c, headers=signe(c)).text == "reçu 1"
        t.portal.call(attendre(app))
        assert lignes_de_la_boite(url) == []
        assert t.post("/whatsapp", content=c, headers=signe(c)).text == "reçu 0"
        t.portal.call(attendre(app))
        assert lignes_de_la_boite(url) == []
    assert len(agent.appels) == 1


def test_un_tour_en_echec_quitte_la_boite(tmp_path):
    url = f"sqlite:///{tmp_path}/client.db"
    stockage.migrer(url)
    app, _ = serveur_sur(url, FauxAgent(erreur=RuntimeError("modèle en panne")))
    with TestClient(app) as t:
        c = corps(ident="wamid.boite3")
        t.post("/whatsapp", content=c, headers=signe(c))
        t.portal.call(attendre(app))
        assert lignes_de_la_boite(url) == []


def test_la_boite_ne_rejoue_pas_un_message_de_plus_de_24_heures(tmp_path):
    from noyau.whatsapp import Entrant, entrant_en_json

    url = f"sqlite:///{tmp_path}/client.db"
    stockage.migrer(url)
    vus = stockage.Vus(url)
    vieux = Entrant(id="wamid.vieux", de="+41790000000", texte="hier", envoye=time.time() - 25 * 3600, genre="text")
    assert vus.nouveau(vieux.id, maintenant=time.time() - 25 * 3600, garder=(vieux.de, entrant_en_json(vieux)))
    agent = FauxAgent()
    app, exp = serveur_sur(url, agent)
    with TestClient(app) as t:
        t.portal.call(attendre(app))
    assert agent.appels == [] and exp.envois == []
    assert lignes_de_la_boite(url) == []


def test_un_message_en_json_revient_tel_quel_media_compris():
    from noyau.whatsapp import Entrant, Media, entrant_de_json, entrant_en_json

    m = Entrant(id="wamid.x", de="+41790000000", texte="", envoye=1.5, genre="image", media=Media(id="m1", genre="image", type="image/jpeg"))
    assert entrant_de_json(entrant_en_json(m)) == m
    s = Entrant(id="wamid.y", de="+41790000000", texte="« é »", envoye=2.0, genre="text", profil="Zoé")
    assert entrant_de_json(entrant_en_json(s)) == s


def test_l_effacement_d_une_personne_vide_sa_boite(tmp_path):
    from noyau.whatsapp import Entrant, entrant_en_json

    url = f"sqlite:///{tmp_path}/client.db"
    stockage.migrer(url)
    vus = stockage.Vus(url)
    app, _ = serveur_sur(url, AgentBloque())
    with TestClient(app) as t:
        # Écrits une fois le noyau démarré : la reprise du démarrage ne les rejoue pas. Rejoués, le tour de l'agent qui ne
        # répond jamais tiendrait le verrou de la personne, et l'effacement l'attendrait sans fin (course qui bloquait la CI).
        for ident, de in (("wamid.e1", "+41790000000"), ("wamid.e2", "+41790000009")):
            m = Entrant(id=ident, de=de, texte="secret", envoye=time.time(), genre="text")
            assert vus.nouveau(ident, garder=(de, entrant_en_json(m)))
        r = t.post("/interne/effacer", json={"personne": "+41790000000"}, headers={"x-megga-interne": "interne"})
        assert r.status_code == 200, r.text
        assert [p for _, p in lignes_de_la_boite(url)] == ["+41790000009"], "seule la personne effacée quitte la boîte"


def test_une_erreur_juste_apres_la_lecture_retire_l_identifiant_et_le_rejeu_de_la_porte_traite_le_message(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path}/client.db"
    stockage.migrer(url)
    agent = FauxAgent()
    app, exp = serveur_sur(url, agent)
    from noyau.roles import Personnes

    vrai = Personnes.role
    pannes = [RuntimeError("base passagèrement muette")]

    def role(self, numero):
        if pannes:
            raise pannes.pop()
        return vrai(self, numero)

    monkeypatch.setattr(Personnes, "role", role)
    with TestClient(app, raise_server_exceptions=False) as t:
        c = corps(ident="wamid.boite4")
        assert t.post("/whatsapp", content=c, headers=signe(c)).status_code == 500
        assert lignes_de_la_boite(url) == [], "ni dans la boîte"
        # Le webhook gardé par la porte, rejoué : traité, pas écarté comme doublon.
        assert t.post("/whatsapp", content=c, headers=signe(c)).text == "reçu 1"
        t.portal.call(attendre(app))
    assert len(agent.appels) == 1 and exp.envois


def test_un_message_dont_le_tour_a_deja_commence_deux_fois_n_est_plus_repris(tmp_path):
    from noyau.whatsapp import Entrant, entrant_en_json

    url = f"sqlite:///{tmp_path}/client.db"
    stockage.migrer(url)
    vus = stockage.Vus(url)
    for ident, essais in (("wamid.une", 1), ("wamid.deux", 2)):
        m = Entrant(id=ident, de="+41790000000", texte=ident, envoye=time.time(), genre="text")
        assert vus.nouveau(ident, garder=(m.de, entrant_en_json(m)))
        for _ in range(essais):
            vus.commencer([ident])
    restes, abandonnes = vus.reprendre(24 * 3600)
    assert [json.loads(r)["id"] for r in restes] == ["wamid.une"] and abandonnes == 1
    assert [i for i, _ in lignes_de_la_boite(url)] == ["wamid.une"]
