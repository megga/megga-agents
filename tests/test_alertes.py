"""Les alertes envoyées (20.11.2026) : règles à seuils sur le relevé chiffré, destinations, envoi au changement d'état.

Rien n'y passe d'une conversation : un message ne porte que des chiffres et le nom de l'entreprise.
"""

import asyncio
import json
import re
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from atelier.alertes import PROPOSEES, Regle, decider, gravite, message, mesurer, regles_de
from atelier import avertir
from atelier.app import creer as creer_atelier
from atelier.avertir import Destination, adresse_web_permise, signature
from noyau.garde import Debit
from noyau.tour import Conversations
from test_lot3 import Agent, Contacts, Exp, conf, entrant, tourner
from test_lot5 import ADMIN, MEGGA, FaussePorte, jeton_client, nouveau_client
from test_releve import AUJOURDHUI, CHIFFRES

SLACK = "https://hooks.slack.com/services/T000/B000/abcdefghijkl"
MAINTENANT = time.time()


def client(**autres):
    c = {"id": "exemple", "entreprise": "Exemple SA", "actif": True, "silencieux": False, "ecart": False,
         "releve_le": MAINTENANT - 60, "etat": {"pannes_en_cours": []},
         "jours": {AUJOURDHUI: {**CHIFFRES, "cout": 3.0}}}
    return {**c, **autres}


# Les règles, la gravité et la décision


def test_les_proposees_sont_valides():
    assert [r.id for r in regles_de(None)] == [p["id"] for p in PROPOSEES]
    assert regles_de([]) == []


def test_une_proposee_nouvelle_rejoint_une_liste_deja_enregistree():
    retard = {"id": "retard", "nom": "Paiement en retard", "mesure": "retard_paiement", "alerte": 1, "destinations": ["d1"]}
    # Enregistrée avant la marque : ce qui est né après les premières proposées s'ajoute, vers les destinations du retard.
    ajoutees = regles_de([retard])
    assert [r.id for r in ajoutees] == ["retard", "fil", "credit", "demande"]
    assert all(r.destinations == ["d1"] for r in ajoutees)
    # Une règle de retard d'un seul client, ou en pause, ne prête pas ses destinations.
    for limite in ({"clients": ["exemple"]}, {"en_pause": True}):
        assert all(r.destinations == [] for r in regles_de([{**retard, **limite}])[1:])
    # Une mesure déjà suivie par une règle à soi n'en reçoit pas une deuxième.
    assert "demande" not in [r.id for r in regles_de([{**retard, "id": "a-moi", "mesure": "demande_forfait"}])]
    assert "demande" in [r.id for r in regles_de([{**retard, "id": "a-moi", "mesure": "demande_forfait", "clients": ["exemple"]}])]
    # Vue puis retirée : elle ne revient pas. Une liste pleine n'en prend pas de plus.
    assert [r.id for r in regles_de([retard], [p["id"] for p in PROPOSEES])] == ["retard"]
    assert len(regles_de([{**retard, "id": f"r{i}"} for i in range(20)])) == 20


def test_les_seuils_vont_dans_le_bon_sens():
    Regle(id="a1", nom="x", mesure="taux_echec", comparaison=">", alerte=10, avertissement=5)
    Regle(id="a2", nom="x", mesure="tours", comparaison="<", alerte=1, avertissement=5)
    for mauvais in ({"comparaison": ">", "avertissement": 20}, {"comparaison": "<", "avertissement": 0}):
        with pytest.raises(ValueError):
            Regle(id="a3", nom="x", mesure="tours", alerte=10, **mauvais)
    with pytest.raises(ValueError):
        Regle(id="a4", nom="x", mesure="conversations", alerte=1)  # aucune mesure ne lit une conversation


def test_mesurer():
    c = client()
    assert mesurer(c, "taux_echec", 1, MAINTENANT) == 10.0
    assert mesurer(c, "cout", 1, MAINTENANT) == 3.0 and mesurer(c, "tours", 7, MAINTENANT) == 10
    assert mesurer(client(silencieux=True), "silencieux", 1, MAINTENANT) == 1
    assert mesurer(client(etat={"pannes_en_cours": [{"quoi": "x"}]}), "pannes_en_cours", 1, MAINTENANT) == 1
    sans_tour = client(jours={AUJOURDHUI: {**CHIFFRES, "tours": 0, "tours_en_echec": 0}})
    assert mesurer(sans_tour, "taux_echec", 1, MAINTENANT) is None
    assert mesurer(client(releve_le=None), "tours", 1, MAINTENANT) is None
    journal = {"envoi_echec": {"nombre": 2}, "envoi_refuse": {"nombre": 1}, "secret_masque": {"nombre": 1}}
    c = client(jours={AUJOURDHUI: {**CHIFFRES, "journal": journal}})
    assert mesurer(c, "envois_en_echec", 1, MAINTENANT) == 3 and mesurer(c, "secrets_masques", 1, MAINTENANT) == 1
    c = client(jours={AUJOURDHUI: {**CHIFFRES, "journal": {"fil_echec": {"nombre": 2}}}})
    assert mesurer(c, "fil_echec", 1, MAINTENANT) == 2
    vieux = time.strftime("%Y-%m-%d", time.gmtime(MAINTENANT - 3 * 86400))
    c = client(jours={vieux: {**CHIFFRES}})
    assert mesurer(c, "tours", 1, MAINTENANT) == 0 and mesurer(c, "tours", 4, MAINTENANT) == 10


def test_gravite_et_decision():
    r = Regle(id="echecs", nom="Échecs", mesure="taux_echec", comparaison=">", alerte=10, avertissement=5, rappel_heures=1)
    assert [gravite(r, v) for v in (2, 6, 11, None)] == ["ok", "avertissement", "alerte", "sans_donnees"]
    assert decider(r, None, "ok", MAINTENANT) == ("ok", None)
    assert decider(r, None, "alerte", MAINTENANT) == ("alerte", "nouveau")
    avant = {"etat": "alerte", "envoye_le": MAINTENANT - 600}
    assert decider(r, avant, "alerte", MAINTENANT) == ("alerte", None)
    assert decider(r, {**avant, "envoye_le": MAINTENANT - 3700}, "alerte", MAINTENANT) == ("alerte", "rappel")
    assert decider(r, avant, "ok", MAINTENANT) == ("ok", "retabli")
    assert decider(r, avant, "sans_donnees", MAINTENANT) == ("ok", "retabli")  # sans données : compté bon
    garder = r.model_copy(update={"sans_donnees": "garder"})
    assert decider(garder, avant, "sans_donnees", MAINTENANT) == ("alerte", None)
    signaler = r.model_copy(update={"sans_donnees": "signaler"})
    assert decider(signaler, avant, "sans_donnees", MAINTENANT) == ("sans_donnees", "nouveau")
    # Aucun envoi parti (destinations en panne) : le rappel compte depuis le changement d'état.
    assert decider(r, {"etat": "alerte", "envoye_le": None, "depuis": MAINTENANT - 3700}, "alerte", MAINTENANT) == ("alerte", "rappel")
    pause = r.model_copy(update={"en_pause": True})
    assert decider(pause, None, "alerte", MAINTENANT) == ("alerte", None)


def test_le_message_n_a_que_des_chiffres():
    r = Regle(id="echecs", nom="Tours en échec", mesure="taux_echec", comparaison=">", alerte=10)
    m = message(r, "nouveau", "alerte", client(), 12.5, "USD")
    assert m["sujet"] == "Alerte : Tours en échec, Exemple SA"
    assert "12,5 %" in m["texte"] and "seuil > 10 %" in m["texte"]
    for interdit in ("—", "–", "·"):
        assert interdit not in m["texte"] + m["sujet"]
    assert set(m["donnees"]) >= {"regle", "client", "valeur", "etat", "envoi"}
    m = message(r, "nouveau", "alerte", client(entreprise="Exemple\r\nBcc: x@y.ch"), 12.5, "USD")
    assert "\n" not in m["sujet"] and "\r" not in m["sujet"]


def test_l_e_mail_d_une_alerte_n_a_que_des_valeurs_bornees():
    """L'e-mail d'une règle (i-regle de la maquette des e-mails) : des valeurs d'une ligne, bornées comme la porte les
    accepte (porte/src/alertes.js, CHAMPS), le seuil seulement quand il compte, l'état du rappel."""
    r = Regle(id="cout", nom="Coût\ndu jour", mesure="cout", comparaison=">=", alerte=50, avertissement=20, fenetre_jours=7)
    c = message(r, "nouveau", "alerte", client(entreprise="Exemple\x01 SA\r\nBcc: x@y.ch " + "x" * 100), 84.0, "CHF")["courriel"]
    assert c["etat"] == "Alerte" and c["regle"] == "Coût du jour" and c["mesure"] == "Coût des modèles et de la voix"
    assert c["valeur"] == "84 CHF" and c["seuil"] == "À partir de 50 CHF" and c["periode"] == "Les 7 derniers jours"
    assert c["apercu"] == "Coût des modèles et de la voix 84 CHF, seuil à partir de 50 CHF, 7 derniers jours"
    assert len(c["entreprise"]) == 80 and c["entreprise"].startswith("Exemple SA Bcc: x@y.ch")
    assert not re.search(r"[\x00-\x1f]", "".join(str(v) for v in c.values()))
    assert c["lien"] == "https://console.megga.ai/admin/sante"
    # Rétabli, sans données : pas de seuil ; un rappel ; une valeur géante bornée.
    ok = message(r, "retabli", "ok", client(), 3.0, "CHF")["courriel"]
    assert ok["etat"] == "Rétabli" and "seuil" not in ok
    vide = message(r, "nouveau", "sans_donnees", client(), None, "CHF")["courriel"]
    assert vide["etat"] == "Sans données" and vide["valeur"] == "sans données" and "seuil" not in vide
    assert message(r, "rappel", "alerte", client(), 84.0, "CHF")["courriel"]["etat"] == "Rappel"
    geant = message(r, "nouveau", "alerte", client(), 1e300, "CHF")["courriel"]
    assert len(geant["valeur"]) <= 40 and len(geant["apercu"]) <= 200
    # Un nom d'entreprise ou de règle sans rien de lisible : l'identifiant du client et le libellé de la mesure le
    # remplacent, sinon la porte refuserait l'e-mail (champ vide).
    illisible = Regle(id="cout", nom="  \x01 ", mesure="cout", comparaison=">=", alerte=50)
    c = message(illisible, "nouveau", "alerte", client(entreprise="\x01\x02"), 84.0, "CHF")["courriel"]
    assert c["entreprise"] == "exemple" and c["regle"] == "Coût des modèles et de la voix"
    # Invisibles (U+FEFF, sens d'écriture) retirés ; la longueur comptée comme la porte, en unités UTF-16.
    c = message(illisible, "nouveau", "alerte", client(entreprise="\ufeff\u202e"), 84.0, "CHF")["courriel"]
    assert c["entreprise"] == "exemple"
    c = message(illisible, "nouveau", "alerte", client(entreprise="😀" * 50), 84.0, "CHF")["courriel"]
    assert len(c["entreprise"].encode("utf-16-le")) // 2 <= 80
    oui = Regle(id="muet", nom="Agent silencieux", mesure="silencieux", comparaison=">=", alerte=1)
    assert "seuil" not in message(oui, "nouveau", "alerte", client(), 1.0, "CHF")["courriel"]


def test_destinations():
    Destination(id="slack", genre="slack", adresse=SLACK)
    Destination(id="moi", genre="courriel", adresse="julien@example.com")
    Destination(id="web", genre="web", adresse="https://alertes.example.com/megga")
    for faux in ("http://alertes.example.com", "https://127.0.0.1/x", "https://[::1]/x", "https://localhost/x",
                 "https://intranet.local/x", "https://alertes.example.com:8443/x", "https://a:b@alertes.example.com/x"):
        assert not adresse_web_permise(faux), faux
    with pytest.raises(ValueError):
        Destination(id="slack", genre="slack", adresse="https://hooks.example.com/services/T000/B000/abc")
    assert signature("cle", "1", b"{}").startswith("sha256=")


# Les routes de l'atelier


class PorteAlertes(FaussePorte):
    def __init__(self, **k):
        super().__init__(**k)
        self.client = client()
        self.courriels = []

    async def releves(self, jours):
        c = self.client
        return {"depuis": AUJOURDHUI, "jours": jours, "clients": [
            {"id": c["id"], "zone": "europe", "actif": 1, "version": 1, "releve_le": c["releve_le"] * 1000,
             "etat": c["etat"], "jours": {d: {k: v for k, v in j.items() if k != "cout"} for d, j in c["jours"].items()}}]}

    async def courriel(self, a, sujet, texte):
        """L'ancienne forme, en texte seul : l'essai d'une destination."""
        self.courriels.append((a, sujet, texte))
        return {"envoye": True}

    async def courriel_gabarit(self, a, donnees, theme="clair"):
        """Un e-mail rendu par la porte : noté (adresse, e-mail, valeurs). Toujours en clair depuis l'atelier."""
        assert theme == "clair"
        self.courriels.append((a, donnees["id"], donnees))
        return {"envoye": True}


@pytest.fixture
def atelier(tmp_path, monkeypatch):
    async def public(hote):
        return hote != "interne.example.com"

    monkeypatch.setattr(avertir, "hote_public", public)  # sans réseau dans les tests
    porte = PorteAlertes()
    envoyes, panne = [], {"slack": False}

    def repondre(r: httpx.Request):
        envoyes.append((str(r.url), json.loads(r.content), dict(r.headers)))
        return httpx.Response(500 if panne["slack"] else 200, text="ok")

    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db"}, porte=porte,
                                 transport_alertes=httpx.MockTransport(repondre)))
    t.porte, t.envoyes, t.panne = porte, envoyes, panne
    nouveau_client(t)
    t.post("/atelier/clients/exemple/versions/1/activer", headers=MEGGA, json={"forcer": True})
    return t


def test_alertes_pour_megga_seulement(atelier):
    t = atelier
    r = t.get("/atelier/alertes", headers=MEGGA).json()
    assert r["proposees"] and r["destinations"] == [] and "taux_echec" in r["mesures"]
    client_ = jeton_client(t)
    assert t.get("/atelier/alertes", headers=client_).status_code == 403
    assert t.post("/atelier/alertes/evaluer", headers=client_).status_code == 403
    assert t.put("/atelier/alertes/regles", headers=client_, json=[]).status_code == 403


def test_destinations_masquees_et_retrait(atelier):
    t = atelier
    r = t.post("/atelier/alertes/destinations", headers=MEGGA, json={"id": "web", "genre": "web", "adresse": "https://alertes.example.com/cle-secrete"})
    assert r.status_code == 201 and len(r.json()["secret"]) > 30  # montrée une fois
    lues = t.get("/atelier/alertes", headers=MEGGA).json()["destinations"]
    assert lues == [{"id": "web", "genre": "web", "adresse": "https://alertes.example.com/…rete"}]
    assert "secret" not in json.dumps(lues)
    assert t.post("/atelier/alertes/destinations", headers=MEGGA, json={"id": "web", "genre": "courriel", "adresse": "a@b.ch"}).status_code == 422
    assert t.post("/atelier/alertes/destinations", headers=MEGGA, json={"id": "x", "genre": "web", "adresse": "https://10.0.0.1/"}).status_code == 422
    regle = {"id": "echecs", "nom": "Échecs", "mesure": "taux_echec", "alerte": 5, "destinations": ["web"]}
    assert t.put("/atelier/alertes/regles", headers=MEGGA, json=[{**regle, "destinations": ["inconnue"]}]).status_code == 422
    assert t.put("/atelier/alertes/regles", headers=MEGGA, json=[regle]).status_code == 200
    assert t.delete("/atelier/alertes/destinations/web", headers=MEGGA).status_code == 409
    assert t.put("/atelier/alertes/regles", headers=MEGGA, json=[]).status_code == 200
    assert t.delete("/atelier/alertes/destinations/web", headers=MEGGA).status_code == 200


def test_envoi_au_changement_d_etat_puis_retabli(atelier):
    t = atelier
    t.post("/atelier/alertes/destinations", headers=MEGGA, json={"id": "slack", "genre": "slack", "adresse": SLACK})
    t.post("/atelier/alertes/destinations", headers=MEGGA, json={"id": "moi", "genre": "courriel", "adresse": "julien@example.com"})
    regle = {"id": "echecs", "nom": "Tours en échec", "mesure": "taux_echec", "comparaison": ">", "alerte": 5,
             "destinations": ["slack", "moi"]}
    assert t.put("/atelier/alertes/regles", headers=MEGGA, json=[regle]).status_code == 200

    r = t.post("/atelier/alertes/evaluer", headers=MEGGA).json()  # 10 % d'échecs : alerte
    assert r["evaluees"] == 1 and r["envois"][0]["parties"] == ["slack", "moi"]
    assert len(t.envoyes) == 1 and t.envoyes[0][1]["text"].startswith("Alerte : Tours en échec, Entreprise exemple.")
    assert t.porte.courriels[0][0] == "julien@example.com"
    # L'e-mail part par le gabarit de la porte : les valeurs seulement, le bouton vers les alertes de la console.
    assert t.porte.courriels[0][1:] == ("i-regle", {
        "id": "i-regle", "etat": "Alerte", "regle": "Tours en échec", "entreprise": "Entreprise exemple", "mesure": "Tours en échec",
        "valeur": "10 %", "seuil": "Au-delà de 5 %", "periode": "Le jour en cours",
        "apercu": "Tours en échec 10 %, seuil au-delà de 5 %, jour en cours", "lien": "https://console.megga.ai/admin/sante"})
    assert t.post("/atelier/alertes/evaluer", headers=MEGGA).json()["envois"] == []  # toujours en alerte : rien de neuf
    etat = t.get("/atelier/alertes", headers=MEGGA).json()["etats"][0]
    assert etat["etat"] == "alerte" and etat["valeur"] == 10.0

    t.porte.client = client(jours={AUJOURDHUI: {**CHIFFRES, "tours_en_echec": 0}})
    r = t.post("/atelier/alertes/evaluer", headers=MEGGA).json()
    assert r["envois"][0]["envoi"] == "retabli" and "Rétabli" in t.envoyes[-1][1]["text"]


def test_un_envoi_en_echec_est_repris(atelier):
    t = atelier
    t.post("/atelier/alertes/destinations", headers=MEGGA, json={"id": "slack", "genre": "slack", "adresse": SLACK})
    t.put("/atelier/alertes/regles", headers=MEGGA,
          json=[{"id": "silence", "nom": "Silence", "mesure": "silencieux", "alerte": 1, "destinations": ["slack"]}])
    t.porte.client = client(releve_le=MAINTENANT - 3 * 3600)
    t.panne["slack"] = True
    r = t.post("/atelier/alertes/evaluer", headers=MEGGA).json()
    assert r["envois"][0]["echecs"] == {"slack": "réponse 500"}
    t.panne["slack"] = False
    r = t.post("/atelier/alertes/evaluer", headers=MEGGA).json()
    assert r["envois"][0]["parties"] == ["slack"] and len(t.envoyes) == 2
    assert t.post("/atelier/alertes/evaluer", headers=MEGGA).json()["envois"] == []


def test_sans_destination_rien_ne_part(atelier):
    t = atelier
    r = t.post("/atelier/alertes/evaluer", headers=MEGGA).json()  # les règles proposées, sans destination
    assert r["evaluees"] == len(PROPOSEES) and r["envois"] == [] and t.envoyes == []
    etats = {e["regle"]: e["etat"] for e in t.get("/atelier/alertes", headers=MEGGA).json()["etats"]}
    assert etats["echecs"] == "avertissement"  # 10 % : au-dessus de 5, pas au-dessus de 10


def test_essai_d_une_destination(atelier):
    t = atelier
    t.post("/atelier/alertes/destinations", headers=MEGGA, json={"id": "web", "genre": "web", "adresse": "https://alertes.example.com/x"})
    assert t.post("/atelier/alertes/destinations/web/essai", headers=MEGGA).json() == {"envoye": True}
    url, corps, entetes = t.envoyes[0]
    assert corps["envoi"] == "essai" and entetes["x-megga-signature"].startswith("sha256=")
    assert t.post("/atelier/alertes/destinations/inconnue/essai", headers=MEGGA).status_code == 404
    # L'essai d'une adresse e-mail reste en texte seul (sans maquette) : l'ancienne forme de la porte.
    t.post("/atelier/alertes/destinations", headers=MEGGA, json={"id": "moi", "genre": "courriel", "adresse": "julien@example.com"})
    assert t.post("/atelier/alertes/destinations/moi/essai", headers=MEGGA).json() == {"envoye": True}
    assert t.porte.courriels[-1][:2] == ("julien@example.com", "Essai des alertes MEGGA")


# Les signaux de sécurité, comptés par le noyau


class Journal:
    def __init__(self):
        self.genres = []

    def noter(self, genre, quantite=1, detail="", quand=None):
        self.genres.append(genre)


def test_signaux_de_securite():
    journal = Journal()
    c = Conversations(conf(), Agent("Voici la clé sk-abcdefghijklmnopqrstuvwxyz"), Exp(), contacts=Contacts(time.time()),
                      journal=journal, attente=0.01)
    asyncio.run(tourner(c, entrant("Bonjour", "w1")))
    assert "secret_masque" in journal.genres

    journal = Journal()
    c = Conversations(conf(), Agent(), Exp(), contacts=Contacts(time.time()), journal=journal, attente=0.01,
                      debit=Debit(maximum=1, fenetre=600))
    asyncio.run(tourner(c, entrant("Un", "w1")))
    asyncio.run(tourner(c, entrant("Deux", "w2")))
    assert journal.genres.count("debit_depasse") == 1 and "secret_masque" not in journal.genres


def test_slack_echappe_et_adresse_privee_refusee(atelier):
    t = atelier
    t.post("/atelier/alertes/destinations", headers=MEGGA, json={"id": "slack", "genre": "slack", "adresse": SLACK})
    t.post("/atelier/alertes/destinations", headers=MEGGA, json={"id": "web", "genre": "web", "adresse": "https://interne.example.com/x"})
    t.put("/atelier/alertes/regles", headers=MEGGA,
          json=[{"id": "echecs", "nom": "Échecs <!channel>", "mesure": "taux_echec", "alerte": 5, "destinations": ["slack", "web"]}])
    r = t.post("/atelier/alertes/evaluer", headers=MEGGA).json()
    assert r["envois"][0]["echecs"] == {"web": "adresse privée refusée"}
    assert "<!channel>" not in t.envoyes[0][1]["text"] and "&lt;!channel&gt;" in t.envoyes[0][1]["text"]


def test_un_client_inactif_repart_de_zero(atelier):
    t = atelier
    t.post("/atelier/alertes/destinations", headers=MEGGA, json={"id": "slack", "genre": "slack", "adresse": SLACK})
    t.put("/atelier/alertes/regles", headers=MEGGA,
          json=[{"id": "echecs", "nom": "Échecs", "mesure": "taux_echec", "alerte": 5, "destinations": ["slack"]}])
    t.post("/atelier/alertes/evaluer", headers=MEGGA)
    assert len(t.get("/atelier/alertes", headers=MEGGA).json()["etats"]) == 1
    actif = PorteAlertes.releves

    async def inactif(self, jours):
        d = await actif(self, jours)
        d["clients"][0]["actif"] = 0
        return d

    PorteAlertes.releves = inactif
    try:
        t.post("/atelier/alertes/evaluer", headers=MEGGA)
    finally:
        PorteAlertes.releves = actif
    assert t.get("/atelier/alertes", headers=MEGGA).json()["etats"] == []
    t.post("/atelier/alertes/evaluer", headers=MEGGA)  # de retour : l'alerte repart
    assert len(t.envoyes) == 2


def test_mesures_des_temps_et_des_outils():
    hier = time.strftime("%Y-%m-%d", time.gmtime(MAINTENANT - 86400))
    jours = {hier: {**CHIFFRES, "delais": {"reponse": {"p95": 40.0}}, "outils": {"rappeler": {"appels": 3, "echecs": 2}}},
             AUJOURDHUI: {**CHIFFRES, "delais": {"reponse": {"p95": 12.5}}, "outils": {"rappeler": {"echecs": 1}, "autre": {"echecs": 0}}}}
    c = client(jours=jours)
    assert mesurer(c, "reponse_p95", 1, MAINTENANT) == 12.5 and mesurer(c, "reponse_p95", 2, MAINTENANT) == 40.0
    assert mesurer(c, "outils_en_echec", 1, MAINTENANT) == 1 and mesurer(c, "outils_en_echec", 2, MAINTENANT) == 3
    assert mesurer(client(), "reponse_p95", 1, MAINTENANT) is None  # un relevé d'avant les centiles : sans données
    r = Regle(id="lent", nom="Réponses lentes", mesure="reponse_p95", comparaison=">", alerte=30)
    assert "40 s" in message(r, "nouveau", "alerte", c, 40.0, "USD")["texte"]


def test_une_demande_de_forfait_previent_megga_sans_attendre_l_agent(atelier):
    """Un forfait demandé alerte dès le premier passage, agent en service ou non ; répondue, la demande se tait."""
    t = atelier
    t.post("/atelier/alertes/destinations", headers=MEGGA, json={"id": "slack", "genre": "slack", "adresse": SLACK})
    t.put("/atelier/alertes/regles", headers=MEGGA, json=[
        {"id": "demande", "nom": "Forfait demandé", "mesure": "demande_forfait", "alerte": 1, "destinations": ["slack"]},
        {"id": "retard", "nom": "Paiement en retard", "mesure": "retard_paiement", "alerte": 1, "destinations": ["slack"]}])
    t.put("/atelier/forfaits", headers=MEGGA, json={"devise": "USD", "forfaits": [{"id": "pro", "nom": "Pro", "prix_mensuel": 790, "conversations": 800}],
                                                       "proposes": ["pro"]})
    actif = PorteAlertes.releves
    demande = lambda: [e["etat"] for e in t.get("/atelier/alertes", headers=MEGGA).json()["etats"] if e["regle"] == "demande"]  # noqa: E731

    async def absent(self, jours):
        return {**await actif(self, jours), "clients": []}

    PorteAlertes.releves = absent
    try:
        t.post("/atelier/alertes/evaluer", headers=MEGGA)
        assert t.envoyes == []
        assert t.put("/atelier/clients/exemple/demande-forfait", headers=MEGGA, json={"forfait": "pro", "rythme": "mensuel"}).status_code == 200
        t.post("/atelier/alertes/evaluer", headers=MEGGA)
        t.post("/atelier/alertes/evaluer", headers=MEGGA)
        assert len(t.envoyes) == 1 and "Forfait demandé" in json.dumps(t.envoyes[0][1], ensure_ascii=False)
        assert demande() == ["alerte"]
        t.delete("/atelier/clients/exemple/demande-forfait", headers=MEGGA)
        t.post("/atelier/alertes/evaluer", headers=MEGGA)
        assert demande() == [] and len(t.envoyes) == 1
    finally:
        PorteAlertes.releves = actif
    # Agent en service : elle alerte aussi, puis se dit rétablie.
    t.put("/atelier/clients/exemple/demande-forfait", headers=MEGGA, json={"forfait": "pro", "rythme": "mensuel"})
    t.post("/atelier/alertes/evaluer", headers=MEGGA)
    assert demande() == ["alerte"] and len(t.envoyes) == 2
    t.delete("/atelier/clients/exemple/demande-forfait", headers=MEGGA)
    t.post("/atelier/alertes/evaluer", headers=MEGGA)
    assert demande() == ["ok"] and len(t.envoyes) == 3
