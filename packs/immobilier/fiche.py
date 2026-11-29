"""La fiche PDF d'une annonce, et les photos tirées d'une plaquette PDF (repris d'Alix FSP : fiche/, photos-pdf.js).

La fiche se compose en JavaScript (pdf-lib), comme chez Alix FSP, sans rien réécrire de sa mise en page : le
service `fiche/` de l'image, appelé comme un processus (une demande JSON en entrée, le PDF en sortie). Rien ne
sort du conteneur. Le modèle de fiche du client (ses polices, son logo) se règle dans Config.gestion.fiche.

Les photos d'une plaquette : les images du PDF qui ont l'air de photos (ni petites, ni allongées, ni grises,
ni en double), en JPEG tel quel ou en PNG refait de leurs pixels, même passées en texte (ASCII85, chez ReportLab, ou
hexadécimal) et même dans un PDF protégé contre la copie (ouvert sans mot de passe).
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import os
import re
import struct
import unicodedata
import weakref
import zlib
from pathlib import Path

SERVICE = Path(os.environ.get("MEGGA_FICHE") or Path(__file__).resolve().parents[2] / "fiche" / "src" / "composer.mjs")
DELAI = 90
# Un document WhatsApp : 100 Mo au plus. Une fiche plus lourde ne part pas (relecture du 27.11.2026).
DOCUMENT_MAX = 100_000_000
LIBELLES = {
    "fr": {"surface": "Surface habitable", "chambres": "Chambres", "sdb": "Salles de bains", "pieces": "Pièces", "terrain": "Surface du terrain", "sur": "Prix sur demande"},
    "en": {"surface": "Living area", "chambres": "Bedrooms", "sdb": "Bathrooms", "pieces": "Rooms", "terrain": "Land area", "sur": "Price on request"},
}


class Fiche(bytes):
    """Les octets du PDF, et `photos` : le nombre de photos que le service a vraiment posées (pdf-lib saute sans bruit
    une image qu'il ne sait pas lire), None s'il ne l'a pas dit."""

    photos: int | None = None


# Une composition à la fois dans le conteneur (relecture du 27.11.2026) : les photos y passent plusieurs fois (en base64
# vers le service, puis dans le PDF), et le conteneur « basic » n'a qu'1 Gio. Un verrou par boucle d'événements.
_VERROUS: weakref.WeakKeyDictionary = weakref.WeakKeyDictionary()


def _verrou() -> asyncio.Lock:
    boucle = asyncio.get_running_loop()
    if boucle not in _VERROUS:
        _VERROUS[boucle] = asyncio.Lock()
    return _VERROUS[boucle]


def photos_posees(erreur: bytes) -> int | None:
    """Le bilan que le service écrit en dernière ligne de sa sortie d'erreur : {"photos": n}."""
    lignes = [x for x in erreur.decode(errors="replace").splitlines() if x.strip()]
    try:
        n = json.loads(lignes[-1]).get("photos") if lignes else None
    except (ValueError, AttributeError):
        return None
    return n if isinstance(n, int) and not isinstance(n, bool) and n >= 0 else None


async def composer(fiche: dict, photos: list[bytes], modele: str, version: str = "marque", sans_prix: bool = False,
                   marque: str = "") -> Fiche:
    """Les octets du PDF, composés par le service de fiche, avec le nombre de photos posées (Fiche.photos)."""
    async with _verrou():
        demande = json.dumps({"modele": modele, "fiche": fiche, "photos": [base64.b64encode(p).decode() for p in photos],
                              "version": version, "sans_prix": sans_prix, "marque": marque}).encode()
        # Le service de fiche ne reçoit que ce qu'il lui faut : jamais les clés du conteneur (relecture du 16.11.2026).
        env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "TZ") if k in os.environ}
        p = await asyncio.create_subprocess_exec("node", str(SERVICE), stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                                                 stderr=asyncio.subprocess.PIPE, env=env)
        try:
            sortie, erreur = await asyncio.wait_for(p.communicate(demande), DELAI)
        except asyncio.TimeoutError:
            p.kill()
            await p.wait()
            raise RuntimeError("la fiche a pris trop de temps") from None
        del demande
    if p.returncode != 0 or not sortie.startswith(b"%PDF"):
        raise RuntimeError(f"fiche non composée : {erreur.decode(errors='replace')[:200]}")
    pdf = Fiche(sortie)
    pdf.photos = photos_posees(erreur)
    return pdf


def envoyable(pdf: bytes) -> bytes:
    """Le PDF, s'il tient dans un document WhatsApp ; sinon une erreur claire pour l'agent, avant tout dépôt chez Meta."""
    if len(pdf) > DOCUMENT_MAX:
        raise ValueError(f"la fiche fait {len(pdf) // 1_000_000} Mo, plus que les {DOCUMENT_MAX // 1_000_000} Mo d'un document "
                         "WhatsApp : elle ne part pas. Propose-la avec moins de photos (photos_max)")
    return pdf


def court(t, n: int) -> str:
    return " ".join(str(t or "").split())[:n]


def milliers(n: int, langue: str) -> str:
    return f"{n:,}".replace(",", "," if langue == "en" else "’")


def fiche_libre(e: dict, description: list, contact: dict | None, site: str = "") -> dict:
    """Une fiche à partir de ce que le courtier donne sur WhatsApp, pour un bien qui n'est pas sur le site : la
    même forme que celle que rend la gestion du site."""
    langue = "en" if e.get("langue") == "en" else "fr"
    l = LIBELLES[langue]
    c = e.get("chiffres") or {}

    def entier(v):
        return v if isinstance(v, int) and not isinstance(v, bool) and v >= 0 else None

    chiffres = [x for x in (
        entier(c.get("surface")) is not None and {"libelle": l["surface"], "valeur": f"{milliers(c['surface'], langue)} m²"},
        entier(c.get("chambres")) is not None and {"libelle": l["chambres"], "valeur": str(c["chambres"])},
        entier(c.get("sdb")) is not None and {"libelle": l["sdb"], "valeur": str(c["sdb"])},
        entier(c.get("pieces")) is not None and {"libelle": l["pieces"], "valeur": str(c["pieces"])},
        entier(c.get("terrain")) is not None and {"libelle": l["terrain"], "valeur": f"{milliers(c['terrain'], langue)} m²"},
    ) if x][:4]
    details = []
    for d in e.get("details") or []:
        p = re.split(r"\s*:\s*", str(d))
        if len(p) >= 2 and p[0].strip() and ":".join(p[1:]).strip():
            details.append([court(p[0], 60), court(" : ".join(p[1:]), 120)])
    return {
        "langue": langue, "titre": court(e.get("titre"), 140), "adresse": court(e.get("adresse"), 120), "confidentiel": None,
        "prix": court(e.get("prix"), 60) or l["sur"], "accroche": court(e.get("accroche"), 1000), "description": description,
        "chiffres": chiffres, "details": details[:30],
        "equipements": [court(x, 40) for x in e.get("equipements") or [] if court(x, 40)][:24], "reference": None, "photos": [],
        "contact": contact and {"nom": contact.get("nom", ""), "fonction": contact.get("fonction", ""), "email": contact.get("email", ""),
                                "telephone": contact.get("telephone", ""), "site": site},
    }


def anonymiser(fiche: dict, marque: str = "") -> dict:
    """La version anonyme : ni contact, ni référence, ni ligne qui nomme la référence ou la marque."""
    nom = re.compile(re.escape(marque).replace(r"\ ", r"\s*"), re.I) if marque.strip() else None
    details = [d for d in fiche.get("details") or []
               if not (isinstance(d, list) and d and re.fullmatch(r"r[ée]f[ée]rence", str(d[0]).strip(), re.I))
               and not (nom and nom.search(json.dumps(d, ensure_ascii=False)))]
    return {**fiche, "contact": None, "reference": None, "details": details}


def nom_de_fichier(titre: str, langue: str = "fr") -> str:
    s = "".join(c for c in unicodedata.normalize("NFD", str(titre or "fiche")) if unicodedata.category(c) != "Mn").lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:60] or "fiche"
    return f"{s}{'-en' if langue == 'en' else ''}.pdf"


# Les photos d'une plaquette PDF

MIN_COTE = 500
MIN_PIXELS = 300_000
RAPPORT_MAX = 3
GARDEES = 30
BRUT_MAX = 60_000_000
FENETRE = 8192


def dimensions_jpeg(o: bytes) -> tuple[int, int, int] | None:
    """(largeur, hauteur, composantes) d'un JPEG, lus dans son en-tête."""
    i = 2
    while i + 9 < len(o):
        if o[i] != 0xFF:
            return None
        m = o[i + 1]
        if m == 0xFF:
            i += 1
            continue
        if m == 0xD8 or 0xD0 <= m <= 0xD7 or m == 0x01:
            i += 2
            continue
        longueur = (o[i + 2] << 8) | o[i + 3]
        if 0xC0 <= m <= 0xCF and m not in (0xC4, 0xC8, 0xCC):
            return (o[i + 7] << 8) | o[i + 8], (o[i + 5] << 8) | o[i + 6], o[i + 9]
        i += 2 + longueur
    return None


def _objet(o: bytes, n: str, cache: dict) -> str:
    if n not in cache:
        m = re.search(rb"(?<![^\s])" + n.encode() + rb" 0 obj", o)
        cache[n] = re.split(r"endobj|\bstream\b", o[m.end():m.end() + 4096].decode("latin-1"))[0] if m else ""
    return cache[n]


def _entier(dico: str, nom: str, o: bytes, cache: dict) -> int | None:
    m = re.search(rf"/{nom}\s+(\d+)(?:\s+(\d+)\s+R)?", dico)
    if not m:
        return None
    if m.group(2) is None:
        return int(m.group(1))
    v = re.match(r"\s*(\d+)", _objet(o, m.group(1), cache))
    return int(v.group(1)) if v else None


def _canaux(dico: str, o: bytes, cache: dict) -> int | None:
    m = re.search(r"/ColorSpace\s*(/\w+|\[[^\]]*\]|\d+\s+\d+\s+R)", dico)
    cs = m.group(1) if m else ""
    if cs[:1].isdigit():
        cs = _objet(o, cs.split()[0], cache).strip()
    if re.search(r"DeviceRGB|CalRGB", cs):
        return 3
    if re.search(r"DeviceGray|CalGray", cs):
        return 1
    if "DeviceCMYK" in cs:
        return 4
    icc = re.search(r"ICCBased\s+(\d+)\s+\d+\s+R", cs)
    return _entier(_objet(o, icc.group(1), cache), "N", o, cache) if icc else None


# Les PDF protégés (relecture du 22.11.2026) : une plaquette d'agence ou de promoteur s'ouvre souvent sans mot de
# passe mais réserve la copie ou la modification à son propriétaire. Ses flux sont alors chiffrés (RC4 ou AES, le
# gestionnaire « Standard ») avec une clé qui se calcule du fichier seul, puisque le mot de passe d'ouverture est vide.

REMPLISSAGE = bytes.fromhex("28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a")
MOT_DE_PASSE = "ce PDF demande un mot de passe pour s'ouvrir : demande les photos à part, ou le PDF sans mot de passe"


def _chaine(texte: str, i: int) -> bytes:
    """La chaîne PDF qui commence en texte[i], littérale « (…) » ou hexadécimale « <…> », en octets."""
    if texte[i] == "<":
        h = re.sub(r"\s", "", texte[i + 1:texte.find(">", i)])
        return bytes.fromhex(h + "0" * (len(h) % 2))
    sortie, profondeur, i = bytearray(), 1, i + 1
    while i < len(texte):
        c, i = texte[i], i + 1
        if c == "\\":
            c, i = texte[i:i + 1], i + 1
            if c and c in "nrtbf":
                sortie += {"n": b"\n", "r": b"\r", "t": b"\t", "b": b"\b", "f": b"\f"}[c]
            elif c and c in "01234567":
                octal = re.match(r"[0-7]{1,3}", texte[i - 1:i + 2]).group()
                sortie.append(int(octal, 8) & 0xFF)
                i += len(octal) - 1
            elif c == "\r":
                i += texte[i:i + 1] == "\n"
            elif c and c != "\n":
                sortie += c.encode("latin-1")
            continue
        profondeur += (c == "(") - (c == ")")
        if profondeur == 0:
            break
        sortie += c.encode("latin-1")
    return bytes(sortie)


def _valeur(dico: str, nom: str) -> bytes | None:
    m = re.search(rf"/{nom}\s*([(<])(?!<)", dico)
    return _chaine(dico, m.start(1)) if m else None


def _rc4(cle: bytes, donnees: bytes) -> bytes:
    from cryptography.hazmat.decrepit.ciphers.algorithms import ARC4
    from cryptography.hazmat.primitives.ciphers import Cipher

    return Cipher(ARC4(cle), mode=None).decryptor().update(donnees)


def _aes(cle: bytes, vecteur: bytes, donnees: bytes, chiffrer: bool = False) -> bytes:
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

    c = Cipher(algorithms.AES(cle), modes.CBC(vecteur))
    return (c.encryptor() if chiffrer else c.decryptor()).update(donnees)


def _empreinte(sel: bytes, rev: int) -> bytes:
    """Le hachage du mot de passe vide pour AES-256 : SHA-256 en révision 5, l'algorithme 2.B d'ISO 32000-2 en 6."""
    k = hashlib.sha256(sel).digest()
    tour = 0
    while rev >= 6:
        e = _aes(k[:16], k[16:32], k * 64, chiffrer=True)
        k = (hashlib.sha256, hashlib.sha384, hashlib.sha512)[int.from_bytes(e[:16], "big") % 3](e).digest()
        tour += 1
        if tour >= 64 and e[-1] <= tour - 32:
            break
    return k[:32]


def _protection(o: bytes, cache: dict) -> tuple[bytes, bool, bool] | None:
    """La clé des flux d'un PDF protégé : (clé, en AES, la même pour tous les flux), ou None s'il ne l'est pas.
    ValueError s'il faut un mot de passe pour l'ouvrir."""
    refs = list(re.finditer(rb"/Encrypt\s*(?:(\d+)\s+\d+\s+R|<<)", o))
    if not refs:
        return None
    r = refs[-1]  # une mise à jour s'ajoute à la fin du fichier
    d = _objet(o, r.group(1).decode(), cache) if r.group(1) else o[r.end() - 2:r.end() + 4096].decode("latin-1")
    v, rev = _entier(d, "V", o, cache) or 0, _entier(d, "R", o, cache) or 2
    if not re.search(r"/Filter\s*/Standard\b", d) or rev > 6:
        raise ValueError(MOT_DE_PASSE)
    if v == 4 and re.search(r"/StmF\s*/Identity\b", d):
        return None  # seules les chaînes sont chiffrées
    u = _valeur(d, "U") or b""
    if rev >= 5:
        if _empreinte(u[32:40], rev) != u[:32]:
            raise ValueError(MOT_DE_PASSE)
        return _aes(_empreinte(u[40:48], rev), bytes(16), (_valeur(d, "UE") or b"")[:32]), True, True
    ids = list(re.finditer(rb"/ID\s*\[\s*[(<]", o))
    id0 = _chaine(o[ids[-1].end() - 1:ids[-1].end() + 600].decode("latin-1"), 0) if ids else b""
    p = re.search(r"/P\s+(-?\d+)", d)
    n = 5 if v < 2 else 16 if v == 4 else (_entier(d, "Length", o, cache) or 40) // 8
    meta = b"\xff" * 4 if rev >= 4 and re.search(r"/EncryptMetadata\s+false", d) else b""
    h = hashlib.md5(REMPLISSAGE + (_valeur(d, "O") or b"")[:32] + struct.pack("<I", int(p.group(1)) & 0xFFFFFFFF if p else 0)
                    + id0 + meta).digest()
    for _ in range(50 if rev >= 3 else 0):
        h = hashlib.md5(h[:n]).digest()
    cle = h[:n]
    # Le mot de passe d'ouverture est-il vide ? La valeur U se refait avec cette clé.
    if rev == 2:
        vide = _rc4(cle, REMPLISSAGE) == u[:32]
    else:
        x = _rc4(cle, hashlib.md5(REMPLISSAGE + id0).digest())
        for k in range(1, 20):
            x = _rc4(bytes(b ^ k for b in cle), x)
        vide = x == u[:16]
    if not vide:
        raise ValueError(MOT_DE_PASSE)
    return cle, bool(v == 4 and re.search(r"/CFM\s*/AESV2\b", d)), False


def _cle_objet(protection: tuple[bytes, bool, bool], numero: int, generation: int) -> bytes:
    cle, aes, commune = protection
    if commune:
        return cle
    h = hashlib.md5(cle + numero.to_bytes(4, "little")[:3] + generation.to_bytes(4, "little")[:2] + (b"sAlT" if aes else b""))
    return h.digest()[:min(len(cle) + 5, 16)]


def _dechiffrer(donnees: bytes, cle: bytes, aes: bool) -> bytes:
    """Un flux chiffré, en clair : RC4, ou AES (ses 16 premiers octets en vecteur, le remplissage retiré)."""
    if not aes:
        return _rc4(cle, donnees)
    if len(donnees) < 32 or len(donnees) % 16:
        raise ValueError("image du PDF illisible")
    clair = _aes(cle, donnees[:16], donnees[16:])
    return clair[:-clair[-1]] if 1 <= clair[-1] <= 16 else clair


def images_du_pdf(o: bytes) -> list[dict]:
    """Les images d'un PDF qui ont l'air de photos, dans l'ordre du fichier, les GARDEES plus grandes.
    ValueError si le PDF demande un mot de passe pour s'ouvrir."""
    trouvees, cache, vues = [], {}, set()
    protection = _protection(o, cache)
    for m in re.finditer(rb"/Image(?=[\s/<>\[\]()%])", o):
        i = m.start()
        s = o.find(b"stream", i, min(len(o), i + FENETRE))
        d0 = o.rfind(b"obj", max(0, i - FENETRE), i)
        if s < 0 or d0 < 0:
            continue
        dico = o[d0 + 3:s].decode("latin-1")
        if "endobj" in dico or not re.search(r"/Subtype\s*/Image\b", dico) or re.search(r"/ImageMask\s+true", dico):
            continue
        f = re.search(r"/Filter\s*(\[[^\]]*\]|/\w+)", dico)
        filtres = ",".join(re.findall(r"/\w+", f.group(1))) if f else ""
        # ReportLab passe chaque image en texte (ASCII85) avant son filtre : la plaquette de Greg du 22.11.2026.
        # D'autres logiciels le font en hexadécimal.
        texte = next((t for t in ("/ASCII85Decode", "/ASCIIHexDecode") if filtres.startswith(t)), "")
        filtres = filtres.removeprefix(texte).removeprefix(",")
        mode = {"/DCTDecode": "jpeg", "/FlateDecode,/DCTDecode": "flate-jpeg", "/FlateDecode": "flate"}.get(filtres)
        if not mode:
            continue
        debut = s + 6
        if o[debut:debut + 2] == b"\r\n":
            debut += 2
        elif o[debut:debut + 1] in (b"\n", b"\r"):
            debut += 1
        longueur = _entier(dico, "Length", o, cache)
        fin = debut + longueur if longueur is not None and debut + longueur <= len(o) else -1
        if fin >= 0 and not o[fin:fin + 32].lstrip().startswith(b"endstream"):
            fin = -1
        if fin < 0:
            fin = o.find(b"endstream", debut)
            if fin < 0:
                continue
            while fin > debut and o[fin - 1] in b"\x00\t\n\x0c\r ":
                fin -= 1
        # Le flux en clair : tel quel, ou déchiffré avec la clé de son objet (« 12 0 obj ») si le PDF est protégé.
        cle, flux, a, b = None, o, debut, fin
        if protection:
            numero = re.search(rb"(\d+)\s+(\d+)\s+$", o[max(0, d0 - 24):d0])
            if not numero:
                continue
            cle = _cle_objet(protection, int(numero.group(1)), int(numero.group(2)))
            try:
                flux = _dechiffrer(o[debut:fin], cle, protection[1])
            except ValueError:
                continue
            a, b = 0, len(flux)
        largeur, hauteur = _entier(dico, "Width", o, cache) or 0, _entier(dico, "Height", o, cache) or 0
        n = _canaux(dico, o, cache)
        if mode == "jpeg":
            try:
                entete = _en_octets(flux[a:min(b, a + 262144)], texte, entier=False) if texte else flux[a:min(b, a + 65536)]
            except ValueError:
                continue
            j = dimensions_jpeg(entete)
            if not j or j[2] not in (3, 4):
                continue
            largeur, hauteur, n = j
        elif mode == "flate" and (n != 3 or _entier(dico, "BitsPerComponent", o, cache) != 8):
            continue
        if min(largeur, hauteur) < MIN_COTE or largeur * hauteur < MIN_PIXELS or max(largeur, hauteur) / min(largeur, hauteur) > RAPPORT_MAX:
            continue
        signature = (b - a, flux[a + 16:min(b, a + 48)], flux[max(a, b - 32):b])
        if signature in vues:
            continue
        vues.add(signature)
        image = {"debut": debut, "fin": fin, "mode": mode, "largeur": largeur, "hauteur": hauteur}
        if texte:
            image["texte"] = texte
        if cle:
            image.update(cle=cle, aes=protection[1])
        if mode == "flate":
            pred = _entier(dico, "Predictor", o, cache) or 1
            image.update(predicteur=pred, png=pred >= 10 and (_entier(dico, "Columns", o, cache) or largeur) == largeur
                         and (_entier(dico, "Colors", o, cache) or 1) == 3)
        trouvees.append(image)
    grandes = sorted(trouvees, key=lambda x: -x["largeur"] * x["hauteur"])[:GARDEES]
    return [x for x in trouvees if x in grandes]


def _png(largeur: int, hauteur: int, donnees_zlib: bytes) -> bytes:
    def bloc(genre: bytes, d: bytes) -> bytes:
        return struct.pack(">I", len(d)) + genre + d + struct.pack(">I", zlib.crc32(genre + d) & 0xFFFFFFFF)

    tete = struct.pack(">IIBBBBB", largeur, hauteur, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + bloc(b"IHDR", tete) + bloc(b"IDAT", donnees_zlib) + bloc(b"IEND", b"")


IMAGE_MAX = 25_000_000  # une photo tirée d'un PDF, une fois décompressée


def _decompresser(brut: bytes, maximum: int) -> bytes:
    """zlib, borné : une plaquette piégée (quelques Ko qui en font des centaines de Mo) est refusée sans remplir la
    mémoire du conteneur (relecture du 16.11.2026, I6)."""
    d = zlib.decompressobj()
    sortie = d.decompress(brut, maximum)
    if d.unconsumed_tail:
        raise ValueError("image du PDF trop lourde une fois décompressée")
    return sortie


def _ascii85(brut: bytes, maximum: int = IMAGE_MAX, entier: bool = True) -> bytes:
    """Un flux /ASCII85Decode en octets, borné comme _decompresser. Avec entier=False, le début d'un flux seulement :
    sa dernière suite de signes, coupée, est laissée."""
    s = re.sub(rb"[\x00\t\n\x0c\r ]+", b"", brut).removeprefix(b"<~").partition(b"~>")[0]
    if not entier:
        i = 0
        while i + (pas := 1 if s[i:i + 1] == b"z" else 5) <= len(s):
            i += pas
        s = s[:i]
    if 4 * (len(s) + 4 * s.count(b"z")) // 5 > maximum:
        raise ValueError("image du PDF trop lourde une fois décodée")
    return base64.a85decode(s)


def _en_octets(brut: bytes, texte: str, maximum: int = IMAGE_MAX, entier: bool = True) -> bytes:
    """Un flux passé en texte, /ASCII85Decode ou /ASCIIHexDecode, en octets (entier=False : son début seulement)."""
    if texte == "/ASCII85Decode":
        return _ascii85(brut, maximum, entier)
    s = re.sub(rb"[\x00\t\n\x0c\r ]+", b"", brut).partition(b">")[0]
    s = s + b"0" * (len(s) % 2) if entier else s[:len(s) - len(s) % 2]
    if len(s) // 2 > maximum:
        raise ValueError("image du PDF trop lourde une fois décodée")
    return bytes.fromhex(s.decode("latin-1"))


def octets_image(pdf: bytes, im: dict) -> bytes:
    """Les octets d'une image du PDF, en JPEG ou en PNG."""
    brut = pdf[im["debut"]:im["fin"]]
    if im.get("cle"):
        brut = _dechiffrer(brut, im["cle"], im["aes"])
    if im.get("texte"):
        brut = _en_octets(brut, im["texte"])
    if im["mode"] == "jpeg":
        return brut
    if im["mode"] == "flate-jpeg":
        return _decompresser(brut, IMAGE_MAX)
    if im.get("png"):
        return _png(im["largeur"], im["hauteur"], brut)
    if im.get("predicteur") != 1 or im["largeur"] * im["hauteur"] * 3 > BRUT_MAX:
        raise ValueError("image du PDF illisible")
    pixels = _decompresser(brut, im["largeur"] * im["hauteur"] * 3)
    ligne = im["largeur"] * 3
    if len(pixels) < ligne * im["hauteur"]:
        raise ValueError("image du PDF incomplète")
    filtrees = b"".join(b"\x00" + pixels[y * ligne:(y + 1) * ligne] for y in range(im["hauteur"]))
    return _png(im["largeur"], im["hauteur"], zlib.compress(filtrees))
