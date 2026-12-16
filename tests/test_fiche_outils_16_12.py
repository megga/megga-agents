"""Les outils d'Alix sur la fiche PDF (étape 3 du plan de la fiche PDF, 16.12.2026) : voir_fiche montre la fiche bloc par
bloc avec la page de chaque bloc ; modifier_fiche applique des opérations, toutes ou aucune, puis recompose, contrôle,
enregistre (une annonce du site) et renvoie la fiche. Le refus d'une fiche anonyme nomme le passage avec les mots du
courtier et sa page."""

import copy
import json

import httpx
import pytest

from packs.immobilier import annonces as module_annonces
from packs.immobilier import fiche as fiches
from packs.immobilier import fiche_blocs as fb
from packs.immobilier.annonces import fiche_du_site, fiche_hors_site, outils
from test_fiche_document_16_12 import CHANGEE, PHOTOS_SITE, RECOMPOSEE, SLUG, Gestion, hors_du_site
from test_fiche_pdf_10_12 import Lectrice, services
from test_lot7_2 import GREG, FauxSite, Tour, run

F = {"titre": "Villa sur le lac", "accroche": "Le lac.",
     "description": ["Un paragraphe.", ["titre", "Le jardin"], ["liste", ["Piscine", "Pool house"]], "Deuxième paragraphe.",
                     "Troisième paragraphe."],
     "details": [["Type", "Villa"], ["Surface du terrain", "3’200 m²"], ["Référence", "FSP-1"]], "equipements": ["Piscine", "Jardin"],
     "photos": ["/gestion/images/b.jpg", "/gestion/images/a.jpg", "/gestion/images/c.jpg"]}

# La carte de F composée : la liste coupée entre les pages 2 et 3, les détails et les équipements en page 3.
CARTE = [{"page": 1, "genre": "couverture", "blocs": [{"genre": "couverture"}]},
         {"page": 2, "genre": "texte", "blocs": [{"genre": "accroche"}, {"genre": "description", "indice": 0},
                                                 {"genre": "description", "indice": 1},
                                                 {"genre": "description", "indice": 2, "element": 0}]},
         {"page": 3, "genre": "texte", "blocs": [{"genre": "description", "indice": 2, "element": 1, "suite": True},
                                                 {"genre": "description", "indice": 3}, {"genre": "description", "indice": 4},
                                                 {"genre": "detail", "indice": 0}, {"genre": "detail", "indice": 1},
                                                 {"genre": "detail", "indice": 2}, {"genre": "equipements"},
                                                 {"genre": "equipement", "indice": 0}, {"genre": "equipement", "indice": 1}]}]


def ops(fiche, *operations, photos=None):
    return fb.appliquer(fiche, list(operations), photos)


# La liste numérotée

def test_la_liste_numerotee_et_ses_pages():
    texte = fb.lister(fb.lire(F), fb.pages_de(CARTE))
    lignes = texte.splitlines()
    assert lignes[:4] == ["bloc 1, titre de la couverture, page 1 : « Villa sur le lac »", "bloc 2, accroche, page 2 : « Le lac. »",
                          "bloc 3, paragraphe, page 2 : « Un paragraphe. »", "bloc 4, intertitre, page 2 : « Le jardin »"]
    assert "bloc 5, liste, pages 2 à 3 :\n  - Piscine\n  - Pool house" in texte
    assert "bloc 8, tableau des détails, page 3 :\n  ligne 1. Type : Villa\n  ligne 2. Surface du terrain : 3’200 m²" in texte
    assert "bloc 9, équipements, page 3 : Piscine ; Jardin" in texte
    # Les photos : la 1 en couverture, puis deux par page après la dernière page de texte.
    assert lignes[-3:] == ["photo 1, couverture, page 1", "photo 2, page 4", "photo 3, page 4"]
    # Sans carte (pdfme) : les mêmes blocs, sans page.
    sans = fb.lister(fb.lire(F), None)
    assert "bloc 8, tableau des détails :" in sans and "page" not in sans.replace("Photos (3, la 1 en couverture)", "")


def test_les_marqueurs_explicites_et_le_saut():
    fiche = {**F, "description": ["Un.", ["equipements"], ["saut"], "Deux.", ["details"]]}
    carte = [{"page": 1, "genre": "couverture", "blocs": [{"genre": "couverture"}]},
             {"page": 2, "genre": "texte", "blocs": [{"genre": "accroche"}, {"genre": "description", "indice": 0},
                                                     {"genre": "equipements"}, {"genre": "equipement", "indice": 0}]},
             {"page": 3, "genre": "texte", "saut": True, "blocs": [{"genre": "description", "indice": 3},
                                                                   {"genre": "detail", "indice": 0}, {"genre": "detail", "indice": 1},
                                                                   {"genre": "detail", "indice": 2}]}]
    texte = fb.lister(fb.lire(fiche), fb.pages_de(carte))
    assert "bloc 4, équipements, page 2" in texte and "bloc 5, saut de page, ouvre la page 3" in texte
    assert "bloc 6, paragraphe, page 3 : « Deux. »" in texte and "bloc 7, tableau des détails, page 3" in texte
    assert "bloc 8" not in texte
    # Relue puis réécrite sans changement : la même description, marqueurs compris.
    assert fb.ecrire(fb.lire(fiche), fiche)[0]["description"] == fiche["description"]
    # Sans marqueur : rien n'est ajouté à l'écriture.
    assert fb.ecrire(fb.lire(F), F)[0] == F


def test_les_lignes_d_une_version_anonyme_gardent_leur_numero():
    composee = fiches.anonymiser(F)
    visibles = fb.lignes_visibles(F, composee)
    assert visibles == [1, 2]
    carte = copy.deepcopy(CARTE)
    carte[2]["blocs"] = [b for b in carte[2]["blocs"] if not (b["genre"] == "detail" and b["indice"] == 2)]
    texte = fb.lister(fb.lire(F), fb.pages_de(carte), visibles)
    assert "  ligne 3. Référence : FSP-1 (absente de cette version)" in texte


def test_une_ligne_des_details_sur_deux_pages_dit_sa_page():
    carte = copy.deepcopy(CARTE)
    carte[2]["blocs"] = [b for b in carte[2]["blocs"] if not (b["genre"] == "detail" and b["indice"] == 2)]
    carte.append({"page": 4, "genre": "texte", "blocs": [{"genre": "detail", "indice": 2}]})
    texte = fb.lister(fb.lire(F), fb.pages_de(carte))
    assert "bloc 8, tableau des détails, pages 3 à 4" in texte
    assert "  ligne 1. Type : Villa (page 3)" in texte and "  ligne 3. Référence : FSP-1 (page 4)" in texte
    assert "photo 2, page 5" in texte


# Les opérations, une à une

def test_remplacer():
    f, _ = ops(F, {"op": "remplacer", "bloc": 1, "texte": "Villa contemporaine sur le lac"})
    assert f["titre"] == "Villa contemporaine sur le lac"
    f, _ = ops(F, {"op": "remplacer", "bloc": 2, "texte": ""})
    assert f["accroche"] == ""
    f, _ = ops(F, {"op": "remplacer", "bloc": 3, "texte": "Un  paragraphe \u2014 neuf."})
    assert f["description"][0] == "Un paragraphe, neuf."  # sans tiret long, espaces resserrés
    f, _ = ops(F, {"op": "remplacer", "bloc": 5, "texte": "- Piscine chauffée\n- Pool house"})
    assert f["description"][2] == ["liste", ["Piscine chauffée", "Pool house"]]
    f, _ = ops(F, {"op": "remplacer", "bloc": 9, "texte": ["Piscine", "Garage"]})
    assert f["equipements"] == ["Piscine", "Garage"]
    with pytest.raises(ValueError, match=r"opération 1 \(remplacer\) : le tableau des détails se change ligne par ligne"):
        ops(F, {"op": "remplacer", "bloc": 8, "texte": "x"})
    with pytest.raises(ValueError, match="le titre : un texte non vide"):
        ops(F, {"op": "remplacer", "bloc": 1, "texte": " "})


def test_changer_le_genre():
    f, _ = ops(F, {"op": "genre", "bloc": 3, "genre": "intertitre"})
    assert f["description"][0] == ["titre", "Un paragraphe."]
    f, _ = ops(F, {"op": "genre", "blocs": [6, 7], "genre": "liste"})
    assert f["description"][3:] == [["liste", ["Deuxième paragraphe.", "Troisième paragraphe."]]]
    f, _ = ops(F, {"op": "genre", "bloc": 5, "genre": "paragraphe"})
    assert f["description"][2:4] == ["Piscine", "Pool house"]
    with pytest.raises(ValueError, match="se suivent"):
        ops(F, {"op": "genre", "blocs": [3, 6], "genre": "liste"})
    with pytest.raises(ValueError, match="seul un paragraphe devient un intertitre"):
        ops(F, {"op": "genre", "bloc": 4, "genre": "intertitre"})
    with pytest.raises(ValueError, match="seuls une liste ou un intertitre deviennent des paragraphes"):
        ops(F, {"op": "genre", "bloc": 3, "genre": "paragraphe"})
    # Un intertitre redevient un paragraphe, et garde son numéro dans l'appel.
    f, _ = ops(F, {"op": "genre", "bloc": 4, "genre": "paragraphe"}, {"op": "deplacer", "bloc": 4, "apres": 2})
    assert f["description"][:2] == ["Le jardin", "Un paragraphe."]


def test_deplacer_supprimer_ajouter():
    f, _ = ops(F, {"op": "deplacer", "bloc": 7, "apres": 2})
    assert f["description"][0] == "Troisième paragraphe."
    f, _ = ops(F, {"op": "deplacer", "bloc": 3, "avant": 9})  # entre les détails et les équipements
    assert f["description"][-3:] == ["Troisième paragraphe.", ["details"], "Un paragraphe."]
    f, _ = ops(F, {"op": "supprimer", "bloc": 4})
    assert ["titre", "Le jardin"] not in f["description"]
    f, _ = ops(F, {"op": "ajouter", "genre": "intertitre", "texte": "La vue", "avant": 6})
    assert f["description"][3] == ["titre", "La vue"]
    f, _ = ops(F, {"op": "ajouter", "genre": "liste", "texte": ["Lac", "Alpes"], "apres": 7})
    assert f["description"][-1] == ["liste", ["Lac", "Alpes"]]
    for mauvaise, raison in (({"op": "deplacer", "bloc": 1, "apres": 5}, "reste en tête"),
                             ({"op": "deplacer", "bloc": 5, "avant": 2}, "rien ne se pose avant le titre"),
                             ({"op": "deplacer", "bloc": 5, "apres": 5}, "par rapport à lui-même"),
                             ({"op": "supprimer", "bloc": 1}, "le titre ne se supprime pas"),
                             ({"op": "supprimer", "bloc": 40}, "il n'y a pas de bloc 40"),
                             ({"op": "ajouter", "genre": "photo", "apres": 3}, "« genre »")):
        with pytest.raises(ValueError, match=raison):
            ops(F, mauvaise)


def test_deplacer_les_details_materialise_le_marqueur():
    f, _ = ops(F, {"op": "deplacer", "bloc": 8, "apres": 4})
    assert f["description"] == ["Un paragraphe.", ["titre", "Le jardin"], ["details"], ["liste", ["Piscine", "Pool house"]],
                                "Deuxième paragraphe.", "Troisième paragraphe."]  # les équipements restent après le texte
    f, _ = ops(F, {"op": "deplacer", "bloc": 9, "avant": 8})  # les équipements avant les détails
    assert f["description"][-1:] == [["equipements"]]
    # Un bloc posé après les détails implicites : ils ne sont plus en fin, leur place s'écrit.
    f, _ = ops(F, {"op": "ajouter", "genre": "paragraphe", "texte": "Après les détails.", "apres": 8})
    assert f["description"][-2:] == [["details"], "Après les détails."]
    # Supprimer le tableau des détails retire ses lignes.
    f, _ = ops(F, {"op": "supprimer", "bloc": 8})
    assert f["details"] == [] and ["details"] not in f["description"]


def test_les_sauts_de_page():
    f, _ = ops(F, {"op": "poser_saut", "avant": 8})
    assert f["description"][-2:] == [["saut"], ["details"]]
    f2, _ = ops(f, {"op": "retirer_saut", "bloc": 8})
    assert f2["description"] == [*F["description"], ["details"]]  # un marqueur écrit le reste : la même place
    f, _ = ops(F, {"op": "ajouter", "genre": "saut", "avant": 4})
    assert f["description"][1] == ["saut"]
    with pytest.raises(ValueError, match="déjà un saut de page"):
        ops(f, {"op": "poser_saut", "avant": 5})
    with pytest.raises(ValueError, match="n'est pas un saut de page"):
        ops(F, {"op": "retirer_saut", "bloc": 3})


def test_les_lignes_des_details():
    f, _ = ops(F, {"op": "ajouter_ligne", "libelle": "Année", "valeur": "2012", "apres_ligne": 1})
    assert f["details"][:3] == [["Type", "Villa"], ["Année", "2012"], ["Surface du terrain", "3’200 m²"]]
    f, _ = ops(F, {"op": "ajouter_ligne", "libelle": "Année", "valeur": "2012", "apres_ligne": 0})
    assert f["details"][0] == ["Année", "2012"]
    f, _ = ops(F, {"op": "ajouter_ligne", "libelle": "Année", "valeur": "2012"})
    assert f["details"][-1] == ["Année", "2012"]
    f, _ = ops(F, {"op": "retirer_ligne", "ligne": 3})
    assert f["details"] == F["details"][:2]
    f, _ = ops(F, {"op": "renommer_ligne", "ligne": 1, "libelle": "Genre"})
    assert f["details"][0] == ["Genre", "Villa"]
    f, _ = ops(F, {"op": "renommer_ligne", "ligne": 2, "valeur": "3’500 m²"})
    assert f["details"][1] == ["Surface du terrain", "3’500 m²"]
    f, _ = ops(F, {"op": "renommer_ligne", "ligne": 1, "libelle": "Genre", "valeur": "Maison"})
    assert f["details"][0] == ["Genre", "Maison"]
    with pytest.raises(ValueError, match="« libelle », « valeur », ou les deux"):
        ops(F, {"op": "renommer_ligne", "ligne": 1})
    with pytest.raises(ValueError, match="la valeur : un texte non vide"):
        ops(F, {"op": "renommer_ligne", "ligne": 1, "valeur": " "})
    with pytest.raises(ValueError, match="pas de ligne 9"):
        ops(F, {"op": "retirer_ligne", "ligne": 9})
    with pytest.raises(ValueError, match="60 caractères au plus"):
        ops(F, {"op": "renommer_ligne", "ligne": 1, "libelle": "x" * 61})


def test_les_photos():
    _, p = ops(F, {"op": "ordre_photos", "ordre": [3, 1, 2]})
    assert p == ["/gestion/images/c.jpg", "/gestion/images/b.jpg", "/gestion/images/a.jpg"]
    f, p = ops(F, {"op": "couverture", "photo": 2})
    assert p[0] == "/gestion/images/a.jpg" and f["photos"] == p
    _, p = ops(F, {"op": "retirer_photo", "photo": 1})
    assert p == ["/gestion/images/a.jpg", "/gestion/images/c.jpg"]
    with pytest.raises(ValueError, match="il manque 3"):
        ops(F, {"op": "ordre_photos", "ordre": [2, 1]})
    with pytest.raises(ValueError, match="au moins une photo"):
        ops({**F, "photos": ["/x.jpg"]}, {"op": "retirer_photo", "photo": 1})
    # Un bien hors du site : les numéros de ses médias, sans toucher les photos de la fiche.
    f, p = ops({**F, "photos": []}, {"op": "couverture", "photo": 3}, photos=[7, 8, 9])
    assert p == [9, 7, 8] and f["photos"] == []


# En lot, toutes ou aucune

def test_un_lot_vise_les_numeros_d_avant_l_appel():
    f, p = ops(F, {"op": "supprimer", "bloc": 3}, {"op": "deplacer", "bloc": 7, "apres": 4}, {"op": "poser_saut", "avant": 8},
               {"op": "renommer_ligne", "ligne": 2, "libelle": "Terrain"}, {"op": "retirer_ligne", "ligne": 3},
               {"op": "couverture", "photo": 3}, {"op": "retirer_photo", "photo": 1})
    assert f["description"] == [["titre", "Le jardin"], "Troisième paragraphe.", ["liste", ["Piscine", "Pool house"]],
                                "Deuxième paragraphe.", ["saut"], ["details"]]
    assert f["details"] == [["Type", "Villa"], ["Terrain", "3’200 m²"]]
    assert p == ["/gestion/images/c.jpg", "/gestion/images/a.jpg"]


def test_tout_ou_rien():
    avant = copy.deepcopy(F)
    with pytest.raises(ValueError, match=r"^opération 3 \(supprimer\) : le bloc 3 est supprimé \(opération 1\) ; rien n'est appliqué$"):
        ops(F, {"op": "supprimer", "bloc": 3}, {"op": "remplacer", "bloc": 1, "texte": "Un autre titre de villa"},
            {"op": "supprimer", "bloc": 3})
    assert F == avant
    with pytest.raises(ValueError, match=r"opération 2 \(deplacer\) : le bloc 7 est fondu dans la liste du bloc 6 \(opération 1\)"):
        ops(F, {"op": "genre", "blocs": [6, 7], "genre": "liste"}, {"op": "deplacer", "bloc": 7, "apres": 3})
    with pytest.raises(ValueError, match="opération inconnue"):
        ops(F, {"op": "effacer_tout"})
    with pytest.raises(ValueError, match="aucune opération"):
        fb.appliquer(F, [])
    assert F == avant


# Le refus d'une fiche anonyme

def test_le_refus_anonyme_nomme_le_passage_et_sa_page():
    fiche = {**F, "description": [*F["description"][:3], "Pour visiter le bien, appelez le 022 123 45 67.", "Troisième paragraphe."]}
    with pytest.raises(fiches.FicheRefusee) as e:
        fb.verifier_anonyme(fiche, [], CARTE)
    assert e.value.raison == ("la fiche anonyme ne part pas : le paragraphe qui commence par « Pour visiter… » (page 3) contient "
                              "un téléphone (« 022 123 45 67 »)")
    assert str(e.value) == (f"{e.value.raison}. Dis au courtier ce passage et sa page, propose-lui de le retirer de la fiche ou "
                            "de l'envoyer à ses couleurs, et n'appelle modifier_fiche qu'après son oui")
    # Sans carte : le passage, sans page.
    with pytest.raises(fiches.FicheRefusee) as e:
        fb.verifier_anonyme(fiche, [], None)
    assert e.value.raison.startswith("la fiche anonyme ne part pas : le paragraphe qui commence par « Pour visiter… » contient")


@pytest.mark.parametrize("changement, passage", [
    ({"titre": "Villa de l'Agence Lac Bleu"}, "le titre (page 1) contient le nom de l'agence (« Agence Lac Bleu »)"),
    ({"accroche": "Écrivez à info@lacbleu.ch"}, "l'accroche (page 2) contient un e-mail"),
    ({"description": [["titre", "Contact www.lacbleu.ch"]]}, "l'intertitre « Contact www.lacbleu.ch » (page 2) contient une adresse web"),
    ({"description": ["Un.", ["liste", ["Visites au 022 123 45 67", "Piscine"]]]},
     "la liste qui commence par « Visites au 022… » (page 2) contient un téléphone"),
    ({"details": [["Contact", "022 123 45 67"]]}, "la ligne « Contact » des détails (page 3) contient un téléphone"),
    ({"equipements": ["Piscine", "Voir lacbleu.ch"]}, "l'équipement « Voir lacbleu.ch » (page 3) contient une adresse web"),
])
def test_chaque_passage_a_son_nom(changement, passage):
    with pytest.raises(fiches.FicheRefusee) as e:
        fb.verifier_anonyme({**F, **changement}, ["Agence Lac Bleu"], CARTE)
    assert e.value.raison.startswith(f"la fiche anonyme ne part pas : {passage}")
    assert "bloc" not in e.value.raison and "description" not in e.value.raison


# Les outils

class Site:
    """La gestion : la route de la fiche (Gestion, de l'étape 2), le reste (l'annonce, le résumé) par FauxSite."""

    def __init__(self):
        self.fiche, self.site = Gestion(), FauxSite()
        self.refus_put = None

    def __call__(self, r: httpx.Request) -> httpx.Response:
        if r.url.path.removeprefix("/api/gestion") == f"/annonces/{SLUG}/fiche":
            if r.method == "PUT" and self.refus_put:
                self.fiche.appels.append(("PUT", "refusé", None, json.loads(r.content), None))
                return httpx.Response(409, json={"erreur": self.refus_put})
            return self.fiche(r)
        reponse = self.site(r)
        if r.url.path.removeprefix("/api/gestion") == "/resume" and reponse.status_code == 200:
            # Les courtiers de la gestion : leurs noms ne vont jamais sur une fiche anonyme.
            return httpx.Response(200, json={**reponse.json(), "courtiers": [{"slug": "greg", "nom": "Marc Aubert"}]})
        return reponse

    def ecritures(self):
        return [a for a in self.fiche.appels if a[0] == "PUT"]


def monter(tmp_path, monkeypatch, carte=CARTE):
    tmp_path.mkdir(parents=True, exist_ok=True)
    s = services(f"sqlite:///{tmp_path}/fsp.db", Lectrice())
    site = Site()
    s.gestion._transport = httpx.MockTransport(site)
    composees = []

    async def composer(fiche, photos, modele, version="marque", sans_prix=False, marque=""):
        composees.append((copy.deepcopy(fiche), photos, version, sans_prix))
        pdf = fiches.Fiche(b"%PDF-1.7 fiche")
        pdf.photos = len(photos)
        pdf.carte = carte
        return pdf

    async def octets(compte, chemin, maximum=0):
        return PHOTOS_SITE.get(chemin.rsplit("/", 1)[-1], PHOTOS_SITE["a.jpg"])

    monkeypatch.setattr(fiches, "composer", composer)
    s.gestion.octets = octets
    return avec_repere({f.__name__: f for f in outils(s)}, s, site), s, site, composees


def repere_de(s, site, k) -> str:
    """Le repère que voir_fiche aurait donné : la révision de l'annonce, ou l'heure de la fiche gardée hors du site."""
    if (k.get("slug") or k.get("reference")) and site is not None:
        return site.fiche.sha[:12]
    gardee = fiche_hors_site(s, GREG)
    return str(int(gardee["quand"] * 1000)) if gardee else "aucun"


def avec_repere(o, s, site):
    """modifier_fiche avec le repère de la fiche telle qu'elle est (le modèle l'a relu avec voir_fiche), sauf s'il est passé."""
    vrai = o["modifier_fiche"]

    async def modifier_fiche(operations, run_context, repere=None, **k):
        return await vrai(operations, repere_de(s, site, k) if repere is None else repere, run_context, **k)

    modifier_fiche.__doc__ = vrai.__doc__
    o["modifier_fiche"] = modifier_fiche
    o["modifier_fiche_vrai"] = vrai
    return o


def test_les_deux_outils_sont_enregistres_avec_fiche_pdf(tmp_path, monkeypatch):
    o, *_ = monter(tmp_path, monkeypatch)
    noms = list(o)
    assert noms.index("voir_fiche") == noms.index("fiche_pdf") + 1 and noms.index("modifier_fiche") == noms.index("fiche_pdf") + 2
    assert "operations: la liste des changements" in o["modifier_fiche"].__doc__


def test_voir_fiche_d_une_annonce_n_envoie_rien(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    r = run(o["voir_fiche"](Tour(GREG, "t1"), slug=SLUG))
    assert r.startswith(f"Fiche de l'annonce {SLUG} (anonyme, français) :")
    assert "bloc 8, tableau des détails, page 3" in r and "photo 2, page 4" in r
    # La version anonyme retire la référence des détails : sa ligne garde son numéro, sans page.
    assert "ligne 3. Référence : FSP-1 (absente de cette version)" in r
    assert "jamais par leur numéro" in r
    # Composée une fois sans photos, anonyme et avec ses prix ; rien d'envoyé, rien d'écrit.
    assert [(c[1], c[2], c[3]) for c in composees] == [([], "anonyme", False)] and composees[0][0]["contact"] is None
    assert s.exp.envois == [] and s.exp.deposes == [] and site.ecritures() == []


def test_voir_fiche_par_reference_et_jamais_modifiee(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.site.annonces[SLUG]["reference"] = "G8LR-2DW8"
    r = run(o["voir_fiche"](Tour(GREG, "t1"), reference="g8lr 2dw8", langue="en"))
    assert "jamais modifiée" in r and site.fiche.appels[-1][2] == {"langue": "en"}
    assert "bloc 3, paragraphe, page 2 : « Un paragraphe. »" in r


def test_voir_fiche_sans_carte_ou_qui_ne_se_compose_pas(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch, carte=None)
    site.fiche.rangees["fr"] = F
    r = run(o["voir_fiche"](Tour(GREG, "t1"), slug=SLUG))
    assert "bloc 8, tableau des détails :" in r and "Les pages ne sont pas connues" in r

    async def intenable(*a, **k):
        raise fiches.FicheRefusee("…", "le texte de la page 3 sort du bas de la page")

    monkeypatch.setattr(fiches, "composer", intenable)
    r = run(o["voir_fiche"](Tour(GREG, "t1"), slug=SLUG))
    assert "ne se compose pas (le texte de la page 3 sort du bas de la page)" in r and "bloc 8" in r


def test_modifier_fiche_compose_controle_enregistre_puis_envoie(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    r = run(o["modifier_fiche"]([{"op": "deplacer", "bloc": 8, "apres": 4}, {"op": "couverture", "photo": 2}], Tour(GREG, "t1"),
                                slug=SLUG))
    (_, _, _, corps, _), = site.ecritures()
    assert corps["sha"] == "r1" and corps["langue"] == "fr" and set(corps) == {"langue", "sha", "fiche"}
    assert corps["fiche"]["description"][2] == ["details"]
    assert corps["fiche"]["photos"] == ["/gestion/images/a.jpg", "/gestion/images/b.jpg", "/gestion/images/c.jpg"]
    # Composée avec ses photos dans le nouvel ordre, avant l'écriture ; envoyée après.
    fiche, photos, version, _ = composees[-1]
    assert photos[0] == PHOTOS_SITE["a.jpg"] and version == "anonyme" and fiche["description"][2] == ["details"]
    assert [e[0] for e in s.exp.envois] == ["document"] and s.exp.envois[0][2] == "villa-sur-le-lac.pdf"
    assert r.startswith("Fiche PDF modifiée, enregistrée et envoyée dans la conversation (villa-sur-le-lac.pdf, anonyme, français")
    assert "relis-la avec voir_fiche" in r and "la description du site restent telles quelles" in r
    # Le tableau des détails déplacé ne compte pas comme un changement de texte ; la couverture, si.
    assert "Demande-lui si ce changement de photos vaut aussi pour l'annonce du site" in r
    assert "modifier_annonce) qu'après son oui" in r
    # La description du site n'a pas bougé : seule la route de la fiche a été écrite.
    assert not [a for a in site.site.appels if a[0] in ("PUT", "POST", "PATCH")]


def test_un_saut_seul_ne_demande_rien_pour_le_site(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    r = run(o["modifier_fiche"]([{"op": "poser_saut", "avant": 8}], Tour(GREG, "t1"), slug=SLUG))
    assert "Demande-lui" not in r and len(site.ecritures()) == 1


def test_une_operation_impossible_n_ecrit_ni_n_envoie_rien(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    with pytest.raises(ValueError, match=r"opération 2 \(supprimer\)"):
        run(o["modifier_fiche"]([{"op": "poser_saut", "avant": 8}, {"op": "supprimer", "bloc": 1}], Tour(GREG, "t1"), slug=SLUG))
    assert composees == [] and site.ecritures() == [] and s.exp.envois == []


def test_un_titre_qui_nomme_l_equipe_est_refuse(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    nom = s.noms_interdits[0]
    with pytest.raises(ValueError, match="jamais le nom de quelqu'un de l'équipe"):
        run(o["modifier_fiche"]([{"op": "ajouter", "genre": "paragraphe", "texte": f"Visite avec {nom}.", "apres": 3}],
                                Tour(GREG, "t1"), slug=SLUG))
    assert site.ecritures() == [] and s.exp.envois == []


def test_une_fiche_anonyme_refusee_ne_s_enregistre_pas(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    with pytest.raises(fiches.FicheRefusee) as e:
        run(o["modifier_fiche"]([{"op": "remplacer", "bloc": 6, "texte": "Pour visiter le bien, appelez le 022 123 45 67."}],
                                Tour(GREG, "t1"), slug=SLUG))
    assert e.value.raison == ("la fiche anonyme ne part pas : le paragraphe qui commence par « Pour visiter… » (page 3) contient "
                              "un téléphone (« 022 123 45 67 »)")
    assert site.ecritures() == [] and s.exp.envois == []
    # Composée une seule fois, sans photos, pour la page.
    assert [c[1] for c in composees] == [[]]
    # À ses couleurs, le même texte part.
    run(o["modifier_fiche"]([{"op": "remplacer", "bloc": 6, "texte": "Pour visiter le bien, appelez le 022 123 45 67."}],
                            Tour(GREG, "t2"), slug=SLUG, version="marque"))
    assert len(site.ecritures()) == 1 and len(s.exp.envois) == 1


def test_fiche_pdf_d_une_fiche_enregistree_dit_le_passage(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = {**F, "details": [*F["details"][:2], ["Contact", "022 123 45 67"]]}
    with pytest.raises(fiches.FicheRefusee) as e:
        run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=SLUG))
    assert e.value.raison == ("la fiche anonyme ne part pas : la ligne « Contact » des détails (page 3) contient un téléphone "
                              "(« 022 123 45 67 »)")
    assert "n'appelle modifier_fiche qu'après son oui" in str(e.value) and s.exp.envois == []


def test_fiche_modifiee_entre_temps(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    site.refus_put = CHANGEE
    r = run(o["modifier_fiche"]([{"op": "poser_saut", "avant": 8}], Tour(GREG, "t1"), slug=SLUG))
    assert r.startswith("La fiche a été modifiée entre-temps") and "Relis-la avec voir_fiche, puis refais la modification" in r
    assert s.exp.envois == [] and site.fiche.rangees["fr"] == F
    # Un refus de l'écriture ne compte pas dans le plafond : trois enregistrements passent ensuite.
    site.refus_put = None
    for i in range(3):
        run(o["modifier_fiche"]([{"op": "renommer_ligne", "ligne": 1, "libelle": f"Type {i}"}], Tour(GREG, f"t{i}"), slug=SLUG))
    assert len(s.exp.envois) == 3


def test_le_plafond_de_trois_enregistrements_par_minute(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    horloge = [1_000_000.0]
    monkeypatch.setattr(module_annonces.time, "time", lambda: horloge[0])
    for i in range(3):
        run(o["modifier_fiche"]([{"op": "renommer_ligne", "ligne": 1, "libelle": f"Type {i}"}], Tour(GREG, f"t{i}"), slug=SLUG))
        horloge[0] += 10
    avant = len(composees)
    r = run(o["modifier_fiche"]([{"op": "renommer_ligne", "ligne": 1, "libelle": "Genre"}], Tour(GREG, "t4"), slug=SLUG))
    assert r.startswith("Refusé : la fiche de cette annonce a déjà été enregistrée 3 fois dans la dernière minute")
    assert "Regroupe tous les changements en un seul appel de modifier_fiche, et réessaie dans une minute" in r
    assert len(site.ecritures()) == 3 and len(s.exp.envois) == 3 and len(composees) == avant
    # Une autre annonce n'est pas touchée par ce plafond ; une minute après le premier, l'annonce repasse.
    horloge[0] += 31
    run(o["modifier_fiche"]([{"op": "renommer_ligne", "ligne": 1, "libelle": "Genre"}], Tour(GREG, "t5"), slug=SLUG))
    assert len(site.ecritures()) == 4


def test_un_envoi_rate_apres_l_enregistrement_ne_fait_pas_refaire(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F

    async def en_panne(*a, **k):
        raise RuntimeError("Meta ne répond pas")

    s.exp.document = en_panne
    with pytest.raises(RuntimeError, match="la fiche modifiée est enregistrée, mais l'envoi a échoué .* sans refaire la modification"):
        run(o["modifier_fiche"]([{"op": "poser_saut", "avant": 8}], Tour(GREG, "t1"), slug=SLUG))
    assert len(site.ecritures()) == 1


# Un bien hors du site

TEXTE = "Une villa lumineuse ouverte sur le lac et les Alpes, avec un grand jardin."


def hors_site(tmp_path, monkeypatch, carte=None):
    o, s, composees = hors_du_site(tmp_path, monkeypatch)
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[3, 2, 4], titre="Villa à Cologny", description=TEXTE,
                       details=["Type : Villa"]))
    ancien = fiches.composer

    async def avec_carte(fiche, photos, *a, **k):
        pdf = await ancien(fiche, photos, *a, **k)
        pdf.carte = carte
        return pdf

    monkeypatch.setattr(fiches, "composer", avec_carte)
    return avec_repere(o, s, None), s, composees


def test_voir_et_modifier_la_fiche_hors_du_site(tmp_path, monkeypatch):
    carte = [{"page": 1, "genre": "couverture", "blocs": [{"genre": "couverture"}]},
             {"page": 2, "genre": "texte", "blocs": [{"genre": "description", "indice": 0}, {"genre": "detail", "indice": 0}]}]
    o, s, composees = hors_site(tmp_path, monkeypatch, carte)
    r = run(o["voir_fiche"](Tour(GREG, "t2")))
    assert r.startswith("Dernière fiche d'un bien hors du site (anonyme, français) :")
    assert f"bloc 3, paragraphe, page 2 : « {TEXTE} »" in r and "ligne 1. Type : Villa" in r
    assert "photo 1, couverture, page 1" in r and "photo 2, page 3" in r and "photo 3, page 3" in r
    envois = len(s.exp.envois)
    r = run(o["modifier_fiche"]([{"op": "couverture", "photo": 3}, {"op": "ajouter", "genre": "intertitre", "texte": "Le lieu",
                                                                     "avant": 3}], Tour(GREG, "t3")))
    fiche, photos = composees[-1]
    assert fiche["description"] == [["titre", "Le lieu"], TEXTE] and fiche["contact"] is None
    assert r.startswith("Fiche PDF modifiée et envoyée dans la conversation (villa-a-cologny.pdf, anonyme, français")
    assert "Demande-lui" not in r and "description du site" not in r
    assert len(s.exp.envois) == envois + 1
    gardee = fiche_hors_site(s, GREG)
    assert gardee["medias"] == [4, 3, 2] and gardee["fiche"]["description"] == [["titre", "Le lieu"], TEXTE]
    assert gardee["source"] is None and gardee["version"] == "anonyme"


def test_hors_du_site_le_refus_anonyme_et_les_versions(tmp_path, monkeypatch):
    carte = [{"page": 1, "genre": "couverture", "blocs": [{"genre": "couverture"}]},
             {"page": 2, "genre": "texte", "blocs": [{"genre": "description", "indice": 0}, {"genre": "description", "indice": 1}]}]
    o, s, composees = hors_site(tmp_path, monkeypatch, carte)
    avant = fiche_hors_site(s, GREG)
    with pytest.raises(fiches.FicheRefusee) as e:
        run(o["modifier_fiche"]([{"op": "ajouter", "genre": "paragraphe", "texte": "Écrivez à visite@lacbleu.ch.", "apres": 3}],
                                Tour(GREG, "t2")))
    assert e.value.raison == ("la fiche anonyme ne part pas : le paragraphe qui commence par « Écrivez à visite@lacbleu.ch. » "
                              "(page 2) contient un e-mail (« visite@lacbleu.ch »)")
    assert fiche_hors_site(s, GREG) == avant
    with pytest.raises(ValueError, match="refais-la avec fiche_pdf"):
        run(o["voir_fiche"](Tour(GREG, "t2"), version="marque"))


def test_sans_fiche_hors_du_site(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    with pytest.raises(ValueError, match="aucune fiche d'un bien hors du site"):
        run(o["voir_fiche"](Tour(GREG, "t1")))
    with pytest.raises(ValueError, match="aucune fiche d'un bien hors du site"):
        run(o["modifier_fiche"]([{"op": "couverture", "photo": 2}], Tour(GREG, "t1")))


def test_fiche_du_site_lue_d_avance(tmp_path, monkeypatch):
    """fiche_du_site avec la fiche déjà lue (modifier_fiche) : aucun appel à la gestion pour la relire."""
    o, s, site, composees = monter(tmp_path, monkeypatch)
    pdf, nom, fiche = run(fiche_du_site(s, "greg@agence.ch", SLUG, "marque", "fr", False, None, False,
                                        {"fiche": {**RECOMPOSEE, **F}, "enregistree": True}))
    assert site.fiche.appels == [] and nom == "villa-sur-le-lac.pdf" and composees[-1][1][0] == PHOTOS_SITE["b.jpg"]


# Sans prix : la carte d'une fiche sans prix garde les rangs de la fiche d'origine (étape 3, retouche du 16.12.2026)

# La carte de F sans prix : la ligne 2 des détails (un montant, disons) partie, les autres gardent leur rang d'origine.
CARTE_SANS_PRIX = [{"page": 1, "genre": "couverture", "blocs": [{"genre": "couverture"}]},
                   {"page": 2, "genre": "texte", "blocs": [{"genre": "accroche"}, {"genre": "description", "indice": 0},
                                                           {"genre": "description", "indice": 1},
                                                           {"genre": "description", "indice": 2, "element": 0},
                                                           {"genre": "description", "indice": 2, "element": 1},
                                                           {"genre": "description", "indice": 3}]},
                   {"page": 3, "genre": "texte", "blocs": [{"genre": "description", "indice": 4}, {"genre": "detail", "indice": 0},
                                                           {"genre": "detail", "indice": 2}, {"genre": "equipements"},
                                                           {"genre": "equipement", "indice": 0}, {"genre": "equipement", "indice": 1}]}]


def test_voir_fiche_sans_prix_compose_sans_prix(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch, carte=CARTE_SANS_PRIX)
    site.fiche.rangees["fr"] = F
    r = run(o["voir_fiche"](Tour(GREG, "t1"), slug=SLUG, version="marque", sans_prix=True))
    assert [(c[1], c[2], c[3]) for c in composees] == [([], "marque", True)]
    assert r.startswith(f"Fiche de l'annonce {SLUG} (à ses couleurs, sans prix, français) :")
    assert "bloc 5, liste, page 2 :" in r and "bloc 7, paragraphe, page 3" in r and "bloc 8, tableau des détails, page 3" in r
    # La ligne 2, que le service retire de la fiche sans prix (absente de la carte), est dite absente.
    assert "  ligne 2. Surface du terrain : 3’200 m² (absente de cette version)" in r and "  ligne 1. Type : Villa\n" in r


def test_le_refus_anonyme_sans_prix_cherche_la_page_sans_prix(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch, carte=CARTE_SANS_PRIX)
    site.fiche.rangees["fr"] = {**F, "details": [F["details"][0], ["Prix", "CHF 9’500’000"], ["Contact", "022 123 45 67"]]}
    with pytest.raises(fiches.FicheRefusee) as e:
        run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=SLUG, sans_prix=True))
    # La ligne Contact garde son rang d'origine (2) dans la carte sans prix : page 3.
    assert e.value.raison == ("la fiche anonyme ne part pas : la ligne « Contact » des détails (page 3) contient un téléphone "
                              "(« 022 123 45 67 »)")
    assert [(c[1], c[3]) for c in composees] == [([], True)] and s.exp.envois == []
    with pytest.raises(fiches.FicheRefusee):
        run(o["modifier_fiche"]([{"op": "poser_saut", "avant": 8}], Tour(GREG, "t2"), slug=SLUG, sans_prix=True))
    assert [(c[1], c[3]) for c in composees[1:]] == [([], True)] and site.ecritures() == []


def test_voir_fiche_hors_du_site_garde_son_sans_prix(tmp_path, monkeypatch):
    o, s, composees = hors_du_site(tmp_path, monkeypatch)
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], titre="Villa à Cologny", description=TEXTE, sans_prix=True))
    vues = []
    ancien = fiches.composer

    async def note(fiche, photos, modele, version="marque", sans_prix=False, marque=""):
        vues.append(sans_prix)
        return await ancien(fiche, photos, modele, version, sans_prix, marque)

    monkeypatch.setattr(fiches, "composer", note)
    r = run(o["voir_fiche"](Tour(GREG, "t2")))
    assert vues == [True] and r.startswith("Dernière fiche d'un bien hors du site (anonyme, sans prix, français)")


# Les corrections des relectures (16.12.2026)

import re  # noqa: E402

from packs.immobilier.annonces import marquer_source_lue  # noqa: E402


def lu(r: str) -> str:
    return re.search(r"Repère de cette version : (\S+) ", r).group(1)


def test_le_repere_de_version(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    r = run(o["voir_fiche"](Tour(GREG, "t1"), slug=SLUG))
    assert "Repère de cette version : r1 (à passer à modifier_fiche)." in r and lu(r) == "r1"
    # Greg change la fiche dans la gestion : l'ancien repère est refusé, rien n'est écrit ni envoyé.
    site.fiche.sha = "r7"
    avant = len(composees)
    refus = run(o["modifier_fiche_vrai"]([{"op": "poser_saut", "avant": 8}], "r1", Tour(GREG, "t2"), slug=SLUG))
    assert refus.startswith("Refusé : la fiche a changé depuis que tu l'as lue") and "Relis-la avec voir_fiche" in refus
    assert site.ecritures() == [] and s.exp.envois == [] and len(composees) == avant
    ok = run(o["modifier_fiche_vrai"]([{"op": "poser_saut", "avant": 8}], "r7", Tour(GREG, "t3"), slug=SLUG))
    assert "Nouveau repère : r8." in ok and len(site.ecritures()) == 1


def test_le_repere_hors_du_site(tmp_path, monkeypatch):
    o, s, composees = hors_site(tmp_path, monkeypatch)
    r = run(o["voir_fiche"](Tour(GREG, "t2")))
    gardee = fiche_hors_site(s, GREG)
    assert lu(r) == str(int(gardee["quand"] * 1000))
    assert run(o["modifier_fiche_vrai"]([{"op": "couverture", "photo": 2}], "0", Tour(GREG, "t3"))).startswith("Refusé : la fiche a changé")
    ok = run(o["modifier_fiche_vrai"]([{"op": "couverture", "photo": 2}], lu(r), Tour(GREG, "t4")))
    assert f"Nouveau repère : {str(int(fiche_hors_site(s, GREG)['quand'] * 1000))}." in ok


def test_les_reglages_du_dernier_envoi_sont_repris(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    run(o["fiche_pdf"]("marque", "fr", Tour(GREG, "t1"), slug=SLUG, sans_prix=True, photos_max=2))
    composees.clear()
    r = run(o["voir_fiche"](Tour(GREG, "t2"), slug=SLUG))
    assert [(c[2], c[3]) for c in composees] == [("marque", True)] and "(à ses couleurs, sans prix, français)" in r
    assert "photo 3, pas sur la fiche (au-delà des 2 qu'elle porte)" in r
    composees.clear()
    m = run(o["modifier_fiche"]([{"op": "poser_saut", "avant": 8}], Tour(GREG, "t3"), slug=SLUG))
    (fiche, photos, version, sans_prix), = composees
    assert (version, sans_prix, len(photos)) == ("marque", True, 2) and "avec logo et coordonnées, sans prix" in m
    # Passés, ils l'emportent, et deviennent ceux du dernier envoi.
    composees.clear()
    run(o["modifier_fiche"]([{"op": "poser_saut", "avant": 6}], Tour(GREG, "t4"), slug=SLUG, version="anonyme", sans_prix=False,
                            photos_max=1))
    assert [(c[2], c[3], len(c[1])) for c in composees] == [("anonyme", False, 1)]
    assert s.etats.lire(GREG, "fiche_reglages")[SLUG] | {"quand": 0} == {"version": "anonyme", "sans_prix": False, "photos_max": 1,
                                                                           "quand": 0}


def test_les_lignes_et_les_equipements_changes_passent_les_garde_fous(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    for op in ({"op": "renommer_ligne", "ligne": 1, "valeur": "Villa de Greg"},
               {"op": "ajouter_ligne", "libelle": "Visites", "valeur": "avec Julien"},
               {"op": "remplacer", "bloc": 9, "texte": ["Piscine", "Jardin d'Alix"]}):
        with pytest.raises(ValueError, match="jamais le nom de quelqu'un de l'équipe"):
            run(o["modifier_fiche"]([op], Tour(GREG, "t1"), slug=SLUG))
    assert composees == [] and site.ecritures() == []


def test_la_fiche_anonyme_ne_nomme_personne_de_l_agence(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = {**F, "description": [*F["description"][:3], "Visites avec Marc Aubert, sur rendez-vous.",
                                                     F["description"][4]]}
    with pytest.raises(fiches.FicheRefusee) as e:
        run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=SLUG))
    assert e.value.raison == ("la fiche anonyme ne part pas : le paragraphe qui commence par « Visites avec… » (page 3) "
                              "contient le nom de quelqu'un de l'agence (« Marc Aubert »)")
    # À ses couleurs, il part.
    run(o["fiche_pdf"]("marque", "fr", Tour(GREG, "t2"), slug=SLUG))
    assert len(s.exp.envois) == 1


def test_les_bornes_avant_de_composer(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    with pytest.raises(ValueError, match="51 opérations : 50 au plus par appel"):
        run(o["modifier_fiche"]([{"op": "renommer_ligne", "ligne": 1, "libelle": "Type"}] * 51, Tour(GREG, "t1"), slug=SLUG))
    with pytest.raises(ValueError, match=r"la fiche obtenue aurait 4\d\d .*, 400 au plus"):
        run(o["modifier_fiche"]([{"op": "ajouter", "genre": "liste", "texte": [f"Point {i}" for i in range(400)], "apres": 7}],
                                Tour(GREG, "t1"), slug=SLUG))
    assert composees == [] and site.ecritures() == [] and s.exp.envois == []
    # Compté comme la gestion : accroche, 3 paragraphes, 1 intertitre, 2 puces, 3 lignes, équipements (1 + 1 rangée), contact.
    assert fb.elements_du_flux(F) == 1 + 3 + 1 + 2 + 3 + 2 + 1
    assert fb.elements_du_flux({**F, "description": ["Le lac. Et plus.", ["saut"]]}) == 1 + 1 + 3 + 2 + 1


def test_un_saut_sous_un_intertitre_se_pose_avant_lui():
    f, _ = ops(F, {"op": "poser_saut", "avant": 5})
    assert f["description"][:3] == ["Un paragraphe.", ["saut"], ["titre", "Le jardin"]]
    f, _ = ops(F, {"op": "ajouter", "genre": "saut", "apres": 4})
    assert f["description"][1] == ["saut"]


def test_le_titre_garde_sa_forme_et_un_saut_ne_change_pas_le_texte():
    brut = {**F, "titre": "Villa  sur le lac — vue"}
    f, p = ops(brut, {"op": "poser_saut", "avant": 6})
    assert f["titre"] == brut["titre"] and fb.texte_change(brut, f, brut["photos"], p) == (False, False)
    f, _ = ops(brut, {"op": "remplacer", "bloc": 1, "texte": "Villa  sur le lac \u2014 vue"})
    assert f["titre"] == "Villa sur le lac, vue"


def test_une_fiche_hors_du_site_non_gardee_le_dit(tmp_path, monkeypatch):
    o, s, composees = hors_site(tmp_path, monkeypatch)

    def en_panne(*a, **k):
        raise RuntimeError("base muette")

    monkeypatch.setattr(module_annonces, "ranger_fiche_hors_site", en_panne)
    r = run(o["modifier_fiche"]([{"op": "couverture", "photo": 2}], Tour(GREG, "t2")))
    assert r.startswith("Fiche PDF modifiée et envoyée")
    assert "Mais elle n'a pas pu être gardée : une prochaine modification repartirait de l'ancienne" in r
    assert "refais d'abord la fiche avec fiche_pdf" in r and "Nouveau repère" not in r


def test_rien_ne_s_enregistre_dans_un_tour_ou_un_pdf_a_ete_lu(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    s.medias.noter(GREG, "document", "DOC1", "application/pdf", "plaquette.pdf")
    run(o["lire_pdf"](1, Tour(GREG, "t1")))
    r = run(o["modifier_fiche"]([{"op": "poser_saut", "avant": 8}], Tour(GREG, "t1"), slug=SLUG))
    assert r.startswith("Refusé : un PDF ou une page d'un autre site a été lu dans ce message")
    assert site.ecritures() == [] and s.exp.envois == [] and composees == []
    # Au message suivant, après son oui, la modification passe.
    run(o["modifier_fiche"]([{"op": "poser_saut", "avant": 8}], Tour(GREG, "t2"), slug=SLUG))
    assert len(site.ecritures()) == 1
    # Une page lue (lire_lien, fiche_pdf avec un lien) marque le tour de même.
    marquer_source_lue(s, GREG, Tour(GREG, "t3"))
    assert run(o["modifier_fiche"]([{"op": "poser_saut", "avant": 6}], Tour(GREG, "t3"), slug=SLUG)).startswith("Refusé : un PDF")


def test_le_plafond_par_compte_vit_dans_les_services(tmp_path, monkeypatch):
    o, s, site, composees = monter(tmp_path, monkeypatch)
    site.fiche.rangees["fr"] = F
    run(o["voir_fiche"](Tour(GREG, "t0"), slug=SLUG))
    assert s.fiches_ecrites == {}  # une lecture ne crée aucune clé
    run(o["modifier_fiche"]([{"op": "poser_saut", "avant": 8}], Tour(GREG, "t1"), slug=SLUG))
    assert set(s.fiches_ecrites) == {("annonce", SLUG), ("compte", "greg@agence.ch")}
    s.fiches_ecrites[("compte", "greg@agence.ch")] = s.fiches_ecrites[("compte", "greg@agence.ch")] * 10
    # Les outils refaits (un autre rôle, des réglages changés) gardent le compteur.
    o2 = avec_repere({f.__name__: f for f in outils(s)}, s, site)
    r = run(o2["modifier_fiche"]([{"op": "poser_saut", "avant": 6}], Tour(GREG, "t2"), slug=SLUG))
    assert r.startswith("Refusé : 10 fiches ont déjà été enregistrées dans la dernière minute") and len(site.ecritures()) == 1
