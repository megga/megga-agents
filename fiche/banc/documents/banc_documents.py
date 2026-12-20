"""Le banc des moteurs PDF au-delà de la fiche immobilière : devis, rapport, proposition, contrat, arabe, français et
arabe, japonais, formulaire à cases fixes ; chacun composé par pdfme (pdfme.mjs) et par Typst (typst.mjs), mesuré
(pages, pages presque vides, lignes seules en haut d'une page, textes manquants, durée, mémoire, poids), puis regardé
dans sa structure (PDF balisé, PDF/A-2b, PDF/UA, polices incorporées, métadonnées) avec pypdf.

    .venv/bin/python fiche/banc/documents/banc_documents.py --sortie /tmp/banc-documents [--cjk <police>]

Le rapport : <sortie>/rapport.md et rapport.json ; les PDF dans <sortie>/pdf ; les témoins côte à côte dans
<sortie>/temoins. Toutes les données sont fictives (donnees.py). veraPDF n'est pas lancé : il demande Java, absent ici.
"""

from __future__ import annotations

import argparse
import base64
import concurrent.futures as cf
import io
import json
import logging
import os
import re
import statistics
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import pypdfium2
from PIL import Image
from pypdf import PdfReader
from pypdf.generic import DictionaryObject, IndirectObject

ICI = Path(__file__).resolve().parent
FICHE = ICI.parent.parent
RACINE = FICHE.parent
sys.path[:0] = [str(ICI), str(ICI.parent), str(RACINE)]

from analyse import comparaison, planche  # noqa: E402
from donnees import attendus, documents  # noqa: E402
from packs.immobilier.fiche import comparable, hors_de_l_ordre  # noqa: E402

W, H = 595.28, 841.89
HAUT, BAS = 56, 64
HAUTEUR_UTILE = H - HAUT - BAS
LIMITE_PIEDS = H - 57  # sous la zone de texte (H - 64), au-dessus des pieds (H - 48 au plus haut)
BLANC = 245
PRESQUE_VIDE = 0.15
REPETITIONS = 3
_PDFIUM = threading.Lock()
CJK_MAC = "/System/Library/Fonts/Supplemental/Arial Unicode.ttf"
TEMOINS = ["devis-moyen", "rapport-moyen", "proposition-courte", "contrat-court", "arabe-court", "mixte-court",
           "japonais-court", "formulaire-valeurs-longues"]


def nom_de(d: dict) -> str:
    return f"{d['type']}-{d['variante']}".replace(" ", "-").replace("è", "e")


def images_d_essai() -> list[str]:
    sortie = []
    for i in range(8):
        b = io.BytesIO()
        im = Image.new("RGB", (800, 500), (40 + i * 20, 90, 150))
        for x in range(0, 800, 40):  # quelques bandes, pour que l'image ne soit pas un aplat
            im.paste((200, 120 + i * 10, 60), (x, 200 + (x % 120), x + 20, 260 + (x % 120)))
        im.save(b, "JPEG", quality=88)
        sortie.append(base64.b64encode(b.getvalue()).decode())
    return sortie


def composer(moteur: str, demande: dict) -> dict:
    """Un processus node neuf par composition, mesuré par mesure.mjs (mémoire la plus haute, durée)."""
    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as f:
        mesure = f.name
    debut = time.perf_counter()
    r = subprocess.run(["node", "--import", str(ICI.parent / "mesure.mjs"), str(ICI / f"{moteur}.mjs")],
                       input=json.dumps(demande).encode(), capture_output=True, timeout=300,
                       env={**os.environ, "BANC_MESURE": mesure})
    mur = time.perf_counter() - debut
    try:
        m = json.loads(Path(mesure).read_text() or "{}")
    except (OSError, json.JSONDecodeError):
        m = {}
    Path(mesure).unlink(missing_ok=True)
    lignes = r.stderr.decode("utf-8", "replace").strip().splitlines()
    try:
        bilan = json.loads(lignes[-1]) if lignes else {}
    except json.JSONDecodeError:
        bilan = {"erreur": lignes[-1][:300]}
    if r.returncode and "erreur" not in bilan:
        bilan["erreur"] = (lignes[-1] if lignes else f"code {r.returncode}")[:300]
    return {"pdf": r.stdout if not r.returncode else b"", "bilan": bilan, "duree_s": round(mur, 3),
            "rss_mo": round(m.get("rss_max_ko", 0) / 1024, 1)}


# ── la structure du PDF, lue avec pypdf ──

def _polices(lecteur: PdfReader) -> list[dict]:
    vues, polices = set(), []

    def parcourir(res, profondeur=0):
        res = res.get_object() if isinstance(res, IndirectObject) else res
        if profondeur > 6 or not isinstance(res, DictionaryObject):
            return
        for ref in (res.get("/Font") or {}).values():
            cle = getattr(ref, "idnum", id(ref))
            if cle in vues:
                continue
            vues.add(cle)
            f = ref.get_object()
            desc_police = f
            if f.get("/Subtype") == "/Type0":
                desc_police = f["/DescendantFonts"][0].get_object()
            desc = desc_police.get("/FontDescriptor")
            desc = desc.get_object() if desc is not None else {}
            nom = str(f.get("/BaseFont", "?"))
            fichier = next((desc[k] for k in ("/FontFile", "/FontFile2", "/FontFile3") if k in desc), None)
            polices.append({"nom": nom.lstrip("/"), "type": str(f.get("/Subtype", "")).lstrip("/"),
                            "octets": len(fichier.get_object().get_data()) if fichier is not None else 0,
                            "incorporee": any(k in desc for k in ("/FontFile", "/FontFile2", "/FontFile3")),
                            "sous_ensemble": bool(re.match(r"^/?[A-Z]{6}\+", nom))})
        for x in (res.get("/XObject") or {}).values():
            x = x.get_object()
            if x.get("/Subtype") == "/Form" and "/Resources" in x:
                parcourir(x["/Resources"], profondeur + 1)

    for page in lecteur.pages:
        if "/Resources" in page:
            parcourir(page["/Resources"])
    return polices


def structure(pdf: bytes) -> dict:
    logging.getLogger("pypdf").setLevel(logging.ERROR)
    lecteur = PdfReader(io.BytesIO(pdf))
    cat = lecteur.trailer["/Root"].get_object()
    xmp = ""
    if "/Metadata" in cat:
        xmp = cat["/Metadata"].get_object().get_data().decode("utf-8", "replace")
    partie = re.search(r"pdfaid:part[=>\"']+\s*\"?(\d)", xmp)
    conf = re.search(r"pdfaid:conformance[=>\"']+\s*\"?([A-Za-z])", xmp)
    ua = re.search(r"pdfuaid:part[=>\"']+\s*\"?(\d)", xmp)
    info = lecteur.metadata or {}
    mark = cat.get("/MarkInfo")
    polices = _polices(lecteur)
    return {
        "balise": bool(mark and mark.get_object().get("/Marked")) and "/StructTreeRoot" in cat,
        "arbre_structure": "/StructTreeRoot" in cat,
        "langue": str(cat.get("/Lang", "")) or None,
        "xmp": bool(xmp),
        "pdfa": f"{partie.group(1)}{conf.group(1).lower() if conf else ''}" if partie else None,
        "pdfua": ua.group(1) if ua else None,
        "output_intent": "/OutputIntents" in cat,
        "titre_affiche": bool((cat.get("/ViewerPreferences") or {}).get("/DisplayDocTitle")),
        "info": {k.lstrip("/"): str(v)[:60] for k, v in info.items() if k in ("/Title", "/Author", "/Producer", "/Creator")},
        "version": lecteur.pdf_header,
        "polices": len(polices),
        "polices_non_incorporees": sorted({p["nom"] for p in polices if not p["incorporee"]}),
        "polices_sans_etiquette": len([p for p in polices if p["incorporee"] and not p["sous_ensemble"]]),
        "octets_polices": sum(p["octets"] for p in polices),
    }


# ── la mise en page : remplissage, presque vides, lignes seules en haut d'une page, textes manquants ──

def remplissage(image: Image.Image) -> float:
    gris = image.convert("L")
    w, h = gris.size
    px = gris.load()
    for y in range(min(h - 1, int(LIMITE_PIEDS)), int(HAUT) - 12, -1):
        if any(px[x, y] < BLANC for x in range(0, w, 1)):
            return max(0.0, min(1.0, (y + 1 - HAUT) / HAUTEUR_UTILE))
    return 0.0


def lignes_de(page) -> list[str]:
    """Les lignes de texte de la page, de haut en bas (pieds compris), regroupées par ordonnée."""
    morceaux = []

    def voir(texte, cm, tm, *_):
        if texte and texte.strip():
            y = cm[5] + tm[5] * cm[3] if cm else tm[5]
            x = cm[4] + tm[4] * cm[0] if cm else tm[4]
            morceaux.append((round(y, 0), x, texte))

    page.extract_text(visitor_text=voir)
    rangs: dict[float, list] = {}
    for y, x, t in morceaux:
        cle = next((k for k in rangs if abs(k - y) <= 2.5), y)
        rangs.setdefault(cle, []).append((x, t))
    return ["".join(t for _, t in sorted(v)) for _, v in sorted(rangs.items(), key=lambda kv: -kv[0])]


def lignes_seules(pages_lignes: list[list[str]], doc: dict, debut: int, pieds: list[str]) -> list[str]:
    """Un paragraphe dont la fin (une ou deux lignes) passe seule en haut de la page suivante, ou un tableau dont
    une ou deux rangées passent seules sous l'en-tête répété. Arabe : l'ordre d'extraction ne suit pas l'œil, non
    compté (voir le rapport)."""
    if doc["dir"] == "rtl" or doc.get("formulaire"):
        return []
    articles = {b["id"]: f"Article {i + 1}" for i, b in enumerate(x for x in doc["blocs"] if x.get("article"))}
    paragraphes = [comparable("".join(s.get("t", "") or articles.get(s.get("ref"), "") for s in b["segments"]))
                   for b in doc["blocs"] if b["k"] == "p"]
    paragraphes += [comparable(it) for b in doc["blocs"] if b["k"] == "liste" for it in b["items"]]
    tables = [b for b in doc["blocs"] if b["k"] == "table"]
    entetes = {comparable("".join(t["entetes"])) for t in tables}
    rangees = {comparable("".join(r)) for t in tables for r in t["lignes"]}
    pieds_c = {comparable(p) for p in pieds}
    notes = [comparable(s["note"]) for b in doc["blocs"] if b["k"] == "p" for s in b["segments"] if "note" in s]

    def corps(i: int) -> list[str]:
        """Les lignes de la page sans pieds, numéros, paraphes ni notes, comparables."""
        c = [comparable(l) for l in pages_lignes[i] if not re.fullmatch(r"\d+\s*/\s*\d+", l.strip()) and "Paraphes" not in l]
        return [x for x in c if x and not any(x.startswith(p) or p.startswith(x) for p in pieds_c if p)
                and not any(n in x for n in notes)]

    constats = []
    for i in range(debut + 1, len(pages_lignes)):
        c = corps(i)
        if not c:
            continue
        avant = corps(i - 1)
        derniere = avant[-1] if avant else ""
        if c[0] in entetes:
            n = 0
            while 1 + n < len(c) and c[1 + n] in rangees:
                n += 1
            if 1 <= n <= 2 and 1 + n < len(c):
                constats.append(f"page {i + 1} : {n} rangée(s) de tableau seule(s) sous l'en-tête")
            continue
        for k in (1, 2):
            tete = "".join(c[:k])
            suite = "".join(c[:k + 1])
            for p in paragraphes:
                # La fin d'un paragraphe commencé en bas de la page d'avant (sa dernière ligne, puis la tête de celle-ci).
                if derniere and p.endswith(derniere + tete) and not (len(c) > k and p.endswith(suite)):
                    constats.append(f"page {i + 1} : {k} ligne(s) seule(s) en haut, fin d'un paragraphe")
                    break
            else:
                continue
            break
    return constats


def _sans_pieds(t: str, pieds: list[str], i: int, n: int, notes: list[str]) -> str:
    for x in [comparable(p) for p in pieds] + [comparable(f"{i + 1} / {n}"), comparable("Paraphes :")]:
        if x:
            t = t.replace(x, "", 1)
    for x in notes:  # la note et son numéro (« 1Mesures… ») ; dans le corps, le numéro d'appel reste
        t = re.sub(r"(\[?\d+\]?)?" + re.escape(x), "", t, count=1)
    return t


def _page_de(pages_lignes: list[list[str]], texte: str, apres: int = 0) -> int | None:
    c = comparable(texte)
    return next((i for i in range(apres, len(pages_lignes)) if any(c in comparable(l) for l in pages_lignes[i])), None)


def controles_du_type(pages_lignes: list[list[str]], doc: dict, debut: int) -> dict:
    """Ce que chaque type promet : l'en-tête du tableau sur chaque page du tableau (devis), les paraphes sur chaque
    page (contrat), un bloc de signature jamais coupé (contrat, proposition), un sommaire aux numéros justes (rapport)."""
    sortie = {}
    for b in doc["blocs"]:
        if b["k"] == "table" and len(b["lignes"]) > 30:
            premiere = _page_de(pages_lignes, "".join(b["lignes"][0]), debut)
            derniere = premiere
            for ligne in b["lignes"]:
                p = _page_de(pages_lignes, "".join(ligne), derniere or 0)
                derniere = p if p is not None else derniere
            entete = comparable("".join(b["entetes"]))
            sans = [i + 1 for i in range(premiere, derniere + 1) if not any(comparable(l) == entete for l in pages_lignes[i])]
            sortie["entete_repete"] = f"{derniere - premiere + 1 - len(sans)}/{derniere - premiere + 1} pages" + (f" (manque p. {sans[:5]})" if sans else "")
        if b["k"] == "signature":
            # La dernière page où chaque texte se lit (« le Client » se lit aussi dans le préambule).
            pages = {max((i for i in range(len(pages_lignes)) if any(comparable(t) in comparable(l) for l in pages_lignes[i])), default=None)
                     for partie in b["parties"] for t in partie}
            sortie["signature_entiere"] = len(pages) == 1 and None not in pages
    if doc.get("pied", {}) and doc["pied"].get("paraphes"):
        avec = sum(1 for p in pages_lignes if any("Paraphes" in l for l in p))
        sortie["paraphes"] = f"{avec}/{len(pages_lignes)} pages"
    if doc.get("toc"):
        sortie["sommaire_faux"] = sommaire_faux(pages_lignes, doc)
    return sortie


def sommaire_faux(pages_lignes: list[list[str]], doc: dict) -> str:
    """Les numéros de page du sommaire, comparés à la page où chaque titre se lit dans le corps."""
    titres = [b["texte"] for b in doc["blocs"] if b["k"] == "titre"]
    debut = 1 if doc.get("couverture") else 0
    nums, i = [], debut
    while len(nums) < len(titres) and i < len(pages_lignes):
        n = [int(re.search(r"(\d+)\s*$", l).group(1)) for l in pages_lignes[i]
             if re.search(r"\D\s*\.?\s*(\d+)\s*$", l) and "/" not in l]
        if not n:
            break
        nums += n
        i += 1
    nums = nums[:len(titres)]
    reel, p, k = [], i, 0
    for t in titres:
        c = comparable(t)
        while p < len(pages_lignes):
            ls = pages_lignes[p]
            j = next((j for j in range(k, len(ls)) if comparable(ls[j]).endswith(c) and len(comparable(ls[j])) - len(c) <= 8), None)
            if j is not None:
                k = j + 1
                break
            p, k = p + 1, 0
        reel.append(p + 1)
    faux = sum(1 for a, b in zip(nums, reel) if a != b) + len(titres) - len(nums)
    return f"{faux} faux sur {len(titres)}"


def mise_en_page(pdf: bytes, doc: dict, debut_corps: int) -> dict:
    lecteur = PdfReader(io.BytesIO(pdf))
    n = len(lecteur.pages)
    pieds = []
    if doc.get("pied"):
        pieds = [doc["pied"]["gauche"]]
    with _PDFIUM:
        p = pypdfium2.PdfDocument(pdf)
        images = [p[i].render(scale=1).to_pil() for i in range(n)]
        p.close()
    remplis = [round(remplissage(im), 3) for im in images]
    corps = list(range(debut_corps, n)) if not doc.get("formulaire") else []
    vides = [i + 1 for i in corps if remplis[i] < PRESQUE_VIDE]
    pages_lignes = [lignes_de(pg) for pg in lecteur.pages]
    seules = lignes_seules(pages_lignes, doc, debut_corps, pieds)
    # Les textes manquants : le texte de chaque page sans ses pieds ni ses notes, mis bout à bout.
    textes = []
    notes = [comparable(s["note"]) for b in doc["blocs"] if b["k"] == "p" for s in b["segments"] if "note" in s]
    for i, pg in enumerate(lecteur.pages):
        t = comparable(pg.extract_text())
        textes.append(_sans_pieds(t, pieds, i, n, notes))
    manquants = hors_de_l_ordre(attendus(doc), "".join(textes))
    propres = controles_du_type(pages_lignes, doc, debut_corps)
    # Le même contrôle sur le texte que lit pdfium (l'arabe y sort souvent mieux que dans pypdf).
    with _PDFIUM:
        p = pypdfium2.PdfDocument(pdf)
        textes_pdfium = [_sans_pieds(comparable(p[i].get_textpage().get_text_range().replace("\ufffe", "-")), pieds, i, n, notes) for i in range(n)]
        p.close()
    manquants_pdfium = hors_de_l_ordre(attendus(doc), "".join(textes_pdfium))
    return {"pages": n, "remplissage": remplis, "presque_vides": vides, "lignes_seules": seules,
            "manquants": len(manquants), "manquants_exemples": [m[:60] for m in manquants[:4]],
            "manquants_pdfium": len(manquants_pdfium), "derniere_presque_vide": bool(vides and vides[-1] == n), "controles": propres,
            "remplissage_moyen": round(statistics.mean([remplis[i] for i in corps]), 3) if corps else None}


def un_document(doc: dict, images: list[str], fond: str, cjk: str | None, sortie: Path) -> dict:
    demande = {"doc": doc, "images": images, "fond": fond if doc.get("formulaire") else None,
               "cjk": cjk if doc["police"] == "cjk" else None}
    nom = nom_de(doc)
    res = {"nom": nom, "type": doc["type"], "variante": doc["variante"], "moteurs": {}}
    for moteur in ("pdfme", "typst"):
        essais = [composer(moteur, demande) for _ in range(REPETITIONS)]
        e = essais[0]
        r = {"erreur": e["bilan"].get("erreur"), "duree_s": statistics.median(x["duree_s"] for x in essais),
             "rss_mo": max(x["rss_mo"] for x in essais), "contournements": e["bilan"].get("contournements", [])}
        if e["pdf"]:
            (sortie / "pdf" / f"{nom}-{moteur}.pdf").write_bytes(e["pdf"])
            r["poids_ko"] = round(len(e["pdf"]) / 1024, 1)
            r["structure"] = structure(e["pdf"])
            debut = e["bilan"].get("debut_corps")
            if debut is None:
                debut = (1 if doc.get("couverture") else 0) + (1 if doc.get("toc") else 0)
                if doc.get("toc"):  # le sommaire de Typst peut prendre plusieurs pages : le corps commence au titre 1
                    debut = _page_du_premier_titre(e["pdf"], doc, debut)
            r.update(mise_en_page(e["pdf"], doc, debut))
        # Les normes : Typst les produit sur demande ; pdfme n'a pas d'option (voir le rapport).
        r["normes"] = {}
        if moteur == "typst":
            s = composer("typst", {**demande, "balises": False})
            r["poids_sans_balises_ko"] = round(len(s["pdf"]) / 1024, 1) if s["pdf"] else None
            for norme in ("a-2b", "ua-1"):
                s = composer("typst", {**demande, "standard": norme})
                if s["pdf"]:
                    (sortie / "pdf" / f"{nom}-typst-{norme}.pdf").write_bytes(s["pdf"])
                    st = structure(s["pdf"])
                    r["normes"][norme] = {"produit": True, "pdfa": st["pdfa"], "pdfua": st["pdfua"], "balise": st["balise"],
                                          "output_intent": st["output_intent"], "langue": st["langue"],
                                          "titre_affiche": st["titre_affiche"], "non_incorporees": st["polices_non_incorporees"],
                                          "poids_ko": round(len(s["pdf"]) / 1024, 1)}
                else:
                    r["normes"][norme] = {"produit": False, "erreur": s["bilan"].get("erreur", "")[:200]}
        else:
            r["normes"] = {"a-2b": {"produit": False, "erreur": "pas d'option dans pdfme 6.2.8"},
                           "ua-1": {"produit": False, "erreur": "pas d'option dans pdfme 6.2.8"}}
        res["moteurs"][moteur] = r
    return res


def _page_du_premier_titre(pdf: bytes, doc: dict, defaut: int) -> int:
    premier = next(comparable(b["texte"]) for b in doc["blocs"] if b["k"] == "titre")
    lecteur = PdfReader(io.BytesIO(pdf))
    vus = 0
    for i, pg in enumerate(lecteur.pages):
        if premier in comparable(pg.extract_text()):
            vus += 1
            if vus == 2:  # la première fois dans le sommaire, la seconde dans le corps
                return i
    return defaut


# ── l'effort : les lignes de gabarit, communes et propres à chaque type ──

def lignes_de_gabarit() -> dict:
    sortie = {}
    for moteur, fichiers in {"pdfme": ["pdfme.mjs"], "typst": ["typst.mjs", "document.typ"]}.items():
        commun, par_type, total = 0, {}, 0
        for f in fichiers:
            section = "commun"
            for ligne in (ICI / f).read_text().splitlines():
                s = ligne.strip()
                if not s or s.startswith("//") or s.startswith("#") and s.startswith("# "):
                    m = re.search(r"── ([^─]+) ──", s)
                    if m:
                        section = m.group(1).strip()
                    continue
                total += 1
                if section.startswith("commun"):
                    commun += 1
                else:
                    for t in ("devis", "rapport", "proposition", "contrat", "formulaire"):
                        if t in section:
                            par_type[t] = par_type.get(t, 0) + 1
        sortie[moteur] = {"total": total, "commun": commun, "par_type": par_type}
    return sortie


# ── le rapport ──

def _polices_en_bref(st: dict) -> str:
    t = f"{st['polices']} objets, {st['octets_polices'] / 1024:.0f} Ko"
    if st["polices_sans_etiquette"]:
        t += f", {st['polices_sans_etiquette']} sans étiquette de sous-ensemble"
    if st["polices_non_incorporees"]:
        t += f", non incorporées : {', '.join(st['polices_non_incorporees'])}"
    return t


def _propres(v: dict) -> str:
    noms = {"entete_repete": "en-tête répété", "signature_entiere": "signature d'un tenant", "paraphes": "paraphes",
            "sommaire_faux": "sommaire"}
    return "; ".join(f"{noms[k]} {('oui' if x else 'NON') if isinstance(x, bool) else x}" for k, x in v.get("controles", {}).items())


def _sans_balises(v: dict) -> str:
    return f" ({v['poids_sans_balises_ko']:.0f} Ko non balisé)" if v.get("poids_sans_balises_ko") else ""


def ecrire_rapport(resultats: list[dict], gabarits: dict, sortie: Path, versions: dict, duree: float) -> None:
    L = [f"# Banc des moteurs PDF : documents au-delà de la fiche", "",
         f"pdfme {versions['pdfme']}, Typst (typst-ts {versions['typst']}). {len(resultats)} documents fictifs, "
         f"{REPETITIONS} compositions chacun et par moteur (durée médiane, mémoire la plus haute), {duree:.0f} s en tout.",
         "veraPDF n'a pas tourné (pas de Java sur la machine) : les normes sont lues dans la structure avec pypdf, "
         "ce qui dit ce que le PDF annonce, pas qu'il est conforme.", ""]
    types = []
    for r in resultats:
        if r["type"] not in types:
            types.append(r["type"])
    for t in types:
        L += [f"## {t}", "", "| Variante | Moteur | Pages | Presque vides | Lignes seules en haut | Manquants (pypdf / pdfium) | Durée | RSS | Poids | Balisé | PDF/A-2b | PDF/UA-1 | Polices | Propre au type |",
              "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
        for r in [x for x in resultats if x["type"] == t]:
            for m, v in r["moteurs"].items():
                if v.get("erreur"):
                    L.append(f"| {r['variante']} | {m} | erreur : {v['erreur'][:80]} |||||||||||")
                    continue
                st = v["structure"]
                norme = lambda k: "oui" if v["normes"][k]["produit"] else "non"  # noqa: E731
                pv = len(v['presque_vides'])
                pv = f"{pv} (la dernière)" if pv == 1 and v['derniere_presque_vide'] else (f"{pv} (dont la dernière)" if v['derniere_presque_vide'] else str(pv))
                L.append(f"| {r['variante']} | {m} | {v['pages']} | {pv} | {len(v['lignes_seules'])} | "
                         f"{v['manquants']} / {v['manquants_pdfium']} | {v['duree_s']:.2f} s | {v['rss_mo']:.0f} Mo | {v['poids_ko']:.0f} Ko{_sans_balises(v)} | "
                         f"{'oui' if st['balise'] else 'non'} | {norme('a-2b')} | {norme('ua-1')} | "
                         f"{_polices_en_bref(st)} | {_propres(v)} |")
        L.append("")
        for r in [x for x in resultats if x["type"] == t]:
            for m, v in r["moteurs"].items():
                for k, n in v.get("normes", {}).items():
                    if m == "typst" and not n["produit"]:
                        msg = re.findall(r'message: "((?:[^"\\]|\\.)*)"', n["erreur"]) or [n["erreur"]]
                        L.append(f"- {r['variante']}, Typst, {k} refusé : {' ; '.join(dict.fromkeys(msg))[:200]}")
                if v.get("manquants"):
                    L.append(f"- {r['variante']}, {m} : {v['manquants']} texte(s) manquant(s), dont « {' », « '.join(v['manquants_exemples'][:2])} »")
                for s in v.get("lignes_seules", [])[:3]:
                    L.append(f"- {r['variante']}, {m} : {s}")
        L.append("")
    L += ["## Contournements notés par le compositeur pdfme", ""]
    vus = {}
    for r in resultats:
        for c in r["moteurs"]["pdfme"].get("contournements", []):
            vus.setdefault(c, []).append(r["type"])
    L += [f"- {c} ({', '.join(sorted(set(t)))})" for c, t in vus.items()] + [""]
    L += ["## Lignes de gabarit", "", "| Moteur | Total | Commun | Propres à un type |", "|---|---|---|---|"]
    for m, g in gabarits.items():
        L.append(f"| {m} | {g['total']} | {g['commun']} | {', '.join(f'{k} {v}' for k, v in g['par_type'].items())} |")
    (sortie / "rapport.md").write_text("\n".join(L) + "\n")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sortie", type=Path, required=True)
    ap.add_argument("--cjk", default=CJK_MAC if Path(CJK_MAC).exists() else None,
                    help="une police qui a le japonais ; sans elle, le document japonais n'est pas composé")
    ap.add_argument("--parallele", type=int, default=3)
    ap.add_argument("--seulement", nargs="*")
    a = ap.parse_args()
    (a.sortie / "pdf").mkdir(parents=True, exist_ok=True)
    (a.sortie / "temoins").mkdir(parents=True, exist_ok=True)
    docs = documents(cjk=bool(a.cjk))
    if a.seulement:
        docs = [d for d in docs if nom_de(d) in a.seulement]
    images = images_d_essai()
    champs = next(d for d in documents() if d["type"] == "formulaire")["formulaire"]["champs"]
    fond = subprocess.run(["node", str(ICI / "fond_formulaire.mjs")], input=json.dumps(champs).encode(),
                          capture_output=True, check=True, cwd=FICHE).stdout
    (a.sortie / "pdf" / "fond-formulaire.pdf").write_bytes(fond)
    fond64 = base64.b64encode(fond).decode()
    debut = time.perf_counter()
    with cf.ThreadPoolExecutor(a.parallele) as ex:
        resultats = list(ex.map(lambda d: un_document(d, images, fond64, a.cjk, a.sortie), docs))
    duree = time.perf_counter() - debut
    paquet = json.loads((FICHE / "package.json").read_text())
    deps = {**paquet.get("dependencies", {}), **paquet.get("devDependencies", {})}
    versions = {"pdfme": deps.get("@pdfme/generator", "?"), "typst": deps.get("@myriaddreamin/typst-ts-node-compiler", "?")}
    gabarits = lignes_de_gabarit()
    for nom in TEMOINS:
        planches = []
        for m in ("pdfme", "typst"):
            f = a.sortie / "pdf" / f"{nom}-{m}.pdf"
            if f.exists():
                with _PDFIUM:
                    planches.append((f"{nom}  {m}", planche(f.read_bytes(), echelle=0.5, par_rangee=6)))
        if planches:
            comparaison(planches).save(a.sortie / "temoins" / f"{nom}.png")
    (a.sortie / "rapport.json").write_text(json.dumps({"versions": versions, "gabarits": gabarits, "documents": resultats},
                                                      ensure_ascii=False, indent=1))
    ecrire_rapport(resultats, gabarits, a.sortie, versions, duree)
    print(a.sortie / "rapport.md")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
