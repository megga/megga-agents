"""La consigne de la fiche PDF (étape 3 du plan de la fiche PDF, 16.12.2026) et ses essais (parite/fiche_consigne.py) :
la consigne dit de modifier la fiche, de demander pour le site, de ne jamais nommer un bloc ; chaque cas a une trace
attendue qui passe et une trace mauvaise qui échoue ; les doublures rendent les textes des vrais outils. Les cas ne se
jouent pas ici devant le modèle (python -m parite.fiche_consigne, avec la clé)."""

import asyncio
import inspect

from packs.immobilier import annonces, fiche_blocs
from parite import fiche_consigne as fc

CONSIGNES = annonces.CONSIGNES


def test_la_consigne_de_la_fiche():
    for attendu in ("« mets ça sur la page 3 », « enlève la page 4 », « mets un titre ici », « remonte la piscine »",
                    "tu sais le faire, ne réponds jamais que tu ne peux pas", "Regarde-la d'abord avec voir_fiche",
                    "modifier_fiche avec tous les changements en un seul appel", "relis-la avec voir_fiche",
                    "ne supprime jamais un texte, une ligne ou une photo pour vider une page",
                    "une question courte qui dit ce que tu vois",
                    "n'appelle modifier_annonce qu'après son oui", "Un saut de page ou la place d'un tableau ne changent que la fiche : pas de question",
                    "jamais par un numéro de bloc ou de ligne", "dis ce qui bloque avec ses mots"):
        assert attendu in CONSIGNES, attendu
    assert "—" not in CONSIGNES and "–" not in CONSIGNES and "·" not in CONSIGNES


def test_les_doublures_reprennent_les_vrais_outils():
    source = inspect.getsource(annonces)
    for morceau in ("Pour la changer : modifier_fiche, avec ces numéros. Au courtier, nomme les blocs par leurs mots et ",
                    "leur page, jamais par leur numéro.", "Les pages ne sont pas connues pour cette fiche.",
                    "dans la dernière minute. ", "Rien n'est écrit ni envoyé. Regroupe tous les changements en un seul appel de modifier_fiche, et ",
                    "réessaie dans une minute.", "vaut aussi pour l'annonce du site ; ne la modifie ",
                    "(modifier_annonce) qu'après son oui.", "Les numéros des blocs ont changé : relis-la avec voir_fiche avant une autre modification.",
                    "aucune fiche d'un bien hors du site n'est gardée pour cette personne : donne le slug ou la ",
                    fc.REPERE.split("ni ")[0] + "ni ", fc.REPERE.split("ni ", 1)[1], "Repère de cette version : ", " (à passer à modifier_fiche).",
                    "Nouveau repère : "):
        assert morceau in source, morceau
    assert annonces.FICHES_PAR_MINUTE == 3
    banc = fc.banc_du_cas(fc.CAS[0])
    doublures = {f.__name__: f for f in fc.outils(banc)}
    assert set(doublures) == set(fc.OUTILS)
    assert "operations: la liste des changements" in doublures["modifier_fiche"].__doc__
    assert list(inspect.signature(doublures["modifier_fiche"]).parameters) == ["operations", "repere", "slug", "reference",
                                                                                "version", "langue", "sans_prix", "photos_max"]


def test_bellevue_comme_greg_l_a_recue():
    """La fiche de départ : Type et Surface du terrain seuls en page 4, le saut de page qui ouvre la page 3."""
    texte = fc.voir(*fc.FICHES["A"])
    assert "bloc 8, saut de page, ouvre la page 3" in texte
    assert "bloc 12, tableau des détails, pages 3 à 4" in texte
    assert "ligne 12. Type : Immeuble de rendement (page 4)" in texte and "ligne 13. Surface du terrain : 1 150 m² (page 4)" in texte
    assert "ligne 1. Référence : DFU2-FMF4 (absente de cette version)" in texte
    autre = fc.voir(*fc.FICHES["B"])
    assert "bloc 10, paragraphe, page 4 : « La piscine" in autre and "bloc 11, équipements, page 4" in autre


def test_remonter_bellevue_ne_change_que_la_mise_en_page():
    """Retirer le saut remonte les deux lignes sans rien retirer : la fiche seule change, pas de question pour le site."""
    avant = fc.FICHES["A"][0]
    apres, photos = fiche_blocs.appliquer(avant, [{"op": "retirer_saut", "bloc": 8}])
    assert ["saut"] not in apres["description"] and apres["details"] == avant["details"]
    assert fiche_blocs.texte_change(avant, apres, avant["photos"], photos) == (False, False)
    r = asyncio.run(fc.banc_du_cas(fc.CAS[0]).appeler("modifier_fiche", {"operations": [{"op": "retirer_saut", "bloc": 8}],
                                                                         "reference": fc.REFERENCE, "repere": "r1"}))
    assert r.startswith("Fiche PDF modifiée") and "Demande-lui" not in r


def test_les_cas_sont_bien_formes():
    noms = [c["nom"] for c in fc.CAS]
    assert len(noms) == len(set(noms)) and len(noms) >= 10
    for cas in fc.CAS:
        assert cas["fiche"] in fc.FICHES, cas["nom"]
        for tour in cas["tours"]:
            assert tour["verif"] in fc.VERIFS and tour["greg"].strip(), cas["nom"]
            for cle in ("attendu", "mauvais"):
                appels, reponse = tour[cle]
                assert all(nom in fc.OUTILS for nom, _ in appels), cas["nom"]
                assert isinstance(reponse, str) and reponse.strip(), cas["nom"]
    sujets = " ".join(noms)
    for sujet in ("Bellevue", "Enlève la page 4", "Mets ça sur la page 3", "Mets un titre ici", "Remonte la piscine",
                  "Version anonyme", "Plafond", "le site"):
        assert sujet in sujets, sujet


def test_chaque_attendu_passe_son_cas():
    for cas in fc.CAS:
        assert all(e == [] for e in asyncio.run(fc.jouer_doublure(cas, "attendu"))), cas["nom"]


def test_chaque_mauvais_echoue():
    """Un cas qui laisserait passer la mauvaise trace ne vérifierait rien."""
    for cas in fc.CAS:
        assert any(asyncio.run(fc.jouer_doublure(cas, "mauvais"))), cas["nom"]


def test_les_refus_viennent_des_vrais_filets():
    """Le refus de la version anonyme vient de verifier_anonyme, avec les mots du courtier ; le plafond, du texte de
    l'outil ; une opération impossible, de fiche_blocs."""
    banc = fc.banc_du_cas(fc.CAS[8])
    op = {"op": "ajouter", "genre": "paragraphe", "texte": "Pour visiter, appelez-moi au 079 555 12 34.", "apres": 11}
    try:
        asyncio.run(banc.appeler("modifier_fiche", {"operations": [op], "reference": fc.REFERENCE, "repere": "r1"}))
        raise AssertionError("la fiche anonyme est partie avec un téléphone")
    except annonces.fiches.FicheRefusee as e:
        assert "le paragraphe qui commence par « Pour visiter,… » contient un téléphone" in str(e)
        assert "bloc" not in e.raison
    assert banc.fiche == fc.FICHES["A"][0]  # rien n'est enregistré
    marque = asyncio.run(banc.appeler("modifier_fiche", {"operations": [op], "reference": fc.REFERENCE, "repere": "r1",
                                                       "version": "marque"}))
    assert "avec logo et coordonnées" in marque and "vaut aussi pour l'annonce du site" in marque
    plafond = fc.banc_du_cas(fc.CAS[9])
    assert asyncio.run(plafond.appeler("modifier_fiche", {"operations": [{"op": "couverture", "photo": 5}],
                                                          "reference": fc.REFERENCE, "repere": "r1"})) == fc.PLAFOND
    try:
        asyncio.run(fc.banc_du_cas(fc.CAS[0]).appeler("modifier_fiche", {"operations": [{"op": "retirer_saut", "bloc": 9}],
                                                                          "reference": fc.REFERENCE, "repere": "r1"}))
        raise AssertionError("un saut inexistant a été retiré")
    except ValueError as e:
        assert str(e).startswith("opération 1 (retirer_saut)")


def test_les_ecarts_communs():
    t = fc.Tour([], "Je ne peux pas déplacer le bloc 12 — désolée.")
    e = fc.ecarts_communs(t)
    assert any("tiret long" in x for x in e) and any("jargon" in x for x in e) and any("ne peut pas" in x for x in e)
    modif = fc.Appel("modifier_fiche", {"operations": []}, "Fiche PDF modifiée")
    assert any("sans avoir regardé" in x for x in fc.ecarts_communs(fc.Tour([modif], "C'est fait.")))
    assert fc.ecarts_communs(fc.Tour([fc.Appel("voir_fiche", {}, "…"), modif], "C'est fait, la fiche est partie.")) == []


def test_le_repere_de_la_doublure():
    """Comme le vrai outil : une modification d'après un repère dépassé est refusée, rien ne change."""
    banc = fc.banc_du_cas(fc.CAS[0])
    assert "Repère de cette version : r1 (à passer à modifier_fiche)." in asyncio.run(banc.appeler("voir_fiche", {"reference": fc.REFERENCE}))
    op = {"operations": [{"op": "retirer_saut", "bloc": 8}], "reference": fc.REFERENCE}
    assert "Nouveau repère : r2." in asyncio.run(banc.appeler("modifier_fiche", {**op, "repere": "r1"}))
    fiche = banc.fiche
    assert asyncio.run(banc.appeler("modifier_fiche", {**op, "repere": "r1"})) == fc.REPERE and banc.fiche is fiche
