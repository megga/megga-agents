"""La définition du spécialiste (lot A du multi-agents du clone) : l'export partagé avec le moteur TypeScript (clone/) est
à jour, les cas de parité tiennent côté Python, et les consignes des agents d'entreprise sortent de la même définition."""

import json
from pathlib import Path

import pytest

from atelier import gabarits
from noyau import specialistes
from noyau.specialistes import DefinitionInvalide, charger, empreinte, exporter, gabarit, lire, specialiste

RACINE = Path(__file__).resolve().parent.parent
EXPORT = RACINE / "clone" / "commun" / "specialistes.json"
CAS = json.loads((RACINE / "clone" / "commun" / "specialistes.cas.json").read_text(encoding="utf-8"))


def test_l_export_partage_est_a_jour():
    # S'il échoue : python -m noyau.specialistes > clone/commun/specialistes.json
    assert EXPORT.read_text(encoding="utf-8") == exporter()


def test_l_export_porte_tout_le_catalogue_et_rien_d_autre():
    d = charger()
    assert [s["id"] for s in d["specialistes"]] == list(gabarits.CATALOGUE)
    assert len(d["specialistes"]) == CAS["nombre"] == 283
    assert set(d["garde_fous"]) == set(gabarits.GARDE_FOUS)
    for s in d["specialistes"]:
        modele = gabarits.CATALOGUE[s["id"]]
        assert (s["nom"], s["description"], s["categorie"], s["garde_fous"]) == (modele["titre"], modele["description"], modele["categorie"], modele["garde_fous"])
        assert s["metier"] == modele["reglages"]["metier"]


def test_les_familles_d_applications_attendent_le_lien():
    # Le sous-lot 26.3 les remplira : d'ici là, aucune n'est écrite.
    assert all(s["familles_applications"] == [] for s in charger()["specialistes"])


def test_les_consignes_des_entreprises_sortent_de_la_meme_definition():
    d = charger()
    socle = (gabarits.CATALOGUE_DIR / "_catalogue.md").read_text(encoding="utf-8").strip()
    for s in d["specialistes"]:
        assert gabarits.CATALOGUE[s["id"]]["reglages"]["consignes"] == "\n\n".join([socle, gabarit(d, s["id"])])


@pytest.mark.parametrize("cas", CAS["formes"], ids=[c["nom"] for c in CAS["formes"]])
def test_les_formes(cas):
    if cas["valide"]:
        assert lire(cas["definition"]) == {**cas["definition"], "version": 1}
    else:
        with pytest.raises(DefinitionInvalide):
            lire(cas["definition"])


@pytest.mark.parametrize("cas", CAS["lectures"], ids=[c["nom"] for c in CAS["lectures"]])
def test_les_lectures(cas):
    # Si une empreinte change avec le catalogue : la remettre dans clone/commun/specialistes.cas.json, lue des deux côtés.
    d = charger()
    s, g = specialiste(d, cas["id"]), gabarit(d, cas["id"])
    if cas["attendu"] is None:
        assert s is None and g is None
        return
    assert {
        "nom": s["nom"], "metier": s["metier"], "categorie": s["categorie"], "garde_fous": s["garde_fous"],
        "familles_applications": s["familles_applications"], "gabarit_longueur": len(g), "gabarit_empreinte": empreinte(g),
    } == cas["attendu"]


def test_une_definition_se_relit_telle_quelle():
    d = charger()
    assert lire(json.loads(json.dumps(d))) == d
    assert specialistes.VERSION == d["version"]
