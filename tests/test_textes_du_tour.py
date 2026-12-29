"""Hors du panneau, ce que le modèle écrit avant un appel d'outil part avec le reste : une réponse, ou un texte à confirmer
(textes_separes, noyau/panneau.py). Du webhook de WhatsApp à l'envoi, avec le vrai agent et un modèle simulé ; numéros et
noms d'essai seulement."""

import pytest
from agno.db.sqlite import SqliteDb
from fastapi.testclient import TestClient
from test_oui_whatsapp import WhatsApp
from test_panneau_evaluations import ScenarioBavard

from noyau.agent import construire
from noyau.panneau import textes_separes


def retenir(texte: str) -> str:
    """Garde un souvenir."""
    return "Retenu."


OUTIL = [("retenir", {"texte": "essai"})]
VISITE = "La villa est libre. Visite possible jeudi à 14 h ou vendredi à 10 h."
POUR_MARC = "Le message pour Marc : « Prix ramené à 2,9 M, offre jusqu'à vendredi. »"


@pytest.mark.parametrize("etapes, attendu", [
    ([(VISITE, OUTIL), "C'est noté."], f"{VISITE}\n\nC'est noté."),
    ([(POUR_MARC, OUTIL), "Je l'envoie ?"], f"{POUR_MARC}\n\nJe l'envoie ?"),
    ([("Lequel ?", OUTIL), "Lequel ?"], "Lequel ?"),
    ([("", OUTIL), VISITE], VISITE),
    ([VISITE], VISITE),
], ids=["une réponse, puis un outil", "un texte à confirmer", "une question redite", "rien avant l'outil", "sans outil"])
def test_whatsapp_recoit_tous_les_textes(tmp_path, etapes, attendu):
    w = WhatsApp(tmp_path)
    agent = construire(w.c.conf, SqliteDb(db_file=str(tmp_path / "histoire.db")), {}, outils=[retenir],
                       principal=ScenarioBavard(etapes=[*etapes, ("Je regarde.", OUTIL), "Deux villas."]))
    agent.fallback_config = None
    w.c.agents["gestionnaire"] = agent
    with TestClient(w.app) as t:
        w.ecrit(t, "Une question", "wamid.1")
        w.finir(t)
        assert w.dits() == [attendu]
        # Le tour suivant relit celui-ci dans son historique : rien n'en repart.
        w.ecrit(t, "Une autre", "wamid.2")
        w.finir(t)
        assert w.dits() == [attendu, "Je regarde.\n\nDeux villas."]


@pytest.mark.parametrize("textes, attendu", [
    (["Deux villas :\nCologny\nLequel ?", "Lequel ?"], "Deux villas :\nCologny\nLequel ?"),  # déjà dite plus haut
    (["Je cherche.", "Je cherche.\nDeux villas."], "Je cherche.\nDeux villas."),  # reprise plus bas
    (["Lequel ?", "Deux villas.", "Lequel ?"], "Deux villas.\n\nLequel ?"),  # la redite garde sa dernière place
    (["Non", "Non loin du lac."], "Non\n\nNon loin du lac."),  # un début de ligne n'est pas une redite
    (["Je cherche.\n", "\n Deux villas."], "Je cherche.\n\nDeux villas."),
])
def test_sans_redite(textes, attendu):
    assert textes_separes("".join(textes), textes) == attendu
    assert textes_separes("".join(textes), ["Un tour d'avant.", *textes]) == attendu


@pytest.mark.parametrize("contenu, textes", [("Autre chose.", ["Je cherche.", "Deux villas."]), ("Seule.", []), ("", ["Avant."]),
                                             ("Avant. Seule.", ["Seule."])])
def test_un_contenu_que_les_textes_ne_refont_pas_reste_tel_quel(contenu, textes):
    assert textes_separes(contenu, textes) == contenu
