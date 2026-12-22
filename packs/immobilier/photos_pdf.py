"""Les photos d'une plaquette PDF reçue, et sa copie allégée pour la lire.

Vocal de Greg du 06.12.2026 : sur une trentaine de photos d'un chalet, deux seulement sortaient, et une plaquette de
plus de 20 Mo ne se lisait pas. L'ancienne extraction (fiche.py, reprise d'Alix FSP) cherchait les images dans les
octets du fichier : elle manquait les objets rangés dans des flux d'objets, les paramètres de décodage en référence,
les prédicteurs, les couleurs indexées, le CMJN en pixels, le JPEG 2000, les 16 bits et les JPEG aux en-têtes lourds,
et le choix du modèle en écartait. Ici, pypdf lit la structure du PDF (références croisées, flux d'objets,
chiffrement, filtres et prédicteurs) et Pillow décode et réencode les images.

Une photo sort en JPEG : telle quelle si elle en est déjà un en couleurs et pèse au plus ENVOI_MAX (ce que WhatsApp
accepte pour une image), sans ses métadonnées (EXIF, lieu de la prise de vue, XMP, commentaires), sinon réencodée. Le PDF se parcourt page après page, formes imbriquées comprises, et seules
les images que les pages dessinent comptent (10.12.2026) ; chaque image
garde la clé de son objet dans le PDF (« o12 »), qui ne dépend pas de l'ordre ni des autres images.

Un PDF reçu vient de n'importe qui (relecture de sécurité du 06.12.2026) : il se traite dans un processus à part
(PdfRecu, ce même fichier lancé seul), à la mémoire plafonnée (MEMOIRE_MAX), en priorité basse, un à la fois dans le
conteneur, et au temps compté : ECHEANCE pour toute la tâche, attente du tour compris, et DELAI sans nouvelle d'une
image. Un PDF piégé n'arrête que ce processus ; l'image en cours compte comme trop grande, les autres sortent. Quand
l'échéance tombe, les images restantes sont dites « pas traitées à temps », et aucune n'est chargée de la faute. Dans le
processus aussi, aucune image ne se décode au-delà de PIXELS_MAX pixels, quoi que le PDF déclare.

Une photo reçue (du site, de la conversation) ne se décode jamais dans le processus de l'agent : seul son en-tête y
est lu. Elle part telle quelle si elle est assez légère et que son décodage tiendrait dans DECODAGE_MAX octets (un JPEG
progressif ou en plusieurs balayages garde tous ses coefficients, quelle que soit la réduction) ; sinon elle se réduit
dans le processus à part (poser_recue, reduire_posees). Au-delà de DECODAGE_A_PART_MAX octets ou de BALAYAGES_MAX
balayages, elle est refusée sans être décodée nulle part.
"""

from __future__ import annotations

import asyncio
import gc
import hashlib
import io
import json
import logging
import os
import re
import shutil
import signal
import sys
import tempfile
import threading
import time
import warnings
import weakref
import zlib
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

# ImageMath fermé avant Pillow (noyau/__init__.py) : le processus à part ne passe pas par noyau.
sys.modules["PIL.ImageMath"] = None

from PIL import Image, ImageCms, ImageOps, Jpeg2KImagePlugin, JpegImagePlugin, PngImagePlugin  # noqa: E402
from pypdf import PdfReader, PdfWriter  # noqa: E402
from pypdf.errors import DependencyError, LimitReachedError  # noqa: E402
from pypdf.filters import decode_stream_data  # noqa: E402
from pypdf.generic import (  # noqa: E402
                           ArrayObject, ContentStream, DictionaryObject, IndirectObject, NameObject, NullObject,
                           NumberObject, StreamObject)

if __package__:
    from . import isolement
else:  # le processus à part : python -I n'a pas son dossier dans le chemin des modules, isolement.py se charge à côté
    import importlib.util

    _spec = importlib.util.spec_from_file_location("isolement", Path(__file__).with_name("isolement.py"))
    isolement = importlib.util.module_from_spec(_spec)
    _spec.loader.exec_module(isolement)

logging.getLogger("pypdf").setLevel(logging.ERROR)  # un PDF un peu abîmé n'emplit pas le journal
journal = logging.getLogger("megga")

class Refus(ValueError):
    """Ce que le processus à part dit d'un PDF entier, mot pour mot : un message écrit ici, jamais le texte d'une
    bibliothèque (relecture de sécurité du 06.12.2026)."""


ABIME = "ce PDF ne s'ouvre pas : il est peut-être abîmé"
# Le processus à part n'a pas pu se fermer (isolement.py) : il ne traite rien.
NON_ISOLE = "ce PDF n'a pas pu être traité en sécurité"
# Le processus à part n'a pas pu être lancé (mémoire, descripteurs, interpréteur introuvable) : rien n'a été traité.
LANCEMENT_IMPOSSIBLE = "ce PDF n'a pas pu être traité (le processus à part n'a pas démarré)"
MOT_DE_PASSE = "ce PDF demande un mot de passe pour s'ouvrir : demande-le au courtier, ou le PDF sans mot de passe"
# Ce qui n'est pas une photo : une petite image (logo, icône, pictogramme, filet). Un panorama ou une photo en gris
# reste une photo (relecture du 06.12.2026). Une plaquette exportée « pour le web » descend ses photos vers 600 pixels.
MIN_COTE = 300
MIN_PIXELS = 120_000
# Les pixels qu'une image décode au plus : 50 mégapixels. Un JPEG plus grand se décode déjà réduit (Image.draft, jusqu'au
# huitième) ; un JPEG 2000 plus grand, ou dont la taille réelle s'écarte de celle que le PDF déclare, ne se décode pas.
# Une image en pixels bruts s'arrête à 25 mégapixels, avant même d'être décompressée.
PIXELS_MAX = 50_000_000
PIXELS_BRUTS_MAX = 25_000_000
# Une image WhatsApp : 5 Mo au plus. Une photo plus lourde se réencode en dessous.
ENVOI_MAX = 4_800_000
COTE_ENVOI = 4096
VIGNETTE = 512
PROFONDEUR = 12  # des formes dans des formes
# Ce que la page dessine : ses flux de contenu se lisent (pypdf les découpe en opérations), au plus FLUX_MAX octets
# décompressés par flux, FLUX_TOTAL_MAX pour tout le PDF, et OPERATIONS_MAX opérations en tout. Une page qui ne se lit
# pas, ou qui passe ces plafonds, reprend toutes les images que ses ressources déclarent.
FLUX_MAX = 8_000_000
FLUX_TOTAL_MAX = 64_000_000
OPERATIONS_MAX = 2_000_000
# Une image dessinée sur au moins 80 % des pages lues, et sur 3 pages au moins, est un logo ou un bandeau.
PARTOUT_PART = 0.8
PARTOUT_PAGES = 3
# Une carte ou un plan : une image en couleurs indexées (une palette) dont 4 couleurs couvrent au moins 70 % des
# pixels. Mesuré le 10.12.2026 : la carte de situation d'une plaquette, 78 % ; des photos réduites à une palette de
# 256 couleurs, de 3 % à 63 %.
CARTE_COULEURS = 4
CARTE_PART = 0.7
CARTES_MAX = 50  # les cartes et plans que l'inventaire nomme ; les autres ne comptent que dans ecartees["carte"]
# Le processus à part : sa mémoire (espace d'adresses, sous Linux) ; le temps de travail d'une tâche entière (l'inventaire,
# les vignettes, les photos, la copie allégée), compté à part du temps passé à attendre son tour derrière un autre PDF
# (ATTENTE_MAX au plus) ; le temps sans nouvelle d'une image ; combien de fois il peut tomber sur une même tâche avant que
# le reste compte comme abîmé.
MEMOIRE_MAX = int(os.environ.get("MEGGA_PDF_MEMOIRE") or 800_000_000)
ECHEANCE = 240
ATTENTE_MAX = 300
DELAI = 90
PLANTAGES_MAX = 5
# La copie allégée : au plus tant d'images réduites, et tant de secondes ; puis MARGE_ECRITURE pour écrire la copie
# avant l'échéance. Au-delà, elle reste trop lourde.
IMAGES_MAX = 1000
MARGE_ECRITURE = 90
ECHEANCE_ALLEGER = ECHEANCE - MARGE_ECRITURE
# Une photo reçue se décode dans le processus de l'agent jusqu'à 50 Mo décodés (12,5 mégapixels en couleurs, que Pillow
# range sur 4 octets ; une photo de 48 mégapixels en JPEG ordinaire, réduite au décodage) ; au-delà, dans le processus à
# part, et pas du tout au-delà de la moitié de sa mémoire. Mesuré le 06.12.2026 : 50 Mo décodés montent l'agent de 175 Mo
# au plus (un PNG transparent : décodé, réduit, posé sur du blanc), une photo de 48 mégapixels de 95 Mo.
DECODAGE_MAX = 50_000_000
DECODAGE_A_PART_MAX = MEMOIRE_MAX // 2
# Un JPEG en relit toutes ses données à chaque balayage : une photo en a une dizaine au plus.
BALAYAGES_MAX = 100

# Les causes : celles des photos qui ne sortent pas, puis ce qui n'est pas une photo.
PERTES = {"format": "format d'image illisible", "abimee": "image abîmée dans le PDF", "trop_grande": "image trop grande",
          "temps": "pas traitées à temps", "occupe": "un autre PDF en cours de traitement"}
AUTRES = {"petite": "petites images, logos ou icônes", "grise": "images en noir et blanc, plans ou masques",
          "double": "photos en double", "partout": "logos ou bandeaux répétés sur les pages", "carte": "cartes ou plans"}
FORMATS = {"/DCTDecode": "JPEG", "/DCT": "JPEG", "/JPXDecode": "JPEG2000"}
CLE = re.compile(r"o\d{1,9}(\.\d{1,5})?")

Image.MAX_IMAGE_PIXELS = PIXELS_MAX


@dataclass
class Trouvee:
    """Une photo du PDF : la clé de son objet (« o12 »), ses dimensions."""

    cle: str
    largeur: int
    hauteur: int


@dataclass
class Inventaire:
    photos: list[Trouvee] = field(default_factory=list)
    ecartees: Counter = field(default_factory=Counter)  # ce qui n'est pas une photo, par cause (AUTRES)
    perdues: Counter = field(default_factory=Counter)  # les photos qui ne sortiront pas, par cause (PERTES)
    cartes: list[Trouvee] = field(default_factory=list)  # les cartes et plans (comptés aussi dans ecartees["carte"])


class _Plafond(Exception):
    """Un flux de contenu au-delà de FLUX_MAX, FLUX_TOTAL_MAX ou OPERATIONS_MAX."""


@dataclass
class _Dessins:
    """Ce que les pages dessinent : les images dans l'ordre des pages puis du flux, chacune une fois ; les masques
    qu'elles désignent ; sur combien de pages lues chacune est dessinée ; combien de pages se sont lues."""

    images: list[IndirectObject] = field(default_factory=list)
    masques: set = field(default_factory=set)
    presence: Counter = field(default_factory=Counter)
    lues: int = 0


def _r(v):
    return v.get_object() if isinstance(v, IndirectObject) else v


def _cause(e: BaseException) -> str:
    """La cause (PERTES) d'une erreur sur une image. Sous la mémoire plafonnée du processus à part, une allocation refusée
    est une image trop grande, pas une image abîmée : MemoryError, ou l'erreur « out of memory » d'un décodeur de Pillow."""
    if isinstance(e, ValueError) and str(e) in PERTES:
        return str(e)
    if isinstance(e, MemoryError) or (isinstance(e, OSError) and "memory" in str(e).lower()):
        return "trop_grande"
    return "abimee"


def _ouvrir(source: bytes | Path) -> PdfReader:
    """Le PDF ouvert par pypdf, déchiffré s'il s'ouvre sans mot de passe ; ValueError sinon. Un fichier se lit sur le
    disque au fil de l'eau. Un PDF sans table de références lisible (coupé, mal écrit) se relit en reconstruisant la
    table d'après ses objets : c'est seulement alors qu'il est copié en mémoire."""

    def lire(flux) -> PdfReader:
        return PdfReader(flux, strict=False)

    try:
        # Un fichier ouvert, ou un BufferedReader : jamais getbuffer, que pypdf appelle sur un BytesIO et qui le recopie.
        lecteur = lire(open(source, "rb") if isinstance(source, Path) else io.BufferedReader(io.BytesIO(source)))
    except Exception:  # noqa: BLE001 - pypdf lève de tout sur un PDF abîmé
        try:
            donnees = source.read_bytes() if isinstance(source, Path) else source
            lecteur = lire(io.BufferedReader(io.BytesIO(donnees + b"\nstartxref\n0\n%%EOF\n")))
        except Exception:  # noqa: BLE001
            raise Refus(ABIME) from None
    if lecteur.is_encrypted:
        try:
            ouvert = lecteur.decrypt("")
        except Exception:  # noqa: BLE001 - chiffrement par certificat, ou inconnu
            raise Refus(MOT_DE_PASSE) from None
        if not ouvert:
            raise Refus(MOT_DE_PASSE)
    return lecteur


def _vrai(v) -> bool:
    v = _r(v)
    return v is not None and not isinstance(v, NullObject) and v == True  # noqa: E712 - BooleanObject se compare à True


def _masques(ob: DictionaryObject) -> set:
    """Les masques (SMask, Mask) qu'une image désigne : ce sont des images, mais pas des photos."""
    refs = (ob.raw_get(m) if m in ob else None for m in ("/SMask", "/Mask"))
    return {(x.idnum, x.generation) for x in refs if isinstance(x, IndirectObject)}


def _nombre(v, defaut=None):
    v = _r(v)
    try:
        return int(v)
    except (TypeError, ValueError):
        return defaut


def _donnees(ob: StreamObject) -> bytes:
    """Le flux d'une image, ses filtres défaits. Sans filtre, tel quel (pypdf 7.2 refuse un flux sans /Filter)."""
    return decode_stream_data(ob) if _filtres(ob) else bytes(ob._data or b"")


def _filtres(ob: DictionaryObject) -> list[str]:
    f = _r(ob.get("/Filter"))
    if isinstance(f, ArrayObject):
        return [str(_r(x)) for x in f]
    return [str(f)] if f is not None and not isinstance(f, NullObject) else []


@dataclass
class Espace:
    """L'espace de couleurs d'une image : le mode de Pillow, le nombre de composantes, la palette d'une image indexée
    (en RVB), et s'il faut inverser (une séparation : 1 veut dire l'encre pleine)."""

    mode: str | None  # "RGB", "L", "CMYK", "LAB", "P", ou None si inconnu
    composantes: int
    palette: bytes | None = None
    inverse: bool = False


def _palette_rgb(base: Espace, table: bytes, n: int) -> bytes:
    """La palette d'une image indexée, refaite en RVB d'après son espace de base."""
    if base.mode == "RGB":
        return table[:3 * n].ljust(3 * n, b"\0")
    if base.mode == "L":
        return b"".join(bytes((v, v, v)) for v in table[:n].ljust(n, b"\0"))
    if base.mode in ("CMYK", "LAB"):
        im = Image.frombytes(base.mode, (n, 1), table[:base.composantes * n].ljust(base.composantes * n, b"\0"))
        return _en_rgb(im).tobytes()
    raise ValueError("format")


def _espace(cs, profondeur: int = 0) -> Espace:
    cs = _r(cs)
    if profondeur > 4:
        return Espace(None, 0)
    if isinstance(cs, NameObject):
        return {"/DeviceRGB": Espace("RGB", 3), "/CalRGB": Espace("RGB", 3), "/DeviceGray": Espace("L", 1),
                "/CalGray": Espace("L", 1), "/DeviceCMYK": Espace("CMYK", 4), "/G": Espace("L", 1),
                "/RGB": Espace("RGB", 3), "/CMYK": Espace("CMYK", 4)}.get(str(cs), Espace(None, 0))
    if not isinstance(cs, ArrayObject) or not cs:
        return Espace(None, 0)
    famille = str(_r(cs[0]))
    if famille in ("/CalRGB", "/CalGray") and len(cs) == 1:
        return _espace(cs[0], profondeur + 1)
    if famille == "/CalRGB":
        return Espace("RGB", 3)
    if famille == "/CalGray":
        return Espace("L", 1)
    if famille == "/Lab":
        return Espace("LAB", 3)
    if famille == "/ICCBased" and len(cs) > 1:
        flux = _r(cs[1])
        n = _nombre(flux.get("/N")) if isinstance(flux, DictionaryObject) else None
        if n is None and isinstance(flux, DictionaryObject) and "/Alternate" in flux:
            return _espace(flux["/Alternate"], profondeur + 1)
        return {1: Espace("L", 1), 3: Espace("RGB", 3), 4: Espace("CMYK", 4)}.get(n, Espace(None, 0))
    if famille in ("/Indexed", "/I") and len(cs) >= 4:
        base = _espace(cs[1], profondeur + 1)
        n = (_nombre(cs[2], 255) or 0) + 1
        table = _r(cs[3])
        if isinstance(table, StreamObject):
            try:
                table = table.get_data()
            except Exception:  # noqa: BLE001 - pypdf lève de tout sur un flux abîmé
                return Espace(None, 0)
        elif hasattr(table, "original_bytes"):
            table = table.original_bytes
        elif isinstance(table, str):
            table = table.encode("latin-1")
        if base.mode is None or not isinstance(table, bytes | bytearray) or not 1 <= n <= 256:
            return Espace(None, 0)
        try:
            return Espace("P", 1, _palette_rgb(base, bytes(table), n))
        except ValueError:
            return Espace(None, 0)
    if famille == "/Separation":
        return Espace("L", 1, inverse=True)
    if famille == "/DeviceN" and len(cs) > 1 and isinstance(_r(cs[1]), ArrayObject):
        n = len(_r(cs[1]))
        return Espace("CMYK", 4) if n == 4 else Espace("L", 1, inverse=True) if n == 1 else Espace(None, n)
    return Espace(None, 0)


def _decode_inverse(ob: DictionaryObject, composantes: int) -> bool:
    """/Decode [1 0 …] : les valeurs sont à lire à l'envers."""
    d = _r(ob.get("/Decode"))
    if not isinstance(d, ArrayObject) or len(d) < 2:
        return False
    try:
        return float(_r(d[0])) > float(_r(d[1]))
    except (TypeError, ValueError):
        return False


def _en_rgb(im: Image.Image) -> Image.Image:
    if im.mode == "RGB":
        return im
    if im.mode == "LAB":
        lab, srgb = ImageCms.createProfile("LAB"), ImageCms.createProfile("sRGB")
        return ImageCms.applyTransform(im, ImageCms.buildTransform(lab, srgb, "LAB", "RGB"))
    if im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info):
        im = im.convert("RGBA")
        fond = Image.new("RGB", im.size, (255, 255, 255))
        fond.paste(im, mask=im.getchannel("A"))
        return fond
    if im.mode.startswith("I;16"):
        im = im.convert("I")  # point ne lit pas le 16 bits gros-boutiste (I;16B)
    if im.mode in ("I", "F"):
        im = im.point(lambda v: v / 256).convert("L") if im.mode != "F" else im.convert("L")
    return im.convert("RGB")


def _pixels(ob: DictionaryObject, donnees: bytes, espace: Espace, largeur: int, hauteur: int, bpc: int) -> Image.Image:
    """Une image en pixels bruts (après Flate, LZW, RunLength ou rien), selon son espace et ses bits par composante."""
    if largeur <= 0 or hauteur <= 0:
        raise ValueError("abimee")
    if largeur * hauteur > PIXELS_BRUTS_MAX:
        raise ValueError("trop_grande")
    if espace.mode is None:
        raise ValueError("format")
    n = espace.composantes
    if bpc == 16:
        donnees = donnees[::2]  # l'octet de poids fort : 8 bits suffisent pour une photo
        bpc = 8
    if espace.mode == "P":
        brut = {8: "P", 4: "P;4", 2: "P;2", 1: "P;1"}.get(bpc)
    elif espace.mode == "L":
        brut = {8: "L", 4: "L;4", 2: "L;2", 1: "1"}.get(bpc)
    else:
        brut = espace.mode if bpc == 8 else None
    if brut is None:
        raise ValueError("format")
    ligne = (largeur * n * bpc + 7) // 8
    attendu = ligne * hauteur
    if len(donnees) < attendu:
        if len(donnees) < attendu // 2:
            raise ValueError("abimee")
        donnees = donnees.ljust(attendu, b"\0")  # une fin de flux coupée : le bas de l'image en noir
    im = Image.frombytes(espace.mode if espace.mode != "L" or bpc != 1 else "1", (largeur, hauteur), donnees, "raw", brut)
    if espace.mode == "P":
        im.putpalette(espace.palette)
    elif espace.inverse != _decode_inverse(ob, n):
        im = ImageOps.invert(im) if im.mode in ("L", "RGB") else im.point(lambda v: 255 - v)
    return im


def _ouvrir_image(donnees: bytes, format: str, declaree: tuple[int, int] | None = None) -> Image.Image:
    """Une image compressée ouverte sans être décodée, par le seul lecteur de son format (JPEG, JPEG2000, PNG).
    ValueError : trop grande (un JPEG 2000 au-delà de PIXELS_MAX, un PNG aussi), ou abîmée (un JPEG 2000 dont la taille
    réelle s'écarte de plus du double de celle que le PDF déclare)."""
    try:
        if format == "JPEG":
            im = JpegImagePlugin.JpegImageFile(io.BytesIO(donnees))  # sans le seuil d'Image.open : draft réduira
        elif format == "JPEG2000":
            im = Jpeg2KImagePlugin.Jpeg2KImageFile(io.BytesIO(donnees))
        elif format == "PNG":
            im = PngImagePlugin.PngImageFile(io.BytesIO(donnees))
        else:
            raise ValueError("format")
    except Exception as e:  # noqa: BLE001 - un en-tête illisible ; MemoryError comprise
        raise ValueError(_cause(e)) from None
    l, h = im.size
    if l <= 0 or h <= 0:
        raise ValueError("abimee")
    if format != "JPEG" and l * h > PIXELS_MAX:
        raise ValueError("trop_grande")
    if format == "JPEG2000" and declaree and all(x > 0 for x in declaree):
        dl, dh = declaree
        if l > 2 * dl or dl > 2 * l or h > 2 * dh or dh > 2 * h:
            raise ValueError("abimee")
    return im


def _draft(im: Image.Image, cote: int) -> None:
    """Un JPEG réduit dès le décodage (au demi, au quart ou au huitième), sans descendre sous ce que `cote` pixels de
    long en garderont : la cible a les proportions de l'image (draft garde ses deux côtés au-dessus de la cible ; vers un
    carré, une photo de 6000 × 4000 pixels ne se réduirait pas pour 2400)."""
    l, h = im.size
    im.draft(None, (cote, max(1, cote * h // l)) if l >= h else (max(1, cote * l // h), cote))


def _charger(im: Image.Image, cote: int | None) -> Image.Image:
    """L'image décodée, déjà réduite vers `cote` pixels quand son format le permet (draft pour un JPEG, reduce pour un JPEG
    2000), jamais au-delà de PIXELS_MAX pixels. ValueError("trop_grande"|"abimee") : un JPEG tronqué est abîmé."""
    try:
        l, h = im.size
        if cote and isinstance(im, JpegImagePlugin.JpegImageFile):
            _draft(im, cote)
            l, h = im.size
        elif cote and isinstance(im, Jpeg2KImagePlugin.Jpeg2KImageFile):
            k = 0
            while k < 4 and max(im.size) >> (k + 1) >= cote:
                k += 1
            if k:
                im.reduce = k
                l, h = (l + (1 << k) - 1) >> k, (h + (1 << k) - 1) >> k
        if l * h > PIXELS_MAX:
            raise ValueError("trop_grande")
        im.load()
    except Exception as e:  # noqa: BLE001 - un JPEG tronqué, un flux que Pillow ne décode pas, la mémoire refusée
        raise ValueError(_cause(e)) from None
    return im


def format_de(octets: bytes) -> str | None:
    """Le format d'une photo reçue, d'après ses premiers octets : JPEG ou PNG."""
    return "JPEG" if octets[:3] == b"\xff\xd8\xff" else "PNG" if octets[:8] == b"\x89PNG\r\n\x1a\n" else None


def _octets_par_pixel(mode: str) -> int:
    """Ce qu'un pixel occupe une fois décodé par Pillow : 1 octet en gris ou en palette, 2 en gris 16 bits, 4 sinon (le
    RVB aussi)."""
    return 1 if mode in ("1", "L", "P") else 2 if mode.startswith("I;16") else 4


def _segments(jpeg: bytes) -> list[tuple[int, int, int]] | None:
    """Les segments d'un JPEG jusqu'à sa fin (EOI comprise) : (marqueur, début, fin), les données d'un balayage comprises
    dans son segment SOS. None s'il ne se lit pas jusqu'au bout : un octet en trop entre deux segments, une longueur qui
    déborde, pas de fin."""
    if jpeg[:2] != b"\xff\xd8":
        return None
    segments, i, n = [], 2, len(jpeg)
    while i + 2 <= n:  # la fin (FFD9) tient sur les deux derniers octets
        if jpeg[i] != 0xFF:
            return None
        m = jpeg[i + 1]
        if m == 0xFF:  # un octet de remplissage
            i += 1
            continue
        if m == 0xD9:
            segments.append((m, i, i + 2))
            return segments
        if 0xD0 <= m <= 0xD7 or m == 0x01:
            segments.append((m, i, i + 2))
            i += 2
            continue
        if i + 4 > n:
            return None
        longueur = int.from_bytes(jpeg[i + 2:i + 4], "big")
        fin = i + 2 + longueur
        if longueur < 2 or fin > n:
            return None
        if m == 0xDA:  # les données du balayage : jusqu'au prochain marqueur qui n'en fait pas partie
            j = fin
            while True:
                j = jpeg.find(b"\xff", j)
                if j < 0 or j + 1 >= n:
                    return None
                suivant = jpeg[j + 1]
                if suivant == 0x00 or 0xD0 <= suivant <= 0xD7 or suivant == 0xFF:
                    j += 1 if suivant == 0xFF else 2
                    continue
                break
            fin = j
        segments.append((m, i, fin))
        i = fin
    return None


def _balayages(jpeg: bytes) -> int:
    """Le nombre de balayages (SOS) d'un JPEG ; s'il ne se lit pas jusqu'au bout, ses marqueurs SOS comptés tels quels."""
    segments = _segments(jpeg)
    return sum(1 for s in segments if s[0] == 0xDA) if segments is not None else jpeg.count(b"\xff\xda")


def _cout(im: Image.Image, cote: int | None, balayages: int = 1) -> int:
    """Les octets que décoder `im` (ouverte, pas encore décodée) demande, réduite vers `cote` : l'image décodée, et pour un
    JPEG progressif, ou en plusieurs balayages, tous ses coefficients (2 octets chacun), que libjpeg garde en entier quelle
    que soit la réduction (mesuré le 06.12.2026 : un JPEG gris progressif de 16 000 pixels de côté, 1 Mo, montait à
    620 Mo ; un JPEG séquentiel de 12 000 pixels, une composante par balayage, à 1 Go)."""
    cout = 0
    if isinstance(im, JpegImagePlugin.JpegImageFile):
        l, h = im.size
        if (im.info.get("progressive") or balayages > 1) and im.layer:
            hmax, vmax = max(c[1] for c in im.layer) or 1, max(c[2] for c in im.layer) or 1
            cout += 2 * sum(-(-l * c[1] // hmax) * -(-h * c[2] // vmax) for c in im.layer)
        if cote:
            _draft(im, cote)
    return cout + im.width * im.height * _octets_par_pixel(im.mode)


def cout_photo(octets: bytes, cote: int | None) -> int | None:
    """Ce que décoder une photo reçue (JPEG ou PNG) demande, réduite vers `cote`, d'après ses seuls en-têtes et marqueurs
    (rien n'est décodé) ; None si elle ne s'ouvre pas, n'est ni JPEG ni PNG, annonce plus de PIXELS_MAX pixels sans
    pouvoir se réduire (un PNG), ou porte plus de BALAYAGES_MAX balayages (chacun se relit en entier : un JPEG de 300 Ko
    à 20 000 balayages prenait 27 secondes de processeur)."""
    try:
        fmt = format_de(octets)
        balayages = _balayages(octets) if fmt == "JPEG" else 1
        if balayages > BALAYAGES_MAX:
            return None
        return _cout(_ouvrir_image(octets, fmt or ""), cote, balayages)
    except Exception:  # noqa: BLE001 - un en-tête illisible
        return None


def _masque(ob: DictionaryObject, im: Image.Image) -> Image.Image:
    """Une photo à masque doux (SMask) : posée sur du blanc, comme sur la page. Un masque tout opaque ne change rien.
    Le masque se contrôle comme la photo : jamais décodé au-delà de PIXELS_MAX, réduit vers la taille de la photo."""
    sm = _r(ob.get("/SMask"))
    if not isinstance(sm, StreamObject):
        return im
    try:
        l, h = _nombre(sm.get("/Width"), 0), _nombre(sm.get("/Height"), 0)
        filtres = _filtres(sm)
        fmt = FORMATS.get(filtres[-1] if filtres else "")
        if not l or not h or (fmt is None and l * h > PIXELS_BRUTS_MAX):
            return im
        donnees = _donnees(sm)
        if fmt == "JPEG" and _balayages(donnees) > BALAYAGES_MAX:
            raise MemoryError  # un masque qui se relirait des centaines de fois : la photo, trop grande, ne sort pas
        if fmt:
            masque = _charger(_ouvrir_image(donnees, fmt, (l, h)), max(im.size)).convert("L")
        else:
            masque = _pixels(sm, donnees, Espace("L", 1), l, h, _nombre(sm.get("/BitsPerComponent"), 8))
        del donnees
        if masque.getextrema()[0] >= 250:
            return im
        if masque.size != im.size:
            masque = masque.resize(im.size)
        fond = Image.new("RGB", im.size, (255, 255, 255))
        fond.paste(_en_rgb(im), mask=masque.convert("L"))
        return fond
    except MemoryError:
        raise ValueError("trop_grande") from None
    except Exception:  # noqa: BLE001 - un masque illisible, ou trop grand : la photo sans lui
        return im


def _jpeg(im: Image.Image, maximum: int, cote: int, qualite: int = 88) -> bytes:
    """En JPEG (RVB), au plus `cote` pixels de long et `maximum` octets : la qualité baisse, puis la taille."""
    im = _en_rgb(im)
    if max(im.size) > cote:
        im = im.copy()
        im.thumbnail((cote, cote), Image.Resampling.LANCZOS)
    while True:
        b = io.BytesIO()
        im.save(b, "JPEG", quality=qualite, optimize=False, comment=b"")  # jamais le commentaire de l'image lue (im.info)
        if b.tell() <= maximum or max(im.size) <= 64:
            return b.getvalue()
        if qualite > 70:
            qualite -= 9
        else:
            im = im.resize((max(1, im.width * 3 // 4), max(1, im.height * 3 // 4)), Image.Resampling.LANCZOS)


def _photo_recue(octets: bytes, cote: int) -> Image.Image:
    """Une photo reçue (JPEG ou PNG) décodée, réduite vers `cote` pixels dès le décodage (un PNG ne se réduit qu'après :
    les copies qui suivent sont petites) et redressée (son orientation EXIF, celle du téléphone). Seulement dans le
    processus à part (tâche « recues »)."""
    im = _charger(_ouvrir_image(octets, format_de(octets) or ""), cote)
    try:
        if max(im.size) > cote:
            im.thumbnail((cote, cote), Image.Resampling.LANCZOS)
        return ImageOps.exif_transpose(im, in_place=True) or im
    except Exception as e:  # noqa: BLE001 - la mémoire refusée
        raise ValueError(_cause(e)) from None


CLE_RECUE = re.compile(r"r\d{1,4}")


async def poser_recue(octets: bytes | None, dossier: Path, cle: str, maximum: int, cote: int) -> bytes | str | None:
    """Une photo reçue, triée d'après ses seuls en-têtes (rien n'est décodé dans l'agent) : telle quelle (ses octets) si
    elle pèse au plus `maximum` et se décode légèrement (DECODAGE_MAX) ; sinon posée dans `dossier` sous `cle`, pour que
    reduire_posees la réduise dans le processus à part (rend `cle`) ; None si elle ne se lit pas ou annonce trop
    (DECODAGE_A_PART_MAX, BALAYAGES_MAX)."""
    if not octets or format_de(octets) is None:
        return None
    cout = await asyncio.to_thread(cout_photo, octets, cote)
    if cout is None or cout > DECODAGE_A_PART_MAX:
        return None
    if len(octets) <= maximum and cout <= DECODAGE_MAX:
        return octets
    await asyncio.to_thread((dossier / f"{cle}.img").write_bytes, octets)
    return cle


async def reduire_posees(dossier: Path, cles: list[str], maximum: int, cote: int, qualite: int = 88, *,
                         causes: dict[str, str | None] | None = None, echeance: float | None = None,
                         srgb: bool = False) -> dict[str, bytes | None]:
    """Les photos posées par poser_recue, réduites en JPEG (au plus `maximum` octets et `cote` pixels) dans le processus à
    part, d'un passage, avec ses limites et son échéance (`echeance` secondes de travail, ECHEANCE sans elle) ; None pour celles qui
    n'y passent pas. `causes`, s'il est donné, reçoit la cause de chacune (None si elle est sortie ; « occupe » ou
    « temps » : le processus n'a pas eu son tour ou son temps, la faute n'est pas la sienne). `srgb` : converties de leur
    profil de couleurs en sRGB (la fiche) ; sinon le profil est perdu sans conversion, comme avant."""
    if not cles:
        return {}
    b = await _travail({"tache": "recues", "dossier": str(dossier), "maximum": maximum, "cote": cote, "qualite": qualite,
                        **({"srgb": True} if srgb else {})}, cles, echeance=echeance)
    if causes is not None:
        causes.update({c: b.causes.get(c, "abimee") for c in cles})
    sortie = {}
    for c in cles:
        f = dossier / f"{c}.jpg"
        sortie[c] = await asyncio.to_thread(f.read_bytes) if b.causes.get(c) is None and f.exists() else None
    return sortie


async def photos_recues(photos: list[bytes | None], maximum: int, cote: int, qualite: int = 88) -> list[bytes | None]:
    """Des photos reçues déjà en mémoire, chacune sous `maximum` octets et `cote` pixels : telles quelles quand elles y
    tiennent, sinon réduites dans le processus à part (un passage pour toutes) ; None pour celles qui ne passent pas."""
    with tempfile.TemporaryDirectory(prefix=PREFIXE) as d:
        posees = [await poser_recue(o, Path(d), f"r{i}", maximum, cote) for i, o in enumerate(photos)]
        reduites = await reduire_posees(Path(d), [x for x in posees if isinstance(x, str)], maximum, cote, qualite)
        return [reduites.get(x) if isinstance(x, str) else x for x in posees]


async def photo_recue(octets: bytes, maximum: int, cote: int) -> bytes | None:
    """Une photo reçue sous `maximum` octets et `cote` pixels (photos_recues)."""
    return (await photos_recues([octets], maximum, cote))[0]


async def vignettes_recues(photos: list[bytes | None]) -> list[bytes | None]:
    """Les vignettes de photos reçues (VIGNETTE pixels, 200 Ko au plus), faites dans le processus à part."""
    with tempfile.TemporaryDirectory(prefix=PREFIXE) as d:
        posees = [await poser_recue(o, Path(d), f"r{i}", 0, VIGNETTE) for i, o in enumerate(photos)]
        reduites = await reduire_posees(Path(d), [x for x in posees if isinstance(x, str)], 200_000, VIGNETTE, 75)
        return [reduites.get(x) if isinstance(x, str) else None for x in posees]


# Les segments d'un JPEG gardés tels quels : JFIF (APP0, sans sa miniature), le profil de couleurs (APP2 ICC_PROFILE) et
# Adobe (APP14, qui dit comment lire les couleurs). Les autres APPn (EXIF et son lieu, XMP, IPTC, MPF, la miniature JFXX)
# et les commentaires partent.
_APP_GARDES = {0xE0: b"JFIF\0", 0xE2: b"ICC_PROFILE\0", 0xEE: b"Adobe"}


def _sans_metadonnees(jpeg: bytes) -> bytes | None:
    """Le JPEG sans ses métadonnées, sans le réencoder : les segments APPn et COM retirés (sauf _APP_GARDES), la miniature
    du segment JFIF retirée, et rien après la fin de l'image (EOI). None s'il ne se lit pas jusqu'au bout : il faut alors
    le réencoder. L'orientation n'est pas perdue : un JPEG ne part tel quel que sans orientation EXIF (_image). Le profil
    de couleurs reste : la fiche ne fait partir ainsi qu'un JPEG au profil reconnu (fiche._entete, profil_icc_reconnu)."""
    segments = _segments(jpeg)
    if segments is None:
        return None
    sortie = [b"\xff\xd8"]
    for m, debut, fin in segments:
        segment = jpeg[debut:fin]
        if 0xE0 <= m <= 0xEF or m == 0xFE:
            if m not in _APP_GARDES or not segment[4:].startswith(_APP_GARDES[m]):
                continue
            if m == 0xE0:
                if len(segment) < 18:
                    continue
                segment = b"\xff\xe0\x00\x10" + segment[4:16] + b"\x00\x00"  # sans miniature : 0 × 0 pixels
        sortie.append(segment)
    return b"".join(sortie)


def profil_icc(jpeg: bytes) -> bytes | None:
    """Le profil de couleurs d'un JPEG (ses segments APP2 ICC_PROFILE, remis dans l'ordre), lu dans ses seuls marqueurs ;
    b"" s'il n'en a pas ; None s'il ne se lit pas jusqu'au bout ou si ses morceaux ne se suivent pas."""
    segments = _segments(jpeg)
    if segments is None:
        return None
    morceaux = {}
    for m, debut, fin in segments:
        if m == 0xE2 and jpeg[debut + 4:debut + 16] == b"ICC_PROFILE\0" and fin - debut >= 18:
            morceaux[jpeg[debut + 16]] = jpeg[debut + 18:fin]
    if not morceaux:
        return b""
    if sorted(morceaux) != list(range(1, len(morceaux) + 1)):
        return None
    return b"".join(morceaux[k] for k in sorted(morceaux))


# Les profils de couleurs qu'une fiche garde tels quels (relecture du 16.12.2026) : sRGB IEC61966-2.1 (HP, celui de la
# plupart des appareils et logiciels) et Display P3 (Apple, celui des iPhone), et rien d'autre dans leurs textes que ce que
# ces profils portent d'origine. Un profil garde sinon son copyright et parfois le nom de l'appareil, qui viennent de la
# photo : la fiche anonyme n'en porte rien ; la photo passe alors par le processus à part, qui la convertit en sRGB.
PROFILS_GARDES = {"sRGB IEC61966-2.1", "Display P3"}
_TEXTES_DE_PROFIL = {b"dmnd": {"IEC http://www.iec.ch"}, b"dmdd": {"IEC 61966-2.1 Default RGB colour space - sRGB"},
                     b"vued": {"Reference Viewing Condition in IEC61966-2.1"}}
_COPYRIGHT_DE_PROFIL = re.compile(r"(Copyright\s+(\(c\)\s+)?)?(\d{4}\s+)?(Apple Inc\.|Hewlett-Packard Company|Google Inc\.)(,?\s+\d{4})?")


def _texte_icc(t: bytes) -> str | list[str] | None:
    """Le texte d'une balise d'un profil (desc, text ou mluc, toutes ses langues), None si elle n'est pas du texte."""
    genre = t[:4]
    if genre == b"text":
        return t[8:].split(b"\0", 1)[0].decode("latin-1")
    if genre == b"desc" and len(t) >= 12:
        n = int.from_bytes(t[8:12], "big")
        return t[12:12 + n].split(b"\0", 1)[0].decode("latin-1")
    if genre == b"mluc" and len(t) >= 16:
        n, taille = int.from_bytes(t[8:12], "big"), int.from_bytes(t[12:16], "big")
        textes = []
        for k in range(min(n, 200)):
            r = t[16 + k * taille:16 + k * taille + 12]
            if len(r) < 12:
                break
            longueur, debut = int.from_bytes(r[4:8], "big"), int.from_bytes(r[8:12], "big")
            textes.append(t[debut:debut + longueur].decode("utf-16-be", "replace"))
        return textes
    return None


def profil_icc_reconnu(icc: bytes) -> bool:
    """Un profil RVB que la fiche peut garder (PROFILS_GARDES) : lu en Python, octet par octet, sans bibliothèque de
    couleurs (rien d'une photo ne se décode dans l'agent)."""
    if len(icc) < 132 or int.from_bytes(icc[:4], "big") != len(icc) or icc[36:40] != b"acsp" or icc[16:20] != b"RGB ":
        return False
    n = int.from_bytes(icc[128:132], "big")
    if n > 100 or 132 + 12 * n > len(icc):
        return False
    textes = {}
    for k in range(n):
        e = icc[132 + 12 * k:144 + 12 * k]
        signature, debut, taille = e[:4], int.from_bytes(e[4:8], "big"), int.from_bytes(e[8:12], "big")
        if debut + taille > len(icc):
            return False
        t = _texte_icc(icc[debut:debut + taille])
        if t is not None:
            textes[signature] = t if isinstance(t, list) else [t]
    if not textes.get(b"desc") or any(t not in PROFILS_GARDES for t in textes[b"desc"]):
        return False
    for signature, t in textes.items():
        if signature == b"desc":
            continue
        if signature == b"cprt":
            if not all(_COPYRIGHT_DE_PROFIL.fullmatch(x.strip()) for x in t):
                return False
        elif not all(x in _TEXTES_DE_PROFIL.get(signature, ()) for x in t):
            return False
    return True


_SRGB = None


def _en_srgb(im: Image.Image) -> Image.Image:
    """Une photo reçue convertie de son profil de couleurs (JPEG APP2, PNG iCCP) vers sRGB, en RVB ; telle quelle si elle
    n'en a pas ou si le profil ne se lit pas. Seulement dans le processus à part (tâche « recues » de la fiche) : le
    profil ne la suit pas (_jpeg ne l'écrit jamais), ses couleurs restent justes."""
    global _SRGB
    icc = im.info.get("icc_profile")
    if not icc:
        return im
    try:
        source = ImageCms.ImageCmsProfile(io.BytesIO(icc))
        if _SRGB is None:
            _SRGB = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB"))
        if im.mode not in ("RGB", "CMYK", "L"):
            im = _en_rgb(im)
        return ImageCms.profileToProfile(im, source, _SRGB, outputMode="RGB") or im
    except Exception:  # noqa: BLE001 - un profil illisible, ou d'un autre espace que l'image : la photo sans conversion
        return im


def _image(ob: StreamObject, cote: int | None, masque: bool = True) -> tuple[Image.Image | None, bytes | None]:
    """(l'image décodée, ou None ; le JPEG d'origine s'il peut partir tel quel). ValueError : sa cause (PERTES). Les
    dimensions se contrôlent avant tout décodage : celles que le PDF déclare pour des pixels bruts, les vraies pour une
    image compressée."""
    filtres = _filtres(ob)
    fmt = FORMATS.get(filtres[-1] if filtres else "")
    largeur, hauteur = _nombre(ob.get("/Width"), 0), _nombre(ob.get("/Height"), 0)
    if fmt is None:
        if largeur <= 0 or hauteur <= 0:
            raise ValueError("abimee")
        if largeur * hauteur > PIXELS_BRUTS_MAX:
            raise ValueError("trop_grande")
    for nom in ("/DecodeParms", "/DP"):  # en référence, ou en tableau de références : pypdf veut du direct
        if nom in ob:
            v = _r(ob[nom])
            ob[NameObject(nom)] = ArrayObject(_r(x) for x in v) if isinstance(v, ArrayObject) else v
    try:
        donnees = _donnees(ob)
    except LimitReachedError:
        raise ValueError("trop_grande") from None
    except Exception as e:  # noqa: BLE001 - MemoryError comprise
        raise ValueError("format" if isinstance(e, NotImplementedError | DependencyError) else _cause(e)) from None
    # Un JPEG se relit en entier à chaque balayage : au-delà de BALAYAGES_MAX, il ne se décode pas, comme une photo reçue.
    if fmt == "JPEG" and _balayages(donnees) > BALAYAGES_MAX:
        raise ValueError("trop_grande")
    if fmt:
        im = _ouvrir_image(donnees, fmt, (largeur, hauteur))
        # Tel quel : un JPEG en couleurs, sans masque ni inversion, qui tient dans un envoi. Pas s'il porte une
        # orientation EXIF : la page ne la suit pas, WhatsApp si ; la photo se réencode alors comme la page la montre.
        try:
            orientation = im.getexif().get(0x0112, 1) if fmt == "JPEG" else 1
        except Exception:  # noqa: BLE001
            orientation = 1
        if fmt == "JPEG" and im.mode == "RGB" and "/SMask" not in ob and not _decode_inverse(ob, 3) and orientation == 1 \
                and len(donnees) <= ENVOI_MAX and im.width * im.height <= PIXELS_MAX:
            # Décodé au huitième, pour rien : un JPEG tronqué ne part pas tel quel (WhatsApp l'afficherait cassé).
            _charger(_ouvrir_image(donnees, "JPEG"), max(1, max(im.size) // 8))
            return None, donnees
        im = _charger(im, cote)
        if im.mode == "CMYK" and _decode_inverse(ob, 4) and not im.info.get("adobe"):
            im = im.point(lambda v: 255 - v)
    else:
        try:
            im = _pixels(ob, donnees, _espace(ob.get("/ColorSpace")), largeur, hauteur, _nombre(ob.get("/BitsPerComponent"), 8))
        except Exception as e:  # noqa: BLE001 - Pillow ne sait pas le lire, ou la mémoire refusée
            raise ValueError(_cause(e)) from None
    del donnees
    return (_masque(ob, im) if masque else im), None


def _carte(ob: StreamObject, espace: Espace, largeur: int, hauteur: int) -> bool:
    """Une image en couleurs indexées est une carte ou un plan si CARTE_COULEURS couleurs couvrent au moins CARTE_PART
    de ses pixels (des aplats). Une photo réduite à une palette garde ses couleurs étalées : elle reste une photo, comme
    toute image qui ne se décode pas ici."""
    try:
        im = _pixels(ob, _donnees(ob), espace, largeur, hauteur, _nombre(ob.get("/BitsPerComponent"), 8))
        h = im.histogram()
    except Exception:  # noqa: BLE001 - abîmée, trop grande, la mémoire refusée : la photo dira sa cause plus tard
        return False
    total = sum(h)
    return bool(total) and sum(sorted(h)[-CARTE_COULEURS:]) >= CARTE_PART * total


class Plaquette:
    """Un PDF ouvert une fois : l'inventaire de ses photos (à la première demande), puis chacune à la demande. Un verrou :
    pypdf lit dans un seul flux. Elle travaille dans le processus à part (PdfRecu) ; les essais l'appellent aussi
    directement."""

    def __init__(self, pdf: bytes | Path):
        self.taille = pdf.stat().st_size if isinstance(pdf, Path) else len(pdf)
        self._r = _ouvrir(pdf)
        self._verrou = threading.Lock()
        self._inventaire: Inventaire | None = None
        self._cartes: dict[bytes, bool] = {}  # une image en couleurs indexées ne se décode qu'une fois, par empreinte

    @property
    def inventaire(self) -> Inventaire:
        with self._verrou:
            if self._inventaire is None:
                self._inventaire = self._inventorier()
            return self._inventaire

    # L'inventaire

    def _oublier(self, ref: IndirectObject) -> None:
        """pypdf garde chaque objet lu : une image lue ne reste pas en mémoire."""
        self._r.resolved_objects.pop((ref.generation, ref.idnum), None)

    def _endroit(self, ref: IndirectObject) -> tuple:
        """L'endroit du fichier qu'une référence désigne : deux numéros d'objet que la table envoie au même endroit sont la
        même image (relecture du 10.12.2026 : quarante numéros vers une image de 24 mégapixels la faisaient décoder
        quarante fois)."""
        dans_un_flux = self._r.xref_objStm.get(ref.idnum) if not ref.generation else None
        if dans_un_flux is not None:
            return ("flux", *dans_un_flux)
        endroit = self._r.xref.get(ref.generation, {}).get(ref.idnum)
        return ("fichier", endroit) if endroit is not None else ("objet", ref.idnum, ref.generation)

    def _declarees(self, res, profondeur: int, vues: set) -> list[IndirectObject]:
        """Les images que des ressources déclarent, formes imbriquées et motifs compris, dessinées ou non : ce que
        reprend une page dont le flux ne se lit pas."""
        res, images = _r(res), []
        if not isinstance(res, DictionaryObject) or profondeur > PROFONDEUR:
            return images
        for famille in ("/XObject", "/Pattern"):
            table = _r(res.get(famille))
            if not isinstance(table, DictionaryObject):
                continue
            for ref in table.values():
                if not isinstance(ref, IndirectObject):
                    continue
                cle = (ref.idnum, ref.generation)
                if cle in vues:
                    continue
                vues.add(cle)
                ob = ref.get_object()
                if not isinstance(ob, DictionaryObject):
                    continue
                if ob.get("/Subtype") == "/Image" and famille == "/XObject":
                    images.append(ref)
                    self._oublier(ref)
                elif "/Resources" in ob:
                    images += self._declarees(ob.get("/Resources"), profondeur + 1, vues)
        return images

    def _flux(self, contenu, budget: dict) -> bytes:
        """Les octets d'un flux de contenu (ou d'un tableau de flux), décompressés sous les plafonds, une ligne par
        morceau : FLUX_MAX pour le tout, retours à la ligne compris. _Plafond au-delà."""
        brut, contenu = contenu, _r(contenu)
        morceaux = list(contenu) if isinstance(contenu, ArrayObject) else [brut]
        if len(morceaux) > 10_000:
            raise _Plafond
        sortie = bytearray()
        for m in morceaux:
            octets = self._morceau(m, budget)
            if octets is None:
                continue
            if len(sortie) + len(octets) + 1 > FLUX_MAX:
                raise _Plafond
            sortie += octets + b"\n"
        return bytes(sortie)

    def _morceau(self, m, budget: dict) -> bytes | None:
        """Les octets d'un flux de contenu, ou None si ce n'en est pas un. Seuls un flux sans filtre et un flux en Flate
        simple se lisent : tout autre filtre (paramètres de décodage, plusieurs filtres, LZW…) se décoderait en entier
        avant d'être mesuré, la page reprend donc ce qu'elle déclare (_Plafond). Chaque flux se décompresse une fois :
        son résultat, ou son refus, se garde (budget["flux"]) ; chaque lecture, la première comme les suivantes, compte
        ses octets dans FLUX_TOTAL_MAX, refus compris, car la page les découpe en opérations à chaque fois."""
        cle = (m.idnum, m.generation) if isinstance(m, IndirectObject) else None
        gardes = budget.setdefault("flux", {})
        if cle is not None and cle in gardes:
            octets = gardes[cle]
            if octets is not None:
                budget["octets"] -= len(octets) + 1
                if budget["octets"] < 0:
                    raise _Plafond
        else:
            m = _r(m)
            if not isinstance(m, StreamObject):
                return None
            octets = self._decompresser(m, budget)
            if cle is not None:
                gardes[cle] = octets
        if octets is None:
            raise _Plafond
        return octets

    @staticmethod
    def _decompresser(m: StreamObject, budget: dict) -> bytes | None:
        """Le flux décompressé, au plus juste (jamais plus que le reste du budget en mémoire), ou None s'il ne se lit pas
        ici ou passe un plafond. Ce qui a été décompressé avant le refus compte dans le budget."""
        reste = min(FLUX_MAX, budget["octets"]) - 1  # le retour à la ligne qui suit le morceau
        if reste < 0:
            return None
        filtres = _filtres(m)
        if not filtres:
            octets = bytes(m._data or b"")
        elif filtres in (["/FlateDecode"], ["/Fl"]) and "/DecodeParms" not in m and "/DP" not in m:
            # Un flux abîmé ne se répare pas : la page reprend ce qu'elle déclare plutôt que ce qu'une réparation en
            # devinerait.
            try:
                octets = zlib.decompressobj().decompress(bytes(m._data or b""), reste + 1)
            except zlib.error:
                return None
        else:
            return None
        budget["octets"] -= min(len(octets), reste + 1) + 1
        return None if len(octets) > reste else octets

    def _dessinees(self, contenu, res, profondeur: int, pile: frozenset, budget: dict, formes: dict) -> list:
        """Les images qu'un flux dessine (Do), chacune une fois, dans l'ordre de leur premier dessin, en descendant dans
        les formes qu'il dessine et dans les motifs qu'il emploie (scn, SCN) ; une forme dessinée plusieurs fois ne se
        lit qu'une fois, et sa liste ne se reprend qu'une fois par flux (dix formes qui en dessinent dix, sur six
        niveaux, donneraient sinon un million d'entrées pour un PDF de 4 Ko). Chaque entrée reprise compte parmi les
        OPERATIONS_MAX. Chaque image : (sa référence, ses masques). Les images en ligne (BI ID EI) ne sont pas des
        objets : jamais des photos ici."""
        res = _r(res)
        if profondeur > PROFONDEUR or not isinstance(res, DictionaryObject):
            return []
        flux = ContentStream(None, self._r)
        flux.set_data(self._flux(contenu, budget))
        operations = flux.operations
        budget["operations"] -= len(operations)
        if budget["operations"] < 0:
            raise _Plafond
        trouvees, vus = {}, set()
        for operandes, operateur in operations:
            if operateur == b"Do":
                famille = "/XObject"
            elif operateur in (b"scn", b"SCN"):
                famille = "/Pattern"
            else:
                continue
            if not operandes or not isinstance(operandes[-1], NameObject):
                continue
            table = _r(res.get(famille))
            if not isinstance(table, DictionaryObject) or operandes[-1] not in table:
                continue
            ref = table.raw_get(operandes[-1])
            if not isinstance(ref, IndirectObject):
                continue
            cle = (ref.idnum, ref.generation)
            if cle in vus:  # déjà reprise dans ce flux : une image, ou une forme (ici, toujours avec les mêmes ressources)
                continue
            vus.add(cle)
            ob = ref.get_object()
            if not isinstance(ob, StreamObject):
                continue
            if famille == "/XObject" and ob.get("/Subtype") == "/Image":
                trouvees.setdefault(cle, (ref, _masques(ob)))
                self._oublier(ref)
                continue
            if cle in pile or not (ob.get("/Subtype") == "/Form" or _nombre(ob.get("/PatternType")) == 1):
                continue
            # Une forme sans ressources emploie celles de qui la dessine (un motif, jamais).
            propres = "/Resources" in ob
            memo = cle if propres else (*cle, id(res))
            if memo not in formes:
                formes[memo] = self._dessinees(ob, ob.get("/Resources") if propres else res, profondeur + 1,
                                               pile | {cle}, budget, formes)
            budget["operations"] -= len(formes[memo])
            if budget["operations"] < 0:
                raise _Plafond
            for image in formes[memo]:
                trouvees.setdefault((image[0].idnum, image[0].generation), image)
        return list(trouvees.values())

    def _images_des_pages(self) -> _Dessins:
        """Les images dessinées sur les pages, dans l'ordre des pages puis de leur flux, formes imbriquées et motifs
        compris : une image déclarée mais jamais dessinée n'en est pas. Une page dont le flux ne se lit pas (abîmé, ou
        au-delà des plafonds) reprend les images que ses ressources déclarent, sans compter parmi les pages lues."""
        d, budget, formes, declarees = _Dessins(), {"octets": FLUX_TOTAL_MAX, "operations": OPERATIONS_MAX}, {}, set()
        vues = set()
        for page in self._r.pages:
            try:
                trouvees = self._dessinees(page.get("/Contents"), page.get("/Resources"), 0, frozenset(), budget, formes)
                d.lues += 1
                d.presence.update({self._endroit(ref) for ref, _ in trouvees})
            except Exception:  # noqa: BLE001 - pypdf lève de tout sur un flux abîmé ; _Plafond aussi
                trouvees = [(ref, set()) for ref in self._declarees(page.get("/Resources"), 0, declarees)]
                for ref, _ in trouvees:
                    try:
                        d.masques.update(_masques(ref.get_object()))
                    finally:
                        self._oublier(ref)
            for ref, masques in trouvees:
                d.masques.update(masques)
                if self._endroit(ref) not in vues:
                    vues.add(self._endroit(ref))
                    d.images.append(ref)
        return d

    def _toutes_les_images(self, masques: set) -> list[IndirectObject]:
        """Sans arbre des pages lisible : toutes les images du fichier, dans l'ordre de leurs numéros, sauf les masques.
        Deux entrées de la table qui désignent le même endroit du fichier ne se lisent qu'une fois."""
        images, endroits = [], set()
        for generation, objets in sorted(self._r.xref.items()):
            for idnum, endroit in sorted(objets.items()):
                if endroit in endroits:
                    continue
                endroits.add(endroit)
                ref = IndirectObject(idnum, generation, self._r)
                try:
                    ob = ref.get_object()
                    if isinstance(ob, StreamObject) and ob.get("/Subtype") == "/Image":
                        masques.update(_masques(ob))
                        images.append(ref)
                except Exception:  # noqa: BLE001
                    pass
                self._oublier(ref)
        return [x for x in images if (x.idnum, x.generation) not in masques]

    def _inventorier(self) -> Inventaire:
        inv = Inventaire()
        try:
            d = self._images_des_pages()
        except Exception:  # noqa: BLE001 - un arbre des pages abîmé
            d = _Dessins()
        refs, partout = d.images, set()
        if refs and d.lues >= PARTOUT_PAGES:
            seuil = max(PARTOUT_PAGES, PARTOUT_PART * d.lues)
            partout = {cle for cle, n in d.presence.items() if n >= seuil}
        if not refs:
            refs = self._toutes_les_images(d.masques)
        empreintes = set()
        for ref in refs:
            if self._endroit(ref) in partout:
                inv.ecartees["partout"] += 1
                continue
            try:
                cause, trouvee, empreinte = self._classer(ref, ref.get_object())
            except Exception:  # noqa: BLE001 - pypdf lève de tout sur un objet abîmé
                cause, trouvee, empreinte = "abimee", None, b""
            finally:
                self._oublier(ref)
            if cause in AUTRES:
                inv.ecartees[cause] += 1
                if cause == "carte" and len(inv.cartes) < CARTES_MAX:
                    inv.cartes.append(trouvee)
            elif cause in PERTES:
                inv.perdues[cause] += 1
            elif empreinte in empreintes:
                inv.ecartees["double"] += 1
            else:
                empreintes.add(empreinte)
                inv.photos.append(trouvee)
        return inv

    def _classer(self, ref: IndirectObject, ob) -> tuple[str | None, Trouvee | None, bytes]:
        """(cause d'écart ou None, la photo, son empreinte) d'après le dictionnaire de l'image, sans la décoder."""
        if not isinstance(ob, StreamObject) or _vrai(ob.get("/ImageMask")):
            return "grise", None, b""
        largeur, hauteur = _nombre(ob.get("/Width"), 0), _nombre(ob.get("/Height"), 0)
        filtres = _filtres(ob)
        dernier = filtres[-1] if filtres else ""
        if dernier in ("/JBIG2Decode", "/CCITTFaxDecode", "/CCF") or _nombre(ob.get("/BitsPerComponent"), 8) == 1:
            return "grise", None, b""
        if largeur <= 0 or hauteur <= 0:
            return "abimee", None, b""
        if min(largeur, hauteur) < MIN_COTE or largeur * hauteur < MIN_PIXELS:
            return "petite", None, b""
        fmt = FORMATS.get(dernier)
        # Un JPEG se décode réduit jusqu'au huitième : 64 fois PIXELS_MAX au plus.
        if largeur * hauteur > {"JPEG": PIXELS_MAX * 64, "JPEG2000": PIXELS_MAX}.get(fmt, PIXELS_BRUTS_MAX):
            return "trop_grande", None, b""
        espace = _espace(ob.get("/ColorSpace")) if fmt is None else None
        if espace is not None and espace.mode is None:
            return "format", None, b""
        cle = f"o{ref.idnum}" + (f".{ref.generation}" if ref.generation else "")
        empreinte = hashlib.sha1(ob._data).digest()
        if espace is not None and espace.mode == "P":
            if empreinte not in self._cartes:
                self._cartes[empreinte] = _carte(ob, espace, largeur, hauteur)
            if self._cartes[empreinte]:
                return "carte", Trouvee(cle, largeur, hauteur), b""
        return None, Trouvee(cle, largeur, hauteur), empreinte

    # Une photo

    def _ref(self, cle: str) -> IndirectObject:
        if not CLE.fullmatch(cle or ""):
            raise ValueError(f"photo inconnue dans ce PDF : {cle}")
        numero, _, generation = cle.removeprefix("o").partition(".")
        return IndirectObject(int(numero), int(generation or 0), self._r)

    def _lire(self, cle: str, faire) -> bytes:
        """Une image du PDF passée à `faire` ; toute erreur la classe dans une cause (PERTES), jamais plus loin."""
        ref = self._ref(cle)
        with self._verrou:
            try:
                ob = ref.get_object()
                if not isinstance(ob, StreamObject):
                    raise ValueError("abimee")
                return faire(ob)
            except Exception as e:  # noqa: BLE001 - un JPEG tronqué, un flux abîmé, la mémoire refusée : cette photo seule
                raise ValueError(_cause(e)) from None
            finally:
                self._oublier(ref)

    def octets(self, cle: str, maximum: int = ENVOI_MAX) -> bytes:
        """Une photo du PDF en JPEG, au plus `maximum` octets, comme la page la montre. ValueError : sa cause (PERTES)."""

        def faire(ob):
            im, tel_quel = _image(ob, COTE_ENVOI)
            if tel_quel is not None:
                propre = _sans_metadonnees(tel_quel)  # None s'il ne se lit pas jusqu'au bout : réencodé, sans métadonnées
                if propre is not None and len(propre) <= maximum:
                    return propre
            if im is None:
                im = _charger(_ouvrir_image(tel_quel, "JPEG"), COTE_ENVOI)
            return _jpeg(im, maximum, COTE_ENVOI)

        return self._lire(cle, faire)

    def vignette(self, cle: str) -> bytes:
        """La photo en petit (VIGNETTE pixels), pour que le modèle choisisse la couverture et l'ordre."""

        def faire(ob):
            im, tel_quel = _image(ob, VIGNETTE)
            if im is None:
                im = _charger(_ouvrir_image(tel_quel, "JPEG"), VIGNETTE)
            return _jpeg(im, 200_000, VIGNETTE, 75)

        return self._lire(cle, faire)


def _reduire(ob: StreamObject, cote: int) -> tuple[bytes, int, int, bool] | None:
    """La copie réduite d'une image lourde, en JPEG : (octets, largeur, hauteur, en gris) ; None si elle ne se réduit pas."""
    if _vrai(ob.get("/ImageMask")) or _nombre(ob.get("/BitsPerComponent"), 8) == 1:
        return None
    try:
        im, tel_quel = _image(ob, cote, masque=False)
        if im is None:
            im = _charger(_ouvrir_image(tel_quel, "JPEG"), cote)
        gris = im.mode in ("L", "1")
        im = im.convert("L") if gris else _en_rgb(im)
        im.thumbnail((cote, cote))
        b = io.BytesIO()
        im.save(b, "JPEG", quality=60, comment=b"")
    except Exception:  # noqa: BLE001 - MemoryError comprise : l'image reste comme elle est
        return None
    if b.tell() >= len(ob._data):
        return None
    return b.getvalue(), im.width, im.height, gris


def _poser(ob: StreamObject, reduite: tuple[bytes, int, int, bool]) -> None:
    donnees, largeur, hauteur, gris = reduite
    ob._data = donnees
    for nom in ("/DecodeParms", "/DP", "/Decode", "/SMaskInData"):
        ob.pop(NameObject(nom), None)
    ob[NameObject("/Filter")] = NameObject("/DCTDecode")
    ob[NameObject("/ColorSpace")] = NameObject("/DeviceGray" if gris else "/DeviceRGB")
    ob[NameObject("/BitsPerComponent")] = NumberObject(8)
    ob[NameObject("/Width")], ob[NameObject("/Height")] = NumberObject(largeur), NumberObject(hauteur)
    ob[NameObject("/Length")] = NumberObject(len(donnees))


def alleger(pdf: bytes | Path, maximum: int, cote: int = 1400, seuil: int = 120_000, echeance: float = ECHEANCE_ALLEGER) -> bytes:
    """Une copie du PDF que le modèle peut lire (moins de `maximum` octets) : ses pages, ses textes et ses images, mais les
    images de plus de `seuil` octets réduites (`cote` pixels, JPEG). Les images se réduisent une à une dans les objets
    que pypdf garde, et celles qui ne changent pas sont oubliées aussitôt ; la copie s'écrit d'après ces objets. Deux
    entrées de la table qui désignent le même endroit ne se lisent qu'une fois, une image déjà réduite (même empreinte)
    ne se réduit pas deux fois, et la réduction s'arrête à IMAGES_MAX images ou `echeance` secondes, pour laisser à la
    copie le temps de s'écrire. ValueError si la copie reste trop lourde."""
    lecteur = _ouvrir(pdf)
    endroits, reduites, faites, fin = set(), {}, 0, time.monotonic() + echeance
    for generation, objets in sorted(lecteur.xref.items()):
        for idnum, endroit in sorted(objets.items()):
            if endroit in endroits or faites >= IMAGES_MAX or time.monotonic() > fin:
                continue
            endroits.add(endroit)
            try:
                ob = IndirectObject(idnum, generation, lecteur).get_object()
            except Exception:  # noqa: BLE001
                continue
            garder = False
            if isinstance(ob, StreamObject) and ob.get("/Subtype") == "/Image" and len(ob._data or b"") >= seuil:
                empreinte = hashlib.sha1(ob._data).digest()
                if empreinte not in reduites:
                    reduites[empreinte] = _reduire(ob, cote)
                    faites += 1
                if reduites[empreinte] is not None:
                    _poser(ob, reduites[empreinte])
                    garder = True
            if not garder:
                lecteur.resolved_objects.pop((generation, idnum), None)
    del reduites
    sortie = io.BytesIO()
    PdfWriter(clone_from=lecteur).write(sortie)
    del lecteur
    gc.collect()  # les objets de pypdf se désignent les uns les autres : sans ramasse-miettes, le PDF resterait
    if sortie.tell() > maximum:
        raise Refus(f"PDF trop lourd pour être lu, même allégé ({sortie.tell() // 1_000_000} Mo)")
    return sortie.getvalue()


# Le processus à part

_VERROUS: weakref.WeakKeyDictionary = weakref.WeakKeyDictionary()
PREFIXE = "megga-pdf-"
OCCUPE = "un autre PDF est en cours de traitement : propose de réessayer dans un moment"
# Les dossiers d'un PdfRecu (ou d'une photo reçue) restés sur le disque plus longtemps que cela sont effacés : ceux d'un
# processus de l'agent arrêté net (le nettoyage ne s'est pas fait).
ORPHELINS = 6 * 3600


def _verrou() -> asyncio.Lock:
    """Un PDF traité à la fois dans le conteneur (deux PDF de 100 Mo ensemble dépasseraient sa mémoire)."""
    boucle = asyncio.get_running_loop()
    if boucle not in _VERROUS:
        _VERROUS[boucle] = asyncio.Lock()
    return _VERROUS[boucle]


@dataclass
class Bilan:
    """Ce qu'un passage du processus a rendu : la fin (le résultat d'une tâche entière), la cause par image (None si elle
    est sortie), et la mémoire de pointe du processus (en octets ; 0 si elle n'est pas connue)."""

    fin: dict | None = None
    causes: dict = field(default_factory=dict)
    memoire: int = 0
    isolement: list = field(default_factory=list)  # les couches qui ont fermé le processus (isolement.isoler)


@dataclass
class Passage:
    """Un passage du processus : son bilan, l'erreur qu'il a dite, l'image en cours s'il est tombé, son code de sortie,
    s'il s'est arrêté sur l'échéance de la tâche (tué pour elle, ou par RLIMIT_CPU), s'il n'a pas eu son tour en
    ATTENTE_MAX (un autre PDF en cours), et le temps de travail qu'il a pris (attente non comprise)."""

    bilan: Bilan
    erreur: str | None = None
    en_cours: str | None = None
    code: int | None = None
    echeance: bool = False
    occupe: bool = False
    duree: float = 0.0


def _environnement() -> dict:
    """Ce que le processus reçoit : jamais les clés du conteneur. Sa mémoire (MEGGA_PDF_MEMOIRE) suit celle de l'agent."""
    env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "TZ") if k in os.environ}
    env["MEGGA_PDF_MEMOIRE"] = str(MEMOIRE_MAX)
    return env


def _cle_valide(cle) -> bool:
    return isinstance(cle, str) and bool(CLE.fullmatch(cle) or CLE_RECUE.fullmatch(cle))


def _entier(v, maximum: int = 1 << 50) -> int:
    """Un entier positif dit par le processus, ou 0."""
    return v if isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= maximum else 0


def _trouvees(lignes) -> list[Trouvee]:
    return [Trouvee(x[0], x[1], x[2]) for x in lignes if isinstance(x, list) and len(x) == 3 and _cle_valide(x[0])
            and CLE.fullmatch(x[0]) and _entier(x[1]) > 0 and _entier(x[2]) > 0] if isinstance(lignes, list) else []


def _inventaire_de(f: dict) -> Inventaire:
    """L'inventaire que le processus a dit, revu : des clés d'objet, des dimensions entières, des causes connues (AUTRES
    pour ce qui est écarté, PERTES pour ce qui est perdu), CARTES_MAX cartes au plus."""

    def compte(v, causes) -> Counter:
        return Counter({k: _entier(n) for k, n in v.items() if k in causes and _entier(n)} if isinstance(v, dict) else {})

    inv = Inventaire(_trouvees(f.get("photos")), compte(f.get("ecartees"), AUTRES), compte(f.get("perdues"), PERTES),
                     _trouvees(f.get("cartes"))[:CARTES_MAX])
    if _entier(f.get("au_dela")):
        inv.perdues["au_dela"] += _entier(f.get("au_dela"))
    return inv


async def _passage(demande: dict, reste: float, par_image: bool) -> Passage:
    """Un passage du processus : son tour attendu (ATTENTE_MAX au plus, hors du temps de travail), puis `reste` secondes
    de travail, ses lignes chacune en DELAI au plus s'il traite des images (`par_image`). Quand l'échéance tombe, ou
    au-delà de DELAI sans nouvelle, ou si le tour est annulé, le processus est tué."""
    bilan, erreur, en_cours = Bilan(), None, None
    verrou = _verrou()
    try:
        await asyncio.wait_for(verrou.acquire(), ATTENTE_MAX)
    except TimeoutError:
        return Passage(bilan, occupe=True)
    debut = time.monotonic()
    fin = debut + reste
    p = None
    try:
        try:
            _proteger_agent()
            # -I : ni variables PYTHON*, ni dossier courant dans le chemin des modules.
            p = await asyncio.create_subprocess_exec(sys.executable, "-I", str(Path(__file__).resolve()), stdin=asyncio.subprocess.PIPE,
                                                     stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
                                                     env=_environnement(), limit=1 << 22)
        except Exception as e:  # noqa: BLE001 - OSError du lancement, protection de l'agent refusée : le passage échoue, pas la fiche
            journal.error("PDF reçu : le processus à part n'a pas pu être lancé (%s)", type(e).__name__)
            return Passage(bilan, LANCEMENT_IMPOSSIBLE)  # le verrou est rendu plus bas
        try:
            p.stdin.write(json.dumps({**demande, "echeance": max(0.0, fin - time.monotonic()),
                                   "landlock_exige": _landlock_exige()}).encode() + b"\n")
            await p.stdin.drain()
            p.stdin.close()
            while True:
                reste = fin - time.monotonic()
                if reste <= 0:
                    break
                try:
                    ligne = await asyncio.wait_for(p.stdout.readline(), min(DELAI, reste) if par_image else reste)
                except ValueError:  # une ligne au-delà de `limit` : le processus ne dit plus rien de sûr, il s'arrête
                    p.kill()
                    break
                if not ligne:
                    break
                try:
                    message = json.loads(ligne)
                except ValueError:
                    continue
                if not isinstance(message, dict):
                    continue
                # Rien de ce que dit le processus ne passe sans contrôle : des clés d'image, des causes connues.
                if "debut" in message:
                    en_cours = message["debut"] if _cle_valide(message["debut"]) else None
                elif "cle" in message:
                    if _cle_valide(message["cle"]):
                        cause = message.get("cause")
                        bilan.causes[message["cle"]] = cause if cause is None or cause in PERTES else "abimee"
                    en_cours = None
                elif "fin" in message:
                    if isinstance(message["fin"], dict):
                        bilan.fin, bilan.memoire = message["fin"], _entier(message.get("memoire"))
                        couches = message.get("isolement")
                        bilan.isolement = [c for c in couches if isinstance(c, str)][:4] if isinstance(couches, list) else []
                elif "erreur" in message:
                    erreur = " ".join(str(message["erreur"]).split())[:300]
            await asyncio.wait_for(p.wait(), max(0.1, min(DELAI, fin - time.monotonic())))
        except (TimeoutError, BrokenPipeError, ConnectionResetError):
            pass
        finally:
            if p.returncode is None:  # l'échéance, DELAI sans nouvelle, ou le tour annulé : le processus ne survit pas
                p.kill()
                await p.wait()
    finally:
        verrou.release()
    if bilan.fin is not None and not _isole(bilan.isolement):
        bilan.fin, erreur = None, NON_ISOLE
    elif erreur == NON_ISOLE:
        journal.error("PDF reçu : le processus à part n'a pas pu s'isoler, il n'a rien traité")
    sigxcpu = getattr(signal, "SIGXCPU", None)
    echeance = bilan.fin is None and (time.monotonic() >= fin or (sigxcpu is not None and p.returncode == -sigxcpu))
    return Passage(bilan, erreur, en_cours, p.returncode, echeance, duree=time.monotonic() - debut)


async def _travail(demande: dict, cles: list[str] | None = None, echec: str = "ce PDF n'a pas pu être traité",
                   echec_temps: str = "ce PDF a pris trop de temps à traiter", echeance: float | None = None) -> Bilan:
    """Une tâche du processus à part, en ECHEANCE secondes de travail au plus (l'attente de son tour n'en est pas). Pour
    des images (`cles`) : s'il tombe (mémoire dépassée, DELAI sans nouvelle) sur l'une d'elles, elle compte comme trop
    grande et un nouveau passage reprend les suivantes, PLANTAGES_MAX fois au plus ; quand l'échéance tombe, les
    restantes comptent comme « temps », l'image en cours comprise (la faute n'est pas la sienne) ; sans tour en
    ATTENTE_MAX, comme « occupe ». ValueError : le PDF lui-même ne se traite pas (`echec`, `echec_temps`, OCCUPE, ou ce
    que le processus en dit). `echeance` : ECHEANCE sans elle, ou moins (la fiche, sous son verrou)."""
    reste = float(ECHEANCE if echeance is None else echeance)
    total = Bilan()
    restantes = list(dict.fromkeys(cles or []))
    for _ in range(PLANTAGES_MAX):
        p = await _passage({**demande, "cles": restantes}, reste, cles is not None)
        reste -= p.duree
        if p.occupe:
            journal.warning("PDF reçu : pas de tour en %s s (un autre PDF en cours)", ATTENTE_MAX)
            if cles is None:
                raise ValueError(OCCUPE)
            for c in [c for c in restantes if c not in total.causes]:
                total.causes[c] = "occupe"
            return total
        total.causes.update(p.bilan.causes)
        total.memoire = max(total.memoire, p.bilan.memoire)
        if p.erreur:
            raise ValueError(p.erreur)
        if p.bilan.fin is not None:
            total.fin, total.isolement = p.bilan.fin, p.bilan.isolement
            return total
        restantes = [c for c in restantes if c not in total.causes]
        if p.echeance or reste <= 0:
            journal.warning("PDF reçu : échéance de la tâche atteinte (code %s, image %s, %d restantes)", p.code, p.en_cours,
                            len(restantes))
            if cles is None:
                raise ValueError(echec_temps)
            for c in restantes:
                total.causes[c] = "temps"
            return total
        journal.warning("PDF reçu : le processus à part s'est arrêté (code %s, image %s)", p.code, p.en_cours)
        if cles is None:
            raise ValueError(echec)
        if p.en_cours in restantes:
            total.causes[p.en_cours] = "trop_grande"
            restantes.remove(p.en_cours)
        if not restantes:
            return total
    for c in restantes:
        total.causes.setdefault(c, "abimee")
    return total


# Les dossiers des PdfRecu encore en mémoire : jamais effacés comme orphelins, quel que soit leur âge (lire une photo ne
# touche pas leur date).
_VIVANTS: weakref.WeakValueDictionary = weakref.WeakValueDictionary()


def nettoyer_orphelins(age: float = ORPHELINS) -> int:
    """Efface les dossiers de PdfRecu restés dans le dossier temporaire plus de `age` secondes, sauf ceux d'un PdfRecu
    encore en mémoire ; rend leur nombre."""
    n, limite = 0, time.time() - age
    try:
        dossiers = list(Path(tempfile.gettempdir()).glob(PREFIXE + "*"))
    except OSError:
        return 0
    for d in dossiers:
        try:
            if str(d) not in _VIVANTS and d.is_dir() and not d.is_symlink() and d.stat().st_mtime < limite:
                shutil.rmtree(d, ignore_errors=True)
                n += 1
        except OSError:
            continue
    return n


class PdfRecu:
    """Un PDF reçu, posé sur le disque (jamais gardé entier en mémoire) et traité dans le processus à part. Les photos
    qui en sortent restent dans son dossier, effacé avec lui (dès qu'il n'est plus désigné)."""

    def __init__(self, pdf: bytes | None = None):
        """`pdf` None : le dossier seul, pour un téléchargement écrit directement dans `chemin` (puis `taille` à poser)."""
        nettoyer_orphelins()
        self._tmp = tempfile.TemporaryDirectory(prefix=PREFIXE)
        self.dossier = Path(self._tmp.name)
        _VIVANTS[str(self.dossier)] = self
        self.chemin = self.dossier / "recu.pdf"
        self.taille = 0
        if pdf is not None:
            self.chemin.write_bytes(pdf)
            self.taille = len(pdf)
        self.memoire = 0  # la mémoire de pointe du processus à part, au dernier passage (pour les mesures)

    def _demande(self, tache: str, **k) -> dict:
        return {"tache": tache, "dossier": str(self.dossier), **k}

    def lire(self) -> bytes:
        return self.chemin.read_bytes()

    @property
    def present(self) -> bool:
        """Le PDF est encore sur le disque (un nettoyage extérieur du dossier temporaire a pu l'effacer)."""
        return self.chemin.exists()

    async def inventorier(self, photos_max: int) -> Inventaire:
        """Les `photos_max` premières photos du PDF ; celles d'au-delà comptent dans perdues (« au_dela »)."""
        b = await _travail(self._demande("inventaire", photos_max=photos_max))
        self.memoire = b.memoire
        return _inventaire_de(b.fin)

    async def vignettes(self, cles: list[str]) -> dict[str, bytes | str]:
        """La vignette de chaque photo, ou la cause qui l'empêche (PERTES)."""
        b = await _travail(self._demande("vignettes"), cles)
        self.memoire = b.memoire
        sortie = {}
        for c in cles:
            f = self.dossier / f"v-{c}.jpg"
            if CLE.fullmatch(c) and b.causes.get(c) is None and f.exists():
                sortie[c] = f.read_bytes()
                f.unlink()
            else:
                sortie[c] = b.causes.get(c) or "abimee"
        return sortie

    def _fichier(self, cle: str) -> Path | None:
        return self.dossier / f"{cle}.jpg" if CLE.fullmatch(cle or "") else None

    async def photos(self, cles: list[str]) -> dict[str, str | None]:
        """Sort les photos (ENVOI_MAX au plus chacune) dans le dossier, celles qui n'y sont pas déjà : la cause de
        chacune, None si elle est sortie."""
        manquantes = [c for c in cles if self._fichier(c) is not None and not self._fichier(c).exists()]
        causes = {}
        if manquantes:
            b = await _travail(self._demande("photos", maximum=ENVOI_MAX), manquantes)
            self.memoire, causes = b.memoire, b.causes
        return {c: None if self._fichier(c) is not None and self._fichier(c).exists() else (causes.get(c) or "abimee")
                for c in cles}

    def photo(self, cle: str) -> bytes:
        return self._fichier(cle).read_bytes()

    async def octets(self, cle: str, maximum: int = ENVOI_MAX, avec: list[str] | tuple = ()) -> bytes:
        """Une photo, sortie au besoin (avec `avec`, les autres photos demandées en même temps : un seul passage pour
        toutes)."""
        if self._fichier(cle) is None:
            raise ValueError(f"photo inconnue dans ce PDF : {cle}")
        cause = (await self.photos(list(dict.fromkeys([cle, *avec]))))[cle]
        if cause:
            raise ValueError(cause)
        o = await asyncio.to_thread(self.photo, cle)
        if len(o) <= maximum:
            return o
        reduite = await photo_recue(o, maximum, COTE_ENVOI)
        if reduite is None:
            raise ValueError("trop_grande")
        return reduite

    async def alleger(self, maximum: int) -> bytes:
        """La copie allégée du PDF (alleger), faite dans le processus à part."""
        b = await _travail(self._demande("alleger", maximum=maximum), echec="PDF trop lourd pour être lu, même allégé",
                           echec_temps="PDF trop long à alléger pour être lu")
        self.memoire = b.memoire
        f = self.dossier / "allege.pdf"
        o = await asyncio.to_thread(f.read_bytes)
        f.unlink()
        return o


_AGENT_PROTEGE = False
_SANS_LANDLOCK_DIT = False
_EXIGE_INCONNUE_DITE: str | None = None  # la dernière valeur refusée de MEGGA_PDF_LANDLOCK_EXIGE, dite au journal


def _proteger_agent() -> None:
    """Une fois par processus de l'agent, avant le premier processus à part : non « dumpable » (noyau/processus.py ;
    déjà fait au démarrage du noyau, refait ici pour l'atelier et les essais qui lancent le processus sans lui)."""
    global _AGENT_PROTEGE
    if not _AGENT_PROTEGE:
        _AGENT_PROTEGE = True
        from noyau.processus import non_dumpable

        non_dumpable()


def _landlock_exige() -> bool:
    """MEGGA_PDF_LANDLOCK_EXIGE : « 1 » exige Landlock (sous Linux, un passage sans Landlock appliqué est refusé,
    NON_ISOLE) ; absente, vide ou « 0 », un noyau sans Landlock se contente de seccomp. Toute autre valeur (« true »,
    « oui »…) est refusée : un avertissement le dit une fois, et l'exigence s'applique quand même, car une faute de frappe
    ne doit pas retirer une protection en silence."""
    global _EXIGE_INCONNUE_DITE
    valeur = os.environ.get("MEGGA_PDF_LANDLOCK_EXIGE", "").strip()
    inconnue = valeur not in ("", "0", "1")
    if inconnue and valeur != _EXIGE_INCONNUE_DITE:
        _EXIGE_INCONNUE_DITE = valeur
        journal.warning("MEGGA_PDF_LANDLOCK_EXIGE=%r : valeur refusée (seulement 1 ou 0) ; Landlock est exigé par prudence", valeur[:20])
    return sys.platform.startswith("linux") and (valeur == "1" or inconnue)


def _isole(couches: list) -> bool:
    """Sous Linux, un passage qui n'a pas dit s'être fermé par seccomp ne compte pas, ni sans Landlock quand
    MEGGA_PDF_LANDLOCK_EXIGE=1 ; sinon, sans Landlock (un noyau plus ancien que 5.13), le journal l'avertit une fois. Les
    couches appliquées sont dites à chaque passage."""
    global _SANS_LANDLOCK_DIT
    if not sys.platform.startswith("linux"):
        return True
    if "seccomp" not in couches:
        journal.error("PDF reçu : le processus à part n'a pas dit s'être isolé (%s)", couches)
        return False
    landlock = any(c.startswith("landlock") for c in couches)
    if not landlock and _landlock_exige():
        journal.error("PDF reçu : Landlock exigé, absent du processus à part (%s)", couches)
        return False
    journal.info("PDF reçu : processus à part isolé par %s", ", ".join(couches))
    if not landlock and not _SANS_LANDLOCK_DIT:
        _SANS_LANDLOCK_DIT = True
        journal.warning("PDF reçu : noyau sans Landlock, le processus à part n'est fermé que par seccomp")
    return True


# /proc/self/status, ouvert avant l'isolement : Landlock ferme ensuite /proc au processus à part.
_STATUT = None


def _memoire_de_pointe() -> int:
    import resource

    # Sous Linux, ru_maxrss garde le pic du processus qui l'a lancé (exec ne le remet pas à zéro) : VmHWM ne compte que
    # celui-ci.
    try:
        if _STATUT is not None:
            _STATUT.seek(0)
            for ligne in _STATUT.read().splitlines():
                if ligne.startswith("VmHWM:"):
                    return int(ligne.split()[1]) * 1024
    except (OSError, ValueError, IndexError):
        pass
    m = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return m if sys.platform == "darwin" else m * 1024  # des octets sous macOS, des kilo-octets sous Linux


def _limiter() -> None:
    """La mémoire, le temps et la priorité du processus à part. RLIMIT_AS borne l'espace d'adresses sous Linux (le
    conteneur) ; macOS ne l'applique pas. RLIMIT_CPU n'est qu'un filet : l'agent le tue à l'échéance de la tâche. En
    priorité basse (nice), il laisse le quart de processeur du conteneur aux conversations ; et le tueur de mémoire de
    Linux l'arrête avant l'agent (oom_score_adj)."""
    try:
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (MEMOIRE_MAX, MEMOIRE_MAX))
    except (ImportError, ValueError, OSError):
        pass
    try:
        import resource

        resource.setrlimit(resource.RLIMIT_CPU, (ECHEANCE + 30, ECHEANCE + 30))
    except (ImportError, ValueError, OSError):
        pass
    try:
        os.nice(10)
    except (AttributeError, OSError):
        pass
    try:  # sous Linux, le tueur de mémoire du conteneur vise ce processus avant l'agent
        with open("/proc/self/oom_score_adj", "w") as f:
            f.write("1000")
    except OSError:
        pass


def _ecrire(fichier: Path, octets: bytes) -> None:
    provisoire = fichier.with_suffix(".tmp")
    provisoire.write_bytes(octets)
    provisoire.replace(fichier)


def _principal() -> None:
    """Le processus à part : une demande JSON sur l'entrée, des lignes JSON en sortie, les images dans le dossier."""
    global _STATUT
    _limiter()
    warnings.simplefilter("error", Image.DecompressionBombWarning)
    couches: list[str] = []

    def dire(**k) -> None:
        if "fin" in k:
            k["isolement"] = couches
        sys.stdout.write(json.dumps(k) + "\n")
        sys.stdout.flush()

    try:
        demande = json.loads(sys.stdin.readline())
        dossier = Path(demande["dossier"])
        try:
            _STATUT = open("/proc/self/status")  # noqa: SIM115 - gardé ouvert jusqu'à la fin du processus
        except OSError:
            _STATUT = None
        try:
            couches = isolement.isoler(dossier)
        except Exception:  # noqa: BLE001 - toute panne de l'isolement (ctypes, struct, noyau) : rien n'est traité
            dire(erreur=NON_ISOLE)
            return
        if demande.get("landlock_exige") is True and not any(c.startswith("landlock") for c in couches):
            dire(erreur=NON_ISOLE)
            return
        chemin, tache = dossier / "recu.pdf", demande["tache"]
        # L'échéance que l'agent a donnée, moins de quoi lui répondre : au-delà, plus aucune image ne commence.
        fin = time.monotonic() + float(demande.get("echeance", ECHEANCE)) - 2
        if tache == "recues":  # des photos reçues, posées par poser_recue
            for cle in demande["cles"]:
                if not CLE_RECUE.fullmatch(str(cle)):
                    dire(cle=cle, cause="abimee")
                    continue
                if time.monotonic() > fin:
                    dire(cle=cle, cause="temps")
                    continue
                dire(debut=cle)
                try:
                    im = _photo_recue((dossier / f"{cle}.img").read_bytes(), int(demande["cote"]))
                    if demande.get("srgb") is True:
                        im = _en_srgb(im)
                    _ecrire(dossier / f"{cle}.jpg", _jpeg(im, int(demande["maximum"]), int(demande["cote"]), int(demande["qualite"])))
                    del im
                    dire(cle=cle, cause=None)
                except Exception as e:  # noqa: BLE001 - MemoryError comprise : cette photo seule
                    dire(cle=cle, cause=_cause(e))
            dire(fin={}, memoire=_memoire_de_pointe())
            return
        if tache == "alleger":
            # Jamais moins d'un quart d'ECHEANCE_ALLEGER pour réduire : sinon la copie resterait lourde pour rien.
            echeance = min(ECHEANCE_ALLEGER, max(ECHEANCE_ALLEGER / 4, fin - time.monotonic() - MARGE_ECRITURE))
            _ecrire(dossier / "allege.pdf", alleger(chemin, int(demande["maximum"]), echeance=echeance))
            dire(fin={}, memoire=_memoire_de_pointe())
            return
        p = Plaquette(chemin)
        if tache == "inventaire":
            inv, n = p.inventaire, int(demande["photos_max"])
            dire(fin={"photos": [[t.cle, t.largeur, t.hauteur] for t in inv.photos[:n]], "au_dela": max(0, len(inv.photos) - n),
                      "ecartees": dict(inv.ecartees), "perdues": dict(inv.perdues),
                      "cartes": [[t.cle, t.largeur, t.hauteur] for t in inv.cartes[:CARTES_MAX]]}, memoire=_memoire_de_pointe())
            return
        for cle in demande["cles"]:
            if not CLE.fullmatch(str(cle)):
                dire(cle=cle, cause="abimee")
                continue
            if time.monotonic() > fin:
                dire(cle=cle, cause="temps")
                continue
            dire(debut=cle)
            try:
                if tache == "vignettes":
                    _ecrire(dossier / f"v-{cle}.jpg", p.vignette(cle))
                else:
                    _ecrire(dossier / f"{cle}.jpg", p.octets(cle, int(demande["maximum"])))
                dire(cle=cle, cause=None)
            except Exception as e:  # noqa: BLE001 - MemoryError comprise : cette image seule
                dire(cle=cle, cause=_cause(e))
        dire(fin={}, memoire=_memoire_de_pointe())
    except Refus as e:
        dire(erreur=str(e))
    except MemoryError:
        dire(erreur="ce PDF est trop lourd à traiter")
    except Exception:  # noqa: BLE001 - jamais le texte d'une bibliothèque : une cause fixe
        dire(erreur=ABIME)


if __name__ == "__main__":
    _principal()
