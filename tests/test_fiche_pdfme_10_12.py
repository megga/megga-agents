"""La fiche PDF composée par le gabarit pdfme (10.12.2026) et son contrôle avant envoi : rien ne se coupe, et une fiche
dont le PDF ne montre pas tout ce qu'elle doit montrer ne part pas."""

import asyncio
import base64
import io
import json
import re
import subprocess

import pytest
from pypdf import PdfReader

from packs.immobilier import fiche as fiches
from test_fiche_pdf_10_12 import Lectrice, services
from test_lot7_2 import GREG, Tour, run
from test_lot7_3 import avec_service, jpeg_vrai

MODELE = "four-seasons-properties"
PARAGRAPHES = [f"Paragraphe {i}. " + "Implantée dans un environnement verdoyant, à quelques minutes de Genève, cette villa signée "
               "par un architecte associe élégance, confort et performance énergétique sur 600 m² et 1’900 m² de parcelle. " * 5
               for i in range(1, 13)]
FICHE = {
    "langue": "fr", "titre": "Villa contemporaine Minergie – Design d’architecte, piscine & vue lac, à quelques minutes de Genève",
    "adresse": "Anières, Suisse", "confidentiel": None, "prix": "CHF 11'900'000.-", "accroche": "",
    "description": PARAGRAPHES[:6] + [["titre", "Les espaces"], ["liste", ["Cinéma", "Spa avec sauna et hammam", "Cave à vin"]]]
    + PARAGRAPHES[6:],
    "chiffres": [{"libelle": l, "valeur": v} for l, v in [("Année de construction", "2012"), ("Surface habitable", "600 m²"),
                                                          ("Surface utile", "800 m²"), ("Pièces", "11"), ("Chambres", "4"),
                                                          ("Surface de parcelle", "1’900 m²")]],
    "details": [["Bus", "180 mètres"], ["Lac", "200 mètres"],
                ["Rez-de-chaussée", "Studio de service, Entrée, 2 Salons, Salle à manger, Cuisine, Bibliothèque, Bureau, "
                                    "Salle de bains / toilettes, Toilettes"]],
    "equipements": ["Domotique complète avec pilotage à distance du chauffage, de l’éclairage, des stores et de l’alarme",
                    "Piscine", "Pool house", "Panneaux solaires"],
    "reference": None, "photos": [],
    "contact": {"nom": "Prénom Nom", "fonction": "Courtier", "email": "contact@exemple.ch", "telephone": "+41 22 000 00 00",
                "site": "exemple.ch"},
}
PHOTOS = [jpeg_vrai(800, 600, graine=i) for i in range(5)]


def composer(fiche=FICHE, photos=PHOTOS, version="marque", sans_prix=False):
    return asyncio.run(fiches.composer(fiche, photos, MODELE, version, sans_prix, "Four Seasons Properties"))


def texte(pdf: bytes) -> str:
    """Le texte du PDF, comparable, sans les pieds de page (« 03 », la marque) qui ouvrent chaque page."""
    return "".join(re.sub(r"^(?:\d\d|fourseasonsproperties){0,2}", "", fiches.comparable(p.extract_text()))
                   for p in PdfReader(io.BytesIO(pdf)).pages)


@avec_service
def test_une_fiche_longue_passe_le_controle_et_garde_tout():
    pdf = composer()  # le contrôle avant envoi est passé, sinon ValueError
    assert pdf.photos == 5
    t = texte(pdf)
    # Relu ici aussi, en dehors du contrôle : chaque paragraphe, chaque chiffre, chaque détail, l'équipement long.
    for p in PARAGRAPHES + [c["valeur"] for c in FICHE["chiffres"]] + [v for _, v in FICHE["details"]] + FICHE["equipements"]:
        assert fiches.comparable(p) in t, p[:40]
    assert fiches.comparable(FICHE["titre"]) in t
    assert len(PdfReader(io.BytesIO(pdf)).pages) >= 6


@avec_service
def test_les_pages_de_suite_ont_la_meme_marge_haute():
    """La première ligne de chaque page de texte, à la même hauteur (l'essai pdfme du matin collait le texte en haut)."""
    pdf = composer(photos=PHOTOS[:1])
    hauts = []
    for page in PdfReader(io.BytesIO(pdf)).pages[1:]:
        ys = []

        def voir(texte, cm, tm, fonte, taille):
            if texte.strip() and not re.fullmatch(r"\d\d|FOUR SEASONS PROPERTIES", texte.strip()):
                ys.append(round(cm[5] + tm[5] * cm[3], 1))

        page.extract_text(visitor_text=voir)
        hauts.append(max(ys))
    assert len(hauts) >= 3 and max(hauts) - min(hauts) < 0.6, hauts


def service(fiche, photos):
    """Le service de fiche lancé directement : le PDF et son bilan, sans contrôle."""
    demande = {"modele": MODELE, "fiche": fiche, "photos": [base64.b64encode(p).decode() for p in photos], "version": "marque",
               "sans_prix": False, "marque": "Four Seasons Properties"}
    r = subprocess.run(["node", str(fiches.SERVICE)], input=json.dumps(demande).encode(), capture_output=True, check=True)
    return r.stdout, fiches.bilan_du_service(r.stderr)


@avec_service
def test_le_controle_echoue_volontairement():
    """Le PDF d'une fiche à qui manque un paragraphe, contrôlé avec ce que la fiche entière doit montrer : refusé, et
    l'erreur cite le paragraphe ; de même s'il manque une image."""
    _, entiere = service(FICHE, PHOTOS[:2])
    pdf, amputee = service({**FICHE, "description": FICHE["description"][:-1]}, PHOTOS[:2])
    fiches.controler(pdf, amputee)  # contrôlée avec son propre bilan, elle passe
    with pytest.raises(ValueError, match=r"le contrôle du PDF a échoué : 1 texte\(s\) absent\(s\) du PDF : « Paragraphe 12\."):
        fiches.controler(pdf, entiere)
    with pytest.raises(ValueError, match=r"2 image\(s\) dans le PDF pour 3 photo\(s\) posée\(s\)"):
        fiches.controler(pdf, {**amputee, "images": 3})
    with pytest.raises(ValueError, match=r"pied de la page 2"):
        fiches.controler(pdf, {**amputee, "pieds": [[], ["99"]]})
    with pytest.raises(ValueError, match="contrôle impossible"):
        fiches.controler(pdf, {"photos": 2})


@avec_service
def test_fiche_pdf_n_envoie_rien_si_le_controle_echoue(tmp_path, monkeypatch):
    s = services(f"sqlite:///{tmp_path}/fsp.db", Lectrice())
    s.medias.noter(GREG, "document", "DOC1", "application/pdf", "cologny.pdf")
    s.medias.noter(GREG, "image", "IMG1", "image/jpeg")
    o = {f.__name__: f for f in fiches_outils(s)}
    # Le service dit attendre un texte que le PDF n'a pas : le contrôle doit l'arrêter avant tout dépôt chez Meta.
    vrai = fiches.bilan_du_service
    monkeypatch.setattr(fiches, "bilan_du_service", lambda e: {**vrai(e), "attendus": [*vrai(e)["attendus"], "Une phrase jamais posée"]})
    with pytest.raises(ValueError, match="« Une phrase jamais posée »"):
        run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], pdf=1, titre="Propriété d'exception à Cologny"))
    assert s.exp.deposes == [] and not [e for e in s.exp.envois if e[0] == "document"]
    # Sans la phrase en trop, la même fiche part.
    monkeypatch.setattr(fiches, "bilan_du_service", vrai)
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], pdf=1, titre="Propriété d'exception à Cologny"))
    assert "Fiche PDF envoyée" in r and len(s.exp.deposes) == 1


def fiches_outils(s):
    from packs.immobilier.annonces import outils

    return outils(s)


@avec_service
def test_une_fiche_qui_ne_tient_pas_est_refusee_avec_sa_raison():
    with pytest.raises(ValueError, match="la fiche n'est pas composée : la couverture ne tient pas"):
        composer({**FICHE, "titre": "Un titre sans fin " * 40}, PHOTOS[:1])
    with pytest.raises(ValueError, match="ne s'imprime avec aucune police"):
        composer({**FICHE, "description": ["Vue mer 🌊"]}, PHOTOS[:1])


@avec_service
def test_l_arabe_passe_le_controle():
    """Noto Sans Arabic en repli : une description en arabe se pose et se retrouve (squelette des lettres)."""
    pdf = composer({**FICHE, "description": ["فيلا فاخرة مع إطلالة على البحيرة، ثلاث غرف نوم وحديقة كبيرة"]}, PHOTOS[:1])
    assert fiches.comparable("فيلا فاخرة مع إطلالة على البحيرة") in texte(pdf)
