"""Le pont avec le clone d'un gestionnaire, côté agent d'entreprise (docs/pont-agent-clone.md, partie 5b).

La porte lit les questions à déposer et à fermer chez les clones (questions_du_pont, GET /interne/pont/questions), puis
rapporte la réponse que le gestionnaire a validée dans son clone (repondre_par_le_pont, POST /interne/pont/reponse) :
rendue au visiteur sans modèle. WhatsApp reste le premier canal. Les règles essayées : une question se prend une seule
fois, la première réponse gagne ; rien ne part deux fois ; un gestionnaire sans adresse ne passe pas le pont ; le numéro
du gestionnaire ne sort pas, celui du visiteur ne va qu'à la porte ; un envoi en échec rouvre la question.
"""

import asyncio
import hashlib
import json
import os
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from packs.immobilier import visiteurs as pack
from test_lot7_4 import GREG, JULIEN, VISITEUR, Monde, Tour, run, serveur
from test_panneau_envois_retenus import Panneau, geste

QUESTION = "La villa G8LR-2DW8 est-elle libre en mars ?"
REPONSE = "Oui, elle est libre tout le mois de mars."


@pytest.fixture
def monde(tmp_path):
    m = Monde(f"sqlite:///{tmp_path}/fsp.db")
    m.conversations()
    return m


def poser(monde, question=QUESTION, sujet="la villa G8LR-2DW8", tour="v1"):
    """Un visiteur qui a écrit, et sa question posée au courtier (Greg) : son identifiant."""
    monde.ecrit(GREG, VISITEUR)
    r = run(monde.accueil["demander_au_courtier"](question, Tour(VISITEUR, tour), sujet=sujet, langue="fr"))
    assert r.startswith("Question posée")
    return monde.s.questions.du_visiteur(VISITEUR, 0)[-1]["id"]


def pont(monde):
    return monde.relations.visiteurs


def ref(monde, ident):
    """Le nom de la question pour le clone : son identifiant, l'heure où elle a été posée, l'empreinte de l'adresse."""
    q = monde.s.questions.lire(ident)
    return pack.ref_du_pont(q, pont(monde).adresse_du_pont(q["gestionnaire"]))


def reculer(monde, ident, secondes):
    """La question a été posée `secondes` plus tôt."""
    from noyau import stockage

    t = monde.s.questions._t
    with stockage.ecriture(monde.s.questions._e) as c:
        c.execute(stockage.update(t).where(t.c.id == ident).values(cree=t.c.cree - secondes))


def perdre(monde, ident):
    """La réponse en route n'a pas été confirmée à l'heure dite."""
    from noyau import stockage

    t = monde.s.questions._t
    with stockage.ecriture(monde.s.questions._e) as c:
        c.execute(stockage.update(t).where(t.c.id == ident).values(en_route=time.time() - 1))


def recus(monde):
    """Ce que le visiteur a reçu, dans l'ordre."""
    return [e[2] for e in monde.exp.pour(VISITEUR, "texte")]


def test_la_question_se_depose_et_la_reponse_validee_part_sans_modele(monde):
    ident = poser(monde)
    lot = run(pont(monde).questions_du_pont(time.time()))
    assert lot == {"ouvertes": [{"ref": ref(monde, ident), "personne": VISITEUR, "gestionnaire": "greg@agence.ch", "question": QUESTION,
                                 "nom": lot["ouvertes"][0]["nom"], "sujet": "la villa G8LR-2DW8", "langue": "fr"}], "closes": []}
    empreinte = hashlib.sha256(b"greg@agence.ch").hexdigest()[:8]
    assert ref(monde, ident) == f"{ident}.{int(monde.s.questions.lire(ident)['cree'])}.{empreinte}"
    # Le numéro du visiteur n'est que dans `personne`, que la porte garde pour elle (porte/src/pont.js) : le texte destiné au
    # clone n'en porte aucun, ni celui du gestionnaire.
    brut = json.dumps([{k: v for k, v in q.items() if k != "personne"} for q in lot["ouvertes"]])
    assert VISITEUR not in brut and VISITEUR.lstrip("+") not in brut and GREG.lstrip("+") not in brut
    avant = recus(monde)
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident).lower(), f"  {REPONSE}  ")) == "remise"
    assert recus(monde) == [*avant, REPONSE]
    q = monde.s.questions.lire(ident)
    assert q["reponse"] == REPONSE and q["prevenir"] is None and q["prise"] is None
    # Répondue : plus à déposer, à fermer chez le clone ; l'agent du visiteur connaît la réponse.
    assert run(pont(monde).questions_du_pont(time.time())) == {"ouvertes": [], "closes": [ref(monde, ident)]}
    assert f"il a répondu « {REPONSE} »" in run(pont(monde).contexte_visiteur(VISITEUR))


def test_la_premiere_reponse_gagne(monde):
    # Le gestionnaire a répondu sur WhatsApp : la réponse du clone, arrivée après, ne part pas.
    ident = poser(monde)
    nom = monde.s.questions.lire(ident)["nom"] or VISITEUR
    r = run(monde.o["repondre_visiteur"](Tour(GREG, "g1"), question=ident, visiteur=nom, message="Oui, samedi à 10 h."))
    assert r.startswith("Transmis")
    avant = recus(monde)
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "deja"
    assert recus(monde) == avant and monde.s.questions.lire(ident)["reponse"] == "Oui, samedi à 10 h."
    # Il s'en charge lui-même (« je l'appelle ») : rien ne part non plus.
    ident2 = poser(monde, "Et en avril ?", "avril", "v2")
    nom2 = monde.s.questions.lire(ident2)["nom"] or VISITEUR
    run(monde.o["repondre_visiteur"](Tour(GREG, "g2"), question=ident2, visiteur=nom2, clore=True))
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident2), REPONSE)) == "deja"
    assert recus(monde) == avant and monde.s.questions.lire(ident2)["reponse"] is None
    # Les deux se ferment chez le clone, la question prise en charge comme la question répondue : aucune ne s'y dépose plus.
    assert run(pont(monde).questions_du_pont(time.time())) == {"ouvertes": [], "closes": [ref(monde, ident), ref(monde, ident2)]}


def test_deux_reponses_au_meme_instant_une_seule_part(monde):
    ident = poser(monde)
    avant = recus(monde)

    async def ensemble():
        return await asyncio.gather(pont(monde).repondre_par_le_pont(ref(monde, ident), "Première."), pont(monde).repondre_par_le_pont(ref(monde, ident), "Seconde."),
                                    return_exceptions=True)

    # L'autre est « deja », ou à rapporter plus tard (503) si la première est encore en route : jamais un second message.
    etats = run(ensemble())
    assert etats.count("remise") == 1 and all(e in ("remise", "deja") or "en route" in str(e) for e in etats)
    partis = recus(monde)[len(avant):]
    assert len(partis) == 1 and monde.s.questions.lire(ident)["reponse"] == partis[0]
    # Rejouée par la porte après une réponse perdue : toujours « deja », jamais un second message.
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), partis[0])) == "deja" and len(recus(monde)) == len(avant) + 1


@pytest.mark.parametrize("genre", ["sqlite"] + (["postgres"] if os.environ.get("TEST_POSTGRES_URL") else []))
def test_la_prise_est_une_seule_ecriture(tmp_path, genre):
    # Sur les deux moteurs : la règle tient à une mise à jour qui porte sa condition, et au nombre de lignes qu'elle rend.
    from noyau import stockage

    q = stockage.Questions(f"sqlite:///{tmp_path}/q.db" if genre == "sqlite" else os.environ["TEST_POSTGRES_URL"])
    ident = q.poser(VISITEUR, GREG, QUESTION, "sujet", "fr", time.time() + 3600)
    assert q.repondre_si_ouverte(ident.lower(), "Un", 500.0) and not q.repondre_si_ouverte(ident, "Deux", 500.0)
    # Rendue seulement si la réponse est encore celle-là : un complément du gestionnaire, arrivé depuis, la garde.
    q.repondre(ident, "complément")
    q.rendre(ident, "Un")
    assert q.lire(ident)["reponse"] == "Un\ncomplément" and q.lire(ident)["en_route"] is None and q.lire(ident)["prevenir"] is None
    # Rendue avec son suivi des six heures, que la prise ne lève pas ; en route, il attend.
    suivie = q.poser(VISITEUR, GREG, "Suivie ?", "", "fr", 1234.0)
    assert q.repondre_si_ouverte(suivie, "Six", 2000.0) and suivie not in [x["id"] for x in q.a_prevenir(1500.0)]
    q.rendre(suivie, "Six")
    assert q.lire(suivie)["reponse"] is None and q.lire(suivie)["prevenir"] == 1234.0 and suivie in [x["id"] for x in q.a_prevenir(1500.0)]
    # Confirmée par sa réponse, pas par une autre : plus de suivi, et plus rien ne la rend ni ne la rouvre.
    assert q.repondre_si_ouverte(suivie, "Sept", 500.0) and not q.confirmer(suivie, "Huit") and q.lire(suivie)["en_route"] == 500.0
    assert q.confirmer(suivie, "Sept") and not q.confirmer(suivie, "Sept")
    q.rendre(suivie, "Sept")
    assert q.rouvrir_perdues(9999.0, suivie) == 0 and q.lire(suivie)["reponse"] == "Sept" and q.lire(suivie)["prevenir"] is None
    # Jamais confirmée : rouverte à son heure, pas avant, et elle seule quand on la nomme.
    perdue, autre = (q.poser(VISITEUR, GREG, "Perdue ?", "", "fr", None) for _ in range(2))
    assert q.repondre_si_ouverte(perdue, "Neuf", 500.0) and q.repondre_si_ouverte(autre, "Dix", 500.0) and q.prochain() <= 500.0
    assert q.rouvrir_perdues(499.0, perdue) == 0 and q.rouvrir_perdues(500.0, perdue) == 1
    assert q.lire(perdue)["reponse"] is None and q.lire(autre)["reponse"] == "Dix"
    # Le doute d'un envoi du pont : compté à la prise, retiré par un échec sûr seulement.
    assert q.lire(perdue)["doutes"] is None and q.repondre_si_ouverte(perdue, "Onze", 500.0, True) and q.lire(perdue)["doutes"] == 1
    q.rendre(perdue, "Onze", True)
    assert q.lire(perdue)["doutes"] == 0 and q.repondre_si_ouverte(perdue, "Onze", 500.0, True)
    q.rendre(perdue, "Onze")
    q.douter(perdue)
    assert q.lire(perdue)["doutes"] == 2
    # Prise en charge par le gestionnaire : fermée à l'autre canal.
    close = q.poser(VISITEUR, GREG, "Close ?", "", "fr", None)
    q.repondre(close, None, True)
    # (« ZZZZ » : quatre signes, jamais l'identifiant d'une question, même dans une base partagée.)
    assert not q.repondre_si_ouverte(close, "Cinq", 500.0) and not q.repondre_si_ouverte("ZZZZ", "Six", 500.0)


def test_apres_le_clone_le_gestionnaire_peut_encore_completer_sur_whatsapp(monde):
    ident = poser(monde)
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "remise"
    avant = recus(monde)
    nom = monde.s.questions.lire(ident)["nom"] or VISITEUR
    r = run(monde.o["repondre_visiteur"](Tour(GREG, "g1"), visiteur=nom, message="Je vous envoie le plan demain."))
    assert r.startswith("Transmis") and recus(monde) == [*avant, "Je vous envoie le plan demain."]


def test_un_gestionnaire_sans_adresse_ne_passe_pas_le_pont(monde):
    ident = poser(monde)
    # Son compte n'est pas une adresse (un identifiant de la gestion du site) : rien à déposer, rien ne se rend.
    for compte in ("gregory-lyonnet", "greg@agence", "@agence.ch", "greg @agence.ch", ""):
        monde.personnes.gestionnaires[GREG] = compte
        assert run(pont(monde).questions_du_pont(time.time())) == {"ouvertes": [], "closes": []}, compte
        assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "inconnue", compte
    assert monde.s.questions.lire(ident)["reponse"] is None
    # L'adresse est rendue en minuscules, sans espaces autour : celle que le clone connaît.
    monde.personnes.gestionnaires[GREG] = "  Greg@Agence.CH "
    assert run(pont(monde).questions_du_pont(time.time()))["ouvertes"][0]["gestionnaire"] == "greg@agence.ch"
    # Une question inconnue, ou un identifiant qui n'en est pas un.
    bon = ref(monde, ident)
    nom, heure, empreinte = bon.split(".")
    for inconnu in ("ZZZ.1766400000.00000000", "ZZZ", ident, f"{nom}.{heure}", f"{nom}.{int(heure) + 1}.{empreinte}",
                    f"{nom}.{heure}.00000000", f"a b.{heure}.{empreinte}", ""):
        assert run(pont(monde).repondre_par_le_pont(inconnu, REPONSE)) == "inconnue", inconnu
    assert monde.s.questions.lire(ident)["reponse"] is None
    with pytest.raises(ValueError, match="vide"):
        run(pont(monde).repondre_par_le_pont(ref(monde, ident), "   "))
    # Jamais coupée en silence : au-delà de ce qu'un message au visiteur peut porter, elle est refusée, la question reste ouverte.
    avant = recus(monde)
    with pytest.raises(ValueError, match="dépasse"):
        run(pont(monde).repondre_par_le_pont(ref(monde, ident), "é" * (pack.REPONSE_MAX + 1)))
    assert recus(monde) == avant and monde.s.questions.lire(ident)["reponse"] is None
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), f" {'é' * pack.REPONSE_MAX} ")) == "remise"
    assert recus(monde) == [*avant, "é" * pack.REPONSE_MAX]
    assert JULIEN not in json.dumps(run(pont(monde).questions_du_pont(time.time())))


def test_les_fenetres_du_depot_et_de_la_cloture(monde):
    ident = poser(monde)
    maintenant = time.time()
    # Passé 48 heures, une question ouverte ne se dépose plus (la carte d'un clone expire à 48 heures).
    assert run(pont(monde).questions_du_pont(maintenant + pack.OUVERTES_DU_PONT - 60))["ouvertes"][0]["ref"] == ref(monde, ident)
    assert run(pont(monde).questions_du_pont(maintenant + pack.OUVERTES_DU_PONT + 60)) == {"ouvertes": [], "closes": []}
    # Sa clôture se rapporte trois jours, puis plus.
    run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE))
    assert run(pont(monde).questions_du_pont(maintenant + pack.CLOSES_DU_PONT - 60)) == {"ouvertes": [], "closes": [ref(monde, ident)]}
    assert run(pont(monde).questions_du_pont(maintenant + pack.CLOSES_DU_PONT + 60)) == {"ouvertes": [], "closes": []}


def test_un_passage_porte_les_plus_recentes(monde, monkeypatch):
    # Plus de questions que n'en porte un passage : les plus récentes, dans l'ordre. Les plus anciennes sont déjà parties
    # aux passages d'avant.
    monkeypatch.setattr(pack, "LOT_DU_PONT", 2)
    monkeypatch.setattr(pack, "LOT_DES_CLOSES", 2)
    maintenant = time.time()
    t = monde.s.questions._t
    from noyau import stockage

    idents = []
    for i in range(3):
        ident = monde.s.questions.poser(VISITEUR, GREG, f"Question {i}.", "", "fr", None)
        with stockage.ecriture(monde.s.questions._e) as c:
            c.execute(stockage.update(t).where(t.c.id == ident).values(cree=maintenant - 300 + i * 60))
        idents.append(ident)
    lot = run(pont(monde).questions_du_pont(maintenant))
    assert [q["ref"] for q in lot["ouvertes"]] == [ref(monde, i) for i in idents[1:]] and lot["closes"] == []
    for ident in idents:
        monde.s.questions.repondre(ident, REPONSE)
    assert run(pont(monde).questions_du_pont(maintenant)) == {"ouvertes": [], "closes": [ref(monde, i) for i in idents[1:]]}


def test_un_envoi_en_echec_rouvre_la_question(monde):
    ident = poser(monde)
    avant = recus(monde)
    vrai = pont(monde).ecrire

    async def panne(*a, **k):
        raise RuntimeError("Meta ne répond pas")

    suivi = monde.s.questions.lire(ident)["prevenir"]
    assert suivi is not None
    pont(monde).ecrire = panne
    with pytest.raises(RuntimeError):
        run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE))
    # Rien n'est parti et la question est rouverte, avec son suivi des six heures : la porte peut rapporter la réponse de
    # nouveau, le gestionnaire répondre, et le visiteur sera prévenu si personne ne le fait.
    assert recus(monde) == avant and monde.s.questions.lire(ident)["reponse"] is None
    assert monde.s.questions.lire(ident)["prevenir"] == suivi

    # Le tour annulé pendant l'envoi (un arrêt du serveur) : rouverte de même.
    async def annule(*a, **k):
        raise asyncio.CancelledError

    pont(monde).ecrire = annule
    with pytest.raises(asyncio.CancelledError):
        run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE))
    assert monde.s.questions.lire(ident)["reponse"] is None and monde.s.questions.lire(ident)["prevenir"] == suivi
    assert run(pont(monde).questions_du_pont(time.time()))["ouvertes"][0]["ref"] == ref(monde, ident)
    pont(monde).ecrire = vrai
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "remise" and recus(monde) == [*avant, REPONSE]


def test_hors_des_24_heures_la_reponse_est_gardee(monde):
    ident = poser(monde)
    # Le visiteur n'a plus écrit depuis plus de 24 heures : la réponse attend son prochain message.
    # (contacts.noter ne garde que le message le plus récent : l'heure est reculée dans la table.)
    from noyau import stockage

    t = monde.contacts._t
    with stockage.ecriture(monde.contacts._e) as c:
        c.execute(stockage.update(t).where(t.c.personne == VISITEUR).values(dernier_entrant=time.time() - 25 * 3600))
    avant = recus(monde)
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "gardee"
    assert REPONSE not in recus(monde)[len(avant):] and monde.s.questions.lire(ident)["reponse"] == REPONSE
    # Gardée pour son prochain message, pas perdue.
    gardes = monde.s.conversations.differes.prendre(VISITEUR)
    assert [m.get("texte") for lot in gardes for m in (lot if isinstance(lot, list) else [lot])] == [REPONSE]


def test_un_visiteur_venu_par_un_logiciel(monde):
    # Rien ne lui part sur WhatsApp : la réponse l'attend dans le Contexte de son agent, à lui transmettre une fois.
    ident = monde.s.questions.poser("api:site", GREG, QUESTION, "", "fr", None)
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "gardee" and monde.exp.envois == []
    assert f"à lui transmettre tel quel dans ta réponse : « {REPONSE} »" in run(pont(monde).contexte_visiteur("api:site"))
    assert "(déjà transmis)" in run(pont(monde).contexte_visiteur("api:site"))


@pytest.mark.parametrize("rapportee", [REPONSE, "Un autre texte."])
def test_le_serveur_arrete_entre_la_prise_et_l_envoi(monde, rapportee):
    ident = poser(monde)
    avant = recus(monde)
    # Une réponse prend la question, puis le serveur s'arrête : rien n'est parti, rien n'est confirmé.
    assert run(pont(monde)._prendre_la_question(ident, REPONSE))
    # Tant qu'elle peut encore partir, celle du clone attend, même du même texte ; sa carte ne se ferme pas.
    with pytest.raises(RuntimeError, match="en route"):
        run(pont(monde).repondre_par_le_pont(ref(monde, ident), rapportee))
    assert run(pont(monde).questions_du_pont(time.time())) == {"ouvertes": [], "closes": []}
    # Perdue : celle du clone part, une seule fois, même après d'autres messages à cette personne.
    perdre(monde, ident)
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), rapportee)) == "remise" and recus(monde) == [*avant, rapportee]
    for i in range(8):
        run(pont(monde).noter_message(VISITEUR, f"Message {i}.", remis=True))
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), rapportee)) == "deja" and recus(monde) == [*avant, rapportee]


@pytest.mark.parametrize("deja_prevenu", [False, True])
def test_une_reponse_whatsapp_arretee_en_route_ne_se_perd_pas(monde, deja_prevenu):
    # Prise par repondre_visiteur, puis le serveur s'arrête avant l'envoi : personne ne la rapportera.
    ident = poser(monde)
    suivi = monde.s.questions.lire(ident)["prevenir"]
    if deja_prevenu:
        monde.s.questions.prevenu(ident, time.time())
    assert run(pont(monde)._prendre_la_question(ident, "Oui, samedi à 10 h."))
    avant = recus(monde)
    perdue = monde.s.questions.lire(ident)["en_route"]
    assert time.time() + pack.EN_COURS_MAX - 5 <= perdue < suivi
    # Pendant l'envoi, rien n'y touche ; à l'heure dite, la question se rouvre, sans attendre le suivi des six heures.
    assert run(pont(monde).suivre_questions(perdue - 1)) == perdue
    assert monde.s.questions.lire(ident)["reponse"] and recus(monde) == avant
    run(pont(monde).suivre_questions(perdue))
    assert monde.s.questions.lire(ident)["reponse"] is None and recus(monde) == avant
    assert [x["ref"] for x in run(pont(monde).questions_du_pont(time.time()))["ouvertes"]] == [ref(monde, ident)]
    # Le visiteur est prévenu à son heure, une seule fois en tout.
    run(pont(monde).suivre_questions(suivi + 1))
    run(pont(monde).suivre_questions(suivi + 2))
    assert len(recus(monde)) == len(avant) + (0 if deja_prevenu else 1) and "Oui, samedi à 10 h." not in recus(monde)


def test_un_envoi_trop_long_est_coupe_avant_d_etre_dit_perdu(monde, monkeypatch):
    assert pack.DUREE_ENVOI < pack.EN_COURS_MAX
    monkeypatch.setattr(pack, "DUREE_ENVOI", 0.05)
    ident = poser(monde)
    avant = recus(monde)
    vrai = pont(monde).ecrire

    async def lent(*a, **k):
        await asyncio.sleep(1)
        return await vrai(*a, **k)

    pont(monde).ecrire = lent
    with pytest.raises(TimeoutError):
        run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE))
    assert monde.s.questions.lire(ident)["reponse"] is None
    nom = monde.s.questions.lire(ident)["nom"] or VISITEUR
    r = run(monde.o["repondre_visiteur"](Tour(GREG, "g1"), question=ident, visiteur=nom, message="Oui."))
    assert "peut-être arrivé" in r
    assert monde.s.questions.lire(ident)["reponse"] is None and recus(monde) == avant


def test_une_reponse_perdue_ne_bloque_pas_la_suivante(monde):
    ident = poser(monde)
    assert run(pont(monde)._prendre_la_question(ident, "Un.")) and run(pont(monde)._prendre_la_question(ident, "Deux.")) is None
    perdre(monde, ident)
    assert run(pont(monde)._prendre_la_question(ident, "Deux.")) and monde.s.questions.lire(ident)["reponse"] == "Deux."


def test_ce_qui_arrive_a_la_question_pendant_l_envoi(monde):
    vrai = pont(monde).ecrire
    ident = poser(monde)
    pendant = []

    async def lent(personne, texte, *a, **k):
        etat = await vrai(personne, texte, *a, **k)
        while pendant:
            pendant.pop()()
        return etat

    pont(monde).ecrire = lent
    # Un envoi plus long que prévu : la question s'est rouverte, puis le message est parti. Elle est répondue, pas ouverte.
    pendant.append(lambda: monde.s.questions.rendre(ident, REPONSE))
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "remise"
    assert monde.s.questions.lire(ident)["reponse"] == REPONSE
    # Un complément arrivé pendant l'envoi de WhatsApp : la première réponse n'est pas notée deux fois.
    ident2 = poser(monde, "Et en avril ?", "avril", "v2")
    nom = monde.s.questions.lire(ident2)["nom"] or VISITEUR
    pendant.append(lambda: monde.s.questions.repondre(ident2, "Complément."))
    run(monde.o["repondre_visiteur"](Tour(GREG, "g1"), question=ident2, visiteur=nom, message="Oui."))
    assert monde.s.questions.lire(ident2)["reponse"] == "Oui.\nComplément."


def test_la_meme_reponse_rapportee_deux_fois_ensemble_part_une_fois(monde):
    ident = poser(monde)
    avant = recus(monde)
    vrai = pont(monde).ecrire

    async def lent(*a, **k):
        await asyncio.sleep(0.3)  # Meta tarde : la seconde arrive avant que la première soit confirmée
        return await vrai(*a, **k)

    pont(monde).ecrire = lent

    async def ensemble():
        return await asyncio.gather(*(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE) for _ in range(2)), return_exceptions=True)

    etats = run(ensemble())
    assert etats.count("remise") == 1 and sum("en route" in str(e) for e in etats) == 1 and recus(monde) == [*avant, REPONSE]


def test_retenue_pour_un_oui_la_reponse_ne_part_pas_si_le_clone_a_repondu(monde):
    """Le gestionnaire répond sur WhatsApp, l'envoi attend son oui ; sa réponse validée dans le clone part avant."""
    ident = poser(monde)
    q = monde.s.questions.lire(ident)
    avant = recus(monde)
    envoi = {"question": ident, "vers": VISITEUR, "nom": q["nom"] or VISITEUR, "message": "Oui, samedi à 10 h.", "langue": "", "ouverte": True}
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "remise"
    dit = run(monde.s.executants["répondre à un visiteur"](GREG, "greg@agence.ch", {"envoi": envoi}))
    assert "réglée entre-temps" in dit and "pas parti" in dit
    assert recus(monde) == [*avant, REPONSE] and monde.s.questions.lire(ident)["reponse"] == REPONSE


def test_pendant_un_envoi_sur_whatsapp_la_reponse_du_clone_ne_part_pas(monde):
    ident = poser(monde)
    avant = recus(monde)
    vrai = pont(monde).ecrire
    du_pont = []

    async def lent(personne, texte, *a, **k):
        # Meta tarde : la porte rapporte la réponse du clone pendant que celle de WhatsApp est en route.
        if not du_pont:
            du_pont.append(None)  # une seule fois : si la réponse du clone partait, son propre envoi repasserait ici
            with pytest.raises(RuntimeError, match="en route"):
                await pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)
        return await vrai(personne, texte, *a, **k)

    pont(monde).ecrire = lent
    nom = monde.s.questions.lire(ident)["nom"] or VISITEUR
    r = run(monde.o["repondre_visiteur"](Tour(GREG, "g1"), question=ident, visiteur=nom, message="Oui, samedi à 10 h."))
    assert r.startswith("Transmis") and run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "deja"
    assert recus(monde) == [*avant, "Oui, samedi à 10 h."] and monde.s.questions.lire(ident)["reponse"] == "Oui, samedi à 10 h."


@pytest.mark.parametrize("canal", ["prepare", "retenu"])
def test_un_message_whatsapp_pendant_un_envoi_qui_echoue_ne_perd_pas_la_reponse_validee(monde, canal):
    """La réponse du clone est en route ; le gestionnaire écrit sur WhatsApp ; l'envoi du clone échoue. Son message n'est pas
    pris pour un complément, et la réponse validée repart au passage suivant de la porte."""
    ident = poser(monde)
    nom = monde.s.questions.lire(ident)["nom"] or VISITEUR
    avant, vrai, dits = recus(monde), pont(monde).ecrire, []

    async def echoue(*a, **k):
        pont(monde).ecrire = vrai
        assert ident not in [q["id"] for q in (await pont(monde).questions_du_contexte(GREG))[1]]
        if canal == "prepare":
            for x in ({"question": ident, "message": "Et le garage aussi."}, {"question": ident, "clore": True}, {"message": "Et le garage aussi."}):
                with pytest.raises(ValueError, match="en train de partir"):
                    await monde.o["repondre_visiteur"](Tour(GREG, "g1"), visiteur=nom, **x)
        else:  # retenu jusqu'au « oui », donné pendant l'envoi
            envoi = {"question": ident, "vers": VISITEUR, "nom": nom, "message": "Et le garage aussi.", "langue": "", "ouverte": False}
            dits.append(await monde.s.executants["répondre à un visiteur"](GREG, "greg@agence.ch", {"envoi": envoi}))
        raise RuntimeError("Meta 400")

    pont(monde).ecrire = echoue
    with pytest.raises(RuntimeError, match="Meta 400"):
        run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE))
    assert canal == "prepare" or "pas parti" in dits[0]
    assert recus(monde) == avant and monde.s.questions.lire(ident)["reponse"] is None
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "remise" and recus(monde) == [*avant, REPONSE]


def test_une_reponse_perdue_en_route_se_reprend_sur_whatsapp(monde):
    # Le serveur s'est arrêté au milieu, l'heure est passée : le message du gestionnaire répond, il n'est pas refusé.
    ident = poser(monde)
    nom = monde.s.questions.lire(ident)["nom"] or VISITEUR
    assert run(pont(monde)._prendre_la_question(ident, REPONSE))
    perdre(monde, ident)
    assert run(monde.o["repondre_visiteur"](Tour(GREG, "g1"), question=ident, visiteur=nom, message="Oui.")).startswith("Transmis")
    assert monde.s.questions.lire(ident)["reponse"] == "Oui."


def test_une_confirmation_perdue_ne_renvoie_la_reponse_qu_une_fois(monde):
    """Meta prend le message, puis la connexion se coupe : un second essai, jamais un troisième."""
    ident = poser(monde)
    avant, texte = recus(monde), monde.exp.texte

    async def sans_confirmation(*a, **k):
        await texte(*a, **k)
        raise httpx.ReadTimeout("coupé")

    monde.exp.texte = sans_confirmation
    for _ in range(2):
        with pytest.raises(httpx.ReadTimeout):
            run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE))
    assert monde.s.questions.lire(ident)["doutes"] == 2
    monde.exp.texte = texte
    au_courtier = len(monde.exp.pour(GREG, "texte"))
    for _ in range(3):
        assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "incertaine"
    # Le gestionnaire l'apprend, une seule fois, avec le texte à renvoyer s'il le veut.
    dits = [e[2] for e in monde.exp.pour(GREG, "texte")][au_courtier:]
    assert len(dits) == 1 and REPONSE in dits[0] and VISITEUR in dits[0] and "peut-être reçue" in dits[0]
    assert recus(monde) == [*avant, REPONSE, REPONSE] and monde.s.questions.lire(ident)["reponse"] is None
    # La question reste ouverte pour le gestionnaire ; répondue sur WhatsApp, elle est réglée.
    nom = monde.s.questions.lire(ident)["nom"] or VISITEUR
    assert run(monde.o["repondre_visiteur"](Tour(GREG, "g1"), question=ident, visiteur=nom, message="Oui.")).startswith("Transmis")
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "deja"


def test_un_refus_de_meta_n_est_pas_un_doute(monde):
    ident = poser(monde)
    avant, texte = recus(monde), monde.exp.texte

    async def refus(*a, **k):
        raise RuntimeError("Meta 400")

    monde.exp.texte = refus
    for _ in range(4):
        with pytest.raises(RuntimeError):
            run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE))
    monde.exp.texte = texte
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "remise" and recus(monde) == [*avant, REPONSE]


@pytest.mark.parametrize("canal", ["pont", "whatsapp"])
@pytest.mark.parametrize("erreur", [RuntimeError("base"), asyncio.CancelledError()])
def test_partie_puis_une_panne_apres_l_envoi_elle_ne_repart_pas(monde, canal, erreur):
    ident = poser(monde)
    nom = monde.s.questions.lire(ident)["nom"] or VISITEUR
    avant, vrai = recus(monde), pont(monde).ecrire

    async def puis_panne(*a, **k):
        await vrai(*a, **k)
        raise erreur

    pont(monde).ecrire = puis_panne

    async def envoyer():
        if canal == "pont":
            return await pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)
        return await monde.o["repondre_visiteur"](Tour(GREG, "g1"), question=ident, visiteur=nom, message=REPONSE)

    if isinstance(erreur, asyncio.CancelledError):
        with pytest.raises(asyncio.CancelledError):
            run(envoyer())
    else:
        assert run(envoyer()).startswith("remise" if canal == "pont" else "Ton message à")
    q = monde.s.questions.lire(ident)
    assert q["reponse"] == REPONSE and q["en_route"] is None and recus(monde) == [*avant, REPONSE]
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "deja"


@pytest.mark.parametrize("canal", ["pont", "whatsapp"])
@pytest.mark.parametrize("pannes", [2, 99])
def test_partie_puis_la_base_en_panne_elle_ne_repart_pas(monde, monkeypatch, canal, pannes):
    """L'envoi réussit, puis la base refuse la confirmation : réessayée ; abandonnée, le message est quand même dit parti."""
    ident = poser(monde)
    nom = monde.s.questions.lire(ident)["nom"] or VISITEUR
    avant, confirmer, essais = recus(monde), monde.s.questions.confirmer, []

    def en_panne(*a):
        essais.append(a)
        if len(essais) <= pannes:
            raise RuntimeError("base verrouillée")
        return confirmer(*a)

    async def sans_attendre(_):
        return None

    monkeypatch.setattr(monde.s.questions, "confirmer", en_panne)
    monkeypatch.setattr(pack.asyncio, "sleep", sans_attendre)
    if canal == "pont":
        assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "remise"
    else:
        assert run(monde.o["repondre_visiteur"](Tour(GREG, "g1"), question=ident, visiteur=nom, message=REPONSE)).startswith("Transmis")
    assert recus(monde) == [*avant, REPONSE] and len(essais) == 3
    assert (monde.s.questions.lire(ident)["en_route"] is None) is (pannes == 2)


@pytest.mark.parametrize("annulations", [1, 2])
def test_annule_pendant_la_confirmation_elle_ne_repart_pas(monde, monkeypatch, annulations):
    ident = poser(monde)
    avant, confirmer = recus(monde), monde.s.questions.confirmer

    async def annuler():
        boucle, commencee = asyncio.get_running_loop(), asyncio.Event()

        def lente(*a):
            boucle.call_soon_threadsafe(commencee.set)
            time.sleep(0.2)
            if len(essais := lente.essais) < 1:
                essais.append(1)
                raise RuntimeError("base verrouillée")
            return confirmer(*a)

        lente.essais = []
        monkeypatch.setattr(monde.s.questions, "confirmer", lente)
        tache = asyncio.ensure_future(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE))
        await commencee.wait()
        for _ in range(annulations):
            tache.cancel()
            await asyncio.sleep(0.02)
        with pytest.raises(asyncio.CancelledError):
            await tache
        await asyncio.sleep(1)  # l'écriture finit seule

    run(annuler())
    q = monde.s.questions.lire(ident)
    assert q["reponse"] == REPONSE and q["en_route"] is None and recus(monde) == [*avant, REPONSE]


@pytest.mark.parametrize("panne", [RuntimeError("Meta 400"), httpx.ReadTimeout("coupé")])
def test_l_avis_au_gestionnaire_se_refait_jusqu_a_partir(monde, panne):
    ident = poser(monde)
    for _ in range(2):
        monde.s.questions.douter(ident)
    vrai, envois = pont(monde).ecrire, []

    async def refus(*a, **k):
        raise panne

    async def suivre(*a, **k):
        envois.append(a)
        return await vrai(*a, **k)

    pont(monde).ecrire = refus
    for _ in range(2):
        with pytest.raises(type(panne)):
            run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE))
    pont(monde).ecrire = suivre
    for _ in range(2):
        assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "incertaine"
    # Une seule fois, au gestionnaire ; trois variables, comme les autres messages de cet usage (le modèle de Meta les compte).
    assert len(envois) == 1 and envois[0][0] == GREG and envois[0][2] == "demande" and len(envois[0][3]) == 3


def test_l_avis_au_gestionnaire_nomme_le_visiteur_comme_une_personne_le_lit(monde):
    """Le courtier lit le nom avec ses emojis et ses chevrons simples, dans l'avis et dans les variables du modèle de Meta."""
    nom = "Anna ❤\ufe0f ‹Keller›"
    ident = monde.s.questions.poser(VISITEUR, GREG, "Une visite ?", "", "fr", None, nom)
    for _ in range(2):
        monde.s.questions.douter(ident)
    envois = []

    async def noter(*a, **k):
        envois.append(a)

    pont(monde).ecrire = noter
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "incertaine"
    (_, texte, _, variables), = envois
    assert f"ta réponse à {nom}, {VISITEUR}" in texte and variables[1] == nom


def test_les_doutes_ne_comptent_que_les_envois_du_pont(monde):
    # Deux réponses dictées sur WhatsApp, perdues dans un arrêt du serveur : celle du clone n'est jamais partie, elle part.
    ident = poser(monde)
    for texte in ("Un.", "Deux."):
        assert run(pont(monde)._prendre_la_question(ident, texte))
        perdre(monde, ident)
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "remise"
    # Le pont, lui, garde son doute quand le serveur s'arrête au milieu, sans que rien l'écrive après coup.
    ident2 = poser(monde, "Et en avril ?", "avril", "v2")
    for n in (1, 2):
        assert monde.s.questions.repondre_si_ouverte(ident2, REPONSE, time.time() - 1, True)
        monde.s.questions.rouvrir_perdues(time.time(), ident2)
        assert monde.s.questions.lire(ident2)["doutes"] == n
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident2), REPONSE)) == "incertaine"


def test_sur_whatsapp_un_depart_incertain_est_dit(monde):
    ident = poser(monde)
    nom = monde.s.questions.lire(ident)["nom"] or VISITEUR

    async def coupe(*a, **k):
        raise httpx.ReadTimeout("coupé")

    monde.exp.texte = coupe
    r = run(monde.o["repondre_visiteur"](Tour(GREG, "g1"), question=ident, visiteur=nom, message="Oui."))
    assert "peut-être arrivé" in r and "ne le renvoie que si" in r and monde.s.questions.lire(ident)["reponse"] is None


def test_sur_whatsapp_un_envoi_en_echec_laisse_la_question_ouverte(monde):
    ident = poser(monde)
    suivi = monde.s.questions.lire(ident)["prevenir"]

    async def panne(*a, **k):
        raise RuntimeError("Meta ne répond pas")

    pont(monde).ecrire = panne
    nom = monde.s.questions.lire(ident)["nom"] or VISITEUR
    with pytest.raises(RuntimeError):
        run(monde.o["repondre_visiteur"](Tour(GREG, "g1"), question=ident, visiteur=nom, message="Oui, samedi à 10 h."))
    q = monde.s.questions.lire(ident)
    assert q["reponse"] is None and q["prevenir"] == suivi and suivi is not None


def test_la_reponse_ne_vaut_que_pour_le_gestionnaire_d_aujourd_hui(monde):
    ident = poser(monde)
    ancien = ref(monde, ident)
    # Le compte de ce numéro passe à un successeur : la question se dépose chez le clone du nouveau, sous un autre `ref`,
    # et la réponse validée dans le clone de l'ancien ne part plus.
    monde.personnes.gestionnaires[GREG] = "successeur@agence.ch"
    lot = run(pont(monde).questions_du_pont(time.time()))
    assert [(q["ref"], q["gestionnaire"]) for q in lot["ouvertes"]] == [(ref(monde, ident), "successeur@agence.ch")]
    assert ref(monde, ident) != ancien and ancien not in lot["closes"]
    avant = recus(monde)
    assert run(pont(monde).repondre_par_le_pont(ancien, REPONSE)) == "inconnue" and recus(monde) == avant
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "remise"


def test_une_question_trop_ancienne_ou_un_visiteur_bloque(monde):
    ident = poser(monde)
    avant = recus(monde)
    # Bloqué depuis sa question : elle se ferme chez le clone, et rien ne lui part.
    monde.bloques.bloquer(VISITEUR, GREG)
    assert run(pont(monde).questions_du_pont(time.time())) == {"ouvertes": [], "closes": [ref(monde, ident)]}
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "deja"
    assert recus(monde) == avant and monde.s.questions.lire(ident)["reponse"] is None
    monde.bloques.debloquer(VISITEUR)
    # Passé cinq jours, une carte de clone n'existe plus : une réponse rapportée si tard ne part pas.
    reculer(monde, ident, pack.CLOSES_DU_PONT + 60)
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "inconnue" and recus(monde) == avant
    # Son visiteur bloqué : rien n'était à envoyer. Une autre réponse en route : son issue d'abord.
    monde.bloques.bloquer(VISITEUR, GREG)
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "deja"
    monde.bloques.debloquer(VISITEUR)
    assert monde.s.questions.repondre_si_ouverte(ident, REPONSE, time.time() + 60)
    with pytest.raises(RuntimeError, match="déjà en route"):
        run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE))
    monde.s.questions.rendre(ident, REPONSE)
    # Prise et jamais confirmée, sa réponse est perdue aussi.
    assert monde.s.questions.repondre_si_ouverte(ident, REPONSE, time.time() - 1)
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "inconnue"
    monde.s.questions.rouvrir_perdues(time.time(), ident)
    reculer(monde, ident, -120)
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "remise"
    # Déjà répondue, elle le reste après cinq jours : la porte n'a rien à signaler.
    reculer(monde, ident, pack.CLOSES_DU_PONT + 60)
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), REPONSE)) == "deja"


def test_la_langue_du_visiteur_et_les_signes_invisibles(monde):
    # La langue de la question va au clone telle quelle (deux lettres) : il rédige dans celle du visiteur.
    for langue, attendue in (("de", "de"), ("fr-CH", "fr"), ("EN", "en"), ("", "fr"), ("x1", "fr")):
        ident = monde.s.questions.poser(VISITEUR, GREG, f"Frage {langue} ?", "", langue, None)
        assert run(pont(monde).questions_du_pont(time.time()))["ouvertes"][-1]["langue"] == attendue, langue
        monde.s.questions.repondre(ident, None, True)
    # Ce qui part est ce qui se lit : ni largeur nulle, ni sens d'écriture forcé, ni signe « tag », ni signe de contrôle.
    ident = poser(monde)
    avant = recus(monde)
    piege = "Oui\u200b, elle est\u202e libre\x00\U000e0041.\r\nÀ samedi."
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ident), piege)) == "remise"
    assert recus(monde) == [*avant, "Oui, elle est libre.\nÀ samedi."]
    # Ni un signe qui ne se dessine pas sans être un format, ni des espaces qui porteraient un message.
    caches = "Oui\u3164\u115f\uffa0\u2800\u034f\u17b4, elle\u2003est\u00a0 libre. \t\n\n\n\nÀ\u2009samedi."
    assert pack.texte_du_pont(caches) == "Oui, elle est libre.\n\nÀ samedi."
    with pytest.raises(ValueError, match="vide"):
        run(pont(monde).repondre_par_le_pont(ref(monde, poser(monde, "Et en mai ?", "mai", "v3")), "\u200b\u202e\u3164"))


def test_les_routes_internes(tmp_path):
    monde = Monde(f"sqlite:///{tmp_path}/fsp.db")
    app, *_ = serveur(tmp_path, relations=monde.relations)
    monde.conversations()
    ident = poser(monde)
    interne = {"x-megga-interne": "interne"}
    with TestClient(app) as t:
        # Le jeton interne, comme les autres routes de la porte.
        assert t.get("/interne/pont/questions").status_code == 401
        assert t.get("/interne/pont/questions", headers={"x-megga-interne": "faux"}).status_code == 401
        le_ref = ref(monde, ident)
        assert t.post("/interne/pont/reponse", json={"ref": le_ref, "reponse": REPONSE}).status_code == 401
        r = t.get("/interne/pont/questions", headers=interne)
        assert r.status_code == 200 and [q["ref"] for q in r.json()["ouvertes"]] == [le_ref] and r.json()["closes"] == []
        for corps in ({"ref": le_ref}, {"ref": le_ref, "reponse": ""}, {"ref": le_ref, "reponse": 3}, {"ref": le_ref, "reponse": "x" * 1501},
                      {"ref": le_ref, "reponse": "\u200b"}):
            assert t.post("/interne/pont/reponse", json=corps, headers=interne).status_code == 400, corps
        # Un `ref` qui n'en a pas la forme n'atteint pas la base ; l'identifiant court seul n'en est pas un.
        fin = le_ref.partition(".")[2]
        for corps in ({"reponse": REPONSE}, {"ref": f"a b.{fin}", "reponse": REPONSE}, {"ref": f"../x.{fin}", "reponse": REPONSE},
                      {"ref": ident, "reponse": REPONSE}, {"id": ident, "reponse": REPONSE}, {"ref": f"ABCDEFGHI.{fin}", "reponse": REPONSE},
                      {"ref": le_ref.rpartition(".")[0], "reponse": REPONSE}):
            assert t.post("/interne/pont/reponse", json=corps, headers=interne).status_code == 404, corps
        assert monde.s.questions.lire(ident)["reponse"] is None
        assert t.post("/interne/pont/reponse", json={"ref": "ZZZ.1766400000.00000000", "reponse": REPONSE}, headers=interne).json() == {"etat": "inconnue"}
        # L'envoi échoue : 503, sans le texte de l'erreur (il peut porter celui de Meta), et la question reste ouverte.
        vrai = pont(monde).ecrire

        async def panne(*a, **k):
            raise RuntimeError("Meta 400 : le corps de Meta")

        pont(monde).ecrire = panne
        r = t.post("/interne/pont/reponse", json={"ref": le_ref, "reponse": REPONSE}, headers=interne)
        assert r.status_code == 503 and r.json()["incertain"] is False and "Meta" not in r.text and monde.s.questions.lire(ident)["reponse"] is None

        async def coupe(*a, **k):
            raise httpx.ReadTimeout("coupé")

        pont(monde).ecrire = coupe
        r = t.post("/interne/pont/reponse", json={"ref": le_ref, "reponse": REPONSE}, headers=interne)
        assert r.status_code == 503 and r.json()["incertain"] is True
        pont(monde).ecrire = vrai
        assert t.post("/interne/pont/reponse", json={"ref": le_ref, "reponse": REPONSE}, headers=interne).json() == {"etat": "remise"}
        assert t.post("/interne/pont/reponse", json={"ref": le_ref, "reponse": REPONSE}, headers=interne).json() == {"etat": "deja"}
        assert t.get("/interne/pont/questions", headers=interne).json() == {"ouvertes": [], "closes": [le_ref]}
    # Partie une seule fois, par les conversations du client (leur expéditeur est celui du monde).
    assert recus(monde).count(REPONSE) == 1
    # Un client sans passage à l'humain (ni rôles ni gestion) : rien à déposer, et aucune réponse ne se rend.
    (tmp_path / "b").mkdir()
    app2, *_ = serveur(tmp_path / "b")
    with TestClient(app2) as t:
        assert t.get("/interne/pont/questions", headers=interne).json() == {"ouvertes": [], "closes": []}
        assert t.post("/interne/pont/reponse", json={"ref": le_ref, "reponse": REPONSE}, headers=interne).status_code == 404


def test_un_ref_ne_se_reutilise_jamais(tmp_path):
    """L'identifiant court d'une question se libère après un mois : repris par une autre question, il ne mène pas la
    réponse de l'ancienne au nouveau visiteur. C'est l'heure, dans le `ref`, qui les sépare."""
    from noyau import stockage

    monde = Monde(f"sqlite:///{tmp_path}/fsp.db")
    monde.conversations()
    ancienne = poser(monde)
    vieux = ref(monde, ancienne)
    # Un mois plus tard, l'ancienne est effacée et son identifiant ressert pour une autre question.
    t = monde.s.questions._t
    with stockage.ecriture(monde.s.questions._e) as c:
        c.execute(stockage.update(t).where(t.c.id == ancienne).values(cree=time.time() + 60, question="Une autre question.", reponse=None))
    assert ref(monde, ancienne) != vieux
    avant = recus(monde)
    assert run(pont(monde).repondre_par_le_pont(vieux, REPONSE)) == "inconnue"
    assert recus(monde) == avant and monde.s.questions.lire(ancienne)["reponse"] is None
    assert run(pont(monde).repondre_par_le_pont(ref(monde, ancienne), REPONSE)) == "remise"


# « Envoyer », dans le panneau de la gestion : la troisième voie d'une réponse, tenue par la même prise


def au_panneau(p, t):
    """Une réponse préparée dans le panneau, qui attend « Envoyer » : la question, son `ref`, et l'heure de l'envoi."""
    ident = p.m.s.questions.poser(VISITEUR, GREG, QUESTION, "la villa", "fr", time.time() + 3600, "Anna Essai")
    assert p.repondre(t, question=ident, visiteur="Anna Essai", message="Oui, samedi.").startswith("À confirmer")
    return ident, ref(p.m, ident), p.lu(t)["quand"]


def test_au_panneau_la_reponse_du_clone_arrivee_pendant_l_envoi_ne_part_pas(tmp_path):
    p = Panneau(tmp_path)
    with TestClient(p.app) as t:
        ident, le_ref, quand = au_panneau(p, t)
        texte, etats = p.exp.texte, []

        async def pendant(*a, **k):
            if not etats:
                etats.append("en route")
                with pytest.raises(RuntimeError, match="en route"):
                    await pont(p.m).repondre_par_le_pont(le_ref, REPONSE)
            await texte(*a, **k)

        p.exp.texte = pendant
        assert geste(t, {"geste": "envoyer", "quand": quand}).json()["etat"] == "envoye"
        # Rapportée de nouveau par la porte, une fois l'envoi confirmé : « deja ».
        etats.append(t.portal.call(pont(p.m).repondre_par_le_pont, le_ref, REPONSE))
    assert etats == ["en route", "deja"]
    assert [e[2] for e in p.recus(VISITEUR)] == ["Oui, samedi."] and p.m.s.questions.lire(ident)["reponse"] == "Oui, samedi."


@pytest.mark.parametrize("perdue", [True, False])
def test_au_panneau_apres_un_envoi_arrete_en_route(tmp_path, perdue):
    p = Panneau(tmp_path)
    with TestClient(p.app) as t:
        ident, _, quand = au_panneau(p, t)
        assert t.portal.call(pont(p.m)._prendre_la_question, ident, "Oui, samedi.")
        if perdue:
            perdre(p.m, ident)
        etat = geste(t, {"geste": "envoyer", "quand": quand}).json()
    # Perdue : la question se reprend, et le message part. Encore en route : rien ne part en plus.
    assert (etat.get("etat") == "envoye") is perdue
    assert [e[2] for e in p.recus(VISITEUR)] == (["Oui, samedi."] if perdue else [])


def test_au_panneau_une_question_deja_reglee_par_le_clone_ne_repart_pas(tmp_path):
    p = Panneau(tmp_path)
    with TestClient(p.app) as t:
        ident, le_ref, quand = au_panneau(p, t)
        assert t.portal.call(pont(p.m).repondre_par_le_pont, le_ref, REPONSE) == "remise"
        assert geste(t, {"geste": "envoyer", "quand": quand}).json()["etat"] != "envoye"
    assert [e[2] for e in p.recus(VISITEUR)] == [REPONSE] and p.m.s.questions.lire(ident)["reponse"] == REPONSE


def test_au_panneau_un_envoi_en_echec_rouvre_la_question(tmp_path):
    p = Panneau(tmp_path)
    with TestClient(p.app) as t:
        ident, le_ref, quand = au_panneau(p, t)
        suivi = p.m.s.questions.lire(ident)["prevenir"]
        texte = p.exp.texte

        async def panne(*a, **k):
            raise RuntimeError("Meta ne répond pas")

        p.exp.texte = panne
        assert geste(t, {"geste": "envoyer", "quand": quand}).json().get("etat") != "envoye"
        q = p.m.s.questions.lire(ident)
        assert q["reponse"] is None and q["prevenir"] == suivi and p.recus(VISITEUR) == []
        # Le clone peut encore y répondre : la question n'est pas restée prise par un envoi qui n'est pas parti.
        p.exp.texte = texte
        assert t.portal.call(pont(p.m).repondre_par_le_pont, le_ref, REPONSE) == "remise"
    assert [e[2] for e in p.recus(VISITEUR)] == [REPONSE]
