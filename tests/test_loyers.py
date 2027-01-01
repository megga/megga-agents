"""Les loyers de référence (noyau/loyers.py) : l'export que le clone lit est à jour, et un relevé faux est refusé. Les cas faux
partent d'une copie du relevé livré, avec une seule valeur changée."""

import csv
import json
import shutil
from datetime import date
from pathlib import Path

import pytest

from atelier import gabarits
from noyau import loyers
from noyau.loyers import a_relire, communes_encadrees, exporter, main
from noyau.specialistes import DefinitionInvalide

RACINE = Path(__file__).resolve().parent.parent
EXPORT = RACINE / "clone" / "commun" / "loyers.json"
PARIS_1 = "Paris;IDF-2026-06-12-00003;2026-07-01;;1;tous;1;avant 1946;35.5;42.6;24.9;5.0;40.5;48.6;28.4\n"


@pytest.fixture
def dossier(tmp_path):
    return Path(shutil.copytree(loyers.DOSSIER, tmp_path / "FR"))


def changer(dossier: Path, fichier: str, avant: str, apres: str) -> None:
    f = dossier / fichier
    texte = f.read_text(encoding="utf-8")
    assert avant in texte
    f.write_text(texte.replace(avant, apres, 1), encoding="utf-8")


def test_l_export_partage_est_a_jour():
    # S'il échoue : python -m noyau.loyers > clone/commun/loyers.json
    assert EXPORT.read_text(encoding="utf-8") == exporter()


def test_les_loyers_sont_a_cote_du_catalogue():
    assert loyers.DOSSIER == gabarits.CATALOGUE_DIR / "_loyers" / "FR"


def test_l_export_porte_chaque_montant_du_releve():
    territoires = {t["nom"]: t for t in json.loads(exporter())["territoires"]}
    with (loyers.DOSSIER / "montants.csv").open(encoding="utf-8", newline="") as f:
        lignes = list(csv.DictReader(f, delimiter=";"))
    assert len(lignes) == 1176 == sum(len(l) for t in territoires.values() for types in t["montants"].values() for l in types.values())
    for l in lignes:
        t = territoires[l["territoire"]]
        rang = t["pieces"].index(l["pieces"]) * len(t["epoques"]) + t["epoques"].index(l["epoque"])
        colonnes = [f"{g}_{q}" for g in ("vide", "meuble") for q in ("reference", "majore", "minore")]
        assert t["montants"][l["secteur"]][l["type_logement"]][rang] == [round(float(l[c]) * 100) for c in colonnes]


def test_les_communes_sont_celles_de_la_regle():
    toutes, partie = communes_encadrees()
    assert len(toutes) == 71 and len(partie) == 8
    assert {"Paris", "Hellemmes", "Lomme", "Villeurbanne", "Montpellier", "Varces-Allières-et-Risset", "L'Île-Saint-Denis"} <= toutes
    [grenoble] = [t for t in loyers.loyers()["territoires"] if t["nom"] == "Grenoble-Alpes Métropole"]
    assert [c["secteurs"] for c in grenoble["communes"]] == [["1", "2"]] + [["A"]] * 20


REFUS = {
    "une ligne en moins": ("montants.csv", PARIS_1, "", "16 lignes"),
    "une ligne en double": ("montants.csv", PARIS_1, PARIS_1 * 2, "deux fois"),
    "majoré faux": ("montants.csv", ";35.5;42.6;", ";35.5;42.7;", "vide_majore : 20 %"),
    "minoré faux": ("montants.csv", ";42.6;24.9;", ";42.6;25.9;", "vide_minore : 30 %"),
    "meublé faux": ("montants.csv", ";5.0;40.5;", ";5.0;40.6;", "vide plus la majoration"),
    "montant illisible": ("montants.csv", ";35.5;42.6;", ";35,5;42.6;", "un montant"),
    "montant infini": ("montants.csv", ";35.5;42.6;", ";inf;42.6;", "un montant"),
    "époque inconnue": ("montants.csv", ";1;avant 1946;35.5", ";1;avant 1945;35.5", "16 lignes"),
    "type inconnu": ("montants.csv", ";1;tous;1;avant 1946;35.5", ";1;villa;1;avant 1946;35.5", "type inconnu"),
    "un type sans l'autre": ("montants.csv", ";1;tous;1;avant 1946;35.5", ";1;maison;1;avant 1946;35.5", "lignes"),
    "colonne en plus": ("montants.csv", PARIS_1, PARIS_1.replace("\n", ";1\n"), "les colonnes"),
    "territoire inconnu": ("montants.csv", PARIS_1, PARIS_1.replace("Paris", "Nice"), "les mêmes territoires"),
    "un autre arrêté": ("montants.csv", PARIS_1, PARIS_1.replace("00003", "00004"), "diffèrent d'arretes.yaml"),
    "une autre date": ("arretes.yaml", "au: 2027-03-31", "au: 2027-04-30", "diffèrent d'arretes.yaml"),
    "secteur d'une commune inconnu": ("arretes.yaml", 'Stains: "318"', 'Stains: "319"', "secteurs des communes"),
    "secteur sans guillemets": ("arretes.yaml", 'Stains: "318"', "Stains: 318", "une liste"),
    "secteur de Paris": ("quartiers-paris.csv", "80;Charonne;20;13", "80;Charonne;20;15", "les secteurs de Paris"),
    "quartier en moins": ("quartiers-paris.csv", "80;Charonne;20;13", "", "80 quartiers"),
    "quartier dans un autre arrondissement": ("quartiers-paris.csv", "80;Charonne;20;13", "80;Charonne;19;13", "80 quartiers"),
    "deux quartiers qui se lisent pareil": ("quartiers-paris.csv", "80;Charonne;", "80;bel air;", "se lisent pareil"),
    "commune en partie oubliée": ("arretes.yaml", "[Grenoble, Échirolles,", "[Grenoble,", r"en partie différentes.*Échirolles"),
    "note d'une autre commune": ("arretes.yaml", "  notes:\n    Saint-Denis:", "  notes:\n    Nice:", "absente de ce territoire"),
    "champ inconnu": ("arretes.yaml", "  carte: https://encadrement", "  plan: https://encadrement", "champ inconnu"),
    "champ manquant": ("arretes.yaml", "  relire: 2027-04-01\n", "", "relire : manquant"),
    "relire après la fin": ("arretes.yaml", "relire: 2027-04-01", "relire: 2027-05-01", "relire le lendemain"),
    "relire trop tard": ("arretes.yaml", "relire: 2028-01-01", "relire: 2098-01-01", "deux ans au plus"),
    "carte en http": ("arretes.yaml", "carte: https://", "carte: http://", "carte : .*http"),
    "carte avec un jeton du sas": ("arretes.yaml", "encadrement-des-loyers/\n", "[ADRESSE_1]\n", "carte : .*jeton"),
    "carte avec un courriel": ("arretes.yaml", "encadrement-des-loyers/\n", "?a=loyers@exemple.fr\n", "carte : .*courriel"),
    "carte avec un signe invisible": ("arretes.yaml", "encadrement-des-loyers/\n", "encadrement\u200bloyers\n", "carte : signe invisible"),
    "réserve avant du": ("arretes.yaml", "apres: 2026-11-23", "apres: 2026-06-30", "entre du et au"),
    "réserve à la fin": ("arretes.yaml", "apres: 2026-11-23", "apres: 2027-06-30", "entre du et au"),
    "réserve sans fin": ("arretes.yaml", "  relire: 2027-07-01\n", "  relire: 2027-07-01\n  reserve: {apres: 2026-11-23, texte: x}\n", "entre du et au"),
    "département manquant": ("arretes.yaml", '  departement: "75"\n', "", "departement : manquant"),
    "département sans guillemets": ("arretes.yaml", 'departement: "75"', "departement: 75", "departement"),
    "département en toutes lettres": ("arretes.yaml", 'departement: "75"', 'departement: "Paris"', "un département"),
    "région manquante": ("arretes.yaml", "  region: Occitanie\n", "", "region : manquant"),
    "codes postaux d'une commune oubliée": ("arretes.yaml", '    Stains: ["93240"]\n', "", "codes_postaux : .*Stains"),
    "codes postaux d'une autre commune": ("arretes.yaml", '    Stains: ["93240"]\n', '    Stains: ["93240"]\n    Nice: ["93000"]\n', "codes_postaux : .*Nice"),
    "code postal absent": ("arretes.yaml", 'Stains: ["93240"]', "Stains: []", "Stains : cinq chiffres"),
    "code postal trop court": ("arretes.yaml", 'Stains: ["93240"]', 'Stains: ["9324"]', "Stains : cinq chiffres"),
    "code postal d'un autre département": ("arretes.yaml", 'Stains: ["93240"]', 'Stains: ["28500"]', "du département 93"),
    "code postal sans guillemets": ("arretes.yaml", 'Stains: ["93240"]', "Stains: [93240]", "codes_postaux.Stains"),
    "autre nom d'une commune absente": ("arretes.yaml", "Montreuil: [Montreuil-sous-Bois]", "Nice: [Montreuil-sous-Bois]", "absente de ce territoire"),
    "autre nom déjà pris": ("arretes.yaml", "Montreuil: [Montreuil-sous-Bois]", "Montreuil: [Bondy]", "se lisent pareil"),
    "homonyme d'un autre territoire": ("arretes.yaml", '    Montreuil: ["28", "85"]', '    Venon: ["28", "85"]', "absente de ce territoire"),
    "homonyme du même département": ("arretes.yaml", '    Montreuil: ["28", "85"]', '    Montreuil: ["28", "93"]', "les autres départements"),
    "homonyme sans département": ("arretes.yaml", '    Montreuil: ["28", "85"]', "    Montreuil: []", "un département"),
    "source en http": ("arretes.yaml", "adresse: https://", "adresse: http://", "http"),
    "jeton du sas": ("arretes.yaml", "l'équipe la vérifie.", "[TITULAIRE] la vérifie.", "jeton"),
}


@pytest.mark.parametrize(("fichier", "avant", "apres", "message"), REFUS.values(), ids=REFUS)
def test_un_releve_faux_est_refuse(dossier, fichier, avant, apres, message):
    changer(dossier, fichier, avant, apres)
    with pytest.raises(DefinitionInvalide, match=message):
        exporter(dossier)


def test_les_communes_sont_comparees_a_celles_de_la_regle(dossier):
    changer(dossier, "arretes.yaml", '    Poisat: "A"\n', '    Uriage: "A"\n')
    changer(dossier, "arretes.yaml", '    Poisat: ["38320"]\n', '    Uriage: ["38320"]\n')
    with pytest.raises(DefinitionInvalide, match=r"communes différentes.*Poisat, Uriage"):
        exporter(dossier)


def test_un_nom_se_reconnait_sans_son_article_ni_ses_signes():
    assert loyers.cles("L'Île-St-Denis") == {"lilesaintdenis", "ilesaintdenis"}
    assert loyers.cles("Saint-Ouen") == loyers.cles("st ouen") == {"saintouen"}
    assert loyers.cles("Lille") == {"lille"}


def test_les_noms_portes_ailleurs_demandent_leur_departement():
    noms = {h for t in loyers.loyers()["territoires"] for c in t["communes"] for h in c["homonymes"]}
    assert noms == {"Saint-Denis", "Saint-Ouen", "Épinay", "Pierrefitte", "Montreuil", "Villefranque", "Claix", "Fontaine", "La Tronche",
                    "Meylan", "Venon"}


def test_a_relire_a_une_date_donnee(capsys):
    assert a_relire(date(2027, 3, 17)) == []  # quinze jours avant, pas encore
    assert main(["--a-relire"], date(2027, 3, 17)) == 0
    assert capsys.readouterr().out == ""
    assert main(["--a-relire"], date(2027, 3, 18)) == 1
    assert capsys.readouterr().out == (
        "Lille, Hellemmes et Lomme, arrêté du 10.02.2026 : lu le 2026-12-31, à relire le 2027-04-01\n"
        "Montpellier, DDTM34-2026-06-17135 : lu le 2026-12-31, à relire le 2027-04-01\n")


def test_un_arrete_dit_lu_demain_est_signale():
    assert len(a_relire(date(2026, 12, 30))) == 9
    assert a_relire(date(2026, 12, 31)) == []


def test_sans_option_l_export_sort(capsys):
    assert main([]) == 0
    assert capsys.readouterr().out == exporter()
