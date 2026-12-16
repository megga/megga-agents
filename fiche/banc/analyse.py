"""L'analyse d'une fiche PDF composée, pour le banc des fiches (fiche/banc/banc.py).

Indépendante du moteur qui a composé la fiche (pdfme ou Typst) : elle lit le PDF, jamais la mise en page.

- Le genre de chaque page : la couverture (la première), une page de photos (des images, et aucun texte hors des pieds
  de page), une page de texte (le reste).
- Le remplissage d'une page de texte : la hauteur que son contenu occupe, du haut de la zone de texte jusqu'à la
  dernière trace d'encre au-dessus des pieds de page, sur la hauteur utile. La page est dessinée (pdfium) à 1 pixel par
  point, et l'on cherche la plus basse ligne de pixels qui n'est pas blanche. Les filets (#e6e1da) comptent.
- Le contrôle avant envoi, tel quel : `controler` de packs/immobilier/fiche.py (pypdf), et ce qu'il dit manquer.

La géométrie est celle de fiche/src/pdf.js : une page A4 (595,28 × 841,89 points), la première ligne de texte à 56
points du haut (sa boîte commence à MARGE_HAUTE), le texte s'arrête à 76 points du bas, les pieds de page sont à 30
points du bas.
"""

from __future__ import annotations

import io
import re
import threading
import unicodedata

from PIL import Image

from packs.immobilier.fiche import FicheRefusee, _images_dessinees, comparable, controler

H = 841.89
W = 595.28
# Le haut de la zone de texte : la boîte de la première ligne (Poppins 9,4 points, interligne 15, ascendante 1,05 em) ;
# fiche/src/pdf.js, margeHaute = 56 - 1,05 × 9,4 - (15 - 9,4) / 2.
MARGE_HAUTE = 56 - 1.05 * 9.4 - (15 - 9.4) / 2
# Le bas de la zone de texte, à 76 points du bas de la page.
BAS = 76
HAUTEUR_UTILE = H - BAS - MARGE_HAUTE
# Au-dessous de cette ligne, les pieds de page (« 02 », la marque, à 30 points du bas) : ignorés.
LIMITE_PIEDS = H - 45
# Un pixel plus sombre que ce gris est de l'encre (le filet le plus clair, #e6e1da, a une luminance de 226).
BLANC = 245
# Une page de texte remplie à moins de PRESQUE_VIDE est presque vide (plan du 15.12.2026, étape 1 : 15 %).
PRESQUE_VIDE = 0.15
# Une page presque vide « tenait sur la page d'avant » si les deux remplissages font moins de 1 - MARGE_EVITABLE : 5 % de
# la hauteur utile (36 points), l'écart entre deux blocs et la ligne de base de plus que l'encre ne montre pas.
MARGE_EVITABLE = 0.05

# pdfium n'est pas sûr entre fils d'exécution : un rendu à la fois.
_PDFIUM = threading.Lock()


def remplissage(image: Image.Image, echelle: float = 1.0) -> float:
    """La part de la hauteur utile qu'occupe une page de texte dessinée à `echelle` pixels par point : de MARGE_HAUTE
    jusqu'à la plus basse trace d'encre au-dessus de LIMITE_PIEDS. 0 pour une page blanche, 1 au plus."""
    gris = image.convert("L")
    haut = 0
    bas = min(gris.height, int(LIMITE_PIEDS * echelle))
    zone = gris.crop((0, haut, gris.width, bas))
    # L'encre en blanc sur noir : getbbox donne le cadre de ce qui n'est pas nul.
    encre = zone.point(lambda v: 255 if v < BLANC else 0)
    cadre = encre.getbbox()
    if not cadre:
        return 0.0
    plus_bas = cadre[3] / echelle  # le bas de la dernière ligne de pixels encrée, en points depuis le haut
    return max(0.0, min(1.0, (plus_bas - MARGE_HAUTE) / HAUTEUR_UTILE))


def _manquants(raison: str) -> int:
    m = re.search(r"(\d+) texte\(s\) absent", raison)
    return int(m.group(1)) if m else 0


def lignes_de(page) -> list[str]:
    """Les lignes de texte d'une page, de haut en bas, regroupées par ligne de base (pypdf)."""
    morceaux = []

    def voir(texte, cm, tm, *_):
        if texte and texte.strip():
            morceaux.append((round(cm[5] + tm[5] * cm[3], 0), cm[4] + tm[4] * cm[0], texte))

    page.extract_text(visitor_text=voir)
    rangs: dict[float, list] = {}
    for y, x, t in morceaux:
        cle = next((k for k in rangs if abs(k - y) <= 2.5), y)
        rangs.setdefault(cle, []).append((x, t))
    return ["".join(t for _, t in sorted(v)) for _, v in sorted(rangs.items(), key=lambda kv: -kv[0])]


def _suite(haut: list[str], elements: list[str]) -> tuple[int, int] | None:
    """Si les premières lignes `haut` d'une page (comparables) sont, mises bout à bout, des éléments consécutifs de
    `elements` jusqu'au dernier (la fin d'un tableau ou d'une liste) : (rang du premier, nombre). Sinon None."""
    for m in range(1, len(haut) + 1):
        s = "".join(haut[:m])
        for j in range(1, len(elements)):
            acc = ""
            for r in range(j, len(elements)):
                acc += elements[r]
                if acc == s and r == len(elements) - 1:
                    return j, r - j + 1
                if not s.startswith(acc):
                    break
    return None


def lignes_seules(pdf: bytes, fiche: dict, bilan: dict) -> list[str]:
    """Une ou deux lignes seules en haut d'une page de texte, lues dans le texte du PDF (pieds de page ôtés)."""
    from pypdf import PdfReader

    pieds = bilan.get("pieds") or []
    lecteur = PdfReader(io.BytesIO(pdf))
    pages = [[]]
    for i in range(1, len(lecteur.pages)):
        retirer = {comparable(p) for p in (pieds[i] if i < len(pieds) else [])}
        pages.append([c for c in (comparable(l) for l in lignes_de(lecteur.pages[i])) if c and c not in retirer])
    return lignes_seules_des_pages(pages, fiche)


def lignes_seules_des_pages(pages: list[list[str]], fiche: dict) -> list[str]:
    """Pour chaque page (ses lignes, comparables, de haut en bas ; la couverture d'abord) : la fin d'un paragraphe (une ou
    deux lignes) commencé sur la page d'avant, ou la fin du tableau des détails ou des équipements (une ou deux rangées)
    commencé sur la page d'avant. L'arabe n'est pas lu dans l'ordre : non compté."""
    from packs.immobilier.fiche import _ARABE

    blocs = fiche.get("description") or []
    paragraphes = [comparable(fiche.get("accroche") or "")] + [comparable(b) for b in blocs if isinstance(b, str)]
    paragraphes += [comparable(x) for b in blocs if isinstance(b, (list, tuple)) and len(b) > 1 and b[0] == "liste" for x in b[1]]
    paragraphes = [p for p in paragraphes if p and not _ARABE.search(p)]
    details = [comparable(f"{l} {v}") for l, v in fiche.get("details") or []]
    equipements = [comparable(e) for e in fiche.get("equipements") or [] if comparable(e)]
    constats = []
    for i in range(2, len(pages)):
        c, precedent = pages[i], pages[i - 1]
        if not c or not precedent:
            continue
        derniere = precedent[-1]
        for k in (1, 2):
            tete, suite = "".join(c[:k]), "".join(c[:k + 1])
            if any(p.endswith(derniere + tete) and not (len(c) > k and p.endswith(suite)) for p in paragraphes):
                constats.append(f"page {i + 1} : {k} ligne(s) seule(s), fin d'un paragraphe")
                break
        else:
            for nom, elements, par in (("détails", details, 1), ("équipements", equipements, 3)):
                t = _suite(c[:8], elements)
                if t and t[0] % par == 0 and 1 <= -(-t[1] // par) <= 2:
                    constats.append(f"page {i + 1} : {-(-t[1] // par)} rangée(s) seule(s), fin des {nom}")
                    break
    return constats


def analyser(pdf: bytes, bilan: dict, echelle: float = 1.0, fiche: dict | None = None) -> dict:
    """Ce que le banc note d'une fiche : pages, genres, remplissage des pages de texte, contrôle avant envoi."""
    import pypdfium2 as pdfium
    from pypdf import PdfReader

    lecteur = PdfReader(io.BytesIO(pdf))
    pieds = bilan.get("pieds") or []
    genres = []
    for i, page in enumerate(lecteur.pages):
        if i == 0:
            genres.append("couverture")
            continue
        t = comparable(page.extract_text())
        for p in pieds[i] if i < len(pieds) else []:
            t = t.replace(comparable(p), "", 1)
        genres.append("photos" if not t and _images_dessinees(page, lecteur) else "texte")
    remplis, hors_marges = {}, []
    with _PDFIUM:
        doc = pdfium.PdfDocument(pdf)
        try:
            for i, g in enumerate(genres):
                if g == "texte":
                    image = doc[i].render(scale=echelle).to_pil()
                    remplis[i + 1] = round(remplissage(image, echelle), 3)
                    if sort_des_marges(doc[i]):
                        hors_marges.append(i + 1)
        finally:
            doc.close()
    controle, raison = True, ""
    try:
        controler(pdf, bilan)
    except FicheRefusee as e:
        controle, raison = False, e.raison
    textes = [remplis[k] for k in sorted(remplis)]
    return {
        "pages": len(genres),
        "genres": genres,
        "remplissage": {str(k): v for k, v in remplis.items()},
        "pages_texte": len(textes),
        "presque_vides": [k for k, v in remplis.items() if v < PRESQUE_VIDE],
        # Celles dont le contenu tenait dans la place laissée sur la page de texte d'avant, écart entre deux blocs compris
        # (MARGE_EVITABLE) : le défaut de Bellevue, le 15.12, la page 3 remplie au tiers, la page 4 avec deux lignes.
        "evitables": [k for k, v in remplis.items() if v < PRESQUE_VIDE and k - 1 in remplis and remplis[k - 1] + v <= 1 - MARGE_EVITABLE],
        "derniere_texte": textes[-1] if textes else None,
        "controle": controle,
        "manquants": _manquants(raison),
        "raison": raison,
        "lignes_seules": lignes_seules(pdf, fiche, bilan) if fiche is not None else [],
        # Les pages de texte dont une lettre sort des marges (sous les pieds de page, au-delà de la marge droite ou gauche) :
        # trois détails trop longs, un mot sans coupure (relecture du 16.12.2026), que le contrôle du texte ne voit pas.
        "hors_marges": hors_marges,
    }


def sort_des_marges(page, marge: float = 42, pied: float = 30, tolerance: float = 0.5, ponctuation: float = 4) -> bool:
    """Une lettre de la page (pypdfium2) hors de la zone permise : sous les pieds de page, ou au-delà d'une marge. La
    ponctuation en bout de ligne déborde de `ponctuation` points au plus : Typst la laisse pendre dans la marge (le « .- »
    d'un prix aligné à droite, 3,4 points), un choix de typographie qui garde le bord du texte droit à l'œil."""
    largeur, _ = page.get_size()
    tp = page.get_textpage()
    try:
        for k in range(tp.count_chars()):
            c = tp.get_text_range(k, 1)
            if not c.strip():
                continue
            g, b, d, _ = tp.get_charbox(k)
            marge_permise = tolerance + (ponctuation if unicodedata.category(c[0]).startswith("P") else 0)
            if b < pied - 1 - tolerance or g < marge - 1 - marge_permise or d > largeur - marge + marge_permise:
                return True
    finally:
        tp.close()
    return False


def planche(pdf: bytes, echelle: float = 0.5, par_rangee: int = 5, marge: int = 12) -> Image.Image:
    """Toutes les pages d'une fiche, en vignettes côte à côte, sur fond gris : l'image d'une fiche témoin."""
    import pypdfium2 as pdfium

    with _PDFIUM:
        doc = pdfium.PdfDocument(pdf)
        try:
            pages = [doc[i].render(scale=echelle).to_pil().convert("RGB") for i in range(len(doc))]
        finally:
            doc.close()
    if not pages:
        return Image.new("RGB", (10, 10), (200, 200, 200))
    w, h = max(p.width for p in pages), max(p.height for p in pages)
    colonnes = min(par_rangee, len(pages))
    rangees = (len(pages) + par_rangee - 1) // par_rangee
    fond = Image.new("RGB", (colonnes * (w + marge) + marge, rangees * (h + marge) + marge), (190, 190, 196))
    for k, p in enumerate(pages):
        fond.paste(p, (marge + (k % par_rangee) * (w + marge), marge + (k // par_rangee) * (h + marge)))
    return fond


def comparaison(planches: list[tuple[str, Image.Image]], ecart: int = 16) -> Image.Image:
    """Les planches de plusieurs moteurs l'une sous l'autre, chacune sous un bandeau qui nomme son moteur."""
    from PIL import ImageDraw

    bandeau = 28
    largeur = max(p.width for _, p in planches)
    hauteur = sum(p.height + bandeau + ecart for _, p in planches)
    fond = Image.new("RGB", (largeur, hauteur), (255, 255, 255))
    dessin = ImageDraw.Draw(fond)
    y = 0
    for nom, p in planches:
        dessin.text((12, y + 8), nom, fill=(12, 24, 54))
        fond.paste(p, (0, y + bandeau))
        y += p.height + bandeau + ecart
    return fond
