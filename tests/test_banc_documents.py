"""Le banc des moteurs PDF au-delà de la fiche : les mesures qui ne demandent pas de composer (lignes seules en haut
d'une page, sommaire, contrôles propres au type), sur des pages de texte écrites à la main."""

import sys
from pathlib import Path

import pytest

pytest.importorskip("pypdfium2")
sys.path[:0] = [str(Path(__file__).resolve().parents[1] / "fiche" / "banc" / "documents")]

from banc_documents import controles_du_type, lignes_seules, sommaire_faux  # noqa: E402

PARA = "Premier morceau du paragraphe, assez long pour trois lignes. Deuxième morceau. Fin du paragraphe."


def _doc(blocs, **autres):
    return {"dir": "ltr", "blocs": blocs, "pied": {"gauche": "Société Exemple SA", "paraphes": False}, **autres}


def test_une_ligne_seule_en_haut_de_page_est_comptee():
    doc = _doc([{"k": "p", "segments": [{"t": PARA}]}, {"k": "p", "segments": [{"t": "Paragraphe suivant."}]}])
    pages = [["Premier morceau du paragraphe, assez long pour trois lignes.", "Deuxième morceau.", "Société Exemple SA1 / 2"],
             ["Fin du paragraphe.", "Paragraphe suivant.", "Société Exemple SA2 / 2"]]
    assert lignes_seules(pages, doc, 0, ["Société Exemple SA"]) == ["page 2 : 1 ligne(s) seule(s) en haut, fin d'un paragraphe"]


def test_trois_lignes_en_haut_de_page_ne_comptent_pas():
    doc = _doc([{"k": "p", "segments": [{"t": PARA}]}])
    pages = [["Premier morceau du paragraphe,"], ["assez long pour trois lignes.", "Deuxième morceau.", "Fin du paragraphe."]]
    assert lignes_seules(pages, doc, 0, []) == []


def test_deux_rangees_seules_sous_l_entete_repete():
    table = {"k": "table", "entetes": ["Réf.", "Montant"], "lignes": [["1", "10.00"], ["2", "20.00"], ["3", "30.00"]]}
    doc = _doc([table, {"k": "p", "segments": [{"t": "Conditions de paiement."}]}])
    pages = [["Réf. Montant", "1 10.00"], ["Réf. Montant", "2 20.00", "3 30.00", "Conditions de paiement."]]
    assert lignes_seules(pages, doc, 0, []) == ["page 2 : 2 rangée(s) de tableau seule(s) sous l'en-tête"]


def test_sommaire_juste_et_sommaire_faux():
    doc = _doc([{"k": "titre", "texte": "Analyse", "niveau": 1}, {"k": "titre", "texte": "Glossaire", "niveau": 1}], toc=True)
    juste = [["Sommaire", "1 Analyse . . . 2", "2 Glossaire . . . 3", "Société Exemple SA1 / 3"], ["1 Analyse", "texte"],
             ["2 Glossaire", "texte"]]
    assert sommaire_faux(juste, doc) == "0 faux sur 2"
    faux = [juste[0], ["1 Analyse", "texte", "2 Glossaire"], ["texte"]]
    assert sommaire_faux(faux, doc) == "1 faux sur 2"


def test_signature_coupee_et_paraphes():
    doc = _doc([{"k": "signature", "parties": [["Le Prestataire", "Claire Fictive"], ["Le Client", "Marc Inventé"]]}])
    doc["pied"]["paraphes"] = True
    pages = [["Le Prestataire", "Claire Fictive", "Paraphes :"], ["Le Client", "Marc Inventé"]]
    assert controles_du_type(pages, doc, 0) == {"signature_entiere": False, "paraphes": "1/2 pages"}


def test_un_paragraphe_entier_en_haut_de_page_ne_compte_pas_meme_si_sa_phrase_se_repete():
    # « Fin du paragraphe. » termine PARA, mais ici c'est un paragraphe à lui seul, après un titre.
    doc = _doc([{"k": "p", "segments": [{"t": PARA}]}, {"k": "titre", "texte": "Suite", "niveau": 1},
                {"k": "p", "segments": [{"t": "Fin du paragraphe."}]}])
    pages = [["Premier morceau du paragraphe, assez long pour trois lignes.", "Deuxième morceau. Fin du paragraphe.", "Suite"],
             ["Fin du paragraphe.", "Autre chose."]]
    assert lignes_seules(pages, doc, 0, []) == []
