"""L'inventaire d'une plaquette ne garde que les images dessinées sur ses pages (10.12.2026). Une plaquette mesurée
déclarait toutes ses images sur chaque page, dans le désordre : un portrait jamais dessiné sortait, l'ordre suivait le
dictionnaire et non les pages, le logo et la carte de situation passaient pour des photos.

La plaquette d'essai reprend cette forme avec des images fabriquées (tests/plaquettes.py) : toutes déclarées sur chaque
page, dans l'ordre inverse des pages, un logo dessiné partout (une fois par une forme), un portrait jamais dessiné, une
carte en couleurs indexées, une photo dessinée deux fois, une dans une forme dans une forme, une dans un motif, et une
photo réduite à une palette de 256 couleurs, qui reste une photo."""

import zlib

import plaquettes
import pytest
from PIL import Image, ImageDraw
from test_lot7_2 import run

from packs.immobilier import photos_pdf

L, H = plaquettes.L, plaquettes.H


def _carte() -> tuple[str, bytes]:
    """Une carte : des aplats (champs, lac, routes), 256 couleurs dans la palette comme un PNG de carte."""
    im = Image.new("RGB", (640, 640), (233, 229, 220))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 380, 640, 640), fill=(170, 218, 255))
    d.rectangle((60, 60, 300, 260), fill=(200, 230, 190))
    for k in range(0, 640, 80):
        d.line((k, 0, k + 120, 640), fill=(255, 255, 255), width=9)
    d.ellipse((300, 300, 340, 340), fill=(234, 67, 53))
    p = im.quantize(256)
    palette = bytes(p.getpalette()[:768]).ljust(768, b"\0")
    dico = (f"/Width 640 /Height 640 /BitsPerComponent 8 /Filter /FlateDecode "
            f"/ColorSpace [/Indexed /DeviceRGB 255 <{palette.hex()}>]")
    return dico, zlib.compress(p.tobytes())


def _photo_en_palette(i: int) -> tuple[str, bytes]:
    """Une photo réduite à 256 couleurs, comme un PNG optimisé pour le web."""
    p = plaquettes.photo(i, L, H, 0.05).quantize(256)
    palette = bytes(p.getpalette()[:768]).ljust(768, b"\0")
    return (f"/Width {L} /Height {H} /BitsPerComponent 8 /Filter /FlateDecode "
            f"/ColorSpace [/Indexed /DeviceRGB 255 <{palette.hex()}>]"), zlib.compress(p.tobytes())


def plaquette_d_agence(contenu_abime: bool = False) -> tuple[bytes, dict[str, int]]:
    """(le PDF, les numéros d'objet de chaque image). `contenu_abime` : le flux de la page 4 ne se décompresse pas."""
    pdf = plaquettes.Pdf()
    o = {}
    # Les objets naissent dans l'ordre inverse des pages : ni leur numéro ni leur déclaration ne donnent l'ordre.
    for nom, graine in (("p5", 15), ("p4", 14), ("p3", 13), ("p2", 12), ("p1", 11)):
        o[nom] = pdf.jpeg(plaquettes.jpeg(plaquettes.photo(graine, L, H, 0.05)), L, H)
    o["palette"] = pdf.image(*_photo_en_palette(16))
    o["carte"] = pdf.image(*_carte())
    o["portrait"] = pdf.jpeg(plaquettes.jpeg(plaquettes.photo(99, 300, 420, 0.05)), 300, 420)
    o["logo"] = pdf.jpeg(plaquettes.jpeg(plaquettes.photo(7, 640, 320, 0.05)), 640, 320)

    interieure = pdf.forme([o["p3"]])
    exterieure = pdf.forme([interieure])
    forme_logo = pdf.forme([o["logo"]])
    motif_contenu = b"100 0 0 100 0 0 cm /I0 Do"
    motif = pdf.ajouter(f"<< /Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 100 100] /XStep 100 "
                        f"/YStep 100 /Resources << /XObject << /I0 {o['p5']} 0 R >> >> /Length {len(motif_contenu)} >>",
                        motif_contenu)

    # Toutes les images déclarées sur chaque page, le portrait d'abord, puis dans l'ordre inverse des pages.
    declarees = ["portrait", "palette", "p5", "p4", "p3", "p2", "p1", "carte", "logo"]
    xo = " ".join(f"/Im{nom} {o[nom]} 0 R" for nom in declarees) + f" /Fx {exterieure} 0 R /Fl {forme_logo} 0 R"

    def page(contenu: str, compresse: bool = True, abime: bool = False) -> None:
        octets = contenu.encode()
        if abime:
            flux, filtre = b"x\x9c ceci n'est pas du zlib", "/Filter /FlateDecode"
        elif compresse:
            flux, filtre = zlib.compress(octets), "/Filter /FlateDecode"
        else:
            flux, filtre = octets, ""
        c = pdf.ajouter(f"<< {filtre} /Length {len(flux)} >>", flux)
        pdf.pages.append(pdf.ajouter(f"<< /Type /Page /Parent PAGES /MediaBox [0 0 842 595] /Resources << /XObject << {xo} >> "
                                     f"/Pattern << /P0 {motif} 0 R >> >> /Contents {c} 0 R >>"))

    logo = "q 120 0 0 60 20 520 cm /Imlogo Do Q\n"
    page(logo + "q 400 0 0 300 40 100 cm /Imp1 Do Q\n(un texte /Importrait Do) Tj\n")
    page(logo + "q 400 0 0 300 40 100 cm /Imp2 Do Q\n", compresse=False)
    page(logo + "q 400 0 0 400 40 100 cm /Imcarte Do Q\n")
    page(logo + "q 1 0 0 1 0 0 cm /Fx Do Q\n", abime=contenu_abime)
    page(logo + "q 400 0 0 300 40 100 cm /Imp2 Do Q q 400 0 0 300 440 100 cm /Imp4 Do Q\n")
    page("q /Fl Do Q /Pattern cs /P0 scn 0 0 400 300 re f\nq 400 0 0 300 440 100 cm /Impalette Do Q\n")
    return pdf.octets(), o


def _cles(o: dict, noms: list[str]) -> list[str]:
    return [f"o{o[n]}" for n in noms]


def test_seules_les_images_dessinees_sortent_dans_l_ordre_des_pages():
    pdf, o = plaquette_d_agence()
    inv = photos_pdf.Plaquette(pdf).inventaire
    # p2 dessinée deux fois : une seule fois, à sa première place ; p3 dans une forme dans une forme ; p5 dans un motif.
    assert [t.cle for t in inv.photos] == _cles(o, ["p1", "p2", "p3", "p4", "p5", "palette"])
    assert f"o{o['portrait']}" not in [t.cle for t in inv.photos + inv.cartes]  # déclaré, jamais dessiné ; et un texte n'est pas un dessin
    assert [(t.cle, t.largeur, t.hauteur) for t in inv.cartes] == [(f"o{o['carte']}", 640, 640)]
    assert inv.ecartees == {"partout": 1, "carte": 1} and not inv.perdues  # le logo sur les 6 pages, la carte
    assert photos_pdf.AUTRES["partout"] and photos_pdf.AUTRES["carte"]  # chaque écart se dit


def test_une_page_illisible_reprend_ce_qu_elle_declare():
    """Le flux de la page 4 ne se lit pas : cette page reprend toutes les images que ses ressources déclarent (le
    portrait compris), sans compter parmi les pages lues ; les autres gardent leur ordre et le logo reste écarté."""
    pdf, o = plaquette_d_agence(contenu_abime=True)
    inv = photos_pdf.Plaquette(pdf).inventaire
    cles = [t.cle for t in inv.photos]
    assert cles[:2] == _cles(o, ["p1", "p2"]) and f"o{o['portrait']}" in cles and f"o{o['p3']}" in cles
    assert f"o{o['logo']}" not in cles and inv.ecartees["partout"] == 1


def test_au_dela_des_plafonds_chaque_page_reprend_ce_qu_elle_declare(monkeypatch):
    """Un flux de contenu trop long : aucune page ne se lit, l'inventaire reprend les images déclarées, sans écarter
    d'image « partout » faute de pages lues, et ne tombe pas."""
    pdf, o = plaquette_d_agence()
    monkeypatch.setattr(photos_pdf, "FLUX_MAX", 10)
    inv = photos_pdf.Plaquette(pdf).inventaire
    assert "partout" not in inv.ecartees and f"o{o['portrait']}" in [t.cle for t in inv.photos]
    monkeypatch.setattr(photos_pdf, "FLUX_MAX", 8_000_000)
    monkeypatch.setattr(photos_pdf, "OPERATIONS_MAX", 5)
    assert "partout" not in photos_pdf.Plaquette(pdf).inventaire.ecartees


@pytest.mark.parametrize("pages", [1, 2])
def test_une_image_sur_une_ou_deux_pages_n_est_pas_un_logo(pages):
    """Une plaquette d'une ou deux pages : la photo posée sur chacune reste une photo (3 pages au moins)."""
    pdf = plaquettes.Pdf()
    photo = pdf.jpeg(plaquettes.jpeg(plaquettes.photo(3, L, H, 0.05)), L, H)
    for _ in range(pages):
        pdf.page([photo])
    inv = photos_pdf.Plaquette(pdf.octets()).inventaire
    assert [t.cle for t in inv.photos] == [f"o{photo}"] and not inv.ecartees


def test_les_cartes_traversent_le_processus_a_part():
    pdf, o = plaquette_d_agence()
    inv = run(photos_pdf.PdfRecu(pdf).inventorier(80))
    assert [t.cle for t in inv.photos] == _cles(o, ["p1", "p2", "p3", "p4", "p5", "palette"])
    assert [t.cle for t in inv.cartes] == [f"o{o['carte']}"] and inv.ecartees == {"partout": 1, "carte": 1}
