"""La structure gardée à la source (point 3 de l'étape 4 du plan de la fiche PDF, 16.12.2026) : Alix propose la même
description découpée en intertitres et en listes (structurer_annonces). Le code refuse tout mot changé, en français comme
en anglais, et deux langues de formes différentes ; rien ne s'écrit avant confirmer_action, au message suivant, avec la
version lue (sha). Un lot de trois annonces au plus se confirme d'un seul oui. Annonces inventées."""

import copy

import pytest

from packs.immobilier import annonces as module_annonces
from packs.immobilier import garde
from test_lot7_2 import GREG, Tour, alix, run  # noqa: F401 (alix : la doublure de la gestion)

MAISON = {"slug": "hermance-maison-village", "titre": "Maison de village rénovée près du port", "localite": "Hermance",
          "adresse": "1248 Hermance", "categorie": "Maison", "transaction": "vente", "prix": "CHF 2’900’000",
          "accroche": "Au cœur du village.", "photos": [["h.jpg", "façade"]], "courtier": "greg", "enLigne": True,
          "description": ["Une maison de village entièrement rénovée en 2021.", "Le rez-de-chaussée",
                          "Un séjour lumineux de 40 m² ouvert sur la cuisine.", "Les prestations", "Chauffage au sol",
                          "Cave voûtée", "Jardin de 200 m²"],
          "en": {"titre": "Renovated village house near the harbour", "accroche": "In the heart of the village.",
                 "description": ["A village house fully renovated in 2021.", "The ground floor",
                                 "A bright 40 m² living room open to the kitchen.", "Features", "Underfloor heating",
                                 "Vaulted cellar", "200 m² garden"]}}

CHALET = {"slug": "verbier-chalet-pistes", "titre": "Chalet au pied des pistes", "localite": "Verbier", "adresse": "1936 Verbier",
          "categorie": "Chalet", "transaction": "vente", "prix": "CHF 6’400’000", "photos": [["v.jpg", ""]], "courtier": "greg",
          "enLigne": True, "description": ["Un chalet de cinq chambres. Équipements : sauna, hammam, cave à vin."],
          "en": {"titre": "Chalet at the foot of the slopes",
                 "description": ["A five-bedroom chalet. Amenities: sauna, steam room, wine cellar."]}}

FR = """Une maison de village entièrement rénovée en 2021.

## Le rez-de-chaussée

Un séjour lumineux de 40 m² ouvert sur la cuisine.

## Les prestations

- Chauffage au sol
- Cave voûtée
- Jardin de 200 m²"""

EN = """A village house fully renovated in 2021.

## The ground floor

A bright 40 m² living room open to the kitchen.

## Features

- Underfloor heating
- Vaulted cellar
- 200 m² garden"""

CHALET_FR = "Un chalet de cinq chambres.\n\n## Équipements :\n\n- sauna,\n- hammam,\n- cave à vin."
CHALET_EN = "A five-bedroom chalet.\n\n## Amenities:\n\n- sauna,\n- steam room,\n- wine cellar."


@pytest.fixture
def banc(alix):
    o, site, *_ = alix
    site.annonces[MAISON["slug"]] = copy.deepcopy(MAISON)
    site.annonces[CHALET["slug"]] = copy.deepcopy(CHALET)
    return o, site


def ecritures(site):
    return [a for a in site.appels if a[0] == "PUT"]


def test_voir_annonce_signale_une_description_sans_structure(banc):
    o, _ = banc
    assert "Structure : la description n'a ni intertitre ni liste" in run(o["voir_annonce"](MAISON["slug"], Tour(GREG, "t1")))
    # Une liste déjà là (l'annonce de Cologny) : rien n'est signalé.
    assert "Structure :" not in run(o["voir_annonce"]("cologny-villa-lac", Tour(GREG, "t1")))


def test_une_annonce_decoupee_au_oui_seulement(banc):
    o, site = banc
    r = run(o["structurer_annonces"]([{"slug": MAISON["slug"], "description": FR, "description_en": EN}], Tour(GREG, "t1")))
    assert r.startswith("À confirmer (découper la description de « Maison de village rénovée près du port », Hermance) :\n")
    assert FR in r and MAISON["slug"] + " »" in r  # le slug ne sert qu'à confirmer_action
    assert r.replace(f"(slug « {MAISON['slug']} »)", "").count(MAISON["slug"]) == 0
    assert ecritures(site) == [] and site.annonces[MAISON["slug"]]["description"] == MAISON["description"]
    with pytest.raises(ValueError, match="pas encore répondu"):
        run(o["confirmer_action"](MAISON["slug"], Tour(GREG, "t1")))
    fait = run(o["confirmer_action"](MAISON["slug"], Tour(GREG, "t2")))
    assert fait == ("Description découpée enregistrée : « Maison de village rénovée près du port ». "
                    "Le site sera à jour dans quelques minutes.")
    a = site.annonces[MAISON["slug"]]
    assert a["description"] == garde.blocs(FR) and a["en"]["description"] == garde.blocs(EN)
    assert a["description"][1] == ["titre", "Le rez-de-chaussée"]
    assert a["description"][4] == ["liste", ["Chauffage au sol", "Cave voûtée", "Jardin de 200 m²"]]
    assert garde.forme(a["description"]) == garde.forme(a["en"]["description"]) == ["p", "t", "p", "t", "l3"]
    # Les mots, eux, n'ont pas bougé.
    assert module_annonces.mots_de(a["description"]) == module_annonces.mots_de(MAISON["description"])
    assert module_annonces.mots_de(a["en"]["description"]) == module_annonces.mots_de(MAISON["en"]["description"])


def test_un_paragraphe_coupe_en_intertitre_et_liste(banc):
    """Les séparations changent à l'intérieur d'un paragraphe ; la ponctuation reste où elle était."""
    o, site = banc
    run(o["structurer_annonces"]([{"slug": CHALET["slug"], "description": CHALET_FR, "description_en": CHALET_EN}], Tour(GREG, "t1")))
    run(o["confirmer_action"](CHALET["slug"], Tour(GREG, "t2")))
    assert site.annonces[CHALET["slug"]]["description"] == ["Un chalet de cinq chambres.", ["titre", "Équipements :"],
                                                            ["liste", ["sauna,", "hammam,", "cave à vin."]]]


@pytest.mark.parametrize("fr, en, attendu", [
    (FR.replace("lumineux", "très lumineux"), EN, "description française .* changent \\(au mot 13, « très » au lieu de « lumineux »\\)"),
    (FR, EN.replace("Vaulted cellar", "Wine cellar"), "description anglaise .* changent"),
    (FR.replace("- Cave voûtée\n- Jardin de 200 m²", "- Jardin de 200 m²\n- Cave voûtée"), EN, "changent"),  # l'ordre
    (FR.replace("\n- Jardin de 200 m²", ""), EN, "changent \\(27 mots au lieu de 31\\)"),  # un mot en moins
    (FR + "\n\nVue sur le lac.", EN, "changent"),  # un mot en plus
    (FR.replace("## Les prestations", "##Les prestations"), EN, "changent"),  # « ## » collé : un mot de plus
    (FR.replace("2021.", "2021"), EN, "changent"),  # la ponctuation compte
    (FR.replace("- Chauffage", "Chauffage"), EN, "changent"),  # une liste mêlée de texte : le tiret reste un mot
])
def test_un_mot_change_rien_n_est_prepare(banc, fr, en, attendu):
    o, site = banc
    with pytest.raises(ValueError, match=attendu) as e:
        run(o["structurer_annonces"]([{"slug": MAISON["slug"], "description": fr, "description_en": en}], Tour(GREG, "t1")))
    assert "« Maison de village rénovée près du port », Hermance" in str(e.value) and MAISON["slug"] not in str(e.value)
    with pytest.raises(ValueError, match="aucune action préparée"):
        run(o["confirmer_action"](MAISON["slug"], Tour(GREG, "t2")))
    assert ecritures(site) == []


def test_une_liste_aplatie_perd_ses_puces_devant_ses_elements_seulement(banc):
    """Une description aplatie autrefois (« Prestations : - Piscine - Jardin ») : la puce tombe là où commence un élément
    de liste, nulle part ailleurs, et un élément ne commence jamais par une puce."""
    o, site = banc
    site.annonces[CHALET["slug"]]["description"] = ["Prestations : - Piscine - Jardin"]
    site.annonces[CHALET["slug"]]["en"]["description"] = ["Features: • Pool • Garden"]
    for fr, en in (("Prestations :\n\n- - Piscine\n- - Jardin", "Features:\n\n- • Pool\n- • Garden"),
                   ("Prestations :\n\n- Piscine\n- - Jardin", "Features:\n\n- Pool\n- • Garden")):
        with pytest.raises(ValueError, match="changent"):
            run(o["structurer_annonces"]([{"slug": CHALET["slug"], "description": fr, "description_en": en}], Tour(GREG, "t1")))
    with pytest.raises(ValueError, match="française .* changent \\(au mot 3, « Piscine » au lieu de « - »\\)"):
        # la puce devant « Piscine » tombe hors d'un élément de liste
        run(o["structurer_annonces"]([{"slug": CHALET["slug"], "description": "## Prestations :\n\nPiscine\n\n- Jardin",
                                       "description_en": "## Features:\n\nPool\n\n- Garden"}], Tour(GREG, "t1")))
    run(o["structurer_annonces"]([{"slug": CHALET["slug"], "description": "Prestations :\n\n- Piscine\n- Jardin",
                                   "description_en": "Features:\n\n- Pool\n- Garden"}], Tour(GREG, "t1")))
    run(o["confirmer_action"](CHALET["slug"], Tour(GREG, "t2")))
    a = site.annonces[CHALET["slug"]]
    assert a["description"] == ["Prestations :", ["liste", ["Piscine", "Jardin"]]]
    assert a["en"]["description"] == ["Features:", ["liste", ["Pool", "Garden"]]]


def test_les_deux_langues_gardent_la_meme_forme(banc):
    o, _ = banc
    en = EN.replace("## The ground floor", "The ground floor")
    with pytest.raises(ValueError, match="n'ont pas les mêmes blocs dans le même ordre"):
        run(o["structurer_annonces"]([{"slug": MAISON["slug"], "description": FR, "description_en": en}], Tour(GREG, "t1")))
    # Les mêmes mots en paragraphes seuls : ni intertitre ni liste, rien à proposer.
    seul = "\n\n".join(MAISON["description"])
    with pytest.raises(ValueError, match="n'a ni intertitre ni liste"):
        run(o["structurer_annonces"]([{"slug": MAISON["slug"], "description": seul,
                                       "description_en": "\n\n".join(MAISON["en"]["description"])}], Tour(GREG, "t1")))


def test_une_annonce_changee_entre_temps_n_est_pas_ecrasee(banc):
    o, site = banc
    run(o["structurer_annonces"]([{"slug": MAISON["slug"], "description": FR, "description_en": EN}], Tour(GREG, "t1")))
    site.annonces[MAISON["slug"]]["_sha"] = "sha-7"  # un collègue l'a changée dans la gestion
    with pytest.raises(ValueError, match="a changé depuis que tu l'as montrée"):
        run(o["confirmer_action"](MAISON["slug"], Tour(GREG, "t2")))
    assert ecritures(site) == [] and site.annonces[MAISON["slug"]]["description"] == MAISON["description"]


def test_un_lot_d_un_seul_oui(banc):
    o, site = banc
    r = run(o["structurer_annonces"]([{"slug": MAISON["slug"], "description": FR, "description_en": EN},
                                      {"slug": CHALET["slug"], "description": CHALET_FR, "description_en": CHALET_EN}],
                                     Tour(GREG, "t1")))
    assert r.splitlines()[:3] == [
        "À confirmer (découper la description de 2 annonces) :",
        "- « Maison de village rénovée près du port », Hermance : intertitres « Le rez-de-chaussée », « Les prestations » ; "
        "1 liste(s) de 3 lignes",
        "- « Chalet au pied des pistes », Verbier : intertitres « Équipements : » ; 1 liste(s) de 3 lignes"]
    assert "confirmer_action (slug « structure-lot »)" in r
    assert MAISON["slug"] not in r and CHALET["slug"] not in r and ecritures(site) == []
    site.annonces[CHALET["slug"]]["_sha"] = "sha-4"  # le chalet change entre-temps : la maison s'écrit quand même
    fait = run(o["confirmer_action"]("structure-lot", Tour(GREG, "t2")))
    assert fait.splitlines()[0] == ("Description découpée enregistrée : « Maison de village rénovée près du port ». "
                                    "Le site sera à jour dans quelques minutes.")
    assert fait.splitlines()[1].startswith("« Chalet au pied des pistes » n'est pas écrite : l'annonce a changé")
    assert CHALET["slug"] not in fait
    assert site.annonces[MAISON["slug"]]["description"] == garde.blocs(FR)
    assert site.annonces[CHALET["slug"]]["description"] == CHALET["description"]
    # Le oui ne se rejoue pas.
    with pytest.raises(ValueError, match="aucune action préparée"):
        run(o["confirmer_action"]("structure-lot", Tour(GREG, "t3")))


def test_un_lot_tout_ou_rien_et_borne(banc):
    o, site = banc
    with pytest.raises(ValueError, match="Chalet au pied des pistes.* changent"):
        run(o["structurer_annonces"]([{"slug": MAISON["slug"], "description": FR, "description_en": EN},
                                      {"slug": CHALET["slug"], "description": CHALET_FR.replace("sauna", "spa"),
                                       "description_en": CHALET_EN}], Tour(GREG, "t1")))
    with pytest.raises(ValueError, match="aucune action préparée"):
        run(o["confirmer_action"]("structure-lot", Tour(GREG, "t2")))
    with pytest.raises(ValueError, match="deux fois"):
        run(o["structurer_annonces"]([{"slug": MAISON["slug"], "description": FR, "description_en": EN}] * 2, Tour(GREG, "t3")))
    with pytest.raises(ValueError, match="3 annonces au plus"):
        run(o["structurer_annonces"]([{"slug": f"x-{i}", "description": "", "description_en": ""} for i in range(4)],
                                     Tour(GREG, "t3")))
    assert ecritures(site) == []


def test_sans_description_anglaise_et_bloc_inconnu(banc):
    o, site = banc
    sans_en = site.annonces[MAISON["slug"]]
    sans_en["en"] = {"titre": "Village house"}
    with pytest.raises(ValueError, match="n'a pas de description anglaise : laisse-la vide"):
        run(o["structurer_annonces"]([{"slug": MAISON["slug"], "description": FR, "description_en": EN}], Tour(GREG, "t1")))
    run(o["structurer_annonces"]([{"slug": MAISON["slug"], "description": FR, "description_en": ""}], Tour(GREG, "t1")))
    run(o["confirmer_action"](MAISON["slug"], Tour(GREG, "t2")))
    assert sans_en["description"] == garde.blocs(FR) and "description" not in sans_en["en"]
    # Un bloc que garde.texte perdrait : refusé plutôt que perdu.
    site.annonces[CHALET["slug"]]["description"] = CHALET["description"] + [["image", "plan.jpg"]]
    with pytest.raises(ValueError, match="un bloc que cet outil ne sait pas garder"):
        run(o["structurer_annonces"]([{"slug": CHALET["slug"], "description": CHALET_FR, "description_en": CHALET_EN}],
                                     Tour(GREG, "t3")))


def test_la_consigne():
    c = module_annonces.CONSIGNES
    assert "- Une description sans intertitre ni liste (voir_annonce le dit) : propose-lui en une phrase de la découper." in c
    for attendu in ("structurer_annonces, trois au plus à la fois", "tu n'y changes aucun mot",
                    "chaque annonce nommée par son titre et sa commune", "puis confirmer_action au message suivant, après son oui"):
        assert attendu in c, attendu
    assert "—" not in c and "–" not in c and "·" not in c
    assert module_annonces.STRUCTURE_LOT == 3
