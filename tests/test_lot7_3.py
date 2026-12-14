"""Lot 7.3 : la fiche PDF (le service JavaScript de l'image) et les photos d'une plaquette PDF."""

import asyncio
import base64
import io
import shutil
import zlib
from pathlib import Path

import httpx
import pytest

import plaquettes
from PIL import Image

from noyau import stockage
from packs.immobilier import fiche as fiches
from packs.immobilier import photos_pdf
from packs.immobilier.annonces import Services, outils
from packs.immobilier.gestion import Gestion
from packs.immobilier.redaction import Choisisseuse, lire_choix
from test_lot7_2 import CONF, GREG, FausseRedactrice, FauxExp, FauxSite, Tour, run
from noyau.roles import Personnes, lire_gestionnaires

# Une photo JPEG de 1 × 1 pixel, que pdf-lib sait poser.
JPEG = base64.b64decode("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=")
SERVICE_PRET = shutil.which("node") is not None and (Path(fiches.SERVICE).parents[1] / "node_modules" / "@pdfme" / "generator").exists()
avec_service = pytest.mark.skipif(not SERVICE_PRET, reason="Node ou fiche/node_modules absents (cd fiche && npm ci)")


def jpeg_vrai(largeur: int, hauteur: int, graine: int = 1, gris: bool = False) -> bytes:
    """Une vraie photo JPEG (plaquettes.photo), que Pillow décode."""
    im = plaquettes.photo(graine, largeur, hauteur, 0.05)
    return plaquettes.jpeg(im.convert("L") if gris else im)


def pdf_avec_images() -> bytes:
    """Un PDF avec quatre images : une photo JPEG, une photo en pixels (Flate), une vignette et une photo en gris."""
    pixels = plaquettes.photo(2, 700, 500, 0.05).tobytes()
    return pdf_de([
        ("/Width 800 /Height 600 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", jpeg_vrai(800, 600)),
        ("/Width 700 /Height 500 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode", zlib.compress(pixels)),
        ("/Width 100 /Height 100 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", jpeg_vrai(100, 100)),
        ("/Width 800 /Height 600 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /DCTDecode", jpeg_vrai(800, 600, gris=True)),
    ])


def pdf_de(images: list[tuple[str, bytes]]) -> bytes:
    """Un PDF fait de ces images (leur dictionnaire, leur flux), sans pages ni table de références : un PDF mal écrit
    se lit quand même, d'après ses objets."""
    corps = b"%PDF-1.7\n"
    for i, (dico, flux) in enumerate(images, 1):
        corps += (f"{i} 0 obj\n<< /Type /XObject /Subtype /Image {dico} /Length {len(flux)} >>".encode()
                  + b"\nstream\n" + flux + b"\nendstream\nendobj\n")
    return corps + b"%%EOF\n"


def dimensions(octets: bytes) -> tuple[int, int, str]:
    im = Image.open(io.BytesIO(octets))
    return im.width, im.height, im.format


def test_les_photos_d_une_plaquette():
    pdf = pdf_avec_images()
    p = photos_pdf.Plaquette(pdf)
    # Une photo en gris reste une photo (relecture du 06.12.2026) : seule la vignette est écartée
    assert [(x.cle, x.largeur, x.hauteur) for x in p.inventaire.photos] == [("o1", 800, 600), ("o2", 700, 500), ("o4", 800, 600)]
    assert p.inventaire.ecartees == {"petite": 1} and not p.inventaire.perdues
    assert p.octets("o1") == jpeg_vrai(800, 600)  # un JPEG en couleurs part tel quel
    assert dimensions(p.octets("o2")) == (700, 500, "JPEG")  # des pixels : en JPEG
    assert plaquettes.ecart(p.octets("o2"), plaquettes.photo(2, 700, 500, 0.05)) < 4
    assert dimensions(p.vignette("o1"))[:2] == (512, 384)


def test_les_photos_d_une_plaquette_de_reportlab():
    """La plaquette de Greg du 22.11.2026, faite par ReportLab : chaque image passe en texte (ASCII85) avant son filtre,
    et plus aucune photo n'en sortait."""
    jpeg = jpeg_vrai(1600, 900, 3)
    pixels = plaquettes.photo(4, 700, 500, 0.05).tobytes()

    def texte(d: bytes) -> bytes:  # comme ReportLab : des lignes, puis ~>
        return base64.a85encode(d, wrapcol=72) + b"~>"

    pdf = pdf_de([
        ("/Width 1600 /Height 900 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [ /ASCII85Decode /DCTDecode ]", texte(jpeg)),
        ("/Width 700 /Height 500 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [ /ASCII85Decode /FlateDecode ]", texte(zlib.compress(pixels))),
        ("/Width 100 /Height 100 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [ /ASCII85Decode /DCTDecode ]", texte(jpeg_vrai(100, 100))),
    ])
    p = photos_pdf.Plaquette(pdf)
    assert [(x.largeur, x.hauteur) for x in p.inventaire.photos] == [(1600, 900), (700, 500)]
    assert p.octets("o1") == jpeg
    assert plaquettes.ecart(p.octets("o2"), plaquettes.photo(4, 700, 500, 0.05)) < 4


def test_une_photo_passee_en_hexadecimal():
    jpeg = jpeg_vrai(1200, 800)
    texte = b"\n".join(jpeg.hex().encode()[k:k + 80] for k in range(0, 2 * len(jpeg), 80)) + b">"
    pdf = pdf_de([("/Width 1200 /Height 800 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode]", texte)])
    p = photos_pdf.Plaquette(pdf)
    assert [(x.largeur, x.hauteur) for x in p.inventaire.photos] == [(1200, 800)] and p.octets("o1") == jpeg


PROTEGES = Path(__file__).parent / "donnees" / "pdf-proteges"


@pytest.mark.parametrize("nom", ["pypdf-rc4-40", "pypdf-rc4-128", "pypdf-aes-128", "pypdf-aes-256", "apple"])
def test_les_photos_d_une_plaquette_protegee(nom):
    """Relecture du 22.11.2026 : une plaquette qui s'ouvre sans mot de passe mais protégée contre la copie ou la
    modification a ses flux chiffrés ; plus aucune photo n'en sortait. Les PDF d'essai : une photo de 800 x 600,
    protégée par pypdf 7.1.0 (RC4 40 et 128 bits, AES 128 et 256 bits) et par Aperçu (PDFKit d'Apple)."""
    pdf = (PROTEGES / f"{nom}.pdf").read_bytes()
    assert b"/Encrypt" in pdf
    p = photos_pdf.Plaquette(pdf)
    assert [(x.largeur, x.hauteur) for x in p.inventaire.photos] == [(800, 600)]
    photo = p.octets(p.inventaire.photos[0].cle)
    assert photo.startswith(b"\xff\xd8") and photo.endswith(b"\xff\xd9")
    if nom.startswith("pypdf"):  # la même photo que dans le PDF ouvert d'origine
        ouvert = photos_pdf.Plaquette((PROTEGES / "ouvert.pdf").read_bytes())
        assert photo == ouvert.octets(ouvert.inventaire.photos[0].cle)


def test_une_plaquette_qui_demande_un_mot_de_passe():
    with pytest.raises(ValueError, match="mot de passe pour s'ouvrir"):
        photos_pdf.Plaquette((PROTEGES / "mot-de-passe.pdf").read_bytes())


def test_la_fiche_libre_et_anonyme():
    # Une valeur illisible n'est plus jetée sans bruit (10.12.2026, tests/test_fiche_pdf_10_12.py) : refusée, avec son champ.
    with pytest.raises(ValueError, match="chiffres.sdb"):
        fiches.fiche_libre({"chiffres": {"sdb": True}}, [], None)
    with pytest.raises(ValueError, match="sans valeur"):
        fiches.fiche_libre({"details": ["sans valeur"]}, [], None)
    f = fiches.fiche_libre({"langue": "fr", "titre": "Villa contemporaine", "prix": "", "chiffres": {"surface": 4200, "chambres": 5},
                            "details": ["Étage : rez"], "equipements": ["Piscine"]}, ["Une villa."],
                           {"nom": "Agent", "email": "a@exemple.ch"}, "exemple.ch")
    assert f["prix"] == "Prix sur demande" and f["chiffres"] == [{"libelle": "Surface habitable", "valeur": "4’200 m²"}, {"libelle": "Chambres", "valeur": "5"}]
    assert f["details"] == [["Étage", "rez"]] and f["contact"]["site"] == "exemple.ch"
    a = fiches.anonymiser({**f, "reference": "FSP-12", "details": [["Référence", "FSP-12"], ["Agence", "Four Seasons Properties"], ["Étage", "rez"]]},
                          "Four Seasons Properties")
    assert a["contact"] is None and a["reference"] is None and a["details"] == [["Étage", "rez"]]
    assert fiches.nom_de_fichier("Villa à Cologny", "en") == "villa-a-cologny-en.pdf"


def test_le_choix_des_photos():
    assert lire_choix('{"ordre": [3, 1, 3, 9]}', 4, 10) == [3, 1]
    assert lire_choix('```json\n{"ordre": [2]}\n```', 4, 10) == [2]
    assert lire_choix('{"ordre": [4, 1, 2', 4, 2) == [4, 1]  # coupée
    assert lire_choix("rien", 4, 10) is None

    class Reponse:
        def __init__(self, texte):
            self.content = [type("B", (), {"text": texte})()]

    class Client:
        def __init__(self, texte):
            self.messages = self
            self.texte = texte

        async def create(self, **_):
            return Reponse(self.texte)

    photos = [JPEG + bytes([i]) for i in range(3)]
    # Le choix ne fait que l'ordre (vocal de Greg du 06.12.2026) : celles qu'il écarte suivent, aucune n'est perdue.
    assert run(Choisisseuse("cle", "Agence", client=Client('{"ordre": [3, 1]}')).ordonner(photos)) == [photos[2], photos[0], photos[1]]
    assert run(Choisisseuse("cle", "Agence", client=Client('{"ordre": [3, 1]}')).ordre(photos)) == [2, 0, 1]
    assert run(Choisisseuse("cle", "Agence", client=Client("illisible")).ordonner(photos)) == photos
    assert not hasattr(Choisisseuse, "choisir")


class SiteAvecPhotos(FauxSite):
    def __call__(self, r: httpx.Request) -> httpx.Response:
        if r.url.path.startswith("/gestion/images/"):
            return httpx.Response(200, content=JPEG)
        if r.url.path.endswith("/fiche"):
            return httpx.Response(200, json={"fiche": {
                "langue": "fr", "titre": "Villa contemporaine avec vue sur le lac", "adresse": "1223 Cologny", "confidentiel": None,
                "prix": "CHF 9’500’000", "accroche": "Face au lac.", "description": ["Une villa."], "chiffres": [], "details": [["Référence", "FSP-1"]],
                "equipements": [], "reference": "FSP-1", "photos": ["/gestion/images/a.jpg", "/gestion/images/b.jpg"],
                "contact": {"nom": "Agent", "fonction": "Courtier", "email": "a@exemple.ch", "telephone": "", "site": ""}}})
        return super().__call__(r)


class ExpPdf(FauxExp):
    def __init__(self):
        super().__init__()
        self.deposes = []

    async def telecharger(self, media_id, maximum=0):
        return pdf_avec_images() if media_id.startswith("DOC") else JPEG

    async def televerser(self, octets, type_, nom):
        self.deposes.append((octets, type_, nom))
        return "M1"

    async def document(self, vers, nom, media_id="", lien="", legende=""):
        self.envois.append(("document", vers, nom, media_id, legende))

    async def image(self, vers, media_id="", lien="", legende=""):
        self.envois.append(("image", vers, media_id))


@pytest.fixture
def alix(tmp_path):
    url = f"sqlite:///{tmp_path}/fsp.db"
    site, exp = SiteAvecPhotos(), ExpPdf()
    personnes = Personnes(CONF, lire_gestionnaires('{"' + GREG + '": "greg@agence.ch"}'))
    medias = stockage.Medias(url)
    s = Services(Gestion(CONF.gestion, "cle-gestion", transport=httpx.MockTransport(site)), personnes, medias, stockage.Etats(url), exp,
                 FausseRedactrice(), CONF.gestion.noms_interdits, None, None, CONF.gestion.fiche, CONF.entreprise)
    return {f.__name__: f for f in outils(s)}, site, exp, medias


def test_les_photos_d_un_pdf_recu_deviennent_des_medias(alix):
    o, site, exp, medias = alix
    medias.noter(GREG, "document", "DOC1", "application/pdf", "plaquette.pdf")
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    # La photo en gris est une photo : trois sortent (relecture du 06.12.2026)
    assert "Les 3 photo(s) du PDF 1 (« plaquette.pdf ») sont sorties et envoyées dans la conversation, la couverture d'abord : média(s) 2 à 4." in r
    assert medias.lire(GREG, 3)["media_id"] == "pdf:DOC1#o2" and medias.lire(GREG, 3)["type"] == "image/jpeg"
    assert [e[0] for e in exp.envois] == ["image"] * 3 and len(exp.deposes) == 3
    assert "déjà envoyées" in run(o["photos_du_pdf"](1, Tour(GREG, "t2"))) and len(exp.deposes) == 3
    # Elles servent comme des photos reçues : ajoutées à une annonce, refaites depuis le PDF
    assert "2 photo(s) ajoutée(s)" in run(o["ajouter_photos"]("cologny-villa-lac", [2, 3], Tour(GREG, "t2")))


@avec_service
def test_la_fiche_d_une_annonce_du_site(alix):
    o, site, exp, _ = alix
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug="cologny-villa-lac", sans_prix=True))
    assert "Fiche PDF envoyée" in r and "anonyme, sans prix, français, 2 photo(s)" in r
    pdf, genre, nom = exp.deposes[0]
    assert pdf.startswith(b"%PDF") and genre == "application/pdf" and nom == "villa-contemporaine-avec-vue-sur-le-lac.pdf"
    assert b"Four Seasons" not in pdf  # ni marque ni référence dans l'anonyme
    assert exp.envois[-1][:4] == ("document", GREG, nom, "M1")
    site.annonces["cologny-villa-lac"]["reference"] = "FSP-1"
    run(o["fiche_pdf"]("marque", "en", Tour(GREG, "t1"), reference="fsp 1"))
    assert exp.deposes[1][2].endswith("-en.pdf")
    with pytest.raises(ValueError, match="aucun bien en ligne"):
        run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), reference="ZZZ"))


@avec_service
def test_la_fiche_d_un_bien_hors_du_site(alix):
    o, site, exp, medias = alix
    medias.noter(GREG, "image", "IMG1", "image/jpeg")
    with pytest.raises(ValueError, match="au moins une photo"):
        run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1")))
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[1], adresse="Vandœuvres", prix="CHF 4’000’000",
                           chiffres={"surface": 300, "chambres": 4}, notes="belle vue"))
    assert "1 photo(s)" in r and exp.deposes[-1][0].startswith(b"%PDF")
    assert exp.deposes[-1][2] == "villa-contemporaine-avec-vue-sur-le-lac.pdf"  # le titre rédigé


def test_sans_modele_de_fiche(tmp_path):
    url = f"sqlite:///{tmp_path}/x.db"
    s = Services(Gestion(CONF.gestion, "c", transport=httpx.MockTransport(FauxSite())),
                 Personnes(CONF, lire_gestionnaires('{"' + GREG + '": "greg@agence.ch"}')), stockage.Medias(url), stockage.Etats(url), FauxExp())
    o = {f.__name__: f for f in outils(s)}
    with pytest.raises(ValueError, match="modèle de fiche"):
        asyncio.run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug="cologny-villa-lac"))
