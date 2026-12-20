"""garde.blocs reconnaît les puces courantes (•, –, *, 1.) en plus de « - » (plan fiche PDF libre, étape 4, point 2)."""

from packs.immobilier import garde


def test_les_puces_courantes_font_une_liste():
    for puce in ("•", "–", "*"):
        assert garde.blocs(f"{puce} Piscine chauffée\n{puce} Jardin arboré") == [["liste", ["Piscine chauffée", "Jardin arboré"]]]
    assert garde.blocs("•Piscine\n•Jardin") == [["liste", ["Piscine", "Jardin"]]]


def test_des_puces_melees_font_une_seule_liste():
    assert garde.blocs("- Piscine\n• Jardin\n– Garage\n* Cave") == [["liste", ["Piscine", "Jardin", "Garage", "Cave"]]]


def test_une_liste_numerotee_perd_ses_numeros_et_garde_son_ordre():
    assert garde.blocs("1. Salon\n2. Cuisine\n3. Terrasse") == [["liste", ["Salon", "Cuisine", "Terrasse"]]]


def test_le_tiret_garde_sa_conduite():
    assert garde.blocs("- Piscine") == [["liste", ["Piscine"]]]
    assert garde.blocs("-Piscine\n- Jardin") == [["liste", ["Piscine", "Jardin"]]]


def test_les_debuts_de_phrase_ordinaires_restent_des_paragraphes():
    for t in ("3 chambres et 2 salles de bains.\n4 places de parc.",
              "*Prix sur demande\n*Charges en sus",
              "**Prestations**\n**Situation**",
              "2019. Rénovation complète\n2021. Nouvelle cuisine",
              "1.5 km du lac\n2.5 km de la gare",
              "1. Salon\n3. Cuisine",
              "2. Cuisine\n3. Terrasse",
              "1. Salon\n- Cuisine",
              "Prestations :\n• Piscine\n• Jardin"):
        assert garde.blocs(t) == [" ".join(t.splitlines())], t
    for t in ("• Piscine", "– Piscine", "* Prix sur demande", "1. Salon", "**Prestations**"):
        assert garde.blocs(t) == [t], t


def test_titres_paragraphes_et_listes_ensemble():
    t = "## Prestations\n\nUne maison lumineuse.\n\n• Piscine\n• Jardin\n\n1. Rez\n2. Étage"
    b = garde.blocs(t)
    assert b == [["titre", "Prestations"], "Une maison lumineuse.", ["liste", ["Piscine", "Jardin"]], ["liste", ["Rez", "Étage"]]]
    assert garde.forme(b) == ["t", "p", "l2", "l2"]
    assert garde.blocs(garde.texte(b)) == b


def test_la_meme_forme_quelle_que_soit_la_puce():
    fr = garde.blocs("Une villa.\n\n• Piscine\n• Jardin")
    en = garde.blocs("A villa.\n\n- Pool\n- Garden")
    assert garde.forme(fr) == garde.forme(en) == ["p", "l2"]


def test_nettoyer_garde_la_liste_au_tiret_demi_cadratin():
    texte = garde.nettoyer("– Piscine\n– Jardin\n— Garage")
    assert texte == "- Piscine\n- Jardin\n- Garage"
    assert garde.blocs(texte) == [["liste", ["Piscine", "Jardin", "Garage"]]]


def test_nettoyer_traite_toujours_l_incise_au_tiret():
    assert garde.nettoyer("Une villa – calme – au bord du lac.") == "Une villa (calme) au bord du lac."


def test_une_puce_longue_seule_garde_la_conduite_d_avant():
    # Une seule ligne au tiret long n'est pas une liste : sans_artefacts la traite, comme avant le 16.12.2026.
    assert garde.nettoyer("— Villa") == "Villa"
    assert garde.nettoyer("le salon\n— véritable pièce — ouvre") == "le salon (véritable pièce) ouvre"
    assert garde.nettoyer("Intro\n– Piscine\n– Jardin\nFin.") == "Intro\n- Piscine\n- Jardin\nFin."


def test_un_intertitre_suivi_de_son_texte_sans_ligne_vide():
    assert garde.blocs("## Situation\nLa villa est belle.") == [["titre", "Situation"], "La villa est belle."]
    assert garde.blocs("## Prestations\n- Piscine\n- Jardin") == [["titre", "Prestations"], ["liste", ["Piscine", "Jardin"]]]
    assert garde.forme(garde.blocs("## Situation\nLa villa est belle.")) == garde.forme(garde.blocs("## Location\n\nA fine villa."))
