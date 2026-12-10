"""La fiche PDF d'une annonce (repris d'Alix FSP : fiche/).

La fiche se compose en JavaScript, par un gabarit pdfme depuis le 10.12.2026 (pdf-lib et ses coordonnées posées à la
main avant) : le service `fiche/` de l'image, appelé comme un processus (une demande JSON en entrée, le PDF en
sortie). Rien ne sort du conteneur. Le modèle de fiche du client (ses polices, son logo) se règle dans
Config.gestion.fiche.

Contrôle avant envoi (10.12.2026) : le PDF composé est relu ici, avec pypdf, une autre bibliothèque que celle qui l'a
écrit, et chaque texte que la fiche doit montrer (le service les tire des données, pas de la mise en page) doit s'y
retrouver, avec autant d'images que de photos posées. Sinon la fiche ne part pas, et l'agent sait ce qui manque.

Les photos d'une plaquette PDF reçue sortent par photos_pdf.py (pypdf et Pillow) depuis le 06.12.2026.
"""

from __future__ import annotations

import asyncio
import base64
import io
import json
import logging
import os
import re
import unicodedata
import weakref
from pathlib import Path

from pypdf import PdfReader
from pypdf.generic import ContentStream, DictionaryObject, IndirectObject, NameObject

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


def bilan_du_service(erreur: bytes) -> dict:
    """Le bilan que le service écrit en dernière ligne de sa sortie d'erreur : {"photos": n, "attendus": […], …}."""
    lignes = [x for x in erreur.decode(errors="replace").splitlines() if x.strip()]
    try:
        b = json.loads(lignes[-1]) if lignes else {}
    except ValueError:
        return {}
    return b if isinstance(b, dict) else {}


def photos_posees(erreur: bytes) -> int | None:
    """Le nombre de photos posées, d'après le bilan du service."""
    n = bilan_du_service(erreur).get("photos")
    return n if isinstance(n, int) and not isinstance(n, bool) and n >= 0 else None


# Le contrôle avant envoi. Le texte extrait d'un PDF n'a ni les espaces ni les coupures de ligne de l'original : on
# compare sans aucun blanc, en minuscules (les capitales de l'adresse et des libellés), ligatures défaites (NFKC). En
# arabe, Noto Sans Arabic dessine certaines lettres comme une forme de base et des points à part, et l'extraction ne
# rend que la forme de base (« غ » devient « ع ») : on compare alors le squelette des lettres, sans points ni voyelles.
_SQUELETTE = str.maketrans({**{c: "ٮ" for c in "بتثنيئىی"}, **{c: "ح" for c in "جحخ"}, **{c: "د" for c in "دذ"},
                            **{c: "ر" for c in "رز"}, **{c: "س" for c in "سش"}, **{c: "ص" for c in "صض"},
                            **{c: "ط" for c in "طظ"}, **{c: "ع" for c in "عغ"}, **{c: "ڡ" for c in "فق"},
                            **{c: "ه" for c in "هة"}, **{c: "ا" for c in "اأإآٱ"}, **{c: "و" for c in "وؤ"}})
_ARABE = re.compile(r"[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]")


def comparable(t: str) -> str:
    """Un texte tel que le contrôle le compare : sans blancs, en minuscules, ligatures défaites, l'arabe en squelette."""
    t = unicodedata.normalize("NFKC", str(t or ""))
    if _ARABE.search(t):
        t = re.sub(r"[\u064b-\u065f\u0670\u0640]", "", t.translate(_SQUELETTE))
    return re.sub(r"[\s\u00ad\u200b-\u200f\u2060\ufeff]+", "", t).casefold()


def _images_dessinees(page, reader: PdfReader) -> int:
    """Combien de fois une page dessine une image (Do), formes comprises."""
    def compter(contenu, res, profondeur: int) -> int:
        res = res.get_object() if isinstance(res, IndirectObject) else res
        if profondeur > 5 or not isinstance(res, DictionaryObject):
            return 0
        xo = res.get("/XObject")
        xo = xo.get_object() if xo is not None else {}
        n = 0
        for operandes, operateur in ContentStream(contenu, reader).operations:
            if operateur != b"Do" or not operandes or not isinstance(operandes[0], NameObject) or operandes[0] not in xo:
                continue
            ob = xo[operandes[0]].get_object()
            if ob.get("/Subtype") == "/Image":
                n += 1
            elif ob.get("/Subtype") == "/Form":
                n += compter(ob, ob.get("/Resources", res), profondeur + 1)
        return n

    contenu = page.get_contents()
    return compter(contenu, page.get("/Resources"), 0) if contenu is not None else 0


def controler(pdf: bytes, bilan: dict) -> None:
    """Le contrôle avant envoi : chaque texte attendu se retrouve dans le texte du PDF, et le PDF dessine autant
    d'images que de photos posées. Sinon une ValueError qui dit ce qui manque : la fiche ne part pas."""
    attendus, images, pieds = bilan.get("attendus"), bilan.get("images"), bilan.get("pieds") or []
    if not isinstance(attendus, list) or not isinstance(images, int):
        raise ValueError("la fiche n'est pas envoyée : le service de fiche n'a pas dit ce qu'elle doit contenir (contrôle impossible)")
    logging.getLogger("pypdf").setLevel(logging.ERROR)
    lecteur = PdfReader(io.BytesIO(pdf))
    textes, dessinees = [], 0
    manquants = []
    for i, page in enumerate(lecteur.pages):
        t = comparable(page.extract_text())
        # Les pieds de page (« 02 », la marque) se lisent avant le texte de la page : vérifiés puis ôtés, un paragraphe
        # coupé par une fin de page se lit d'un seul tenant.
        reste = [comparable(p) for p in (pieds[i] if i < len(pieds) else []) if comparable(p)]
        for _ in range(len(reste)):
            p = next((p for p in reste if t.startswith(p)), None)
            if p is None:
                break
            t, reste = t[len(p):], [x for x in reste if x is not p]
        manquants += [f"pied de la page {i + 1} : {p}" for p in reste]
        textes.append(t)
        dessinees += _images_dessinees(page, lecteur)
    tout = "".join(textes)
    manquants += [a for a in attendus if comparable(a) and comparable(a) not in tout]
    raisons = []
    if manquants:
        raisons.append(f"{len(manquants)} texte(s) absent(s) du PDF : " + " ; ".join(f"« {court(a, 60)} »" for a in manquants[:5])
                       + (" …" if len(manquants) > 5 else ""))
    if dessinees != images:
        raisons.append(f"{dessinees} image(s) dans le PDF pour {images} photo(s) posée(s)")
    if raisons:
        raise ValueError("la fiche n'est pas envoyée, le contrôle du PDF a échoué : " + " ; ".join(raisons)
                         + ". Dis-le au courtier, sans renvoyer la fiche.")


async def _ecrire(p, debut: bytes, photos: list[bytes]) -> None:
    """La demande au service, écrite morceau par morceau : chaque photo passe en base64 à son tour, jamais toutes
    ensemble (06.12.2026 : la demande entière pesait trois fois les photos dans la mémoire de l'agent)."""
    try:
        p.stdin.write(debut)
        for i, photo in enumerate(photos):
            p.stdin.write(b',"' if i else b'"')
            p.stdin.write(base64.b64encode(photo))
            p.stdin.write(b'"')
            await p.stdin.drain()
        p.stdin.write(b"]}")
        await p.stdin.drain()
    except (BrokenPipeError, ConnectionResetError):
        pass  # le service s'est arrêté : son code de sortie et son erreur le diront
    finally:
        p.stdin.close()


async def composer(fiche: dict, photos: list[bytes], modele: str, version: str = "marque", sans_prix: bool = False,
                   marque: str = "") -> Fiche:
    """Les octets du PDF, composés par le service de fiche, avec le nombre de photos posées (Fiche.photos)."""
    async with _verrou():
        debut = json.dumps({"modele": modele, "fiche": fiche, "version": version, "sans_prix": sans_prix,
                            "marque": marque}).encode()[:-1] + b', "photos": ['
        # Le service de fiche ne reçoit que ce qu'il lui faut : jamais les clés du conteneur (relecture du 16.11.2026).
        env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "TZ") if k in os.environ}
        p = await asyncio.create_subprocess_exec("node", str(SERVICE), stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                                                 stderr=asyncio.subprocess.PIPE, env=env)
        try:
            _, sortie, erreur = await asyncio.wait_for(asyncio.gather(_ecrire(p, debut, photos), p.stdout.read(), p.stderr.read()), DELAI)
            await p.wait()
        except asyncio.TimeoutError:
            p.kill()
            await p.wait()
            raise RuntimeError("la fiche a pris trop de temps") from None
    texte = erreur.decode(errors="replace")
    if p.returncode != 0 and "fiche intenable : " in texte:
        # Ce qui ne peut pas tenir sans rien couper : dit à l'agent, qui corrige ou le dit au courtier.
        raise ValueError("la fiche n'est pas composée : " + texte.split("fiche intenable : ", 1)[1][:500])
    if p.returncode != 0 or not sortie.startswith(b"%PDF"):
        raise RuntimeError(f"fiche non composée : {texte[:200]}")
    pdf = Fiche(sortie)
    pdf.photos = photos_posees(erreur)
    await asyncio.to_thread(controler, sortie, bilan_du_service(erreur))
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


# Les cases de la couverture, dans leur ordre ; toutes y tiennent depuis le gabarit pdfme (10.12.2026), par rangées de
# quatre au plus. Les autres chiffres vont dans les détails (10.12.2026 : l'année, la surface utile et les distances
# d'une plaquette se perdaient sans bruit).
CASES = ("surface", "chambres", "sdb", "pieces", "terrain")
EN_M2 = ("surface", "terrain")
DETAILS_MAX = 60
DETAIL_MAX = 500
_ESPACES = "    "
_UNITE_M2 = re.compile(r"\s*(?:m²|m2|m\s?2|mètres? carrés?|sq\.?\s?m)\s*$", re.I)


def nombre(champ: str, v) -> int | float:
    """Un chiffre de la couverture, lu sans ambiguïté : un entier, un décimal (5,5 ou 5.5), « 250 », « 1’200 m² » ;
    sinon une ValueError qui dit quel champ et pourquoi."""
    nom = f"chiffres.{champ}"
    if isinstance(v, bool) or v is None:
        raise ValueError(f"{nom} : {v!r} n'est pas un nombre")
    if isinstance(v, (int, float)):
        if v != v or v < 0 or v in (float("inf"),):
            raise ValueError(f"{nom} : {v!r} n'est pas un nombre positif")
        return int(v) if isinstance(v, float) and v.is_integer() else v
    if not isinstance(v, str):
        raise ValueError(f"{nom} : {type(v).__name__} n'est pas un nombre")
    t = v.strip()
    if champ in EN_M2:
        t = _UNITE_M2.sub("", t)
    t = t.strip(_ESPACES)
    # Les milliers : une apostrophe ou une espace entre groupes de trois chiffres (« 1’200 », « 1 200 »).
    if re.fullmatch(rf"\d{{1,3}}(?:[’'{_ESPACES}]\d{{3}})+", t):
        return int(re.sub(rf"[’'{_ESPACES}]", "", t))
    if re.fullmatch(r"\d+", t):
        return int(t)
    m = re.fullmatch(r"(\d+)[.,](\d+)", t)
    if m:
        if len(m.group(2)) == 3:  # « 1,200 » ou « 1.200 » : mille deux cents, ou un virgule deux ?
            raise ValueError(f"{nom} : « {court(v, 40)} » est ambigu (mille ou décimal ?) ; écris 1200 ou 1,2")
        x = float(f"{m.group(1)}.{m.group(2)}")
        return int(x) if x.is_integer() else x
    unite = " (seule l'unité m² est comprise, pour surface et terrain)" if re.search(r"\d", t) else ""
    raise ValueError(f"{nom} : « {court(v, 40)} » n'est pas un nombre sans ambiguïté{unite} ; écris par exemple 250 ou 5,5")


def chiffre_affiche(n: int | float, langue: str) -> str:
    """Un nombre tel qu'il s'affiche : les milliers d'un entier, un décimal tel quel (5,5 en français, 5.5 en anglais)."""
    if isinstance(n, int):
        return milliers(n, langue)
    return repr(n).replace(".", "." if langue == "en" else ",")


def libelle_de(cle: str) -> str:
    """Le libellé d'un chiffre sans case : « surface_utile » devient « Surface utile »."""
    t = " ".join(re.sub(r"[_\-]+", " ", str(cle)).split())
    return t[:1].upper() + t[1:]


def cle_libelle(t) -> str:
    """Un libellé comparable : sans accents, en minuscules, espaces resserrés."""
    s = "".join(c for c in unicodedata.normalize("NFD", str(t or "")) if unicodedata.category(c) != "Mn")
    return " ".join(re.sub(r"[^a-z0-9]+", " ", s.lower()).split())


def fiche_libre(e: dict, description: list, contact: dict | None, site: str = "", pertes: list | None = None) -> dict:
    """Une fiche à partir de ce que le courtier donne sur WhatsApp, pour un bien qui n'est pas sur le site : la
    même forme que celle que rend la gestion du site.

    Rien ne se perd sans bruit (10.12.2026) : un chiffre illisible lève une ValueError qui nomme le champ ; un chiffre
    sans case (année, surface utile, distance…) passe dans les détails ; une coupe (adresse trop longue, détails en
    trop…) s'ajoute à `pertes`, une phrase par coupe. Le titre et les équipements ne se coupent plus : la fiche les
    écrit sur autant de lignes qu'il faut."""
    langue = "en" if e.get("langue") == "en" else "fr"
    l = LIBELLES[langue]
    c = e.get("chiffres") or {}
    if not isinstance(c, dict):
        raise ValueError("chiffres : un objet {surface, chambres, sdb, pieces, terrain, et tout autre chiffre sous son nom}")
    pertes = pertes if pertes is not None else []

    def coupe(nom: str, t, n: int) -> str:
        brut = " ".join(str(t or "").split())
        if len(brut) > n:
            pertes.append(f"{nom} coupé à {n} caractères (« {brut[n:n + 30]}… » ne paraît pas)")
        return brut[:n]

    chiffres, en_plus = [], []
    for cle in CASES:
        if c.get(cle) is None or c.get(cle) == "":
            continue
        n = nombre(cle, c[cle])
        valeur = f"{chiffre_affiche(n, langue)} m²" if cle in EN_M2 else chiffre_affiche(n, langue)
        chiffres.append([l[cle], valeur])
    for cle, v in c.items():
        if cle in CASES or v is None or v == "":
            continue
        if isinstance(v, bool) or not isinstance(v, (str, int, float)):
            raise ValueError(f"chiffres.{court(cle, 40)} : {court(v, 40)!r} n'est pas un chiffre (un nombre ou un texte court)")
        en_plus.append([libelle_de(cle), str(v)])

    details = []
    for d in e.get("details") or []:
        if isinstance(d, (list, tuple)) and len(d) == 2:  # déjà découpée (les faits d'un PDF)
            details.append([str(d[0]).strip(), str(d[1]).strip()])
            continue
        p = re.split(r"\s*:\s*", str(d))
        if len(p) >= 2 and p[0].strip() and ":".join(p[1:]).strip():
            details.append([p[0].strip(), " : ".join(p[1:]).strip()])
        elif str(d).strip():
            raise ValueError(f"details : « {court(d, 60)} » n'a pas la forme « Libellé : valeur »")
    # Les chiffres en plus d'abord, sauf ceux qu'une ligne des détails donne déjà sous le même libellé.
    deja = {cle_libelle(x[0]) for x in details}
    details = [x for x in en_plus if cle_libelle(x[0]) not in deja] + details
    if len(details) > DETAILS_MAX:
        pertes.append(f"détails : {len(details) - DETAILS_MAX} ligne(s) au-delà des {DETAILS_MAX} ne paraissent pas "
                      f"({', '.join(court(x[0], 30) for x in details[DETAILS_MAX:][:5])}…)")
    details = [[coupe(f"détail « {court(a, 30)} »", a, 60), coupe(f"détail « {court(a, 30)} »", b, DETAIL_MAX)]
               for a, b in details[:DETAILS_MAX]]
    equipements = [" ".join(str(x).split()) for x in e.get("equipements") or [] if str(x or "").strip()]
    if len(equipements) > 24:
        pertes.append(f"équipements : {len(equipements) - 24} au-delà des 24 ne paraissent pas")
    return {
        "langue": langue, "titre": " ".join(str(e.get("titre") or "").split()), "adresse": coupe("adresse", e.get("adresse"), 120),
        "confidentiel": None, "prix": coupe("prix", e.get("prix"), 60) or l["sur"], "accroche": coupe("accroche", e.get("accroche"), 1000),
        "description": description, "chiffres": [{"libelle": a, "valeur": b} for a, b in chiffres], "details": details,
        "equipements": equipements[:24], "reference": None, "photos": [],
        "contact": contact and {"nom": contact.get("nom", ""), "fonction": contact.get("fonction", ""), "email": contact.get("email", ""),
                                "telephone": contact.get("telephone", ""), "site": site},
    }


# Les faits d'une plaquette transcrite (redaction.decouper_transcription) vers les champs d'une fiche, sans modèle.
FAITS_CASES = {
    "surface": ("surface habitable", "surface habitable nette", "surface", "living area", "living space"),
    "terrain": ("surface du terrain", "surface terrain", "terrain", "parcelle", "surface de la parcelle", "land area", "plot", "plot area"),
    "chambres": ("chambres", "chambres a coucher", "nombre de chambres", "bedrooms"),
    "sdb": ("salles de bains", "salles de bain", "salle de bains", "salle de bain", "bathrooms"),
    "pieces": ("pieces", "nombre de pieces", "rooms"),
}
FAITS_PRIX = ("prix", "prix de vente", "price", "loyer", "loyer mensuel", "rent")
FAITS_ADRESSE = ("adresse", "address")
FAITS_LIEU = ("commune", "localite", "ville", "quartier", "lieu", "location")
FAITS_EQUIPEMENTS = ("equipements", "prestations", "amenities", "equipements et prestations")


def depuis_faits(faits: list) -> dict:
    """Les faits d'une plaquette ({chiffres, prix, adresse, equipements, details}) : chaque fait trouve une place, aucun
    ne se perd ; un chiffre qui ne se lit pas sans ambiguïté reste en détail, tel qu'écrit."""
    sortie = {"chiffres": {}, "prix": "", "adresse": "", "equipements": [], "details": []}
    lieux = []
    for f in faits:
        if not isinstance(f, (list, tuple)) or len(f) != 2:
            continue
        libelle, valeur = str(f[0]).strip(), str(f[1]).strip()
        k = cle_libelle(libelle)
        case = next((c for c, noms in FAITS_CASES.items() if k in noms), None)
        if case and case not in sortie["chiffres"]:
            try:
                nombre(case, valeur)
                sortie["chiffres"][case] = valeur
                continue
            except ValueError:
                pass
        if k in FAITS_PRIX and not sortie["prix"]:
            sortie["prix"] = valeur
        elif k in FAITS_ADRESSE and not sortie["adresse"]:
            sortie["adresse"] = valeur
        elif k in FAITS_LIEU:
            lieux.append([libelle, valeur])
        elif k in FAITS_EQUIPEMENTS and not sortie["equipements"]:
            sortie["equipements"] = [x.strip() for x in re.split(r"[;,•]", valeur) if x.strip()]
        else:
            sortie["details"].append([libelle, valeur])
    # La commune et le quartier : l'adresse s'ils la font, sinon un détail s'ils n'y sont pas déjà.
    if not sortie["adresse"] and lieux:
        sortie["adresse"] = ", ".join(v for _, v in lieux)
    else:
        sortie["details"] += [x for x in lieux if cle_libelle(x[1]) not in cle_libelle(sortie["adresse"])]
    return sortie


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
