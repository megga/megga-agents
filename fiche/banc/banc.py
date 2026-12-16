"""Le banc des fiches PDF (étape 0 du plan docs/superpowers/specs/2026-12-15-fiche-pdf-libre.md).

Il compose la fiche de chaque annonce, en français et en anglais, anonyme et de marque, avec chaque moteur (pdfme,
fiche/src/composer.mjs avec MEGGA_FICHE_MOTEUR=pdfme ; Typst, le même service par défaut), chaque fois dans un processus neuf, comme l'agent le
fait (packs/immobilier/fiche.py, composer). Pour chaque fiche, il note le nombre de pages, le remplissage de chaque
page de texte, les textes manquants selon le contrôle avant envoi, les blocs plus hauts qu'une page (la fiche est
alors « intenable »), la durée, la mémoire la plus haute du processus et le poids du PDF. Il garde l'image de douze
fiches témoins, pour chaque moteur, et sort un rapport lisible (rapport.md) et ses chiffres (rapport.json).

Avec --reference (un rapport.json précédent), il dit l'écart : « 3 fiches gagnent une page, 0 perd un texte ». Avec
--exiger, il sort en erreur si une fiche perd un texte ou ne se compose plus, et, avec le moteur en service (Typst), si
une page de texte tenait sur la page d'avant ou si une ou deux lignes restent seules en haut d'une page : c'est la
porte de la CI.

Deux sources :
  --objets, --chassis, --gestion : les annonces du site, construites par la gestion elle-même (fiche/banc/fiches.mjs) ;
  --fiches : des fiches déjà construites (fiche/banc/essai/fiches.json, sans donnée réelle, pour la CI).

Les photos : celles du dossier --images quand elles y sont ; sinon une image de remplacement de taille réaliste (JPEG
de 1400 × 933, environ 180 Ko, la moyenne des photos du site), distincte pour chaque rang dans la fiche. Le rapport
compte les unes et les autres.

  .venv/bin/python fiche/banc/banc.py --objets … --chassis … --gestion … --images … --sortie /tmp/banc
"""

from __future__ import annotations

import argparse
import base64
import concurrent.futures
import datetime as dt
import json
import os
import platform
import random
import statistics
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ICI = Path(__file__).resolve().parent
FICHE = ICI.parent
sys.path.insert(0, str(ICI))
sys.path.insert(0, str(FICHE.parent))

from analyse import PRESQUE_VIDE, analyser, comparaison, planche  # noqa: E402

# Un seul service, fiche/src/composer.mjs : Typst par défaut, pdfme avec MEGGA_FICHE_MOTEUR=pdfme.
SERVICE = FICHE / "src" / "composer.mjs"
MOTEURS = {"pdfme": {"MEGGA_FICHE_MOTEUR": "pdfme"}, "typst": {}}
EN_SERVICE = "typst"
VERSIONS = ("anonyme", "marque")
MODELE = "four-seasons-properties"
MARQUE = "Four Seasons Properties"
PHOTOS_FICHE = 80  # packs/immobilier/annonces.py : une fiche porte au plus 80 photos
DELAI = 180
# Le code de mise en page de chaque moteur, pour le rapport.
CODE = {"pdfme": [FICHE / "src" / "pdf.js"],
        "typst": [FICHE / "src" / "typst" / "fiche.typ", FICHE / "src" / "typst" / "pdf.mjs", FICHE / "src" / "typst" / "commun.mjs"]}


# ── Les photos de remplacement ──────────────────────────────────

def photos_de_remplacement(dossier: Path, nombre: int = PHOTOS_FICHE) -> list[Path]:
    """`nombre` JPEG distincts de 1400 × 933 (environ 180 Ko chacun), faits une fois : des taches de couleur douces et un
    grain fin, pour que la compression pèse comme une photo. Une fiche prend la n-ième pour sa n-ième photo absente."""
    from PIL import Image, ImageFilter

    dossier.mkdir(parents=True, exist_ok=True)
    chemins = []
    for n in range(nombre):
        p = dossier / f"remplacement-{n:02d}.jpg"
        chemins.append(p)
        if p.exists():
            continue
        r = random.Random(n)
        petit = Image.new("RGB", (28, 19))
        petit.putdata([(r.randrange(60, 220), r.randrange(60, 220), r.randrange(60, 220)) for _ in range(28 * 19)])
        grand = petit.resize((1400, 933), Image.BICUBIC)
        grain = Image.effect_noise((1400, 933), 26).convert("RGB")
        image = Image.blend(grand, grain, 0.16).filter(ImageFilter.SMOOTH)
        image.save(p, "JPEG", quality=91)
    return chemins


# ── Les fiches ──────────────────────────────────────────────────

def fiches_du_site(objets: str, chassis: str, gestion: str) -> list[dict]:
    r = subprocess.run(["node", str(ICI / "fiches.mjs"), objets, chassis, gestion], capture_output=True, check=False)
    if r.returncode:
        raise SystemExit(f"fiches.mjs : {r.stderr.decode(errors='replace')[:500]}")
    return json.loads(r.stdout)


def site_du_bien(slug: str) -> str:
    """Comme packs/immobilier/gestion.py (site_du_bien) avec le réglage de clients/four-seasons-properties.yaml."""
    for prefixe, url in (("marbella", "fspmarbella.com"), ("dubai", "fspdubai.com")):
        if slug.startswith(f"{prefixe}-"):
            return url
    return "fspgeneva.com"


def pour_la_version(fiche: dict, slug: str, version: str) -> dict:
    """La fiche telle que l'agent l'envoie au service (packs/immobilier/annonces.py, fiche_du_site)."""
    from packs.immobilier.fiche import anonymiser

    fiche = json.loads(json.dumps(fiche))
    if fiche.get("contact"):
        fiche["contact"]["site"] = site_du_bien(slug)
    return anonymiser(fiche, MARQUE) if version == "anonyme" else fiche


def traits(f: dict) -> dict:
    """De quoi choisir les fiches témoins."""
    desc = f["fiche"].get("description") or []
    texte = (f["fiche"].get("accroche") or "") + "".join(b if isinstance(b, str) else json.dumps(b, ensure_ascii=False) for b in desc)
    return {
        "longueur": len(texte),
        "structure": sum(1 for b in desc if isinstance(b, list) and b and b[0] in ("titre", "liste")),
        "paragraphes": sum(1 for b in desc if isinstance(b, str)),
        "details": len(f["fiche"].get("details") or []),
        "equipements": len(f["fiche"].get("equipements") or []),
        "photos": len(f.get("fichiers") or []),
        "titre": len(f["fiche"].get("titre") or ""),
        "prive": bool(f["fiche"].get("confidentiel")),
    }


def temoins(fiches: list[dict], bellevue: str) -> list[dict]:
    """Douze fiches qui couvrent les cas : (slug, langue, version, raison). Une annonce ne sert qu'une fois."""
    pris: set[str] = set()
    choix = []

    def prendre(raison, langue, version, cle, filtre=lambda f, t: True, plus_grand=True):
        candidats = [(f, traits(f)) for f in fiches if f["langue"] == langue and f["slug"] not in pris]
        candidats = [(f, t) for f, t in candidats if filtre(f, t)]
        if not candidats:
            return
        f, _ = (max if plus_grand else min)(candidats, key=lambda x: (cle(x[1]), x[0]["slug"]))
        pris.add(f["slug"])
        choix.append({"slug": f["slug"], "langue": langue, "version": version, "raison": raison})

    prendre("Bellevue (le cas du 15.12)", "fr", "anonyme", lambda t: 0, lambda f, t: f["slug"] == bellevue)
    prendre("la plus longue description", "fr", "marque", lambda t: t["longueur"])
    prendre("le plus d'intertitres et de listes", "fr", "anonyme", lambda t: t["structure"])
    prendre("le plus de détails", "fr", "marque", lambda t: t["details"])
    prendre("le plus d'équipements", "fr", "anonyme", lambda t: t["equipements"])
    prendre("anglais, la plus longue description", "en", "marque", lambda t: t["longueur"])
    prendre("anglais, le plus d'intertitres et de listes", "en", "anonyme", lambda t: t["structure"])
    prendre("mandat off-market (confidentiel)", "fr", "anonyme", lambda t: t["longueur"], lambda f, t: t["prive"])
    prendre("la plus courte description", "fr", "marque", lambda t: t["longueur"], plus_grand=False)
    prendre("le plus de photos", "fr", "anonyme", lambda t: t["photos"])
    prendre("le plus long titre", "fr", "marque", lambda t: t["titre"])
    prendre("le plus de paragraphes sans intertitre ni liste", "fr", "marque", lambda t: t["paragraphes"], lambda f, t: not t["structure"])
    return choix


# ── Une composition ─────────────────────────────────────────────

def composer(moteur: str, fiche: dict, photos: list[bytes], version: str) -> dict:
    """Le service de fiche du moteur, dans un processus neuf, mesuré : sa durée, sa mémoire, son PDF et son bilan."""
    demande = json.dumps({"modele": MODELE, "fiche": fiche, "version": version, "sans_prix": False, "marque": MARQUE}).encode()[:-1]
    demande += b', "photos": [' + b",".join(b'"' + base64.b64encode(p) + b'"' for p in photos) + b"]}"
    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as m:
        mesure = Path(m.name)
    env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "TZ") if k in os.environ} | {"BANC_MESURE": str(mesure)} | MOTEURS[moteur]
    debut = time.perf_counter()
    try:
        p = subprocess.run(["node", "--import", (ICI / "mesure.mjs").as_uri(), str(SERVICE)], input=demande,
                           capture_output=True, env=env, timeout=DELAI, check=False)
    except subprocess.TimeoutExpired:
        mesure.unlink(missing_ok=True)
        return {"statut": "erreur", "erreur": f"plus de {DELAI} s"}
    duree = time.perf_counter() - debut
    try:
        m = json.loads(mesure.read_text() or "{}")
    except (OSError, ValueError):
        m = {}
    mesure.unlink(missing_ok=True)
    erreur = p.stderr.decode(errors="replace")
    r = {"duree_s": round(duree, 3), "duree_interne_s": round(m.get("duree_ms", 0) / 1000, 3),
         "rss_mo": round(m.get("rss_max_ko", 0) / 1024, 1)}
    if p.returncode == 0 and p.stdout.startswith(b"%PDF"):
        lignes = [x for x in erreur.splitlines() if x.strip()]
        r |= {"statut": "ok", "pdf": p.stdout, "bilan": json.loads(lignes[-1]), "poids_ko": round(len(p.stdout) / 1024, 1)}
    elif "fiche intenable : " in erreur:
        constat = erreur.split("fiche intenable : ", 1)[1].split("\n", 1)[0]
        r |= {"statut": "intenable", "erreur": constat[:300], "bloc_trop_haut": "plus haut qu'une page" in constat}
    else:
        r |= {"statut": "erreur", "erreur": erreur.strip()[:300]}
    return r


# ── Le rapport ──────────────────────────────────────────────────

def quantile(valeurs: list[float], q: float):
    if not valeurs:
        return None
    v = sorted(valeurs)
    return v[min(len(v) - 1, int(round(q * (len(v) - 1))))]


def synthese(resultats: list[dict], moteur: str) -> dict:
    rs = [r["moteurs"][moteur] for r in resultats if moteur in r["moteurs"]]
    ok = [r for r in rs if r["statut"] == "ok"]
    remplis = [v for r in ok for v in r["remplissage"].values()]
    dernieres = [r["derniere_texte"] for r in ok if r["derniere_texte"] is not None]
    return {
        "fiches": len(rs),
        "composees": len(ok),
        "intenables": sum(1 for r in rs if r["statut"] == "intenable"),
        "blocs_trop_hauts": sum(1 for r in rs if r.get("bloc_trop_haut")),
        "erreurs": sum(1 for r in rs if r["statut"] == "erreur"),
        "controle_refuse": sum(1 for r in ok if not r["controle"]),
        "textes_manquants": sum(r["manquants"] for r in ok),
        "pages": sum(r["pages"] for r in ok),
        "pages_texte": sum(r["pages_texte"] for r in ok),
        "pages_mediane": quantile([r["pages"] for r in ok], 0.5),
        "fiches_page_presque_vide": sum(1 for r in ok if r["presque_vides"]),
        "pages_presque_vides": sum(len(r["presque_vides"]) for r in ok),
        "fiches_page_evitable": sum(1 for r in ok if r["evitables"]),
        "fiches_lignes_seules": sum(1 for r in ok if r.get("lignes_seules")),
        "lignes_seules": sum(len(r.get("lignes_seules") or []) for r in ok),
        "fiches_avertissements": sum(1 for r in ok if r.get("avertissements")),
        "fiches_hors_marges": sum(1 for r in ok if r.get("hors_marges")),
        "remplissage_moyen": round(statistics.mean(remplis), 3) if remplis else None,
        "derniere_page_mediane": quantile(dernieres, 0.5),
        "duree_mediane_s": quantile([r["duree_s"] for r in rs if "duree_s" in r], 0.5),
        "duree_p95_s": quantile([r["duree_s"] for r in rs if "duree_s" in r], 0.95),
        "duree_max_s": max((r["duree_s"] for r in rs if "duree_s" in r), default=None),
        "rss_median_mo": quantile([r["rss_mo"] for r in rs if r.get("rss_mo")], 0.5),
        "rss_p95_mo": quantile([r["rss_mo"] for r in rs if r.get("rss_mo")], 0.95),
        "rss_max_mo": max((r["rss_mo"] for r in rs if r.get("rss_mo")), default=None),
        "poids_median_ko": quantile([r["poids_ko"] for r in ok], 0.5),
        "poids_p95_ko": quantile([r["poids_ko"] for r in ok], 0.95),
        "poids_max_ko": max((r["poids_ko"] for r in ok), default=None),
    }


def comparer(actuel: list[dict], reference: list[dict], moteur: str, moteur_ref: str | None = None) -> dict:
    """L'écart d'un moteur avec la référence, fiche par fiche (même annonce, langue et version) ; la référence d'un autre
    moteur avec `moteur_ref` (Typst contre la fiche pdfme en service). « gagnent_page » : la fiche a plus de pages que
    la référence. Une fiche absente de la référence (« nouvelles ») est jugée seule, sur ce qui ne demande pas de
    référence : elle se compose, ne perd aucun texte au contrôle, n'a ni page évitable, ni ligne seule, ni lettre hors
    des marges (relecture du 16.12.2026 : elle passait sans être jugée)."""
    ref = {r["cle"]: r["moteurs"].get(moteur_ref or moteur) for r in reference}
    e = {"gagnent_page": [], "perdent_page": [], "perdent_texte": [], "retrouvent_texte": [], "ne_se_composent_plus": [],
         "se_composent": [], "nouvelles": [], "disparues": sorted(set(ref) - {r["cle"] for r in actuel}),
         "page_evitable": [], "lignes_seules": [], "hors_marges": [], "avertissements": []}
    for r in actuel:
        a, b = r["moteurs"].get(moteur), ref.get(r["cle"])
        if a is None:
            continue
        if b is None:
            e["nouvelles"].append(r["cle"])
            if a["statut"] != "ok":
                e["ne_se_composent_plus"].append(r["cle"])
                continue
        else:
            if b["statut"] == "ok" and a["statut"] != "ok":
                e["ne_se_composent_plus"].append(r["cle"])
            elif b["statut"] != "ok" and a["statut"] == "ok":
                e["se_composent"].append(r["cle"])
            if a["statut"] != "ok" or b["statut"] != "ok":
                continue
        if a.get("evitables"):
            e["page_evitable"].append(r["cle"])
        if a.get("lignes_seules"):
            e["lignes_seules"].append(r["cle"])
        if a.get("hors_marges"):
            e["hors_marges"].append(r["cle"])
        if a.get("avertissements"):
            e["avertissements"].append(r["cle"])
        if b is None:
            if a["manquants"] or not a["controle"]:
                e["perdent_texte"].append(r["cle"])
            continue
        if a["pages"] > b["pages"]:
            e["gagnent_page"].append(r["cle"])
        elif a["pages"] < b["pages"]:
            e["perdent_page"].append(r["cle"])
        if a["manquants"] > b["manquants"] or (b["controle"] and not a["controle"]):
            e["perdent_texte"].append(r["cle"])
        elif a["manquants"] < b["manquants"]:
            e["retrouvent_texte"].append(r["cle"])
    return e


def reference_de(liste: list[dict]) -> list[dict]:
    """Ce que comparer() lit d'un passage : pour chaque fiche et chaque moteur, le statut, les pages et le contrôle."""
    garder = ("statut", "pages", "manquants", "controle", "evitables", "lignes_seules", "hors_marges")
    return [{"cle": r["cle"], "moteurs": {m: {k: x[k] for k in garder if k in x} for m, x in r["moteurs"].items()}} for r in liste]


def phrase(e: dict) -> str:
    n = lambda k: len(e[k])  # noqa: E731
    s = (f"{n('gagnent_page')} fiche(s) gagnent une page ou plus, {n('perdent_page')} en perdent, "
         f"{n('perdent_texte')} perd(ent) un texte, {n('ne_se_composent_plus')} ne se compose(nt) plus")
    extra = [f"{n(k)} {t}" for k, t in (("retrouvent_texte", "retrouve(nt) un texte"), ("se_composent", "se compose(nt) à nouveau"),
                                          ("page_evitable", "avec une page évitable"), ("lignes_seules", "avec une ou deux lignes seules en haut d'une page"),
                                          ("hors_marges", "avec une lettre hors des marges"),
                                          ("avertissements", "avec un avertissement du moteur (noté au journal, la fiche part)"),
                                          ("nouvelles", "nouvelle(s)"), ("disparues", "disparue(s)")) if n(k)]
    return s + (", " + ", ".join(extra) if extra else "")


def lignes_de_code(chemins: list[Path]) -> int:
    return sum(sum(1 for l in p.read_text(encoding="utf-8").splitlines() if l.strip()) for p in chemins)


def ligne_vide(cle: str, x: dict) -> str:
    """Une fiche qui a une page de texte presque vide : laquelle, son remplissage, celui de la page d'avant."""
    pc = lambda v: f"{v * 100:.0f} %"  # noqa: E731
    morceaux = []
    for p in x["presque_vides"]:
        avant = x["remplissage"].get(str(p - 1))
        m = f"page {p} sur {x['pages']} ({pc(x['remplissage'][str(p)])}"
        m += f", la page d'avant à {pc(avant)})" if avant is not None else ")"
        if p in x["evitables"]:
            m += ", son contenu tenait sur la page d'avant"
        morceaux.append(m)
    return f"- {cle} : " + " ; ".join(morceaux)


def ecrire_rapport(sortie: Path, meta: dict, resultats: list[dict], ecarts: dict) -> None:
    moteurs = meta["moteurs"]
    sy = {m: synthese(resultats, m) for m in moteurs}
    pc = lambda x: "—" if x is None else f"{x * 100:.0f} %"  # noqa: E731
    v = lambda x, u="": "—" if x is None else f"{x}{u}"  # noqa: E731
    l = [f"# Banc des fiches PDF, {meta['date']}", ""]
    l += [f"{meta['annonces']} annonces ({meta['source']}), {meta['fiches']} fiches par moteur (fr et en, anonyme et "
          f"marque). Photos : {meta['photos_reelles']} réelles, {meta['photos_remplacement']} de remplacement (JPEG "
          f"1400 × 933, ~180 Ko, absentes du disque). {meta['parallele']} composition(s) à la fois sur {meta['machine']}.", ""]
    l += [f"Moteurs : {', '.join(f'{m} ({meta['versions'][m]})' for m in moteurs)}.", ""]
    l += ["## Synthèse", "", "| | " + " | ".join(moteurs) + " |", "|---|" + "---|" * len(moteurs)]
    rangs = [
        ("Fiches composées", lambda s: f"{s['composees']} / {s['fiches']}"),
        ("Intenables (dont bloc plus haut qu'une page)", lambda s: f"{s['intenables']} ({s['blocs_trop_hauts']})"),
        ("Erreurs", lambda s: s["erreurs"]),
        ("Refusées par le contrôle avant envoi", lambda s: s["controle_refuse"]),
        ("Textes manquants (total)", lambda s: s["textes_manquants"]),
        ("Pages (total)", lambda s: s["pages"]),
        ("Pages de texte (total)", lambda s: s["pages_texte"]),
        ("Pages par fiche (médiane)", lambda s: v(s["pages_mediane"])),
        (f"Fiches avec une page de texte remplie à moins de {PRESQUE_VIDE:.0%}".replace("%", " %"), lambda s: s["fiches_page_presque_vide"]),
        (f"Pages de texte remplies à moins de {PRESQUE_VIDE:.0%}".replace("%", " %"), lambda s: s["pages_presque_vides"]),
        ("dont le contenu tenait sur la page d'avant (fiches)", lambda s: s["fiches_page_evitable"]),
        ("Une ou deux lignes seules en haut d'une page (fiches / cas)", lambda s: f"{s['fiches_lignes_seules']} / {s['lignes_seules']}"),
        ("Avertissements du moteur (mise en page qui ne converge pas…) (fiches)", lambda s: s.get("fiches_avertissements", 0)),
        ("Une lettre hors des marges (fiches)", lambda s: s.get("fiches_hors_marges", 0)),
        ("Remplissage moyen d'une page de texte", lambda s: pc(s["remplissage_moyen"])),
        ("Remplissage de la dernière page de texte (médiane)", lambda s: pc(s["derniere_page_mediane"])),
        ("Durée d'une fiche, médiane / p95 / max", lambda s: f"{v(s['duree_mediane_s'], ' s')} / {v(s['duree_p95_s'], ' s')} / {v(s['duree_max_s'], ' s')}"),
        ("Mémoire du processus, médiane / p95 / max", lambda s: f"{v(s['rss_median_mo'], ' Mo')} / {v(s['rss_p95_mo'], ' Mo')} / {v(s['rss_max_mo'], ' Mo')}"),
        ("Poids du PDF, médiane / p95 / max", lambda s: f"{v(s['poids_median_ko'], ' Ko')} / {v(s['poids_p95_ko'], ' Ko')} / {v(s['poids_max_ko'], ' Ko')}"),
        ("Lignes du code de mise en page", lambda s: None),
    ]
    for nom, f in rangs:
        if nom.startswith("Lignes"):
            l.append(f"| {nom} | " + " | ".join(str(meta["code"][m]) for m in moteurs) + " |")
        else:
            l.append(f"| {nom} | " + " | ".join(str(f(sy[m])) for m in moteurs) + " |")
    l.append("")
    if len(moteurs) == 2:
        a, b = moteurs
        gagne = perd = egal = 0
        exemples = []
        for r in resultats:
            x, y = r["moteurs"].get(a), r["moteurs"].get(b)
            if not (x and y and x["statut"] == y["statut"] == "ok"):
                continue
            if y["pages"] < x["pages"]:
                gagne += 1
            elif y["pages"] > x["pages"]:
                perd += 1
            else:
                egal += 1
            exemples.append((x["pages"] - y["pages"], r["cle"], x["pages"], y["pages"]))
        l += [f"## {a} et {b}, fiche par fiche", "",
              f"Sur les fiches que les deux composent : {b} en fait {gagne} plus courtes, {perd} plus longues, {egal} de même longueur.", ""]
        exemples.sort(reverse=True)
        if exemples:
            l += [f"| Fiche | Pages {a} | Pages {b} |", "|---|---|---|"]
            l += [f"| {c} | {x} | {y} |" for _, c, x, y in exemples[:15]]
            l.append("")
    if ecarts:
        l += ["## Écart avec la référence", ""]
        l += [f"- {m} : {phrase(e)}." for m, e in ecarts.items()]
        l.append("")
    l += ["## Fiches témoins", "", "| Fiche | Raison | " + " | ".join(moteurs) + " | Côte à côte |", "|---|---|" + "---|" * (len(moteurs) + 1)]
    for t in meta["temoins"]:
        cle = t["cle"]
        r = next((x for x in resultats if x["cle"] == cle), None)
        cellules = []
        for m in moteurs:
            x = r["moteurs"].get(m) if r else None
            cellules.append("—" if not x else (f"{x['pages']} p." if x["statut"] == "ok" else x["statut"]) + (f" [png]({t['images'].get(m, '')})" if t["images"].get(m) else ""))
        l.append(f"| {cle} | {t['raison']} | " + " | ".join(cellules) + f" | [png]({t['images'].get('cote_a_cote', '')}) |")
    l.append("")
    for m in moteurs:
        rs = [(r["cle"], r["moteurs"][m]) for r in resultats if m in r["moteurs"]]
        pb = [(c, x) for c, x in rs if x["statut"] != "ok" or not x["controle"]]
        vides = [(c, x) for c, x in rs if x["statut"] == "ok" and x["presque_vides"]]
        l += [f"## {m} : fiches qui ne partent pas ({len(pb)})", ""]
        l += [f"- {c} : {x.get('erreur') or x.get('raison')}" for c, x in pb[:40]] or ["Aucune."]
        if len(pb) > 40:
            l.append(f"- … et {len(pb) - 40} autres (rapport.json)")
        l += ["", f"## {m} : pages de texte presque vides ({len(vides)} fiches)", ""]
        l += [ligne_vide(c, x) for c, x in vides[:40]] or ["Aucune."]
        if len(vides) > 40:
            l.append(f"- … et {len(vides) - 40} autres (rapport.json)")
        seules = [(c, x) for c, x in rs if x["statut"] == "ok" and x.get("lignes_seules")]
        l += ["", f"## {m} : une ou deux lignes seules en haut d'une page ({len(seules)} fiches)", ""]
        l += [f"- {c} : {' ; '.join(x['lignes_seules'])}" for c, x in seules[:40]] or ["Aucune."]
        l.append("")
    (sortie / "rapport.md").write_text("\n".join(l), encoding="utf-8")


# ── Le banc ─────────────────────────────────────────────────────

def principal(argv: list[str] | None = None) -> int:
    a = argparse.ArgumentParser(description="Le banc des fiches PDF")
    a.add_argument("--objets", help="config/myproperties-objets.json du site")
    a.add_argument("--chassis", help="config/myproperties-chassis.json du site")
    a.add_argument("--gestion", help="templates/myproperties/gestion/fiche.mjs du site")
    a.add_argument("--images", help="le dossier des photos du site (templates/myproperties/images)")
    a.add_argument("--fiches", help="des fiches déjà construites, à la place des annonces du site")
    a.add_argument("--sortie", required=True)
    a.add_argument("--moteurs", default="pdfme,typst")
    a.add_argument("--versions", default=",".join(VERSIONS))
    a.add_argument("--langues", default="fr,en")
    a.add_argument("--limite", type=int, default=0, help="les N premières annonces seulement")
    a.add_argument("--slugs", default="", help="ces annonces seulement (séparées par des virgules)")
    a.add_argument("--parallele", type=int, default=4)
    a.add_argument("--reference", help="un rapport.json précédent, pour l'écart")
    a.add_argument("--reference-moteur", help="comparer chaque moteur à ce moteur-ci de la référence (ex. pdfme)")
    a.add_argument("--exiger", action="store_true", help="sortir en erreur si une fiche perd un texte, ne se compose plus, a une page évitable ou des lignes seules")
    a.add_argument("--ecrire-reference", help="écrire ici la référence de ce passage (ce que --reference compare seulement)")
    a.add_argument("--bellevue", default="bellevue-immeuble-de-bureaux-avec-terrain-constructible-a-bellevue")
    o = a.parse_args(argv)

    sortie = Path(o.sortie)
    sortie.mkdir(parents=True, exist_ok=True)
    moteurs = [m for m in o.moteurs.split(",") if m]
    if o.fiches:
        fiches = json.loads(Path(o.fiches).read_text(encoding="utf-8"))
        source = Path(o.fiches).name
    else:
        if not (o.objets and o.chassis and o.gestion):
            a.error("--fiches, ou --objets, --chassis et --gestion")
        fiches = fiches_du_site(o.objets, o.chassis, o.gestion)
        source = Path(o.objets).name
    langues = set(o.langues.split(","))
    fiches = [f for f in fiches if f["langue"] in langues]
    if o.slugs:
        garder = set(o.slugs.split(","))
        fiches = [f for f in fiches if f["slug"] in garder]
    if o.limite:
        slugs = list(dict.fromkeys(f["slug"] for f in fiches))[: o.limite]
        fiches = [f for f in fiches if f["slug"] in slugs]

    remplacement = photos_de_remplacement(sortie / "remplacement")
    images = Path(o.images) if o.images else None
    reelles = remplacees = 0
    compte = threading.Lock()

    def photos_de(f: dict) -> list[bytes]:
        nonlocal reelles, remplacees
        r = []
        for i, nom in enumerate((f.get("fichiers") or [])[:PHOTOS_FICHE]):
            p = images / nom if images else None
            vraie = bool(p and p.is_file())
            r.append(p.read_bytes() if vraie else remplacement[i % len(remplacement)].read_bytes())
            with compte:
                reelles += vraie
                remplacees += not vraie
        return r

    choisis = temoins(fiches, o.bellevue)
    cles_temoins = {f"{t['slug']}/{t['langue']}/{t['version']}": t for t in choisis}
    (sortie / "temoins").mkdir(exist_ok=True)
    versions = [v for v in o.versions.split(",") if v]
    travaux = [(f, v) for f in fiches for v in versions]
    resultats: dict[str, dict] = {}
    images_temoins: dict[str, dict] = {}

    def faire(f: dict, version: str) -> None:
        cle = f"{f['slug']}/{f['langue']}/{version}"
        fiche = pour_la_version(f["fiche"], f["slug"], version)
        photos = photos_de(f)
        r = {"cle": cle, "slug": f["slug"], "langue": f["langue"], "version": version, "photos": len(photos), "moteurs": {}}
        planches = []
        for m in moteurs:
            x = composer(m, fiche, photos, version)
            if x["statut"] == "ok":
                pdf, bilan = x.pop("pdf"), x.pop("bilan")
                x |= analyser(pdf, bilan, fiche=fiche)
                x["avertissements"] = bilan.get("avertissements") or []
                if cle in cles_temoins:
                    nom = cle.replace("/", "-")
                    (sortie / "temoins" / f"{nom}-{m}.pdf").write_bytes(pdf)
                    p = planche(pdf)
                    chemin = sortie / "temoins" / f"{nom}-{m}.png"
                    p.save(chemin, optimize=True)
                    planches.append((m, p))
                    images_temoins.setdefault(cle, {})[m] = str(chemin)
            r["moteurs"][m] = x
        if len(planches) > 1:
            chemin = sortie / "temoins" / f"{cle.replace('/', '-')}-cote-a-cote.png"
            comparaison(planches).save(chemin, optimize=True)
            images_temoins.setdefault(cle, {})["cote_a_cote"] = str(chemin)
        resultats[cle] = r
        fait = len(resultats)
        if fait % 20 == 0 or fait == len(travaux):
            print(f"{fait}/{len(travaux)}", file=sys.stderr, flush=True)

    debut = time.time()
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, o.parallele)) as ex:
        for futur in concurrent.futures.as_completed([ex.submit(faire, f, v) for f, v in travaux]):
            futur.result()
    liste = [resultats[f"{f['slug']}/{f['langue']}/{v}"] for f, v in travaux]

    paquet = json.loads((FICHE / "package.json").read_text())
    dependances = paquet.get("dependencies", {}) | paquet.get("devDependencies", {})
    versions_moteurs = {"pdfme": f"pdfme {dependances.get('@pdfme/generator', '?')}",
                        "typst": f"Typst 0.14.2, typst-ts-node-compiler {dependances.get('@myriaddreamin/typst-ts-node-compiler', '?')}"}
    meta = {
        "date": dt.datetime.now().strftime("%d.%m.%Y %H:%M"),
        "source": source,
        "annonces": len({f["slug"] for f in fiches}),
        "fiches": len(travaux),
        "moteurs": moteurs,
        "versions": {m: versions_moteurs.get(m, m) for m in moteurs},
        "photos_reelles": reelles,
        "photos_remplacement": remplacees,
        "parallele": o.parallele,
        "machine": f"{platform.machine()}, {os.cpu_count()} cœurs, Node {subprocess.run(['node', '--version'], capture_output=True, text=True).stdout.strip()}",
        "duree_totale_s": round(time.time() - debut, 1),
        "code": {m: lignes_de_code(CODE[m]) for m in moteurs},
        "temoins": [{**t, "cle": c, "images": images_temoins.get(c, {})} for c, t in cles_temoins.items()],
    }
    ecarts = {}
    if o.reference:
        reference = json.loads(Path(o.reference).read_text(encoding="utf-8"))["fiches"]
        ecarts = {m: comparer(liste, reference, m, o.reference_moteur) for m in moteurs}
    (sortie / "rapport.json").write_text(json.dumps({"meta": meta, "synthese": {m: synthese(liste, m) for m in moteurs},
                                                     "ecarts": ecarts, "fiches": liste}, ensure_ascii=False, indent=1), encoding="utf-8")
    ecrire_rapport(sortie, meta, liste, ecarts)
    if o.ecrire_reference:
        Path(o.ecrire_reference).write_text(json.dumps({"fiches": reference_de(liste)}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for m, e in ecarts.items():
        print(f"{m} : {phrase(e)}.")
    # Le moteur en service (Typst) doit en plus n'avoir aucune page évitable, ligne seule ni lettre hors des marges ; pdfme,
    # gardé pour revenir en arrière, a les siennes (Bellevue, le 15.12) et n'est tenu qu'à ne rien perdre. Les
    # avertissements du moteur sont comptés (la fiche part, ils se notent au journal) sans arrêter la CI.
    if o.exiger and any(e["perdent_texte"] or e["ne_se_composent_plus"]
                        or (m == EN_SERVICE and (e["page_evitable"] or e["lignes_seules"] or e["hors_marges"]))
                        for m, e in ecarts.items()):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(principal())
