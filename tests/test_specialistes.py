"""La définition du spécialiste (lot A du multi-agents du clone) : l'export partagé avec le moteur TypeScript (clone/) est
à jour, les cas de parité tiennent côté Python, et les consignes des agents d'entreprise sortent de la même définition."""

import json
from pathlib import Path

import pytest
import yaml

from atelier import gabarits
from noyau import specialistes
from noyau.specialistes import DefinitionInvalide, charger, definition, empreinte, exporter, gabarit, lire, specialiste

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
        assert s["metiers"] == modele["metiers"]
        # Le métier de Config est autre chose : aucun modèle du catalogue n'est immobilier au sens d'un agent d'entreprise.
        assert modele["reglages"]["metier"] == "general"


def test_la_table_des_metiers_vient_du_fichier_a_cote_du_catalogue():
    assert specialistes.TABLE_METIERS == gabarits.CATALOGUE_DIR / "_metiers.yaml"
    d = charger()
    assert d["metiers"] == yaml.safe_load(specialistes.TABLE_METIERS.read_text(encoding="utf-8"))["metiers"]
    assert {g: [m for m, x in d["metiers"].items() if x["genre"] == g] for g in specialistes.GENRES} == {
        "secteur": ["immobilier", "sante", "hotellerie_restauration", "juridique_fiduciaire", "artisans_services"],
        "fonction": ["vente", "support", "comptabilite_finance", "marketing", "rh", "projet", "technique"],
    }
    # Chaque métier sert au moins à un spécialiste ; un spécialiste sous le garde-fou de santé est de la santé.
    assert {m for s in d["specialistes"] for m in s["metiers"]} == set(d["metiers"])
    assert all("sante" in s["metiers"] for s in d["specialistes"] if "sante" in s["garde_fous"])


# Aucun des métiers de _metiers.yaml ne leur va. Un nouveau spécialiste arrive sans métier (scripts/catalogue_agency_agents.py) :
# lui en donner un dans son en-tête, ou l'ajouter ici en le sachant.
SANS_METIER = {
    "academic-anthropologist", "academic-geographer", "academic-historian", "academic-narratologist",
    "academic-psychologist", "economy-designer", "game-audio-engineer", "game-designer", "gis-bim-specialist",
    "gis-cartography-designer", "gis-drone-reality-mapping", "level-designer", "narrative-designer",
    "roblox-avatar-creator", "roblox-experience-designer", "specialized-focus-music-architect",
    "specialized-korean-business-navigator", "specialized-strategy-duel-agent", "technical-artist",
    "unity-shader-graph-artist", "unreal-technical-artist", "unreal-world-builder",
}


def test_un_specialiste_sans_metier_est_un_choix():
    assert {s["id"] for s in charger()["specialistes"] if not s["metiers"]} == SANS_METIER


def test_la_table_des_metiers_mal_formee_est_refusee(tmp_path):
    texte = specialistes.TABLE_METIERS.read_text(encoding="utf-8")
    for avant, apres in (("version: 1", "version: 2"), ("  vente:\n", "  vente:\n    genre: fonction\n"),
                         ("  vente:\n", "  ventes:\n"), ("[sante]", "[magie]"), ("version: 1\n", "")):
        assert avant in texte
        chemin = tmp_path / "_metiers.yaml"
        chemin.write_text(texte.replace(avant, apres, 1), encoding="utf-8")
        with pytest.raises(DefinitionInvalide):
            definition(chemin_metiers=chemin)


def test_la_table_des_familles_vient_du_fichier_a_cote_du_catalogue():
    # Le lien entre spécialiste et application (sous-lot 26.3) : écrit dans catalogue/_familles.yaml, exporté tel quel.
    assert specialistes.TABLE == gabarits.CATALOGUE_DIR / "_familles.yaml"
    table = yaml.safe_load(specialistes.TABLE.read_text(encoding="utf-8"))
    d = charger()
    assert d["familles"] == table["familles"]
    assert {s["id"]: s["familles_applications"] for s in d["specialistes"]} == table["specialistes"]


def test_chaque_specialiste_a_des_familles_connues():
    d = charger()
    assert 15 <= len(d["familles"]) <= specialistes.BORNES["vocabulaire"]
    for s in d["specialistes"]:
        assert len(s["familles_applications"]) <= specialistes.BORNES["familles"]
        assert all(f in d["familles"] for f in s["familles_applications"])
    # Chaque famille sert au moins à un spécialiste.
    assert {f for s in d["specialistes"] for f in s["familles_applications"]} == set(d["familles"])


def test_la_table_relue_sur_un_echantillon():
    familles = {s["id"]: set(s["familles_applications"]) for s in charger()["specialistes"]}
    assert familles["finance-bookkeeper-controller"] == {"comptabilite", "facturation_paiement", "tableurs_bases"}
    assert familles["accounts-payable-agent"] >= {"comptabilite", "facturation_paiement"}
    assert familles["sales-pipeline-analyst"] >= {"crm"}
    assert familles["marketing-email-strategist"] >= {"emailing"}
    assert familles["support-support-responder"] >= {"support_client"}
    assert familles["engineering-code-reviewer"] >= {"developpement"}
    assert familles["recruitment-specialist"] >= {"rh_recrutement"}
    for ident in ("finance-bookkeeper-controller", "finance-tax-strategist", "chief-financial-officer"):
        assert not familles[ident] & {"crm", "developpement", "reseaux_sociaux"}
    # Rien ne va à un spécialiste du jeu vidéo.
    assert all(not f for i, f in familles.items() if gabarits.CATALOGUE[i]["categorie"] == "game-development")


def test_la_table_porte_chaque_specialiste_et_lui_seul(tmp_path):
    table = yaml.safe_load(specialistes.TABLE.read_text(encoding="utf-8"))
    for changer in (lambda t: t["specialistes"].pop("finance-bookkeeper-controller"),
                    lambda t: t["specialistes"].update({"comptable": []}),
                    lambda t: t["specialistes"].update({"finance-bookkeeper-controller": ["banque"]}),
                    lambda t: t.update({"autre": {}})):
        t = json.loads(json.dumps(table))
        changer(t)
        chemin = tmp_path / "_familles.yaml"
        chemin.write_text(yaml.safe_dump(t), encoding="utf-8")
        with pytest.raises(DefinitionInvalide):
            definition(chemin)


def test_une_cle_ecrite_deux_fois_dans_la_table_est_refusee(tmp_path):
    texte = specialistes.TABLE.read_text(encoding="utf-8")
    for doublon in ("  comptabilite: [xero]\n", "  finance-bookkeeper-controller: []\n"):
        cible = "familles:\n" if "xero" in doublon else "specialistes:\n"
        chemin = tmp_path / "_familles.yaml"
        chemin.write_text(texte.replace(cible, cible + doublon, 1), encoding="utf-8")
        with pytest.raises(DefinitionInvalide):
            definition(chemin)


def test_les_consignes_des_entreprises_sortent_de_la_meme_definition():
    d = charger()
    socle = (gabarits.CATALOGUE_DIR / "_catalogue.md").read_text(encoding="utf-8").strip()
    for s in d["specialistes"]:
        assert gabarits.CATALOGUE[s["id"]]["reglages"]["consignes"] == "\n\n".join([socle, gabarit(d, s["id"])])


@pytest.mark.parametrize("cas", CAS["formes"], ids=[c["nom"] for c in CAS["formes"]])
def test_les_formes(cas):
    if cas["valide"]:
        assert lire(cas["definition"]) == {**cas["definition"], "version": specialistes.VERSION}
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
        "nom": s["nom"], "metiers": s["metiers"], "categorie": s["categorie"], "garde_fous": s["garde_fous"],
        "familles_applications": s["familles_applications"], "gabarit_longueur": len(g), "gabarit_empreinte": empreinte(g),
    } == cas["attendu"]


def test_une_definition_se_relit_telle_quelle():
    d = charger()
    assert lire(json.loads(json.dumps(d))) == d
    assert specialistes.VERSION == d["version"]
