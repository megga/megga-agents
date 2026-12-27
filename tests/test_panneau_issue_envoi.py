"""L'issue d'un envoi, connue du panneau de la gestion (GET et POST /site/envoi, 23.12.2026) : une réponse perdue se
retrouve, un envoi en route ou coupé se dit, et « Envoyer » marche tant que la ligne est affichée. Numéros et noms d'essai
seulement."""

import asyncio
import concurrent.futures
import contextlib
import inspect
import json
import re
import threading
import time

import httpx
import pytest
import test_site_conversation
from fastapi.testclient import TestClient
from test_app import attendre
from test_lot7_4 import CONF_WA, GREG, MARC, VISITEUR, Tour, _fiche_composee, run
from test_panneau_envois_retenus import PAUL, RIEN, Panneau, poser, prepare
from test_site_conversation import CLIENT, appeler, geste, preparer

from noyau import config as configuration, effacement, whatsapp
from packs.immobilier import reseau, visiteurs
from packs.immobilier.gestion import Gestion

MINUTE, JOUR = 60, 86_400
AUTRE = "+41790000020"
TOUT = {"nom": "Paul Essai", "numero": CLIENT, "slug": "cologny-villa-lac", "document": True}


@pytest.fixture
def p(tmp_path):
    p = Panneau(tmp_path)
    p.contacts.noter(CLIENT, time.time() - 60)
    return p


@pytest.fixture
def horloge(monkeypatch):
    """`horloge(secondes)` avance l'heure de tout le processus."""
    vraie, avance = time.time, [0.0]
    monkeypatch.setattr(time, "time", lambda: vraie() + avance[0])

    def avancer(secondes):
        avance[0] += secondes

    return avancer


def route(t):
    r = appeler(t, "GET", "/site/envoi")
    assert r.status_code == 200, r.text
    return r.json()


def faire(t, g, quand):
    r = geste(t, {"geste": g, "quand": quand})
    assert r.status_code == 200, r.text
    return r.json()


def gardes(p):
    """Tout ce que la base garde des envois de Greg."""
    cles = (visiteurs.PREPARE, visiteurs.EN_COURS, visiteurs.ISSUE)
    return json.dumps([p.m.etats.lire(GREG, c) for c in cles], ensure_ascii=False)


@contextlib.contextmanager
def lever(exp, e):
    """Le temps du bloc, l'envoi d'un texte lève `e`."""
    texte = exp.texte

    async def leve(*a, **k):
        raise e

    exp.texte = leve
    try:
        yield
    finally:
        exp.texte = texte


@contextlib.contextmanager
def en_route(p, lancer):
    """`lancer()` dans un fil, arrêté sur l'envoi du texte le temps du bloc ; rend la liste où sa réponse arrive."""
    entre, libre, texte, rendu = threading.Event(), threading.Event(), p.exp.texte, []

    async def lent(*a, **k):
        entre.set()
        while not libre.is_set():
            await asyncio.sleep(0.01)
        await texte(*a, **k)

    p.exp.texte = lent
    fil = threading.Thread(target=lambda: rendu.append(lancer()))
    fil.start()
    assert entre.wait(5)
    try:
        yield rendu
    finally:
        libre.set()
        fil.join(10)
        p.exp.texte = texte


def arreter(p, lancer):
    """Le processus s'arrête au milieu de l'envoi : rien de ce qui suit le départ ne tourne, sauf les finally."""
    with lever(p.exp, asyncio.CancelledError()), pytest.raises((asyncio.CancelledError, concurrent.futures.CancelledError)):
        lancer()


def confirmer(t, p, par, quand):
    """L'envoi, par le geste ou au oui dans la conversation."""
    if par == "panneau":
        return lambda: faire(t, "envoyer", quand)
    return lambda: p.outil(t, "confirmer_envoi", Tour(GREG, "g2"))


# La réponse du geste se perd


def test_la_reponse_perdue_puis_envoyer_puis_annuler(p):
    with TestClient(p.app) as t:
        q, avant = preparer(p.app)["quand"], time.time()
        assert route(t)["envoi"]["depart"] is None and route(t)["issue"] is None
        assert faire(t, "envoyer", q) == {"etat": "envoye", **TOUT}  # cette réponse n'arrive pas à la gestion
        issue = route(t)["issue"]
        assert issue == {"quand": q, "etat": "envoye", **TOUT, "par": "panneau", "fini": issue["fini"]}
        assert avant <= issue["fini"] <= time.time()
        # Le même geste, puis « Annuler » : rien ne part, rien ne s'efface, l'issue est rendue.
        assert faire(t, "envoyer", q) == faire(t, "annuler", q) == {**issue, "deja": True}
        assert route(t) == {"envoi": None, "issue": issue}
        assert faire(t, "envoyer", q - 5) == RIEN  # un autre envoi, inconnu
        t.portal.call(attendre(p.app))
    assert [e[0] for e in p.recus(CLIENT)] == ["texte", "document"]


def test_l_issue_ne_garde_ni_le_texte_ni_la_fiche(p):
    regler = lambda **g: setattr(p.m.s.gestion, "reglage", p.m.s.gestion.reglage.model_copy(update=g))  # noqa: E731
    regler(panneau=True)
    with TestClient(p.app) as t:
        faire(t, "envoyer", preparer(p.app, recherche="r00000000a2")["quand"])
        assert route(t)["issue"]["recherche"] == "r00000000a2"
        t.portal.call(attendre(p.app))
        assert not [x for x in ("Bonjour Paul.", "MEDIA1", "villa-cologny.pdf") if x in gardes(p)]
        # Le panneau éteint : plus de recherche visée, comme dans la réponse du geste.
        regler(panneau=False)
        assert "recherche" not in route(t)["issue"]


# En cours


@pytest.mark.parametrize("par", ["panneau", "fil"])
def test_en_cours_pendant_l_envoi(p, par):
    p.m.site.acces["cologny-villa-lac"] = {"prive": True, "motDePasse": "Lac-2026"}
    with TestClient(p.app) as t:
        q = preparer(p.app, secret="cologny-villa-lac")["quand"]
        envoi = route(t)["envoi"]
        with en_route(p, confirmer(t, p, par, q)):
            assert route(t) == {"envoi": {**envoi, "depart": "en_cours"}, "issue": None}  # la ligne reste, entière
            en_cours = {"quand": q, "etat": "en_cours", **TOUT, "par": par, "fini": None, "deja": True}
            assert faire(t, "envoyer", q) == faire(t, "annuler", q) == en_cours
            assert "Lac-2026" not in gardes(p)
        assert route(t)["envoi"] is None
        assert (route(t)["issue"]["etat"], route(t)["issue"]["par"]) == ("envoye", par)
        t.portal.call(attendre(p.app))
    assert [e[0] for e in p.recus(CLIENT)] == ["texte", "texte", "document"]


def test_un_autre_prepare_pendant_l_envoi(p):
    """L'envoi préparé passe d'abord ; celui en route se retrouve par son `quand`."""
    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]
        with en_route(p, lambda: faire(t, "envoyer", q)):
            preparer(p.app, nom="Marie Essai", quand=q + 1)
            assert (route(t)["envoi"]["nom"], route(t)["envoi"]["depart"]) == ("Marie Essai", None)
            assert faire(t, "envoyer", q)["etat"] == "en_cours"
        assert (route(t)["envoi"]["nom"], route(t)["issue"]["nom"]) == ("Marie Essai", "Paul Essai")
        t.portal.call(attendre(p.app))


# Un processus arrêté au milieu


@pytest.mark.parametrize("par", ["panneau", "fil"])
@pytest.mark.parametrize("relu", [True, False])
def test_un_processus_arrete_au_milieu(p, horloge, par, relu):
    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]
        envoi = route(t)["envoi"]
        arreter(p, confirmer(t, p, par, q))
        assert route(t)["envoi"]["depart"] == "en_cours" and faire(t, "envoyer", q)["etat"] == "en_cours"
        horloge(visiteurs.EN_COURS_MAX + 1)
        if relu:
            assert route(t) == {"envoi": {**envoi, "depart": "incertain"}, "issue": None}
        assert faire(t, "envoyer", q) == {"etat": "envoye", **TOUT}
        t.portal.call(attendre(p.app))
    assert [e[0] for e in p.recus(CLIENT)] == ["texte", "document"]


@pytest.mark.parametrize("quand_annule", ["avant", "apres"])
def test_un_processus_arrete_puis_un_autre_envoi_prepare(p, horloge, quand_annule):
    """Un autre a été préparé depuis : l'envoi arrêté ne revient pas, même une fois l'autre annulé."""
    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]
        route(t)
        arreter(p, lambda: faire(t, "envoyer", q))
        preparer(p.app, nom="Marie Essai", quand=q + 1)
        if quand_annule == "apres":
            horloge(visiteurs.EN_COURS_MAX + 1)
            assert route(t)["envoi"]["nom"] == "Marie Essai"
        assert faire(t, "annuler", q + 1)["etat"] == "annule"
        horloge(visiteurs.EN_COURS_MAX + 1)
        assert route(t)["envoi"] is None and faire(t, "envoyer", q)["etat"] == "aucun"
    assert p.recus(CLIENT) == []


def test_un_envoi_de_whatsapp_arrete_au_milieu_expire(p, horloge):
    """Jamais rendu par la route : arrêté au milieu, il expire comme les autres et ne surgit pas ensuite."""
    with TestClient(p.app) as t:
        preparer(p.app)
        arreter(p, lambda: p.outil(t, "confirmer_envoi", Tour(GREG, "g2"), panneau_ouvert=False))
        horloge(16 * MINUTE)
        assert route(t) == {"envoi": None, "issue": None}


def test_le_meme_oui_repris_apres_un_arret_ne_renvoie_rien(p, horloge):
    """La boîte durable rejoue le « oui » interrompu, sous le même tour : l'envoi, peut-être parti, attend un nouveau oui."""
    def oui(tour):
        return p.outil(t, "confirmer_envoi", Tour(GREG, tour), panneau_ouvert=False)

    with TestClient(p.app) as t:
        preparer(p.app)
        arreter(p, lambda: oui("g2"))
        horloge(visiteurs.EN_COURS_MAX + 1)
        with pytest.raises(ValueError, match="pas encore répondu"):
            oui("g2")
        assert p.recus(CLIENT) == []
        assert oui("g3").startswith("Message envoyé à Paul Essai")
        t.portal.call(attendre(p.app))


DOUTE = "envoi à Paul Essai, +41790000090 est en route, ou peut-être déjà parti"


@pytest.mark.parametrize("minutes", [1, 7, 16])
def test_le_oui_rejoue_apres_un_arret_dit_le_doute(p, horloge, minutes):
    """Que le précédent soit encore en route, revenu incertain ou trop vieux, le modèle l'apprend avant de le préparer de nouveau."""
    with TestClient(p.app) as t:
        preparer(p.app)
        arreter(p, lambda: p.outil(t, "confirmer_envoi", Tour(GREG, "g2"), panneau_ouvert=False))
        horloge(minutes * MINUTE)
        with pytest.raises(ValueError, match=re.escape(DOUTE)) as rejoue:
            p.outil(t, "confirmer_envoi", Tour(GREG, "g2"), panneau_ouvert=False)
        assert "le préparer de nouveau" in str(rejoue.value)
        if minutes == 16:  # un autre oui, trop tard : rien n'affirme que rien n'est parti
            with pytest.raises(ValueError, match="plus de 15 minutes") as tard:
                p.outil(t, "confirmer_envoi", Tour(GREG, "g3"), panneau_ouvert=False)
            assert DOUTE in str(tard.value) and "rien n'est parti" not in str(tard.value)
    assert p.recus(CLIENT) == []


def test_le_oui_rejoue_apres_le_depart_dit_qu_il_est_parti(p, horloge):
    """L'arrêt vient après l'envoi, avant la réponse de l'agent : le même oui repris ne le fait pas préparer une seconde fois."""
    with TestClient(p.app) as t:
        preparer(p.app)
        p.outil(t, "confirmer_envoi", Tour(GREG, "g2"), panneau_ouvert=False)
        with pytest.raises(ValueError, match=re.escape("à Paul Essai, +41790000090 est déjà parti")):
            p.outil(t, "confirmer_envoi", Tour(GREG, "g2"), panneau_ouvert=False)
        horloge(16 * MINUTE)
        with pytest.raises(ValueError, match="prépare-le d'abord"):
            p.outil(t, "confirmer_envoi", Tour(GREG, "g3"), panneau_ouvert=False)
        t.portal.call(attendre(p.app))
    assert [e[0] for e in p.recus(CLIENT)] == ["texte", "document"]


@pytest.mark.parametrize("ouvert", [True, False], ids=["panneau", "whatsapp"])
@pytest.mark.parametrize("minutes", [0, 7, 16])
def test_preparer_de_nouveau_apres_un_arret_dit_le_doute(p, horloge, minutes, ouvert):
    """À la même destinataire seulement, une fois ; le nouvel envoi part à son oui."""
    def ecrire_a(numero, tour):
        return p.outil(t, "envoyer_a_un_contact", numero, Tour(GREG, tour), texte="Bonjour Paul, encore.", panneau_ouvert=ouvert)

    with TestClient(p.app) as t:
        preparer(p.app)
        arreter(p, lambda: p.outil(t, "confirmer_envoi", Tour(GREG, "g2"), panneau_ouvert=ouvert))
        horloge(minutes * MINUTE)
        assert DOUTE in ecrire_a(CLIENT, "g3")
        if minutes:  # une retouche : c'est déjà dit
            assert "parti" not in ecrire_a(CLIENT, "g4").split("--- fin du message ---")[1]
        p.contacts.noter(CLIENT, time.time())
        assert p.outil(t, "confirmer_envoi", Tour(GREG, "g5"), panneau_ouvert=ouvert).startswith("Message envoyé à ")
        assert DOUTE not in ecrire_a(AUTRE, "g6")
        t.portal.call(attendre(p.app))
    assert p.recus(CLIENT) == [("texte", CLIENT, "Bonjour Paul, encore.")]


def test_le_doute_ne_cache_pas_l_envoi_remplace(p):
    """Un envoi à Paul en route, un autre préparé pour Marie, puis de nouveau Paul : l'un est remplacé, l'autre peut-être parti."""
    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]
        arreter(p, lambda: faire(t, "envoyer", q))
        p.outil(t, "envoyer_a_un_contact", AUTRE, Tour(GREG, "g3"), texte="Bonjour Marie.")
        r = p.outil(t, "envoyer_a_un_contact", CLIENT, Tour(GREG, "g4"), texte="Bonjour Paul.")
    assert f"L'envoi préparé avant pour {AUTRE} est remplacé : il n'est pas parti. Dis-le." in r and DOUTE in r


def test_preparer_de_nouveau_apres_une_coupure_dit_le_doute(p):
    """Au oui, l'essai coupé n'est pas remis : seule son issue garde le doute."""
    with TestClient(p.app) as t:
        preparer(p.app)
        with lever(p.exp, httpx.ReadTimeout("")), pytest.raises(httpx.ReadTimeout):
            p.outil(t, "confirmer_envoi", Tour(GREG, "g2"))
        dits = [p.outil(t, "envoyer_a_un_contact", CLIENT, Tour(GREG, f"g{i}"), texte="Bonjour Paul.") for i in (3, 4)]
        assert [DOUTE in dit for dit in dits] == [True, False]


def test_un_oui_ne_vaut_qu_un_essai(p):
    """Coupée en route, la réponse reste préparée : le modèle ne la renvoie pas de lui-même dans le même tour."""
    poser(p.m)
    with TestClient(p.app) as t:
        p.repondre(t)
        with lever(p.exp, httpx.ReadTimeout("")), pytest.raises(httpx.ReadTimeout):
            p.outil(t, "confirmer_envoi", Tour(GREG, "g2"))
        with pytest.raises(ValueError, match="pas encore répondu"):
            p.outil(t, "confirmer_envoi", Tour(GREG, "g2"))
        assert p.recus(VISITEUR) == []
        assert p.outil(t, "confirmer_envoi", Tour(GREG, "g3")).startswith("Transmis à Anna Essai")
        t.portal.call(attendre(p.app))


def test_un_processus_arrete_au_milieu_chez_un_partenaire(p, horloge):
    ident = p.demande()
    with TestClient(p.app) as t:
        p.au_partenaire(t)
        q = p.lu(t)["quand"]
        arreter(p, lambda: faire(t, "envoyer", q))
        horloge(visiteurs.EN_COURS_MAX + 1)
        assert p.lu(t)["depart"] == "incertain"
        # Son choix était resté retenu, « en cours » : le nouvel essai le reprend.
        assert faire(t, "envoyer", q)["etat"] == "envoye"
        t.portal.call(attendre(p.app))
    x = p.m.s.reseau.lire(ident)["propositions"][0]
    assert (x["choix"], x["etat"]) == ("lignes", "livree") and len(p.recus(MARC)) == 1


def test_un_choix_en_route_sur_whatsapp_ne_se_reprend_pas(p):
    ident = p.demande()
    with TestClient(p.app) as t:
        p.au_partenaire(t)
        q = p.lu(t)["quand"]
        with lever(p.exp, httpx.ReadTimeout("")):
            assert faire(t, "envoyer", q)["etat"] == "incertain"
        assert p.m.s.reseau.reserver(ident, 0, "partenaire")["ok"]
        assert faire(t, "envoyer", q)["etat"] == "change"
    assert p.recus(MARC) == [] and p.m.s.reseau.lire(ident)["propositions"][0]["choix"] == "partenaire"


# Coupé après le départ, refusé par Meta, jamais ouvert

ARRETS = {
    "refus de Meta": (RuntimeError("Meta 400 refus d'essai"), "echec"),
    "connexion refusée": (httpx.ConnectError("refusée"), "echec"),
    "connexion jamais ouverte": (httpx.ConnectTimeout(""), "echec"),
    "panne de Meta": (whatsapp.PanneMeta("Meta 502"), "incertain"),
    "sans réponse": (httpx.ReadTimeout(""), "incertain"),
    "coupée": (httpx.RemoteProtocolError("coupée"), "incertain"),
}


@pytest.mark.parametrize("cas", ARRETS)
@pytest.mark.parametrize("qui", ["contact", "visiteur", "partenaire"])
def test_une_coupure_n_est_pas_un_refus(p, qui, cas):
    e, etat = ARRETS[cas]
    with TestClient(p.app) as t:
        if qui == "contact":
            preparer(p.app, document=None)
        elif qui == "visiteur":
            poser(p.m)
            p.repondre(t)
        else:
            p.demande()
            p.au_partenaire(t)
        envoi = route(t)["envoi"]
        q = envoi["quand"]
        with lever(p.exp, e):
            assert faire(t, "envoyer", q)["etat"] == etat
        assert route(t) == {"envoi": {**envoi, "depart": None if etat == "echec" else "incertain"}, "issue": None}
        assert faire(t, "envoyer", q)["etat"] == "envoye"  # le même geste réessaie
        assert route(t)["issue"]["etat"] == "envoye" and "incertain" not in route(t)["issue"]
        t.portal.call(attendre(p.app))
    assert len([e for e in p.exp.envois if e[1] in (CLIENT, VISITEUR, MARC)]) == 1


@pytest.mark.parametrize("reponse, incertain", [
    (httpx.Response(400, json={"error": {"code": 131026}}), False), (httpx.Response(500, json={"error": {"code": 131000}}), False),
    (httpx.Response(500), True), (httpx.Response(504, text="<html>"), True), (httpx.Response(502, json=[]), True),  # une passerelle
    (httpx.ConnectError("refusée"), False), (httpx.ConnectTimeout(""), False), (httpx.PoolTimeout(""), False),
    (httpx.ReadTimeout(""), True), (httpx.WriteError("coupée"), True), (httpx.RemoteProtocolError("coupée"), True),
    (httpx.Response(200, text="<html>"), True),  # pris, la réponse illisible
])
def test_ce_que_l_expediteur_leve(reponse, incertain):
    def meta(requete):
        if isinstance(reponse, Exception):
            raise reponse
        return reponse

    exp = whatsapp.Expediteur("jeton", "1", "v0.0", client=httpx.AsyncClient(transport=httpx.MockTransport(meta)))
    with pytest.raises(Exception) as leve:
        run(exp.texte(CLIENT, "Bonjour."))
    assert whatsapp.depart_incertain(leve.value) is incertain


def test_annuler_un_envoi_incertain(p):
    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]
        with lever(p.exp, httpx.ReadTimeout("")):
            assert faire(t, "envoyer", q) == {"etat": "incertain", **TOUT}
        assert faire(t, "annuler", q) == {"etat": "annule", **TOUT, "incertain": True}
        issue = route(t)["issue"]
        assert route(t)["envoi"] is None and (issue["etat"], issue["incertain"]) == ("annule", True)
        assert faire(t, "annuler", q) == {**issue, "deja": True}
        # Sans essai avant, rien n'est parti : rien d'incertain.
        assert faire(t, "annuler", preparer(p.app)["quand"]) == {"etat": "annule", **TOUT}
        assert "incertain" not in route(t)["issue"]
    assert p.exp.envois == []


def test_un_refus_apres_un_essai_incertain(p):
    """`depart` dit le dernier essai ; le premier reste peut-être parti, et « Annuler » ne dira pas que rien ne l'est."""
    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]
        for e, etat, depart in ((httpx.ReadTimeout(""), "incertain", "incertain"), (RuntimeError("Meta 400"), "echec", None)):
            with lever(p.exp, e):
                assert faire(t, "envoyer", q)["etat"] == etat
            assert route(t)["envoi"]["depart"] == depart
        assert faire(t, "annuler", q)["incertain"] is True


def test_annuler_apres_le_texte_parti(p):
    """Le texte est parti, la fiche est refusée : annulé, on ne peut pas dire que rien n'est parti."""
    async def refusee(*a, **k):
        raise RuntimeError("Meta 400")

    p.exp.document = refusee
    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]
        assert faire(t, "envoyer", q) == {"etat": "echec", **TOUT} and route(t)["envoi"]["depart"] is None
        assert faire(t, "annuler", q) == {"etat": "annule", **TOUT, "incertain": True}


# Tant que la ligne est affichée


def test_prepare_dans_le_panneau_sans_quinze_minutes(p, horloge):
    poser(p.m)
    with TestClient(p.app) as t:
        p.repondre(t)
        horloge(16 * MINUTE)  # jamais lu avant
        envoi = p.lu(t)
        assert envoi["nom"] == "Anna Essai" and faire(t, "envoyer", envoi["quand"])["etat"] == "envoye"
        issue = route(t)["issue"]
        assert issue["quand"] == envoi["quand"] and issue["fini"] - issue["quand"] >= 16 * MINUTE
        t.portal.call(attendre(p.app))
    assert len(p.recus(VISITEUR)) == 1


@pytest.mark.parametrize("lu", [True, False])
@pytest.mark.parametrize("g, etat", [("envoyer", "envoye"), ("annuler", "annule")])
def test_prepare_sur_whatsapp(p, horloge, lu, g, etat):
    """Rendu par la route dans ses quinze minutes, il le reste ; sinon il expire, et ne surgit pas quand le panneau s'ouvre."""
    with TestClient(p.app) as t:
        p.outil(t, "envoyer_a_un_contact", CLIENT, Tour(GREG, "g1"), texte="Bonjour Paul.", panneau_ouvert=False)
        q = prepare(p.m)["quand"]
        horloge(14 * MINUTE)
        if lu:
            assert p.lu(t)["quand"] == q
        horloge(2 * MINUTE)
        if lu:
            assert p.lu(t)["quand"] == q and faire(t, g, q)["etat"] == etat
        else:
            assert route(t) == {"envoi": None, "issue": None} and faire(t, g, q) == RIEN
        assert prepare(p.m) is None
        t.portal.call(attendre(p.app))
    assert len(p.recus(CLIENT)) == (1 if lu and g == "envoyer" else 0)


@pytest.mark.parametrize("jours, rendu", [(29, True), (31, False)])
def test_trente_jours_au_plus(p, horloge, jours, rendu):
    poser(p.m)
    with TestClient(p.app) as t:
        p.repondre(t)
        q = p.lu(t)["quand"]
        horloge(jours * JOUR)
        assert (p.lu(t) is not None) == rendu
        assert faire(t, "annuler", q)["etat"] == ("annule" if rendu else "aucun")
        assert prepare(p.m) is None


def test_l_outil_apres_seize_minutes_garde_la_ligne(p, horloge):
    """Le oui dans la conversation garde ses quinze minutes et son texte ; son refus n'efface plus la ligne affichée."""
    poser(p.m)
    with TestClient(p.app) as t:
        p.repondre(t)
        horloge(16 * MINUTE)
        with pytest.raises(ValueError, match="il y a plus de 15 minutes et n'est plus valable : rien n'est parti"):
            p.outil(t, "confirmer_envoi", Tour(GREG, "g2"))
        assert p.recus(VISITEUR) == [] and faire(t, "envoyer", p.lu(t)["quand"])["etat"] == "envoye"
        t.portal.call(attendre(p.app))
    assert len(p.recus(VISITEUR)) == 1


def test_remplace_apres_vingt_minutes(p, horloge):
    poser(p.m)
    poser(p.m, PAUL, "Paul Essai")
    dit = "L'envoi préparé avant pour {} est remplacé : il n'est pas parti. Dis-le."
    with TestClient(p.app) as t:
        p.repondre(t)
        horloge(20 * MINUTE)
        assert dit.format("Anna Essai, +41790000002") in p.repondre(t, visiteur="Paul", message="Non.")
        # De WhatsApp aussi, tant que le panneau montre le précédent ; plus si celui-ci a expiré sans y être montré.
        horloge(20 * MINUTE)
        r = p.outil(t, "envoyer_a_un_contact", AUTRE, Tour(GREG, "g2"), texte="Bonjour.", panneau_ouvert=False)
        assert dit.format("Paul Essai, +41790000077") in r
        horloge(20 * MINUTE)
        r = p.outil(t, "envoyer_a_un_contact", CLIENT, Tour(GREG, "g3"), texte="Bonjour.", panneau_ouvert=False)
        assert "remplacé" not in r
    assert p.exp.envois == []


def test_remplacer_un_envoi_incertain(p):
    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]
        with lever(p.exp, httpx.ReadTimeout("")):
            faire(t, "envoyer", q)
        r = p.outil(t, "envoyer_a_un_contact", AUTRE, Tour(GREG, "g2"), texte="Bonjour.")
    assert "L'envoi préparé avant pour Paul Essai, +41790000090 est remplacé : on ne sait pas s'il est parti. Dis-le." in r


# Les autres issues


@pytest.mark.parametrize("quoi", ["question", "demande", "bien"])
def test_regle_entre_temps(p, quoi):
    with TestClient(p.app) as t:
        if quoi == "question":
            ident = poser(p.m)
            p.repondre(t)
            p.m.s.questions.repondre(ident, "Déjà dit.")
        else:
            ident = p.demande()
            p.au_partenaire(t)
            if quoi == "demande":
                assert p.m.s.reseau.reserver(ident, 0, "rien")["ok"]
                p.m.s.reseau.terminer(ident, 0, "rien")
            else:
                p.m.site.biens["G8LR2DW8"] = {**p.m.site.biens["G8LR2DW8"], "chambres": 6}
        envoi = route(t)["envoi"]
        nomme = {"nom": envoi["nom"], "numero": envoi["numero"], "slug": None, "document": False}
        assert faire(t, "envoyer", envoi["quand"]) == {"etat": "change", **nomme}
        issue = route(t)["issue"]
        assert route(t)["envoi"] is None and issue == {"quand": envoi["quand"], "etat": "change", **nomme, "par": "panneau",
                                                       "fini": issue["fini"]}
        assert faire(t, "envoyer", envoi["quand"]) == {**issue, "deja": True}
    assert p.recus(VISITEUR) == p.recus(MARC) == []


def test_bloque_et_plafond_laissent_leur_issue(p):
    with TestClient(p.app) as t:
        p.m.etats.ecrire(GREG, "envois", {"jour": visiteurs.jour(time.time(), p.m.s.fuseau), "n": visiteurs.ENVOIS_PAR_JOUR})
        for etat in ("plafond", "bloque"):
            if etat == "bloque":
                p.m.bloques.bloquer(CLIENT, GREG)
            q = preparer(p.app)["quand"]
            assert faire(t, "envoyer", q) == {"etat": etat, **TOUT}
            assert (route(t)["envoi"], route(t)["issue"]["etat"]) == (None, etat)
            assert faire(t, "envoyer", q)["etat"] == etat
    assert p.exp.envois == []


def test_hors_des_24_heures_l_issue_est_ouverture(p):
    poser(p.m, PAUL, "Paul Essai")
    with TestClient(p.app) as t:
        p.repondre(t, visiteur="Paul")
        assert faire(t, "envoyer", p.lu(t)["quand"])["etat"] == "ouverture" == route(t)["issue"]["etat"]
        t.portal.call(attendre(p.app))


# Hors des 24 heures : gardé pour la prochaine réponse de Paul, le modèle d'ouverture ou son repli l'annonce


@pytest.fixture
def loin(tmp_path, monkeypatch):
    """Paul n'a jamais écrit ; `loin.annonces` : ce que lève chaque modèle Meta (None : il part), dans l'ordre des essais."""
    modeles = {"ouverture": {"nom": "ouverture"}, "message": {"nom": "attente"}, "reponse_visiteur": {"nom": "reponse"}}
    monkeypatch.setattr(test_site_conversation, "CONF_WA", configuration.Config.model_validate(
        {**CONF_WA.model_dump(mode="json"), "modeles_meta": modeles}))
    loin = Panneau(tmp_path)
    loin.c = loin.app.state.conversations
    loin.annonces, loin.pendant, modele = [], None, loin.exp.modele

    async def essai(*a, **k):
        if loin.pendant is not None:
            await loin.pendant()
        if e := loin.annonces.pop(0) if loin.annonces else None:
            raise e
        await modele(*a, **k)

    async def il_ecrit():
        """Paul écrit : son message rouvre les 24 heures, puis ce qui était gardé part (Conversations._tour)."""
        loin.contacts.noter(CLIENT, time.time())
        await loin.c._rappels_differes(CLIENT)

    loin.exp.modele, loin.il_ecrit = essai, il_ecrit
    return loin


REFUS, SANS_REPONSE = RuntimeError("Meta 400"), httpx.ReadTimeout("")
UNE_FOIS = ["texte", "document"]


def test_ni_le_modele_ni_son_repli_ne_partent_rien_n_est_garde(loin):
    with TestClient(loin.app) as t:
        q = preparer(loin.app)["quand"]
        envoi = route(t)["envoi"]
        loin.annonces = [REFUS, REFUS]
        assert faire(t, "envoyer", q)["etat"] == "echec"
        assert loin.c.differes.a_envoyer(CLIENT) == []
        # Il attend de nouveau, entier, et ne compte pas au jour.
        assert route(t) == {"envoi": envoi, "issue": None} and not loin.m.etats.lire(GREG, "envois")
        assert faire(t, "envoyer", q)["etat"] == "ouverture"
        assert loin.m.etats.lire(GREG, "envois")["n"] == 1
        t.portal.call(loin.il_ecrit)
        t.portal.call(attendre(loin.app))
    assert [e[0] for e in loin.recus(CLIENT)] == ["modele", *UNE_FOIS]


def test_au_oui_rien_n_est_garde_non_plus(loin):
    with TestClient(loin.app) as t:
        preparer(loin.app)
        loin.annonces = [REFUS, REFUS]
        assert "n'a pas pu partir" in loin.outil(t, "confirmer_envoi", Tour(GREG, "g2"))
        issue = route(t)["issue"]
        assert issue["etat"] == "echec" and "incertain" not in issue
        t.portal.call(loin.il_ecrit)
        t.portal.call(attendre(loin.app))
    assert loin.recus(CLIENT) == []


@pytest.mark.parametrize("quand", ["avant l'essai", "pendant le départ"])
def test_il_ecrit_pendant_que_le_modele_est_refuse(loin, quand):
    """Son message a fait partir ce qui était gardé : l'envoi n'est pas en échec, et ne repart pas."""
    async def ecrit():
        loin.pendant = None
        if quand == "avant l'essai":
            return await loin.il_ecrit()
        # Le tour de Paul a relu ce qui est gardé et l'envoie encore quand le modèle est refusé. Suivi comme un vrai tour :
        # `attendre` le laisse finir avant le message suivant de Paul.
        loin.contacts.noter(CLIENT, time.time())
        loin.c._lancer(loin.c._rappels_differes(CLIENT))

    loin.pendant = ecrit
    with TestClient(loin.app) as t:
        q = preparer(loin.app)["quand"]
        loin.annonces = [REFUS, REFUS]
        assert faire(t, "envoyer", q)["etat"] == "ouverture"
        assert route(t)["envoi"] is None and faire(t, "envoyer", q)["deja"]
        t.portal.call(attendre(loin.app))
        t.portal.call(loin.il_ecrit)
    assert [e[0] for e in loin.recus(CLIENT)] == UNE_FOIS


def test_ce_qui_etait_garde_n_y_est_plus(loin):
    """Retiré par un autre que Paul (son numéro bloqué ; un autre conteneur) : personne ne dit que rien n'est parti."""
    async def pris():
        loin.pendant = None
        loin.c.differes.prendre(CLIENT)

    loin.pendant = pris
    with TestClient(loin.app) as t:
        q = preparer(loin.app)["quand"]
        loin.annonces = [REFUS, REFUS]
        assert faire(t, "envoyer", q)["etat"] == "incertain"


@pytest.mark.parametrize("annonces", [[SANS_REPONSE, REFUS], [REFUS, SANS_REPONSE], [SANS_REPONSE, SANS_REPONSE]],
                         ids=["le modèle", "le repli", "les deux"])
@pytest.mark.parametrize("par", ["panneau", "fil"])
def test_une_annonce_incertaine_garde_le_message(loin, annonces, par):
    """Paul a peut-être reçu l'annonce : le message l'attend, une seule fois, et rien ne dit qu'il n'est pas parti."""
    with TestClient(loin.app) as t:
        q = preparer(loin.app)["quand"]
        loin.annonces = list(annonces)
        if par == "panneau":
            assert faire(t, "envoyer", q)["etat"] == "incertain"
        else:
            dit = loin.outil(t, "confirmer_envoi", Tour(GREG, "g2"))
            assert "Paul Essai" in dit and "gardé" in dit and "n'a pas pu partir" not in dit
        assert route(t)["issue"]["incertain"]
        assert faire(t, "envoyer", q)["incertain"]  # rien de plus n'est gardé
        assert len(loin.c.differes.a_envoyer(CLIENT)) == 1
        t.portal.call(loin.il_ecrit)
        t.portal.call(attendre(loin.app))
    assert [e[0] for e in loin.recus(CLIENT)] == UNE_FOIS


def test_la_reponse_a_un_visiteur_reste_gardee(loin):
    """Seul l'envoi à un contact est retiré : la réponse à un visiteur part dès son prochain message, comme avant."""
    poser(loin.m, CLIENT, "Paul Essai")
    with TestClient(loin.app) as t:
        loin.repondre(t, visiteur="Paul")
        loin.annonces = [REFUS, REFUS]
        assert faire(t, "envoyer", loin.lu(t)["quand"])["etat"] == "ouverture"
        t.portal.call(loin.il_ecrit)
        t.portal.call(attendre(loin.app))
    assert [e[0] for e in loin.recus(CLIENT)] == ["texte"]


def test_au_oui_dans_la_conversation(p):
    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]
        assert p.outil(t, "confirmer_envoi", Tour(GREG, "g2")).startswith("Message envoyé à Paul Essai.")
        issue = route(t)["issue"]
        assert (issue["etat"], issue["par"]) == ("envoye", "fil")
        assert faire(t, "envoyer", q) == {**issue, "deja": True}
        t.portal.call(attendre(p.app))
    assert [e[0] for e in p.recus(CLIENT)] == ["texte", "document"]


@pytest.mark.parametrize("e, incertain", [(RuntimeError("Meta 400"), False), (httpx.ReadTimeout(""), True)])
def test_l_outil_en_echec_laisse_son_issue(p, e, incertain):
    """À un contact, l'outil ne remet rien, comme avant ; coupé après le départ, l'issue dit qu'on n'en sait rien."""
    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]
        with lever(p.exp, e), pytest.raises(type(e)):
            p.outil(t, "confirmer_envoi", Tour(GREG, "g2"))
        assert route(t)["envoi"] is None and prepare(p.m) is None
        rendu = faire(t, "envoyer", q)
        assert (rendu["etat"], rendu["par"], rendu.get("incertain", False)) == ("echec", "fil", incertain)
    assert p.recus(CLIENT) == []


def test_un_echec_remplace_entre_temps_laisse_son_issue(p):
    """Pas remis, un autre a été préparé : son issue est connue."""
    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]

        async def refusee(*a, **k):
            preparer(p.app, nom="Marie Essai", quand=q + 1)
            raise RuntimeError("Meta 400")

        p.exp.texte = refusee
        assert faire(t, "envoyer", q)["etat"] == "echec"
        assert route(t)["envoi"]["nom"] == "Marie Essai" and route(t)["issue"]["etat"] == "echec"
        assert route(t)["issue"]["quand"] == q


def test_parti_mais_mal_note_reste_envoye(p):
    """Meta a pris le message, puis la base lève : le dire en échec le ferait renvoyer."""
    ecrire = p.m.etats.ecrire

    def casse(personne, cle, valeur):
        if cle == "envois":
            raise RuntimeError("base en panne")
        ecrire(personne, cle, valeur)

    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]
        p.m.etats.ecrire = casse
        assert faire(t, "envoyer", q)["etat"] == "envoye" == route(t)["issue"]["etat"]
        t.portal.call(attendre(p.app))


# Sept jours, comptés de l'issue


def test_l_issue_reste_sept_jours_apres_sa_fin(p, horloge):
    poser(p.m)
    with TestClient(p.app) as t:
        p.repondre(t)
        q = p.lu(t)["quand"]
        horloge(20 * JOUR)
        assert faire(t, "annuler", q)["etat"] == "annule"
        horloge(7 * JOUR - MINUTE)
        assert route(t)["issue"]["etat"] == "annule" and faire(t, "annuler", q)["deja"] is True
        horloge(2 * MINUTE)
        assert route(t)["issue"] is None and faire(t, "annuler", q) == RIEN


def test_une_vieille_issue_ne_reste_pas_en_base(p, horloge):
    """Elle porte le numéro d'un client : effacée avec les vieilles inscriptions, panneau éteint ou non."""
    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]
        faire(t, "annuler", q)
        passe = p.m.relations.visiteurs.inscrire_les_partis
        horloge(6 * JOUR)
        t.portal.call(passe, time.time())
        assert CLIENT in gardes(p)
        horloge(JOUR + MINUTE)
        t.portal.call(passe, time.time())
        assert CLIENT not in gardes(p)
        # Un envoi préparé, jamais envoyé : trente jours.
        preparer(p.app)
        horloge(31 * JOUR)
        t.portal.call(passe, time.time())
        assert CLIENT not in gardes(p)


# Sans `quand`


def test_sans_quand_rien_ne_change(p, horloge):
    """Un geste qui ne nomme pas son envoi : quinze minutes, `aucun` ensuite, et aucun des états nouveaux."""
    def sans(g):
        return geste(t, {"geste": g}).json()

    ident = poser(p.m)
    with TestClient(p.app) as t:
        preparer(p.app)
        with lever(p.exp, httpx.ReadTimeout("")):
            assert sans("envoyer")["etat"] == "echec"
        assert sans("envoyer") == {"etat": "envoye", **TOUT}
        assert sans("envoyer") == sans("annuler") == RIEN
        p.repondre(t)
        horloge(16 * MINUTE)
        assert p.lu(t) is not None and sans("envoyer") == RIEN and prepare(p.m) is None
        p.repondre(t)
        p.m.s.questions.repondre(ident, "Déjà dit.")
        assert sans("envoyer") == RIEN and prepare(p.m) is None
        t.portal.call(attendre(p.app))
    assert p.recus(VISITEUR) == []


# La destinataire effacée pendant l'envoi


@pytest.mark.parametrize("e", [None, RuntimeError("Meta 400")])
def test_effacee_pendant_l_envoi(p, e):
    """Ni son issue ni l'envoi remis ne ramènent son numéro dans la base."""
    texte = p.exp.texte
    with TestClient(p.app) as t:
        q = preparer(p.app)["quand"]
        route(t)

        async def effacee(*a, **k):
            effacement.effacer(p.m.url, CLIENT)
            if e is not None:
                raise e
            await texte(*a, **k)

        p.exp.texte = effacee
        faire(t, "envoyer", q)
        t.portal.call(attendre(p.app))
        assert CLIENT not in gardes(p) and route(t) == {"envoi": None, "issue": None}


# La durée d'un envoi


def test_en_cours_dure_plus_que_le_plus_long_envoi():
    """La fiche d'un partenaire : trois appels à la gestion et deux messages à Meta, chacun jusqu'à son délai."""
    gestion = inspect.signature(Gestion).parameters["delai"].default
    meta = whatsapp.Expediteur("jeton", "1", "v0.0")._client.timeout.read
    assert 3 * gestion + 2 * meta < reseau.DUREE_ENVOI < visiteurs.EN_COURS_MAX


@pytest.mark.parametrize("qui, ou", [("contact", "meta"), ("contact", "gestion"), ("visiteur", "meta"), ("partenaire", "meta"),
                                     ("partenaire", "gestion")])
def test_un_envoi_sans_fin_est_coupe(p, monkeypatch, horloge, qui, ou):
    """Coupé à DUREE_ENVOI, comme un processus arrêté : il ne peut plus partir quand la ligne revient, incertaine."""
    coupes = []

    async def jamais(*a, **k):
        try:
            await asyncio.sleep(60)
        finally:
            coupes.append(1)

    with TestClient(p.app) as t:
        if qui == "contact":
            preparer(p.app, secret="cologny-villa-lac")
        elif qui == "visiteur":
            poser(p.m)
            p.repondre(t)
        else:
            p.demande()
            p.au_partenaire(t)
        q = p.lu(t)["quand"]
        with monkeypatch.context() as m:
            m.setattr(visiteurs, "DUREE_ENVOI", 0.3)
            m.setattr(*((p.exp, "texte") if ou == "meta" else (p.m.s.gestion, "appel")), jamais)
            debut = time.monotonic()
            assert faire(t, "envoyer", q)["etat"] == "incertain" and time.monotonic() - debut < 5
        assert coupes == [1] and p.lu(t)["depart"] == "en_cours"
        horloge(visiteurs.EN_COURS_MAX + 1)
        assert p.lu(t)["depart"] == "incertain" and faire(t, "envoyer", q)["etat"] == "envoye"
        t.portal.call(attendre(p.app))


def test_la_fiche_d_un_partenaire_coupee_en_route(p, monkeypatch):
    """Le texte est parti, la fiche est coupée : au nouvel essai, elle seule part, et le choix est livré une fois."""
    _fiche_composee(p.m, monkeypatch)
    ident, document, coupures = p.demande(), p.exp.document, [httpx.ReadTimeout("")]

    async def fiche(vers, *a, **k):
        if vers == MARC and coupures:
            raise coupures.pop()
        await document(vers, *a, **k)

    p.exp.document = fiche
    with TestClient(p.app) as t:
        p.au_partenaire(t, "partenaire")
        q = p.lu(t)["quand"]
        assert faire(t, "envoyer", q)["etat"] == "incertain"
        assert (p.lu(t)["depart"], p.lu(t)["texte"]) == ("incertain", None)
        assert faire(t, "envoyer", q)["etat"] == "envoye"
        t.portal.call(attendre(p.app))
    assert [e[0] for e in p.recus(MARC)] == ["texte", "document"]
    assert p.m.s.reseau.lire(ident)["propositions"][0]["etat"] == "livree"
