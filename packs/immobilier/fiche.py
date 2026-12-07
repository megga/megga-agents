"""La fiche PDF d'une annonce (repris d'Alix FSP : fiche/).

La fiche se compose en JavaScript (pdf-lib), comme chez Alix FSP, sans rien réécrire de sa mise en page : le
service `fiche/` de l'image, appelé comme un processus (une demande JSON en entrée, le PDF en sortie). Rien ne
sort du conteneur. Le modèle de fiche du client (ses polices, son logo) se règle dans Config.gestion.fiche.

Les photos d'une plaquette PDF reçue sortent par photos_pdf.py (pypdf et Pillow) depuis le 06.12.2026.
"""

from __future__ import annotations

import asyncio
import base64
import json
import os
import re
import unicodedata
import weakref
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
