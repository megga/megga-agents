"""La fiche d'un PDF reçu (10.12.2026) : une description de 3637 caractères et des chiffres (année, surface utile,
distances) s'étaient perdus quand Alix recopiait la transcription à la main. Désormais fiche_pdf reprend la transcription
rangée par lire_pdf (pdf=), la description mot pour mot, et aucun chiffre ne se perd sans bruit."""

import hashlib
import json

import httpx
import pytest

from noyau import stockage
from noyau.roles import Personnes, lire_gestionnaires
from packs.immobilier import annonces as module_annonces
from packs.immobilier import fiche as fiches
from packs.immobilier import garde
from packs.immobilier.annonces import Services, outils
from packs.immobilier.gestion import Gestion
from packs.immobilier.redaction import FIN_COUPEE, decouper_transcription
from test_lot7_3 import JPEG
from test_lot7_2 import CONF, GREG, FausseRedactrice, FauxExp, FauxSite, Tour, run


PARAGRAPHES = [
    "Nichée sur les hauteurs de Cologny, cette propriété d'exception offre une vue dégagée sur le lac et la chaîne des Alpes. "
    "Construite en 2012 par un architecte de renom, elle marie les volumes généreux, la lumière naturelle et des matériaux "
    "nobles choisis avec soin, pierre de Bourgogne, chêne massif et laiton brossé. " * 4,
    "Le rez-de-chaussée s'ouvre sur un vaste séjour traversant, prolongé par une terrasse couverte qui domine le jardin "
    "paysager et la piscine à débordement. La cuisine, entièrement équipée, communique avec une salle à manger de vingt "
    "couverts et un office indépendant. " * 4,
    "À l'étage, la suite parentale occupe toute l'aile est, avec dressing, salle de bains en marbre et balcon privatif. "
    "Quatre autres chambres, chacune avec sa salle d'eau, complètent ce niveau baigné de lumière du matin au soir. " * 4,
    "Le sous-sol accueille un espace bien-être avec hammam et salle de sport, une cave à vin climatisée, une salle de "
    "cinéma et un garage pour six voitures, relié à la maison par un ascenseur. " * 4,
]
DESCRIPTION = "\n\n".join(p.strip() for p in PARAGRAPHES)
FAITS = """- Type de bien : villa
- Commune : Cologny
- Prix : CHF 18'500'000
- Surface habitable : 650 m²
- Surface utile : 800 m²
- Surface du terrain : 3'200 m²
- Chambres : 5
- Salles de bains : 5
- Pièces : 9,5
- Année de construction : 2012
- Distance du lac : 300 m
- Distance de l'aéroport : 15 minutes
- Répartition par étage : rez, séjour et cuisine ; étage, cinq chambres ; sous-sol, bien-être et garage
- Vue panoramique sur le lac"""
TRANSCRIPTION = f"## Description\n\n{DESCRIPTION}\n\n## Faits\n\n{FAITS}\n\n## Photos\n\n12 pages montrent le bien."


class Lectrice(FausseRedactrice):
    def __init__(self, texte=TRANSCRIPTION):
        super().__init__()
        self.texte = texte
        self.lus = 0

    async def lire_pdf(self, pdf):
        self.lus += 1
        return self.texte


class Exp(FauxExp):
    def __init__(self):
        super().__init__()
        self.deposes = []

    async def telecharger(self, media_id, maximum=0):
        return b"%PDF-1.7" if media_id.startswith("DOC") else JPEG

    async def televerser(self, octets, type_, nom):
        self.deposes.append((octets, type_, nom))
        return "M1"

    async def image(self, vers, media_id="", lien="", legende=""):
        self.envois.append(("image", vers, media_id))


def services(url, lectrice):
    personnes = Personnes(CONF, lire_gestionnaires(json.dumps({GREG: "greg@agence.ch"})))
    return Services(Gestion(CONF.gestion, "cle-gestion", transport=httpx.MockTransport(FauxSite())), personnes, stockage.Medias(url),
                    stockage.Etats(url), Exp(), lectrice, CONF.gestion.noms_interdits, modele_fiche=CONF.gestion.fiche,
                    marque=CONF.entreprise)


@pytest.fixture
def alix(tmp_path, monkeypatch):
    """Alix avec un PDF reçu (média 1) et une photo (média 2) ; la fiche composée est gardée, sans le service Node."""
    url = f"sqlite:///{tmp_path}/fsp.db"
    lectrice = Lectrice()
    s = services(url, lectrice)
    s.medias.noter(GREG, "document", "DOC1", "application/pdf", "cologny.pdf")
    s.medias.noter(GREG, "image", "IMG1", "image/jpeg")
    composees = []

    async def composer(fiche, photos, modele, version="marque", sans_prix=False, marque=""):
        composees.append(fiche)
        pdf = fiches.Fiche(b"%PDF-1.7 fiche")
        pdf.photos = len(photos)
        return pdf

    monkeypatch.setattr(fiches, "composer", composer)
    return {f.__name__: f for f in outils(s)}, s, lectrice, composees, url


def details(fiche):
    return {a: b for a, b in fiche["details"]}


# Le paramètre pdf

def test_pdf_reprend_une_description_longue_entiere_et_tous_les_faits(alix):
    o, s, lectrice, composees, _ = alix
    assert len(DESCRIPTION) > 3000
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], pdf=1, titre="Propriété d'exception à Cologny"))
    assert "Fiche PDF envoyée" in r and f"description du PDF 1 ({len(DESCRIPTION)} caractères)" in r
    assert lectrice.lus == 1  # lu à la demande : lire_pdf n'avait pas été appelé
    f = composees[-1]
    # La description, mot pour mot, paragraphe par paragraphe.
    assert f["description"] == garde.blocs(DESCRIPTION) and garde.texte(f["description"]) == DESCRIPTION
    assert f["prix"] == "CHF 18'500'000" and f["adresse"] == "Cologny"
    # Les cinq cases sur la couverture (le gabarit pdfme les range par rangées, 10.12.2026).
    assert f["chiffres"] == [{"libelle": "Surface habitable", "valeur": "650 m²"}, {"libelle": "Chambres", "valeur": "5"},
                             {"libelle": "Salles de bains", "valeur": "5"}, {"libelle": "Pièces", "valeur": "9,5"},
                             {"libelle": "Surface du terrain", "valeur": "3’200 m²"}]
    d = details(f)
    # Les chiffres sans case passent dans les détails, tels qu'écrits.
    assert "Surface du terrain" not in d
    assert d["Surface utile"] == "800 m²" and d["Année de construction"] == "2012"
    assert d["Distance du lac"] == "300 m" and d["Distance de l'aéroport"] == "15 minutes"
    assert d["Répartition par étage"].startswith("rez, séjour et cuisine") and d["Type de bien"] == "villa"
    assert d[""] == "Vue panoramique sur le lac"
    assert "Commune" not in d and "Prix" not in d  # dans l'adresse et le prix, pas deux fois
    assert lectrice.appels == []  # la rédactrice n'est pas appelée


def test_lire_pdf_range_la_transcription_que_fiche_pdf_reprend(alix):
    o, s, lectrice, composees, url = alix
    assert "Surface utile : 800 m²" in run(o["lire_pdf"](1, Tour(GREG, "t1")))
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t2"), medias=[2], pdf=1, titre="Propriété d'exception à Cologny"))
    assert lectrice.lus == 1
    cle = "pdf_lu:" + hashlib.sha1(b"DOC1").hexdigest()[:24]
    assert s.etats.lire(GREG, cle)["texte"] == TRANSCRIPTION and s.etats.lire(GREG, "pdfs_lus") == [cle]
    # Elle survit au conteneur : un nouvel agent sur la même base ne relit pas le PDF.
    autre = Lectrice()
    o2 = {f.__name__: f for f in outils(services(url, autre))}
    run(o2["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t3"), medias=[2], pdf=1, titre="Propriété d'exception à Cologny"))
    assert autre.lus == 0 and garde.texte(composees[-1]["description"]) == DESCRIPTION


def test_les_transcriptions_gardees_sont_bornees(alix, monkeypatch):
    o, s, lectrice, _, _ = alix
    monkeypatch.setattr(module_annonces, "TRANSCRIPTIONS_GARDEES", 2)
    for i in (3, 4, 5):
        s.medias.noter(GREG, "document", f"DOC{i}", "application/pdf", f"p{i}.pdf")
    for n in (1, 3, 4):
        run(o["lire_pdf"](n, Tour(GREG, f"t{n}")))
    assert len(s.etats.lire(GREG, "pdfs_lus")) == 2
    assert lectrice.lus == 3
    run(o["lire_pdf"](1, Tour(GREG, "t9")))  # la plus ancienne s'est effacée : relue
    assert lectrice.lus == 4


def test_ce_que_le_modele_passe_corrige_la_transcription(alix):
    o, s, lectrice, composees, _ = alix
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], pdf=1, titre="Propriété d'exception à Cologny",
                       description="Une villa rénovée, face au lac, avec un grand jardin.", prix="CHF 17'900'000",
                       adresse="1223 Cologny, Genève", chiffres={"surface": 660, "annee": 2013},
                       details=["Année de construction : 2014"], equipements=["Piscine"]))
    f = composees[-1]
    assert garde.texte(f["description"]) == "Une villa rénovée, face au lac, avec un grand jardin."
    assert f["prix"] == "CHF 17'900'000" and f["adresse"] == "1223 Cologny, Genève" and f["equipements"] == ["Piscine"]
    assert f["chiffres"][0] == {"libelle": "Surface habitable", "valeur": "660 m²"}
    d = details(f)
    assert d["Année de construction"] == "2014" and d["Annee"] == "2013"  # la valeur du PDF (2012) a laissé la place
    assert "2012" not in json.dumps(f["details"], ensure_ascii=False)
    assert d["Surface utile"] == "800 m²"  # ce que le modèle ne corrige pas reste
    assert lectrice.appels == []


def test_sans_titre_la_redactrice_ne_fait_que_le_titre(alix):
    o, s, lectrice, composees, _ = alix
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], pdf=1))
    assert len(lectrice.appels) == 1
    _, notes, _ = lectrice.appels[0]
    assert DESCRIPTION in notes  # elle titre d'après la description du PDF
    f = composees[-1]
    assert f["titre"] == "Villa contemporaine avec vue sur le lac"
    assert garde.texte(f["description"]) == DESCRIPTION  # jamais remplacée par la sienne
    assert "Une villa lumineuse" not in json.dumps(f, ensure_ascii=False) and "Fiche PDF envoyée" in r


def test_une_description_courte_venue_du_pdf_n_est_pas_reecrite(tmp_path, monkeypatch):
    """Avant, une description de moins de 20 caractères était réécrite par la rédactrice."""
    url = f"sqlite:///{tmp_path}/x.db"
    lectrice = Lectrice("Description\nVilla à vendre.\n\nFaits\nChambres : 4")
    s = services(url, lectrice)
    s.medias.noter(GREG, "document", "DOC1", "application/pdf", "x.pdf")
    s.medias.noter(GREG, "image", "IMG1", "image/jpeg")
    composees = []

    async def composer(fiche, photos, *a, **k):
        composees.append(fiche)
        return fiches.Fiche(b"%PDF-1.7")

    monkeypatch.setattr(fiches, "composer", composer)
    o = {f.__name__: f for f in outils(s)}
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], pdf=1, titre="Villa familiale à Cologny"))
    assert lectrice.appels == [] and composees[-1]["description"] == ["Villa à vendre."]


def test_un_pdf_inconnu_est_refuse_sans_rien_envoyer(alix):
    o, s, lectrice, composees, _ = alix
    for n in (7, 2):  # inconnu, puis une photo
        with pytest.raises(ValueError, match=f"le média {n} n'est pas un PDF reçu"):
            run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], pdf=n, titre="Propriété d'exception à Cologny"))
    with pytest.raises(ValueError, match="pdf : seulement pour un bien hors du site"):
        run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug="cologny-villa-lac", pdf=1))
    assert composees == [] and lectrice.lus == 0 and s.exp.deposes == []


def test_une_valeur_invalide_passee_par_le_modele_est_refusee(alix):
    o, s, lectrice, composees, _ = alix
    with pytest.raises(ValueError, match=r"chiffres\.chambres : « environ 5 » n'est pas un nombre sans ambiguïté"):
        run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], pdf=1, titre="Propriété d'exception à Cologny",
                           chiffres={"chambres": "environ 5"}))
    assert composees == [] and s.exp.deposes == []


def test_une_coupe_est_dite(alix):
    o, s, _, _, _ = alix
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], pdf=1, titre="Propriété d'exception à Cologny",
                           details=[f"Ligne {i} : {i}" for i in range(70)]))
    assert "À savoir :" in r and "ligne(s) au-delà des 60 ne paraissent pas" in r


# fiche_libre : aucune perte silencieuse

def libre(chiffres, langue="fr", details=None, pertes=None):
    return fiches.fiche_libre({"langue": langue, "titre": "Villa", "chiffres": chiffres, "details": details or []}, [], None,
                              pertes=pertes)


def test_un_chiffre_en_texte_est_converti():
    f = libre({"surface": "250", "terrain": "1’200 m²", "chambres": " 4 ", "sdb": "2"})
    assert [c["valeur"] for c in f["chiffres"]] == ["250 m²", "4", "2", "1’200 m²"]
    assert libre({"surface": "250 m2"})["chiffres"][0]["valeur"] == "250 m²"
    assert libre({"surface": "1 200 m²"})["chiffres"][0]["valeur"] == "1’200 m²"
    assert libre({"surface": 250.0})["chiffres"][0]["valeur"] == "250 m²"


def test_cinq_pieces_et_demie():
    assert libre({"pieces": 5.5})["chiffres"] == [{"libelle": "Pièces", "valeur": "5,5"}]
    assert libre({"pieces": "5,5"})["chiffres"] == [{"libelle": "Pièces", "valeur": "5,5"}]
    assert libre({"pieces": "5.5"}, langue="en")["chiffres"] == [{"libelle": "Rooms", "valeur": "5.5"}]


def test_plus_de_quatre_chiffres():
    """Depuis le gabarit pdfme (10.12.2026), toutes les cases tiennent sur la couverture."""
    f = libre({"surface": 300, "chambres": 4, "sdb": 3, "pieces": 7, "terrain": 1500}, details=["Étage : rez"])
    assert [c["libelle"] for c in f["chiffres"]] == ["Surface habitable", "Chambres", "Salles de bains", "Pièces", "Surface du terrain"]
    assert f["details"] == [["Étage", "rez"]]


def test_annee_surface_utile_et_distance_passent_dans_les_details():
    f = libre({"surface": 300, "annee": 2012, "surface_utile": "800 m²", "distance_lac": "300 m"})
    assert f["chiffres"] == [{"libelle": "Surface habitable", "valeur": "300 m²"}]
    assert f["details"] == [["Annee", "2012"], ["Surface utile", "800 m²"], ["Distance lac", "300 m"]]
    # Déjà donné dans les détails sous le même libellé : pas deux fois.
    assert libre({"surface_utile": 800}, details=["Surface utile : 800 m²"])["details"] == [["Surface utile", "800 m²"]]


@pytest.mark.parametrize("champ,valeur,motif", [
    ("surface", "environ 250", r"chiffres\.surface : « environ 250 » n'est pas un nombre sans ambiguïté"),
    ("surface", "1,200", r"chiffres\.surface : « 1,200 » est ambigu"),
    ("chambres", "4 m²", r"chiffres\.chambres : « 4 m² » n'est pas un nombre sans ambiguïté \(seule l'unité m²"),
    ("sdb", True, r"chiffres\.sdb : True n'est pas un nombre"),
    ("pieces", -2, r"chiffres\.pieces : -2 n'est pas un nombre positif"),
    ("annee", ["2012"], r"chiffres\.annee : .* n'est pas un chiffre"),
])
def test_une_valeur_invalide_est_refusee_avec_son_champ(champ, valeur, motif):
    with pytest.raises(ValueError, match=motif):
        libre({champ: valeur})


def test_une_ligne_de_details_sans_libelle_est_refusee():
    with pytest.raises(ValueError, match="details : « sans valeur » n'a pas la forme « Libellé : valeur »"):
        libre({}, details=["sans valeur"])


def test_les_coupes_sont_notees():
    pertes = []
    long = "Domotique complète avec pilotage à distance du chauffage, de l'éclairage et des stores"
    f = fiches.fiche_libre({"titre": "T" * 150, "details": [f"L{i} : v" for i in range(65)], "equipements": [long] + ["e"] * 24},
                           [], None, pertes=pertes)
    # Le titre et un équipement long ne se coupent plus (10.12.2026) : la fiche les écrit sur plusieurs lignes.
    assert len(f["titre"]) == 150 and f["equipements"][0] == long
    assert len(f["details"]) == 60 and len(f["equipements"]) == 24
    assert not any(p.startswith("titre") or "équipement «" in p for p in pertes)
    assert any("5 ligne(s) au-delà des 60" in p for p in pertes) and any("1 au-delà des 24" in p for p in pertes)


def test_les_faits_d_un_pdf_trouvent_chacun_leur_place():
    d = fiches.depuis_faits([["Surface habitable", "environ 250 m²"], ["Chambres", "4"], ["Quartier", "Vésenaz"],
                             ["Adresse", "Chemin des Hauts 3, 1222 Vésenaz"], ["Équipements", "piscine, ascenseur ; cave"]])
    assert d["chiffres"] == {"chambres": "4"} and d["adresse"] == "Chemin des Hauts 3, 1222 Vésenaz"
    assert d["details"] == [["Surface habitable", "environ 250 m²"]]  # illisible comme chiffre : gardé tel qu'écrit
    assert d["equipements"] == ["piscine", "ascenseur", "cave"]


# Le découpage de la transcription

@pytest.mark.parametrize("titre", ["Description", "## Description", "**Description**", "1. Description", "Description :",
                                   "**Description :**"])
def test_le_decoupage_reconnait_les_titres(titre):
    faits = titre.replace("Description", "Faits")
    d = decouper_transcription(f"{titre}\nUne villa.\n\nSur deux niveaux.\n\n{faits}\n- **Chambres** : 4\n* Piscine\n\nPhotos\n3 pages.")
    assert d == {"description": "Une villa.\n\nSur deux niveaux.", "faits": [["Chambres", "4"], ["", "Piscine"]], "coupee": False}


def test_le_decoupage_garde_un_intertitre_de_la_plaquette():
    texte = "Description\nUne villa.\n\nPhotos\nUn reportage de 40 vues.\n\nFaits\nChambres : 4\n\nPhotos\n2 pages."
    d = decouper_transcription(texte)
    assert d["description"] == "Une villa.\n\nPhotos\nUn reportage de 40 vues." and d["faits"] == [["Chambres", "4"]]


def test_le_decoupage_d_une_lecture_coupee_ou_sans_section():
    d = decouper_transcription("Description\nUne villa qui continue" + FIN_COUPEE)
    assert d == {"description": "Une villa qui continue", "faits": [], "coupee": True}
    assert decouper_transcription("Un texte sans section.") == {"description": "", "faits": [], "coupee": False}
