"""Le 18.12.2026, Greg demande le terrain et les chambres en première page de la fiche de Vessy ; Alix répond qu'elle
ne sait pas et propose de passer par Julien. Les cases de la couverture reprennent les chiffres de l'annonce, que
modifier_fiche ne change pas : la consigne renvoie le courtier vers la gestion du site, où il les remplit lui-même."""

from packs.immobilier import annonces

CONSIGNES = annonces.CONSIGNES


def test_les_chiffres_de_la_couverture_se_remplissent_dans_la_gestion():
    for attendu in ("reprennent les chiffres de l'annonce : modifier_fiche ne les change pas",
                    "une ligne ajoutée aux détails ne monte pas en première page",
                    "le courtier le fait lui-même dans la gestion du site : il ouvre le bien, clique sur Modifier",
                    "Terrain (m²), Chambres", "ne propose jamais de passer par quelqu'un d'autre"):
        assert attendu in CONSIGNES, attendu
    assert "Julien" not in CONSIGNES
