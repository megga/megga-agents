"""Lot E3 : les voix à écouter et les outils à brancher, que MEGGA propose et que l'accueil fait choisir au client."""

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from atelier import routes_propositions
from atelier.app import creer
from test_accueil import ModeleScenario, tour
from test_composio import FauxComposio
from test_lot5 import ADMIN, MEGGA, FaussePorte, jeton_client

IDENTITE = {"id": "boulangerie-du-lac", "entreprise": "Boulangerie du Lac", "zone": "europe", "numero_id": "100000000000077"}
ELISE = "EST9Ui6982FZPSi7gCHi"
OFFRE = {
    "voix": [{"id": ELISE, "nom": "Elise", "description": "Chaleureuse et posée"},
             {"id": "AbCdEfGhIj0123456789", "nom": "Hugo", "description": "Calme"}],
    "outils": [{"id": "agenda", "titre": "Google Agenda", "description": "Proposer des créneaux libres",
                "auth_config": "ac_agenda123", "boite": "googlecalendar", "outils": ["GOOGLECALENDAR_FIND_FREE_SLOTS"]},
               {"id": "courriel", "titre": "Gmail", "description": "Lire les courriels", "auth_config": "ac_gmail456",
                "boite": "gmail", "outils": ["GMAIL_FETCH_EMAILS"]}],
}


class FauxElevenLabs:
    def __init__(self):
        self.appels = []

    def __call__(self, requete: httpx.Request) -> httpx.Response:
        self.appels.append((requete.url.path, dict(requete.url.params), json.loads(requete.content), requete.headers.get("xi-api-key")))
        return httpx.Response(200, content=b"ID3" + b"\x00" * 500, headers={"content-type": "audio/mpeg"})


@pytest.fixture
def atelier(tmp_path):
    modele, voix, comp = ModeleScenario(), FauxElevenLabs(), FauxComposio()
    t = TestClient(creer({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db", "ESSAIS_DIR": str(tmp_path / "e"),
                          "ELEVENLABS_API_KEY": "cle-voix", "COMPOSIO_API_KEY": "cle-composio"},
                         porte=FaussePorte(), principal_essai=modele, transport_elevenlabs=httpx.MockTransport(voix),
                         transport_composio=httpx.MockTransport(comp)))
    t.modele, t.voix, t.composio = modele, voix, comp
    assert t.post("/atelier/clients", headers=MEGGA, json={"gabarit": "generaliste", "client": IDENTITE, "nom_agent": "Lea"}).status_code == 201
    t.client = jeton_client(t, IDENTITE["id"])
    return t


def test_megga_tient_l_offre_le_client_la_lit_sans_le_reglage(atelier):
    t = atelier
    par_defaut = t.get("/atelier/propositions", headers=t.client).json()
    assert par_defaut == {"voix": [{"id": ELISE, "nom": "Elise", "description": ""}], "outils": []}
    assert t.put("/atelier/propositions", headers=t.client, json=OFFRE).status_code == 403
    assert t.put("/atelier/propositions", headers=MEGGA, json=OFFRE).status_code == 200
    vu = t.get("/atelier/propositions", headers=t.client).json()
    assert [o["id"] for o in vu["outils"]] == ["agenda", "courriel"] and "auth_config" not in json.dumps(vu)
    assert "ac_agenda123" in json.dumps(t.get("/atelier/propositions", headers=MEGGA).json()["reglage"])
    for faux in ({**OFFRE, "voix": [{"id": ELISE, "nom": "Elise \u2014 douce"}]},
                 {**OFFRE, "outils": [{**OFFRE["outils"][0], "auth_config": "agenda"}]},
                 {**OFFRE, "outils": [{**OFFRE["outils"][0], "outils": ["find_slots"]}]},
                 {**OFFRE, "voix": [OFFRE["voix"][0], OFFRE["voix"][0]]},
                 {"voix": []}):
        assert t.put("/atelier/propositions", headers=MEGGA, json=faux).status_code == 400, faux


def test_un_extrait_dit_le_prenom_et_l_entreprise(atelier):
    t = atelier
    r = t.post(f"/atelier/clients/{IDENTITE['id']}/voix/{ELISE}/extrait", headers=t.client)
    assert r.status_code == 200 and r.headers["content-type"] == "audio/mpeg" and r.content.startswith(b"ID3")
    chemin, params, corps, cle = t.voix.appels[0]
    assert chemin == f"/v1/text-to-speech/{ELISE}" and params["output_format"] == "mp3_44100_64" and cle == "cle-voix"
    assert corps["text"] == "Bonjour, ici Lea, de Boulangerie du Lac. Comment puis-je vous aider ?" and corps["language_code"] == "fr"
    t.post(f"/atelier/clients/{IDENTITE['id']}/voix/{ELISE}/extrait", headers=t.client)
    assert len(t.voix.appels) == 1  # gardé en mémoire : redit sans rappeler ElevenLabs
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/voix/AbCdEfGhIj0123456789/extrait", headers=t.client).status_code == 404
    autre = {"id": "garage-du-port", "entreprise": "Garage du Port", "zone": "europe", "numero_id": "100000000000078"}
    t.post("/atelier/clients", headers=MEGGA, json={"gabarit": "generaliste", "client": autre, "nom_agent": "Max"})
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/voix/{ELISE}/extrait", headers=jeton_client(t, "garage-du-port")).status_code == 404


def test_les_extraits_sont_bornes_et_demandent_la_cle(atelier, tmp_path, monkeypatch):
    t = atelier
    monkeypatch.setattr(routes_propositions, "EXTRAITS_PAR_JOUR", 1)
    sans_cle = TestClient(creer({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/b.db", "ESSAIS_DIR": str(tmp_path / "f")},
                                porte=FaussePorte()))
    sans_cle.post("/atelier/clients", headers=MEGGA, json={"gabarit": "generaliste", "client": IDENTITE, "nom_agent": "Lea"})
    assert sans_cle.post(f"/atelier/clients/{IDENTITE['id']}/voix/{ELISE}/extrait", headers=MEGGA).status_code == 503
    t2 = TestClient(creer({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/c.db", "ESSAIS_DIR": str(tmp_path / "g"),
                           "ELEVENLABS_API_KEY": "cle-voix"}, porte=FaussePorte(), transport_elevenlabs=httpx.MockTransport(FauxElevenLabs())))
    t2.post("/atelier/clients", headers=MEGGA, json={"gabarit": "generaliste", "client": IDENTITE, "nom_agent": "Lea"})
    assert t2.post(f"/atelier/clients/{IDENTITE['id']}/voix/{ELISE}/extrait", headers=MEGGA).status_code == 200
    assert t2.post(f"/atelier/clients/{IDENTITE['id']}/voix/{ELISE}/extrait", headers=MEGGA).status_code == 429


def test_le_client_branche_lui_meme_un_outil_de_l_offre(atelier):
    t = atelier
    assert t.get(f"/atelier/clients/{IDENTITE['id']}/outils", headers=t.client).json()["outils"] == []
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    outils = t.get(f"/atelier/clients/{IDENTITE['id']}/outils", headers=t.client).json()["outils"]
    assert {o["id"]: o["branche"] for o in outils} == {"agenda": False, "courriel": True}  # le faux Composio : gmail actif
    r = t.post(f"/atelier/clients/{IDENTITE['id']}/outils/agenda/lien", headers=t.client,
               json={"retour": "https://console.megga.ai/accueil/boulangerie-du-lac"})
    assert r.status_code == 201 and r.json()["lien"] == "https://connect.composio.dev/l/abc"
    demande = [a for a in t.composio.appels if a[1].endswith("/connected_accounts/link")][-1]
    assert demande[3] == {"auth_config_id": "ac_agenda123", "user_id": IDENTITE["id"],
                          "callback_url": "https://console.megga.ai/accueil/boulangerie-du-lac"}
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/outils/inconnu/lien", headers=t.client).status_code == 404
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/outils/agenda/lien", headers=t.client, json={"retour": "http://x.ch"}).status_code == 400


def test_l_accueil_fait_choisir_la_voix_et_les_outils(atelier):
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    t.modele.etapes = [
        [("noter", {"sujet": "activite", "texte": "Boulangerie"}), ("proposer_voix", {}), ("proposer_outils", {})],
        "Quelle voix vous plaît ?",
        [("choisir_voix", {"voix": "AbCdEfGhIj0123456789"}), ("choisir_outil", {"outil": "agenda"}),
         ("choisir_outil", {"outil": "courriel"}), ("choisir_voix", {"voix": "inconnue"}),
         ("preparer_agent", {"modele": "generaliste", "prenom": "Rose"})],
        "Rose est prête.",
    ]
    flux = tour(t, "Une boulangerie.")
    assert "Hugo" in flux and "Google Agenda" in flux and "ac_agenda123" not in flux and "GOOGLECALENDAR" not in flux
    flux = tour(t, "Hugo, l'agenda et Gmail.")
    assert "voix inconnue" in flux and "Rose est pr" in flux
    etat = t.get(f"/atelier/clients/{IDENTITE['id']}/accueil", headers=t.client).json()
    assert etat["voix"] == "AbCdEfGhIj0123456789" and etat["outils"] == ["agenda", "courriel"] and etat["version"] == 2
    config = t.get(f"/atelier/clients/{IDENTITE['id']}/versions/2", headers=t.client).json()["config"]
    assert config["voix"]["voix"] == "AbCdEfGhIj0123456789"
    # Seul le compte déjà branché (Gmail, d'après le faux Composio) donne ses outils ; l'agenda reste à brancher.
    assert config["composio"] == {"outils": ["GMAIL_FETCH_EMAILS"]} and "connecteurs" in config["outils"]
    assert '"outils_branches": ["courriel"], "a_brancher": ["agenda"]' in flux.replace('\\"', '"')
    # Le client essaie et met en service ce qu'il a préparé, outils compris (rien que l'offre de MEGGA).
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/versions/2/essai", headers=t.client, json={"message": "Bonjour"}).status_code == 200
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/versions/2/activer", headers=t.client).status_code == 200


def test_sans_offre_d_outils_rien_n_est_propose(atelier):
    t = atelier
    t.modele.etapes = [[("proposer_outils", {}), ("choisir_outil", {"outil": "agenda"})], "D'accord."]
    flux = tour(t, "Je veux un agenda.")
    assert '{"outils": []}' in flux.replace('\\"', '"')
    assert "outil inconnu" in flux
