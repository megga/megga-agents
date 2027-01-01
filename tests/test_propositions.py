"""Lot E3 : les voix à écouter et les outils à brancher, que MEGGA propose et que l'accueil fait choisir au client."""

import asyncio
import json
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from atelier import routes_propositions
from atelier.app import creer
from test_accueil import ModeleScenario, tour
from test_composio import FauxComposio, journal, leve, rend
from test_lot5 import ADMIN, MEGGA, FaussePorte, conf_exemple, jeton_client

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
    return ouvrir(tmp_path, {"gabarit": "generaliste", "client": IDENTITE, "nom_agent": "Lea"})


def ouvrir(tmp_path, creation: dict) -> TestClient:
    modele, voix, comp = ModeleScenario(), FauxElevenLabs(), FauxComposio()
    t = TestClient(creer({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db", "ESSAIS_DIR": str(tmp_path / "e"),
                          "ELEVENLABS_API_KEY": "cle-voix", "COMPOSIO_API_KEY": "cle-composio"},
                         porte=FaussePorte(), principal_essai=modele, transport_elevenlabs=httpx.MockTransport(voix),
                         transport_composio=httpx.MockTransport(comp)))
    t.modele, t.voix, t.composio = modele, voix, comp
    assert t.post("/atelier/clients", headers=MEGGA, json=creation).status_code == 201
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


def test_un_reglage_parti_d_une_lecture_perimee_est_refuse(atelier):
    t = atelier
    lu = t.get("/atelier/propositions", headers=MEGGA).json()
    assert "empreinte" not in t.get("/atelier/propositions", headers=t.client).json()
    un = t.put("/atelier/propositions", headers=MEGGA, json={**OFFRE, "empreinte": lu["empreinte"]})
    assert un.status_code == 200 and un.json()["empreinte"] == t.get("/atelier/propositions", headers=MEGGA).json()["empreinte"]
    # La seconde page part de la même lecture : refusée, l'ajout de la première reste
    deux = t.put("/atelier/propositions", headers=MEGGA, json={**lu["reglage"], "empreinte": lu["empreinte"]})
    assert deux.status_code == 409
    assert [v["nom"] for v in t.get("/atelier/propositions", headers=MEGGA).json()["voix"]] == ["Elise", "Hugo"]
    # L'empreinte rendue par un réglage sert au suivant ; sans empreinte (une console plus ancienne), rien ne change
    assert t.put("/atelier/propositions", headers=MEGGA, json={**lu["reglage"], "empreinte": un.json()["empreinte"]}).status_code == 200
    assert t.put("/atelier/propositions", headers=MEGGA, json=OFFRE).status_code == 200


def test_deux_reglages_simultanes_d_une_meme_lecture(atelier, monkeypatch):
    t = atelier
    lire = routes_propositions.propositions.lire

    def lentement(reglages):
        p = lire(reglages)
        time.sleep(0.1)  # l'autre réglage arrive entre la lecture et l'écriture
        return p

    monkeypatch.setattr(routes_propositions.propositions, "lire", lentement)
    empreinte = t.get("/atelier/propositions", headers=MEGGA).json()["empreinte"]

    async def partir():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=t.app), base_url="http://atelier") as c:
            return await asyncio.gather(*(c.put("/atelier/propositions", headers=MEGGA, json={**OFFRE, "voix": [v], "empreinte": empreinte})
                                          for v in OFFRE["voix"]))

    assert sorted(r.status_code for r in asyncio.run(partir())) == [200, 409]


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
    t2.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    assert t2.post(f"/atelier/clients/{IDENTITE['id']}/voix/{ELISE}/extrait", headers=MEGGA).status_code == 200
    r = t2.post(f"/atelier/clients/{IDENTITE['id']}/voix/{ELISE}/extrait", headers=MEGGA)
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"  # gardé : rejoué sans compter
    assert t2.post(f"/atelier/clients/{IDENTITE['id']}/voix/AbCdEfGhIj0123456789/extrait", headers=MEGGA).status_code == 429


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
    for retour in ("http://x.ch", "https://ailleurs.ch/accueil", "https://megga.ai.ailleurs.ch/x"):
        assert t.post(f"/atelier/clients/{IDENTITE['id']}/outils/agenda/lien", headers=t.client, json={"retour": retour}).status_code == 400


def test_le_client_debranche_son_compte(atelier):
    t = atelier
    base = f"/atelier/clients/{IDENTITE['id']}/outils"
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    # Un compte d'une autre boîte n'est jamais supprimé, même si Composio ignore le filtre (le faux l'ignore).
    r = t.delete(f"{base}/agenda/compte", headers=t.client)
    assert r.status_code == 200 and r.json()["comptes"] == 0 and t.composio.supprimes == set()
    r = t.delete(f"{base}/courriel/compte", headers=t.client)
    assert r.json() == {"client": IDENTITE["id"], "outil": "courriel", "comptes": 1} and t.composio.supprimes == {"ca_1"}
    lectures = [a[2] for a in t.composio.appels if a[0] == "GET" and a[1].endswith("/connected_accounts") and "toolkit_slugs" in a[2]]
    assert lectures and all(x["user_ids"] == IDENTITE["id"] or x["user_ids"].startswith("verification-") for x in lectures)
    assert not any(o["branche"] for o in t.get(base, headers=t.client).json()["outils"])
    assert t.delete(f"{base}/courriel/compte", headers=t.client).json()["comptes"] == 0  # refait : rien de plus
    # Hors de l'offre, chez un autre client, sans jeton, Composio en panne : refusé.
    assert t.delete(f"{base}/inconnu/compte", headers=t.client).status_code == 404
    assert t.delete("/atelier/clients/voisin/outils/courriel/compte", headers=t.client).status_code == 404
    assert t.delete(f"{base}/courriel/compte").status_code == 401
    t.composio.supprimes, t.composio.sans_filtre = set(), True  # Composio ne filtre plus par client : rien n'est supprimé
    assert t.delete(f"{base}/courriel/compte", headers=t.client).status_code == 502 and t.composio.supprimes == set()
    t.composio.echec = True
    assert t.delete(f"{base}/courriel/compte", headers=t.client).status_code == 502


@pytest.mark.parametrize("panne, genre", [(rend(500, text="TEXTE"), "Composio 500"), (leve(httpx.ReadError("TEXTE")), "ReadError")])
def test_une_panne_du_service_laisse_son_genre_au_journal(atelier, caplog, panne, genre):
    t, base = atelier, f"/atelier/clients/{IDENTITE['id']}"
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    t.composio.echec, t.composio.panne = True, panne
    for appel, statut, ligne in (
            (lambda: t.get(f"{base}/composio/comptes", headers=MEGGA), 502, "Composio injoignable"),
            (lambda: t.get(f"{base}/outils", headers=t.client), 502, "Composio injoignable"),
            (lambda: t.post(f"{base}/outils/agenda/lien", headers=t.client), 502, "Composio injoignable"),
            (lambda: t.delete(f"{base}/outils/courriel/compte", headers=t.client), 502, "Composio, débranchement en échec"),
            (lambda: t.post(f"{base}/accueil/preparer", headers=t.client), 409,
             f"Composio injoignable pour l'accueil de {IDENTITE['id']}")):
        caplog.clear()
        r = appel()
        assert r.status_code == statut and "TEXTE" not in r.text, r.text
        assert journal(caplog) == [f"{ligne} : {genre}"]


def test_megga_lit_toujours_le_refus_du_service(atelier):
    t = atelier
    t.composio.echec, t.composio.panne = True, rend(400, text="TEXTE")
    r = t.get(f"/atelier/clients/{IDENTITE['id']}/composio/comptes", headers=MEGGA)
    assert r.status_code == 400 and r.json() == {"erreur": "refusé par Composio", "details": {"texte": "TEXTE"}}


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
    assert etat["voix_a_poser"] is False  # posée par cette préparation : la suivante ne la repose pas sans nouveau choix
    assert etat["noms"]["voix"] == "Hugo" and etat["noms"]["outils"] == ["Google Agenda", "Gmail"]  # Réglages (lot E4)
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


def preparer(t, *outils, prenom="Rose"):
    """Un tour où l'accueil choisit ces outils et prépare l'agent ; rend la configuration du brouillon et le flux."""
    t.modele.etapes = [[*(("choisir_outil", {"outil": o}) for o in outils),
                        ("preparer_agent", {"modele": "generaliste", "prenom": prenom})], "Prête."]
    flux = tour(t, "Je tiens une boulangerie." if not outils else "Avec ces outils.")
    etat = t.get(f"/atelier/clients/{IDENTITE['id']}/accueil", headers=t.client).json()
    v = etat["version"]
    return t.get(f"/atelier/clients/{IDENTITE['id']}/versions/{v}", headers=t.client).json()["config"], v, flux


def test_un_outil_retire_de_l_offre_ou_par_le_client_part_aussi(atelier):
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    t.modele.etapes = [[("noter", {"sujet": "activite", "texte": "Boulangerie"})], "Merci."]
    tour(t, "Une boulangerie.")
    config, _, _ = preparer(t, "courriel")
    assert config["composio"] == {"outils": ["GMAIL_FETCH_EMAILS"]} and "connecteurs" in config["outils"]
    t.put("/atelier/propositions", headers=MEGGA, json={**OFFRE, "outils": [OFFRE["outils"][0]]})  # MEGGA retire Gmail
    config, _, _ = preparer(t)
    assert config["composio"] is None and "connecteurs" not in config["outils"]
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    config, _, _ = preparer(t, "courriel")
    assert config["composio"] == {"outils": ["GMAIL_FETCH_EMAILS"]}
    t.modele.etapes = [[("retirer_outil", {"outil": "courriel"})], [("preparer_agent", {})], "C'est fait."]
    tour(t, "Finalement, pas Gmail.")
    etat = t.get(f"/atelier/clients/{IDENTITE['id']}/accueil", headers=t.client).json()
    config = t.get(f"/atelier/clients/{IDENTITE['id']}/versions/{etat['version']}", headers=t.client).json()["config"]
    assert etat["outils"] == [] and config["composio"] is None


def test_les_outils_de_megga_restent_et_une_panne_de_composio_ne_retire_rien(atelier):
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    # MEGGA a donné un outil à ce client, hors de l'offre.
    r = t.post(f"/atelier/clients/{IDENTITE['id']}/versions", headers=MEGGA,
               json={"changements": {"outils": ["connecteurs"], "composio": {"outils": ["HUBSPOT_LIST_CONTACTS"]}}})
    assert r.status_code == 201, r.text
    t.modele.etapes = [[("noter", {"sujet": "activite", "texte": "Boulangerie"})], "Merci."]
    tour(t, "Une boulangerie.")
    config, _, _ = preparer(t, "courriel")
    assert config["composio"] == {"outils": ["HUBSPOT_LIST_CONTACTS", "GMAIL_FETCH_EMAILS"]} and "connecteurs" in config["outils"]
    avant = t.get(f"/atelier/clients/{IDENTITE['id']}/accueil", headers=t.client).json()["version"]
    t.composio.echec = True  # Composio ne répond plus : la préparation est refusée, rien n'est retiré
    t.modele.etapes = [[("preparer_agent", {})], "Désolé."]
    flux = tour(t, "Prépare-le.")
    assert "comptes branchés ne répondent pas" in flux
    assert t.get(f"/atelier/clients/{IDENTITE['id']}/accueil", headers=t.client).json()["version"] == avant
    t.composio.echec = False
    config, _, _ = preparer(t)  # le client retire Gmail : l'outil de MEGGA reste
    assert config["composio"] == {"outils": ["HUBSPOT_LIST_CONTACTS", "GMAIL_FETCH_EMAILS"]}  # Gmail toujours choisi et branché
    t.modele.etapes = [[("retirer_outil", {"outil": "courriel"})], [("preparer_agent", {})], "C'est fait."]
    tour(t, "Plus de Gmail.")
    etat = t.get(f"/atelier/clients/{IDENTITE['id']}/accueil", headers=t.client).json()
    config = t.get(f"/atelier/clients/{IDENTITE['id']}/versions/{etat['version']}", headers=t.client).json()["config"]
    assert config["composio"] == {"outils": ["HUBSPOT_LIST_CONTACTS"]} and "connecteurs" in config["outils"]  # celui de MEGGA reste


def test_un_client_en_service_prend_un_outil_de_l_offre_et_le_met_en_service_lui_meme(atelier):
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    t.modele.etapes = [[("noter", {"sujet": "activite", "texte": "Boulangerie"})], "Merci."]
    tour(t, "Une boulangerie.")
    _, v, flux = preparer(t)
    assert '"mise_en_service": "client"' in flux.replace('\\"', '"')
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/versions/{v}/essai", headers=t.client, json={"message": "Bonjour"}).status_code == 200
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/versions/{v}/activer", headers=t.client).status_code == 200
    _, v, flux = preparer(t, "courriel")  # un outil de l'offre, agent déjà en service : toujours au client
    assert '"mise_en_service": "client"' in flux.replace('\\"', '"')
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/versions/{v}/essai", headers=t.client, json={"message": "Bonjour"}).status_code == 200
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/versions/{v}/activer", headers=t.client).status_code == 200


CONNECTEURS = {"outils": ["connecteurs"]}
GMAIL, HUBSPOT = ["GMAIL_FETCH_EMAILS"], ["HUBSPOT_LIST_CONTACTS"]
PAR_MEGGA = "cette version donne de nouveaux connecteurs à vos partenaires ou à vos visiteurs : sa mise en service passe par MEGGA"


def un_agent(tmp_path, **reglages) -> TestClient:
    """L'atelier, l'offre, et un client créé avec un connecteur et ces réglages de MEGGA, qui a dit son activité."""
    t = ouvrir(tmp_path, {"config": conf_exemple(id=IDENTITE["id"], **CONNECTEURS, composio={"outils": HUBSPOT}, **reglages)})
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    t.modele.etapes = [[("noter", {"sujet": "activite", "texte": "Boulangerie"})], "Merci."]
    tour(t, "Une boulangerie.")
    return t


def en_service(t) -> int | None:
    return t.get(f"/atelier/clients/{IDENTITE['id']}", headers=MEGGA).json()["version_en_service"]


def activer(t, v: int, qui=None, **corps):
    """Le client (ou MEGGA) met cette version en service, après son essai."""
    url = f"/atelier/clients/{IDENTITE['id']}/versions/{v}"
    assert t.post(f"{url}/essai", headers=t.client, json={"message": "Bonjour"}).status_code == 200
    return t.post(f"{url}/activer", headers=qui or t.client, json=corps)


@pytest.mark.parametrize("deja", [False, True], ids=["première", "suivante"])
@pytest.mark.parametrize("reglages, par", [
    ({"roles": {"visiteur": CONNECTEURS}}, "megga"), ({"roles": {"partenaire": CONNECTEURS, "visiteur": {}}}, "megga"),
    ({"roles": {"visiteur": CONNECTEURS}, "api": {"connecteurs": GMAIL}}, "megga"),
    ({}, "client"), ({"api": {"connecteurs": GMAIL}}, "client"),
    ({"roles": {"gestionnaire": CONNECTEURS, "visiteur": {}}, "api": {"connecteurs": GMAIL}}, "client"),
    ({"roles": {"visiteur": {**CONNECTEURS, "connecteurs": HUBSPOT}}}, "client"),
], ids=["visiteur", "partenaire", "visiteur et API", "sans rôles", "sans rôles, API", "gestionnaire", "liste du rôle"])
def test_qui_met_en_service_un_outil_que_le_client_prend(tmp_path, reglages, par, deja):
    """Comparé à la version en service, ou à la création pour la première mise en service."""
    t = un_agent(tmp_path, **reglages)
    if deja:
        assert activer(t, 1, MEGGA).status_code == 200
    config, v, flux = preparer(t, "courriel")
    assert config["composio"] == {"outils": HUBSPOT + GMAIL} and f'"mise_en_service": "{par}"' in flux.replace('\\"', '"')
    r = activer(t, v)
    if par == "client":
        assert r.status_code == 200 and en_service(t) == v
        return
    assert r.status_code == 403 and r.json()["erreur"] == PAR_MEGGA and en_service(t) == (1 if deja else None)
    assert activer(t, v, MEGGA).status_code == (409 if deja else 200)
    assert not deja or activer(t, v, MEGGA, elargir=True).status_code == 200
    assert en_service(t) == v


def test_un_client_retire_seul_un_outil_et_megga_le_rend(tmp_path):
    t = un_agent(tmp_path, roles={"visiteur": CONNECTEURS})
    _, avec, _ = preparer(t, "courriel")
    assert activer(t, avec, MEGGA).status_code == 200
    t.modele.etapes = [[("retirer_outil", {"outil": "courriel"})], "D'accord."]
    tour(t, "Plus de Gmail.")
    config, sans, flux = preparer(t)
    assert config["composio"] == {"outils": HUBSPOT} and '"mise_en_service": "client"' in flux.replace('\\"', '"')
    assert activer(t, sans).status_code == 200
    # Revenir à la version d'avant, déjà publiée, rend l'outil aux visiteurs
    r = activer(t, avec)
    assert r.status_code == 403 and r.json()["erreur"] == PAR_MEGGA and en_service(t) == sans


def test_un_brouillon_de_megga_ne_passe_pas_par_une_version_derivee(atelier):
    """Première mise en service comprise : comparée à la création, pas seulement à une version en service."""
    t = atelier
    r = t.post(f"/atelier/clients/{IDENTITE['id']}/versions", headers=MEGGA, json={"changements": {"consignes": "Consignes sur mesure."}})
    assert r.status_code == 201
    r = t.post(f"/atelier/clients/{IDENTITE['id']}/versions", headers=t.client, json={"changements": {"ton": "direct"}})
    v = r.json()["version"]
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/versions/{v}/essai", headers=t.client, json={"message": "Bonjour"}).status_code == 200
    r = t.post(f"/atelier/clients/{IDENTITE['id']}/versions/{v}/activer", headers=t.client)
    assert r.status_code == 403 and "passe par MEGGA" in r.text
    t.modele.etapes = [[("noter", {"sujet": "activite", "texte": "Boulangerie"})], "Merci."]
    tour(t, "Une boulangerie.")
    _, v, flux = preparer(t)  # l'accueil le dit d'avance : MEGGA mettra cette version en service
    assert '"mise_en_service": "megga"' in flux.replace('\\"', '"')


def test_une_panne_d_un_outil_ne_montre_rien_de_technique(atelier, monkeypatch):
    t = atelier
    from atelier import versions as module_versions

    def panne(*a, **k):
        raise RuntimeError('connection to server at "ep-x.neon.tech" (10.0.0.7), port 5432 failed')

    monkeypatch.setattr(module_versions.Versions, "ajouter", panne)
    t.modele.etapes = [[("noter", {"sujet": "activite", "texte": "Boulangerie"}),
                        ("preparer_agent", {"modele": "generaliste", "prenom": "Rose"})], "Hum."]
    flux = tour(t, "Une boulangerie.")
    assert "10.0.0.7" not in flux and "neon" not in flux and "un souci technique" in flux


def test_l_accueil_demande_a_claude_un_outil_a_la_fois(tmp_path, monkeypatch):
    import noyau.agent

    vu = {}
    modele = ModeleScenario()

    def fabrique(nom, cles, **k):
        vu["nom"], vu["cache"] = nom, k.get("cache")
        return modele

    monkeypatch.setattr(noyau.agent, "modele", fabrique)
    t = TestClient(creer({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/d.db", "ESSAIS_DIR": str(tmp_path / "h")},
                         porte=FaussePorte()))
    t.post("/atelier/clients", headers=MEGGA, json={"gabarit": "generaliste", "client": IDENTITE, "nom_agent": "Lea"})
    t.client = jeton_client(t, IDENTITE["id"])
    modele.etapes = ["Bonjour."]
    tour(t, "Bonjour.")
    assert vu == {"nom": "claude-sonnet-5-5", "cache": True}
    assert modele.request_params["tool_choice"] == {"type": "auto", "disable_parallel_tool_use": True}


def test_un_outil_que_megga_retire_de_l_offre_ne_bloque_pas_le_client_qui_l_avait(atelier):
    """Le client en service avec Gmail ; MEGGA retire Gmail de l'offre ; l'accueil prépare sans Gmail : le client met
    lui-même cette version en service (retirer un outil de l'offre n'est pas changer un réglage de MEGGA)."""
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    t.modele.etapes = [[("noter", {"sujet": "activite", "texte": "Boulangerie"})], "Merci."]
    tour(t, "Une boulangerie.")
    config, v, _ = preparer(t, "courriel")
    assert config["composio"] == {"outils": ["GMAIL_FETCH_EMAILS"]}
    t.post(f"/atelier/clients/{IDENTITE['id']}/versions/{v}/essai", headers=t.client, json={"message": "Bonjour"})
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/versions/{v}/activer", headers=t.client).status_code == 200
    t.put("/atelier/propositions", headers=MEGGA, json={**OFFRE, "outils": [OFFRE["outils"][0]]})
    t.modele.etapes = [[("noter", {"sujet": "horaires", "texte": "7h-19h"})], [("preparer_agent", {})], "Prête."]
    flux = tour(t, "Ouvert de 7h à 19h.")
    assert '"mise_en_service": "client"' in flux.replace('\\"', '"')
    v = t.get(f"/atelier/clients/{IDENTITE['id']}/accueil", headers=t.client).json()["version"]
    config = t.get(f"/atelier/clients/{IDENTITE['id']}/versions/{v}", headers=t.client).json()["config"]
    assert config["composio"] is None
    t.post(f"/atelier/clients/{IDENTITE['id']}/versions/{v}/essai", headers=t.client, json={"message": "Bonjour"})
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/versions/{v}/activer", headers=t.client).status_code == 200


def test_la_marque_de_l_accueil_suit_la_version_meme_faite_ailleurs(atelier):
    """Ce que l'accueil a ajouté est écrit avec la version et suit une version faite dans Réglages : un outil ajouté par
    l'accueil ne devient jamais un outil de MEGGA, même si l'état de l'accueil s'est perdu entre-temps."""
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    t.modele.etapes = [[("noter", {"sujet": "activite", "texte": "Boulangerie"})], "Merci."]
    tour(t, "Une boulangerie.")
    _, v, _ = preparer(t, "courriel")
    assert t.get(f"/atelier/clients/{IDENTITE['id']}/versions/{v}", headers=t.client).json()["accueil"] == ["GMAIL_FETCH_EMAILS"]
    r = t.post(f"/atelier/clients/{IDENTITE['id']}/versions", headers=t.client, json={"changements": {"ton": "direct"}})
    assert r.json()["accueil"] == ["GMAIL_FETCH_EMAILS"]
    t.put("/atelier/propositions", headers=MEGGA, json={**OFFRE, "outils": [OFFRE["outils"][0]]})
    config, _, _ = preparer(t)
    assert config["composio"] is None and config["ton"] == "chaleureux et professionnel, vouvoie en français"


def test_un_client_repris_en_main_le_sait_d_avance(atelier):
    t = atelier
    assert t.post(f"/atelier/clients/{IDENTITE['id']}/reprise", headers=MEGGA, json={"gere_par_megga": True}).status_code == 200
    t.modele.etapes = [[("noter", {"sujet": "activite", "texte": "Boulangerie"})], "Merci."]
    tour(t, "Une boulangerie.")
    _, _, flux = preparer(t)
    assert '"mise_en_service": "megga"' in flux.replace('\\"', '"')


def test_sans_cle_composio_la_preparation_est_refusee_plutot_que_de_retirer(atelier, tmp_path):
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    t.modele.etapes = [[("noter", {"sujet": "activite", "texte": "Boulangerie"})], "Merci."]
    tour(t, "Une boulangerie.")
    config, _, _ = preparer(t, "courriel")
    assert config["composio"] == {"outils": ["GMAIL_FETCH_EMAILS"]}
    avant = t.get(f"/atelier/clients/{IDENTITE['id']}/accueil", headers=t.client).json()["version"]
    # Le même atelier relancé sans COMPOSIO_API_KEY : l'outil marqué ne part pas en silence.
    sans = TestClient(creer({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db", "ESSAIS_DIR": str(tmp_path / "e"),
                             "ELEVENLABS_API_KEY": "cle-voix"},
                            porte=FaussePorte(), principal_essai=t.modele))
    sans.modele, sans.client = t.modele, t.client
    t.modele.etapes = [[("preparer_agent", {})], "Désolé."]
    flux = tour(sans, "Prépare-le.")
    assert "comptes branchés ne répondent pas" in flux
    assert sans.get(f"/atelier/clients/{IDENTITE['id']}/accueil", headers=t.client).json()["version"] == avant
