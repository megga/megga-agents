"""La fiche composée par Typst (16.12.2026) : la carte des pages et ses règles (un texte hors de la page refuse la fiche,
une page évitable la laisse partir et se note), les photos préparées avant la composition (réduites, sans métadonnées),
le retour à pdfme par MEGGA_FICHE_MOTEUR."""

import asyncio
import io
import os

import pytest
from PIL import Image

from packs.immobilier import fiche as fiches
from test_fiche_pdfme_10_12 import FICHE, PHOTOS, composer
from test_lot7_3 import JPEG, avec_service

UTILE = 716.29


def carte(*pages):
    """Une carte : (genre, hauteur, ecart_avant) par page, la couverture d'abord."""
    return {"hauteur_utile": UTILE, "carte": [{"page": 1, "genre": "couverture", "hauteur": None, "blocs": []}]
            + [{"page": i + 2, "genre": g, "hauteur": h, "ecart_avant": e, "blocs": []} for i, (g, h, e) in enumerate(pages)]}


def test_une_page_presque_vide_dont_le_contenu_tenait_sur_la_page_d_avant_est_relevee():
    # 600 + 22,4 + 80 = 702,4 : tenait dans 716,29 ; la page 3 n'a que 11 %.
    constats = fiches.pages_evitables(carte(("texte", 600, None), ("texte", 80, 22.4), ("photos", None, None)))
    assert constats == ["la page 3 n'est remplie qu'à 11\u202f% alors que son contenu tenait sur la page 2 (remplie à 84\u202f%)"]
    # Au dixième de point près (les hauteurs de la carte sont arrondies) : 716,29 - 22,4 - 80 = 613,89 ne tenait pas sûrement.
    assert fiches.pages_evitables(carte(("texte", 613.89, None), ("texte", 80, 22.4))) == []


def test_une_page_presque_vide_qui_ne_tenait_pas_passe():
    # Bellevue sans défaut : 611,4 + 22,4 + 83,6 = 717,4, plus que la hauteur utile.
    assert fiches.pages_evitables(carte(("texte", 611.4, None), ("texte", 83.6, 22.4))) == []
    # La suite d'un bloc coupé (ecart_avant nul) ne tenait pas sur la page d'avant.
    assert fiches.pages_evitables(carte(("texte", 300, None), ("texte", 50, None))) == []
    # Remplie à 15 % ou plus : la règle ne la regarde pas.
    assert fiches.pages_evitables(carte(("texte", 500, None), ("texte", 0.15 * UTILE, 10))) == []
    # Une page de photos entre deux : la page de texte d'après n'a pas de page de texte avant elle.
    assert fiches.pages_evitables(carte(("texte", 100, None), ("photos", None, None), ("texte", 50, 10))) == []


def test_sans_carte_la_regle_ne_dit_rien():
    """pdfme ne rend pas de carte : le contrôle d'avant s'applique seul."""
    assert fiches.pages_evitables({"photos": 3}) == []
    assert fiches.pages_evitables({"carte": "n'importe quoi", "hauteur_utile": UTILE}) == []
    assert fiches.pages_evitables({"carte": [{"genre": "texte", "hauteur": "x"}], "hauteur_utile": True}) == []


def service(photos, fiche=FICHE, version="marque"):
    """Le service lancé directement, avec Typst (MEGGA_FICHE_MOTEUR retirée) : le PDF et son bilan, sans contrôle."""
    import base64
    import json
    import subprocess

    demande = {"modele": "four-seasons-properties", "fiche": fiche, "photos": [base64.b64encode(p).decode() for p in photos],
               "version": version, "sans_prix": False, "marque": "Four Seasons Properties"}
    env = {k: v for k, v in os.environ.items() if k != "MEGGA_FICHE_MOTEUR"}
    r = subprocess.run(["node", str(fiches.SERVICE)], input=json.dumps(demande).encode(), capture_output=True, check=True, env=env)
    return r.stdout, fiches.bilan_du_service(r.stderr)


@avec_service
def test_une_page_evitable_laisse_partir_la_fiche_et_se_note():
    """Décision de Julien du 16.12.2026 : la fiche part, le défaut est rendu à l'agent pour le journal (noter_defauts)."""
    pdf, bilan = service(PHOTOS[:1])
    assert fiches.controler(pdf, bilan) == []
    defauts = fiches.controler(pdf, {**bilan, **carte(("texte", 600, None), ("texte", 80, 22.4))})
    assert defauts == ["la page 3 n'est remplie qu'à 11\u202f% alors que son contenu tenait sur la page 2 (remplie à 84\u202f%)"]
    # Un avertissement du moteur (une mise en page qui ne converge pas) se note de même.
    assert fiches.controler(pdf, {**bilan, "avertissements": ["layout did not converge within 5 attempts"]}) == [
        "avertissement du moteur : layout did not converge within 5 attempts"]


@avec_service
def test_un_texte_sorti_du_bas_de_la_page_refuse_la_fiche():
    pdf, bilan = service(PHOTOS[:1])
    with pytest.raises(fiches.FicheRefusee, match="le texte de la page 2 sort du bas de la page"):
        fiches.controler(pdf, {**bilan, **carte(("texte", UTILE + 3, None))})
    # Au demi-point près : une dernière ligne posée tout en bas n'est pas « sortie ».
    assert fiches.controler(pdf, {**bilan, **carte(("texte", UTILE + 0.4, None))}) == []


def test_les_defauts_vont_au_journal_de_l_agent_sous_fiche_defaut():
    from types import SimpleNamespace

    from noyau.stockage import Journal
    from packs.immobilier.annonces import noter_defauts

    notes = []
    conv = SimpleNamespace(noter_journal=lambda genre, quantite=1, detail="": notes.append((genre, detail)))
    pdf = fiches.Fiche(b"%PDF")
    pdf.defauts = ["la page 3 n'est remplie qu'à 11\u202f% alors que son contenu tenait sur la page 2 (remplie à 84\u202f%)"]
    noter_defauts(SimpleNamespace(conversations=conv), pdf, "villa-cologny")
    assert notes == [("fiche_defaut", "villa-cologny : " + pdf.defauts[0])]
    noter_defauts(SimpleNamespace(conversations=conv), fiches.Fiche(b"%PDF"), "villa-cologny")  # sans défaut, rien
    noter_defauts(SimpleNamespace(conversations=None), pdf, "villa-cologny")  # sans conversations, rien non plus
    assert len(notes) == 1 and "fiche_defaut" in Journal.ALERTES


@avec_service
def test_trois_details_tres_longs_restent_dans_la_page():
    """Les trois derniers détails ne vont ensemble que s'ils tiennent sur une page : trois détails de 1 300 puis de 2 200
    caractères descendaient sous le bas de la page (relecture du 16.12.2026), et le contrôle du texte les laissait partir."""
    pdfium = pytest.importorskip("pypdfium2")
    for n in (1300, 2200):
        fiche = {**FICHE, "details": [[f"Détail {k}", ("mot " * (n // 4)).strip()] for k in range(3)]}
        pdf, bilan = service(PHOTOS[:1], fiche)
        assert fiches.controler(pdf, bilan) == []
        doc = pdfium.PdfDocument(pdf)
        for i in range(1, len(doc)):
            tp = doc[i].get_textpage()
            boites = [tp.get_charbox(k) for k in range(tp.count_chars()) if tp.get_text_range(k, 1).strip()]
            # Rien sous les pieds de page (à 30 points du bas), rien au-delà de la marge droite (42 points).
            assert all(b[1] >= 29 and b[2] <= 595.28 - 42 + 0.5 for b in boites), (n, i + 1)


@avec_service
def test_un_mot_sans_coupure_reste_dans_la_marge():
    """Des lettres collées, plus larges que la ligne : coupées où la ligne s'arrête (pdfme le faisait), sans une lettre de
    trop dans la marge. 200 « W », le plus long mot qu'une fiche accepte (MOT_MAX), passent plusieurs fois la largeur d'une ligne."""
    pdfium = pytest.importorskip("pypdfium2")
    pdf, bilan = service([], {**FICHE, "description": ["W" * 200 + " fin."], "details": [["Lien", "W" * 200]]})
    fiches.controler(pdf, bilan)
    doc = pdfium.PdfDocument(pdf)
    for i in range(1, len(doc)):
        tp = doc[i].get_textpage()
        assert all(tp.get_charbox(k)[2] <= 595.28 - 42 + 0.5 for k in range(tp.count_chars()) if tp.get_text_range(k, 1).strip())



@avec_service
def test_la_carte_du_service_est_lue_et_la_fiche_longue_passe():
    """La fiche longue d'Anières, composée par le service : une carte, des pages de texte, aucune page évitable."""
    pdf, bilan = service(PHOTOS[:2])
    assert bilan["moteur"] == "typst" and bilan["hauteur_utile"] == UTILE
    genres = [p["genre"] for p in bilan["carte"]]
    assert genres[0] == "couverture" and genres.count("texte") >= 3 and genres[-1] == "photos"
    assert fiches.pages_evitables(bilan) == []
    fiches.controler(pdf, bilan)


def jpeg(l=800, h=600, **options) -> bytes:
    b = io.BytesIO()
    Image.new("RGB", (l, h), (120, 140, 160)).save(b, "JPEG", **options)
    return b.getvalue()


def preparer(photos):
    return asyncio.run(fiches.preparer_photos(photos))


def taille(o: bytes) -> tuple[int, int]:
    with Image.open(io.BytesIO(o)) as im:
        im.load()
        return im.size


def test_un_jpeg_ordinaire_part_tel_quel_sans_ses_metadonnees():
    exif = Image.Exif()
    exif[0x013B] = "Agence X"  # Artist
    exif[0x8298] = "(c) Agence X"  # Copyright
    exif.get_ifd(0x8825).update({1: "N", 2: (46.0, 12.0, 30.0), 3: "E", 4: (6.0, 9.0, 0.0)})  # le lieu
    avec = jpeg(exif=exif.tobytes(), comment=b"Agence X")
    assert b"Agence X" in avec
    [sortie] = preparer([avec])
    assert b"Agence X" not in sortie and b"Exif" not in sortie and taille(sortie) == (800, 600)
    sans = jpeg()
    assert preparer([sans]) == [fiches_photos()._sans_metadonnees(sans)]


def fiches_photos():
    from packs.immobilier import photos_pdf

    return photos_pdf


def png(l=40, h=30, mode="RGBA", **options) -> bytes:
    b = io.BytesIO()
    Image.new(mode, (l, h), 300 if mode.startswith("I") else (10, 120, 200, 128)[:len(mode)]).save(b, "PNG", **options)
    return b.getvalue()


def png16_rvba(l, h) -> bytes:
    """Un PNG RVBA en 16 bits par canal (Pillow n'en écrit pas) : l'en-tête et des données nulles, compressées."""
    import struct
    import zlib

    def morceau(genre, donnees):
        return struct.pack(">I", len(donnees)) + genre + donnees + struct.pack(">I", zlib.crc32(genre + donnees))

    lignes = b"".join(b"\0" + bytes(8 * l) for _ in range(h))
    return (b"\x89PNG\r\n\x1a\n" + morceau(b"IHDR", struct.pack(">IIBBBBB", l, h, 16, 6, 0, 0, 0))
            + morceau(b"IDAT", zlib.compress(lignes)) + morceau(b"IEND", b""))


def test_un_png_est_toujours_reencode_en_jpeg_dans_le_processus_a_part():
    """Typst garde un PNG décodé dans sa profondeur (8 octets par pixel en RVBA 16 bits : 80 PNG de 1200 × 1200 montaient
    le service à 1,13 Go), et pdfme tournait jusqu'au délai sur un PNG coupé : tout PNG part en JPEG RVB, même petit."""
    for o in (png(), png16_rvba(60, 40), png(50, 50, "L"), png(50, 50, "P")):
        [b] = preparer([o])
        assert b[:3] == b"\xff\xd8\xff" and fiches._entete(b)[5] == 3 and taille(b) == taille(o)


def png_coupe() -> bytes:
    """Un PNG de 2400 × 1600 aux données coupées après 200 octets, qui garde sa fin (IEND) : pdfme tournait sur lui
    jusqu'au délai de l'agent, processeur à plein et verrou tenu (relecture du 16.12.2026)."""
    entier = io.BytesIO()
    Image.effect_noise((2400, 1600), 40).convert("RGB").save(entier, "PNG")
    o = entier.getvalue()
    import struct
    import zlib

    k = o.find(b"IDAT")
    donnees = o[k + 4:k + 4 + 200]
    idat = struct.pack(">I", len(donnees)) + b"IDAT" + donnees + struct.pack(">I", zlib.crc32(b"IDAT" + donnees))
    return o[:k - 4] + idat + o[o.rfind(b"IEND") - 4:]


@avec_service
def test_un_png_coupe_en_arabe_est_illisible_et_la_fiche_part_vite(monkeypatch):
    """Une fiche qui imprime de l'arabe part à pdfme. Le PNG coupé ne lui arrive plus : le processus à part ne le décode pas,
    il compte comme illisible, et la fiche part en quelques secondes avec la photo bonne."""
    import time

    coupe = png_coupe()
    assert coupe.endswith(b"IEND\xaeB`\x82") and preparer([coupe]) == [b""]
    debut = time.monotonic()
    pdf = composer(photos=[coupe, PHOTOS[0]], version="anonyme", fiche={**FICHE, "equipements": ["Piscine", "مسبح"]})
    assert time.monotonic() - debut < 30 and pdf.photos == 1 and pdf.non_traitees == 0


def test_un_jpeg_a_codage_arithmetique_est_reduit_dans_le_processus_a_part():
    """pdf-lib le recopiait tel quel ; Typst le sauterait : réencodé, hors de l'agent (règle du 06.12.2026)."""
    a = JPEG
    assert fiches._jpeg_a_reecrire(a)
    [b] = preparer([a])
    assert b != a and b[:3] == b"\xff\xd8\xff" and not fiches._jpeg_a_reecrire(b) and taille(b) == (1, 1)


def test_une_photo_tournee_par_son_exif_est_redressee_et_perd_son_exif():
    exif = Image.Exif()
    exif[0x0112] = 6  # tournée de 90°
    exif[0x013B] = "Agence X"
    [b] = preparer([jpeg(300, 200, exif=exif.tobytes())])
    assert taille(b) == (200, 300) and b"Agence X" not in b and b"Exif" not in b


def test_une_photo_trop_grande_est_reduite_au_cote_de_la_fiche():
    [b] = preparer([jpeg(6000, 100)])
    assert taille(b) == (fiches.COTE_FICHE, 40)


def test_une_tres_grande_photo_se_reduit_sans_passer_par_le_seuil_de_pillow(monkeypatch):
    """Une image unie de 11 000 pixels de côté (moins de 1 Mo) dépasse le seuil d'Image.open : lue par le lecteur du JPEG
    seul, elle se réduit dans le processus à part au lieu de disparaître. Un PNG au-delà de PIXELS_MAX reste refusé."""
    seuil = Image.MAX_IMAGE_PIXELS
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 1000)
    sorties = preparer([jpeg(3000, 100), jpeg(800, 600)])
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", seuil)
    assert [taille(b) for b in sorties] == [(fiches.COTE_FICHE, 80), (800, 600)]
    from packs.immobilier import photos_pdf

    monkeypatch.setattr(photos_pdf, "PIXELS_MAX", 1000)
    b = io.BytesIO()
    Image.new("RGB", (100, 100), (1, 2, 3)).save(b, "PNG")
    assert preparer([b.getvalue()]) == [b""]


def test_des_photos_trop_nombreuses_se_reduisent_ensemble(monkeypatch):
    """Toutes ensemble, au-delà de OCTETS_FICHE : réduites au même grand côté, le plus grand qui les fait tenir (de 16 en
    16 pixels), jamais sous COTE_MIN."""
    monkeypatch.setattr(fiches, "OCTETS_FICHE", 3 * 1504 * 1128 * (3 + fiches.SURCOUT_PIXEL))
    sorties = preparer([jpeg(1600, 1200)] * 3)
    assert [taille(b) for b in sorties] == [(1504, 1128)] * 3
    # Qui ne tient qu'à COTE_MIN : réduite à COTE_MIN, jamais en dessous.
    monkeypatch.setattr(fiches, "OCTETS_FICHE", fiches.COTE_MIN * (fiches.COTE_MIN * 3 // 4) * (3 + fiches.SURCOUT_PIXEL))
    assert taille(preparer([jpeg(1600, 1200)])[0]) == (fiches.COTE_MIN, fiches.COTE_MIN * 3 // 4)


def test_le_budget_compte_les_canaux_decodes_lus_dans_les_entetes():
    """Un JPEG en gris part tel quel avec un canal ; un JPEG CMJN, un PNG (même gris, même de 16 bits) arrivent au service en
    JPEG RVB réencodé : trois canaux, à la taille de leur grand côté."""
    gris, cmjn = io.BytesIO(), io.BytesIO()
    Image.new("L", (800, 600), 90).save(gris, "JPEG")
    Image.new("CMYK", (800, 600), (0, 50, 90, 10)).save(cmjn, "JPEG")
    eg, ec, ep = fiches._entete(gris.getvalue()), fiches._entete(cmjn.getvalue()), fiches._entete(png16_rvba(1600, 1200))
    assert eg[4] and eg[5] == 1 and fiches._octets(eg, 2400) == 800 * 600 * (1 + fiches.SURCOUT_PIXEL)
    assert not ec[4] and fiches._octets(ec, 2400) == 800 * 600 * (3 + fiches.SURCOUT_PIXEL)
    assert not ep[4] and fiches._octets(ep, 1200) == 1200 * 900 * (3 + fiches.SURCOUT_PIXEL)
    [b] = preparer([cmjn.getvalue()])
    assert fiches._entete(b)[4:] == (True, 3)


def test_quatre_vingts_photos_tiennent_dans_le_budget_quel_que_soit_leur_format():
    """Le pire de ce qu'une fiche porte (PHOTOS_FICHE, 80) : 80 photos carrées de COTE_MIN tiennent dans OCTETS_FICHE.
    Le grand côté choisi pour 80 PNG RVBA 16 bits de 1200 × 1200 (85 Ko chacun) ou 80 JPEG de 1200 × 1200 tient le budget."""
    from packs.immobilier.annonces import PHOTOS_FICHE

    assert PHOTOS_FICHE * fiches.COTE_MIN ** 2 * (3 + fiches.SURCOUT_PIXEL) <= fiches.OCTETS_FICHE
    for o in (png16_rvba(1200, 1200), jpeg(1200, 1200)):
        e = fiches._entete(o)
        cote = next(c for c in range(fiches.COTE_FICHE, fiches.COTE_MIN, -fiches.PAS_COTE)
                    if PHOTOS_FICHE * fiches._octets(e, c) <= fiches.OCTETS_FICHE)
        assert fiches.COTE_MIN < cote < 1200 and PHOTOS_FICHE * fiches._octets(e, cote) <= fiches.OCTETS_FICHE


def test_au_dela_du_budget_au_plus_petit_cote_les_dernieres_sont_laissees_de_cote(monkeypatch):
    """Aucun appelant n'envoie plus de PHOTOS_FICHE photos ; au-delà du budget même à COTE_MIN, les dernières sont
    laissées de côté et comptées (Preparees.lourdes), jamais composées au-delà."""
    monkeypatch.setattr(fiches, "OCTETS_FICHE", 2 * 800 * 600 * (3 + fiches.SURCOUT_PIXEL))
    sorties = preparer([jpeg(800, 600)] * 3)
    assert [len(b) > 0 for b in sorties] == [True, True, False] and sorties.lourdes == 1 and sorties.non_traitees == 0


def test_une_photo_illisible_devient_vide_et_le_service_la_saute():
    assert preparer([b"pas une image", b"\xff\xd8\xff\xc9\x00\x04ab\xff\xd9", b""]) == [b"", b"", b""]


@avec_service
def test_une_photo_avec_auteur_et_lieu_ne_laisse_aucune_trace_dans_la_fiche_anonyme():
    exif = Image.Exif()
    exif[0x013B] = "Agence X"
    exif[0x8298] = "(c) Agence X"
    exif.get_ifd(0x8825).update({1: "N", 2: (46.0, 12.0, 30.0), 3: "E", 4: (6.0, 9.0, 0.0)})
    photo = jpeg(exif=exif.tobytes(), comment=b"Agence X")
    pdf = composer(photos=[photo, PHOTOS[0]], version="anonyme")
    assert pdf.photos == 2 and b"Agence X" not in pdf and b"Exif" not in pdf


@avec_service
def test_une_photo_que_typst_ne_decode_pas_est_sautee():
    """Un PNG aux données abîmées, au CRC faux, un JPEG à la table de Huffman abîmée ou en 12 bits : Typst arrêtait toute
    la fiche ; la photo est sautée, comme pdf-lib la sautait, et les autres sont posées."""
    b = io.BytesIO()
    Image.new("RGB", (60, 40), (10, 200, 30)).save(b, "PNG")
    abimee = bytearray(b.getvalue())
    k = abimee.find(b"IDAT")
    abimee[k + 8:k + 30] = bytes(x ^ 0x5A for x in abimee[k + 8:k + 30])
    crc = bytearray(b.getvalue())
    crc[29] ^= 0xFF
    huffman = bytearray(PHOTOS[1])
    k = huffman.find(b"\xff\xc4")
    huffman[k + 5:k + 21] = bytes(0xFF if n % 2 else 0 for n in range(16))
    douze = bytearray(PHOTOS[2])
    douze[douze.find(b"\xff\xc0") + 4] = 12
    pdf, bilan = service([PHOTOS[0], bytes(abimee), bytes(crc), bytes(huffman), bytes(douze), PHOTOS[3]])
    assert bilan["photos"] == 2
    fiches.controler(pdf, bilan)


def test_le_moteur_passe_au_service_et_rien_d_autre(monkeypatch):
    vus = []

    class Flux:
        def __init__(self, contenu=b""):
            self.contenu = contenu

        def write(self, _):
            pass

        async def drain(self):
            pass

        def close(self):
            pass

        async def read(self):
            return self.contenu

    class Processus:
        returncode = 0

        def __init__(self):
            self.stdin, self.stdout, self.stderr = Flux(), Flux(b"%PDF-1.7"), Flux(b'{"photos": 0}\n')

        async def wait(self):
            pass

    async def lancer(*_, env=None, **__):
        vus.append(env)
        return Processus()

    monkeypatch.setattr(fiches.asyncio, "create_subprocess_exec", lancer)
    monkeypatch.setattr(fiches, "controler", lambda pdf, bilan: None)
    monkeypatch.setenv("MEGGA_FICHE_MOTEUR", "pdfme")
    monkeypatch.setenv("CLE_SECRETE", "x")
    asyncio.run(fiches.composer({}, [], "m"))
    assert vus[0]["MEGGA_FICHE_MOTEUR"] == "pdfme" and "CLE_SECRETE" not in vus[0]


# Le processus à part en panne (relecture du 16.12.2026) : ses photos ne sont pas « illisibles », elles sont non traitées.

def grande() -> bytes:
    """Une photo qui passe par le processus à part : plus grande que COTE_FICHE."""
    return jpeg(3000, 2000)


def panne(monkeypatch, comment):
    from packs.immobilier import photos_pdf

    async def reduire(dossier, cles, maximum, cote, qualite=88, *, causes=None, echeance=0, srgb=False):
        assert srgb and echeance == fiches.ECHEANCE_PREPARATION
        if comment == "non isolé":
            raise ValueError(photos_pdf.NON_ISOLE)
        if comment == "délai":
            await asyncio.sleep(60)
        causes.update(dict.fromkeys(cles, comment))
        return dict.fromkeys(cles)

    monkeypatch.setattr(photos_pdf, "reduire_posees", reduire)


@pytest.mark.parametrize("comment", ["non isolé", "occupe", "temps", "délai"])
def test_une_photo_que_le_processus_a_part_n_a_pas_traitee_est_comptee_a_part(monkeypatch, comment):
    monkeypatch.setattr(fiches, "DELAI_PREPARATION", 0.2)
    panne(monkeypatch, comment)
    sorties = preparer([grande(), jpeg(), b"pas une image"])
    assert sorties[0] == b"" and sorties[1] and sorties[2] == b"" and sorties.non_traitees == 1


def test_une_photo_abimee_reste_illisible_et_non_une_panne(monkeypatch):
    panne(monkeypatch, "abimee")
    assert preparer([grande()]).non_traitees == 0


def test_sans_aucune_photo_restante_la_fiche_est_refusee_comme_lire_photos(monkeypatch):
    """Comme annonces.lire_photos : PHOTOS_NON_TRAITEES, renvoyer les photos n'y change rien ; le service n'est pas lancé."""
    from packs.immobilier import annonces

    panne(monkeypatch, "non isolé")
    monkeypatch.setattr(fiches.asyncio, "create_subprocess_exec", None)
    with pytest.raises(ValueError) as e:
        asyncio.run(fiches.composer(FICHE, [grande(), b"illisible"], "four-seasons-properties"))
    assert str(e.value) == fiches.PHOTOS_NON_TRAITEES == annonces.PHOTOS_NON_TRAITEES


@avec_service
def test_la_fiche_part_sans_les_photos_non_traitees_et_l_outil_les_dit_non_traitees(monkeypatch):
    from packs.immobilier.annonces import bilan_photos, photos_envoyees

    panne(monkeypatch, "occupe")
    photos = [grande(), PHOTOS[0], grande()]
    pdf = composer(photos=photos)
    assert (pdf.photos, pdf.non_traitees) == (1, 2)
    bilan = bilan_photos(pdf, photos, 3, None, 0, 0)
    assert (bilan["posees"], bilan["illisibles"], bilan["non_traitees"]) == (1, 0, 2)
    _, manque = photos_envoyees(**bilan, de="reçues")
    assert "2 non traitée(s), une panne de traitement et non la photo" in manque and "illisible" not in manque


def test_le_bilan_compte_les_photos_laissees_de_cote_comme_trop_lourdes():
    from packs.immobilier.annonces import bilan_photos

    pdf = fiches.Fiche(b"%PDF")
    pdf.photos, pdf.lourdes = 2, 1
    assert bilan_photos(pdf, [b"a", b"b", b"c"], 3, None, 0, 0)["lourdes"] == 1


def test_la_preparation_se_fait_sous_le_verrou_de_la_composition(monkeypatch):
    """Deux fiches en même temps : la réduction des photos de la seconde attend que la première soit composée (le
    processus à part, jusqu'à MEMOIRE_MAX, ne chevauche plus le service). Le verrou de photos_pdf, pris dedans, ne bloque
    rien."""
    from packs.immobilier import photos_pdf

    journal = []

    async def reduire(dossier, cles, maximum, cote, qualite=88, *, causes=None, echeance=0, srgb=False):
        async with photos_pdf._verrou():
            journal.append("réduction")
            await asyncio.sleep(0.05)
        causes.update(dict.fromkeys(cles, "abimee"))
        return dict.fromkeys(cles)

    class Processus:
        returncode = 0

        def __init__(self):
            async def lire():
                journal.append("composition")
                await asyncio.sleep(0.05)
                journal.append("fin")
                return b"%PDF-1.7"

            async def rien():
                return b'{"photos": 0}\n'

            self.stdin = type("E", (), {"write": lambda *_: None, "close": lambda *_: None, "drain": staticmethod(rien)})()
            self.stdout, self.stderr = type("S", (), {"read": staticmethod(lire)})(), type("S", (), {"read": staticmethod(rien)})()

        async def wait(self):
            pass

    async def lancer(*_, **__):
        return Processus()

    monkeypatch.setattr(photos_pdf, "reduire_posees", reduire)
    monkeypatch.setattr(fiches.asyncio, "create_subprocess_exec", lancer)
    monkeypatch.setattr(fiches, "controler", lambda pdf, bilan: [])

    async def deux():
        await asyncio.wait_for(asyncio.gather(*(fiches.composer({}, [grande(), jpeg()], "m") for _ in range(2))), 30)

    asyncio.run(deux())
    assert journal == ["réduction", "composition", "fin"] * 2


def test_le_service_part_en_priorite_basse_et_vise_par_le_tueur_de_memoire(monkeypatch):
    """Sous Linux, comme le processus à part de photos_pdf : nice 10 et oom_score_adj 1000, posés avant que node démarre."""
    monkeypatch.setattr(fiches.sys, "platform", "darwin")
    assert fiches._lancement() == ["node", str(fiches.SERVICE)]
    monkeypatch.setattr(fiches.sys, "platform", "linux")
    commande = fiches._lancement()
    assert commande[:2] == ["/bin/sh", "-c"] and commande[-2:] == ["node", str(fiches.SERVICE)]
    assert "oom_score_adj" in commande[2] and "nice -n 10" in commande[2]


@pytest.mark.skipif(not os.path.exists("/proc/self/oom_score_adj"), reason="Linux seulement")
def test_sous_linux_le_lancement_pose_vraiment_la_priorite_et_le_score():
    import subprocess

    commande = fiches._lancement()[:-2] + ["sh", "-c", "cat /proc/self/oom_score_adj; nice"]
    assert subprocess.run(commande, capture_output=True, text=True, check=True).stdout.split() == ["1000", "10"]


# Le profil de couleurs (relecture du 16.12.2026) : gardé s'il est sRGB IEC61966-2.1 ou Display P3 et rien d'autre ; sinon
# la photo est convertie en sRGB dans le processus à part, et son profil (son copyright, parfois l'appareil) ne part pas.

def profil(desc, cprt, autres=(), espace=b"RGB ", mluc=False) -> bytes:
    """Un profil ICC réduit à son en-tête et à ses textes (ce que photos_pdf.profil_icc_reconnu lit)."""
    import struct

    def texte(t):
        if mluc:
            u = t.encode("utf-16-be")
            return b"mluc" + bytes(4) + struct.pack(">II", 1, 12) + b"enUS" + struct.pack(">II", len(u), 28) + u
        a = t.encode("latin-1") + b"\0"
        return b"desc" + bytes(4) + struct.pack(">I", len(a)) + a + bytes(79)

    balises = [(b"desc", texte(desc)), (b"cprt", b"text" + bytes(4) + cprt.encode("latin-1") + b"\0"),
               *((s, texte(t)) for s, t in autres)]
    debut = 132 + 12 * len(balises)
    table, corps = b"", b""
    for signature, donnees in balises:
        table += signature + struct.pack(">II", debut + len(corps), len(donnees))
        corps += donnees + bytes(-len(donnees) % 4)
    taille = debut + len(corps)
    entete = struct.pack(">I", taille) + b"lcms" + bytes(4) + b"mntr" + espace + b"XYZ " + bytes(12) + b"acsp" + bytes(88)
    return entete + struct.pack(">I", len(balises)) + table + corps


SRGB_HP = profil("sRGB IEC61966-2.1", "Copyright (c) 1998 Hewlett-Packard Company",
                 [(b"dmnd", "IEC http://www.iec.ch"), (b"dmdd", "IEC 61966-2.1 Default RGB colour space - sRGB")])
P3_APPLE = profil("Display P3", "Copyright Apple Inc., 2022", mluc=True)


def test_seuls_srgb_et_display_p3_d_origine_sont_reconnus():
    from packs.immobilier.photos_pdf import profil_icc_reconnu

    assert profil_icc_reconnu(SRGB_HP) and profil_icc_reconnu(P3_APPLE)
    for autre in (profil("Adobe RGB (1998)", "Copyright 2000 Adobe Systems Incorporated"),
                  profil("sRGB IEC61966-2.1", "Copyright (c) 2024 Agence Dupont SA"),  # le copyright de l'agence
                  profil("Display P3", "Copyright Apple Inc., 2022", [(b"dmdd", "Canon EOS R5")]),  # l'appareil
                  profil("sRGB IEC61966-2.1", "Copyright (c) 1998 Hewlett-Packard Company", espace=b"CMYK"),
                  SRGB_HP[:-1], b"", b"x" * 200):
        assert not profil_icc_reconnu(autre)


def test_une_photo_au_profil_reconnu_part_telle_quelle_avec_lui():
    [b] = preparer([jpeg(icc_profile=P3_APPLE)])
    from packs.immobilier.photos_pdf import profil_icc

    assert profil_icc(b) == P3_APPLE and taille(b) == (800, 600)


def test_une_photo_au_profil_inconnu_est_convertie_en_srgb_et_le_perd():
    """Le profil de lcms (« sRGB built-in ») n'est pas reconnu : réencodée dans le processus à part, convertie de son
    profil en sRGB, la photo arrive sans profil ni aucun de ses textes. Un PNG à profil (iCCP) de même."""
    from PIL import ImageCms

    from packs.immobilier.photos_pdf import profil_icc

    lcms = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    texte = "No copyright".encode("utf-16-be")
    assert texte in lcms
    for o in (jpeg(icc_profile=lcms), png(mode="RGB", icc_profile=lcms)):
        assert Image.open(io.BytesIO(o)).info["icc_profile"] == lcms  # dans le PNG, compressé (iCCP)
        [b] = preparer([o])
        assert b[:3] == b"\xff\xd8\xff" and profil_icc(b) == b"" and texte not in b
        with Image.open(io.BytesIO(b)) as im, Image.open(io.BytesIO(o)) as avant:  # sRGB vers sRGB : les mêmes couleurs
            assert all(abs(x - y) <= 3 for x, y in zip(im.getpixel((5, 5)), avant.convert("RGB").getpixel((5, 5))))


@pytest.mark.skipif(not os.path.exists("/System/Library/ColorSync/Profiles/AdobeRGB1998.icc"), reason="profil Adobe RGB du Mac")
def test_une_photo_en_adobe_rgb_garde_ses_couleurs_converties_en_srgb():
    adobe = open("/System/Library/ColorSync/Profiles/AdobeRGB1998.icc", "rb").read()
    b = io.BytesIO()
    Image.new("RGB", (64, 48), (200, 40, 40)).save(b, "JPEG", quality=95, icc_profile=adobe)
    [sortie] = preparer([b.getvalue()])
    with Image.open(io.BytesIO(sortie)) as im:
        r, v, bl = im.getpixel((5, 5))
    # Le rouge d'Adobe RGB, plus saturé que le même nombre en sRGB : (233, 35, 35) par lcms.
    assert b"Adobe" not in sortie and r >= 225 and v <= 40


def test_les_defauts_d_une_fiche_de_plaquette_se_notent_comme_plaquette(tmp_path, monkeypatch):
    """Une fiche faite depuis une plaquette PDF (pdf=) se notait « photos reçues » : sa source est dite telle qu'elle est."""
    from types import SimpleNamespace

    from test_fiche_pdf_10_12 import GREG, Lectrice, Tour, monter, run

    o, s, *_ = monter(tmp_path, monkeypatch, Lectrice())
    notes = []
    s.conversations = SimpleNamespace(noter_journal=lambda genre, quantite=1, detail="": notes.append(detail),
                                      noter_envoi=lambda *_: None)

    async def avec_defaut(fiche, photos, modele, version="marque", sans_prix=False, marque=""):
        pdf = fiches.Fiche(b"%PDF-1.7 fiche")
        pdf.photos, pdf.defauts = len(photos), ["la page 3 n'est remplie qu'à 11 %"]
        return pdf

    monkeypatch.setattr(fiches, "composer", avec_defaut)
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], pdf=1, titre="Propriété d'exception à Cologny"))
    assert notes == ["plaquette : la page 3 n'est remplie qu'à 11 %"]
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t2"), medias=[2], titre="Propriété d'exception à Cologny"))
    assert notes[-1] == "photos reçues : la page 3 n'est remplie qu'à 11 %"


@avec_service
def test_un_vrai_texte_sorti_du_bas_de_la_page_se_voit_dans_la_carte_et_la_fiche_ne_part_pas(tmp_path, monkeypatch):
    """De bout en bout, sans carte fabriquée : le gabarit est copié et remis comme avant la relecture du 16.12.2026 (les
    trois derniers détails toujours ensemble, insécables) ; trois détails de 2 200 caractères sortent alors vraiment du
    bas de leur page. La carte que Typst rend le voit, controler refuse la fiche, et pypdfium2 confirme qu'une lettre est
    posée sous la marge du bas. Avec le gabarit d'aujourd'hui, la même fiche part."""
    import shutil

    pdfium = pytest.importorskip("pypdfium2")
    racine = fiches.SERVICE.parents[1]
    copie = tmp_path / "fiche"
    for dossier in ("src", "modeles"):
        shutil.copytree(racine / dossier, copie / dossier)
    shutil.copy(racine / "package.json", copie / "package.json")
    (copie / "node_modules").symlink_to(racine / "node_modules")
    gabarit = copie / "src" / "typst" / "fiche.typ"
    texte = gabarit.read_text()
    garde = "if measure(block(width: W - 2 * M, ensemble(membres, false))).height <= UTILE {"
    assert texte.count(garde) == 1
    gabarit.write_text(texte.replace(garde, "if true {"))
    monkeypatch.setattr(fiches, "SERVICE", copie / "src" / "composer.mjs")
    monkeypatch.delenv("MEGGA_FICHE_MOTEUR", raising=False)
    fiche = {**FICHE, "details": [[f"Détail {k}", ("mot " * 550).strip()] for k in range(3)]}
    vus = {}
    controler = fiches.controler

    def garder(pdf, bilan):
        vus["pdf"], vus["bilan"] = pdf, bilan
        return controler(pdf, bilan)

    monkeypatch.setattr(fiches, "controler", garder)
    with pytest.raises(fiches.FicheRefusee, match=r"le texte de la page \d+ sort du bas de la page"):
        composer(fiche=fiche, photos=[PHOTOS[0]])
    [hors] = [p for p in vus["bilan"]["carte"] if p["genre"] == "texte" and p["hauteur"] > UTILE + 0.5]
    tp = pdfium.PdfDocument(vus["pdf"])[hors["page"] - 1].get_textpage()
    # Le texte s'arrête à 79 points du bas de la page (fiche.typ, BAS) ; les pieds de page sont plus bas, à 30 points :
    # une lettre sous les pieds n'est pas à sa place.
    assert min(tp.get_charbox(k)[1] for k in range(tp.count_chars()) if tp.get_text_range(k, 1).strip()) < 29
    monkeypatch.setattr(fiches, "SERVICE", racine / "src" / "composer.mjs")
    assert composer(fiche=fiche, photos=[PHOTOS[0]]).photos == 1
