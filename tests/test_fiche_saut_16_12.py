"""Les blocs de la description du 16.12.2026 (décision de Julien) : ["saut"], un saut de page ; ["details"] et
["equipements"], la place du tableau des détails et celle des équipements. Le contrôle avant envoi suit l'ordre réel,
refuse un saut demandé qui n'a pas ouvert de page (avec la carte de Typst), ne relève jamais une page ouverte par un
saut, et la carte des pages passe au code Python (Fiche.carte, Fiche.hauteur_utile)."""

import asyncio

import pytest

from packs.immobilier import fiche as fiches
from test_lot7_3 import avec_service, jpeg_vrai

MODELE = "four-seasons-properties"
UTILE = 716.29
FICHE = {
    "langue": "fr", "titre": "Villa contemporaine avec vue sur le lac", "adresse": "1223 Cologny", "confidentiel": None,
    "prix": "CHF 9’500’000", "accroche": "",
    "description": ["Une villa lumineuse.", ["titre", "Les extérieurs"], ["liste", ["Piscine", "Jardin"]], "La suite du texte."],
    "chiffres": [{"libelle": "Chambres", "valeur": "5"}],
    "details": [["Étage", "Rez"], ["Vue", "Lac"]], "equipements": ["Piscine", "Cave", "Spa", "Sauna"], "reference": None, "photos": [],
    "contact": {"nom": "Agent", "fonction": "Courtier", "email": "agent@exemple.ch", "telephone": "+41 22 000 00 00", "site": "exemple.ch"},
}
PHOTOS = [jpeg_vrai(800, 600, graine=i) for i in range(3)]


def avec(description, **autre):
    return {**FICHE, "description": description, **autre}


@pytest.fixture(params=["typst", "pdfme"])
def moteur(request, monkeypatch):
    if request.param == "pdfme":
        monkeypatch.setenv("MEGGA_FICHE_MOTEUR", "pdfme")
    else:
        monkeypatch.delenv("MEGGA_FICHE_MOTEUR", raising=False)
    return request.param


@pytest.fixture
def typst(monkeypatch):
    monkeypatch.delenv("MEGGA_FICHE_MOTEUR", raising=False)


def composer(fiche, version="marque", photos=PHOTOS):
    return asyncio.run(fiches.composer(fiche, photos, MODELE, version, False, "Four Seasons Properties"))


def blocs(page):
    return [(b["genre"], b.get("indice")) for b in page["blocs"]]


def carte(*pages):
    """Une carte : (hauteur, ecart_avant, saut) par page de texte, la couverture d'abord."""
    return {"hauteur_utile": UTILE, "carte": [{"page": 1, "genre": "couverture", "hauteur": None, "blocs": []}]
            + [{"page": i + 2, "genre": "texte", "hauteur": h, "ecart_avant": e, "blocs": [], **({"saut": True} if s else {})}
               for i, (h, e, s) in enumerate(pages)]}


def test_une_page_ouverte_par_un_saut_n_est_jamais_evitable():
    # La même page sans saut serait relevée : 600 + 22,4 + 80 tenait dans la hauteur utile.
    assert fiches.pages_evitables(carte((600, None, False), (80, 22.4, False))) != []
    assert fiches.pages_evitables(carte((600, None, False), (80, 22.4, True))) == []
    # La page d'après une page ouverte par un saut se juge comme d'habitude.
    assert fiches.pages_evitables(carte((600, None, False), (600, None, True), (80, 22.4, False))) != []


def test_un_saut_qui_n_a_pas_ouvert_de_page_est_releve():
    page = lambda n, *b: {"page": n, "genre": "texte", "hauteur": 100, "ecart_avant": None, "blocs": [dict(x) for x in b]}
    saut = {"genre": "saut", "indice": 3}
    texte = {"genre": "description", "indice": 4}
    long = "Une terrasse orientée plein sud, ouverte sur le lac et les Alpes."
    sauts = [{"indice": 3, "avant": {"genre": "texte", "texte": long}}]
    # En tête de sa page : il l'a ouverte.
    assert fiches.sauts_sans_page({"sauts": sauts, "carte": [page(2, {"genre": "description", "indice": 0}), page(3, saut, texte)]}) == []
    # Au milieu d'une page, ou absent de la carte : non. Le constat nomme le bloc qui suit par ses mots, sans numéro.
    assert fiches.sauts_sans_page({"sauts": sauts, "carte": [page(2, {"genre": "description", "indice": 0}, saut, texte)]}) == [
        "le saut de page avant « Une terrasse orientée plein sud, ouverte… » n'a pas ouvert de page (il tombe en page 2)"]
    assert fiches.sauts_sans_page({"sauts": sauts, "carte": [page(2, texte)]}) == [
        "le saut de page avant « Une terrasse orientée plein sud, ouverte… » n'a pas ouvert de page"]
    court = [{"indice": 3, "avant": {"genre": "texte", "texte": "La suite."}}]
    assert fiches.sauts_sans_page({"sauts": court, "carte": [page(2, texte)]}) == ["le saut de page avant « La suite. » n'a pas ouvert de page"]
    for genre, mots in [("details", "le tableau des détails"), ("equipements", "les équipements")]:
        assert fiches.sauts_sans_page({"sauts": [{"indice": 3, "avant": {"genre": genre}}], "carte": [page(2, saut)]}) == []
        assert fiches.sauts_sans_page({"sauts": [{"indice": 3, "avant": {"genre": genre}}], "carte": [page(2, texte, saut)]}) == [
            f"le saut de page avant {mots} n'a pas ouvert de page (il tombe en page 2)"]
    # Sans carte (pdfme) ou sans saut, rien.
    assert fiches.sauts_sans_page({"sauts": sauts}) == []
    assert fiches.sauts_sans_page({"carte": [page(2, texte)]}) == []


@avec_service
def test_une_fiche_sans_nouveaux_blocs_a_la_meme_carte_sans_saut(typst):
    pdf = composer(FICHE)
    assert pdf.defauts == []
    assert pdf.hauteur_utile == pytest.approx(UTILE)
    texte = [p for p in pdf.carte if p["genre"] == "texte"]
    assert len(texte) == 1 and "saut" not in texte[0]
    assert [g for g, _ in blocs(texte[0])] == ["description"] * 5 + ["detail", "detail", "equipements"] + ["equipement"] * 4 + ["contact"]


@avec_service
def test_un_saut_ouvre_sa_page_et_la_carte_le_dit(typst):
    pdf = composer(avec(["Une villa lumineuse.", ["saut"], ["titre", "Les extérieurs"], "La suite du texte."]))
    assert pdf.defauts == []
    texte = [p for p in pdf.carte if p["genre"] == "texte"]
    assert len(texte) == 2
    assert blocs(texte[1])[:2] == [("saut", 1), ("description", 2)] and texte[1]["saut"] is True
    assert "saut" not in texte[0]


@avec_service
def test_un_saut_mal_pose_par_le_service_refuse_la_fiche(typst):
    """Le contrôle relit la carte : un saut dont le bloc suivant ne commence pas une page refuse la fiche."""
    import base64
    import json
    import os
    import subprocess

    fiche = avec(["Une villa lumineuse.", ["saut"], "La suite du texte."])
    demande = {"modele": MODELE, "fiche": fiche, "photos": [base64.b64encode(p).decode() for p in PHOTOS], "version": "marque",
               "sans_prix": False, "marque": "Four Seasons Properties"}
    env = {k: v for k, v in os.environ.items() if k != "MEGGA_FICHE_MOTEUR"}
    r = subprocess.run(["node", str(fiches.SERVICE)], input=json.dumps(demande).encode(), capture_output=True, check=True, env=env)
    bilan = fiches.bilan_du_service(r.stderr)
    assert bilan["sauts"] == [{"indice": 1, "avant": {"genre": "texte", "texte": "La suite du texte."}}]
    assert fiches.controler(r.stdout, bilan) == []
    # Le saut déplacé sous le bloc d'avant, comme s'il n'avait rien ouvert.
    faux = json.loads(json.dumps(bilan))
    pages = [p for p in faux["carte"] if p["genre"] == "texte"]
    pages[0]["blocs"].append(pages[1]["blocs"].pop(0))
    with pytest.raises(fiches.FicheRefusee, match="le saut de page avant « La suite du texte. » n'a pas ouvert de page \\(il tombe en page 2\\)"):
        fiches.controler(r.stdout, faux)


@avec_service
@pytest.mark.parametrize("description", [
    ["Une villa lumineuse.", ["details"], ["titre", "Les extérieurs"], "La suite du texte."],
    ["Une villa lumineuse.", ["equipements"], ["details"], "La suite du texte."],
    ["Une villa lumineuse.", ["equipements"], "Un texte sous les équipements.", ["saut"], ["details"]],
    ["Une villa lumineuse.", ["saut"], ["saut"], "La suite du texte.", ["details"], ["equipements"]],
    [["saut"], "Une villa lumineuse.", ["details"], ["equipements"]],
])
def test_le_controle_avant_envoi_suit_l_ordre_reel(moteur, description):
    """Les textes attendus suivent l'ordre de la description : le contrôle les retrouve dans le PDF, avec les deux moteurs."""
    for version in ("marque", "anonyme"):
        pdf = composer(avec(description), version)
        assert pdf.defauts == []
        if moteur == "pdfme":
            assert pdf.carte is None and pdf.hauteur_utile is None


@avec_service
def test_un_marqueur_sans_details_ne_dessine_rien(typst):
    pdf = composer(avec(["Une villa lumineuse.", ["details"], "La suite du texte."], details=[]))
    assert not any(g == "detail" for p in pdf.carte for g, _ in blocs(p))


@avec_service
@pytest.mark.parametrize("description, constat", [
    (["Une villa.", ["image", "x"]], "un bloc de la description est illisible"),
    (["Une villa.", None], "un bloc de la description est illisible"),
    ([["details"], "Une villa.", ["details"]], "la place des détails apparaît deux fois dans la description"),
])
def test_un_bloc_inconnu_est_refuse_clairement(moteur, description, constat):
    with pytest.raises(fiches.FicheRefusee) as e:
        composer(avec(description))
    assert e.value.raison == constat
    assert str(e.value).startswith("la fiche n'est pas composée : " + constat)


@avec_service
def test_une_fiche_en_arabe_passe_par_pdfme_avec_son_saut(typst):
    pdf = composer(avec(["فيلا فاخرة مع إطلالة على البحيرة", ["saut"], "حديقة كبيرة"], details=[], equipements=[]), "anonyme")
    assert pdf.carte is None and pdf.defauts == []


@avec_service
def test_une_fiche_partenaire_garde_les_rangs_d_origine_dans_la_carte(typst):
    """Sans prix, la carte vise la fiche d'origine : un paragraphe, un élément de liste, une ligne des détails et un
    équipement qui portent un montant partent, et les rangs de ce qui reste ne bougent pas."""
    fiche = avec(["Proposée à CHF 9’500’000.", "Une villa lumineuse.", ["liste", ["Charges 2k par mois", "Piscine", "Jardin"]],
                  ["saut"], "La suite du texte."],
                 details=[["Prix au m²", "CHF 20’000"], ["Étage", "Rez"], ["Vue", "Lac"]],
                 equipements=["Piscine", "Garage 50’000 CHF", "Spa"])
    pdf = asyncio.run(fiches.composer(fiche, PHOTOS, MODELE, "anonyme", True, ""))
    assert pdf.defauts == []
    texte = [p for p in pdf.carte if p["genre"] == "texte"]
    tous = [(b["genre"], b.get("indice"), b.get("element")) for p in texte for b in p["blocs"]]
    assert tous == [("description", 1, None), ("description", 2, 1), ("description", 2, 2), ("saut", 3, None), ("description", 4, None),
                    ("detail", 1, None), ("detail", 2, None), ("equipements", None, None), ("equipement", 0, None), ("equipement", 2, None)]
    assert texte[1]["saut"] is True
    # Sans sans_prix, les mêmes rangs que la description.
    pdf = composer(fiche, "anonyme")
    tous = [(b["genre"], b.get("indice"), b.get("element")) for p in pdf.carte if p["genre"] == "texte" for b in p["blocs"]]
    assert tous[:5] == [("description", 0, None), ("description", 1, None), ("description", 2, 0), ("description", 2, 1), ("description", 2, 2)]
