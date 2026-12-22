"""Les consignes du panneau de la gestion (noyau/panneau_consignes.py, lot 5 du panneau, décisions 1 et 13), niveau 1 :
tourne toujours, sans modèle ni clé. Numéros et noms d'essai seulement.

- phrases_mot_pour_mot : chaque phrase fixe d'Alix dans le panneau est dans CONSIGNES_DU_PANNEAU, ponctuation comprise ;
- contexte_hors_tour_identique : hors d'un tour du panneau, le Contexte du tour est celui d'avant ;
- contexte_du_panneau : pendant un tour ouvert du panneau, le Contexte porte CONSIGNES_DU_PANNEAU ;
- whatsapp_identique : réglage gestion.panneau éteint, les consignes du rôle gestionnaire de four-seasons-properties et ses
  outils (nom, signature, description) sont ceux de l'instantané tests/donnees/panneau_instantane.json.

L'instantané a été pris le 19.12.2026 sur megga-agents 00d2f40d (outils et consignes identiques à 9d7dfdea), avant le
branchement des consignes du panneau ; refait le 21.12.2026 pour Chalet et le maximum de chambres (preparer_annonce,
chercher_biens, recherche_client : signatures et descriptions, rien d'autre). Pour le refaire sur un commit donné, sans toucher au dossier de travail :

    git worktree add --detach /chemin/jetable <commit>
    cp tests/test_panneau_consignes.py /chemin/jetable/tests/
    cd /chemin/jetable && PYTHONPATH=/chemin/jetable:/chemin/jetable/tests <venv>/bin/python tests/test_panneau_consignes.py
    cp /chemin/jetable/tests/donnees/panneau_instantane.json <ce dépôt>/tests/donnees/
    git worktree remove --force /chemin/jetable

Ne le refais que pour un changement voulu des consignes ou des outils de WhatsApp : c'est lui qui prouve qu'Alix y reste
la même à l'octet près.
"""

import asyncio
import inspect
import json
import re
import sys
from pathlib import Path

INSTANTANE = Path(__file__).parent / "donnees" / "panneau_instantane.json"
FSP = "clients/four-seasons-properties.yaml"


class _BaseFactice:
    """La base d'Agno de la mémoire : rien n'y est lu pour construire les outils."""

    def get_user_memories(self, **_):
        return []


def gestionnaire(dossier: str, allume: bool = False):
    """(conf, rôle, outils) du rôle gestionnaire de four-seasons-properties, réglage gestion.panneau `allume`, tels que
    l'app les construit (noyau/app.py, fabriquer), contre une base SQLite jetable dans `dossier` et une gestion qui ne
    répond pas (rien n'y est appelé pour les construire)."""
    import httpx

    from noyau import config as configuration
    from noyau import stockage
    from noyau.app import outils_du_client
    from noyau.memoire import Memoire
    from noyau.roles import Personnes, lire_gestionnaires
    from packs.immobilier.annonces import Services
    from packs.immobilier.gestion import Gestion
    from packs.immobilier.relations import Relations

    conf = configuration.lire(FSP)
    conf = configuration.Config.model_validate({**conf.model_dump(mode="json"),
                                                "gestion": {**conf.gestion.model_dump(mode="json"), "panneau": allume}})
    role = conf.les_roles()["gestionnaire"]
    url = f"sqlite:///{dossier}/instantane.db"
    personnes = Personnes(conf, lire_gestionnaires(json.dumps({"+41790001111": "essai@agence.ch"})))
    rappels = stockage.Rappels(url)
    gestion = Gestion(conf.gestion, "cle-essai", transport=httpx.MockTransport(lambda r: httpx.Response(500)))
    services = Services(gestion, personnes, stockage.Medias(url), stockage.Etats(url), object(), None,
                        conf.gestion.noms_interdits, conf.gestion.formulaire_annonce, None, conf.gestion.fiche, conf.entreprise,
                        stockage.Partenaires(url), stockage.Reseau(url), stockage.Bloques(url), stockage.Questions(url),
                        fuseau=conf.fuseau, carnet=stockage.Carnet(url), veilles=stockage.Veilles(url),
                        reglage_marche=conf.marche, regles=stockage.Regles(url), rappels=rappels, bonjour=conf.bonjour)
    outils = outils_du_client(conf, rappels, role.outils, services, Relations(services), Memoire(_BaseFactice(), conf.fuseau))
    return conf, role, outils


def releve(dossier: str) -> dict:
    """Les consignes et les outils (nom, signature, description) du rôle gestionnaire, réglage gestion.panneau éteint."""
    from noyau.agent import consignes

    conf, role, outils = gestionnaire(dossier)
    return {
        "consignes": consignes(conf, role),
        "outils": [{"nom": getattr(o, "__name__", None) or getattr(o, "name"),
                    "signature": str(inspect.signature(getattr(o, "entrypoint", o))),
                    "description": getattr(o, "__doc__", None) or getattr(o, "description", None) or ""} for o in outils],
    }


if __name__ == "__main__":  # l'instantané : voir la docstring du module
    import tempfile

    with tempfile.TemporaryDirectory() as d:
        INSTANTANE.parent.mkdir(exist_ok=True)
        INSTANTANE.write_text(json.dumps(releve(d), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{INSTANTANE} écrit", file=sys.stderr)
    raise SystemExit(0)


from agno.run import RunContext  # noqa: E402

from noyau import panneau  # noqa: E402
from noyau.agent import contexte_du_tour  # noqa: E402
from noyau.panneau_consignes import CONSIGNES_DU_PANNEAU  # noqa: E402

# Les phrases fixes d'Alix dans le panneau (maquette « Alix dans la gestion », note « textes » ; plan du lot 5), au mot près,
# espaces insécables comprises. Pour une phrase à trou (un nom, un bien, une date), ses parties fixes.
NB = "\u00a0"
PHRASES = [
    f"Je ne peux pas appeler. Je note de rappeler X{NB}?",
    f"Je ne peux pas appeler. Je le note{NB}?",
    f"Je n’envoie pas d’e-mail. J’envoie cette fiche à X sur WhatsApp{NB}?",
    f"Je n’envoie pas d’e-mail. Je le note{NB}?",
    f"Je ne publie pas sur les portails. Je le note{NB}?",
    f"Je n’ai pas accès à l’agenda. Je le note{NB}?",
    f"Je ne m’occupe pas des paiements. Je le note{NB}?",
    "Je ne supprime pas de bien. Je peux archiver la villa de Cologny.",
    f"Je le mets dans les notes{NB}?",
    f"Lequel{NB}?",
    f"De quel bien{NB}?",
    f"Avec qui{NB}?",
    f"Bien choisi{NB}: <slug>",
    "J’ai noté la visite de Marc Essai à Anières, à relancer lundi 21 décembre.",
    "J’ai noté la visite de Marc Essai à Anières.",
    f"«{NB}d’Anne Essai{NB}»",
    "2 villas à Cologny, 1 à CHF 12’500’000 et 1 sur demande.",
    "3 villas à Cologny, de CHF 8’000’000 à CHF 14’000’000.",
    "Aucune villa à Cologny.",
    "Voir les N",
    f"la villa de Cologny «{NB}Demeure de prestige avec vue sur le lac{NB}»",
    f"«{NB}la villa d’Anières{NB}»",
    f"«{NB}sur demande{NB}»",
    f"«{NB}à louer{NB}»",
    "Le prix de la villa de Cologny est de nouveau CHF 12’500’000.",
    f"«{NB}Envoyer{NB}»",
]


def test_phrases_mot_pour_mot():
    manquantes = [p for p in PHRASES if p not in CONSIGNES_DU_PANNEAU]
    assert not manquantes, manquantes


def test_typographie_des_phrases():
    """Les phrases d'Alix : apostrophe typographique, insécable dans les guillemets et avant « ? » ou « : »."""
    citees = re.findall(r"«\u00a0(.*?)\u00a0»", CONSIGNES_DU_PANNEAU, flags=re.S)
    assert len(citees) > 30
    for phrase in citees:
        assert "'" not in phrase and " ?" not in phrase and " :" not in phrase, phrase
    assert "« " not in CONSIGNES_DU_PANNEAU and " »" not in CONSIGNES_DU_PANNEAU and " ?" not in CONSIGNES_DU_PANNEAU
    assert CONSIGNES_DU_PANNEAU.count("«") == CONSIGNES_DU_PANNEAU.count("»")


def _contexte(tour_du, personne="+41790001111"):
    return asyncio.run(tour_du(RunContext(run_id="r1", session_id="s1", user_id=personne)))


async def _du_role(personne):
    return "Demandes en cours : aucune."


def _sans_heure(texte):
    return texte.split("\n\n", 1)[1] if "\n\n" in texte else ""


def test_contexte_hors_tour_identique():
    assert panneau.TOUR.get() is None
    vu = _contexte(contexte_du_tour("Europe/Zurich", _du_role))
    assert vu.startswith("The current time is ") and _sans_heure(vu) == "Demandes en cours : aucune."
    assert CONSIGNES_DU_PANNEAU not in vu
    assert _sans_heure(_contexte(contexte_du_tour("Europe/Zurich"))) == ""
    # Un tour du panneau fermé (une tâche qui finit après la réponse) ne les reçoit pas non plus.
    with panneau.dans_le_tour("a" * 32, "+41790001111", "essai"):
        t = panneau.TOUR.get()
    jeton = panneau.TOUR.set(t)
    try:
        assert CONSIGNES_DU_PANNEAU not in _contexte(contexte_du_tour("Europe/Zurich", _du_role))
    finally:
        panneau.TOUR.reset(jeton)


def test_contexte_du_panneau():
    with panneau.dans_le_tour("b" * 32, "+41790001111", "essai"):
        vu = _contexte(contexte_du_tour("Europe/Zurich", _du_role))
        sans = _contexte(contexte_du_tour("Europe/Zurich"))
    assert _sans_heure(vu) == "Demandes en cours : aucune.\n\n" + CONSIGNES_DU_PANNEAU
    assert _sans_heure(sans) == CONSIGNES_DU_PANNEAU
    # Hors du bloc, plus rien.
    assert CONSIGNES_DU_PANNEAU not in _contexte(contexte_du_tour("Europe/Zurich", _du_role))


def test_contexte_du_panneau_sans_personne():
    """Le tour du panneau a toujours sa personne ; sans elle, les consignes du panneau entrent quand même."""
    with panneau.dans_le_tour("c" * 32, "+41790001111", "essai"):
        vu = asyncio.run(contexte_du_tour("Europe/Zurich", _du_role)(None))
    assert vu.endswith(CONSIGNES_DU_PANNEAU) and "Demandes en cours" not in vu


def test_whatsapp_identique(tmp_path):
    attendu = json.loads(INSTANTANE.read_text(encoding="utf-8"))
    vu = releve(str(tmp_path))
    assert vu["consignes"] == attendu["consignes"]
    assert [o["nom"] for o in vu["outils"]] == [o["nom"] for o in attendu["outils"]]
    for o, a in zip(vu["outils"], attendu["outils"]):
        assert o == a, o["nom"]
    assert not any(CONSIGNES_DU_PANNEAU in c for c in vu["consignes"])
