"""Le banc des fiches PDF (fiche/banc) : le calcul du remplissage d'une page et l'écart avec la référence."""

import sys
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "fiche" / "banc"))

from analyse import BAS, H, HAUTEUR_UTILE, LIMITE_PIEDS, MARGE_HAUTE, W, remplissage  # noqa: E402
from banc import comparer, phrase, reference_de  # noqa: E402


def page(echelle=1.0):
    return Image.new("RGB", (round(W * echelle), round(H * echelle)), (255, 255, 255))


def test_une_page_blanche_est_vide():
    assert remplissage(page()) == 0.0


def test_le_remplissage_va_jusqu_a_la_derniere_trace_d_encre():
    for echelle in (1.0, 2.0):
        p = page(echelle)
        d = ImageDraw.Draw(p)
        # Une ligne de texte en haut, une autre au milieu de la zone utile.
        bas = MARGE_HAUTE + HAUTEUR_UTILE / 2
        d.rectangle([42 * echelle, 50 * echelle, 300 * echelle, 56 * echelle], fill=(60, 60, 70))
        d.rectangle([42 * echelle, (bas - 6) * echelle, 300 * echelle, bas * echelle - 1], fill=(60, 60, 70))
        assert abs(remplissage(p, echelle) - 0.5) < 0.01


def test_un_filet_clair_compte_un_pied_de_page_non():
    p = page()
    d = ImageDraw.Draw(p)
    filet = MARGE_HAUTE + HAUTEUR_UTILE * 0.25
    d.line([42, filet, 553, filet], fill=(0xE6, 0xE1, 0xDA), width=1)
    # « 02 » et la marque, à 30 points du bas : sous LIMITE_PIEDS, ignorés.
    d.rectangle([500, H - 36, 553, H - 30], fill=(0x8A, 0x8A, 0x96))
    assert LIMITE_PIEDS < H - 36
    assert abs(remplissage(p) - 0.25) < 0.01


def test_une_page_pleine_vaut_un_au_plus():
    p = page()
    ImageDraw.Draw(p).rectangle([42, 40, 553, H - BAS + 3], fill=(0, 0, 0))
    assert remplissage(p) == 1.0


def _passage(pages, manquants=0, statut="ok"):
    x = {"statut": statut, "pages": pages, "manquants": manquants, "controle": manquants == 0}
    return x


def test_l_ecart_avec_la_reference():
    ref = reference_de([
        {"cle": "a/fr/marque", "moteurs": {"pdfme": _passage(9)}},
        {"cle": "b/fr/marque", "moteurs": {"pdfme": _passage(5)}},
        {"cle": "c/fr/marque", "moteurs": {"pdfme": _passage(5)}},
        {"cle": "d/fr/marque", "moteurs": {"pdfme": _passage(5)}},
        {"cle": "e/fr/marque", "moteurs": {"pdfme": _passage(5)}},
    ])
    actuel = [
        {"cle": "a/fr/marque", "moteurs": {"pdfme": _passage(8)}},
        {"cle": "b/fr/marque", "moteurs": {"pdfme": _passage(6)}},
        {"cle": "c/fr/marque", "moteurs": {"pdfme": _passage(5, manquants=1)}},
        {"cle": "d/fr/marque", "moteurs": {"pdfme": _passage(0, statut="intenable")}},
        {"cle": "f/fr/marque", "moteurs": {"pdfme": _passage(4)}},
    ]
    e = comparer(actuel, ref, "pdfme")
    assert e["perdent_page"] == ["a/fr/marque"]
    assert e["gagnent_page"] == ["b/fr/marque"]
    assert e["perdent_texte"] == ["c/fr/marque"]
    assert e["ne_se_composent_plus"] == ["d/fr/marque"]
    assert e["nouvelles"] == ["f/fr/marque"]
    assert e["disparues"] == ["e/fr/marque"]
    assert phrase(e).startswith("1 fiche(s) gagnent une page ou plus, 1 en perdent, 1 perd(ent) un texte, 1 ne se compose(nt) plus")


def test_une_fiche_absente_de_la_reference_est_jugee_sur_les_criteres_absolus():
    """Avec --exiger, une fiche nouvelle passait sans être jugée (relecture du 16.12.2026) : elle doit se composer, ne
    rien perdre au contrôle, et n'avoir ni page évitable, ni ligne seule, ni lettre hors des marges."""
    actuel = [
        {"cle": "bonne/fr/marque", "moteurs": {"typst": _passage(4)}},
        {"cle": "intenable/fr/marque", "moteurs": {"typst": _passage(0, statut="intenable")}},
        {"cle": "texte/fr/marque", "moteurs": {"typst": _passage(4, manquants=2)}},
        {"cle": "evitable/fr/marque", "moteurs": {"typst": {**_passage(4), "evitables": ["page 3"]}}},
        {"cle": "seules/fr/marque", "moteurs": {"typst": {**_passage(4), "lignes_seules": ["page 3 : 1 ligne"]}}},
        {"cle": "marges/fr/marque", "moteurs": {"typst": {**_passage(4), "hors_marges": ["page 2"]}}},
    ]
    e = comparer(actuel, [], "typst", "pdfme")
    assert e["nouvelles"] == [r["cle"] for r in actuel]
    assert e["ne_se_composent_plus"] == ["intenable/fr/marque"] and e["perdent_texte"] == ["texte/fr/marque"]
    assert (e["page_evitable"], e["lignes_seules"], e["hors_marges"]) == (["evitable/fr/marque"], ["seules/fr/marque"], ["marges/fr/marque"])
    assert e["gagnent_page"] == e["perdent_page"] == []


def test_une_ou_deux_lignes_seules_en_haut_d_une_page():
    from analyse import lignes_seules_des_pages

    fiche = {"accroche": "", "description": ["un deux trois quatre cinq six", "sept huit"],
             "details": [["Étage", "2"], ["Lac", "200 m"], ["Bus", "5 min"]], "equipements": ["Piscine", "Sauna", "Cave", "Spa"]}
    couverture = []
    # La fin d'un paragraphe : deux lignes seules, puis une seule ; trois lignes ne sont pas seules.
    assert lignes_seules_des_pages([couverture, ["undeux"], ["troisquatre", "cinqsix", "septhuit"]], fiche) == [
        "page 3 : 2 ligne(s) seule(s), fin d'un paragraphe"]
    assert lignes_seules_des_pages([couverture, ["undeux", "troisquatre"], ["cinqsix", "septhuit"]], fiche) == [
        "page 3 : 1 ligne(s) seule(s), fin d'un paragraphe"]
    assert lignes_seules_des_pages([couverture, ["un"], ["deux", "troisquatre", "cinqsix"]], fiche) == []
    # Un paragraphe entier en haut de la page : rien de seul.
    assert lignes_seules_des_pages([couverture, ["undeux…"], ["septhuit"]], fiche) == []
    # La fin des détails (une rangée) et des équipements (une rangée de trois, puis la dernière).
    assert lignes_seules_des_pages([couverture, ["étage2", "lac200m"], ["bus5min"]], fiche) == ["page 3 : 1 rangée(s) seule(s), fin des détails"]
    assert lignes_seules_des_pages([couverture, ["piscinesaunacave"], ["spa"]], fiche) == ["page 3 : 1 rangée(s) seule(s), fin des équipements"]
    assert lignes_seules_des_pages([couverture, ["étage2"], ["lac200m", "bus5min", "piscinesaunacave"]], fiche) == [
        "page 3 : 2 rangée(s) seule(s), fin des détails"]
