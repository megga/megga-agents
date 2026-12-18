"""La mémoire du service de fiche face aux photos qui la font monter (relecture du 16.12.2026) : Typst décode chaque photo
à pleine taille et les garde toutes jusqu'à la fin de la composition. Chaque cas est préparé comme en service
(fiche.preparer_photos), puis composé par le service, dans un processus neuf mesuré (mesure.mjs) :

  80 photos      80 photos différentes de 2400 × 1600 pixels, le plus de photos qu'une fiche porte (PHOTOS_FICHE)
  unies          3 images unies de 11 000 pixels de côté, moins de 1 Mo chacune (une page lue, une plaquette)
  80 carrées     80 JPEG carrés de 1200 pixels de côté (le plus de pixels au plus petit côté d'avant, COTE_MIN 1200)
  80 PNG 16 bits 80 PNG RVBA en 16 bits de 1200 × 1200 (Typst les gardait décodés à 8 octets par pixel)
  pire texte     les 80 carrées, avec le pire texte que les plafonds laissent passer (FLUX_MAX, CARACTERES_MAX :
                 399 détails de mots de 60 et 32 « W », la lettre la plus large, 40 000 caractères au plus)

MEGGA_FICHE_MOTEUR=pdfme mesure pdfme, pour comparer. Les photos préparées s'écrivent dans `--cache` ; `--preparees` les y relit au lieu de les préparer (dans un conteneur
amd64 émulé sur un Mac, le processus à part de photos_pdf ne peut pas s'isoler par seccomp et ne réduit rien). `--brut`
compose aussi les photos telles quelles, sans préparation, pour comparer (pas dans un conteneur à 1 Gio : le
service y serait arrêté). `--plafond` (en Mo) : code de sortie 1 si un cas préparé monte plus haut. Les images sont
faites une fois dans `--cache`.

    .venv/bin/python fiche/banc/memoire.py --cache /tmp/banc-memoire [--brut] [--plafond 600]

Dans l'image (le service, Node et le module natif de Typst de Linux), le dépôt monté en lecture :

    docker run --rm --memory=1g -v "$PWD:/src:ro" -v /chemin/cache:/cache megga-agents:<version> \\
        python /src/fiche/banc/memoire.py --cache /cache --plafond 600
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ICI = Path(__file__).resolve().parent


def png16_rvba(l: int, h: int, graine: int) -> bytes:
    """Un PNG RVBA en 16 bits par canal (Pillow n'en écrit pas) : des bandes en dégradé, compressées."""
    import array
    import struct
    import zlib

    def morceau(genre: bytes, donnees: bytes) -> bytes:
        return struct.pack(">I", len(donnees)) + genre + donnees + struct.pack(">I", zlib.crc32(genre + donnees))

    motif = array.array("H", [v for x in range(2 * l) for v in ((x * 50 + graine * 997) & 0xFFFF, graine * 800, 30000, 0xFFFF)])
    if sys.byteorder == "little":
        motif.byteswap()
    motif = motif.tobytes()
    donnees = zlib.compress(b"".join(b"\0" + motif[8 * (y % l):8 * (y % l + l)] for y in range(h)), 6)
    return (b"\x89PNG\r\n\x1a\n" + morceau(b"IHDR", struct.pack(">IIBBBBB", l, h, 16, 6, 0, 0, 0)) + morceau(b"IDAT", donnees)
            + morceau(b"IEND", b""))


def pire_texte() -> dict:
    """La fiche au pire texte que les plafonds du service laissent passer (fiche/src/typst/commun.mjs et pdf.mjs) : 399
    détails (FLUX_MAX, avec le paragraphe) de deux mots de « W », de 60 et 32 lettres, 39 934 caractères en tout
    (CARACTERES_MAX). Seul, il monte Typst à 263 Mo sur le Mac (16.12.2026), le pire des formes essayées (paragraphe,
    puces, rangées d'équipements, mots plus courts, mots de 200 lettres, le MOT_MAX du 16.12.2026 : 251 Mo au plus)."""
    return {**FICHE, "details": [["Détail", "W" * 60 + " " + "W" * 32] for _ in range(399)]}


def images(cache: Path) -> dict[str, list[Path]]:
    """Les photos de chaque cas, faites une fois dans `cache`."""
    from PIL import Image

    cache.mkdir(parents=True, exist_ok=True)
    cas = {"80 photos": [], "unies": [], "80 carrées": [], "80 PNG 16 bits": []}
    for i in range(80):
        f = cache / f"photo-{i:02d}.jpg"
        if not f.exists():
            bruit = Image.effect_noise((2400, 1600), 24 + i % 16).convert("RGB")
            fond = Image.new("RGB", (2400, 1600), ((i * 37) % 255, (i * 91) % 255, (i * 53) % 255))
            Image.blend(fond, bruit, 0.3).save(f, "JPEG", quality=80)
        cas["80 photos"].append(f)
    for i, couleur in enumerate([(200, 180, 150), (90, 120, 160), (30, 30, 30)]):
        f = cache / f"unie-{i}.jpg"
        if not f.exists():
            Image.new("RGB", (11_000, 11_000), couleur).save(f, "JPEG", quality=90)
        cas["unies"].append(f)
    for i in range(80):
        f = cache / f"carree-{i:02d}.jpg"
        if not f.exists():
            bruit = Image.effect_noise((1200, 1200), 24 + i % 16).convert("RGB")
            fond = Image.new("RGB", (1200, 1200), ((i * 37) % 255, (i * 91) % 255, (i * 53) % 255))
            Image.blend(fond, bruit, 0.3).save(f, "JPEG", quality=80)
        cas["80 carrées"].append(f)
        f = cache / f"png16-{i:02d}.png"
        if not f.exists():
            f.write_bytes(png16_rvba(1200, 1200, i))
        cas["80 PNG 16 bits"].append(f)
    cas["pire texte"] = cas["80 carrées"]
    return cas


FICHE = {"langue": "fr", "titre": "Banc de mémoire", "adresse": "Genève", "prix": "CHF 1", "description": ["Un texte."],
         "chiffres": [], "details": [["Type", "Villa"]], "equipements": []}


def composer(service: Path, photos: list[bytes], fiche: dict = FICHE) -> dict:
    """Le service de fiche (Typst, ou pdfme avec MEGGA_FICHE_MOTEUR=pdfme), dans un processus neuf : sa mémoire la plus haute, sa durée, les photos posées."""
    demande = json.dumps({"modele": "four-seasons-properties", "fiche": fiche, "version": "anonyme", "sans_prix": False,
                          "marque": ""}).encode()[:-1]
    demande += b', "photos": [' + b",".join(b'"' + base64.b64encode(p) + b'"' for p in photos) + b"]}"
    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as m:
        mesure = Path(m.name)
    env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "TZ", "MEGGA_FICHE_MOTEUR") if k in os.environ} | {"BANC_MESURE": str(mesure)}
    debut = time.perf_counter()
    p = subprocess.run(["node", "--import", (ICI / "mesure.mjs").as_uri(), str(service)], input=demande, capture_output=True,
                       env=env, check=False)
    duree = time.perf_counter() - debut
    try:
        rss = round(json.loads(mesure.read_text() or "{}").get("rss_max_ko", 0) / 1024)
    except (OSError, ValueError):
        rss = None
    mesure.unlink(missing_ok=True)
    lignes = [x for x in p.stderr.decode(errors="replace").splitlines() if x.strip()]
    if p.returncode != 0 or not p.stdout.startswith(b"%PDF"):
        return {"statut": f"échec (code {p.returncode}) : {(lignes[-1] if lignes else '')[:120]}", "rss_mo": rss, "duree_s": round(duree, 1)}
    bilan = json.loads(lignes[-1])
    return {"statut": "ok", "rss_mo": rss, "duree_s": round(duree, 1), "photos": bilan.get("photos"), "poids_mo": round(len(p.stdout) / 1e6, 1)}


def main() -> int:
    a = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    a.add_argument("--cache", required=True, type=Path)
    a.add_argument("--brut", action="store_true", help="composer aussi les photos telles quelles")
    a.add_argument("--plafond", type=int, default=0, help="Mo : code 1 si un cas préparé monte plus haut")
    a.add_argument("--preparees", action="store_true", help="relire les photos préparées d'un passage précédent")
    o = a.parse_args()
    racine = Path(os.environ.get("MEGGA_RACINE") or ("/app" if Path("/app/packs").is_dir() else ICI.parents[1]))
    sys.path.insert(0, str(racine))
    from packs.immobilier import fiche as fiches

    print(f"Service : {fiches.SERVICE} ; OCTETS_FICHE {fiches.OCTETS_FICHE:_} ; COTE_FICHE {fiches.COTE_FICHE} ; COTE_MIN {fiches.COTE_MIN}",
          flush=True)
    depasse = False
    for nom, chemins in images(o.cache).items():
        brutes = [c.read_bytes() for c in chemins]
        fiche = pire_texte() if nom == "pire texte" else FICHE
        if o.brut:
            print(f"{nom}, telles quelles : {composer(fiches.SERVICE, brutes, fiche)}", flush=True)
        dossier = o.cache / f"preparees-{nom.replace(' ', '-')}"
        debut = time.perf_counter()
        if o.preparees:
            preparees = [f.read_bytes() for f in sorted(dossier.glob("*.img"))]
        else:
            preparees = asyncio.run(fiches.preparer_photos(brutes))
            dossier.mkdir(exist_ok=True)
            for i, x in enumerate(preparees):
                (dossier / f"{i:02d}.img").write_bytes(x)
        preparation = round(time.perf_counter() - debut, 1)
        r = composer(fiches.SERVICE, preparees, fiche)
        print(f"{nom}, préparées ({preparation} s, {sum(map(len, preparees)) / 1e6:.1f} Mo) : {r}", flush=True)
        depasse |= bool(o.plafond) and (r["statut"] != "ok" or (r["rss_mo"] or 0) > o.plafond)
    return 1 if depasse else 0


if __name__ == "__main__":
    sys.exit(main())
