"""Des plaquettes PDF d'essai, écrites à la main pour tenir chaque format d'image qu'un logiciel de mise en page produit :
flux d'objets et flux de références, longueurs et paramètres de décodage en référence, prédicteurs PNG et TIFF, couleurs
indexées, CMJN en pixels et en JPEG, JPEG 2000, 16 bits, masque doux, formes imbriquées, JPEG aux en-têtes lourds.

Les photos sont fabriquées par Pillow (un dégradé, des formes, du bruit) : chacune se reconnaît par son numéro."""

import base64
import io
import random
import struct
import zlib

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageStat


def photo(i: int, largeur: int, hauteur: int, bruit: float = 0.12) -> Image.Image:
    """Une « photo » propre au numéro i."""
    rnd = random.Random(i)
    base = Image.linear_gradient("L").resize((largeur, hauteur))
    ciel = (rnd.randrange(60, 200), rnd.randrange(80, 220), rnd.randrange(150, 255))
    sol = (rnd.randrange(30, 120), rnd.randrange(60, 140), rnd.randrange(20, 90))
    im = Image.composite(Image.new("RGB", (largeur, hauteur), sol), Image.new("RGB", (largeur, hauteur), ciel), base)
    d = ImageDraw.Draw(im)
    for _ in range(25):
        x, y, r = rnd.randrange(largeur), rnd.randrange(hauteur), rnd.randrange(10, max(11, largeur // 5))
        d.ellipse((x - r, y - r, x + r, y + r), fill=tuple(rnd.randrange(256) for _ in range(3)))
    im = im.filter(ImageFilter.GaussianBlur(2))
    if bruit:
        grain = Image.frombytes("L", (largeur, hauteur), rnd.randbytes(largeur * hauteur)).convert("RGB")
        im = Image.blend(im, grain, bruit)
    return im


def jpeg(im: Image.Image, qualite: int = 90, **k) -> bytes:
    b = io.BytesIO()
    im.save(b, "JPEG", quality=qualite, **k)
    return b.getvalue()


def ecart(a: bytes | Image.Image, b: Image.Image) -> float:
    """L'écart moyen (0 à 255) entre une photo sortie et sa photo d'origine, en petit."""
    a = Image.open(io.BytesIO(a)) if isinstance(a, bytes) else a
    a, b = a.convert("RGB").resize((160, 120)), b.convert("RGB").resize((160, 120))
    return sum(ImageStat.Stat(ImageChops.difference(a, b)).mean) / 3


def png_predire(brut: bytes, largeur: int, n: int, hauteur: int) -> bytes:
    """Les lignes filtrées comme PNG (prédicteur 15), les cinq filtres à tour de rôle."""
    ligne, sortie, prec = largeur * n, bytearray(), bytes(largeur * n)
    for y in range(hauteur):
        cur, f, out = brut[y * ligne:(y + 1) * ligne], y % 5, bytearray(ligne)
        for x in range(ligne):
            a = cur[x - n] if x >= n else 0
            b = prec[x]
            c = prec[x - n] if x >= n else 0
            if f == 0:
                v = cur[x]
            elif f == 1:
                v = cur[x] - a
            elif f == 2:
                v = cur[x] - b
            elif f == 3:
                v = cur[x] - (a + b) // 2
            else:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                v = cur[x] - (a if pa <= pb and pa <= pc else b if pb <= pc else c)
            out[x] = v & 0xFF
        sortie.append(f)
        sortie += out
        prec = cur
    return bytes(sortie)


def tiff_predire(brut: bytes, largeur: int, n: int, hauteur: int) -> bytes:
    ligne, out = largeur * n, bytearray(brut)
    for y in range(hauteur):
        for x in range(ligne - 1, n - 1, -1):
            out[y * ligne + x] = (brut[y * ligne + x] - brut[y * ligne + x - n]) & 0xFF
    return bytes(out)


class Pdf:
    """Un PDF écrit à la main : des objets (dictionnaire en texte, flux ou None), des pages qui posent des images."""

    def __init__(self):
        self.objets, self.n, self.pages = {}, 0, []

    def ajouter(self, dico: str, flux: bytes | None = None) -> int:
        self.n += 1
        self.objets[self.n] = (dico, flux)
        return self.n

    def image(self, dico: str, flux: bytes, longueur_indirecte: bool = False) -> int:
        """Une image : « /Width … » sans /Type ni /Length."""
        if longueur_indirecte:
            lg = self.ajouter(str(len(flux)))
            return self.ajouter(f"<< /Type /XObject /Subtype /Image {dico} /Length {lg} 0 R >>", flux)
        return self.ajouter(f"<< /Type /XObject /Subtype /Image {dico} /Length {len(flux)} >>", flux)

    def jpeg(self, octets: bytes, l: int, h: int, cs: str = "/DeviceRGB", **k) -> int:
        return self.image(f"/Width {l} /Height {h} /ColorSpace {cs} /BitsPerComponent 8 /Filter /DCTDecode", octets, **k)

    def page(self, objets: list[int]) -> None:
        """Une page qui pose ces XObjects (images ou formes), côte à côte."""
        contenu = "".join(f"q 200 0 0 150 {40 + 210 * k} 100 cm /X{k} Do Q\n" for k in range(len(objets)))
        xo = " ".join(f"/X{k} {o} 0 R" for k, o in enumerate(objets))
        c = self.ajouter(f"<< /Length {len(contenu)} >>", contenu.encode())
        self.pages.append(self.ajouter(f"<< /Type /Page /Parent PAGES /MediaBox [0 0 842 595] "
                                       f"/Resources << /XObject << {xo} >> >> /Contents {c} 0 R >>"))

    def forme(self, objets: list[int]) -> int:
        xo = " ".join(f"/X{k} {o} 0 R" for k, o in enumerate(objets))
        contenu = " ".join(f"/X{k} Do" for k in range(len(objets))).encode()
        return self.ajouter(f"<< /Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /XObject << {xo} >> >> "
                            f"/Length {len(contenu)} >>", contenu)

    def octets(self, objstm: bool = False) -> bytes:
        """Le PDF : table de références classique, ou flux d'objets (les objets sans flux) et flux de références."""
        self.n += 1
        pages = self.n
        kids = " ".join(f"{p} 0 R" for p in self.pages)
        self.objets[pages] = (f"<< /Type /Pages /Kids [{kids}] /Count {len(self.pages)} >>", None)
        cat = self.ajouter(f"<< /Type /Catalog /Pages {pages} 0 R >>")
        objets = {k: (d.replace("PAGES", f"{pages} 0 R"), f) for k, (d, f) in self.objets.items()}
        out, positions, dans_flux = bytearray(b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n"), {}, {}
        if objstm:
            simples = [k for k, (_, f) in objets.items() if f is None]
            for lot in [simples[i:i + 100] for i in range(0, len(simples), 100)]:
                corps, entete = b"", []
                for k in lot:
                    entete.append(f"{k} {len(corps)}")
                    corps += objets[k][0].encode() + b"\n"
                tete = " ".join(entete).encode() + b"\n"
                donnees = zlib.compress(tete + corps)
                self.n += 1
                for idx, k in enumerate(lot):
                    dans_flux[k] = (self.n, idx)
                positions[self.n] = len(out)
                out += (f"{self.n} 0 obj\n<< /Type /ObjStm /N {len(lot)} /First {len(tete)} /Filter /FlateDecode "
                        f"/Length {len(donnees)} >>\nstream\n").encode() + donnees + b"\nendstream\nendobj\n"
        for k in sorted(objets):
            if k in dans_flux:
                continue
            d, f = objets[k]
            positions[k] = len(out)
            out += f"{k} 0 obj\n{d}".encode() + (b"\nstream\n" + f + b"\nendstream" if f is not None else b"") + b"\nendobj\n"
        if objstm:
            self.n += 1
            positions[self.n] = len(out)
            lignes = b"".join(struct.pack(">BIH", 2, *dans_flux[k]) if k in dans_flux else struct.pack(">BIH", 1, positions[k], 0)
                              if k in positions else struct.pack(">BIH", 0, 0, 65535) for k in range(self.n + 1))
            donnees = zlib.compress(lignes)
            out += (f"{self.n} 0 obj\n<< /Type /XRef /Size {self.n + 1} /W [1 4 2] /Root {cat} 0 R /Filter /FlateDecode "
                    f"/Length {len(donnees)} >>\nstream\n").encode() + donnees + b"\nendstream\nendobj\n"
            out += f"startxref\n{positions[self.n]}\n%%EOF\n".encode()
        else:
            debut = len(out)
            out += f"xref\n0 {self.n + 1}\n0000000000 65535 f \n".encode()
            out += b"".join((f"{positions[k]:010d} 00000 n \n" if k in positions else "0000000000 65535 f \n").encode()
                            for k in range(1, self.n + 1))
            out += f"trailer\n<< /Size {self.n + 1} /Root {cat} 0 R >>\nstartxref\n{debut}\n%%EOF\n".encode()
        return bytes(out)


L, H = 480, 320  # assez grand pour une photo (MIN_COTE, MIN_PIXELS), assez petit pour des essais rapides


def tous_les_formats() -> tuple[bytes, dict[str, Image.Image]]:
    """Une plaquette avec une photo par format, dans un flux d'objets ; les trois premières dans une forme posée par une
    autre forme. Rend le PDF et, par format, la photo d'origine (dans l'ordre des pages)."""
    p, faites = Pdf(), []

    def ajout(nom, graine, obj, l=L, h=H):
        faites.append((nom, photo(graine, l, h, 0.05), obj))

    def brut(g):
        return photo(g, L, H, 0.05).tobytes()

    def lg(flux):  # une longueur indirecte, rangée dans le flux d'objets
        return p.ajouter(str(len(flux)))

    rgb = f"/Width {L} /Height {H} /ColorSpace /DeviceRGB /BitsPerComponent 8"
    f = zlib.compress(png_predire(brut(1), L, 3, H))
    ajout("prédicteur PNG, paramètres en dictionnaire", 1, p.ajouter(
        f"<< /Type /XObject /Subtype /Image {rgb} /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /Columns {L} >> "
        f"/Length {lg(f)} 0 R >>", f))
    dp = p.ajouter(f"<< /Predictor 15 /Colors 3 /Columns {L} >>")
    f = zlib.compress(png_predire(brut(2), L, 3, H))
    ajout("paramètres en référence", 2, p.ajouter(
        f"<< /Type /XObject /Subtype /Image {rgb} /Filter /FlateDecode /DecodeParms {dp} 0 R /Length {lg(f)} 0 R >>", f))
    f = zlib.compress(png_predire(brut(3), L, 3, H))
    ajout("paramètres en tableau", 3, p.ajouter(
        f"<< /Type /XObject /Subtype /Image {rgb} /Filter [/FlateDecode] /DecodeParms [{dp} 0 R] /Length {lg(f)} 0 R >>", f))
    f = zlib.compress(tiff_predire(brut(4), L, 3, H))
    ajout("prédicteur TIFF", 4, p.image(f"{rgb} /Filter /FlateDecode /DecodeParms << /Predictor 2 /Colors 3 /Columns {L} >>", f))
    im = photo(5, L, H, 0.05).quantize(256)
    pal = bytes(im.getpalette()[:768]).ljust(768, b"\0")
    faites.append(("couleurs indexées", im.convert("RGB"), p.image(
        f"/Width {L} /Height {H} /ColorSpace [/Indexed /DeviceRGB 255 <{pal.hex()}>] /BitsPerComponent 8 /Filter /FlateDecode",
        zlib.compress(im.tobytes()))))
    im = photo(6, L, H, 0.05).quantize(16)
    palette = p.ajouter(f"<< /Length 48 >>", bytes(im.getpalette()[:48]))
    px = im.tobytes()
    paquets = bytes((px[i] << 4) | px[i + 1] for i in range(0, len(px), 2))
    faites.append(("couleurs indexées sur 4 bits, palette en flux", im.convert("RGB"), p.image(
        f"/Width {L} /Height {H} /ColorSpace [/Indexed /DeviceRGB 15 {palette} 0 R] /BitsPerComponent 4 /Filter /FlateDecode",
        zlib.compress(paquets))))
    ajout("CMJN en pixels", 7, p.image(f"/Width {L} /Height {H} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /FlateDecode",
                                       zlib.compress(photo(7, L, H, 0.05).convert("CMYK").tobytes())))
    ajout("CMJN en JPEG", 8, p.jpeg(jpeg(photo(8, L, H, 0.05).convert("CMYK")), L, H, "/DeviceCMYK"))
    b = io.BytesIO()
    photo(9, L, H, 0.05).save(b, "JPEG2000", quality_mode="dB", quality_layers=[40])
    ajout("JPEG 2000", 9, p.image(f"{rgb} /Filter /JPXDecode", b.getvalue()))
    seize = bytes(v for x in photo(10, L, H, 0.05).tobytes() for v in (x, x))
    ajout("16 bits", 10, p.image(f"/Width {L} /Height {H} /ColorSpace /DeviceRGB /BitsPerComponent 16 /Filter /FlateDecode",
                                 zlib.compress(seize)))
    icc = p.ajouter("<< /N 3 /Alternate /DeviceRGB /Length 0 >>", b"")
    cs = p.ajouter(f"[/ICCBased {icc} 0 R]")
    f = zlib.compress(brut(11))
    ajout("ICC en référence dans le flux d'objets", 11, p.ajouter(
        f"<< /Type /XObject /Subtype /Image /Width {L} /Height {H} /ColorSpace {cs} 0 R /BitsPerComponent 8 /Filter /FlateDecode "
        f"/Length {lg(f)} 0 R >>", f))
    masque = Image.new("L", (L, H), 255)
    ImageDraw.Draw(masque).rectangle((0, 0, 40, 40), fill=0)  # un coin transparent
    sm = p.image(f"/Width {L} /Height {H} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode",
                 zlib.compress(masque.tobytes()))
    ajout("masque doux", 12, p.image(f"{rgb} /Filter /DCTDecode /SMask {sm} 0 R", jpeg(photo(12, L, H, 0.05))))
    exif = Image.Exif()
    exif[0x010E] = "x" * 60000
    ajout("JPEG aux en-têtes lourds", 13, p.jpeg(jpeg(photo(13, L, H, 0.05), exif=exif.tobytes(), icc_profile=b"\0" * 70000), L, H))
    ajout("ASCII85, Flate et JPEG", 14, p.image(f"{rgb} /Filter [/ASCII85Decode /FlateDecode /DCTDecode]",
                                                base64.a85encode(zlib.compress(jpeg(photo(14, L, H, 0.05))), adobe=True)))
    ajout("photo d'une plaquette pour le web", 15, p.jpeg(jpeg(photo(15, 400, 300, 0.05)), 400, 300), 400, 300)
    try:
        from PIL import ImageCms

        t = ImageCms.buildTransform(ImageCms.createProfile("sRGB"), ImageCms.createProfile("LAB"), "RGB", "LAB")
        ajout("Lab", 16, p.image(f"/Width {L} /Height {H} /ColorSpace [/Lab << /WhitePoint [0.9505 1 1.089] >>] "
                                 f"/BitsPerComponent 8 /Filter /FlateDecode",
                                 zlib.compress(ImageCms.applyTransform(photo(16, L, H, 0.05), t).tobytes())))
    except ImportError:
        pass
    objets = [o for _, _, o in faites]
    p.page([p.forme([p.forme(objets[:3])])])
    for k in range(3, len(objets), 3):
        p.page(objets[k:k + 3])
    return p.octets(objstm=True), {nom: im for nom, im, _ in faites}


def plaquette_de_photos(n: int, largeur: int = L, hauteur: int = H, bruit: float = 0.05, qualite: int = 85,
                        objstm: bool = False, logo: bool = True) -> bytes:
    """Une plaquette de n photos JPEG (photo 100, 101…), deux par page, après une page de logo."""
    p = Pdf()
    if logo:
        p.page([p.jpeg(jpeg(photo(0, 160, 80, 0)), 160, 80)])
    objets = [p.jpeg(jpeg(photo(100 + i, largeur, hauteur, bruit), qualite), largeur, hauteur, longueur_indirecte=objstm)
              for i in range(n)]
    for k in range(0, n, 2):
        p.page(objets[k:k + 2])
    return p.octets(objstm=objstm)
