"""Le vocal de Greg du 06.12.2026 : une plaquette de plus de 20 Mo ne se lisait pas, deux photos seulement sortaient
d'un chalet qui en avait une trentaine, et Alix lui demandait les photos une par une. Il veut toujours toutes les photos
du PDF. Puis la relecture du même jour : un PDF reçu vient de n'importe qui (bombes, tables piégées).

Les plaquettes d'essai (tests/plaquettes.py) sont écrites à la main, dans chacun des formats qui faisaient perdre des
photos à l'ancienne extraction."""

import asyncio
import io
import re
import tempfile

import httpx
import plaquettes
import pytest
from PIL import Image

from noyau import stockage
from noyau.roles import Personnes, lire_gestionnaires
from packs.immobilier import annonces as module_annonces
from packs.immobilier import fiche as fiches
from packs.immobilier import photos_pdf
from packs.immobilier.annonces import CONSIGNES, PDF_MAX, Services, outils
from packs.immobilier.gestion import Gestion
from packs.immobilier.redaction import Choisisseuse
from test_lot7_2 import CONF, GREG, FausseRedactrice, Tour, run
from test_lot7_3 import ExpPdf, SiteAvecPhotos


class Modele:
    """Le modèle qui choisit l'ordre : `garde` (des numéros), ou toutes les photos montrées dans leur ordre."""

    def __init__(self, garde=None):
        self.messages, self.garde, self.demandes = self, garde, []

    async def create(self, **k):
        contenu = k["messages"][0]["content"]
        images = [c for c in contenu if c["type"] == "image"]
        self.demandes.append((len(images), max(len(c["source"]["data"]) for c in images)))
        ordre = self.garde or list(range(1, len(images) + 1))
        return type("R", (), {"content": [type("B", (), {"text": '{"ordre": %s}' % ordre})()]})()


class ExpPlaquette(ExpPdf):
    """Meta : le PDF reçu (DOC…) est `pdf` ; `panne_apres` : l'envoi d'une image échoue après ce nombre d'envois."""

    def __init__(self, pdf: bytes | dict, panne_apres: int | None = None):
        super().__init__()
        self.pdf, self.panne_apres, self.maximums, self.fichiers = pdf, panne_apres, [], {}

    def pdf_de(self, media_id):
        return self.pdf[media_id] if isinstance(self.pdf, dict) else self.pdf

    async def televerser(self, octets, type_, nom):
        self.deposes.append((octets, type_, nom))
        self.fichiers[f"M{len(self.deposes)}"] = octets
        return f"M{len(self.deposes)}"

    async def telecharger(self, media_id, maximum=0):
        self.maximums.append(maximum)
        await asyncio.sleep(0)
        if len(self.pdf_de(media_id)) > maximum:
            raise RuntimeError("média absent ou trop lourd")
        return self.pdf_de(media_id)

    async def image(self, vers, media_id="", lien="", legende=""):
        if self.panne_apres is not None and sum(1 for e in self.envois if e[0] == "image") >= self.panne_apres:
            raise RuntimeError("Meta 503")
        self.envois.append(("image", vers, media_id))


def monde(pdf: bytes | dict, modele=None, panne_apres=None, redactrice=None):
    url = f"sqlite:///{tempfile.mkdtemp()}/fsp.db"
    exp = ExpPlaquette(pdf, panne_apres)
    medias = stockage.Medias(url)
    s = Services(Gestion(CONF.gestion, "cle-gestion", transport=httpx.MockTransport(SiteAvecPhotos())),
                 Personnes(CONF, lire_gestionnaires('{"' + GREG + '": "greg@agence.ch"}')), medias, stockage.Etats(url), exp,
                 redactrice or FausseRedactrice(), CONF.gestion.noms_interdits, None,
                 Choisisseuse("cle", CONF.entreprise, client=modele or Modele()), CONF.gestion.fiche, CONF.entreprise)
    for source in (pdf if isinstance(pdf, dict) else {"DOC1": pdf}):
        medias.noter(GREG, "document", source, "application/pdf", "chalet.pdf" if source == "DOC1" else f"{source.lower()}.pdf")
    return s, {f.__name__: f for f in outils(s)}, exp, medias


def envoyees(exp) -> list[bytes]:
    """Les photos envoyées à Greg, dans l'ordre : les octets déposés chez Meta pour chaque image partie."""
    return [exp.fichiers[e[2]] for e in exp.envois if e[0] == "image"]


def rang(octets: bytes, n: int, base: int = 100, bruit: float = 0.05, taille=None) -> int:
    """Quelle photo de la plaquette (0, 1…), à son écart avec chacune."""
    im = Image.open(io.BytesIO(octets))
    ecarts = [plaquettes.ecart(im, plaquettes.photo(base + i, *(taille or im.size), bruit)) for i in range(n)]
    return min(range(n), key=ecarts.__getitem__)


def test_chaque_format_d_image_sort_avec_ses_couleurs():
    """Une photo par format, dans un flux d'objets et des formes imbriquées : toutes sortent en JPEG, et chacune est
    bien la photo d'origine (l'écart moyen reste celui d'une compression JPEG). Le masque doux n'est pas une photo."""
    pdf, origines = plaquettes.tous_les_formats()
    p = photos_pdf.Plaquette(pdf)
    assert len(p.inventaire.photos) == len(origines) and not p.inventaire.perdues and not p.inventaire.ecartees
    for (nom, origine), trouvee in zip(origines.items(), p.inventaire.photos, strict=True):
        octets = p.octets(trouvee.cle)
        im = Image.open(io.BytesIO(octets))
        assert im.format == "JPEG" and im.mode == "RGB" and im.size == origine.size, nom
        seuil = 40 if nom == "masque doux" else 6
        assert plaquettes.ecart(octets, origine) < seuil, nom
    coin = Image.open(io.BytesIO(p.octets(p.inventaire.photos[list(origines).index("masque doux")].cle))).getpixel((5, 5))
    assert min(coin) > 240  # le coin transparent, posé sur du blanc


def test_l_ancienne_extraction_en_perdait_et_le_choix_en_ecartait():
    """Les causes, une à une, sur une plaquette de 30 photos lourdes (plus de 3 Mo pour certaines) : toutes sortent,
    et le modèle les voit toutes, en vignettes, pour choisir la couverture et l'ordre."""
    pdf = plaquettes.plaquette_de_photos(30, objstm=True)
    modele = Modele(garde=[3, 1])
    _, o, exp, medias = monde(pdf, modele)
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    assert r.startswith("Les 30 photo(s) du PDF 1 (« chalet.pdf ») sont sorties et envoyées dans la conversation, la couverture "
                        "d'abord : média(s) 2 à 31.")
    assert "jamais une par une" in r and "Pas parties : 1 (petites images, logos ou icônes)." in r
    assert "Dis-lui en une phrase courte combien sont parties et ce qui n'est pas parti, avec sa cause" in r
    assert modele.demandes[0][0] == 30 and modele.demandes[0][1] < 200_000 * 4 // 3 + 4
    parties = [rang(x, 30) for x in envoyees(exp)]
    assert parties == [2, 0, 1, *range(3, 30)]  # la couverture et l'ordre du modèle, puis toutes les autres
    assert all(re.fullmatch(r"pdf:DOC1#o\d+", medias.lire(GREG, n)["media_id"]) for n in range(2, 32))
    assert len({medias.lire(GREG, n)["media_id"] for n in range(2, 32)}) == 30


def test_un_pdf_de_plus_de_vingt_mega_octets(monkeypatch):
    """Un PDF reçu se télécharge jusqu'à 100 Mo (un document WhatsApp) ; au-delà de ce que le modèle lit, il en lit une
    copie aux images réduites, qui garde ses pages et ses textes."""
    assert PDF_MAX == 100_000_000
    pdf = plaquettes.plaquette_de_photos(12, 1600, 1067, bruit=0.3, qualite=95)
    monkeypatch.setattr(module_annonces, "PDF_LU_MAX", len(pdf) // 4)

    class Lectrice(FausseRedactrice):
        lus = []

        async def lire_pdf(self, octets):
            self.lus.append(octets)
            return "Description\nUn chalet."

    lectrice = Lectrice()
    _, o, exp, _ = monde(pdf, redactrice=lectrice)
    assert "Un chalet." in run(o["lire_pdf"](1, Tour(GREG, "t1")))
    lu = lectrice.lus[0]
    assert exp.maximums == [PDF_MAX] and len(lu) <= len(pdf) // 4
    from pypdf import PdfReader

    assert len(PdfReader(io.BytesIO(lu)).pages) == len(PdfReader(io.BytesIO(pdf)).pages)
    # Et ses photos sortent du même téléchargement, en pleine taille
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t2")))
    assert "Les 12 photo(s)" in r and exp.maximums == [PDF_MAX]
    assert {Image.open(io.BytesIO(x)).size for x in envoyees(exp)} == {(1600, 1067)}


def test_un_envoi_interrompu_reprend_sans_doublon():
    """Meta refuse la 12e image : l'outil dit combien sont parties et ce qui reste ; rappelé, il envoie la suite, sans
    renvoyer les premières ni créer de nouveaux médias. Puis « déjà envoyées », sauf s'il les redemande."""
    pdf = plaquettes.plaquette_de_photos(30)
    s, o, exp, medias = monde(pdf, panne_apres=11)
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    assert r.startswith("11 photo(s) sur 30 sortie(s) du PDF 1") and "L'envoi s'est arrêté (WhatsApp refuse l'envoi) : 19 photo(s) restent" in r
    assert "Meta 503" not in r and "média(s) 2 à 12." in r  # une cause courte ; les médias de ce qui est vraiment parti
    exp.panne_apres = None
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t2")))
    assert r.startswith("Les 30 photo(s) du PDF 1") and "média(s) 2 à 31" in r
    parties = [rang(x, 30) for x in envoyees(exp)]
    assert sorted(parties) == list(range(30)) and len(set(parties)) == 30
    assert len(medias.derniers(GREG, 100)) == 31  # le PDF et ses 30 photos, une fois chacune
    assert "déjà envoyées" in run(o["photos_du_pdf"](1, Tour(GREG, "t3"))) and len(envoyees(exp)) == 30
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t4"), renvoyer=True))
    assert r.startswith("30 photo(s) sur 30 du PDF 1") and len(envoyees(exp)) == 60 and len(medias.derniers(GREG, 100)) == 31
    # Un renvoi interrompu dit ce qui est vraiment reparti, et la panne
    exp.panne_apres = 65
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t5"), renvoyer=True))
    assert r.startswith("5 photo(s) sur 30 du PDF 1 (« chalet.pdf ») renvoyée(s)") and len(envoyees(exp)) == 65
    assert "L'envoi s'est arrêté (WhatsApp refuse l'envoi) : 25 photo(s) n'ont pas été renvoyées" in r


def test_un_tour_coupe_en_plein_envoi_reprend_ou_il_en_etait():
    """Le conteneur s'arrête (le tour est annulé) au milieu des envois : au tour suivant, la suite part, sans doublon."""
    pdf = plaquettes.plaquette_de_photos(10)
    s, o, exp, _ = monde(pdf)
    vrai = exp.image

    async def coupe(vers, media_id="", lien="", legende=""):
        if sum(1 for e in exp.envois if e[0] == "image") == 4:
            raise asyncio.CancelledError
        await vrai(vers, media_id, lien, legende)

    exp.image = coupe
    with pytest.raises(asyncio.CancelledError):
        run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    exp.image = vrai
    assert "Les 10 photo(s)" in run(o["photos_du_pdf"](1, Tour(GREG, "t2")))
    parties = [rang(x, 10) for x in envoyees(exp)]
    assert sorted(parties) == list(range(10))


def test_un_pdf_traite_avant_la_correction_se_retraite():
    """Avant le 06.12.2026, deux photos sorties de ce PDF (« pdf:DOC1#0 ») : le PDF se retraite en entier, et une photo
    de l'ancienne extraction dit clairement qu'il faut ressortir les photos."""
    pdf = plaquettes.plaquette_de_photos(8)
    s, o, exp, medias = monde(pdf)
    for rang_ancien in (0, 1):
        medias.noter(GREG, "image", f"pdf:DOC1#{rang_ancien}", "image/jpeg", "chalet.pdf")
    assert "Les 8 photo(s)" in run(o["photos_du_pdf"](1, Tour(GREG, "t1"))) and len(envoyees(exp)) == 8
    # Le contexte ne mêle pas les anciennes (2 et 3), qui ne se reprennent plus, aux nouvelles (4 à 11)
    assert "1 (chalet.pdf), 4 à 11 (photos du PDF 1)." in run(module_annonces._contexte_annonces(s, GREG))
    with pytest.raises(ValueError, match="ancienne extraction"):
        run(o["ajouter_photos"]("cologny-villa-lac", [2], Tour(GREG, "t2")))
    assert "photo(s) ajoutée(s)" in run(o["ajouter_photos"]("cologny-villa-lac", [4, 5], Tour(GREG, "t2")))


def test_ce_qui_ne_sort_pas_est_compte_par_cause():
    """Une image d'un format inconnu (DeviceN à trois encres), une abîmée, un JPEG tronqué, une trop grande, une en
    double, un logo, un plan en noir et blanc : chacune comptée et dite ; les autres partent, jamais une demande de
    photos une par une. Un panorama et une photo en gris sont des photos."""
    import zlib

    p = plaquettes.Pdf()
    bonnes = [p.jpeg(plaquettes.jpeg(plaquettes.photo(100 + i, 480, 320)), 480, 320) for i in range(3)]
    double = p.jpeg(plaquettes.jpeg(plaquettes.photo(100, 480, 320)), 480, 320)
    inconnue = p.image("/Width 480 /Height 320 /ColorSpace [/DeviceN [/A /B /C] /DeviceRGB 0 0 R] /BitsPerComponent 8 "
                       "/Filter /FlateDecode", zlib.compress(bytes(480 * 320 * 3)))
    abimee = p.image("/Width 480 /Height 320 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", b"\xff\xd8pas un jpeg")
    entier = plaquettes.jpeg(plaquettes.photo(9, 800, 600, 0.3))
    tronque = p.jpeg(entier[:len(entier) // 2], 800, 600)
    geante = p.image("/Width 9000 /Height 9000 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode", zlib.compress(b"\0" * 1000))
    logo = p.jpeg(plaquettes.jpeg(plaquettes.photo(0, 120, 60)), 120, 60)
    plan = p.image("/Width 800 /Height 600 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode", b"\0" * 10)
    panorama = p.jpeg(plaquettes.jpeg(plaquettes.photo(7, 4000, 800)), 4000, 800)
    gris = p.image("/Width 800 /Height 600 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode",
                   zlib.compress(plaquettes.photo(8, 800, 600).convert("L").tobytes()))
    p.page([*bonnes, double, inconnue])
    p.page([abimee, tronque, geante, logo, plan, panorama, gris])
    _, o, exp, _ = monde(p.octets())
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    assert r.startswith("Les 5 photo(s) du PDF 1")
    pas_parties = re.search(r"Pas parties : ([^.]*)\.", r).group(1).split(" ; ")
    assert sorted(pas_parties) == sorted(["1 (format d'image illisible)", "1 (image trop grande)", "2 (image abîmée dans le PDF)",
                                          "1 (photos en double)", "1 (petites images, logos ou icônes)",
                                          "1 (images en noir et blanc, plans ou masques)"])
    assert "Dis-lui en une phrase courte combien sont parties et ce qui n'est pas parti, avec sa cause" in r
    tailles = sorted(Image.open(io.BytesIO(x)).size for x in envoyees(exp))
    assert tailles == [(480, 320)] * 3 + [(800, 600), (4000, 800)]
    # Le JPEG tronqué ne fait jamais tomber l'outil : sa cause, et les autres photos sortent
    pl = photos_pdf.Plaquette(p.octets())
    with pytest.raises(ValueError, match="^abimee$"):
        pl.octets(f"o{tronque}")


def test_un_pdf_sans_photo():
    p = plaquettes.Pdf()
    p.page([p.jpeg(plaquettes.jpeg(plaquettes.photo(0, 120, 60)), 120, 60)])
    _, o, exp, _ = monde(p.octets())
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    assert r.startswith("Aucune photo n'est sortie du PDF 1 (« chalet.pdf »). Il ne contient pas de photo.")
    assert "Ne lui demande jamais d'envoyer des photos une par une." in r and envoyees(exp) == []


def test_les_consignes_ne_demandent_jamais_les_photos_une_par_une():
    assert "photos_du_pdf les sort toutes et les lui envoie dans la conversation" in CONSIGNES
    assert "ni une par une" in CONSIGNES and "demande-les" not in CONSIGNES


def test_le_pdf_refait_porte_toutes_les_photos(monkeypatch):
    """Le PDF refait avec toutes ses photos : fiche_pdf avec les 30 médias sortis du PDF. Les
    30 sont dans la fiche (chacune réduite sous le poids d'une photo de fiche), dans l'ordre de l'envoi."""
    vues = []

    async def composer(fiche, photos, modele, version="marque", sans_prix=False, marque=""):
        vues.append(list(photos))
        pdf = fiches.Fiche(b"%PDF-1.7 fiche")
        pdf.photos = len(photos)
        return pdf

    monkeypatch.setattr(fiches, "composer", composer)
    monkeypatch.setattr(module_annonces, "POIDS_PHOTO_FICHE", 60_000)
    pdf = plaquettes.plaquette_de_photos(30, 640, 427, bruit=0.4, qualite=95)
    _, o, exp, _ = monde(pdf)
    run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t2"), medias=list(range(2, 32)), titre="Chalet à Verbier",
                           description="Un chalet face aux montagnes, avec son jardin et sa terrasse.", adresse="Verbier"))
    assert "30 photo(s), toutes celles reçues" in r and len(vues[0]) == 30
    assert max(map(len, vues[0])) <= 60_000 and [rang(x, 30, bruit=0.4, taille=(640, 427)) for x in vues[0]] == list(range(30))


def test_beaucoup_de_photos_tiennent_toutes_dans_la_fiche(monkeypatch):
    """40 photos de plaquette : chacune a sa part du poids de la fiche, et toutes y tiennent (06.12.2026 : 34 sur 40 avec
    1 Mo chacune pour 30 Mo)."""
    sources = [plaquettes.jpeg(plaquettes.photo(i, 900, 600, 0.5), 95) for i in range(40)]
    assert min(map(len, sources)) > 100_000
    monkeypatch.setattr(module_annonces, "POIDS_FICHE", 40 * 60_000)
    monkeypatch.setattr(module_annonces, "PART_PHOTO_MIN", 20_000)

    async def lire(s):
        return s

    photos, illisibles, lourdes, non_traitees = run(module_annonces.lire_photos(lire, sources))
    assert (len(photos), illisibles, lourdes, non_traitees) == (40, 0, 0, 0)
    assert max(map(len, photos)) <= 60_000 and sum(map(len, photos)) <= 40 * 60_000



def test_les_vignettes_et_le_reencodage_d_une_photo_lourde():
    """Une photo de 4000 pixels : le modèle n'en voit qu'une vignette de 512 pixels ; une photo trop lourde pour WhatsApp
    (plus de 4,8 Mo) se réencode en dessous."""
    p = plaquettes.Pdf()
    lourde = plaquettes.jpeg(plaquettes.photo(7, 4000, 2667, 0.6), 98)
    assert len(lourde) > photos_pdf.ENVOI_MAX
    p.page([p.jpeg(lourde, 4000, 2667)])
    pl = photos_pdf.Plaquette(p.octets())
    cle = pl.inventaire.photos[0].cle
    assert max(Image.open(io.BytesIO(pl.vignette(cle))).size) == 512
    envoi = pl.octets(cle)
    assert len(envoi) <= photos_pdf.ENVOI_MAX and Image.open(io.BytesIO(envoi)).size == (4000, 2667)


# La relecture du 06.12.2026 : des PDF reçus de n'importe qui

def _pdf_d_une_image(dico: str, flux: bytes) -> bytes:
    p = plaquettes.Pdf()
    p.page([p.image(dico, flux)])
    return p.octets()


def _j2k_geant(cote: int) -> bytes:
    """Un JPEG 2000 de 64 pixels dont l'en-tête (SIZ) annonce `cote` × `cote`."""
    import struct

    b = io.BytesIO()
    Image.new("RGB", (64, 64), (200, 100, 50)).save(b, "JPEG2000", no_jp2=True)
    d = bytearray(b.getvalue())
    i = d.index(b"\xff\x51")
    d[i + 6:i + 14] = struct.pack(">II", cote, cote)  # Xsiz, Ysiz
    d[i + 22:i + 30] = struct.pack(">II", cote, cote)  # XTsiz, YTsiz : une seule tuile
    return bytes(d)


def _jpeg_geant(cote: int) -> bytes:
    """Un JPEG de 64 pixels dont l'en-tête (SOF) annonce `cote` × `cote` ; ses données s'arrêtent bien avant."""
    import struct

    d = bytearray(plaquettes.jpeg(plaquettes.photo(1, 64, 64)))
    i = d.index(b"\xff\xc0")
    d[i + 5:i + 9] = struct.pack(">HH", cote, cote)
    return bytes(d)


def _memoire_ok(recu, mo: int) -> bool:
    """La mémoire de pointe que le processus à part a dite (0 si inconnue) reste sous `mo` Mo."""
    return 0 < recu.memoire < mo * 1_000_000


def test_les_bombes_ne_passent_pas_et_ne_font_rien_tomber():
    """Trois PDF piégés, traités dans le processus à part : une image indexée 2 bits de 80 mégapixels déclarés (quelques
    dizaines de Ko compressés), un JPEG 2000 et un JPEG dont l'en-tête annonce des dizaines de milliers de pixels pour un
    PDF qui en déclare 1000. Aucun ne se décode en entier ; chacun a sa cause ; la mémoire du processus reste petite."""
    import zlib

    indexee = _pdf_d_une_image("/Width 20000 /Height 4000 /BitsPerComponent 2 /Filter /FlateDecode "
                               "/ColorSpace [/Indexed /DeviceRGB 3 <102030102030102030102030>]",
                               zlib.compress(b"\x1b" * 20_000_000, 9) + b"\0" * 130_000)
    assert len(indexee) < 200_000
    recu = photos_pdf.PdfRecu(indexee)
    assert run(recu.alleger(10**9)).startswith(b"%PDF") and _memoire_ok(recu, 250)
    assert run(recu.inventorier(80)).perdues == {"trop_grande": 1}
    assert photos_pdf.alleger(indexee, 10**9).startswith(b"%PDF")  # dans ce processus aussi : rien n'est décodé

    for flux, filtre in ((_j2k_geant(9000), "/JPXDecode"), (_jpeg_geant(60000), "/DCTDecode")):
        pdf = _pdf_d_une_image(f"/Width 1000 /Height 1000 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter {filtre}", flux)
        recu = photos_pdf.PdfRecu(pdf)
        cles = [t.cle for t in run(recu.inventorier(80)).photos]
        assert len(cles) == 1 and run(recu.vignettes(cles)) == {cles[0]: "trop_grande"}
        assert run(recu.photos(cles)) == {cles[0]: "trop_grande"} and _memoire_ok(recu, 250), (filtre, recu.memoire)
        with pytest.raises(ValueError, match="^trop_grande$"):
            photos_pdf.Plaquette(pdf).octets(cles[0])
    # Un JPEG de 20 000 pixels de côté se décode au huitième, jamais en entier : la mémoire reste petite
    recu = photos_pdf.PdfRecu(_pdf_d_une_image("/Width 1000 /Height 1000 /ColorSpace /DeviceRGB /BitsPerComponent 8 "
                                               "/Filter /DCTDecode", _jpeg_geant(20000)))
    cles = [t.cle for t in run(recu.inventorier(80)).photos]
    run(recu.vignettes(cles))
    assert _memoire_ok(recu, 250), recu.memoire
    # Par l'outil : aucune photo, la cause dite
    _, o, exp, _ = monde(_pdf_d_une_image("/Width 1000 /Height 1000 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /JPXDecode",
                                          _j2k_geant(9000)))
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    assert r.startswith("Aucune photo n'est sortie du PDF 1") and "Pas parties : 1 (image trop grande)." in r and envoyees(exp) == []


def test_une_table_de_references_piegee_ne_lit_l_image_qu_une_fois():
    """200 000 entrées de la table qui désignent la même image lourde : la copie allégée la réduit une fois, en un
    instant (avant : la même image décodée pour chaque entrée)."""
    import time
    import zlib

    pdf = _pdf_d_une_image("/Width 5000 /Height 2000 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode",
                           zlib.compress(b"\x80" * 30_000_000, 9) + b"\0" * 130_000)
    xr = pdf.rindex(b"\nxref\n") + 1
    tr = pdf.index(b"trailer", xr)
    lignes = pdf[xr:tr].split(b"\n")
    n = int(lignes[1].split()[1])
    debut = int(next(x for x in lignes[2:2 + n] if x.endswith(b" n ") and int(x.split()[0]) > 0 and
                     b"/Image" in pdf[int(x.split()[0]):int(x.split()[0]) + 200]).split()[0])
    k = 200_000
    corps = b"\n".join(lignes[2:2 + n]) + b"\n" + b"".join(b"%010d 00000 n \n" % debut for _ in range(k))
    trailer = re.sub(rb"/Size \d+", b"/Size %d" % (n + k), pdf[tr:pdf.index(b"startxref", tr)])
    piege = pdf[:xr] + b"xref\n0 %d\n" % (n + k) + corps + trailer + b"startxref\n%d\n%%%%EOF\n" % xr
    t = time.monotonic()
    assert len(photos_pdf.alleger(piege, 10**9)) < 200_000
    assert time.monotonic() - t < 20


def test_un_plantage_du_processus_ne_perd_que_l_image_en_cours(monkeypatch):
    """Le processus à part tombe (mémoire dépassée, DELAI sans nouvelle) sur la photo o2 : elle compte comme trop grande,
    un nouveau passage sort les suivantes, sans refaire o1. Arrêté par l'échéance de la tâche, il ne charge pas l'image en
    cours : elle et les suivantes comptent comme « temps », sans nouveau passage."""
    passages = []

    async def passage(demande, fin, par_image):
        passages.append(list(demande["cles"]))
        if len(passages) == 1:
            return photos_pdf.Passage(photos_pdf.Bilan(causes={"o1": None}), None, "o2", -9)
        return photos_pdf.Passage(photos_pdf.Bilan(fin={}, causes={c: None for c in demande["cles"]}), code=0)

    monkeypatch.setattr(photos_pdf, "_passage", passage)
    b = run(photos_pdf._travail({"tache": "photos"}, ["o1", "o2", "o3", "o4"]))
    assert passages == [["o1", "o2", "o3", "o4"], ["o3", "o4"]]
    assert b.causes == {"o1": None, "o2": "trop_grande", "o3": None, "o4": None}

    passages.clear()

    async def echeance(demande, fin, par_image):
        passages.append(list(demande["cles"]))
        return photos_pdf.Passage(photos_pdf.Bilan(causes={"o1": None}), None, "o2", -9, echeance=True)

    monkeypatch.setattr(photos_pdf, "_passage", echeance)
    b = run(photos_pdf._travail({"tache": "photos"}, ["o1", "o2", "o3", "o4"]))
    assert passages == [["o1", "o2", "o3", "o4"]]
    assert b.causes == {"o1": None, "o2": "temps", "o3": "temps", "o4": "temps"}


def _processus_suivis(monkeypatch, arreter: int = 1) -> list:
    """Les vrais processus à part lancés, dans l'ordre ; les `arreter` premiers sont figés (SIGSTOP) dès leur lancement :
    ils ne disent plus rien, comme un processus bloqué sur une image."""
    import os
    import signal

    lances, vrai = [], asyncio.create_subprocess_exec

    async def lancer(*a, **k):
        p = await vrai(*a, **k)
        if len(lances) < arreter:
            os.kill(p.pid, signal.SIGSTOP)
        lances.append(p)
        return p

    monkeypatch.setattr(asyncio, "create_subprocess_exec", lancer)
    return lances


def _disparu(pid: int) -> bool:
    import os

    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    return False


def test_un_processus_bloque_est_tue_et_les_photos_sortent(monkeypatch):
    """Le vrai processus à part, figé : au-delà de DELAI sans nouvelle, il est tué (SIGKILL, dans le finally de _passage)
    et ne reste pas ; aucune photo n'est chargée de la faute (il n'en avait commencé aucune), un nouveau passage les sort
    toutes."""
    import signal

    monkeypatch.setattr(photos_pdf, "DELAI", 3)
    recu = photos_pdf.PdfRecu(plaquettes.plaquette_de_photos(4))
    cles = [t.cle for t in run(recu.inventorier(80)).photos]
    lances = _processus_suivis(monkeypatch)
    assert run(recu.photos(cles)) == {c: None for c in cles}
    assert len(lances) == 2 and lances[0].returncode == -signal.SIGKILL and _disparu(lances[0].pid)
    assert lances[1].returncode == 0


def test_l_echeance_de_la_tache_arrete_le_processus_sans_charger_l_image(monkeypatch):
    """Le vrai processus à part, figé, et l'échéance de la tâche qui tombe avant DELAI : il est tué, les photos comptent
    comme « temps » (aucune comme trop grande), sans nouveau passage. Puis, sans échéance si courte, elles sortent."""
    import signal

    recu = photos_pdf.PdfRecu(plaquettes.plaquette_de_photos(3))
    cles = [t.cle for t in run(recu.inventorier(80)).photos]
    monkeypatch.setattr(photos_pdf, "ECHEANCE", 2)
    lances = _processus_suivis(monkeypatch)
    assert run(recu.photos(cles)) == {c: "temps" for c in cles}
    assert len(lances) == 1 and lances[0].returncode == -signal.SIGKILL and _disparu(lances[0].pid)
    monkeypatch.setattr(photos_pdf, "ECHEANCE", 240)
    assert run(recu.photos(cles)) == {c: None for c in cles}


def test_le_temps_ecoule_laisse_les_photos_pour_l_appel_suivant(monkeypatch):
    """L'échéance tombe avant que les photos ne sortent (le processus le dit lui-même, ou l'agent l'arrête) : rien n'est
    compté comme perdu, l'outil dit que l'envoi s'est arrêté, et l'appel suivant les envoie toutes, une fois chacune."""
    _, o, exp, medias = monde(plaquettes.plaquette_de_photos(5))
    monkeypatch.setattr(photos_pdf, "ECHEANCE", 1.5)
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    assert r.startswith("Aucune des 5 photo(s) du PDF 1 (« chalet.pdf ») n'est encore partie. L'envoi s'est arrêté (le PDF "
                        "est long à traiter) : rappelle photos_du_pdf avec ce PDF pour les envoyer.")
    assert "Pas parties : 1 (petites images, logos ou icônes)." in r and envoyees(exp) == []  # le logo de la plaquette
    monkeypatch.setattr(photos_pdf, "ECHEANCE", 240)
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t2")))
    assert r.startswith("Les 5 photo(s) du PDF 1") and "Pas parties : 1 (petites images, logos ou icônes)." in r
    assert sorted(rang(x, 5) for x in envoyees(exp)) == list(range(5))


def test_le_processus_a_part_recoit_sa_memoire_et_rien_d_autre(monkeypatch):
    """MEGGA_PDF_MEMOIRE passe au processus à part (sa limite suit celle de l'agent), et aucune autre variable que celles
    qu'il lui faut. La copie allégée garde MARGE_ECRITURE pour s'écrire avant l'échéance."""
    monkeypatch.setenv("CLE_SECRETE", "x")
    env = photos_pdf._environnement()
    assert env["MEGGA_PDF_MEMOIRE"] == str(photos_pdf.MEMOIRE_MAX)
    assert set(env) <= {"PATH", "HOME", "LANG", "TZ", "MEGGA_PDF_MEMOIRE"}
    assert photos_pdf.ECHEANCE_ALLEGER + photos_pdf.MARGE_ECRITURE <= photos_pdf.ECHEANCE


def test_deux_pdf_dans_le_meme_tour():
    """Deux PDF reçus ensemble, leurs outils lancés en même temps : chacun sort toutes ses photos, et les deux se lisent."""
    a, b = plaquettes.plaquette_de_photos(4), plaquettes.plaquette_de_photos(6, bruit=0.2)

    class Lectrice(FausseRedactrice):
        async def lire_pdf(self, octets):
            await asyncio.sleep(0)
            return f"Description\n{len(octets)} octets."

    _, o, exp, _ = monde({"DOC1": a, "DOC2": b}, redactrice=Lectrice())

    async def ensemble():
        return await asyncio.gather(o["photos_du_pdf"](1, Tour(GREG, "t1")), o["photos_du_pdf"](2, Tour(GREG, "t1")),
                                    o["lire_pdf"](1, Tour(GREG, "t1")), o["lire_pdf"](2, Tour(GREG, "t1")))

    r1, r2, l1, l2 = run(ensemble())
    assert r1.startswith("Les 4 photo(s) du PDF 1") and r2.startswith("Les 6 photo(s) du PDF 2") and len(envoyees(exp)) == 10
    assert f"{len(a)} octets." in l1 and f"{len(b)} octets." in l2


def test_le_pdf_reste_dans_le_contexte_apres_ses_photos():
    """30 photos sorties d'un PDF ne font pas sortir le PDF de la liste des médias reçus : elles se disent ensemble."""
    s, o, exp, _ = monde(plaquettes.plaquette_de_photos(30))
    run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    contexte = run(module_annonces._contexte_annonces(s, GREG))
    assert "1 (chalet.pdf)" in contexte and "2 à 31 (photos du PDF 1)" in contexte


def _jpeg_progressif_geant(cote: int) -> bytes:
    """Un JPEG gris progressif de 64 pixels dont l'en-tête (SOF2) annonce `cote` × `cote` : libjpeg réserverait tous ses
    coefficients (2 octets par pixel) avant de lire la moindre donnée."""
    import struct

    b = io.BytesIO()
    Image.new("L", (64, 64), 128).save(b, "JPEG", progressive=True)
    d = bytearray(b.getvalue())
    i = d.index(b"\xff\xc2")
    d[i + 5:i + 9] = struct.pack(">HH", cote, cote)
    return bytes(d)


def _decodages_dans_l_agent(monkeypatch) -> list:
    """Les images décodées dans le processus de l'agent (ImageFile.load), notées à partir de maintenant."""
    from PIL import ImageFile

    decodees, vrai = [], ImageFile.ImageFile.load
    monkeypatch.setattr(ImageFile.ImageFile, "load", lambda im: decodees.append(im.size) or vrai(im))
    return decodees


def test_une_photo_recue_dont_le_decodage_serait_trop_grand_ne_se_decode_pas_ici(monkeypatch):
    """Relecture du 06.12.2026 : un JPEG gris progressif de 16 000 pixels de côté (1 Mo) montait l'agent à 620 Mo, même
    réduit. Son coût se lit dans son en-tête : ni vignette, ni réduction dans l'agent (rien n'y est décodé), ni passage dans
    le processus à part (plus de la moitié de sa mémoire) ; une fiche le compte comme illisible."""
    bombe = _jpeg_progressif_geant(16000)
    assert photos_pdf.cout_photo(bombe, photos_pdf.VIGNETTE) >= 2 * 16000 * 16000
    decodees, travaux = _decodages_dans_l_agent(monkeypatch), []
    vrai_travail = photos_pdf._travail

    async def travail(demande, *a, **k):
        travaux.append(demande["tache"])
        return await vrai_travail(demande, *a, **k)

    monkeypatch.setattr(photos_pdf, "_travail", travail)
    assert run(photos_pdf.photo_recue(bombe, 100_000, 2400)) is None and run(photos_pdf.vignettes_recues([bombe])) == [None]

    async def lire(x):
        return x

    bonne = plaquettes.jpeg(plaquettes.photo(1, 800, 600))
    assert run(module_annonces.lire_photos(lire, [bombe, bonne]))[1] == 1
    assert decodees == [] and travaux == []  # la bonne photo, légère, part telle quelle
    # Un JPEG progressif ordinaire compte ses coefficients : plus cher qu'un JPEG ordinaire de même taille
    b = io.BytesIO()
    plaquettes.photo(2, 1600, 1200).save(b, "JPEG", progressive=True)
    ordinaire = plaquettes.jpeg(plaquettes.photo(2, 1600, 1200))
    assert photos_pdf.cout_photo(b.getvalue(), 2400) > photos_pdf.cout_photo(ordinaire, 2400) == 1600 * 1200 * 4


def test_une_photo_recue_trop_grande_pour_l_agent_passe_par_le_processus_a_part(monkeypatch):
    """Une photo dont le décodage dépasse DECODAGE_MAX (ici abaissé) se réduit dans le processus à part : rien n'est décodé
    dans l'agent, et elle sort en JPEG sous le poids demandé, vignette comprise."""
    monkeypatch.setattr(photos_pdf, "DECODAGE_MAX", 1_000_000)
    decodees = _decodages_dans_l_agent(monkeypatch)
    lourde = plaquettes.jpeg(plaquettes.photo(3, 1600, 1200, 0.5), 95)
    assert len(lourde) > 150_000
    petite = run(photos_pdf.photo_recue(lourde, 150_000, 2400))
    (v,) = run(photos_pdf.vignettes_recues([lourde]))
    assert decodees == []
    assert len(petite) <= 150_000 and Image.open(io.BytesIO(petite)).format == "JPEG"
    assert max(Image.open(io.BytesIO(v)).size) == photos_pdf.VIGNETTE


def test_une_photo_recue_trop_grande_ne_se_decode_pas():
    """Un PNG dont l'en-tête annonce 400 mégapixels : ni vignette, ni réduction, et une fiche le compte comme illisible."""
    import struct
    import zlib

    b = io.BytesIO()
    Image.new("RGB", (64, 64), (10, 20, 30)).save(b, "PNG")
    d = bytearray(b.getvalue())
    d[16:24] = struct.pack(">II", 20000, 20000)
    d[29:33] = struct.pack(">I", zlib.crc32(bytes(d[12:29])))
    png = bytes(d) + b"\0" * 1_000_000
    assert photos_pdf.cout_photo(png, 2400) is None
    assert run(photos_pdf.photo_recue(png, 100_000, 2400)) is None and run(photos_pdf.vignettes_recues([png])) == [None]

    async def lire(x):
        return x

    assert run(module_annonces.lire_photos(lire, [png, plaquettes.jpeg(plaquettes.photo(1, 800, 600))]))[1] == 1


def test_un_pdf_de_quatre_vingt_dix_mega_octets(monkeypatch):
    """Un vrai passage de bout en bout : un PDF de plus de 90 Mo (30 photos et deux images en pixels bruts de 45 Mo) se
    lit dans sa copie allégée (sous 20 Mo) et sort ses 32 photos ; le processus à part reste sous 400 Mo de mémoire."""
    p = plaquettes.Pdf()
    objets = [p.jpeg(plaquettes.jpeg(plaquettes.photo(100 + i, 1200, 800, 0.05), 85), 1200, 800) for i in range(30)]
    degrade = Image.linear_gradient("L").resize((5000, 3000))
    for brute in (degrade.convert("RGB").tobytes(), degrade.transpose(Image.Transpose.FLIP_TOP_BOTTOM).convert("RGB").tobytes()):
        objets.append(p.image("/Width 5000 /Height 3000 /ColorSpace /DeviceRGB /BitsPerComponent 8", brute))
    del brute
    for k in range(0, len(objets), 2):
        p.page(objets[k:k + 2])
    pdf = p.octets()
    assert 90_000_000 < len(pdf) < 100_000_000
    recus = []
    vrai = photos_pdf.PdfRecu

    class Suivi(vrai):
        def __init__(self, octets=None):
            super().__init__(octets)
            recus.append(self)

    monkeypatch.setattr(photos_pdf, "PdfRecu", Suivi)

    class Lectrice(FausseRedactrice):
        lu = 0

        async def lire_pdf(self, octets):
            Lectrice.lu = len(octets)
            return "Description\nUn chalet."

    _, o, exp, _ = monde(pdf, redactrice=Lectrice())
    del pdf
    assert "Un chalet." in run(o["lire_pdf"](1, Tour(GREG, "t1")))
    assert 0 < Lectrice.lu <= module_annonces.PDF_LU_MAX and _memoire_ok(recus[0], 400)
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t2")))
    assert r.startswith("Les 32 photo(s) du PDF 1") and len(envoyees(exp)) == 32 and len(recus) == 1
    assert _memoire_ok(recus[0], 400) and max(len(x) for x in envoyees(exp)) <= photos_pdf.ENVOI_MAX


def test_une_photo_coupee_apres_son_envoi_ne_repart_pas():
    """Le tour coupé juste après l'envoi d'une photo, avant que son média soit noté : au tour suivant, elle ne repart pas,
    son média est noté une fois, et les autres partent."""
    s, o, exp, medias = monde(plaquettes.plaquette_de_photos(6))
    vrai, notes = medias.noter, []

    def noter(*a, **k):
        if a[1] == "image":
            notes.append(a[2])
            if len(notes) == 3:
                raise asyncio.CancelledError  # le tour coupé après l'envoi de la 3e photo
        return vrai(*a, **k)

    medias.noter = noter
    with pytest.raises(asyncio.CancelledError):
        run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    assert len(envoyees(exp)) == 3
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t2")))
    assert r.startswith("Les 6 photo(s) du PDF 1") and "média(s) 2 à 7." in r
    assert sorted(rang(x, 6) for x in envoyees(exp)) == list(range(6))
    assert len({medias.lire(GREG, n)["media_id"] for n in range(2, 8)}) == 6 and medias.lire(GREG, 8) is None


def test_demander_deux_photos_ne_sort_que_ces_deux(monkeypatch):
    """Après un redémarrage (le PDF n'est plus sur le disque), ranger deux photos d'un PDF ne sort que ces deux-là, d'un
    seul passage, pas les 12 du PDF."""
    s, o, exp, _ = monde(plaquettes.plaquette_de_photos(12))
    run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    demandes, vrai = [], photos_pdf.PdfRecu.photos

    async def photos(self, cles):
        demandes.append(list(cles))
        return await vrai(self, cles)

    monkeypatch.setattr(photos_pdf.PdfRecu, "photos", photos)
    o = {f.__name__: f for f in outils(s)}  # l'agent redémarré
    assert "2 photo(s) ajoutée(s)" in run(o["ajouter_photos"]("cologny-villa-lac", [4, 5], Tour(GREG, "t2")))
    assert len(demandes[0]) == 2 and all(len(d) <= 2 for d in demandes)


def test_une_annonce_prend_toutes_les_photos_d_un_pdf():
    """Le bilan propose preparer_annonce avec tous les médias sortis d'un PDF : jusqu'à 80, comme le site en garde."""
    _, o, _, _ = monde(plaquettes.plaquette_de_photos(2))
    with pytest.raises(ValueError, match="numéro de média inconnu"):
        run(o["preparer_annonce"](Tour(GREG, "t1"), medias=list(range(100, 180))))
    with pytest.raises(ValueError, match="^80 photos au plus"):
        run(o["preparer_annonce"](Tour(GREG, "t1"), medias=list(range(100, 181))))


def test_deux_courtiers_ne_se_chassent_pas_leurs_pdf(tmp_path, monkeypatch):
    """Deux courtiers, chacun ses PDF : celui de l'un ne se retélécharge pas parce que l'autre en a reçu deux. Les dossiers
    oubliés (un agent arrêté net) s'effacent après ORPHELINS secondes ; les récents restent."""
    import os
    import time

    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    vieux, recent = tmp_path / "megga-pdf-vieux", tmp_path / "megga-pdf-recent"
    vieux.mkdir()
    recent.mkdir()
    os.utime(vieux, (time.time() - photos_pdf.ORPHELINS - 60,) * 2)
    autre = "41790000002"
    pdfs = {"DOC1": plaquettes.plaquette_de_photos(2), "DOC2": plaquettes.plaquette_de_photos(3),
            "DOC3": plaquettes.plaquette_de_photos(4)}
    url = f"sqlite:///{tempfile.mkdtemp()}/fsp.db"
    exp, medias = ExpPlaquette(pdfs), stockage.Medias(url)
    s = Services(Gestion(CONF.gestion, "cle-gestion", transport=httpx.MockTransport(SiteAvecPhotos())),
                 Personnes(CONF, lire_gestionnaires('{"' + GREG + '": "greg@agence.ch", "' + autre + '": "autre@agence.ch"}')),
                 medias, stockage.Etats(url), exp, FausseRedactrice(), CONF.gestion.noms_interdits, None,
                 Choisisseuse("cle", CONF.entreprise, client=Modele()), CONF.gestion.fiche, CONF.entreprise)
    medias.noter(GREG, "document", "DOC1", "application/pdf", "chalet.pdf")
    medias.noter(autre, "document", "DOC2", "application/pdf", "villa.pdf")
    medias.noter(autre, "document", "DOC3", "application/pdf", "attique.pdf")
    o = {f.__name__: f for f in outils(s)}
    run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    run(o["photos_du_pdf"](1, Tour(autre, "t2")))
    run(o["photos_du_pdf"](2, Tour(autre, "t3")))
    assert len(exp.maximums) == 3
    assert run(o["photos_du_pdf"](1, Tour(GREG, "t4"), renvoyer=True)).startswith("2 photo(s) sur 2 du PDF 1")
    assert len(exp.maximums) == 3  # le PDF de Greg est encore sur le disque
    assert not vieux.exists() and recent.exists()


def test_une_photo_gardee_telle_quelle_perd_ses_metadonnees():
    """Un JPEG du PDF qui part tel quel (sans réencodage) perd son EXIF (le lieu de la prise de vue), son XMP, ses
    commentaires et ce qui suit sa fin ; ses pixels et son profil de couleurs ne changent pas."""
    from PIL import ImageCms

    im = plaquettes.photo(5, 640, 427)
    exif = Image.Exif()
    exif[0x010E] = "Chemin des Lacs 12, 46.2044N 6.1432E"
    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    b = io.BytesIO()
    im.save(b, "JPEG", quality=90, exif=exif.tobytes(), icc_profile=icc, comment=b"Proprietaire : M. Dupont")
    d = b.getvalue()
    xmp = b"http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>46.2044N</x:xmpmeta>"
    origine = d[:2] + b"\xff\xe1" + (len(xmp) + 2).to_bytes(2, "big") + xmp + d[2:] + b"FIN 46.2044N"
    p = plaquettes.Pdf()
    p.page([p.jpeg(origine, 640, 427)])
    pl = photos_pdf.Plaquette(p.octets())
    sortie = pl.octets(pl.inventaire.photos[0].cle)
    assert b"46.2044N" not in sortie and b"Dupont" not in sortie and sortie.endswith(b"\xff\xd9")
    lue = Image.open(io.BytesIO(sortie))
    assert not lue.getexif() and lue.info.get("icc_profile") == icc
    assert lue.tobytes() == Image.open(io.BytesIO(d)).tobytes()  # pas réencodée


def test_une_memoire_refusee_est_une_image_trop_grande(monkeypatch):
    """Sous la mémoire plafonnée du processus à part, une allocation refusée (MemoryError, ou « out of memory » d'un
    décodeur) dit « image trop grande », jamais « image abîmée »."""
    from PIL import ImageFile

    assert photos_pdf._cause(MemoryError()) == "trop_grande"
    assert photos_pdf._cause(OSError("decoder error -9: out of memory")) == "trop_grande"
    assert photos_pdf._cause(OSError("image file is truncated")) == "abimee"
    p = plaquettes.Pdf()
    p.page([p.jpeg(plaquettes.jpeg(plaquettes.photo(6, 640, 427)), 640, 427)])
    pl = photos_pdf.Plaquette(p.octets())
    cle = pl.inventaire.photos[0].cle

    def plus_de_memoire(self, *a, **k):
        raise MemoryError

    monkeypatch.setattr(ImageFile.ImageFile, "load", plus_de_memoire)
    with pytest.raises(ValueError, match="^trop_grande$"):
        pl.octets(cle)
    with pytest.raises(ValueError, match="^trop_grande$"):
        pl.vignette(cle)


# La troisième relecture du 06.12.2026

def _jpeg_avec_metadonnees() -> tuple[bytes, bytes]:
    """(un JPEG avec EXIF, commentaire et miniature JFIF, qui finit par sa fin FFD9 ; le même sans rien de tout ça)."""
    im = plaquettes.photo(8, 640, 427)
    exif = Image.Exif()
    exif[0x010E] = "46.2044N"
    b = io.BytesIO()
    im.save(b, "JPEG", quality=90, exif=exif.tobytes(), comment=b"Dupont")
    d = b.getvalue()
    i = d.index(b"\xff\xe0")
    longueur = int.from_bytes(d[i + 2:i + 4], "big")
    jfif = d[i + 4:i + 16] + bytes([2, 2]) + bytes(2 * 2 * 3)  # une miniature de 2 × 2 pixels
    d = d[:i] + b"\xff\xe0" + (len(jfif) + 2).to_bytes(2, "big") + jfif + d[i + 2 + longueur:]
    assert d.endswith(b"\xff\xd9")
    return d, b.getvalue()


def test_les_metadonnees_partent_aussi_d_un_jpeg_qui_finit_net():
    """Un JPEG qui finit par sa fin (FFD9), sans rien après, partait tel quel avec son EXIF ; la miniature JFIF part
    aussi. Un octet en trop entre deux segments : le JPEG ne se lit pas jusqu'au bout, il se réencode (rien ne passe
    sans être compris)."""
    d, _ = _jpeg_avec_metadonnees()
    propre = photos_pdf._sans_metadonnees(d)
    assert propre is not None and b"46.2044N" not in propre and b"Dupont" not in propre
    jfif = propre[propre.index(b"\xff\xe0"):]
    assert jfif[2:4] == b"\x00\x10" and jfif[16:18] == b"\x00\x00"  # 0 × 0 : plus de miniature
    assert Image.open(io.BytesIO(propre)).tobytes() == Image.open(io.BytesIO(d)).tobytes()
    i = d.index(b"\xff\xdb")
    abime = d[:i] + b"\x00" + d[i:]
    assert photos_pdf._sans_metadonnees(abime) is None
    p = plaquettes.Pdf()
    p.page([p.jpeg(abime, 640, 427)])
    pl = photos_pdf.Plaquette(p.octets())
    sortie = pl.octets(pl.inventaire.photos[0].cle)
    assert b"46.2044N" not in sortie and b"Dupont" not in sortie and sortie != abime
    assert b"Dupont" not in pl.vignette(pl.inventaire.photos[0].cle)  # réencodée : sans le commentaire lu


def test_un_pdf_encore_en_cache_n_est_pas_un_orphelin(tmp_path, monkeypatch):
    """Un PDF lu il y a plus d'ORPHELINS secondes, encore en cache : un nouveau PDF reçu n'efface pas son dossier. Et si
    un nettoyage extérieur l'a effacé, il se retélécharge."""
    import os
    import time

    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    p = plaquettes.Pdf()
    p.page([p.jpeg(plaquettes.jpeg(plaquettes.photo(6, 640, 427)), 640, 427)])
    a = photos_pdf.PdfRecu(p.octets())
    cle = run(a.inventorier(80)).photos[0].cle
    vieux = time.time() - photos_pdf.ORPHELINS - 60
    os.utime(a.dossier, (vieux, vieux))
    photos_pdf.PdfRecu(p.octets())
    assert a.present and run(a.photos([cle])) == {cle: None}

    s, o, exp, _ = monde(plaquettes.plaquette_de_photos(2))
    run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    assert len(exp.maximums) == 1
    for d in tmp_path.glob("megga-pdf-*"):
        (d / "recu.pdf").unlink(missing_ok=True)
    assert run(o["photos_du_pdf"](1, Tour(GREG, "t2"), renvoyer=True)).startswith("2 photo(s) sur 2 du PDF 1")
    assert len(exp.maximums) == 2


def test_deux_pdf_traites_ensemble_gardent_chacun_leur_etat():
    """Deux PDF du même courtier traités en même temps, la lecture de l'état ralentie : aucun n'efface l'état de l'autre
    (une clé par PDF). Puis six PDF : l'état du premier reste, ses photos ne repartent pas."""
    import time

    pdfs = {f"DOC{i}": plaquettes.plaquette_de_photos(2 + i % 2) for i in range(1, 7)}
    s, o, exp, medias = monde(pdfs)
    vraie = s.etats.lire

    def lente(*a):
        time.sleep(0.3)
        return vraie(*a)

    s.etats.lire = lente

    async def ensemble():
        return await asyncio.gather(o["photos_du_pdf"](1, Tour(GREG, "t1")), o["photos_du_pdf"](2, Tour(GREG, "t2")))

    run(ensemble())
    assert len(envoyees(exp)) == 3 + 2
    for n, attendu in ((1, 3), (2, 2)):
        assert run(o["photos_du_pdf"](n, Tour(GREG, "t3"))).startswith(f"Les {attendu} photo(s) de ce PDF lui sont déjà")
    for n in range(3, 7):
        run(o["photos_du_pdf"](n, Tour(GREG, f"u{n}")))
    avant = len(envoyees(exp))
    assert run(o["photos_du_pdf"](1, Tour(GREG, "t4"))).startswith("Les 3 photo(s) de ce PDF lui sont déjà")
    assert len(envoyees(exp)) == avant


def test_l_attente_d_un_autre_pdf_n_est_pas_du_temps_de_travail(monkeypatch):
    """Le tour pris par un autre PDF au-delà d'ATTENTE_MAX : « occupé », jamais « trop de temps » ; et l'attente ne mange
    pas l'échéance du travail."""
    monkeypatch.setattr(photos_pdf, "ATTENTE_MAX", 0.3)
    p = plaquettes.Pdf()
    p.page([p.jpeg(plaquettes.jpeg(plaquettes.photo(6, 640, 427)), 640, 427)])
    recu = photos_pdf.PdfRecu(p.octets())
    cle = run(recu.inventorier(80)).photos[0].cle

    async def pendant_un_autre():
        verrou = photos_pdf._verrou()
        await verrou.acquire()
        try:
            with pytest.raises(ValueError) as e:
                await recu.inventorier(80)
            return str(e.value), await recu.photos([cle])
        finally:
            verrou.release()

    message, causes = run(pendant_un_autre())
    assert message == photos_pdf.OCCUPE and causes == {cle: "occupe"}
    monkeypatch.setattr(photos_pdf, "ATTENTE_MAX", 30)
    monkeypatch.setattr(photos_pdf, "ECHEANCE", 4)

    async def apres_une_attente():
        verrou = photos_pdf._verrou()
        await verrou.acquire()
        asyncio.get_running_loop().call_later(5, verrou.release)
        return await recu.photos([cle])

    assert run(apres_une_attente()) == {cle: None}


def test_un_renvoi_qui_echoue_ne_fausse_pas_le_compte(monkeypatch):
    """Une photo déjà partie qui ne ressort pas au renvoi reste comptée comme partie : le bilan suivant ne dit jamais plus
    de photos parties que le PDF n'en a."""
    s, o, exp, _ = monde(plaquettes.plaquette_de_photos(4))
    run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    vrai = photos_pdf.PdfRecu.photos

    async def une_abimee(self, cles):
        causes = await vrai(self, cles)
        return {**causes, cles[0]: "abimee"}

    monkeypatch.setattr(photos_pdf.PdfRecu, "photos", une_abimee)
    r = run(o["photos_du_pdf"](1, Tour(GREG, "t2"), renvoyer=True))
    assert r.startswith("3 photo(s) sur 4 du PDF 1")
    monkeypatch.setattr(photos_pdf.PdfRecu, "photos", vrai)
    assert run(o["photos_du_pdf"](1, Tour(GREG, "t3"))).startswith("Les 4 photo(s) de ce PDF lui sont déjà envoyées")


def test_une_photo_sans_vignette_garde_son_rang(monkeypatch):
    """La vignette de la première photo du PDF pas faite à temps : elle part juste après la couverture choisie, à son rang
    dans le PDF, et pas en dernier."""
    s, o, exp, _ = monde(plaquettes.plaquette_de_photos(4), modele=Modele(garde=[3, 2, 1]))
    vraies = photos_pdf.PdfRecu.vignettes
    premiere = []

    async def vignettes(self, cles):
        v = await vraies(self, cles)
        premiere.append(cles[0])
        return {**v, cles[0]: "temps"}

    monkeypatch.setattr(photos_pdf.PdfRecu, "vignettes", vignettes)
    run(o["photos_du_pdf"](1, Tour(GREG, "t1")))
    ordre = [rang(x, 4) for x in envoyees(exp)]
    assert ordre == [3, 0, 2, 1]


def test_une_image_seize_bits_n_est_pas_abimee():
    """Une image en gris sur 16 bits (I;16B, octets de poids fort d'abord) se convertit, au lieu d'être dite abîmée."""
    im = Image.new("I;16B", (8, 8))
    im.putpixel((0, 0), 65535)
    rgb = photos_pdf._en_rgb(im)
    assert rgb.mode == "RGB" and rgb.getpixel((0, 0)) == (255, 255, 255)


@pytest.mark.skipif(not __import__("sys").platform.startswith("linux"), reason="/proc/self/oom_score_adj : Linux seulement")
def test_le_processus_a_part_est_le_premier_vise_par_le_manque_de_memoire():
    import subprocess
    import sys

    code = ("import packs.immobilier.photos_pdf as p; p._limiter(); print(open('/proc/self/oom_score_adj').read())")
    sortie = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True).stdout
    assert sortie.strip() == "1000"


def test_un_pdf_de_plus_de_trente_mega_octets_se_range_allege(monkeypatch):
    """Le site range 30 Mo par document : un PDF reçu plus lourd y part dans sa copie aux images réduites, et l'outil le
    dit ; trop lourd même allégé, l'outil le dit avec son poids."""
    p = plaquettes.Pdf()
    p.page([p.jpeg(plaquettes.jpeg(plaquettes.photo(20 + i, 2400, 1600, 0.5), 97), 2400, 1600) for i in range(3)])
    pdf = p.octets()
    monkeypatch.setattr(module_annonces, "DOCUMENT_SITE_MAX", len(pdf) // 2)
    _, o, _, _ = monde(pdf)
    r = run(o["ajouter_document"]("cologny-villa-lac", 1, "Plaquette", "Brochure", Tour(GREG, "t1")))
    assert "c'est sa copie aux images réduites qui y est" in r
    monkeypatch.setattr(module_annonces, "DOCUMENT_SITE_MAX", 1000)
    _, o, _, _ = monde(pdf)
    with pytest.raises(ValueError, match="au-delà des 0 Mo que le site range, et même aux images réduites"):
        run(o["ajouter_document"]("cologny-villa-lac", 1, "Plaquette", "Brochure", Tour(GREG, "t1")))


def _jpeg_sequentiel_multi(cote: int, composantes: int = 3) -> bytes:
    """Un JPEG séquentiel (pas progressif), une composante par balayage, d'une couleur unie : libjpeg garde tous ses
    coefficients en mémoire, comme pour un progressif (1 Go mesuré dans l'agent pour 12 000 pixels de côté)."""
    import struct

    def seg(m, d):
        return b"\xff" + bytes([m]) + struct.pack(">H", len(d) + 2) + d

    o = b"\xff\xd8" + seg(0xDB, b"\x00" + b"\x01" * 64)
    o += seg(0xC0, b"\x08" + struct.pack(">HH", cote, cote) + bytes([composantes])
             + b"".join(bytes([i + 1, 0x11, 0]) for i in range(composantes)))
    o += seg(0xC4, b"\x00" + bytes([1] + [0] * 15) + b"\x00") + seg(0xC4, b"\x10" + bytes([1] + [0] * 15) + b"\x00")
    blocs = ((cote + 7) // 8) ** 2
    donnees = b"\x00" * (blocs * 2 // 8) + (b"\x3f" if blocs * 2 % 8 else b"")
    for i in range(composantes):
        o += seg(0xDA, b"\x01" + bytes([i + 1, 0x00]) + b"\x00\x3f\x00") + donnees
    return o + b"\xff\xd9"


def _jpeg_aux_balayages(cote: int, n: int) -> bytes:
    """Un JPEG progressif dont le dernier balayage est répété `n` fois : libjpeg relit chacun (27 secondes de processeur
    mesurées dans l'agent pour 2000 pixels de côté et 20 000 balayages, 300 Ko)."""
    b = io.BytesIO()
    Image.new("RGB", (cote, cote), (120, 130, 140)).save(b, "JPEG", quality=5, progressive=True)
    o = b.getvalue()
    a, z = [(d, f) for m, d, f in photos_pdf._segments(o) if m == 0xDA][-1]
    return o[:z] + o[a:z] * n + o[z:]


def test_les_jpeg_aux_balayages_pieges_ne_se_decodent_pas_dans_l_agent(monkeypatch):
    """Les deux JPEG de la relecture de sécurité : refusés d'après leurs seuls marqueurs, sans rien décoder dans l'agent
    ni lancer le processus à part, en moins d'une seconde chacun."""
    import time

    v_seq, v_scans = _jpeg_sequentiel_multi(12000), _jpeg_aux_balayages(2000, 20000)
    assert photos_pdf._balayages(v_seq) == 3 and photos_pdf._balayages(v_scans) > photos_pdf.BALAYAGES_MAX
    decodees, travaux = _decodages_dans_l_agent(monkeypatch), []
    vrai_travail = photos_pdf._travail

    async def travail(demande, *a, **k):
        travaux.append(demande["tache"])
        return await vrai_travail(demande, *a, **k)

    monkeypatch.setattr(photos_pdf, "_travail", travail)
    for piege in (v_seq, v_scans):
        debut = time.monotonic()
        assert photos_pdf.cout_photo(piege, 2400) in (None,) or photos_pdf.cout_photo(piege, 2400) > photos_pdf.DECODAGE_A_PART_MAX
        assert run(photos_pdf.photo_recue(piege, 150_000, 2400)) is None
        assert run(photos_pdf.vignettes_recues([piege])) == [None]
        assert time.monotonic() - debut < 1
    assert decodees == [] and travaux == []


def test_un_decodage_trop_long_est_coupe_a_l_echeance(monkeypatch):
    """Sans le filet des balayages (relevé ici), le JPEG aux 20 000 balayages part au processus à part : il y est coupé à
    l'échéance, sans rien décoder dans l'agent, et la photo compte comme illisible."""
    import time

    monkeypatch.setattr(photos_pdf, "BALAYAGES_MAX", 10**6)
    monkeypatch.setattr(photos_pdf, "DECODAGE_A_PART_MAX", 10**10)
    monkeypatch.setattr(photos_pdf, "ECHEANCE", 3)
    decodees = _decodages_dans_l_agent(monkeypatch)
    debut = time.monotonic()
    assert run(photos_pdf.photo_recue(_jpeg_aux_balayages(2000, 20000), 150_000, 2400)) is None
    assert time.monotonic() - debut < 8 and decodees == []


def test_un_pdf_se_telecharge_sur_le_disque_au_fil_de_l_eau(tmp_path):
    """Un média reçu s'écrit sur le disque au fil du téléchargement ; au-delà du maximum, annoncé ou reçu, rien ne reste."""
    from noyau.whatsapp import Expediteur, SansWhatsApp

    contenu = {"M1": b"%PDF-" + b"x" * 5000, "M2": b"%PDF-" + b"y" * 5000}

    def meta(r: httpx.Request) -> httpx.Response:
        if r.url.host == "fichiers.exemple":
            return httpx.Response(200, content=contenu[r.url.path.strip("/")])
        media = r.url.path.rsplit("/", 1)[-1]
        taille = len(contenu[media]) if media == "M1" else 0  # M2 : taille non annoncée
        return httpx.Response(200, json={"url": f"https://fichiers.exemple/{media}", "file_size": taille})

    exp = Expediteur("jeton", "1", "v21.0", client=httpx.AsyncClient(transport=httpx.MockTransport(meta)))
    assert run(exp.telecharger_vers("M1", tmp_path / "a.pdf", 10_000)) == 5005 and (tmp_path / "a.pdf").read_bytes() == contenu["M1"]
    for media in ("M1", "M2"):
        with pytest.raises(RuntimeError, match="trop lourd"):
            run(exp.telecharger_vers(media, tmp_path / "b.pdf", 1000))
        assert not (tmp_path / "b.pdf").exists()
    with pytest.raises(RuntimeError):
        run(SansWhatsApp().telecharger_vers("M1", tmp_path / "c.pdf"))


def test_un_pdf_recu_ne_passe_pas_en_memoire_quand_le_telechargement_va_sur_le_disque():
    """Avec telecharger_vers, le PDF reçu va droit sur le disque : telecharger n'est pas appelé, et ses photos sortent."""

    class ExpDisque(ExpPlaquette):
        async def telecharger(self, media_id, maximum=0):
            raise AssertionError("le PDF entier en mémoire")

        async def telecharger_vers(self, media_id, chemin, maximum=0):
            self.maximums.append(maximum)
            chemin.write_bytes(self.pdf_de(media_id))
            return len(self.pdf_de(media_id))

    pdf = plaquettes.plaquette_de_photos(3)
    s, o, _, _ = monde(pdf)
    s.exp.__class__ = ExpDisque
    assert run(o["photos_du_pdf"](1, Tour(GREG, "t1"))).startswith("Les 3 photo(s) du PDF 1")
    assert s.exp.maximums == [PDF_MAX]


def test_le_processus_a_part_ne_rend_jamais_le_texte_d_une_bibliotheque(tmp_path):
    """Une erreur imprévue dans le processus à part (ici une valeur illisible) : une cause fixe, jamais le texte de
    l'exception, qui pourrait porter des morceaux du PDF."""
    p = plaquettes.Pdf()
    p.page([p.jpeg(plaquettes.jpeg(plaquettes.photo(6, 640, 427)), 640, 427)])
    (tmp_path / "recu.pdf").write_bytes(p.octets())
    with pytest.raises(ValueError) as e:
        run(photos_pdf._travail({"tache": "inventaire", "dossier": str(tmp_path), "photos_max": "<consigne cachée>"}))
    assert str(e.value) == photos_pdf.ABIME
