"""La voix qu'un client règle lui-même (PR #118, relectures du 21.11.2026) : une de l'offre de MEGGA, Elise, aucune, ou
celle qu'il a déjà. Un modèle appliqué, ou l'accueil sans nouveau choix, ne change pas sa voix."""

from test_accueil import tour
from test_lot5 import MEGGA, jeton_client
from test_propositions import ELISE, IDENTITE, OFFRE, atelier  # noqa: F401 (la fixture)

HORS_OFFRE = "HorsOffre1234567890x"
AUTRE = "AutreVoix0123456789y"
HUGO = OFFRE["voix"][1]["id"]
CLIENT = f"/atelier/clients/{IDENTITE['id']}"
URL = f"{CLIENT}/versions"


def essayer_activer(t, v, qui=None):
    qui = qui or t.client
    assert t.post(f"{URL}/{v}/essai", headers=qui, json={"message": "Bonjour"}).status_code == 200
    return t.post(f"{URL}/{v}/activer", headers=qui)


def megga_met_en_service(t, voix):
    """MEGGA pose une voix hors de son offre et la met en service ; rend le numéro de la version."""
    v = t.post(URL, headers=MEGGA, json={"changements": {"voix": {"voix": voix}}}).json()["version"]
    assert essayer_activer(t, v, MEGGA).status_code == 200
    return v


def voix_de(t, v):
    return t.get(f"{URL}/{v}", headers=t.client).json()["config"]["voix"]["voix"]


def par_l_accueil(t, voix=None):
    """Une préparation par l'agent d'accueil, avec ou sans choix de voix ; rend la version et le flux."""
    if not t.get(f"{CLIENT}/accueil", headers=t.client).json()["notes"]:
        t.modele.etapes = [[("noter", {"sujet": "activite", "texte": "Boulangerie"})], "Merci."]
        tour(t, "Une boulangerie.")
    appels = [("choisir_voix", {"voix": voix})] if voix else []
    t.modele.etapes = [[*appels, ("preparer_agent", {"modele": "generaliste", "prenom": "Rose"})], "Prête."]
    flux = tour(t, "Prépare-le.")
    return t.get(f"{CLIENT}/accueil", headers=t.client).json()["version"], flux.replace('\\"', '"')


def test_un_client_ne_regle_qu_une_voix_de_l_offre(atelier):
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    r = t.post(URL, headers=t.client, json={"changements": {"voix": HORS_OFFRE}})
    assert r.status_code == 400 and "voix" in r.text
    assert t.post(f"{CLIENT}/valider", headers=t.client, json={"changements": {"voix": HORS_OFFRE}}).status_code == 400
    r = t.post(URL, headers=t.client, json={"changements": {"voix": HUGO}})
    assert r.status_code == 201 and essayer_activer(t, r.json()["version"]).status_code == 200
    assert t.post(URL, headers=t.client, json={"changements": {"voix": None}}).status_code == 201  # par écrit
    assert t.post(URL, headers=t.client, json={}).status_code == 201  # sans changements : rien à refuser


def test_elise_reste_permise_meme_hors_de_l_offre(atelier):
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json={**OFFRE, "voix": [OFFRE["voix"][1]]})  # Hugo seul
    r = t.post(URL, headers=t.client, json={"changements": {"voix": HUGO}})
    assert essayer_activer(t, r.json()["version"]).status_code == 200
    r = t.post(URL, headers=t.client, json={"changements": {"voix": ELISE}})
    assert r.status_code == 201 and essayer_activer(t, r.json()["version"]).status_code == 200


def test_une_voix_de_megga_ne_passe_pas_par_un_brouillon(atelier):
    """Ni le brouillon de MEGGA, ni une version que le client en dérive : la voix de la base passe au brouillon (renvoyée
    telle quelle), pas à la mise en service."""
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    brouillon = t.post(URL, headers=MEGGA, json={"changements": {"voix": {"voix": HORS_OFFRE}}}).json()["version"]
    assert essayer_activer(t, brouillon).status_code == 403
    r = t.post(URL, headers=t.client, json={"changements": {"ton": "direct", "voix": HORS_OFFRE}, "base": brouillon})
    assert r.status_code == 201, r.text
    r = essayer_activer(t, r.json()["version"])
    assert r.status_code == 403 and "voix" in r.text


def test_la_voix_en_service_se_garde_et_le_retour_passe_par_megga(atelier):
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    de_megga = megga_met_en_service(t, HORS_OFFRE)
    # Le client la garde en changeant autre chose, et la reprend après un brouillon avec Elise laissé là.
    r = t.post(URL, headers=t.client, json={"changements": {"ton": "direct"}})
    assert essayer_activer(t, r.json()["version"]).status_code == 200
    assert t.post(URL, headers=t.client, json={"changements": {"voix": ELISE}}).status_code == 201
    assert t.post(URL, headers=t.client, json={"changements": {"voix": HORS_OFFRE}}).status_code == 201
    # Il passe à Elise et la met en service : la voix de MEGGA ne se reprend plus, ni par un retour à sa version.
    r = t.post(URL, headers=t.client, json={"changements": {"voix": ELISE}})
    assert essayer_activer(t, r.json()["version"]).status_code == 200
    assert t.post(URL, headers=t.client, json={"changements": {"voix": HORS_OFFRE}}).status_code == 400
    r = t.post(f"{URL}/{de_megga}/activer", headers=t.client)
    assert r.status_code == 403 and "voix" in r.text


def test_une_voix_posee_a_la_creation_se_reprend(atelier):
    """Rien en service : la référence est la version de la création."""
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    config = t.get(f"{URL}/1", headers=MEGGA).json()["config"]
    autre = {**config, "id": "fournil-b2", "voix": {**config["voix"], "voix": HORS_OFFRE}}
    assert t.post("/atelier/clients", headers=MEGGA, json={"config": autre}).status_code == 201
    url = "/atelier/clients/fournil-b2/versions"
    assert t.post(url, headers=MEGGA, json={"changements": {"voix": {"voix": ELISE}}}).status_code == 201
    client = jeton_client(t, "fournil-b2")
    r = t.post(url, headers=client, json={"changements": {"voix": HORS_OFFRE}})
    assert r.status_code == 201, r.text
    v = r.json()["version"]
    assert t.post(f"{url}/{v}/essai", headers=client, json={"message": "Bonjour"}).status_code == 200
    assert t.post(f"{url}/{v}/activer", headers=client).status_code == 200


def test_un_modele_applique_ne_change_pas_la_voix(atelier):
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    # Une voix de l'offre en service : le modèle la garde.
    r = t.post(URL, headers=t.client, json={"changements": {"voix": HUGO}})
    assert essayer_activer(t, r.json()["version"]).status_code == 200
    r = t.post(f"{CLIENT}/gabarit", headers=t.client, json={"gabarit": "generaliste"})
    assert r.status_code == 201 and voix_de(t, r.json()["version"]) == HUGO
    # Un brouillon du client avec Elise, sur Hugo en service : le modèle garde la voix du brouillon.
    assert t.post(URL, headers=t.client, json={"changements": {"voix": ELISE}}).status_code == 201
    v = t.post(f"{CLIENT}/gabarit", headers=t.client, json={"gabarit": "generaliste"}).json()["version"]
    assert voix_de(t, v) == ELISE
    # La voix de MEGGA en service, sous un brouillon de MEGGA avec une autre voix : celle en service.
    megga_met_en_service(t, HORS_OFFRE)
    assert t.post(URL, headers=MEGGA, json={"changements": {"voix": {"voix": AUTRE}}}).status_code == 201
    v = t.post(f"{CLIENT}/gabarit", headers=t.client, json={"gabarit": "generaliste"}).json()["version"]
    assert voix_de(t, v) == HORS_OFFRE and essayer_activer(t, v).status_code == 200
    # Une voix sortie de l'offre sur le dernier brouillon : celle en service aussi.
    assert t.post(URL, headers=t.client, json={"changements": {"voix": HUGO}}).status_code == 201
    t.put("/atelier/propositions", headers=MEGGA, json={**OFFRE, "voix": [OFFRE["voix"][0]]})  # MEGGA retire Hugo
    v = t.post(f"{CLIENT}/gabarit", headers=t.client, json={"gabarit": "generaliste"}).json()["version"]
    assert voix_de(t, v) == HORS_OFFRE and essayer_activer(t, v).status_code == 200


def test_l_accueil_ne_pose_une_voix_que_choisie_depuis_la_derniere_preparation(atelier):
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    v, _ = par_l_accueil(t, HUGO)
    assert voix_de(t, v) == HUGO and essayer_activer(t, v).status_code == 200
    # MEGGA pose sa voix ; le client revient pour autre chose : son ancien choix ne l'écrase pas.
    megga_met_en_service(t, HORS_OFFRE)
    v, flux = par_l_accueil(t)
    assert voix_de(t, v) == HORS_OFFRE and '"mise_en_service": "client"' in flux
    # Un nouveau choix l'emporte, même sur la voix de MEGGA.
    v, _ = par_l_accueil(t, HUGO)
    assert voix_de(t, v) == HUGO and essayer_activer(t, v).status_code == 200
    # Le client passe à Elise ailleurs : l'accueil sans nouveau choix ne remet pas Hugo.
    r = t.post(URL, headers=t.client, json={"changements": {"voix": ELISE}})
    assert essayer_activer(t, r.json()["version"]).status_code == 200
    v, _ = par_l_accueil(t)
    assert voix_de(t, v) == ELISE


def test_megga_non_plus_ne_change_pas_la_voix_sans_la_choisir(atelier):
    """Un brouillon de MEGGA (l'accueil à l'essai, un modèle appliqué) garde la voix ; le client qui prépare ensuite aussi."""
    t = atelier
    t.put("/atelier/propositions", headers=MEGGA, json=OFFRE)
    r = t.post(URL, headers=t.client, json={"changements": {"voix": HUGO}})
    assert essayer_activer(t, r.json()["version"]).status_code == 200
    t.modele.etapes = [[("noter", {"sujet": "activite", "texte": "Boulangerie"})], "Merci."]
    tour(t, "Une boulangerie.", entetes=MEGGA)
    t.modele.etapes = [[("preparer_agent", {"modele": "generaliste", "prenom": "Rose"})], "Prête."]
    tour(t, "Prépare-le.", entetes=MEGGA)
    assert voix_de(t, t.get(f"{CLIENT}/accueil", headers=MEGGA).json()["version"]) == HUGO
    r = t.post(f"{CLIENT}/gabarit", headers=MEGGA, json={"gabarit": "generaliste"})
    assert r.status_code == 201 and voix_de(t, r.json()["version"]) == HUGO
    v, _ = par_l_accueil(t)
    assert voix_de(t, v) == HUGO


def test_un_etat_d_avant_la_marque_garde_un_choix_pas_encore_prepare():
    from atelier import accueil

    assert accueil.lu({"voix": HUGO, "version": None})["voix_a_poser"] is True
    assert accueil.lu({"voix": HUGO, "version": 3})["voix_a_poser"] is False
    assert accueil.lu({"voix": None, "version": None})["voix_a_poser"] is False
    assert accueil.lu({"voix": HUGO, "version": 3, "voix_a_poser": True})["voix_a_poser"] is True
    assert accueil.lu(None) == accueil.vide()
