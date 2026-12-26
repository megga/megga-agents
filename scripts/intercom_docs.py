#!/usr/bin/env python3
"""La documentation officielle d'Intercom, en local, pour l'agent spécialiste du support (docs/intercom).

Intercom publie sa documentation en Markdown pour les modèles de langue (llms.txt). Ce script la télécharge dans un
cache hors du dépôt (`.cache/intercom/`, ignoré par git : le texte appartient à Intercom, le dépôt est public), puis
y cherche par mots. Les fiches de docs/intercom/connaissances en sont le résumé ; ce cache sert aux détails exacts
(une limite, un prix, un champ de l'API) et à vérifier qu'une fiche est toujours juste.

    python3 scripts/intercom_docs.py telecharger          # une fois, puis pour rafraîchir (quelques minutes)
    python3 scripts/intercom_docs.py chercher stripe refund
    python3 scripts/intercom_docs.py lire 9515824          # un article par son numéro, ou une adresse entière
    python3 scripts/intercom_docs.py etat

Rien d'autre que la bibliothèque standard de Python.
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import json
import re
import sys
import urllib.request
from datetime import date
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
CACHE = RACINE / ".cache" / "intercom"
INDEX_AIDE = "https://www.intercom.com/help/llms.txt"
INDEX_DEV = "https://developers.intercom.com/llms.txt"
INDEX_FIN = "https://fin.ai/llms.txt"
# Les guides des développeurs et la dernière référence stable de l'API ; les anciennes versions et les SDK mobiles
# (MEGGA n'a pas d'application) restent en ligne.
DEV_GARDES = ("docs/guides", "docs/build-an-integration", "docs/references/rest-api", "installing-intercom/web")
AGENT = {"User-Agent": "doc-reader"}


def _get(url: str) -> bytes | None:
    for _ in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=40) as r:
                return r.read()
        except Exception:  # noqa: BLE001 : une page qui ne répond pas est notée, pas fatale
            continue
    return None


def _propre(t: str) -> str:
    """Le texte sans images, sans adresses de liens ni balises : plus court à lire, rien de perdu pour le sens."""
    t = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", t)
    t = re.sub(r"\[([^\]]+)\]\((?:https?://[^)]+)\)", r"\1", t)
    t = re.sub(r"<[^>]+>", "", t)
    return re.sub(r"\n{3,}", "\n\n", t).strip()


def _aide(index: str) -> list[dict]:
    """Les articles en anglais de l'index du centre d'aide, avec leur rubrique."""
    lignes = index.split("\n")
    debut = next(i for i, l in enumerate(lignes) if l.strip() == "## English")
    fin = next((i for i in range(debut + 1, len(lignes)) if lignes[i].startswith("## ")), len(lignes))
    rubrique, pages = None, []
    for l in lignes[debut:fin]:
        if m := re.match(r"^### (.*)$", l):
            rubrique = m.group(1).strip()
        elif m := re.match(r"^- \[(.*?)\]\((https://[^)]+)\)", l):
            pages.append({"titre": m.group(1), "url": m.group(2), "rubrique": rubrique})
    return pages


def _dev(index: str, latest: str | None) -> list[dict]:
    pages = []
    for titre, url in re.findall(r"- \[(.*?)\]\((https://developers\.intercom\.com/[^)]+)\)", index):
        chemin = url.removeprefix("https://developers.intercom.com/")
        garde = chemin.startswith(DEV_GARDES) or (latest and chemin.startswith(f"docs/references/{latest}/"))
        if garde:
            pages.append({"titre": titre, "url": url, "rubrique": "Developers"})
    return pages


def _derniere_version(index: str) -> str | None:
    """La plus haute version numérotée de la référence (2.17 en décembre 2026), jamais « preview »."""
    vs = {tuple(map(int, v.split("."))) for v in re.findall(r"docs/references/(\d+\.\d+)/", index)}
    return ".".join(map(str, max(vs))) if vs else None


def _fichier(url: str) -> Path:
    nom = re.sub(r"^https://", "", url).replace("/", "__")
    return CACHE / "pages" / nom


def telecharger() -> int:
    (CACHE / "pages").mkdir(parents=True, exist_ok=True)
    index_aide = _get(INDEX_AIDE)
    index_dev = _get(INDEX_DEV)
    if not index_aide or not index_dev:
        print("Les index d'Intercom ne répondent pas : rien n'a changé.", file=sys.stderr)
        return 1
    ia, idv = index_aide.decode("utf-8", "replace"), index_dev.decode("utf-8", "replace")
    pages = _aide(ia) + _dev(idv, _derniere_version(idv))
    if fin := _get(INDEX_FIN):
        (CACHE / "fin-llms.txt").write_bytes(fin)

    def une(p: dict) -> bool:
        b = _get(p["url"])
        if b is None:
            return False
        _fichier(p["url"]).write_text(f"SOURCE: {p['url']}\n\n{_propre(b.decode('utf-8', 'replace'))}\n", encoding="utf-8")
        return True

    with cf.ThreadPoolExecutor(8) as ex:
        ok = list(ex.map(une, pages))
    manquees = [p["url"] for p, o in zip(pages, ok) if not o]
    (CACHE / "manifeste.json").write_text(json.dumps({
        "le": date.today().isoformat(), "pages": pages, "manquees": manquees,
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(pages) - len(manquees)} pages sur {len(pages)} dans {CACHE.relative_to(RACINE)}"
          + (f" ; {len(manquees)} sans réponse (relancer)" if manquees else ""))
    return 0


def _manifeste() -> dict:
    m = CACHE / "manifeste.json"
    if not m.exists():
        sys.exit("Pas encore de cache : python3 scripts/intercom_docs.py telecharger")
    return json.loads(m.read_text(encoding="utf-8"))


def chercher(mots: list[str], maximum: int) -> int:
    """Les pages qui contiennent le plus de ces mots (tous les mots d'abord), avec les lignes trouvées."""
    m = _manifeste()
    termes = [w.lower() for w in mots]
    resultats = []
    for p in m["pages"]:
        f = _fichier(p["url"])
        if not f.exists():
            continue
        texte = f.read_text(encoding="utf-8")
        bas = texte.lower()
        presents = sum(1 for t in termes if t in bas)
        if not presents:
            continue
        titre_bonus = sum(2 for t in termes if t in p["titre"].lower())
        score = (presents == len(termes), presents + titre_bonus, sum(bas.count(t) for t in termes))
        lignes = [l.strip() for l in texte.split("\n")[1:] if l.strip() and any(t in l.lower() for t in termes)]
        resultats.append((score, p, lignes))
    resultats.sort(key=lambda r: r[0], reverse=True)
    for _, p, lignes in resultats[:maximum]:
        print(f"## {p['titre']}  [{p['rubrique']}]\n{p['url']}")
        for l in lignes[:4]:
            print(f"  > {l[:240]}")
        print()
    if not resultats:
        print("Rien trouvé. Essayer d'autres mots, en anglais (les pages sont en anglais).")
    return 0


def lire(ref: str) -> int:
    m = _manifeste()
    for p in m["pages"]:
        if ref == p["url"] or re.search(rf"/articles/{re.escape(ref)}(-|\.md)", p["url"]):
            print(_fichier(p["url"]).read_text(encoding="utf-8"))
            return 0
    print("Page inconnue du cache. Une adresse entière, ou le numéro d'un article d'aide.", file=sys.stderr)
    return 1


def etat() -> int:
    m = _manifeste()
    a, mo, j = m["le"].split("-")
    print(f"Relevé le {j}.{mo}.{a} : {len(m['pages'])} pages, {len(m['manquees'])} sans réponse.")
    return 0


def main() -> int:
    a = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    s = a.add_subparsers(dest="geste", required=True)
    s.add_parser("telecharger")
    c = s.add_parser("chercher")
    c.add_argument("mots", nargs="+")
    c.add_argument("--max", type=int, default=8)
    lr = s.add_parser("lire")
    lr.add_argument("ref")
    s.add_parser("etat")
    x = a.parse_args()
    if x.geste == "telecharger":
        return telecharger()
    if x.geste == "chercher":
        return chercher(x.mots, x.max)
    if x.geste == "lire":
        return lire(x.ref)
    return etat()


if __name__ == "__main__":
    sys.exit(main())
