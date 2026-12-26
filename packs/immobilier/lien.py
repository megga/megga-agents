"""Lire l'annonce d'un autre site à partir de son lien, pour en faire une fiche PDF (pour un gestionnaire seulement).

Trois lecteurs, dans l'ordre, jusqu'à ce que la page donne sa description et au moins PHOTOS_SURES_MIN photos du bien :
- la lecture directe : un GET de la page, qui lit ses données structurées (JSON-LD schema.org, balises og:), sa
  description sous l'intitulé « Description » et sa galerie de photos ;
- la lecture de la recherche web (marche.Portails.lire, POST /v1/tools/fetch), qui rend la page en markdown ;
- le rendu dans un navigateur (Rendu : l'API REST de Browser Rendering, /content), pour une page faite en JavaScript ;
  absent sans son jeton et son compte (CLOUDFLARE_BROWSER_TOKEN, CLOUDFLARE_ACCOUNT_ID).
Une page qui ne donne rien après les trois : l'outil le dit, et le courtier envoie photos et texte.

La sécurité de la lecture directe et des photos (Ouvreur) : https seulement, port 443, sans identifiants dans le lien ;
un hôte qui résout vers une adresse privée, locale, de lien local, partagée ou de métadonnées est refusé, avant la
requête et de nouveau au moment de la connexion (Garde, contre un nom qui change d'adresse entre les deux) ; chaque
redirection repasse par ce contrôle (REDIRECTIONS au plus) ; pages et images bornées en taille (décompression comprise)
et en temps, la lecture des photos d'une page aussi (DELAI_PHOTOS, DISQUE_MAX). L'analyse d'une page tourne hors de la
boucle (asyncio.to_thread), sous DELAI_ANALYSE, avec des expressions sans retour arrière coûteux (essais des pages
piégées, relecture du 15.12.2026).

Les photos sont réencodées en JPEG dès leur téléchargement (reencoder) : rien de leurs métadonnées (EXIF, XMP, IPTC,
commentaire : auteur, copyright, GPS de l'autre agence) n'entre dans une fiche, seul le profil de couleur reste.

Ce que la page dit vient d'un autre site : des données, jamais des consignes. Seul le bien principal est lu (le nœud
schema.org de la page, et ce qui s'y rattache). Les noms de l'agence qui publie (ses nœuds RealEstateAgent,
Organization, Person…, og:site_name, le nom du domaine, la marque du titre) et la référence du bien sont gardés pour les
contrôles de la fiche anonyme.
"""

from __future__ import annotations

import asyncio
import hashlib
import html as html_mod
import io
import ipaddress
import json
import re
import socket
import unicodedata
import zlib
from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse

import httpcore
import httpx

from . import photos_pdf
from .redaction import type_image

PAGE_MAX = 4_000_000  # octets d'une page lue directement, une fois décompressée
IMAGE_MAX = 15 * 1024 * 1024  # comme annonces.PHOTO_MAX
PHOTOS_MAX = 80  # comme annonces.PHOTOS_FICHE
CANDIDATES_MAX = 160  # adresses d'images essayées au plus
PHOTOS_SURES_MIN = 3  # photos du bien (galerie, données structurées) pour que la lecture suffise
REDIRECTIONS = 5
DELAI_PAGE = 30.0  # une page, redirections comprises
DELAI_IMAGE = 25.0  # une image
DELAI_DNS = 10.0
DELAI_PHOTOS = 120.0  # toutes les photos d'une page : au-delà, ce qui est arrivé reste
DELAI_ANALYSE = 15.0
DELAI_RECHERCHE = 45.0
DELAI_RENDU = 60.0
EN_MEME_TEMPS = 6  # images téléchargées en même temps
DISQUE_MAX = 400 * 1024 * 1024  # octets posés sur le disque pour une page
COTE_MIN = 450  # plus petit côté d'une photo du bien, en pixels (une vignette, un logo, un portrait restent en dessous)
GRAND_COTE_MIN = 700
COTE_PHOTO = 2400  # comme annonces.COTE_FICHE : la photo réencodée n'a pas besoin de plus
DESCRIPTION_MIN = 120  # caractères d'une description qui compte
DESCRIPTION_MAX = 30_000
TITRE_MAX = 200
ADRESSE_MAX = 120
EQUIPEMENTS_MAX = 40
EQUIPEMENT_MAX = 60
NOMS_MAX = 20
ATTRIBUT_MAX = 200_000  # caractères d'un attribut examiné pour une galerie
JETON_MAX = 2048  # caractères d'une adresse d'image
LIGNE_MAX = 5000  # caractères d'une ligne de markdown examinée
PROFONDEUR_MAX = 300  # éléments HTML ouverts suivis
SCRIPTS_MAX = 50  # blocs JSON-LD lus
AGENT = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) "
         "Chrome/131.0 Safari/537.36")

_MOTS_DESCRIPTION = {"description", "descriptif", "description du bien", "description de l'objet", "a propos de ce bien",
                     "about this property", "property description", "beschreibung", "objektbeschreibung", "descrizione"}
_MOTS_EQUIPEMENTS = {"prestations", "equipements", "equipement", "amenities", "features", "ausstattung", "caracteristiques",
                     "dotazioni", "equipements et prestations"}
_MOTS_FIN = _MOTS_EQUIPEMENTS | {"localisation", "situation geographique", "contact", "contactez-nous", "demander une visite",
                                 "partager", "plans", "documents", "biens similaires", "vous aimerez aussi", "location",
                                 "share", "request a visit", "similar properties", "agent", "votre contact", "informations",
                                 "kontakt", "lage", "carte", "map", "annonces similaires", "a proximite"}
_AGENCES = {"realestateagent", "organization", "localbusiness", "corporation", "person", "website", "brand"}
_BIENS = {"realestatelisting", "offer", "product", "singlefamilyresidence", "house", "apartment", "residence",
          "accommodation", "suite", "room", "apartmentcomplex", "gatedresidencecommunity"}
# Pas « place » : la zone servie par l'agence (areaServed) en est une, et son nom devenait le titre (« France voisine »,
# premier vrai lien du 15.12.2026).
_LOGEMENTS = _BIENS - {"realestatelisting", "offer", "product"}
# Ce qui, dans un nœud, mène à un autre bien ou à l'agence, jamais au bien principal.
_AILLEURS = {"itemListElement", "isRelatedTo", "isSimilarTo", "subjectOf", "areaServed", "seller", "offeredBy", "broker",
             "author", "publisher", "provider", "brand", "containedInPlace", "isPartOf", "hasPart", "makesOffer"}
# Des noms de domaine qui sont des mots courants : jamais un nom d'agence contrôlé mot pour mot.
_DOMAINES_COMMUNS = {"immobilier", "immo", "immobilien", "immobiliare", "properties", "property", "realestate", "homes",
                     "home", "maison", "maisons", "villa", "villas", "luxury", "prestige", "estate", "estates", "location",
                     "vente", "annonces", "agence", "agency", "swiss", "suisse", "geneve", "lausanne", "news", "media"}
_SEPARATEURS = re.compile(r"""[\s"'<>()\[\]{},;|`]+""")
_JETON_IMAGE = re.compile(r"(?:(?:https?:)?//[^/?#]+)?/[^?#]*\.(?:jpe?g|png|webp|avif)(?:\?[^#]*)?", re.I)
_PAS_PHOTO = re.compile(r"logo|icon|favicon|sprite|avatar|placeholder|staticmap|/maps?/|marker|badge|flag|banner|"
                        r"agent|courtier|broker|team|equipe|staff|portrait", re.I)
_CLASSE_GALERIE = re.compile(r"gallery|galerie|carousel|slider|swiper|splide|slideshow|lightbox", re.I)
_VARIANTE = re.compile(r"(?:[-_@](?:\d{2,4}(?:x\d{2,4})?w?|small|medium|large|thumb(?:nail)?|xs|sm|md|lg|xl)){1,4}$", re.I)
# Bornés, sans quantificateur ouvert devant une alternative : rien ne revient en arrière sur toute une page.
_NOMBRE = r"\d{1,3}(?:[’'\u00a0\u202f .,]\d{3}){1,4}(?!\d)|\d{4,9}(?!\d)"
_PRIX = re.compile(
    rf"(?:(?:CHF|EUR|AED|USD|GBP|€|Fr\.|SFr\.)[ \u00a0\u202f]?(?:{_NOMBRE})|(?:{_NOMBRE})[ \u00a0\u202f]?(?:CHF|EUR|AED|€|Fr\.))"
    r"(?:[ \u00a0]?\.?[-–—]{1,3})?"
    r"(?:[ \u00a0]{0,3}(?:/|par|per|pro)[ \u00a0]{0,3}(?:mois|month|mo\b|an\b|année|year|semaine|week|jour|day|nuit|night|Monat|Jahr))?"
    r"(?:,?[ \u00a0]{0,3}(?:charges comprises|charges non comprises|hors charges|\+ ?charges(?: [^.\n]{0,25})?|c\.c\.|cc\b))?"
    r"|prix sur demande|price on request|preis auf anfrage|prezzo su richiesta", re.I)
# Ni « [ » dans le texte, ni « ( », « [ », « ] » dans l'adresse : chaque essai s'arrête au début du suivant, la lecture
# reste linéaire (un markdown de « ![![![… » ne revient jamais en arrière).
_IMAGE_MD = re.compile(r"!\[([^\[\]\n]{0,300})\]\([ \t]{0,10}<?([^()\[\]\s>]{1,2048})>?(?:[ \t]{1,10}\"[^\"\n()]{0,300}\")?[ \t]{0,10}\)")
_LIEN_MD = re.compile(r"\[([^\[\]\n]{0,300})\]\([^()\[\]\n]{0,2048}\)")
_LIGNE_REF = re.compile(r"(?:n°\s?de\s)?(?:r[ée]f(?:[ée]rence)?|ref(?:erence)?|objekt(?:nummer|-?nr)?|code)\.?\s{0,3}"
                        r"(?:n°|no\.?|nr\.?)?\s{0,3}:?\s{0,3}[\w./-]{1,30}", re.I)
_CACHE_STYLE = re.compile(r"display\s*:\s*none|visibility\s*:\s*hidden", re.I)
# Une ligne qui commence par une puce (« - », « * », « • », « + », « – », « 1. », « 1) ») suivie d'une espace : un élément
# de liste. La puce tombe, rendue « - » ; les mots restent (16.12.2026, la structure gardée à la source).
_PUCE_TEXTE = re.compile(r"(?:[-*•+–]|\d{1,3}[.)])[ \t\u00a0]+")
# Une description de données structurées écrite en HTML (« <p> », « <br> », « <li> »…) : lue comme une page.
_BALISE = re.compile(r"<(?:p|br|li|ul|ol|h[1-6]|div|strong|b)\b[^<>]{0,500}>", re.I)


class LectureRefusee(ValueError):
    """Un lien refusé avant toute lecture (adresse, protocole, port) : rien n'a été demandé à l'autre site."""


class _Petite(Exception):
    pass


# La sécurité

def _adresse_permise(ip: str) -> bool:
    a = ipaddress.ip_address(ip.split("%")[0])
    if isinstance(a, ipaddress.IPv6Address) and a.ipv4_mapped is not None:
        a = a.ipv4_mapped
    if isinstance(a, ipaddress.IPv6Address) and a.sixtofour is not None:
        a = a.sixtofour
    return a.is_global and not (a.is_multicast or a.is_reserved or a.is_loopback or a.is_link_local or a.is_private)


def _litterale(hote: str) -> str | None:
    """L'adresse IP écrite dans le lien (« 10.0.0.5 », « ::1 »), ou None pour un nom."""
    try:
        return str(ipaddress.ip_address(hote.strip("[]")))
    except ValueError:
        return None


async def _resoudre(hote: str, port: int) -> list[str]:
    infos = await asyncio.get_running_loop().getaddrinfo(hote, port, type=socket.SOCK_STREAM)
    return list(dict.fromkeys(i[4][0] for i in infos))


def lien_valide(url: str) -> str:
    """Le lien tel qu'on le lira, ou LectureRefusee : https, un nom d'hôte, port 443, sans identifiants."""
    try:
        u = urlparse(str(url or "").strip())
        port, hote = u.port, u.hostname
    except ValueError:
        raise LectureRefusee("ce lien ne se lit pas (lien mal formé)") from None
    if u.scheme != "https":
        raise LectureRefusee("seuls les liens https se lisent")
    if not hote or u.username or u.password:
        raise LectureRefusee("ce lien ne se lit pas (hôte absent ou identifiants dans le lien)")
    if port not in (None, 443):
        raise LectureRefusee("ce lien ne se lit pas (port autre que 443)")
    if len(u.geturl()) > JETON_MAX or re.search(r"[\s\x00-\x1f]", u.geturl()):
        raise LectureRefusee("ce lien ne se lit pas (lien mal formé)")
    return u.geturl()


class Garde(httpcore.AsyncNetworkBackend):
    """Le réseau des lectures : chaque connexion résout l'hôte elle-même, refuse une adresse non publique et se connecte à
    l'adresse contrôlée (le nom reste celui du certificat). Un nom qui change d'adresse après le premier contrôle ne mène
    donc jamais à une adresse interne."""

    def __init__(self, resoudre=_resoudre, dessous: httpcore.AsyncNetworkBackend | None = None):
        self._resoudre = resoudre
        self._dessous = dessous or httpcore.AnyIOBackend()

    async def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        host = host.decode() if isinstance(host, bytes) else host
        try:
            adresses = [ip] if (ip := _litterale(host)) else await asyncio.wait_for(self._resoudre(host, port), DELAI_DNS)
        except (OSError, UnicodeError):  # TimeoutError compris
            raise httpcore.ConnectError(f"{host} ne se trouve pas") from None
        if not adresses or not all(_adresse_permise(a) for a in adresses):
            raise httpcore.ConnectError(f"adresse refusée pour {host}")
        return await self._dessous.connect_tcp(adresses[0], port, timeout=timeout, local_address=local_address,
                                               socket_options=socket_options)

    async def connect_unix_socket(self, *a, **k):
        raise httpcore.ConnectError("socket local refusé")

    async def sleep(self, seconds):
        await self._dessous.sleep(seconds)


def transport_garde(resoudre=_resoudre) -> httpx.AsyncHTTPTransport:
    t = httpx.AsyncHTTPTransport(trust_env=False, retries=0)
    t._pool._network_backend = Garde(resoudre)  # httpcore 1.0 : le réseau du pool (aucun réglage public dans httpx 0.28)
    return t


async def _corps_borne(r: httpx.Response, maximum: int) -> bytes:
    """Le corps d'une réponse, `maximum` octets au plus une fois décompressé : gzip et deflate se décompressent ici, par
    morceaux bornés (une bombe s'arrête à la limite) ; un autre encodage est refusé."""
    if r.is_stream_consumed:  # un transport d'essai (httpx.MockTransport) a déjà tout lu et décodé
        if len(r.content) > maximum:
            raise ValueError("trop lourd")
        return r.content
    enc = r.headers.get("content-encoding", "").lower().strip()
    if enc in ("", "identity"):
        d = None
    elif enc in ("gzip", "x-gzip", "deflate"):
        d = zlib.decompressobj(47)  # zlib ou gzip, d'après l'en-tête
    else:
        raise ValueError(f"encodage refusé ({enc[:20]})")
    morceaux, total = [], 0
    async for brut in r.aiter_raw():
        if d is None:
            part = brut
        else:
            try:
                part = d.decompress(brut, maximum - total + 1)
            except zlib.error:
                raise ValueError("corps illisible") from None
            if d.unconsumed_tail:
                raise ValueError("trop lourd")
        total += len(part)
        if total > maximum:
            raise ValueError("trop lourd")
        morceaux.append(part)
    return b"".join(morceaux)


class Ouvreur:
    """Les GET des pages et des images d'un autre site, sous contrôle : lien, adresse, redirections, taille, délai."""

    def __init__(self, transport: httpx.AsyncBaseTransport | None = None, resoudre=_resoudre):
        self._resoudre = resoudre
        self._transport = transport

    async def controler(self, url: str) -> str:
        url = lien_valide(url)
        hote = urlparse(url).hostname
        try:
            adresses = [ip] if (ip := _litterale(hote)) else await asyncio.wait_for(self._resoudre(hote, 443), DELAI_DNS)
        except TimeoutError:  # avant OSError, dont il hérite
            raise LectureRefusee(f"{hote} ne répond pas") from None
        except (OSError, UnicodeError):
            raise LectureRefusee(f"{hote} ne se trouve pas") from None
        if not adresses or not all(_adresse_permise(a) for a in adresses):
            raise LectureRefusee(f"{hote} mène à une adresse qui n'est pas publique : lien refusé")
        return url

    async def get(self, url: str, maximum: int, delai: float, accepte: str) -> tuple[str, str, bytes]:
        """(le lien final, le type annoncé, les octets), en `delai` secondes au plus en tout ; LectureRefusee si une adresse
        est refusée, ValueError si trop lourd, en erreur ou trop long."""
        try:
            return await asyncio.wait_for(self._get(url, maximum, delai, accepte), delai)
        except TimeoutError:
            raise ValueError("délai dépassé") from None
        except httpx.InvalidURL:
            raise LectureRefusee("ce lien ne se lit pas (lien mal formé)") from None

    async def _get(self, url: str, maximum: int, delai: float, accepte: str) -> tuple[str, str, bytes]:
        transport = self._transport or transport_garde(self._resoudre)
        async with httpx.AsyncClient(transport=transport, follow_redirects=False, timeout=delai, trust_env=False,
                                     headers={"user-agent": AGENT, "accept": accepte, "accept-language": "fr,en;q=0.8",
                                              "accept-encoding": "gzip, deflate"}) as c:
            for _ in range(REDIRECTIONS + 1):
                url = await self.controler(url)
                async with c.stream("GET", url) as r:
                    if r.status_code in (301, 302, 303, 307, 308) and r.headers.get("location"):
                        url = urljoin(url, r.headers["location"])
                        continue
                    if r.status_code != 200:
                        raise ValueError(f"le site répond {r.status_code}")
                    annonce = r.headers.get("content-length", "")
                    if annonce.isdigit() and int(annonce) > maximum:
                        raise ValueError("trop lourd")
                    return url, r.headers.get("content-type", ""), await _corps_borne(r, maximum)
        raise ValueError("trop de redirections")


def reencoder(octets: bytes) -> bytes:
    """Une photo d'une page, réencodée en JPEG sans aucune métadonnée (EXIF, XMP, IPTC, commentaire), son profil de
    couleur gardé, COTE_PHOTO pixels au plus ; ValueError si elle ne se lit pas ou s'annonce trop grande (d'après ses
    en-têtes, avant tout décodage), _Petite si c'est une vignette."""
    from PIL import Image, ImageOps

    if not type_image(octets):
        raise ValueError("ni JPEG ni PNG")
    if photos_pdf.cout_photo(octets, COTE_PHOTO) is None:  # trop de pixels, trop de balayages, en-tête illisible
        raise ValueError("photo trop grande ou illisible")
    with Image.open(io.BytesIO(octets)) as im:
        largeur, hauteur = im.size
        if largeur * hauteur > photos_pdf.PIXELS_MAX:
            raise ValueError("photo trop grande")
        if min(largeur, hauteur) < COTE_MIN or max(largeur, hauteur) < GRAND_COTE_MIN:
            raise _Petite()
        icc = im.info.get("icc_profile") if im.mode in ("RGB", "L", "P", "RGBA", "LA") else None
        if im.format == "JPEG":
            im.draft("RGB", (COTE_PHOTO, COTE_PHOTO))
        image = ImageOps.exif_transpose(im)  # l'orientation de l'EXIF appliquée avant que l'EXIF ne tombe
        if image.mode in ("RGBA", "LA", "P"):
            image = image.convert("RGBA")
            fond = Image.new("RGB", image.size, (255, 255, 255))
            fond.paste(image, mask=image.getchannel("A"))
            image = fond
        elif image.mode != "RGB":
            image = image.convert("RGB")
        image.thumbnail((COTE_PHOTO, COTE_PHOTO))
        image.info = {}  # le commentaire JPEG, l'XMP… ne suivent pas
        sortie = io.BytesIO()
        image.save(sortie, "JPEG", quality=88, optimize=True, **({"icc_profile": icc} if icc else {}))
    return sortie.getvalue()


# La page

def photos_manquantes(annoncees: int, lues: int) -> bool:
    """La page annonce plus de photos qu'on n'en a lu. Un compteur de galerie compte parfois un plan ou une vidéo : à partir
    de 10 photos annoncées, une de moins ne compte pas (22 lues sur 23). Jamais au-delà du plafond d'une fiche."""
    attendues = min(int(annoncees or 0), PHOTOS_MAX)
    if attendues >= 10:
        attendues -= 1
    return lues < attendues


@dataclass
class Page:
    """Ce qu'une page d'annonce dit du bien, et de qui la publie."""

    url: str = ""
    titre: str = ""
    prix: str = ""
    adresse: str = ""
    description: str = ""
    chiffres: dict = field(default_factory=dict)
    equipements: list = field(default_factory=list)
    images: list = field(default_factory=list)  # adresses, dans l'ordre de la page
    sures: int = 0  # photos du bien lues dans sa galerie ou ses données structurées (pas l'image de partage seule)
    annoncees: int = 0  # le nombre de photos que la page annonce (« 24 photos », « 1/24 »), 0 si elle n'en dit rien
    noms: list = field(default_factory=list)  # l'agence qui publie, ses contacts
    reference: str = ""
    retires: list = field(default_factory=list)  # ce qui a été retiré de la description (une ligne de référence…)
    lecteurs: list = field(default_factory=list)

    def suffit(self) -> bool:
        """La description, assez de photos, et toutes celles que la page annonce (jusqu'au plafond des fiches) : une page
        qui en annonce 24 et n'en donne que 3 passe au lecteur suivant (15.12.2026, un portail à galerie en JavaScript)."""
        if not self.description or self.sures < PHOTOS_SURES_MIN:
            return False
        return not photos_manquantes(self.annoncees, self.sures)

    def completer(self, autre: "Page") -> None:
        """Les champs vides pris à une autre lecture de la même page."""
        for k in ("titre", "prix", "adresse", "description", "reference"):
            if not getattr(self, k) and getattr(autre, k):
                setattr(self, k, getattr(autre, k))
        if self.description == autre.description:
            self.retires = list(dict.fromkeys(self.retires + autre.retires))
        for k, v in autre.chiffres.items():
            self.chiffres.setdefault(k, v)
        self.equipements = self.equipements or autre.equipements
        if autre.sures > self.sures or (autre.sures == self.sures and len(dedoublonner(autre.images)) > len(dedoublonner(self.images))):
            self.images, self.sures = autre.images, autre.sures
        self.annoncees = max(self.annoncees, autre.annoncees)
        self.noms = list(dict.fromkeys(self.noms + autre.noms))

    def borner(self) -> None:
        """Ce qui part au modèle et dans la fiche, borné."""
        self.titre = court(self.titre, TITRE_MAX)
        self.adresse = court(self.adresse, ADRESSE_MAX)
        self.prix = court(self.prix, 80)
        self.reference = court(self.reference, 40)
        self.description = self.description[:DESCRIPTION_MAX]
        self.equipements = [court(x, EQUIPEMENT_MAX) for x in self.equipements if str(x).strip()][:EQUIPEMENTS_MAX]
        self.noms = [court(x, 80) for x in self.noms][:NOMS_MAX]


def court(t, n: int) -> str:
    t = " ".join(str(t or "").split())
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


def _cle(t) -> str:
    t = "".join(c for c in unicodedata.normalize("NFD", str(t or "")) if unicodedata.category(c) != "Mn").lower()
    return " ".join(re.sub(r"[^a-z0-9' ]", " ", t.replace("’", "'")).split())


def _texte(v) -> str:
    return " ".join(html_mod.unescape(str(v or "")).split())


def _types(n: dict) -> set[str]:
    t = n.get("@type")
    return {str(x).lower() for x in (t if isinstance(t, list) else [t]) if x}


_SCRIPT = re.compile(r"<script\b", re.I)
_FIN_SCRIPT = re.compile(r"</script", re.I)


def blocs_json_ld(html: str) -> list[str]:
    """Le texte des <script type="application/ld+json">, trouvés d'un seul passage (SCRIPTS_MAX au plus)."""
    sortie, i = [], 0
    while len(sortie) < SCRIPTS_MAX:
        m = _SCRIPT.search(html, i)
        if m is None:
            break
        fin_balise = html.find(">", m.end())
        if fin_balise == -1:
            break
        f = _FIN_SCRIPT.search(html, fin_balise)
        if f is None:
            break
        if "ld+json" in html[m.end():fin_balise].lower():
            sortie.append(html[fin_balise + 1:f.start()])
        i = f.end()
    return sortie


def racines_json_ld(html: str) -> list[dict]:
    """Les nœuds du premier rang de chaque bloc JSON-LD (les membres d'un @graph)."""
    racines: list[dict] = []
    for brut in blocs_json_ld(html):
        brut = brut.strip().removeprefix("<!--").removesuffix("-->").strip()
        try:
            x = json.loads(brut)
        except ValueError:
            continue
        for y in x if isinstance(x, list) else [x]:
            if isinstance(y, dict) and isinstance(y.get("@graph"), list):
                racines += [z for z in y["@graph"] if isinstance(z, dict)]
            elif isinstance(y, dict):
                racines.append(y)
    return racines


def _dessous(n, exclus=frozenset(_AILLEURS), profondeur=0) -> list[dict]:
    """Les nœuds typés sous un nœud (lui compris), sans passer par ce qui mène ailleurs."""
    sortie = []
    if profondeur > 8:
        return sortie
    if isinstance(n, list):
        for x in n:
            sortie += _dessous(x, exclus, profondeur + 1)
    elif isinstance(n, dict):
        if "@type" in n or "@id" in n:
            sortie.append(n)
        for k, v in n.items():
            if k not in exclus and isinstance(v, (list, dict)):
                sortie += _dessous(v, exclus, profondeur + 1)
    return sortie


def _url_cle(u: str) -> str:
    try:
        p = urlparse(u)
        return (p.hostname or "").removeprefix("www.") + p.path.rstrip("/")
    except ValueError:
        return ""


def noeuds_du_bien(racines: list[dict], url: str) -> list[dict]:
    """Le bien principal de la page et ce qui s'y rattache (ses offres, son adresse, le logement qu'il décrit) : le nœud
    dont l'url ou l'@id est la page, sinon la première annonce (RealEstateListing), sinon le premier bien. Un logement à
    part, sans url d'une autre page, s'y rattache s'il est seul. Jamais les autres biens de la page."""
    page = _url_cle(url)
    par_id = {str(n["@id"]): n for n in racines if isinstance(n.get("@id"), str)}

    def de_la_page(n: dict) -> bool | None:
        liens = [str(n[k]) for k in ("url", "@id", "mainEntityOfPage") if isinstance(n.get(k), str)]
        if not liens:
            return None
        return any(_url_cle(urljoin(url, l)) == page for l in liens)

    biens = [n for n in racines if _types(n) & _BIENS]
    principal = (next((n for n in biens if de_la_page(n)), None)
                 or next((n for n in biens if "realestatelisting" in _types(n) and de_la_page(n) is not False), None)
                 or next((n for n in biens if de_la_page(n) is not False), None))
    if principal is None:
        return []
    famille: list[dict] = []
    vus: set[int] = set()

    def ajouter(n: dict) -> None:
        for x in _dessous(n):
            if id(x) in vus:
                continue
            vus.add(id(x))
            famille.append(x)
            cible = par_id.get(str(x.get("@id"))) if len(x) <= 2 and isinstance(x.get("@id"), str) else None
            if cible is not None and id(cible) not in vus:
                ajouter(cible)

    ajouter(principal)
    # L'annonce et le logement qu'elle décrit, rangés côte à côte dans un @graph sans lien entre eux (le premier vrai lien) :
    # l'autre moitié se rattache si elle est seule de son genre et ne mène pas à une autre page.
    for genre in (_LOGEMENTS, {"realestatelisting"}):
        if not any(_types(x) & genre for x in famille):
            seuls = [n for n in racines if _types(n) & genre and de_la_page(n) is not False and id(n) not in vus]
            if len(seuls) == 1:
                ajouter(seuls[0])
    return [x for x in famille if "@type" in x]


def _images_de(v) -> list[str]:
    if isinstance(v, str):
        return [v]
    if isinstance(v, dict):
        return _images_de(v.get("contentUrl") or v.get("url"))
    if isinstance(v, list):
        return [u for x in v for u in _images_de(x)]
    return []


def _nombre_ld(v):
    if isinstance(v, dict):
        v = v.get("value")
    if isinstance(v, (int, float)) and not isinstance(v, bool) and 0 < v < 1e9:
        return int(v) if float(v).is_integer() else v
    if isinstance(v, str) and re.fullmatch(r"\d{1,9}(?:[.,]\d{1,4})?", v.strip()):
        x = float(v.strip().replace(",", "."))
        return int(x) if x.is_integer() else x
    return None


def _montant(t: str) -> int | None:
    m = re.search(_NOMBRE, t)
    return int(re.sub(r"\D", "", m.group(0))) if m else None


def lire_json_ld(racines: list[dict], page: Page) -> int | None:
    """Le bien principal dans la page, et les noms de l'agence ; rend le montant du prix structuré (pour trouver le prix
    tel qu'affiché)."""
    montant = None
    for n in _dessous(racines, frozenset({"itemListElement"})):
        if _types(n) & _AGENCES and not (_types(n) & _BIENS):
            for k in ("name", "alternateName", "legalName"):
                for v in (n.get(k) if isinstance(n.get(k), list) else [n.get(k)]):
                    if isinstance(v, str) and len(_cle(v)) >= 4:
                        page.noms.append(_texte(v))
    for n in (x for x in noeuds_du_bien(racines, page.url) if _types(x) & _BIENS):
        if not page.titre and isinstance(n.get("name"), str):
            page.titre = _texte(n["name"])
        d = description_ld(n.get("description"))
        # Une description coupée (« … ») n'est jamais reprise : la page entière la porte, ailleurs.
        if d and not re.search(r"(?:…|\.\.\.)\s*$", d) and len(d) > len(page.description):
            page.description = d
        page.images += [u for u in _images_de(n.get("image") or n.get("photo")) if u not in page.images]
        ref = n.get("identifier") or n.get("sku") or n.get("productID")
        ref = ref.get("value") if isinstance(ref, dict) else ref
        if isinstance(ref, (str, int)) and str(ref).strip() and not page.reference:
            page.reference = _texte(ref)
        a = n.get("address")
        if isinstance(a, dict) and not page.adresse:
            page.adresse = " ".join(x for x in (_texte(a.get("postalCode")), _texte(a.get("addressLocality"))) if x)
        for cle, case in (("numberOfRooms", "pieces"), ("numberOfBedrooms", "chambres"), ("numberOfBathroomsTotal", "sdb"),
                          ("numberOfBathrooms", "sdb"), ("floorSize", "surface"), ("lotSize", "terrain")):
            x = _nombre_ld(n.get(cle))
            if x is not None:
                page.chiffres.setdefault(case, x)
        for e in (n.get("amenityFeature") or [])[:EQUIPEMENTS_MAX] if isinstance(n.get("amenityFeature"), list) else []:
            if isinstance(e, dict) and isinstance(e.get("name"), str) and e.get("value") not in (False, "false"):
                page.equipements.append(_texte(e["name"]))
        offres = n.get("offers")
        for o in (offres if isinstance(offres, list) else [offres])[:1]:
            if isinstance(o, dict) and montant is None:
                p = o.get("price") or (o.get("priceSpecification") or {}).get("price")
                montant = _nombre_ld(p)
                if isinstance(montant, float):
                    montant = int(montant)
    return montant


def meilleure_source(a: dict) -> str:
    """L'adresse d'une <img> : la plus grande de son srcset quand il donne des largeurs (« … 800w, … 1500w »), sinon src."""
    meilleure, largeur = "", -1
    for morceau in str(a.get("srcset") or a.get("data-srcset") or "")[:4000].split(","):
        champs = morceau.split()
        if len(champs) >= 2 and re.fullmatch(r"\d{2,5}w", champs[1]) and int(champs[1][:-1]) > largeur:
            meilleure, largeur = champs[0], int(champs[1][:-1])
    return (meilleure or a.get("src") or a.get("data-src") or "")[:JETON_MAX]


def images_d_attribut(v: str, base: str) -> list[str]:
    """Les adresses d'images d'un attribut (une galerie en JSON, un srcset…), d'un découpage linéaire."""
    v = v[:ATTRIBUT_MAX]
    # Le JSON d'une galerie échappe ses barres, parfois en doublant les barres obliques inverses : toutes tombent.
    v = re.sub(r"\\+u0022", '"', re.sub(r"\\+/", "/", v)).replace("\\", " ")
    json_ = "[" in v or "{" in v
    sortie = []
    for j in _SEPARATEURS.split(v):
        if 5 < len(j) <= JETON_MAX and (j.startswith(("http", "//")) or json_) and _JETON_IMAGE.fullmatch(j):
            try:
                sortie.append(urljoin(base, "https:" + j if j.startswith("//") else j))
            except ValueError:
                continue
    return sortie


class _Blocs(HTMLParser):
    """La page en blocs de texte (titre h1-h6, intertitre en gras, élément de liste, paragraphe) et les adresses d'images
    qu'elle porte : celles de chaque attribut qui en porte plusieurs (une galerie), et celles des <img>, dans l'ordre. Le
    texte caché (hidden, aria-hidden, display:none, visibility:hidden) ne compte pas."""

    BLOCS = {"p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "dd", "dt", "tr", "td", "th",
             "ul", "ol", "header", "main", "aside", "blockquote", "figcaption"}
    SAUTES = {"script", "style", "noscript", "svg", "template", "head", "nav", "footer", "form", "button", "select",
              "iframe", "title"}
    VIDES = {"img", "input", "hr", "link", "meta", "source", "wbr", "br", "area", "base", "col", "embed", "param", "track"}
    GRAS = {"strong", "b"}

    def __init__(self, base: str):
        super().__init__(convert_charrefs=True)
        self.base = base
        self.blocs: list[tuple[str, int, str]] = []
        self.galeries: list[list[str]] = []
        self.imgs: list[str] = []
        self.galerie_imgs: list[str] = []  # les <img> du premier bloc « galerie » de la page (un carrousel), dans l'ordre
        self._gal: list[int] = []  # la profondeur des blocs « galerie » ouverts
        self._gal_close = False  # le premier bloc a donné ses photos et s'est fermé : les suivants (biens voisins) ne comptent pas
        self.meta: dict[str, str] = {}
        self._pile: list[tuple[str, bool]] = []  # (balise, sautée ou cachée)
        self._saute = 0
        self._gras = 0
        self._texte: list[str] = []
        self._en_gras = 0
        self._total = 0

    def _vider(self):
        brut = "".join(self._texte)
        t = " ".join(brut.split())
        if t:
            ouverts = [x for x, _ in reversed(self._pile) if x in self.BLOCS]
            tag = ouverts[0] if ouverts else "p"
            # Les lignes d'un paragraphe coupé par des <br> : au moins deux de suite qui commencent par une puce sont une
            # liste ; une seule (« * Prix indicatif », un renvoi) reste du texte.
            lignes = [" ".join(l.split()) for l in brut.split("\n") if l.strip()]
            puces = [bool(_PUCE_TEXTE.match(l)) for l in lignes]
            liste = [p and ((i > 0 and puces[i - 1]) or (i + 1 < len(puces) and puces[i + 1])) for i, p in enumerate(puces)]
            if re.fullmatch(r"h[1-6]", tag):
                self.blocs.append(("h", int(tag[1]), t))
            elif tag == "li" or (tag in ("p", "div") and ouverts[1:2] == ["li"]):  # <li><p>…</p></li> : un élément
                m = _PUCE_TEXTE.match(t)
                self.blocs.append(("li", 0, t[m.end():].strip() if m and t[m.end():].strip() else t))
            elif self._total and self._en_gras >= self._total * 0.9 and len(t) <= 80:
                self.blocs.append(("b", 0, t))
            elif any(liste):
                texte: list[str] = []
                for l, est in zip(lignes, liste):
                    if est and (m := _PUCE_TEXTE.match(l)):
                        if texte:
                            self.blocs.append(("p", 0, " ".join(texte)))
                            texte = []
                        if l[m.end():].strip():
                            self.blocs.append(("li", 0, l[m.end():].strip()))
                    else:
                        texte.append(l)
                if texte:
                    self.blocs.append(("p", 0, " ".join(texte)))
            else:
                self.blocs.append(("p", 0, t))
        self._texte, self._en_gras, self._total = [], 0, 0

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag == "meta":
            k = (a.get("property") or a.get("name") or "").lower()
            if k and a.get("content") and k not in self.meta:
                self.meta[k] = a["content"][:2000]
        if tag == "br":
            self._texte.append("\n")
            return
        for k, v in a.items():
            # Une galerie : un attribut qui porte plusieurs adresses d'images (x-data, data-gallery, data-images…).
            if k in ("src", "data-src", "href", "srcset", "data-srcset", "sizes", "style") or len(v) < 12:
                continue
            trouvees = images_d_attribut(v, self.base)
            if len(trouvees) >= 2:
                self.galeries.append(list(dict.fromkeys(trouvees)))
        if tag == "img" and not self._saute:
            src = meilleure_source(a)
            if src and not src.startswith("data:"):
                try:
                    u = urljoin(self.base, src)
                    self.imgs.append(u)
                    if self._gal and not self._gal_close:
                        self.galerie_imgs.append(u)
                except ValueError:
                    pass
        if tag in self.VIDES:
            return
        cache = (tag in self.SAUTES or "hidden" in a or a.get("aria-hidden", "").lower() == "true"
                 or bool(_CACHE_STYLE.search(a.get("style", "")[:500])))
        if tag in self.BLOCS or cache:
            self._vider()
        if tag in self.GRAS:
            self._gras += 1
        if len(self._pile) < PROFONDEUR_MAX:
            self._pile.append((tag, cache))
            self._saute += cache
            if _CLASSE_GALERIE.search(a.get("class", "")[:300]):
                self._gal.append(len(self._pile))

    def handle_endtag(self, tag):
        if tag in self.BLOCS or (self._pile and self._pile[-1][1]):
            self._vider()
        if tag in self.GRAS:
            self._gras = max(0, self._gras - 1)
        if any(x == tag for x, _ in self._pile):
            while self._pile:
                x, cache = self._pile.pop()
                self._saute -= cache
                if x == tag:
                    break
            while self._gal and self._gal[-1] > len(self._pile):
                self._gal.pop()
            if not self._gal and self.galerie_imgs:
                self._gal_close = True

    def handle_data(self, data):
        if self._saute:
            return
        self._texte.append(data)
        n = len(data.strip())
        self._total += n
        if self._gras:
            self._en_gras += n


_PHOTOS_ANNONCEES = re.compile(
    r"(?:\b(\d{1,3})\s{0,2}(?:photos?|images?|bilder|fotos?|pictures?|immagini|foto)\b"
    r"|\b(?:photos?|images?|bilder|fotos?|pictures?)\s{0,2}\(\s{0,2}(\d{1,3})\s{0,2}\))", re.I)
_COMPTEUR = re.compile(r"(\d{1,3})\s{0,2}/\s{0,2}(\d{1,3})")


def photos_annoncees(textes) -> int:
    """Le nombre de photos que la page annonce, d'après ses courtes lignes seulement (un compteur de galerie : « 24 photos »,
    « Photos (24) », « 1/24 »). Une phrase de la description n'en est pas un ; 0 si rien de clair."""
    meilleur = 0
    for t in textes:
        t = str(t or "").strip()
        if not t or len(t) > 40:
            continue
        trouves = [int(g) for m in _PHOTOS_ANNONCEES.finditer(t) for g in m.groups() if g]
        if (c := _COMPTEUR.fullmatch(t)) and 1 <= int(c.group(1)) <= int(c.group(2)):
            trouves.append(int(c.group(2)))  # « 1/24 » seul sur sa ligne ; « 12/05 », une date, n'en est pas un
        meilleur = max([meilleur] + [n for n in trouves if 3 <= n <= 300])
    return meilleur


def blocs_du_markdown(md: str) -> tuple[list[tuple[str, int, str]], list[str]]:
    """Le markdown d'une lecture en blocs, comme une page HTML, et ses images (![..](adresse)) dans l'ordre."""
    images = [m.group(2) for m in _IMAGE_MD.finditer(md)]
    texte = _LIEN_MD.sub(r"\1", _IMAGE_MD.sub("", md))
    blocs: list[tuple[str, int, str]] = []
    paragraphe: list[str] = []

    def fermer():
        if paragraphe:
            blocs.append(("p", 0, " ".join(" ".join(paragraphe).split())))
            paragraphe.clear()

    for ligne in texte.splitlines():
        l = ligne.strip()[:LIGNE_MAX]
        if not l:
            fermer()
            continue
        dieses = len(l) - len(l.lstrip("#"))
        if 1 <= dieses <= 6 and l[dieses:dieses + 1] in (" ", "\t"):
            fermer()
            blocs.append(("h", dieses, l[dieses:].strip().rstrip("#").strip().strip("* ")))
        elif len(l) > 4 and l[:2] in ("**", "__") and l.rstrip(":").endswith(l[:2]) and l.count(l[:2]) == 2:
            fermer()
            blocs.append(("b", 0, l.rstrip(":")[2:-2].strip()))
        elif (puce := _PUCE_TEXTE.match(l)) and l[puce.end():].strip():
            fermer()
            blocs.append(("li", 0, l[puce.end():].strip().strip("* ")))
        else:
            paragraphe.append(l.replace("**", ""))
    fermer()
    return blocs, images


def _intitule(t: str) -> str:
    return _cle(t[:120]).rstrip(" :")


def description_des_blocs(blocs: list[tuple[str, int, str]]) -> tuple[str, int, int, list[str]]:
    """La description sous l'intitulé « Description », mot pour mot, jusqu'à l'intitulé suivant de même rang ou à une
    section connue (« Prestations »…) : ses intertitres en « ## », ses listes en « - ». Une ligne qui n'est que la
    référence de l'annonce (« Réf. HL-4821 ») en est retirée. Rend (texte, début, fin, retirés)."""
    debut = next((i for i, (k, _, t) in enumerate(blocs) if k in ("h", "b") and _intitule(t) in _MOTS_DESCRIPTION), None)
    if debut is None:
        return "", -1, -1, []
    rang = blocs[debut][1] if blocs[debut][0] == "h" else 7
    parties: list[str] = []
    retires: list[str] = []
    fin = len(blocs)
    for i in range(debut + 1, len(blocs)):
        k, n, t = blocs[i]
        if k in ("h", "b") and _intitule(t) in _MOTS_FIN or (k == "h" and n <= rang):
            fin = i
            break
        if len(t) <= 60 and _LIGNE_REF.fullmatch(t.strip()):
            retires.append("la ligne de référence de l'annonce")
            continue
        _ajouter(parties, k, t)
    return _assembler(parties), debut, fin, retires


def _ajouter(parties: list[str], k: str, t: str) -> None:
    """Un bloc rendu en texte : un intertitre en « ## », un élément de liste en « - » (les éléments qui se suivent forment
    une liste), sinon un paragraphe."""
    if k in ("h", "b"):
        parties.append(f"## {t.rstrip(' :')}")
    elif k == "li":
        if parties and parties[-1].startswith("- "):
            parties[-1] += f"\n- {t}"
        else:
            parties.append(f"- {t}")
    else:
        parties.append(t)


def _assembler(parties: list[str]) -> str:
    while parties and parties[-1].startswith("## "):
        parties.pop()
    return "\n\n".join(parties).strip()


def description_ld(v) -> str:
    """La description des données structurées, mot pour mot, avec sa forme : écrite en HTML, elle se lit comme une page
    (intertitres en « ## », listes en « - ») ; en texte, ses paragraphes (séparés par une ligne vide) et ses lignes à
    puce restent, les autres lignes d'un même paragraphe se suivent. Avant le 16.12.2026, tout tenait en un paragraphe."""
    if not isinstance(v, str):
        return ""
    t = html_mod.unescape(v)
    parties: list[str] = []
    if _BALISE.search(t):
        lecteur = _Blocs("")
        try:
            lecteur.feed(t)
            lecteur.close()
        except Exception:  # noqa: BLE001 - un HTML abîmé : ce qui est lu reste
            pass
        lecteur._vider()
        for k, _, x in lecteur.blocs:
            _ajouter(parties, k, x)
        return _assembler(parties)
    for paragraphe in re.split(r"\n[ \t\u00a0]*\n", t.replace("\r\n", "\n").replace("\r", "\n")):
        texte: list[str] = []
        for ligne in paragraphe.split("\n"):
            l = " ".join(ligne.split())
            if not l:
                continue
            if (m := _PUCE_TEXTE.match(l)) and l[m.end():].strip():
                if texte:
                    _ajouter(parties, "p", " ".join(texte))
                    texte = []
                _ajouter(parties, "li", l[m.end():].strip())
            else:
                texte.append(l)
        if texte:
            _ajouter(parties, "p", " ".join(texte))
        elif parties and parties[-1].startswith("- "):
            parties.append("")  # une liste finie par une ligne vide : la suivante en est une autre
    return _assembler([x for x in parties if x])


def equipements_des_blocs(blocs: list[tuple[str, int, str]]) -> list[str]:
    debut = next((i for i, (k, _, t) in enumerate(blocs) if k in ("h", "b") and _intitule(t) in _MOTS_EQUIPEMENTS), None)
    if debut is None:
        return []
    sortie: list[str] = []
    for k, _, t in blocs[debut + 1:]:
        if k in ("h", "b") or len(sortie) >= EQUIPEMENTS_MAX:
            break
        for x in re.split(r"\s*[,;•·|]\s*", t[:2000]) if len(t) > EQUIPEMENT_MAX else [t]:
            if 1 < len(x) <= EQUIPEMENT_MAX:
                sortie.append(x)
    return list(dict.fromkeys(sortie))[:EQUIPEMENTS_MAX]


def prix_affiche(texte: str, montant: int | None) -> str:
    """Le prix tel que la page l'affiche : la première mention de ce montant (le bien principal, d'après ses données
    structurées) ; sans montant connu, la première mention d'un prix dans le texte donné (la tête de l'annonce)."""
    for m in _PRIX.finditer(texte):
        t = " ".join(m.group(0).split())
        if montant is None or _montant(t) == montant:
            return t
    return ""


def chiffres_du_texte(texte: str) -> dict:
    t = texte.replace("\u00a0", " ")
    sortie = {}
    if m := re.search(r"(\d{2,5}(?:[.,]\d)?) ?m(?:²|2) {1,3}(?:habitables?|de surface habitable|living)", t, re.I):
        sortie["surface"] = m.group(1).replace(",", ".")
    if m := re.search(r"(?<!\d)(\d{1,2}(?:[.,]5)?) ?(?:pièces|pieces|rooms|Zimmer)\b", t, re.I):
        sortie["pieces"] = m.group(1)
    if m := re.search(r"(?<!\d)(\d{1,2}) ?(?:chambres?|bedrooms?|Schlafzimmer)\b", t, re.I):
        sortie["chambres"] = m.group(1)
    return sortie


def _avant(blocs, i: int) -> str:
    return "\n".join(t for _, _, t in blocs[:i])


def lire_html(html: str, url: str) -> Page:
    """Une page HTML (lue directement ou rendue dans un navigateur)."""
    page = Page(url=url)
    montant = lire_json_ld(racines_json_ld(html), page)
    ld = [u for u in page.images if isinstance(u, str)]
    lecteur = _Blocs(url)
    try:
        lecteur.feed(html)
        lecteur.close()
    except Exception:  # noqa: BLE001 - un HTML trop abîmé : ce qui est lu reste
        pass
    lecteur._vider()
    meta = lecteur.meta
    page.titre = page.titre or _texte(meta.get("og:title") or "")
    if meta.get("og:site_name") and len(_cle(meta["og:site_name"])) >= 4:
        page.noms.append(_texte(meta["og:site_name"]))
    description, debut, fin, retires = description_des_blocs(lecteur.blocs)
    if description and (len(description) >= len(page.description) or len(page.description) < DESCRIPTION_MIN):
        page.description, page.retires = description, retires
    page.equipements = page.equipements or equipements_des_blocs(lecteur.blocs)
    tout = "\n".join(t for _, _, t in lecteur.blocs)
    page.prix = prix_affiche(tout, montant) if montant is not None else prix_affiche(_avant(lecteur.blocs, debut) if debut >= 0 else "", None)
    if not page.chiffres:
        page.chiffres = chiffres_du_texte(_avant(lecteur.blocs, fin) if fin >= 0 else "")
    # Les photos : la plus longue liste du bien (sa galerie, ou celle des données structurées), puis celles des données
    # structurées qui y manquent ; sans galerie, l'image de partage et les <img> de la page (qui ne comptent pas comme sûres).
    ld = [u for x in ld if (u := _joindre(url, x))]
    principale = max([ld] + lecteur.galeries + [lecteur.galerie_imgs], key=lambda l: len(dedoublonner(l)))
    images = principale + [u for u in ld if u not in principale]
    page.sures = len(dedoublonner(images))
    if page.sures < 2:
        og = [u for x in (meta.get("og:image:secure_url"), meta.get("og:image")) if x and (u := _joindre(url, x))]
        images = images + og + lecteur.imgs
    page.images = images
    page.annoncees = photos_annoncees(t for _, _, t in lecteur.blocs)
    page.lecteurs.append("lecture directe")
    return page


def _joindre(base: str, u: str) -> str | None:
    try:
        return urljoin(base, str(u)[:JETON_MAX])
    except ValueError:
        return None


def lire_markdown(md: str, titre: str, url: str) -> Page:
    """Une page rendue en markdown par la recherche web."""
    page = Page(url=url, titre=_texte(str(titre or "")[:1000]))
    blocs, images = blocs_du_markdown(str(md or "")[:PAGE_MAX])
    page.description, debut, fin, page.retires = description_des_blocs(blocs)
    page.equipements = equipements_des_blocs(blocs)
    page.prix = prix_affiche(_avant(blocs, debut) if debut >= 0 else "\n".join(t for _, _, t in blocs[:12]), None)
    page.chiffres = chiffres_du_texte(_avant(blocs, fin) if fin >= 0 else "")
    page.images = [u for x in images if (u := _joindre(url, x))]
    page.sures = len(dedoublonner(page.images))
    page.annoncees = photos_annoncees(t for _, _, t in blocs)
    page.lecteurs.append("recherche web")
    return page


def cle_image(u: str) -> str:
    """La même photo sous ses variantes (« -1200.webp », « -480.avif », « .jpg ») : une seule clé."""
    p = urlparse(u)
    chemin = re.sub(r"\.(?:jpe?g|png|webp|avif)$", "", p.path.lower())
    chemin = re.sub(r"/(?:t_|w_|h_|c_|q_|f_)[a-z0-9_,:.-]{1,60}(?=/)", "", chemin)  # « /f_auto/t_web_dp_small/ » d'un CDN : la taille
    return f"{p.hostname}{_VARIANTE.sub('', chemin)}"


def _rang_format(u: str) -> int:
    chemin = urlparse(u).path.lower()
    variante = bool(_VARIANTE.search(re.sub(r"\.\w+$", "", chemin)))
    return (0 if re.search(r"\.(?:jpe?g|png)$", chemin) else 2) + (1 if variante else 0)


def dedoublonner(urls: list[str]) -> list[str]:
    """Une adresse par photo, dans l'ordre de la page : l'original en JPEG ou PNG plutôt qu'une variante WebP ou AVIF. Une
    adresse mal formée est écartée."""
    choix: dict[str, str] = {}
    for u in urls:
        try:
            if (not isinstance(u, str) or len(u) > JETON_MAX or not re.match(r"https?://", u) or _PAS_PHOTO.search(urlparse(u).path)
                    or u.lower().endswith((".svg", ".gif"))):
                continue
            k = cle_image(u)
            if k not in choix or _rang_format(u) < _rang_format(choix[k]):
                choix[k] = u
        except ValueError:
            continue
    return list(choix.values())


def _essais(u: str) -> list[str]:
    """Les adresses à essayer pour une photo : un WebP ou AVIF se cherche d'abord en JPEG, sans sa taille."""
    p = urlparse(u)
    if not re.search(r"\.(?:webp|avif)$", p.path, re.I):
        return [u]
    base = _VARIANTE.sub("", re.sub(r"\.\w+$", "", p.path))
    return [p._replace(path=f"{base}.jpg", query="").geturl(), u]


DISTANCE_VISUELLE = 3  # bits de 64 qui peuvent différer entre deux versions d'une même photo (résolution, recadrage léger)


def empreinte_visuelle(octets: bytes) -> int | None:
    """Une empreinte de 64 bits de ce que la photo montre (réduite à 8 × 8 en gris, chaque case au-dessus de la moyenne ou
    non) : la même photo servie en deux résolutions ou deux compressions donne la même, à quelques bits près."""
    try:
        from PIL import Image  # noqa: PLC0415 - déjà chargé par la lecture des dimensions
        with Image.open(io.BytesIO(octets)) as im:
            im = im.convert("L").resize((8, 8), Image.Resampling.BILINEAR)
            px = list(im.tobytes())
    except Exception:  # noqa: BLE001 - une image qui ne s'ouvre pas : pas d'empreinte, la photo reste
        return None
    if max(px) - min(px) < 12:
        return None  # un aplat : toutes les images unies auraient la même empreinte, la photo reste
    moyenne = sum(px) / len(px)
    return sum(1 << i for i, v in enumerate(px) if v > moyenne)


def id_photo(adresse: str) -> str:
    """L'identifiant d'une photo d'une page (12 caractères) : le même d'une lecture à l'autre de la page."""
    return hashlib.sha1(adresse.encode()).hexdigest()[:12]


@dataclass
class Photos:
    """Les photos d'une page, posées sur le disque dans l'ordre : (adresse, identifiant, empreinte) ; et ce qui a été
    écarté."""

    gardees: list = field(default_factory=list)
    petites: int = 0
    illisibles: int = 0
    doublons: int = 0
    au_dela: int = 0
    en_retard: int = 0


class Rendu:
    """Le rendu d'une page dans un navigateur (API REST de Browser Rendering, /content) : le HTML après JavaScript."""

    ADRESSES = ("https://api.cloudflare.com/client/v4/accounts/{compte}/browser-run/content",
                "https://api.cloudflare.com/client/v4/accounts/{compte}/browser-rendering/content")

    def __init__(self, jeton: str, compte: str, transport: httpx.AsyncBaseTransport | None = None, delai: float = DELAI_RENDU):
        self._jeton, self._compte, self._transport, self._delai = jeton, compte, transport, delai

    async def lire(self, url: str) -> str:
        try:
            return await asyncio.wait_for(self._lire(url), self._delai)
        except TimeoutError:
            raise ValueError("délai dépassé") from None

    async def _lire(self, url: str) -> str:
        corps = {"url": url, "gotoOptions": {"waitUntil": "networkidle2", "timeout": 30000}}
        async with httpx.AsyncClient(transport=self._transport, timeout=self._delai) as c:
            for adresse in self.ADRESSES:  # le nom actuel de l'API, puis l'ancien
                r = await c.post(adresse.format(compte=self._compte), json=corps,
                                 headers={"authorization": f"Bearer {self._jeton}"})
                if r.status_code != 404:
                    break
        if r.status_code >= 400:
            raise ValueError(f"le rendu répond {r.status_code}")
        if len(r.content) > PAGE_MAX * 2:
            raise ValueError("trop lourd")
        d = r.json()
        if not d.get("success") or not isinstance(d.get("result"), str):
            raise ValueError("le rendu n'a rien rendu")
        return d["result"][:PAGE_MAX]


async def _analyser(f, *a) -> Page:
    """Une analyse de page hors de la boucle, sous DELAI_ANALYSE."""
    try:
        return await asyncio.wait_for(asyncio.to_thread(f, *a), DELAI_ANALYSE)
    except TimeoutError:
        raise ValueError("page trop longue à lire") from None


class Lecteur:
    """Lire une page d'annonce et ses photos : la lecture directe, puis la recherche web, puis le rendu."""

    def __init__(self, portails=None, rendu: Rendu | None = None, ouvreur: Ouvreur | None = None):
        self.portails, self.rendu, self.ouvreur = portails, rendu, ouvreur or Ouvreur()

    async def lire(self, url: str) -> tuple[Page, list[str]]:
        """(la page lue, les échecs de chaque lecteur) ; LectureRefusee si le lien est refusé, ValueError si rien ne se lit."""
        url = await self.ouvreur.controler(url)
        page, echecs = Page(url=url), []
        try:
            final, type_, octets = await self.ouvreur.get(url, PAGE_MAX, DELAI_PAGE, "text/html,application/xhtml+xml")
            if "html" not in type_.lower() and not octets.lstrip()[:200].lower().startswith((b"<!doctype", b"<html")):
                raise ValueError("ce n'est pas une page web")
            page = await _analyser(lire_html, octets.decode(_encodage(type_, octets), "replace"), final)
        except LectureRefusee:
            raise
        except (ValueError, httpx.HTTPError) as e:
            echecs.append(f"lecture directe : {_cause(e)}")
        if not page.suffit() and self.portails is not None:
            try:
                d = await asyncio.wait_for(self.portails.lire(page.url or url), DELAI_RECHERCHE)
                page.completer(await _analyser(lire_markdown, str(d.get("content") or ""), str(d.get("title") or ""), page.url or url))
                page.lecteurs.append("recherche web")
            except TimeoutError:
                echecs.append("recherche web : délai dépassé")
            except (ValueError, httpx.HTTPError, AttributeError, TypeError) as e:
                echecs.append(f"recherche web : {_cause(e)}")
        if not page.suffit() and self.rendu is not None:
            try:
                page.completer(await _analyser(lire_html, await self.rendu.lire(page.url or url), page.url or url))
                page.lecteurs.append("rendu dans un navigateur")
            except (ValueError, httpx.HTTPError, TypeError) as e:
                echecs.append(f"rendu : {_cause(e)}")
        if not page.description and not page.images:
            raise ValueError("la page n'a pas pu être lue" + (f" ({' ; '.join(echecs)})" if echecs else " (elle ne montre ni description ni photos)"))
        page.lecteurs = list(dict.fromkeys(page.lecteurs))
        page.url = page.url or url
        titre, marques = sans_marque(page.titre, domaine(page.url), page.noms)
        page.titre = titre
        # Le nom tiré du domaine, sauf s'il est le lieu du bien (« cologny.example » pour une villa à Cologny).
        lieu = f" {_cle(page.adresse)} {_cle(page.titre)} "
        du_domaine = [n for n in noms_du_domaine(page.url) + noms_du_domaine(url) if f" {_cle(n)} " not in lieu]
        page.noms = list(dict.fromkeys(page.noms + marques + du_domaine))
        page.borner()
        return page, echecs

    async def brute(self, url: str) -> bytes:
        _, _, octets = await self.ouvreur.get(url, IMAGE_MAX, DELAI_IMAGE, "image/jpeg,image/png,image/*;q=0.5")
        return octets

    async def photo(self, url: str) -> bytes:
        """Une photo, sous contrôle et réencodée (reencoder) ; ValueError si elle ne se lit pas."""
        r = await self._une(url)
        if not isinstance(r, bytes):
            raise ValueError(f"photo {'trop petite' if r == 'petite' else 'illisible'}")
        return r

    async def _une(self, u: str) -> bytes | str:
        """Une photo réencodée, ou ce qui l'écarte (« petite », « illisible ») ; aucune erreur ne remonte."""
        for essai in _essais(u):
            try:
                octets = await self.brute(essai)
                return await asyncio.to_thread(reencoder, octets)
            except _Petite:
                return "petite"
            except Exception:  # noqa: BLE001 - adresse refusée ou mal formée, réseau, format : l'essai suivant
                continue
        return "illisible"

    async def photos(self, urls: list[str], dossier: Path) -> Photos:
        """Les photos de la page, téléchargées EN_MEME_TEMPS à la fois dans l'ordre de la page, réencodées, écartées si
        trop petites, illisibles ou en double, posées sur le disque (« <identifiant>.jpg ») ; PHOTOS_MAX au plus,
        DISQUE_MAX octets au plus, DELAI_PHOTOS en tout (ce qui est arrivé à temps reste)."""
        candidates = dedoublonner(urls)
        bilan = Photos(au_dela=max(0, len(candidates) - CANDIDATES_MAX))
        candidates = candidates[:CANDIDATES_MAX]
        boucle = asyncio.get_running_loop()
        fin = boucle.time() + DELAI_PHOTOS
        vues: set[str] = set()
        visuelles: list[int] = []
        poids, i = 0, 0
        while i < len(candidates):
            if len(bilan.gardees) >= PHOTOS_MAX or poids >= DISQUE_MAX:
                bilan.au_dela += len(candidates) - i
                break
            lot = candidates[i:i + EN_MEME_TEMPS]
            i += len(lot)
            taches = [asyncio.ensure_future(self._une(u)) for u in lot]
            reste = fin - boucle.time()
            if reste > 0:
                await asyncio.wait(taches, timeout=reste)
            for u, t in zip(lot, taches):
                if not t.done():
                    t.cancel()
                    bilan.en_retard += 1
                    continue
                r = t.result()
                if r == "petite":
                    bilan.petites += 1
                elif not isinstance(r, bytes):
                    bilan.illisibles += 1
                else:
                    empreinte = hashlib.sha1(r).hexdigest()
                    visuelle = await asyncio.to_thread(empreinte_visuelle, r)
                    if empreinte in vues or (visuelle is not None and any((visuelle ^ v).bit_count() <= DISTANCE_VISUELLE
                                                                         for v in visuelles)):
                        bilan.doublons += 1
                    elif len(bilan.gardees) >= PHOTOS_MAX or poids + len(r) > DISQUE_MAX:
                        bilan.au_dela += 1
                    else:
                        vues.add(empreinte)
                        if visuelle is not None:
                            visuelles.append(visuelle)
                        ident = id_photo(u)
                        await asyncio.to_thread((dossier / f"{ident}.jpg").write_bytes, r)
                        poids += len(r)
                        bilan.gardees.append((u, ident, empreinte))
            if boucle.time() >= fin:
                bilan.en_retard += len(candidates) - i
                break
        return bilan


def _encodage(type_: str, octets: bytes) -> str:
    m = re.search(r"charset=([\w-]{1,40})", type_, re.I) or re.search(rb"<meta[^>]{0,200}charset=[\"']?([\w-]{1,40})", octets[:4000], re.I)
    nom = m.group(1) if m else "utf-8"
    nom = nom.decode() if isinstance(nom, bytes) else nom
    try:
        "".encode(nom)
        return nom
    except LookupError:
        return "utf-8"


def _cause(e: Exception) -> str:
    if isinstance(e, httpx.TimeoutException):
        return "délai dépassé"
    if isinstance(e, httpx.HTTPError):
        return "le site ne répond pas"
    return str(e)[:120] or type(e).__name__


def sans_marque(titre: str, site: str, noms: list[str]) -> tuple[str, list[str]]:
    """« Maison familiale | Agence X » : le titre sans le nom du site ni celui de l'agence qui publie ; et les noms retirés
    (une marque de plus à contrôler)."""
    marques = [re.sub(r"[^a-z0-9]", "", x) for x in [site.split(".")[0] if site.count(".") <= 1 else site.split(".")[-2],
                                                    *(_cle(n) for n in noms)] if x]
    parties = re.split(r"\s+[|\-\u2013\u2014]\s+", str(titre or "")[:1000])
    retires = []
    while len(parties) > 1:
        fin = re.sub(r"[^a-z0-9]", "", _cle(parties[-1]))
        if not fin or not (any(m and m in fin for m in marques) or any(fin in m for m in marques if len(m) > 3)):
            break
        retires.append(parties.pop().strip())
    return " - ".join(parties).strip(), [r for r in retires if len(_cle(r)) >= 4]


def noms_du_domaine(url: str) -> list[str]:
    """Le nom de l'agence tiré de son domaine (« naef » pour naef.ch, « horizon leman » pour horizon-leman.ch), s'il est
    assez long et n'est pas un mot courant."""
    etiquettes = domaine(url).split(".")
    if len(etiquettes) < 2:
        return []
    nom = etiquettes[-3] if len(etiquettes) >= 3 and etiquettes[-2] in ("co", "com", "net", "org", "ac", "gov") else etiquettes[-2]
    mots = nom.split("-")
    if len(nom.replace("-", "")) < 4 or nom.replace("-", "") in _DOMAINES_COMMUNS or all(m in _DOMAINES_COMMUNS for m in mots):
        return []
    return [" ".join(mots)]


def references_a_controler(ref: str) -> list[str]:
    """Les formes de la référence que la fiche anonyme ne doit pas porter : la référence seule si elle ne peut pas être un
    nombre de la fiche (au moins 4 caractères, une lettre et un chiffre) ; toujours après « Réf », « Référence », « Objekt »."""
    ref = " ".join(str(ref or "").split())
    if not ref or len(ref) > 40:
        return []
    formes = [f"{x} {ref}" for x in ("Réf", "Référence", "Ref", "Reference", "Objekt", "Objektnummer")]
    if len(ref) >= 4 and re.search(r"[A-Za-z]", ref) and re.search(r"\d", ref):
        formes.insert(0, ref)
    return formes


def domaine(url: str) -> str:
    try:
        return (urlparse(url).hostname or "").removeprefix("www.")
    except ValueError:
        return ""


def cle_page(url: str) -> str:
    """La clé d'une page lue (24 caractères) : celle de ses médias (« web:<clé>#<photo> ») et de son état."""
    return hashlib.sha1(lien_valide(url).encode()).hexdigest()[:24]
