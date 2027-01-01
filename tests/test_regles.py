"""Les règles vérifiées d'un pays (noyau/regles.py) : l'export que le clone lit est à jour, une fiche mal formée est refusée,
et une fiche n'est jamais prise pour un spécialiste. Les fiches d'essai sont d'un pays inventé, XX."""

import importlib.util
import json
import shutil
from datetime import date
from pathlib import Path

import pytest

from atelier import gabarits
from noyau import regles
from noyau.regles import a_relire, exporter, fiches, main
from noyau.specialistes import DefinitionInvalide

RACINE = Path(__file__).resolve().parent.parent
EXPORT = RACINE / "clone" / "commun" / "regles.json"

FICHE = """---
titre: L'affichage du prix
region: Province du Nord
lue: 2026-01-10
relire: 2026-07-10
sources:
  - titre: Code du logement, article 3
    adresse: https://loi.exemple/code/3
    version: en vigueur depuis le 1er janvier 2020
---

## La règle

Le prix s'affiche en entier.

### Le détail

- Le prix comprend les honoraires.

## Ce que l'agent doit faire

Citer le prix entier.

## Ce que l'agent doit refuser ou signaler

Refuser une annonce sans prix.

## Les cas où la règle change

Une vente aux enchères.
"""
FACULTATIVE = "\n## Les cas où la règle change\n\nUne vente aux enchères.\n"


def ecrire(dossier: Path, texte: str = FICHE, chemin: str = "immobilier/XX/affichage-prix.md") -> Path:
    f = dossier / chemin
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(texte, encoding="utf-8")
    return dossier


def test_l_export_partage_est_a_jour():
    # S'il échoue : python -m noyau.regles > clone/commun/regles.json
    assert EXPORT.read_text(encoding="utf-8") == exporter()


def test_les_fiches_sont_a_cote_du_catalogue():
    assert regles.DOSSIER == gabarits.CATALOGUE_DIR / "_regles"


def test_une_fiche_valable(tmp_path):
    [f] = fiches(ecrire(tmp_path))
    assert f == {
        "metier": "immobilier", "pays": "XX", "sujet": "affichage-prix", "titre": "L'affichage du prix",
        "region": "Province du Nord", "lue": "2026-01-10", "relire": "2026-07-10",
        "sources": [{"titre": "Code du logement, article 3", "adresse": "https://loi.exemple/code/3",
                     "version": "en vigueur depuis le 1er janvier 2020"}],
        "texte": FICHE.split("\n---\n", 1)[1].strip(),
    }
    assert json.loads(exporter(tmp_path)) == {"version": regles.VERSION, "fiches": [f]}


def test_la_region_et_les_cas_ou_la_regle_change_sont_facultatifs(tmp_path):
    [f] = fiches(ecrire(tmp_path, FICHE.replace("region: Province du Nord\n", "").replace(FACULTATIVE, "")))
    assert f["region"] is None
    assert "Les cas où la règle change" not in f["texte"]


def test_sans_dossier_aucune_fiche(tmp_path):
    assert fiches(tmp_path / "absent") == []


REFUS = {
    "sans source": (FICHE[FICHE.index("sources:"):FICHE.index("---\n\n##")], "", "sources : manquant"),
    "sources vides": (FICHE[FICHE.index("sources:"):FICHE.index("---\n\n##")], "sources: []\n", "sources : une liste"),
    "source sans version": ("    version: en vigueur depuis le 1er janvier 2020\n", "", "titre, adresse, version"),
    "adresse en http": ("https://", "http://", "une adresse en http"),
    "adresse sans hôte": ("https://loi.exemple/code/3", "https://", "https"),
    "sans date de lecture": ("lue: 2026-01-10\n", "", "lue : manquant"),
    "sans date de relecture": ("relire: 2026-07-10\n", "", "relire : manquant"),
    "date en texte": ("lue: 2026-01-10", "lue: janvier 2026", "une date AAAA-MM-JJ"),
    "date avec une heure": ("lue: 2026-01-10", "lue: 2026-01-10 08:00:00", "une date AAAA-MM-JJ"),
    "date qui n'existe pas": ("lue: 2026-01-10", "lue: 2026-02-30", "en-tête illisible"),
    "relire le jour de la lecture": ("relire: 2026-07-10", "relire: 2026-01-10", "après lue"),
    "relire trop tard": ("relire: 2026-07-10", "relire: 2096-07-10", "deux ans au plus"),
    "titre vide": ("titre: L'affichage du prix", "titre: ''", "titre : un texte"),
    "champ inconnu": ("region:", "canton:", "champ inconnu"),
    "champ écrit deux fois": ("lue: 2026-01-10\n", "lue: 2026-01-10\nlue: 2026-01-11\n", "deux fois"),
    "sans en-tête": ("---\ntitre", "titre", "un en-tête YAML"),
    "brouillon, les doutes": ("## Les cas où la règle change", "## Ce qui reste douteux", "brouillon"),
    "brouillon, l'état": ("## Les cas où la règle change", "## État de la lecture", "brouillon"),
    "brouillon, sous un autre niveau": ("### Le détail", "### Ce qui reste douteux", "brouillon"),
    "autre titre": ("## Les cas où la règle change", "## Remarques", "titre refusé"),
    "titre de niveau 1": ("## La règle", "# La règle", "titre refusé"),
    "titre souligné": ("Une vente aux enchères.", "Remarques\n---------\n\nUne vente.", "titre souligné"),
    "texte avant les titres": ("## La règle", "Note.\n\n## La règle", "rien avant"),
    "titre manquant": ("## Ce que l'agent doit faire\n\nCiter le prix entier.\n\n", "", "Ce que l'agent doit faire : manquant"),
    "titre en double": ("## Les cas où la règle change", "## La règle", "chaque titre une fois"),
    "partie vide": ("Refuser une annonce sans prix.\n", "", "vide"),
    "trop longue": ("Une vente aux enchères.", "a" * 6000, "trop long"),
    "tiret long": ("Une vente aux enchères.", "Une vente \u2014 aux enchères.", "tiret long"),
    "jeton du sas": ("Citer le prix entier.", "Écrire « délivrée à [TITULAIRE] ».", "jeton"),
    "jeton numéroté, dans une source": ("titre: Code du logement, article 3", "titre: 'Code [ADRESSE_1]'", "jeton"),
    "préfixe de MEGGA": ("Citer le prix entier.", "MEGGA : citer le prix.", "MEGGA"),
    "courriel": ("Citer le prix entier.", "Écrire à rose@loi.exemple.", "courriel"),
    "lien en http": ("Citer le prix entier.", "Voir http://loi.exemple.", "http"),
    "signe invisible": ("Citer le prix entier.", "Citer le\u200b prix entier.", r"invisible.*U\+200B"),
    "sens d'écriture": ("Citer le prix entier.", "Citer le\u202e prix entier.", r"invisible.*U\+202E"),
    "titre sur deux lignes": ("titre: L'affichage du prix", 'titre: "L\'affichage\\ndu prix"', "retour à la ligne"),
    "brouillon, une note": ("Citer le prix entier.", "TODO : citer le prix.", "note de brouillon"),
    "brouillon, un commentaire": ("Citer le prix entier.", "<!-- à vérifier -->", "note de brouillon"),
    "brouillon, dans une phrase": ("Citer le prix entier.", "Ce qui reste douteux : tout.", "brouillon"),
    "point médian": ("titre: L'affichage du prix", "titre: Le prix \u00b7 affiché", "point médian"),
}


@pytest.mark.parametrize(("avant", "apres", "message"), REFUS.values(), ids=REFUS)
def test_une_fiche_mal_formee_est_refusee(tmp_path, avant, apres, message):
    assert avant in FICHE
    with pytest.raises(DefinitionInvalide, match=message) as x:
        fiches(ecrire(tmp_path, FICHE.replace(avant, apres, 1)))
    assert "immobilier/XX/affichage-prix.md" in str(x.value)


@pytest.mark.parametrize(("chemin", "message"), [
    ("magie/XX/affichage-prix.md", "métier inconnu"),
    ("immobilier/xx/affichage-prix.md", "pays"),
    ("immobilier/XXX/affichage-prix.md", "pays"),
    ("immobilier/XX/Affichage_prix.md", "sujet"),
    ("immobilier/XX/affichage-prix.txt", "<sujet>.md"),
    ("immobilier/affichage-prix.md", "<sujet>.md"),
    ("immobilier/XX/nord/affichage-prix.md", "<sujet>.md"),
])
def test_un_chemin_inconnu_est_refuse(tmp_path, chemin, message):
    with pytest.raises(DefinitionInvalide, match=message):
        fiches(ecrire(tmp_path, chemin=chemin))


def test_un_sujet_s_ecrit_une_fois_par_pays(tmp_path):
    ecrire(ecrire(tmp_path), chemin="immobilier/YY/affichage-prix.md")
    assert [f["pays"] for f in fiches(tmp_path)] == ["XX", "YY"]
    ecrire(tmp_path, chemin="vente/XX/affichage-prix.md")
    with pytest.raises(DefinitionInvalide, match="déjà écrit"):
        fiches(tmp_path)


def test_a_relire_a_une_date_donnee(tmp_path, capsys):
    ecrire(tmp_path)
    assert a_relire(date(2026, 6, 25), tmp_path) == []  # quinze jours avant, pas encore
    assert main(["--a-relire"], date(2026, 6, 25), tmp_path) == 0
    assert capsys.readouterr().out == ""
    assert main(["--a-relire"], date(2026, 6, 26), tmp_path) == 1
    assert capsys.readouterr().out == "immobilier/XX/affichage-prix.md : lue le 2026-01-10, à relire le 2026-07-10\n"


def test_une_fiche_dite_lue_demain_est_signalee(tmp_path):
    ecrire(tmp_path)
    assert len(a_relire(date(2026, 1, 9), tmp_path)) == 1
    assert a_relire(date(2026, 1, 10), tmp_path) == []


def test_sans_option_l_export_sort(tmp_path, capsys):
    assert main([], dossier=ecrire(tmp_path)) == 0
    assert capsys.readouterr().out == exporter(tmp_path)


def test_une_fiche_n_est_pas_prise_pour_un_specialiste(tmp_path, monkeypatch, capsys):
    catalogue = tmp_path / "catalogue"
    shutil.copytree(gabarits.CATALOGUE_DIR, catalogue, ignore=shutil.ignore_patterns("_workflows", "_applications"))
    ecrire(catalogue / "_regles")
    livrees = len(fiches())
    assert len(fiches(catalogue / "_regles")) == livrees + 1
    assert gabarits.charger_catalogue(catalogue) == gabarits.CATALOGUE

    # Le script du catalogue supprime tout fichier qu'il ne connaît pas : une fiche n'en est pas.
    spec = importlib.util.spec_from_file_location("catalogue_agency_agents", RACINE / "scripts" / "catalogue_agency_agents.py")
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    monkeypatch.setattr(script, "SORTIE", catalogue)
    monkeypatch.setattr(script, "agents", lambda clone: [])
    monkeypatch.setattr("sys.argv", ["catalogue_agency_agents.py", str(tmp_path)])
    assert script.main() == 0
    assert list(catalogue.glob("*/*.md")) == []  # tout le catalogue de la copie est parti, pas les fiches
    assert len(fiches(catalogue / "_regles")) == livrees + 1
