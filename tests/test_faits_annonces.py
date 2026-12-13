"""Chaque fait d'un texte sur un bien a sa source (10.12.2026) : le banc du 16.11.2026 (G10, un post Instagram avec une salle
de sport, un bar et « vendue meublée » que l'annonce ne dit pas) et une annonce réelle de décembre 2026 (une condition
rendue plus favorable qu'elle ne l'est). Le bien des essais est inventé. Sans appel au modèle : la rédaction et la
relecture sont simulées."""

import json
import re

import httpx
import pytest

from noyau import stockage
from noyau.roles import Personnes, lire_gestionnaires
from packs.immobilier import faits
from packs.immobilier.annonces import CONSIGNES, Services, outils
from packs.immobilier.gestion import Gestion
from packs.immobilier.redaction import (CONSIGNE_RELECTURE, FIN_COUPEE, CONSIGNES as CONSIGNES_REDACTION, SOURCES_MAX, TEXTE_PDF_MAX, Redactrice,
                                        lire_relecture, lire_reponse)
from test_lot7_2 import CONF, GREG, FausseRedactrice, FauxExp, FauxSite, Tour, run

PLAQUETTE = ("Description\nAttique de 4,5 pièces à Pully, 3 chambres, galetas de 7,4 m².\n"
             "Le bien est vendu grevé d'un droit d'habitation viager au profit de la venderesse : il ne sera libre qu'à son "
             "décès ou à son départ. Une banque pourrait ne financer que 50 % de la valeur, sous réserve d'expertise.\n"
             + "Détail des finitions. " * 400)  # bien plus que les 4000 caractères d'avant

ADOUCIE = "Le bien est disponible selon un arrangement avec la propriétaire actuelle."
FIDELE = ("Le bien est grevé d'un droit d'habitation viager au profit de la venderesse : il ne sera libre qu'à son décès ou à "
          "son départ, et une banque pourrait n'en financer que 50 %, sous réserve d'expertise.")
ADOUCIE_EN = "The property is available by arrangement with the current owner."
FIDELE_EN = ("The property is subject to a lifetime right of residence for the seller: it will only be free on her death or "
             "departure, and a bank could finance only 50%, subject to valuation.")


class Redactrice2(FausseRedactrice):
    """Une rédaction qui rend le texte d'un attique inventé, une plaquette lisible et une relecture qui trouve la condition
    adoucie."""

    def __init__(self, **k):
        super().__init__(**k)
        self.libres = []

    async def lire_pdf(self, pdf):
        return PLAQUETTE + getattr(self, "fin", "")

    async def rediger(self, faits_, notes, photos, texte_pdf="", sources=None):
        await super().rediger(faits_, notes, photos, texte_pdf, sources)
        return {"titre": "Attique de 4,5 pièces à Pully", "titre_en": "4.5-room penthouse in Pully",
                "accroche": "Un attique lumineux au-dessus du lac.", "accroche_en": "A bright penthouse above the lake.",
                "description": f"Un attique de 4,5 pièces à Pully.\n\n{ADOUCIE} Avec salle de sport privée.\n\n- Galetas de 7,4 m²",
                "description_en": f"A 4.5-room penthouse in Pully.\n\n{ADOUCIE_EN} With a private gym.\n\n- Storage room of 7.4 m²",
                "adresse_en": "1009 Pully", "vu_sur_photos": ["parquet en chêne"]}

    async def ecrire_libre(self, sources, usage, langue):
        self.libres.append((sources, usage, langue))
        return ("Villa contemporaine à Cologny, 5 chambres, 420 m², vue sur le lac. Salle de sport et bar. "
                "À 5 minutes des plages. #Cologny #AgenceDuLac")


def fabriquer(tmp_path, redactrice):
    url = f"sqlite:///{tmp_path}/agence.db"
    site, exp = FauxSite(), FauxExp()
    personnes = Personnes(CONF, lire_gestionnaires(json.dumps({GREG: "greg@agence.ch"})))
    medias, etats = stockage.Medias(url), stockage.Etats(url)
    s = Services(Gestion(CONF.gestion, "cle-gestion", transport=httpx.MockTransport(site)), personnes, medias, etats, exp,
                 redactrice, CONF.gestion.noms_interdits, "1234567")
    return {f.__name__: f for f in outils(s)}, site, medias, etats, redactrice


@pytest.fixture
def monde(tmp_path):
    return fabriquer(tmp_path, Redactrice2())


# Les nombres, contrôlés dans le code

def test_les_nombres_et_leurs_lectures():
    assert faits.formes("1'200'000") == faits.formes("1 200 000") == faits.formes("1’200’000") == {"1200000"}
    assert faits.formes("5,1") == faits.formes("5.10") == {"5.1"}
    assert faits.formes("120,000") >= {"120000"} and faits.formes("5,100") == {"5100", "5.1"}  # les deux lectures
    sources = "Galetas de 7,4 m², 50 % de la valeur, 3 chambres, prix CHF 3'480'000"
    textes = {"description": "Galetas de 7,4 m². CHF 3’480’000. 4 chambres. Construit en 1998.",
              "description_en": "Storage room of 7.4 m², CHF 3,480,000, 50%."}
    assert faits.nombres_sans_source(textes, sources) == ["4", "1998"]  # ni le chiffre changé ni l'année ne passent


# La relecture appliquée

def test_un_ecart_trouve_se_corrige_un_autre_se_signale():
    textes = {"description": f"Un attique à Pully.\n\n{ADOUCIE} Avec salle de sport privée.\n\n- Parquet\n- Bar",
              "description_en": f"A penthouse in Pully.\n\n{ADOUCIE_EN} With a private gym.\n\n- Parquet\n- Bar"}
    ecarts = [{"champ": "description", "probleme": "condition adoucie", "extrait": ADOUCIE, "remplacement": FIDELE},
              {"champ": "description_en", "probleme": "condition adoucie", "extrait": ADOUCIE_EN, "remplacement": FIDELE_EN},
              {"champ": "description", "probleme": "sans source", "extrait": "Avec salle de sport privée.", "remplacement": ""},
              {"champ": "description_en", "probleme": "sans source", "extrait": "With a private gym.", "remplacement": ""},
              {"champ": "description", "probleme": "sans source", "extrait": "vendu meublé", "remplacement": ""}]
    c = faits.appliquer(textes, ecarts)
    assert FIDELE in c.textes["description"] and ADOUCIE not in c.textes["description"] and "sport" not in c.textes["description"]
    assert FIDELE_EN in c.textes["description_en"] and "gym" not in c.textes["description_en"]
    assert c.reserves == [(ADOUCIE, FIDELE)] and c.retires == ["Avec salle de sport privée."]  # dit une fois, en français
    assert c.a_verifier == ["vendu meublé"]  # introuvable mot pour mot : signalé, pas deviné
    r = c.rapport()
    assert "Retiré, faute de source : « Avec salle de sport privée. »" in r and "Repris au plus près de la source" in r
    assert "Sans source, à vérifier avec lui : « vendu meublé »" in r and not re.search("[\\u2014\\u2013\\u00b7]", r)


def test_un_retrait_qui_casserait_la_forme_ou_viderait_un_champ_se_signale():
    textes = {"titre": "Villa avec bar", "description": "Une villa.\n\n- Piscine\n- Bar",
              "description_en": "A villa.\n\n- Pool\n- Bar"}
    # Le retrait en français seul enlèverait une ligne de liste d'un côté : rien n'est corrigé, tout est signalé.
    c = faits.appliquer(textes, [{"champ": "description", "probleme": "sans source", "extrait": "- Bar", "remplacement": ""}])
    assert c.textes == textes and c.a_verifier == ["- Bar"] and not c.retires
    # Un titre entier ne se vide pas
    c = faits.appliquer(textes, [{"champ": "titre", "probleme": "sans source", "extrait": "Villa avec bar", "remplacement": ""}])
    assert c.textes["titre"] == "Villa avec bar" and c.a_verifier == ["Villa avec bar"]


def test_une_relecture_en_panne_ne_bloque_rien_mais_se_dit():
    class EnPanne:
        async def relire(self, textes, sources):
            raise ValueError("relecture illisible")

    c = run(faits.controler(EnPanne(), {"description": "Cinq chambres, 600 m²."}, "chambres : 5", ["vue sur le lac"]))
    assert not c.relu and c.textes["description"] == "Cinq chambres, 600 m²."
    r = c.rapport()
    assert r.startswith("La relecture des faits n'a pas pu se faire") and "« 600 »" in r
    assert "Vu seulement sur les photos, à confirmer avec lui : vue sur le lac" in r
    assert run(faits.controler(FausseRedactrice(), {"description": "Cinq chambres."}, "chambres : 5")).rapport() == ""


def test_la_reponse_de_la_relecture():
    assert lire_relecture('```json\n{"ecarts": []}\n```', {"description"}) == []
    e = lire_relecture(json.dumps({"ecarts": [{"champ": "description", "probleme": "Sans source", "extrait": "Un bar."},
                                              {"champ": "inconnu", "extrait": "x"}, {"champ": "titre", "extrait": ""}]}), {"description", "titre"})
    assert e == [{"champ": "description", "probleme": "sans source", "extrait": "Un bar.", "remplacement": ""}]
    with pytest.raises(ValueError, match="illisible"):  # jamais lue comme « rien à redire »
        lire_relecture("Tout est sourcé.", {"description"})
    complet = {k: "x" for k in ("titre", "titre_en", "accroche", "accroche_en", "description", "description_en")}
    assert lire_reponse(json.dumps(complet))["vu_sur_photos"] == []
    assert lire_reponse(json.dumps({**complet, "vu_sur_photos": ["piscine", ""]}))["vu_sur_photos"] == ["piscine"]


# La rédaction et la relecture, contre un faux client du modèle

class Client:
    def __init__(self, reponse):
        self.messages, self.recus, self.reponse = self, [], reponse

    async def create(self, **k):
        self.recus.append(k)
        return type("R", (), {"content": [type("B", (), {"text": self.reponse})()], "stop_reason": "end_turn"})()


def test_les_notes_et_la_plaquette_passent_en_entier():
    complet = json.dumps({k: "x" for k in ("titre", "titre_en", "accroche", "accroche_en", "description", "description_en")})
    c = Client(complet)
    notes = "Le courtier dit : " + "très lumineux. " * 400 + "FIN DES NOTES"
    run(Redactrice("cle", "Agence", client=c).rediger({"commune": "Genève"}, notes, [], texte_pdf=PLAQUETTE))
    envoye = c.recus[0]["messages"][0]["content"][-1]["text"]
    assert len(notes) > 4000 and "FIN DES NOTES" in envoye and PLAQUETTE.strip() in envoye
    assert "toutes ses réserves" in c.recus[0]["system"] and "jamais adoucie" in CONSIGNES_REDACTION
    with pytest.raises(ValueError, match="sans rien couper"):  # au-delà, une erreur dite, jamais une coupe muette
        run(Redactrice("cle", "Agence", client=c).rediger({}, "x" * (SOURCES_MAX + 1), []))
    with pytest.raises(ValueError, match="sans rien couper"):  # le texte d'un PDF non plus
        run(Redactrice("cle", "Agence", client=c).rediger({}, "", [], texte_pdf="x" * (TEXTE_PDF_MAX + 1)))
    assert len(c.recus) == 1


def test_la_relecture_par_un_second_appel():
    c = Client(json.dumps({"ecarts": [{"champ": "description", "probleme": "condition adoucie", "extrait": ADOUCIE, "remplacement": FIDELE}]}))
    r = Redactrice("cle", "Agence", client=c, modele_relecture="modele-de-relecture")
    ecarts = run(r.relire({"description": ADOUCIE, "titre": ""}, "## Texte du PDF reçu\n" + PLAQUETTE))
    assert ecarts[0]["remplacement"] == FIDELE
    k = c.recus[0]
    assert k["model"] == "modele-de-relecture" and k["system"] == CONSIGNE_RELECTURE and "images" not in json.dumps(k["messages"])
    assert "## titre" not in k["messages"][0]["content"]  # un champ vide ne se relit pas
    assert Redactrice("cle", "Agence").modele_relecture == "claude-sonnet-5-5"  # le modèle de la rédaction, par défaut


# Dans les outils

def test_g16_la_plaquette_est_une_source_et_la_condition_garde_ses_reserves(monde):
    o, site, medias, etats, redactrice = monde
    redactrice.ecarts = [{"champ": "description", "probleme": "condition adoucie", "extrait": ADOUCIE, "remplacement": FIDELE},
                         {"champ": "description_en", "probleme": "condition adoucie", "extrait": ADOUCIE_EN, "remplacement": FIDELE_EN},
                         {"champ": "description", "probleme": "sans source", "extrait": "Avec salle de sport privée.", "remplacement": ""},
                         {"champ": "description_en", "probleme": "sans source", "extrait": "With a private gym.", "remplacement": ""}]
    medias.noter(GREG, "image", "IMG1", "image/jpeg")
    medias.noter(GREG, "document", "DOC1", "application/pdf", "attique.pdf")
    b = run(o["preparer_annonce"](Tour(GREG, "t1"), commune="Genève", categorie="Attique", transaction="vente",
                                  adresse="1009 Pully", quartier="Pully", prix={"montant": 3480000, "devise": "CHF"}, pieces=4, medias=[1], pdf=2,
                                  notes="Attique de Pully, droit d'habitation viager."))
    assert redactrice.textes_pdf[-1] == PLAQUETTE  # entière, pas recopiée dans les notes
    textes, sources = redactrice.relectures[-1]
    assert set(textes) == {"titre", "titre_en", "accroche", "accroche_en", "description", "description_en"}
    assert "sous réserve" in sources and "droit d'habitation viager" in sources and "3480000" in sources and "- parquet en chêne" in sources
    assert "Repris au plus près de la source" in b and "Retiré, faute de source : « Avec salle de sport privée. »" in b
    assert "parquet en chêne" in b  # vu seulement sur les photos : à confirmer
    assert "sa fin n'a pas été lue" not in b
    assert b.index("La relecture des faits") < b.index("creer_annonce seulement à son oui")
    run(o["creer_annonce"](Tour(GREG, "t2")))
    envoi = site.annonces["genève-nouvelle"]["envoi"]
    texte = json.dumps(envoi, ensure_ascii=False)
    assert FIDELE in texte and FIDELE_EN in texte and ADOUCIE not in texte and "sport" not in texte and "gym" not in texte
    assert "controle" not in envoi


def test_une_plaquette_coupee_se_dit_avec_le_brouillon(monde):
    o, _, medias, _, redactrice = monde
    redactrice.fin = FIN_COUPEE
    medias.noter(GREG, "image", "IMG1", "image/jpeg")
    medias.noter(GREG, "document", "DOC1", "application/pdf", "attique.pdf")
    b = run(o["preparer_annonce"](Tour(GREG, "t1"), commune="Genève", categorie="Attique", transaction="vente", adresse="1009 Pully",
                                  quartier="Pully", prix={"montant": 3480000, "devise": "CHF"}, medias=[1], pdf=2))
    assert "La plaquette est longue, sa fin n'a pas été lue : vérifie les conditions avec lui." in b


def test_un_texte_dicte_ne_se_relit_pas_et_une_correction_garde_les_autres_constats(monde):
    o, _, medias, etats, redactrice = monde
    medias.noter(GREG, "image", "IMG1", "image/jpeg")
    run(o["preparer_annonce"](Tour(GREG, "t1"), commune="Cologny", categorie="Villa", transaction="vente", adresse="1223 Cologny",
                              prix={"montant": 9500000, "devise": "CHF"}, medias=[1], notes="vue sur le lac"))
    avant = faits.Controle.relire_garde(etats.lire(GREG, "brouillon")["champs"]["controle"]).rapport()
    assert "« 4,5 »" in avant and "« 7,4 »" in avant  # le titre et la description, sans source
    # La description dictée mot pour mot est sa propre source : seule sa traduction se relit.
    b = run(o["preparer_annonce"](Tour(GREG, "t2"), notes="Mets comme description : Une villa face au lac.\n\n- Piscine",
                                  description="Une villa face au lac.\n\n- Piscine", description_en="A villa facing the lake.\n\n- Pool"))
    textes, sources = redactrice.relectures[-1]
    assert len(redactrice.relectures) == 2 and set(textes) == {"description_en"} and "Une villa face au lac." in sources
    # Le constat du titre, que rien n'a touché, reste ; celui de l'ancienne description s'en va.
    assert "« 4,5 »" in b and "7,4" not in b


def test_des_textes_ecrits_sans_la_redaction_se_controlent(tmp_path):
    textes = {"titre": "Villa de 12 chambres à Cologny", "titre_en": "12-bedroom villa in Cologny", "accroche": "Face au lac.",
              "accroche_en": "Facing the lake.", "description": "Une villa face au lac.", "description_en": "A villa facing the lake."}
    o, _, medias, _, _ = fabriquer(tmp_path, None)
    medias.noter(GREG, "image", "IMG1", "image/jpeg")
    b = run(o["preparer_annonce"](Tour(GREG, "t1"), commune="Cologny", categorie="Villa", transaction="vente", adresse="1223 Cologny",
                                  prix={"montant": 9500000, "devise": "CHF"}, medias=[1], notes="vue sur le lac", **textes))
    assert "La relecture des faits n'a pas pu se faire" in b and "« 12 »" in b  # sans relecture : les nombres, toujours
    # Avec une rédactrice (après un échec de la rédaction, le modèle les écrit lui-même) : relus.
    (tmp_path / "b").mkdir()
    o, _, medias, _, redactrice = fabriquer(tmp_path / "b", Redactrice2())
    medias.noter(GREG, "image", "IMG1", "image/jpeg")
    run(o["preparer_annonce"](Tour(GREG, "t1"), commune="Cologny", categorie="Villa", transaction="vente", adresse="1223 Cologny",
                              prix={"montant": 9500000, "devise": "CHF"}, medias=[1], notes="vue sur le lac", **textes))
    assert redactrice.appels == [] and set(redactrice.relectures[-1][0]) == set(textes)


def test_une_description_passee_a_fiche_pdf_se_relit_en_anglais(tmp_path, monkeypatch):
    from test_fiche_pdf_10_12 import Lectrice, monter

    lectrice = Lectrice()
    lectrice.ecarts = [{"champ": "description_en", "probleme": "sans source", "extrait": " and a private cinema", "remplacement": ""}]
    o, _, _, composees, _ = monter(tmp_path, monkeypatch, lectrice)
    r = run(o["fiche_pdf"]("anonyme", "en", Tour(GREG, "t1"), medias=[2], titre="Lakeside villa in Cologny",
                           description="A villa with 12 bedrooms and a private cinema."))
    textes, _ = lectrice.relectures[-1]
    assert set(textes) == {"titre_en", "description_en"}  # le nom dit la langue : la relecture corrige en anglais
    assert "cinema" not in json.dumps(composees[-1], ensure_ascii=False)
    assert "Retiré, faute de source : « and a private cinema »" in r and "« 12 »" in r


def test_reecrire_part_de_l_annonce_en_ligne(monde):
    o, _, _, _, redactrice = monde
    r = run(o["reecrire_annonce"]("cologny-villa-lac", Tour(GREG, "t1"), notes="mettre la vue en avant"))
    en_ligne = redactrice.sources[-1]["L'annonce en ligne"]
    assert "Une villa." in en_ligne and "- Piscine" in en_ligne and "420 m²" in en_ligne and "5 chambres" in en_ligne
    assert "La relecture des faits" in r and r.index("La relecture des faits") < r.index("confirmer_action seulement")


def test_g10_un_texte_pour_instagram_ne_dit_que_l_annonce(monde):
    o, _, _, _, redactrice = monde
    redactrice.ecarts = [{"champ": "texte", "probleme": "sans source", "extrait": "Salle de sport et bar.", "remplacement": ""},
                         {"champ": "texte", "probleme": "sans source", "extrait": "À 5 minutes des plages.", "remplacement": ""},
                         {"champ": "texte", "probleme": "sans source", "extrait": "#AgenceDuLac", "remplacement": ""}]
    r = run(o["texte_bien"]("post Instagram", Tour(GREG, "t1"), slug="cologny-villa-lac", demande="court, avec des hashtags"))
    sources, usage, langue = redactrice.libres[0]
    assert "L'annonce du bien" in sources and "420 m²" in sources and "court, avec des hashtags" in sources and usage == "post Instagram"
    texte = r.split("\n\n")[1]
    assert "Salle de sport" not in texte and "minutes" not in texte and "#AgenceDuLac" not in texte and "#Cologny" in texte
    assert "Retiré, faute de source : « Salle de sport et bar. » ; « À 5 minutes des plages. » ; « #AgenceDuLac »" in r
    # Le contrôle des nombres seul ne l'aurait pas vu (5 chambres justifie un 5) : c'est le travail de la relecture.
    assert "Sans source" not in r
    with pytest.raises(ValueError, match="sans annonce"):
        run(o["texte_bien"]("post Instagram", Tour(GREG, "t2")))
    assert "texte_bien" in CONSIGNES and "garde toutes ses réserves" in CONSIGNES


def test_une_correction_seulement_en_francais_se_signale_pour_l_anglais():
    from packs.immobilier import faits

    textes = {"description": "Un bel appartement. Une salle de sport privée.", "description_en": "A fine flat. A private gym."}
    c = faits.appliquer(textes, [{"champ": "description", "probleme": "sans source", "extrait": "Une salle de sport privée.", "remplacement": ""}])
    assert "sport" not in c.textes["description"] and c.textes["description_en"] == textes["description_en"]
    assert any("description_en" in x and "salle de sport" in x for x in c.a_verifier)


# Les défauts relevés à la relecture de la PR

def test_un_sans_source_avec_remplacement_devient_ou_se_signale():
    textes = {"description": "Une villa avec cinq salles de sport privées."}
    c = faits.appliquer(textes, [{"champ": "description", "probleme": "sans source", "extrait": "avec cinq salles de sport privées",
                                  "remplacement": "avec salles privées"}])
    assert c.textes["description"] == "Une villa avec salles privées." and c.retires == []
    assert "Allégé, faute de source : « avec cinq salles de sport privées » devient « avec salles privées »" in c.rapport()
    # Un remplacement qui ajoute un mot n'est pas un retrait : rien n'est deviné, c'est signalé.
    c = faits.appliquer(textes, [{"champ": "description", "probleme": "sans source", "extrait": "cinq salles de sport",
                                  "remplacement": "dix salles de sport"}])
    assert c.textes["description"] == textes["description"] and c.a_verifier == ["cinq salles de sport"]


def test_l_alerte_sur_l_anglais_se_decide_par_extrait():
    textes = {"description": "Belle villa. Une salle de sport.", "description_en": "Nice villa. A gym. Near the beach."}
    c = faits.appliquer(textes, [{"champ": "description", "probleme": "sans source", "extrait": "Une salle de sport.", "remplacement": ""},
                                 {"champ": "description_en", "probleme": "sans source", "extrait": "Near the beach.", "remplacement": ""}])
    assert c.textes["description_en"] == "Nice villa. A gym."
    assert any("description_en" in x and "Une salle de sport." in x for x in c.a_verifier)
    # La même phrase corrigée dans les deux langues : rien à dire.
    c = faits.appliquer(textes, [{"champ": "description", "probleme": "sans source", "extrait": "Une salle de sport.", "remplacement": ""},
                                 {"champ": "description_en", "probleme": "sans source", "extrait": "A gym.", "remplacement": ""}])
    assert c.a_verifier == []


def test_un_nombre_se_compare_en_nombre_pas_en_sous_chaine():
    class Relit:
        async def relire(self, textes, sources):
            return [{"champ": "description", "probleme": "sans source", "extrait": "Rénovée en 2023.", "remplacement": ""}]

    c = run(faits.controler(Relit(), {"description": "Une villa de 3 chambres. Rénovée en 2023."}, "une villa"))
    assert c.textes["description"] == "Une villa de 3 chambres." and "3" in c.a_verifier


def test_les_problemes_se_normalisent_et_un_extrait_ne_se_dit_qu_une_fois():
    textes = {"description": f"Un attique. {ADOUCIE}"}
    e = {"champ": "description", "probleme": "Condition adoucie.", "extrait": ADOUCIE, "remplacement": FIDELE}
    assert faits.appliquer(textes, [e]).reserves == [(ADOUCIE, FIDELE)]
    assert faits.appliquer(textes, [{**e, "probleme": "fait deforme"}]).reserves == [(ADOUCIE, FIDELE)]
    c = faits.appliquer(textes, [{"champ": "description", "probleme": "sans source", "extrait": "vendu meublé"}] * 2)
    assert c.rapport().count("vendu meublé") == 1


def test_sans_relecture_rien_ne_passe_pour_relu():
    c = run(faits.controler(object(), {"description": "Cinq chambres."}, "chambres : 5"))
    assert not c.relu and c.rapport().startswith("La relecture des faits n'a pas pu se faire")


def test_les_petits_defauts():
    from packs.immobilier.annonces import DESCRIPTION_MONTREE, description_montree, texte_annonce

    assert "Description" not in texte_annonce({"titre": "Villa", "description": []})
    assert "Description :\nUne villa." in texte_annonce({"titre": "Villa", "description": ["Une villa."]})
    longue = "Une villa. " * 400
    montree = description_montree(longue)
    assert len(montree) < len(longue) and f"{len(longue.strip()) - DESCRIPTION_MONTREE} caractères" in montree


def test_texte_bien_passe_par_la_garde(monde):
    o, _, _, _, redactrice = monde

    async def ecrire_libre(sources, usage, langue):
        return "Villa à Cologny, présentée par Greg."

    redactrice.ecrire_libre = ecrire_libre
    with pytest.raises(ValueError, match="Le texte nomme"):
        run(o["texte_bien"]("post Instagram", Tour(GREG, "t1"), slug="cologny-villa-lac"))


def test_un_retrait_dans_la_seule_version_anglaise_ne_casse_pas_sa_forme():
    """La description française dictée ne se relit pas ; l'anglaise, écrite par le modèle, si. Un retrait qui y ôterait un
    paragraphe la rendrait d'une autre forme que la française : rien n'est corrigé, tout est signalé."""
    fr = "Un attique lumineux.\n\nUne terrasse au sud.\n\nUn galetas complète le bien."
    en = "A bright penthouse.\n\nA gym on the ground floor.\n\nA storage attic completes the property."
    c = faits.appliquer({"description_en": en}, [{"champ": "description_en", "probleme": "sans source",
                                                  "extrait": "A gym on the ground floor.", "remplacement": ""}],
                        fixes={"description": fr})
    assert c.textes["description_en"] == en
    assert c.a_verifier == ["A gym on the ground floor."]
    # Sans la française, le même retrait s'applique (une fiche d'une seule langue).
    assert "gym" not in faits.appliquer({"description_en": en}, [{"champ": "description_en", "probleme": "sans source",
                                                                  "extrait": "A gym on the ground floor.", "remplacement": ""}]).textes["description_en"]


def test_deux_nombres_separes_par_une_espace_ne_font_pas_une_fausse_alerte():
    sources = "3 chambres, 200 m² habitables, terrain 2100 m²"
    assert faits.nombres_sans_source({"d": "Ses 3 200 m² habitables"}, sources) == []
    assert faits.nombres_sans_source({"d": "Un terrain de 2 100 m²"}, sources) == []
    assert faits.nombres_sans_source({"d": "Un prix de 3 200 000"}, sources) == ["3 200 000"]


def test_un_chiffre_corrige_sans_reecrire_les_textes_se_signale(monde):
    o, _, medias, _, _ = monde
    medias.noter(GREG, "image", "IMG1", "image/jpeg")
    textes = {"titre": "Attique de 165 m² à Pully", "titre_en": "165 m² penthouse in Pully", "accroche": "Un attique lumineux.",
              "accroche_en": "A bright penthouse.", "description": "Un attique de 165 m².", "description_en": "A 165 m² penthouse."}
    run(o["preparer_annonce"](Tour(GREG, "t1"), commune="Genève", categorie="Attique", transaction="vente", adresse="1009 Pully",
                              quartier="Pully", prix={"montant": 3480000, "devise": "CHF"}, surface=165, medias=[1],
                              notes="Dicté : " + " ".join(textes.values()), **textes))
    b = run(o["preparer_annonce"](Tour(GREG, "t2"), surface=175))
    assert "titre dit encore 165 pour la surface, corrigé en 175" in b and "description_en dit encore 165" in b
    assert "accroche dit encore" not in b
