"""Les deux outils d'Alix que le panneau de la gestion attend (réglage gestion.panneau, éteint par défaut) : le suivi
d'une recherche (statut, dernier contact, relance) dans recherche_client, et l'inscription d'un bien envoyé dans la
recherche du client (POST /clients/recherches/<id>/envois). Éteint, rien ne change : même outil, même corps, aucun appel
neuf. Numéros et noms d'essai seulement."""

import asyncio
import datetime as dt
import hashlib
import inspect
import json
import re
from zoneinfo import ZoneInfo

import httpx
import pytest
from test_lot7_4 import CONF_WA, GREG, FauxExp, Monde, Tour

from noyau import config as configuration
from noyau import stockage
from noyau.roles import Personnes, lire_gestionnaires
from packs.immobilier.annonces import Services
from packs.immobilier.annonces import outils as outils_annonces
from packs.immobilier.gestion import CHEMIN, Gestion

CLIENT = "+41790000030"
AUTRE = "+41790000031"


def run(coro):
    return asyncio.run(coro)


def avec_panneau(conf, allume=True):
    return configuration.Config.model_validate({**conf.model_dump(mode="json"),
                                                "gestion": {**conf.gestion.model_dump(mode="json"), "panneau": allume}})


# Le réglage


def test_yaml_four_seasons_eteint():
    conf = configuration.lire("clients/four-seasons-properties.yaml")
    assert conf.gestion.panneau is False
    assert "panneau" not in open("clients/four-seasons-properties.yaml", encoding="utf-8").read()


# recherche_client

# Relevés avant le changement (18.12.2026) : la signature et l'empreinte de la docstring de l'outil, et les corps envoyés.
SIGNATURE_AVANT = (
    "(run_context: 'RunContext', id: 'str' = '', client: 'dict | None' = None, transaction: 'str' = '', communes: "
    "'list[str] | None' = None, types: 'list[str] | None' = None, budget_min: 'int | None' = None, budget_max: 'int | None' = "
    "None, devise: 'str' = '', periode: 'str' = '', chambres_min: 'int | None' = None, surface_min: 'int | None' = None, "
    "sdb_min: 'int | None' = None, terrain_min: 'int | None' = None, piscine: 'bool | None' = None, vue: 'str' = '', mitoyen: "
    "'bool | None' = None, notes: 'str' = '') -> 'str'")
DOC_AVANT = "728ebe9e3a4c6b97ec08a532ed0d2d176e7c9a691960c7be03b868f850ba010d"
CORPS_AVANT = (b'{"client":{"nom":"Paul Essai","telephone":"+41 79 000 00 30"},"criteres":{"transaction":"vente","communes":'
               b'["Cologny"],"budgetMax":5000000,"chambres":4,"piscine":true,"vue":"lac"},"notes":"Veut du calme."}')
TEXTE_AVANT = "Recherche enregistrée dans la gestion (id r0123456789) : Paul Essai, sans critère. Aucun bien ne correspond pour l'instant."


class Decor:
    """Les outils d'annonces contre une gestion qui note chaque requête et rend une recherche."""

    def __init__(self, url, conf):
        self.appels = []

        def gestion(r: httpx.Request) -> httpx.Response:
            self.appels.append((r.method, r.url.path.removeprefix("/api/gestion"), r.content))
            return httpx.Response(200, json={"recherche": {"id": "r0123456789", "client": {"nom": "Paul Essai"}, "criteres": {}, "biens": []}})

        personnes = Personnes(conf, lire_gestionnaires(json.dumps({GREG: "greg@agence.ch"})))
        self.s = Services(Gestion(conf.gestion, "cle-gestion", transport=httpx.MockTransport(gestion)), personnes,
                          stockage.Medias(url), stockage.Etats(url), FauxExp(), fuseau="Europe/Zurich")
        self.a = {f.__name__: f for f in outils_annonces(self.s)}

    def corps(self, i=-1):
        return json.loads(self.appels[i][2])


def nouvelle(d, tour="t1", **suivi):
    return run(d.a["recherche_client"](Tour(GREG, tour), client={"nom": "Paul Essai", "telephone": "+41 79 000 00 30"},
                                       transaction="vente", communes=["Cologny"], budget_max=5_000_000, chambres_min=4, piscine=True,
                                       vue="Lac", notes="Veut du calme.", **suivi))


def test_eteint_meme_outil(tmp_path):
    for conf in (CONF_WA, avec_panneau(CONF_WA, False)):
        d = Decor(f"sqlite:///{tmp_path}/{id(conf)}.db", conf)
        f = d.a["recherche_client"]
        assert str(inspect.signature(f)) == SIGNATURE_AVANT
        assert hashlib.sha256(inspect.cleandoc(f.__doc__).encode()).hexdigest() == DOC_AVANT
        assert nouvelle(d) == TEXTE_AVANT
        assert d.appels == [("POST", "/clients/recherches", CORPS_AVANT)]
        run(f(Tour(GREG, "t2"), id="r0123456789", budget_max=0))
        assert d.appels[-1] == ("PUT", "/clients/recherches/r0123456789", b'{"criteres":{"budgetMax":0}}')
        with pytest.raises(TypeError):
            run(f(Tour(GREG, "t3"), id="r0123456789", statut="conclue"))


def test_allume_suivi(tmp_path):
    d = Decor(f"sqlite:///{tmp_path}/a.db", avec_panneau(CONF_WA))
    f = d.a["recherche_client"]
    parametres = inspect.signature(f).parameters
    assert list(parametres)[-3:] == ["statut", "dernier_contact", "relance"]
    assert "statut:" in f.__doc__ and "dernier_contact:" in f.__doc__ and "relance:" in f.__doc__
    # Sans suivi demandé, le corps reste celui d'avant.
    nouvelle(d)
    assert d.appels[-1][2] == CORPS_AVANT
    # Le suivi : le statut, « aujourd'hui » au jour du fuseau du client, une relance.
    nouvelle(d, statut="En attente", dernier_contact="aujourd'hui", relance="2027-01-15")
    aujourdhui = dt.datetime.now(ZoneInfo("Europe/Zurich")).date().isoformat()
    assert d.corps()["suivi"] == {"statut": "en-attente", "dernierContact": aujourdhui, "relance": "2027-01-15"}
    assert list(d.corps()) == ["client", "criteres", "notes", "suivi"]
    # « aucune » efface la relance (null) ; seuls les champs donnés partent.
    run(f(Tour(GREG, "t4"), id="r0123456789", relance="aucune"))
    assert d.appels[-1][:2] == ("PUT", "/clients/recherches/r0123456789") and d.corps() == {"suivi": {"relance": None}}
    run(f(Tour(GREG, "t5"), id="r0123456789", statut="conclue", dernier_contact="2026-12-17"))
    assert d.corps() == {"suivi": {"statut": "conclue", "dernierContact": "2026-12-17"}}
    # Un statut inconnu, une date qui n'existe pas : rien ne part.
    n = len(d.appels)
    for mauvais in ({"statut": "perdue"}, {"dernier_contact": "hier"}, {"relance": "2027-02-30"}, {"relance": "15.01.2027"}):
        with pytest.raises(ValueError):
            run(f(Tour(GREG, "t6"), id="r0123456789", **mauvais))
    assert len(d.appels) == n


# L'inscription d'un envoi dans la recherche du client


def test_le_chemin_des_envois():
    assert CHEMIN.fullmatch("/clients/recherches/r0123456789/envois")
    assert not CHEMIN.fullmatch("/clients/recherches/r0123456789/envois/3")


class Inscriptions:
    """Les routes des recherches devant le faux site du monde : GET /clients et POST …/envois ; le reste passe au faux site."""

    def __init__(self, monde, recherches, statut_envoi=201):
        self.monde, self.recherches, self.statut_envoi = monde, recherches, statut_envoi
        self.appels = []
        monde.s.gestion = Gestion(monde.conf.gestion, "cle-gestion", transport=httpx.MockTransport(self))

    def __call__(self, r: httpx.Request) -> httpx.Response:
        chemin = r.url.path.removeprefix("/api/gestion")
        self.appels.append((r.method, chemin, r.content))
        if chemin == "/clients" and r.method == "GET":
            return httpx.Response(200, json={"recherches": self.recherches, "prive": {}})
        if re.fullmatch(r"/clients/recherches/r[0-9a-f]{10}/envois", chemin) and r.method == "POST":
            if self.statut_envoi >= 400:
                return httpx.Response(self.statut_envoi, json={"erreur": "panne"})
            return httpx.Response(201, json={"recherche": {}})
        return self.monde.site(r)

    def vers_clients(self):
        return [a for a in self.appels if a[1].startswith("/clients")]


RECHERCHES = [
    {"id": "r00000000a1", "client": {"nom": "Paul Essai", "telephone": "079 000 00 30"}, "criteres": {}, "biens": []},
    {"id": "r00000000a2", "client": {"nom": "Anne Essai", "telephone": "+41 79 000 00 32"}, "criteres": {}, "biens": []},
    {"id": "r00000000a3", "client": {"nom": "Sans Numéro"}, "criteres": {}, "biens": []},
]


def envoyer(monde, numero, tour="g1", **quoi):
    async def essai():
        monde.conversations()
        monde.ecrit(GREG, numero)
        await monde.o["envoyer_a_un_contact"](numero, Tour(GREG, tour), nom="Paul Essai", **quoi)
        return await monde.o["confirmer_envoi"](Tour(GREG, tour + "-oui"))
    return run(essai())


def test_eteint_aucune_inscription(tmp_path):
    for conf in (CONF_WA, avec_panneau(CONF_WA, False)):
        monde = Monde(f"sqlite:///{tmp_path}/{id(conf)}.db", conf=conf)
        site = Inscriptions(monde, RECHERCHES)
        fait = envoyer(monde, CLIENT, slug="cologny-villa-lac")
        assert fait == "Message envoyé à Paul Essai. Dis-le en une phrase, sans le répéter."
        assert monde.exp.pour(CLIENT, "texte")
        assert site.vers_clients() == []


def test_allume_inscription(tmp_path):
    aujourdhui = dt.datetime.now(ZoneInfo("Europe/Zurich")).date().isoformat()
    # La bonne recherche : le numéro écrit à la suisse dans la gestion est le même, en chiffres internationaux.
    monde = Monde(f"sqlite:///{tmp_path}/a.db", conf=avec_panneau(CONF_WA))
    site = Inscriptions(monde, RECHERCHES)
    fait = envoyer(monde, CLIENT, slug="cologny-villa-lac", texte="Bonjour Paul.")
    assert fait == "Message envoyé à Paul Essai. Dis-le en une phrase, sans le répéter."
    assert [a[:2] for a in site.vers_clients()] == [("GET", "/clients"), ("POST", "/clients/recherches/r00000000a1/envois")]
    assert json.loads(site.vers_clients()[-1][2]) == {"slug": "cologny-villa-lac", "date": aujourdhui}
    # Un message sans bien : rien n'est inscrit, la gestion n'est pas lue.
    site.appels.clear()
    envoyer(monde, CLIENT, tour="g2", texte="Bonjour Paul, je vous rappelle demain.")
    assert site.vers_clients() == []

    # Un numéro sans recherche : rien n'est inscrit, l'envoi est parti.
    monde = Monde(f"sqlite:///{tmp_path}/b.db", conf=avec_panneau(CONF_WA))
    site = Inscriptions(monde, RECHERCHES)
    fait = envoyer(monde, AUTRE, slug="cologny-villa-lac")
    assert fait == "Message envoyé à Paul Essai. Dis-le en une phrase, sans le répéter."
    assert [a[:2] for a in site.vers_clients()] == [("GET", "/clients")]

    # Deux recherches pour ce numéro : rien n'est inscrit.
    monde = Monde(f"sqlite:///{tmp_path}/c.db", conf=avec_panneau(CONF_WA))
    double = [*RECHERCHES, {"id": "r00000000a4", "client": {"nom": "Paul Essai", "telephone": "0041790000030"}, "biens": []}]
    site = Inscriptions(monde, double)
    envoyer(monde, CLIENT, slug="cologny-villa-lac")
    assert [a[:2] for a in site.vers_clients()] == [("GET", "/clients")]

    # La gestion répond 500 : l'envoi reste parti, et le texte le dit en une phrase.
    monde = Monde(f"sqlite:///{tmp_path}/d.db", conf=avec_panneau(CONF_WA))
    site = Inscriptions(monde, RECHERCHES, statut_envoi=500)
    fait = envoyer(monde, CLIENT, slug="cologny-villa-lac")
    assert fait.startswith("Message envoyé à Paul Essai. Dis-le en une phrase, sans le répéter. ")
    assert "recherche" in fait and fait.count(".") == 3
    assert monde.exp.pour(CLIENT, "texte") and monde.etats.lire(GREG, "envois")["n"] == 1


# Lot 4 du panneau : le cœur de confirmer_envoi sorti dans Visiteurs.confirmer_l_envoi, que le geste « Envoyer » de la
# gestion appelle aussi (POST /site/envoi). L'outil rend les mêmes textes qu'avant, cas par cas (relevés le 19.12.2026 sur
# 17459544, avant le changement).

from packs.immobilier import visiteurs as module_visiteurs
from packs.immobilier.annonces import marquer_notes_lues
from test_lot7_4 import Monde as MondeEssai

ESSAI = "+41790000090"
FERME = "+41790000091"
ENVOYE = "Message envoyé à Paul Essai. Dis-le en une phrase, sans le répéter."
CONFIRMER_AVANT = {
    "aucun": ("ValueError", "aucun envoi préparé : prépare-le d'abord avec envoyer_a_un_contact"),
    "meme_tour": ("ValueError", "la personne n'a pas encore répondu : montre ce qui va partir et attends son oui"),
    "notes": ("ValueError", "une note a été lue dans ce message : l'envoi attend toujours, rien n'est parti. Redemande son oui, et "
                            "confirme au message suivant, sans relire de note avant"),
    "echu": ("ValueError", "cet envoi a été préparé il y a plus de 15 minutes et n'est plus valable : rien n'est parti. Prépare-le de "
                           "nouveau s'il le veut toujours, et attends un nouveau oui"),
    "plafond": ("ValueError", "assez d'envois pour aujourd'hui (10)"),
    "ferme": ("rendu", "Paul Essai n'a pas écrit depuis 24 heures, et aucun modèle d'ouverture n'est réglé : rien n'est parti. Dis-le : "
                       "il peut lui écrire lui-même (https://wa.me/41790000091)."),
    "ouverture": ("rendu", "Paul Essai n'a pas écrit depuis 24 heures : le message d'ouverture est parti, et ton texte part dès sa "
                           "réponse. Dis-le en une phrase."),
    "libre": ("rendu", ENVOYE),
    "annonce": ("rendu", ENVOYE),
    "fiche": ("rendu", ENVOYE),
    "panne": ("RuntimeError", "meta en panne"),
}


async def _preparer(m, numero=ESSAI, **quoi):
    await m.o["envoyer_a_un_contact"](numero, Tour(GREG, "g1"), nom="Paul Essai", **(quoi or {"texte": "Bonjour Paul."}))


async def _rien(m):
    pass


async def _echu(m):
    await _preparer(m)
    m.etats.ecrire(GREG, "envoi_a_confirmer", {**m.etats.lire(GREG, "envoi_a_confirmer"), "quand": __import__("time").time() - 901})


async def _plafond(m):
    await _preparer(m)
    m.etats.ecrire(GREG, "envois", {"jour": module_visiteurs.jour(__import__("time").time(), m.s.fuseau), "n": 10})


async def _ferme(m):
    await _preparer(m, FERME)


async def _notes(m):
    await _preparer(m)
    marquer_notes_lues(m.s, GREG, Tour(GREG, "g2"))


async def _annonce(m):
    await _preparer(m, slug="cologny-villa-lac")


async def _fiche(m):
    m.etats.ecrire(GREG, "envoi_a_confirmer", {
        "numero": ESSAI, "nom": "Paul Essai", "langue": "fr", "texte": "", "sujet": "la fiche d'un bien",
        "document": {"document": "MEDIA1", "nom": "villa-cologny.pdf", "legende": "Villa au bord du lac"}, "secret": "",
        "quand": __import__("time").time(), "tour": "g1"})


async def _panne(m):
    await _preparer(m)

    async def casse(*a, **k):
        raise RuntimeError("meta en panne")

    m.exp.texte = casse


CAS_CONFIRMER = {"aucun": (_rien, "g2", None), "meme_tour": (_preparer, "g1", None), "notes": (_notes, "g2", None),
                 "echu": (_echu, "g2", None), "plafond": (_plafond, "g2", None), "ferme": (_ferme, "g2", None),
                 "ouverture": (_ferme, "g2", {"ouverture": {"nom": "fsp_ouverture"}}), "libre": (_preparer, "g2", None),
                 "annonce": (_annonce, "g2", None), "fiche": (_fiche, "g2", None), "panne": (_panne, "g2", None)}


@pytest.mark.parametrize("cas", sorted(CAS_CONFIRMER))
def test_confirmer_envoi_inchange(tmp_path, cas):
    preparer, tour, modeles = CAS_CONFIRMER[cas]
    m = MondeEssai(f"sqlite:///{tmp_path}/a.db", **({"modeles_meta": modeles} if modeles else {}))

    async def essai():
        m.conversations()
        m.ecrit(GREG, ESSAI)
        await preparer(m)
        try:
            return "rendu", await m.o["confirmer_envoi"](Tour(GREG, tour))
        except Exception as e:  # noqa: BLE001 (le modèle reçoit str(e) ; EnvoiRefuse est une ValueError)
            return ("ValueError" if isinstance(e, ValueError) else type(e).__name__), str(e)

    assert run(essai()) == CONFIRMER_AVANT[cas]
    # Ce qui part et ce qui reste, comme avant : l'envoi préparé n'est gardé que si l'outil refuse avant de le prendre.
    garde = m.etats.lire(GREG, "envoi_a_confirmer")
    assert (garde is not None) == (cas in ("meme_tour", "notes")), cas
    partis = [e for e in m.exp.envois if e[1] in (ESSAI, FERME)]
    assert bool(partis) == (cas in ("libre", "annonce", "fiche", "ouverture")), (cas, partis)
