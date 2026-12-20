"""La fiche PDF et son contrôle avant envoi : rien ne se coupe, et une fiche dont le PDF ne montre pas tout ce qu'elle
doit montrer ne part pas. Écrits pour le gabarit pdfme (10.12.2026) ; depuis Typst (16.12.2026), chaque essai tourne avec
les deux moteurs : Typst, en service, et pdfme, gardé pour revenir en arrière (MEGGA_FICHE_MOTEUR=pdfme)."""

import asyncio
import base64
import io
import json
import os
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


@pytest.fixture(autouse=True, params=["typst", "pdfme"])
def moteur(request, monkeypatch):
    """Le moteur de l'essai : le service le lit dans MEGGA_FICHE_MOTEUR, que fiches.composer lui passe."""
    if request.param == "pdfme":
        monkeypatch.setenv("MEGGA_FICHE_MOTEUR", "pdfme")
    else:
        monkeypatch.delenv("MEGGA_FICHE_MOTEUR", raising=False)
    return request.param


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
    """La première ligne de chaque page de texte, à la même hauteur (l'essai pdfme du matin collait le texte en haut).
    Depuis Typst (16.12.2026), les équipements suivent le texte : une page peut s'ouvrir sur leur titre en petites
    capitales (5,6 pt), aligné par le haut sur la même ligne que le texte ; sa ligne de base est donc plus haute, et la
    page n'est pas comparée. Depuis le 17.12.2026 (un paragraphe ne se coupe plus), une page peut aussi s'ouvrir sur le
    tableau des détails (8,8 pt), aligné de même : elle n'est pas comparée non plus."""
    pdf = composer(photos=PHOTOS[:1])
    hauts = []
    for page in PdfReader(io.BytesIO(pdf)).pages[1:]:
        ys = []

        def voir(texte, cm, tm, fonte, taille):
            if texte.strip() and not re.fullmatch(r"\d\d|FOUR SEASONS PROPERTIES", texte.strip()):
                ys.append((round(cm[5] + tm[5] * cm[3], 1), taille))

        page.extract_text(visitor_text=voir)
        if ys and max(ys)[1] >= 9:
            hauts.append(max(ys)[0])
    assert len(hauts) >= 3 and max(hauts) - min(hauts) < 0.6, hauts


def service(fiche, photos):
    """Le service de fiche lancé directement : le PDF et son bilan, sans contrôle."""
    demande = {"modele": MODELE, "fiche": fiche, "photos": [base64.b64encode(p).decode() for p in photos], "version": "marque",
               "sans_prix": False, "marque": "Four Seasons Properties"}
    r = subprocess.run(["node", str(fiches.SERVICE)], input=json.dumps(demande).encode(), capture_output=True, check=True,
                       env=dict(os.environ))  # MEGGA_FICHE_MOTEUR comprise : le moteur de l'essai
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
    with pytest.raises(fiches.FicheRefusee, match="la fiche n'est pas composée : la couverture ne tient pas") as e:
        composer({**FICHE, "titre": "Un titre sans fin " * 40}, PHOTOS[:1])
    # L'agent reçoit la consigne ; la raison, que le courtier peut lire (reseau.py), n'est que le constat.
    assert "raccourcis le titre" in str(e.value)
    assert re.fullmatch(r"la couverture ne tient pas sur une page \(titre de \d+ lignes, \d+ chiffres\)", e.value.raison)
    # Un caractère qu'aucune police n'a ne l'arrête plus (10.12.2026) : « ᵉ » devient « e », « 🌊 » est retiré.
    pdf = composer({**FICHE, "description": ["Vue mer 🌊"], "details": [["Étages", "4ᵉ et 5ᵉ"]]}, PHOTOS[:1])
    assert "étages4eet5e" in texte(pdf) and "🌊" not in texte(pdf)
    with pytest.raises(fiches.FicheRefusee) as e:
        composer({**FICHE, "description": ["فيلا فاخرة مع 5 غرف (كبيرة)"]}, PHOTOS[:1])
    assert "propose-la" in str(e.value) and "propose-la" not in e.value.raison


@avec_service
def test_un_nom_copie_de_whatsapp_et_des_separateurs_de_ligne_passent_le_controle():
    """WhatsApp entoure d'isolats de direction (U+2068, U+2069) un nom copié ; U+2028 et U+2029 séparent des lignes."""
    pdf = composer({**FICHE, "titre": "Villa de \u2068Jean Dupont\u2069",
                    "description": ["Ligne un\u2028ligne deux\u2029ligne trois."]}, PHOTOS[:1])
    t = texte(pdf)
    assert fiches.comparable("Villa de Jean Dupont") in t and fiches.comparable("Ligne un ligne deux ligne trois.") in t


@avec_service
def test_l_arabe_passe_le_controle():
    """Noto Sans Arabic en repli : une description en arabe se pose et se retrouve (squelette des lettres)."""
    pdf = composer({**FICHE, "description": ["فيلا فاخرة مع إطلالة على البحيرة، ثلاث غرف نوم وحديقة كبيرة"]}, PHOTOS[:1])
    assert fiches.comparable("فيلا فاخرة مع إطلالة على البحيرة") in texte(pdf)


# Une fiche où chaque texte court du contrôle se retrouve aussi ailleurs (le titre dit « piscine », la description dit
# « 5 », « Piscine », « sauna », « Lac » et « 200 mètres ») : seul un contrôle dans l'ordre de pose voit qu'il manque.
COMPLETE = {**FICHE,
            "description": ["Le lac est à 200 mètres. Piscine, sauna et 5 chambres. Chambres 5. Lac : 200 mètres."] + PARAGRAPHES[:2],
            "chiffres": [{"libelle": "Chambres", "valeur": "5"}, {"libelle": "Surface habitable", "valeur": "600 m²"}],
            "details": [["Bus", "180 mètres"], ["Lac", "200 mètres"]],
            "equipements": ["Piscine", "Sauna", "Pool house"]}


@avec_service
def test_le_controle_voit_une_case_un_equipement_ou_un_detail_court_qui_manque():
    """Une fiche sans la case « Chambres 5 », sans les équipements « Piscine » et « Sauna », ou sans le détail « Lac :
    200 mètres », contrôlée avec ce que la fiche complète doit montrer : refusée, et l'erreur cite ce qui manque."""
    complet, attendus = service(COMPLETE, PHOTOS[:1])
    fiches.controler(complet, attendus)
    amputees = [
        ({**COMPLETE, "chiffres": COMPLETE["chiffres"][1:]}, ["CHAMBRES 5"]),
        ({**COMPLETE, "equipements": ["Pool house"]}, ["Piscine", "Sauna"]),
        ({**COMPLETE, "details": COMPLETE["details"][:1]}, ["Lac 200 mètres"]),
    ]
    for fiche, manquants in amputees:
        pdf, propre = service(fiche, PHOTOS[:1])
        fiches.controler(pdf, propre)  # avec son propre bilan, elle passe
        with pytest.raises(fiches.FicheRefusee) as e:
            fiches.controler(pdf, attendus)
        assert f"{len(manquants)} texte(s) absent(s)" in str(e.value), str(e.value)
        for m in manquants:
            assert f"« {m} »" in str(e.value), str(e.value)
    # L'ancien contrôle (chaque texte n'importe où) les laissait passer : chacun se lit encore dans le PDF amputé.
    tout = texte(service(amputees[1][0], PHOTOS[:1])[0])
    assert all(fiches.comparable(t) in tout for t in ("5", "Piscine", "Sauna", "Lac", "200 mètres"))


@avec_service
def test_la_fiche_complete_d_anieres_passe_le_controle_en_marque_et_anonyme():
    for version in ("marque", "anonyme"):
        pdf = composer(version=version)
        assert pdf.photos == 5


@avec_service
def test_accolades_et_expression_sortent_telles_quelles_en_temps_normal():
    """pdfme évaluait les expressions entre accolades de tous les textes dès qu'un schéma était en lecture seule (les
    pieds de page) : cette expression prenait plus de 10 secondes, verrou des fiches tenu. Elle sort telle quelle."""
    import time

    piege = "{Array(30000000).fill(1).map((x) => x * 2).length}"
    fiche = {**FICHE, "titre": f"Villa {piege}", "description": [f"Une villa {piege} {{currentPage}}."] + PARAGRAPHES[:2],
             "details": [["Lac", f"200 mètres {piege}"]]}
    debut = time.perf_counter()
    pdf = composer(fiche, PHOTOS[:2])  # contrôle avant envoi compris
    assert time.perf_counter() - debut < 5
    t = texte(pdf)
    for attendu in (f"Villa {piege}", f"Une villa {piege} {{currentPage}}.", f"200 mètres {piege}"):
        assert fiches.comparable(attendu) in t, attendu


@avec_service
def test_les_caracteres_invisibles_d_un_copier_coller_ne_font_plus_refuser_la_fiche():
    invisibles = "​‌‍‎‏‪‫‬‭‮⁠⁡⁢⁣⁤﻿"
    fiche = {**FICHE, "titre": f"﻿Villa{invisibles} avec vue", "description": [f"Une​ villa‪ lumineuse‬."],
             "details": [["Lac‎", "200⁠ mètres"]], "equipements": ["Piscine‍", "Sauna"]}
    t = texte(composer(fiche, PHOTOS[:1]))
    assert fiches.comparable("Villa avec vue") in t and fiches.comparable("Une villa lumineuse.") in t


@avec_service
def test_l_arabe_avec_un_chiffre_et_une_parenthese_dit_qu_il_n_est_pas_pret():
    with pytest.raises(fiches.FicheRefusee, match="la fiche ne sait pas encore composer l'arabe") as e:
        composer({**FICHE, "description": ["فيلا فاخرة مع 5 غرف (كبيرة)"]}, PHOTOS[:1])
    assert "mêle" not in str(e.value)


def test_hors_de_l_ordre_garde_le_plus_de_textes_retrouves_dans_l_ordre():
    paragraphe = "Le lac est à deux pas de la villa, au bout du jardin."
    texte_pdf = fiches.comparable(f"ANIÈRES Villa CHAMBRES 4 {paragraphe} Chambres 5, piscine. Lac 200 mètres Sauna Pool house")
    attendus = ["ANIÈRES", "Villa", "CHAMBRES 5", paragraphe, "Lac 200 mètres", "Piscine", "Sauna", "Pool house"]
    # « CHAMBRES 5 » ne se lit qu'après le paragraphe, et « Piscine » qu'avant les détails : seuls eux manquent.
    assert fiches.hors_de_l_ordre(attendus, texte_pdf) == ["CHAMBRES 5", "Piscine"]
    assert fiches.hors_de_l_ordre(["a", "", "b"], "ab") == []


def test_hors_de_l_ordre_un_texte_repete_plus_de_200_fois_ne_fait_pas_manquer_le_suivant():
    """Relecture du 10.12.2026 : seules les 200 premières places d'un texte étaient regardées."""
    assert fiches.hors_de_l_ordre(["fin", "piscine"], "piscine" * 250 + "fin" + "piscine") == []
    # Sans « piscine » après « fin », l'un des deux manque : le plus court, « fin ».
    assert fiches.hors_de_l_ordre(["fin", "piscine"], "piscine" * 250 + "fin") == ["fin"]
    # En arabe, « تيت » et « بيت » ont le même squelette : 250 fois avant « نهاية », puis « بيت » une fois après.
    tout = fiches.comparable("تيت " * 250 + "نهاية بيت")
    assert fiches.comparable("تيت") == fiches.comparable("بيت")
    assert fiches.hors_de_l_ordre(["نهاية", "بيت"], tout) == []
    assert fiches.hors_de_l_ordre(["نهاية", "بيت"], fiches.comparable("تيت " * 250 + "نهاية")) == ["بيت"]


def test_hors_de_l_ordre_garde_un_cout_borne_dans_le_pire_cas():
    """3 000 textes attendus et 300 000 caractères, le même texte court partout : tout se retrouve, en peu de temps."""
    import time

    debut = time.perf_counter()
    assert fiches.hors_de_l_ordre(["a"] * 3000, "a" * 300_000) == []
    assert fiches.hors_de_l_ordre(["ab"] * 3000, "ab" * 150_000) == []
    assert time.perf_counter() - debut < 15


@avec_service
def test_la_jonction_traduction_anonyme_stricte_et_libelles_traduits_passe_le_controle(tmp_path):
    """La fiche d'un PDF reçu, traduite en anglais (description et libellés), en version anonyme stricte ou de marque,
    composée par le vrai service : les textes attendus sont ceux posés après ces étapes, et le contrôle passe."""
    from test_fiche_pdf_10_12 import Traductrice

    s = services(f"sqlite:///{tmp_path}/fsp.db", Traductrice())
    s.medias.noter(GREG, "document", "DOC1", "application/pdf", "cologny.pdf")
    s.medias.noter(GREG, "image", "IMG1", "image/jpeg")
    o = {f.__name__: f for f in fiches_outils(s)}
    for version, langue in (("anonyme", "en"), ("marque", "en"), ("anonyme", "fr")):
        r = run(o["fiche_pdf"](version, langue, Tour(GREG, "t1"), medias=[2], pdf=1, titre="Exceptional property in Cologny"))
        assert "Fiche PDF envoyée" in r, (version, langue, r)
    assert len(s.exp.deposes) == 3
    anglais = texte(s.exp.deposes[0][0])
    for t in ("In English:", "LIVING AREA 650 m²", "Year built 2012", "EN Répartition par étage"):
        assert fiches.comparable(t) in anglais, t
