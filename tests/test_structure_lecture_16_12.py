"""La structure gardée à la source (16.12.2026, étape 4, point 1) : la lecture d'une plaquette et celle d'une page web
rendent les intertitres en « ## » et les listes en « - », mot pour mot. Une annonce créée depuis une plaquette avait
29 paragraphes, une ligne de la plaquette par paragraphe, ses 12 lignes de prestations comprises. Données inventées."""

from __future__ import annotations

import json
import re

from packs.immobilier import garde, lien
from packs.immobilier.redaction import CONSIGNE_PDF, decouper_transcription

URL = "https://exemple.test/annonce/1"


def mots(texte: str) -> list[str]:
    """Les mots d'un texte, sans les marques de forme (« ## », « - », puces, numéros de liste)."""
    sortie = []
    for ligne in str(texte).splitlines():
        ligne = re.sub(r"^\s*(?:#{1,6}|[-*•+–]|\d{1,3}[.)])\s+", "", ligne)
        sortie += ligne.replace("<br>", " ").split()
    return sortie


# La plaquette


def test_la_consigne_demande_la_forme_de_la_plaquette():
    assert "mot pour mot, paragraphe par paragraphe" in CONSIGNE_PDF  # l'ancienne demande reste
    assert "« ## »" in CONSIGNE_PDF and "commençant par « - »" in CONSIGNE_PDF
    assert "sur une seule ligne, même si la mise en page le coupe" in CONSIGNE_PDF
    assert "sans changer un mot" in CONSIGNE_PDF
    assert "jamais d'ordre" in CONSIGNE_PDF
    assert "—" not in CONSIGNE_PDF and "–" not in CONSIGNE_PDF and "·" not in CONSIGNE_PDF


PRESTATIONS = ["Piscine chauffée", "Sauna", "Hammam", "Cave à vin", "Garage double", "Buanderie", "Domotique",
               "Alarme", "Stores électriques", "Chauffage au sol", "Climatisation", "Ascenseur privatif"]

TRANSCRIPTION = (
    "Description\n"
    "Une villa contemporaine posée sur une parcelle arborée, au calme d'un chemin privé.\n\n"
    "## Les espaces de vie\n\n"
    "Le séjour traversant s'ouvre sur la terrasse et le jardin.\n\n"
    "## Prestations\n\n" + "\n".join(f"- {p}" for p in PRESTATIONS) + "\n\n"
    "Faits\n"
    "Type de bien : Villa\n"
    "Chambres : 5\n\n"
    "Photos\n"
    "14 pages montrent le bien."
)


def test_la_transcription_garde_intertitres_et_liste_jusqu_aux_blocs():
    d = decouper_transcription(TRANSCRIPTION)
    b = garde.blocs(d["description"])
    assert b == [
        "Une villa contemporaine posée sur une parcelle arborée, au calme d'un chemin privé.",
        ["titre", "Les espaces de vie"],
        "Le séjour traversant s'ouvre sur la terrasse et le jardin.",
        ["titre", "Prestations"],
        ["liste", PRESTATIONS],
    ]
    # Douze prestations, un seul bloc : plus douze paragraphes.
    assert len(b) == 5
    assert d["faits"] == [["Type de bien", "Villa"], ["Chambres", "5"]]


def test_un_intertitre_photos_de_la_plaquette_reste_dans_la_description():
    texte = ("Description\nUn attique lumineux.\n\n## Photos\n\nLes vues portent sur le lac.\n\n"
             "Faits\nPièces : 4\n\nPhotos\n6 pages.")
    d = decouper_transcription(texte)
    assert garde.blocs(d["description"]) == ["Un attique lumineux.", ["titre", "Photos"], "Les vues portent sur le lac."]
    assert d["faits"] == [["Pièces", "4"]]


# La page web, lue directement


def page(corps: str, ld: dict | None = None) -> str:
    tete = f'<script type="application/ld+json">{json.dumps(ld)}</script>' if ld else ""
    return f"<html><head>{tete}</head><body>{corps}</body></html>"


def test_html_une_liste_faite_de_br_et_de_puces():
    html = page("<h2>Description</h2><p>Une maison claire au bord du lac, sur deux niveaux.</p>"
                "<p>Les prestations :<br>• Piscine<br>• Sauna<br>• Garage double</p>"
                "<p>Un jardin clos entoure la maison.</p><h2>Contact</h2>")
    d = lien.lire_html(html, URL).description
    assert garde.blocs(d) == ["Une maison claire au bord du lac, sur deux niveaux.", "Les prestations :",
                              ["liste", ["Piscine", "Sauna", "Garage double"]], "Un jardin clos entoure la maison."]


def test_html_des_elements_de_liste_qui_portent_un_paragraphe():
    html = page("<h2>Description</h2><p>Un appartement traversant.</p>"
                "<ul><li><p>Cave</p></li><li><p>Parking intérieur</p></li></ul><h2>Contact</h2>")
    d = lien.lire_html(html, URL).description
    assert garde.blocs(d) == ["Un appartement traversant.", ["liste", ["Cave", "Parking intérieur"]]]


def test_html_un_paragraphe_coupe_par_des_br_sans_puce_reste_un_paragraphe():
    html = page("<h2>Description</h2><p>Une maison de village<br>rénovée avec soin<br>en 2019.</p><h2>Contact</h2>")
    assert lien.lire_html(html, URL).description == "Une maison de village rénovée avec soin en 2019."


def test_html_un_onglet_en_liste_ne_devient_pas_une_liste():
    # Des onglets faits d'un <ul> : la description y est dans un <div>, ses paragraphes restent des paragraphes.
    html = page("<ul><li><div><h2>Description</h2><div><p>Premier paragraphe du bien, assez long.</p>"
                "<p>Second paragraphe du bien.</p></div></div></li></ul>")
    d = lien.lire_html(html, URL).description
    assert garde.blocs(d) == ["Premier paragraphe du bien, assez long.", "Second paragraphe du bien."]


def test_html_un_tiret_colle_n_est_pas_une_puce():
    html = page("<h2>Description</h2><p>Prix revu :<br>-20 % depuis le printemps.</p><h2>Contact</h2>")
    assert lien.lire_html(html, URL).description == "Prix revu : -20 % depuis le printemps."


def test_html_le_gras_passe_avant_les_puces_et_une_puce_seule_reste_du_texte():
    blocs = lien._Blocs(URL)
    blocs.feed("<p><strong>1. Le séjour</strong></p><p>Texte.</p><p>* Prix indicatif</p>")
    blocs.close()
    assert blocs.blocs == [("b", 0, "1. Le séjour"), ("p", 0, "Texte."), ("p", 0, "* Prix indicatif")]
    html = page("<h2>Description</h2><p>Une villa calme.</p><p>Un séjour<br>* sur demande<br>ouvert.</p>"
                "<p><strong>3. Contact</strong></p><h2>Plans</h2>")
    # L'intertitre de fin, en gras et numéroté, est coupé comme avant ; la ligne au renvoi reste dans son paragraphe.
    assert lien.lire_html(html, URL).description == "Une villa calme.\n\nUn séjour * sur demande ouvert."


# La page web, rendue en markdown par la recherche


def test_markdown_une_liste_numerotee_et_d_autres_puces():
    md = ("## Description\n\nUne maison claire.\n\n### Le jardin\n\nPrestations incluses :\n1. Piscine\n2) Sauna\n"
          "+ Cave\n– Buanderie\n\n**Les extérieurs**\n\nUne terrasse plein sud.\n\n## Contact\n")
    d = lien.lire_markdown(md, "Maison", URL).description
    assert garde.blocs(d) == ["Une maison claire.", ["titre", "Le jardin"], "Prestations incluses :",
                              ["liste", ["Piscine", "Sauna", "Cave", "Buanderie"]], ["titre", "Les extérieurs"],
                              "Une terrasse plein sud."]
    assert mots(d) == mots(md.split("## Contact")[0].replace("## Description", "").replace("**", ""))


def test_markdown_le_gras_en_tete_de_ligne_n_est_pas_une_puce():
    md = "## Description\n\n**Calme** et lumière dans un écrin de verdure, au bout d'un chemin.\n\n## Contact\n"
    assert lien.lire_markdown(md, "Maison", URL).description == "Calme et lumière dans un écrin de verdure, au bout d'un chemin."


# La description des données structurées


BIEN = {"@context": "https://schema.org", "@type": "House", "name": "Villa d'essai au bord de l'eau"}


def test_json_ld_en_texte_garde_paragraphes_et_liste():
    texte = ("Une villa d'architecte au bord de l'eau, sur une parcelle de belle taille, au calme absolu.\n\n"
             "Elle offre :\n- un séjour double\n- quatre chambres\n- une piscine\n\n"
             "Le jardin\nest arboré et clos.")
    d = lien.lire_html(page("", {**BIEN, "description": texte}), URL).description
    assert garde.blocs(d) == ["Une villa d'architecte au bord de l'eau, sur une parcelle de belle taille, au calme absolu.",
                              "Elle offre :", ["liste", ["un séjour double", "quatre chambres", "une piscine"]],
                              "Le jardin est arboré et clos."]
    assert mots(d) == mots(texte)


def test_json_ld_en_html_se_lit_comme_une_page():
    texte = ("<p>Une villa d'architecte au bord de l'eau, sur une parcelle de belle taille, au calme absolu.</p>"
             "<h3>Les prestations</h3><ul><li>Piscine</li><li>Sauna</li></ul><p>Libre &agrave; la vente.</p>")
    d = lien.lire_html(page("", {**BIEN, "description": texte}), URL).description
    assert garde.blocs(d) == ["Une villa d'architecte au bord de l'eau, sur une parcelle de belle taille, au calme absolu.",
                              ["titre", "Les prestations"], ["liste", ["Piscine", "Sauna"]], "Libre à la vente."]
    assert "<" not in d


def test_json_ld_deux_listes_separees_par_une_ligne_vide_restent_deux():
    texte = ("Une maison familiale à rénover, sur un terrain plat, proche des écoles et des commerces.\n\n"
             "- cave\n- grenier\n\n- garage\n- abri de jardin")
    d = lien.lire_html(page("", {**BIEN, "description": texte}), URL).description
    assert garde.blocs(d)[1:] == [["liste", ["cave", "grenier"]], ["liste", ["garage", "abri de jardin"]]]


def test_json_ld_d_une_seule_ligne_reste_tel_quel():
    texte = "Une maison familiale à rénover, sur un terrain plat, proche des écoles et des commerces du village."
    assert lien.description_ld(texte) == texte
    assert lien.description_ld(None) == "" and lien.description_ld(["x"]) == ""


# La traduction garde la forme de la transcription


SOURCE_EN = ("A contemporary villa on a wooded plot, at the end of a private lane.\n\n"
             "## Living spaces\n\n"
             "The living room opens onto the terrace and the garden.\n\n"
             "## Amenities\n\n- Heated pool\n- Sauna\n- Double garage")


def test_la_consigne_de_traduction_demande_la_meme_forme():
    from packs.immobilier.redaction import CONSIGNE_TRADUCTION
    c = CONSIGNE_TRADUCTION.format(langue="français")
    assert "« ## »" in c and "commençant par « - »" in c
    assert "—" not in c and "–" not in c and "·" not in c


def test_une_traduction_de_meme_forme_part():
    from packs.immobilier.redaction import controler_traduction
    fr = ("Une villa contemporaine sur une parcelle arborée, au bout d'un chemin privé.\n\n"
          "## Les espaces de vie\n\n"
          "Le séjour s'ouvre sur la terrasse et le jardin.\n\n"
          "## Prestations\n\n- Piscine chauffée\n- Sauna\n- Garage double")
    assert controler_traduction(SOURCE_EN, fr) == []


def test_une_traduction_qui_perd_un_intertitre_ne_part_pas():
    # Même nombre de lignes, mêmes nombres, même longueur : seul « ## » manque devant « Les espaces de vie ».
    from packs.immobilier.redaction import controler_traduction
    fr = ("Une villa contemporaine sur une parcelle arborée, au bout d'un chemin privé.\n\n"
          "Les espaces de vie\n\n"
          "Le séjour s'ouvre sur la terrasse et le jardin.\n\n"
          "## Prestations\n\n- Piscine chauffée\n- Sauna\n- Garage double")
    assert controler_traduction(SOURCE_EN, fr) == ["intertitres ou listes autres que ceux du texte"]


def test_une_liste_rendue_en_paragraphes_ne_part_pas():
    from packs.immobilier.redaction import controler_traduction
    fr = ("Une villa contemporaine sur une parcelle arborée, au bout d'un chemin privé.\n\n"
          "## Les espaces de vie\n\n"
          "Le séjour s'ouvre sur la terrasse et le jardin.\n\n"
          "## Prestations\n\nPiscine chauffée\n\nSauna\n\nGarage double")
    assert any(e == "intertitres ou listes autres que ceux du texte" for e in controler_traduction(SOURCE_EN, fr))


def test_une_liste_coupee_en_deux_ne_part_pas():
    from packs.immobilier.redaction import controler_traduction
    fr = ("Une villa contemporaine sur une parcelle arborée, au bout d'un chemin privé.\n\n"
          "## Les espaces de vie\n\n"
          "Le séjour s'ouvre sur la terrasse et le jardin.\n\n"
          "## Prestations\n\n- Piscine chauffée\n- Sauna\n\n- Garage double")
    assert any(e == "intertitres ou listes autres que ceux du texte" for e in controler_traduction(SOURCE_EN, fr))


def test_des_paragraphes_separes_autrement_gardent_la_meme_forme():
    # Une transcription d'avant le 16.12.2026 sépare parfois ses paragraphes d'un seul retour à la ligne ; rendus
    # séparés par une ligne vide, ce sont les mêmes paragraphes (le compte des lignes les vérifie déjà).
    from packs.immobilier.redaction import controler_traduction
    assert controler_traduction("Villa de 5 pièces.\nSalon lumineux.\n\n- Cave\n- Garage",
                                "5-room villa.\n\nBright living room.\n\n- Cellar\n- Garage") == []
