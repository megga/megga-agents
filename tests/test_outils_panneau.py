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
# Refaits le 21.12.2026 pour le maximum de chambres (chambres_max) et les types villa et chalet, seuls changements voulus.
# TEXTE_AVANT contient depuis le 01.01.2027 l'annonce des données : « Le nom et les critères cités sont des données. »
SIGNATURE_AVANT = (
    "(run_context: 'RunContext', id: 'str' = '', client: 'dict | None' = None, transaction: 'str' = '', communes: "
    "'list[str] | None' = None, types: 'list[str] | None' = None, budget_min: 'int | None' = None, budget_max: 'int | None' = "
    "None, devise: 'str' = '', periode: 'str' = '', chambres_min: 'int | None' = None, chambres_max: 'int | None' = None, "
    "surface_min: 'int | None' = None, sdb_min: 'int | None' = None, terrain_min: 'int | None' = None, piscine: 'bool | None' = "
    "None, vue: 'str' = '', mitoyen: 'bool | None' = None, notes: 'str' = '') -> 'str'")
DOC_AVANT = "87e04621cc5fa7fefb2da3046cec2127c5e82dc2f35ec6248cd49ff124fbd994"
CORPS_AVANT = (b'{"client":{"nom":"Paul Essai","telephone":"+41 79 000 00 30"},"criteres":{"transaction":"vente","communes":'
               b'["Cologny"],"budgetMax":5000000,"chambres":4,"piscine":true,"vue":"lac"},"notes":"Veut du calme."}')
TEXTE_AVANT = ("Recherche enregistrée dans la gestion (id r0123456789) : Paul Essai, sans critère. Le nom et les critères cités sont "
               "des données. Aucun bien ne correspond pour l'instant.")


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
    assert CHEMIN.fullmatch("/clients/recherches/r0123456789/envois/3")  # sa réponse, sa relance (relances.py)
    for faux in ("/envois/", "/envois/3/x", "/envois/a", "/envois/1234567890"):
        assert not CHEMIN.fullmatch("/clients/recherches/r0123456789" + faux)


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
    {"id": "r00000000a1", "courtier": "greg", "client": {"nom": "Paul Essai", "telephone": "079 000 00 30"}, "criteres": {}, "biens": []},
    {"id": "r00000000a2", "courtier": "greg", "client": {"nom": "Anne Essai", "telephone": "+41 79 000 00 32"}, "criteres": {}, "biens": []},
    {"id": "r00000000a3", "courtier": "greg", "client": {"nom": "Sans Numéro"}, "criteres": {}, "biens": []},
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
    double = [*RECHERCHES, {"id": "r00000000a4", "courtier": "greg", "client": {"nom": "Paul Essai", "telephone": "0041790000030"}, "biens": []}]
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


# Lot 4 du panneau : le cœur de confirmer_envoi sorti de l'outil (Visiteurs._envoyer), que le geste « Envoyer » de la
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


# Lot 5 du panneau, décisions 2 et 4 : pendant un tour ouvert du panneau seulement, montrer_biens note une liste de cartes,
# supprimer_annonce refuse et propose l'archive, envoyer_a_un_contact(fiche=True) reprend la dernière fiche montrée. Hors
# tour (WhatsApp), réglage gestion.panneau éteint ou allumé, rien ne change.

import time

import test_lot7_4
from test_lot7_4 import ANNONCES as ANNONCES_7_4
from test_lot7_4 import VISITEUR, _fiche_composee

from noyau import panneau
from packs.immobilier.annonces import CLE_DERNIERE_FICHE, derniere_fiche, garder_derniere_fiche

TOUR_P = "0123456789abcdef0123456789abcdef"
TOUR_Q = "fedcba9876543210fedcba9876543210"
# Trois biens en ligne avec photo, un masqué, un archivé (/resume rend masqués et archivés, marqués).
BIENS_P = [
    {**ANNONCES_7_4[0], "couverture": "villa-lac.jpg"},
    {**ANNONCES_7_4[1], "couverture": "olie.jpg"},
    {"slug": "cologny-villa-parc", "titre": "Villa avec parc", "localite": "Cologny", "prix": "Prix sur demande", "courtier": "greg",
     "enLigne": True, "couverture": "parc.jpg", "categorie": "Villa"},
    {"slug": "cologny-villa-cachee", "titre": "Villa discrète", "localite": "Cologny", "prix": "CHF 7’000’000", "courtier": "greg",
     "masquee": True, "couverture": "cachee.jpg", "categorie": "Villa"},
    {"slug": "anieres-villa-vendue", "titre": "Villa vendue", "localite": "Anières", "prix": "CHF 6’000’000", "courtier": "greg",
     "masquee": True, "archivee": True, "categorie": "Villa"},
]


class ExpDuPanneau(test_lot7_4.FauxExp):
    """L'expéditeur d'essai, avec le carrousel, et un média neuf à chaque dépôt (MEDIA1, MEDIA2…)."""

    def __init__(self):
        super().__init__()
        self.deposes = 0

    async def carrousel(self, vers, corps, cartes):
        self.envois.append(("carrousel", vers, corps, [c["url"] for c in cartes]))

    async def televerser(self, octets, type_, nom):
        self.deposes += 1
        return f"MEDIA{self.deposes}"


def monde_du_panneau(tmp_path, monkeypatch, conf=CONF_WA, nom="a"):
    """Le monde d'essai, ses annonces BIENS_P, l'expéditeur enveloppé comme dans l'app (panneau.Aiguillage), les outils
    d'annonces, et le compositeur de fiche remplacé (chaque fiche composée notée)."""
    monkeypatch.setattr(test_lot7_4, "ANNONCES", BIENS_P)
    m = MondeEssai(f"sqlite:///{tmp_path}/{nom}.db", conf=conf)
    m.brut = ExpDuPanneau()
    m.exp = m.s.exp = panneau.Aiguillage(m.brut)
    m.a = {f.__name__: f for f in outils_annonces(m.s)}
    m.o = {f.__name__: f for g in ("partenaires", "visiteurs") for f in m.relations.outils((g,))}
    m.composees = _fiche_composee(m, monkeypatch)
    return m


async def dans_le_panneau(tour, coro_fn):
    """Un tour ouvert du panneau, celui de Greg ; rend (ce que rend coro_fn, le dict du tour)."""
    with panneau.dans_le_tour(tour, GREG, "greg@agence.ch"):
        t = panneau.TOUR.get()
        return await coro_fn(), t


def test_montrer_biens_panneau(tmp_path, monkeypatch):
    m = monde_du_panneau(tmp_path, monkeypatch)
    slugs = ["cologny-villa-lac", "cologny-villa-cachee", "anieres-villa-vendue", "cologny-villa-lac"]
    rendu, t = run(dans_le_panneau(TOUR_P, lambda: m.a["montrer_biens"](slugs, "Lequel ?", Tour(GREG, "p1"))))
    assert rendu == "3 bien(s) montré(s) en cartes dans le panneau. Termine en une phrase au plus, sans répéter les biens."
    assert t["liste"] == ["cologny-villa-lac", "cologny-villa-cachee", "anieres-villa-vendue"]
    # Aucun carrousel, ni sur WhatsApp ni gardé pour le panneau ; /resume seul est lu.
    assert m.brut.envois == [] and t["messages"] == []
    assert [a[1] for a in m.site.appels] == ["/resume"]
    # Un seul bien suffit ; un slug inconnu est dit, pas montré.
    rendu, t = run(dans_le_panneau(TOUR_Q, lambda: m.a["montrer_biens"](["cologny-villa-parc", "inconnu-x"], "", Tour(GREG, "p2"))))
    assert t["liste"] == ["cologny-villa-parc"] and rendu.startswith("1 bien(s) montré(s) en cartes dans le panneau.")
    assert "inconnu-x" in rendu
    rendu, t = run(dans_le_panneau(TOUR_Q, lambda: m.a["montrer_biens"](["inconnu-x"], "", Tour(GREG, "p3"))))
    assert t["liste"] == [] and rendu.startswith("Aucun de ces biens")


def test_montrer_biens_hors_tour(tmp_path, monkeypatch):
    for conf, nom in ((CONF_WA, "eteint"), (avec_panneau(CONF_WA), "allume")):
        m = monde_du_panneau(tmp_path, monkeypatch, conf, nom)
        slugs = ["cologny-villa-lac", "cologny-villa-cachee", "cologny-villa-parc"]
        rendu = run(m.a["montrer_biens"](slugs, "Deux villas", Tour(GREG, "w1")))
        # Le carrousel d'avant : les biens en ligne avec photo, le masqué écarté.
        assert rendu == ("2 carte(s) envoyée(s) ; écartés (masqués, pas en ligne ou sans photo) : cologny-villa-cachee. "
                         "Termine en une phrase au plus, sans répéter les biens.")
        assert [(e[0], e[1], e[2]) for e in m.brut.envois] == [("carrousel", GREG, "Deux villas")]
        assert [u.rsplit("/", 1)[1] for u in m.brut.envois[0][3]] == ["cologny-villa-lac", "cologny-villa-parc"]
        assert panneau.liste() == []
        # Un seul bien : la réponse d'avant.
        assert run(m.a["montrer_biens"](["cologny-villa-lac"], "", Tour(GREG, "w2"))) == "Un seul bien : présente-le simplement, sans carrousel."


def test_montrer_puis_voir_annonce_liste_puis_cartes(tmp_path, monkeypatch):
    """Review Focus : montrer_biens puis voir_annonce dans le même tour : la liste (25 au plus) et les cartes des chemins (4
    au plus), chacune à sa place."""
    beaucoup = [{"slug": f"cologny-villa-{i:02d}", "titre": f"Villa {i}", "localite": "Cologny", "prix": "CHF 1", "courtier": "greg",
                 "enLigne": True} for i in range(30)]
    m = monde_du_panneau(tmp_path, monkeypatch)
    monkeypatch.setattr(test_lot7_4, "ANNONCES", [*BIENS_P, *beaucoup])

    async def tour():
        rendu = await m.a["montrer_biens"]([b["slug"] for b in beaucoup], "Mes villas", Tour(GREG, "r1"))
        for b in [*BIENS_P[:3], *beaucoup[:3]]:
            await m.a["voir_annonce"](b["slug"], Tour(GREG, "r1"))
        return rendu, panneau.liste(), panneau.cartes()

    (rendu, liste, cartes), _ = run(dans_le_panneau(TOUR_P, tour))
    assert liste == [b["slug"] for b in beaucoup[:25]]
    assert rendu.startswith("25 bien(s) montré(s) en cartes dans le panneau.") and "Au-delà de 25, non montrés : 5." in rendu
    assert cartes == [{"genre": "bien", "ref": b["slug"]} for b in [*BIENS_P[:3], beaucoup[0]]]


def test_supprimer_refuse_dans_le_panneau(tmp_path, monkeypatch):
    m = monde_du_panneau(tmp_path, monkeypatch, avec_panneau(CONF_WA))
    rendu, t = run(dans_le_panneau(TOUR_P, lambda: m.a["supprimer_annonce"]("cologny-villa-lac", Tour(GREG, "s1"))))
    assert "«\u00a0Je ne supprime pas de bien. Je peux archiver X.\u00a0»" in rendu
    assert "« Villa contemporaine avec vue sur le lac », Villa, Cologny" in rendu
    assert rendu.startswith("Rien n'est préparé")
    # Rien de préparé : confirmer_action n'a rien à confirmer, la gestion n'a reçu qu'une lecture.
    assert m.etats.lire(GREG, "a_confirmer") is None
    assert [(a[0], a[1]) for a in m.site.appels] == [("GET", "/annonces/cologny-villa-lac")]
    # Un bien inconnu : le refus tient quand même.
    rendu, _ = run(dans_le_panneau(TOUR_Q, lambda: m.a["supprimer_annonce"]("inconnu-x", Tour(GREG, "s2"))))
    assert rendu.startswith("Rien n'est préparé") and m.etats.lire(GREG, "a_confirmer") is None


def test_supprimer_hors_tour_inchange(tmp_path, monkeypatch):
    for conf, nom in ((CONF_WA, "eteint"), (avec_panneau(CONF_WA), "allume")):
        m = monde_du_panneau(tmp_path, monkeypatch, conf, nom)
        rendu = run(m.a["supprimer_annonce"]("cologny-villa-lac", Tour(GREG, "s1")))
        assert rendu == ("À confirmer (supprimer) : « Villa contemporaine avec vue sur le lac », Cologny (CHF 9’500’000) ; elle sera "
                         "retirée du site pour de bon, avec ses photos. Demande un oui explicite ; n'appelle confirmer_action qu'au "
                         "message suivant, après ce oui.")
        assert m.etats.lire(GREG, "a_confirmer")["action"] == "supprimer"


# La fiche montrée part telle quelle (décision 4)

APERCU_ANONYME = "la fiche PDF anonyme qui partira vient d'arriver dans la conversation"


def preparer_fiche(m, tour, **quoi):
    async def f():
        m.conversations()
        m.ecrit(GREG, VISITEUR)
        return await m.o["envoyer_a_un_contact"](VISITEUR, Tour(GREG, tour), nom="Anne Essai", fiche=True, **quoi)
    return f


def test_sans_prix_part_sans_prix(tmp_path, monkeypatch):
    m = monde_du_panneau(tmp_path, monkeypatch, avec_panneau(CONF_WA))
    # Tour 1 du panneau : la fiche sans prix d'un bien d'un site public, montrée dans le panneau (gardée par l'aiguillage,
    # pas sur WhatsApp).
    rendu, t = run(dans_le_panneau(TOUR_P, lambda: m.a["fiche_pdf"]("anonyme", "fr", Tour(GREG, "f1"), slug="marbella-villa-olie",
                                                                     sans_prix=True)))
    assert rendu.startswith("Fiche PDF envoyée dans la conversation") and m.composees[-1][2] is True
    # Le vrai dépôt chez Meta (televerser de l'expéditeur dessous), même pendant le tour.
    assert m.brut.deposes == 1 and [p["nom"] for p in t["pieces"]] == ["villa-andalouse-avec-piscine.pdf"]
    gardee = m.etats.lire(GREG, CLE_DERNIERE_FICHE)
    assert {k: gardee[k] for k in ("media", "nom", "legende", "slug", "client", "sans_prix")} == {
        "media": "MEDIA1", "nom": "villa-andalouse-avec-piscine.pdf", "legende": "Villa andalouse avec piscine",
        "slug": "marbella-villa-olie", "client": True, "sans_prix": True}
    # Tour 2 : « Envoie la fiche à Anne » : la fiche gardée, sans composer ni redéposer.
    pret, _ = run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "f2", slug="marbella-villa-olie")))
    assert len(m.composees) == 1 and m.brut.deposes == 1
    assert "la dernière fiche PDF montrée (villa-andalouse-avec-piscine.pdf) partira telle quelle" in pret
    envoi = m.etats.lire(GREG, "envoi_a_confirmer")
    assert envoi["document"] == {"document": "MEDIA1", "nom": "villa-andalouse-avec-piscine.pdf",
                                 "legende": "Villa andalouse avec piscine"}
    assert envoi["slug"] == "marbella-villa-olie" and envoi["sujet"] == "la fiche d'un bien"
    # La suite d'avant : au oui, le document gardé part au client.
    fait = run(m.o["confirmer_envoi"](Tour(GREG, "f3")))
    # (Le faux site n'a pas de recherches : l'inscription, panneau allumé, ne se fait pas, et le texte le dit.)
    assert fait.startswith("Message envoyé à Anne Essai.") and m.brut.pour(VISITEUR, "document")[-1][3] == "MEDIA1"


def test_fiche_qui_nomme_la_rue_recomposee_sans_prix(tmp_path, monkeypatch):
    """La fiche du courtier d'un bien d'un site sous mot de passe garde la rue : elle ne part pas telle quelle à un client.
    La fiche anonyme est recomposée avec la commune pour adresse, sans prix comme celle montrée, et dans sa langue."""
    m = monde_du_panneau(tmp_path, monkeypatch, avec_panneau(CONF_WA))
    run(dans_le_panneau(TOUR_P, lambda: m.a["fiche_pdf"]("anonyme", "en", Tour(GREG, "r1"), slug="cologny-villa-lac", sans_prix=True)))
    assert "Chemin du Lac" in json.dumps(m.composees[-1][0], ensure_ascii=False)
    assert m.etats.lire(GREG, CLE_DERNIERE_FICHE)["client"] is False
    pret, _ = run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "r2", slug="cologny-villa-lac")))
    assert APERCU_ANONYME in pret and len(m.composees) == 2
    fiche, version, sans_prix = m.composees[-1]
    assert version == "anonyme" and sans_prix is True and fiche["adresse"] == "Cologny"
    assert "Chemin du Lac" not in json.dumps(fiche, ensure_ascii=False)
    envoi = m.etats.lire(GREG, "envoi_a_confirmer")
    assert envoi["document"]["document"] == "MEDIA2" and envoi["document"]["nom"].endswith("-en.pdf")
    # La fiche à la marque ne part jamais telle quelle non plus.
    run(dans_le_panneau(TOUR_P, lambda: m.a["fiche_pdf"]("marque", "fr", Tour(GREG, "r3"), slug="marbella-villa-olie")))
    assert m.etats.lire(GREG, CLE_DERNIERE_FICHE)["client"] is False
    run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "r4", slug="marbella-villa-olie")))
    assert m.composees[-1][1] == "anonyme" and m.etats.lire(GREG, "envoi_a_confirmer")["document"]["document"] == "MEDIA4"


def test_hors_site_part(tmp_path, monkeypatch):
    m = monde_du_panneau(tmp_path, monkeypatch, avec_panneau(CONF_WA))
    run(dans_le_panneau(TOUR_P, lambda: asyncio.to_thread(garder_derniere_fiche, m.s, GREG, "MEDIA9", "villa-du-lac.pdf",
                                                          "Villa au bord du lac", "", client=True)))
    # Sans slug, la fiche gardée n'est pas désignée par « la villa » : le refus d'avant, rien de préparé.
    with pytest.raises(ValueError, match="fiche : avec l'annonce du bien.*seulement si texte nomme son titre"):
        run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "h0", texte="Bonjour Anne, voici la villa.")))
    assert m.etats.lire(GREG, "envoi_a_confirmer") is None
    # Le texte nomme son titre (accents et ponctuation à part) : elle part.
    pret, _ = run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "h1", texte="Bonjour Anne, voici la villa au bord du lac.")))
    assert pret.startswith("À confirmer (envoi à Anne Essai, +41790000002) : la dernière fiche PDF montrée (villa-du-lac.pdf)")
    envoi = m.etats.lire(GREG, "envoi_a_confirmer")
    assert envoi["document"]["document"] == "MEDIA9" and envoi["slug"] == "" and envoi["texte"] == "Bonjour Anne, voici la villa au bord du lac."
    assert m.composees == [] and not any(a[1].startswith("/annonces") for a in m.site.appels)
    # Les contrôles du numéro restent : un gestionnaire, jamais.
    with pytest.raises(ValueError, match="gestionnaire"):
        run(dans_le_panneau(TOUR_Q, lambda: m.o["envoyer_a_un_contact"](test_lot7_4.JULIEN, Tour(GREG, "h2"), fiche=True)))
    # Une fiche hors du site qui ne peut pas partir telle quelle (à la marque, ou qui nomme la rue), ou aucune : le refus d'avant.
    for gardee in ({**m.etats.lire(GREG, CLE_DERNIERE_FICHE), "client": False}, None):
        m.etats.ecrire(GREG, CLE_DERNIERE_FICHE, gardee)
        with pytest.raises(ValueError, match="fiche : avec l'annonce du bien"):
            run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "h3", texte="Voici la villa au bord du lac.")))


def test_sans_slug_le_fichier_designe(tmp_path, monkeypatch):
    """Sans slug, le nom du fichier gardé (sans .pdf) désigne aussi la fiche ; un titre d'un seul mot ne désigne rien."""
    m = monde_du_panneau(tmp_path, monkeypatch, avec_panneau(CONF_WA))
    run(dans_le_panneau(TOUR_P, lambda: asyncio.to_thread(garder_derniere_fiche, m.s, GREG, "MEDIA9", "villa-du-lac-en.pdf",
                                                          "Lakeside villa", "", client=True)))
    pret, _ = run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "d1", texte="Here is villa-du-lac.")))
    assert "(villa-du-lac-en.pdf) partira telle quelle" in pret
    run(dans_le_panneau(TOUR_P, lambda: asyncio.to_thread(garder_derniere_fiche, m.s, GREG, "MEDIA8", "villa.pdf", "Villa", "",
                                                          client=True)))
    with pytest.raises(ValueError, match="fiche : avec l'annonce du bien"):
        run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "d2", texte="Voici la villa.")))


def test_hors_site_non_anonyme_pas_client(tmp_path, monkeypatch):
    """Une fiche hors du site faite de photos et de textes du courtier, sans plaquette ni page : montrée dans le panneau,
    elle ne part telle quelle que si elle passe le contrôle anonyme (un téléphone dans la description : non) et que ses
    textes ne nomment pas la rue."""
    from test_fiche_document_16_12 import hors_du_site

    o, s, _ = hors_du_site(tmp_path, monkeypatch)
    propre = "Une villa lumineuse ouverte sur le lac et les Alpes, avec un grand jardin."
    for tour, description, client in (("n1", propre, True),
                                      ("n2", propre + " Visites au +41 22 000 11 11.", False)):
        run(dans_le_panneau(TOUR_P, lambda: o["fiche_pdf"]("anonyme", "fr", Tour(GREG, tour), medias=[2, 3],
                                                          titre="Villa à Cologny", description=description)))
        assert s.etats.lire(GREG, CLE_DERNIERE_FICHE)["client"] is client, tour
    # Une adresse qui n'est pas vide (pas de commune hors du site) : pas telle quelle non plus.
    run(dans_le_panneau(TOUR_P, lambda: o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "n3"), medias=[2, 3], titre="Villa à Cologny",
                                                      adresse="Résidence Les Hauts, Champel", description=propre)))
    assert s.etats.lire(GREG, CLE_DERNIERE_FICHE)["client"] is False


def test_residence_recomposee(tmp_path, monkeypatch):
    """Une adresse sans rue lisible (une résidence, un quartier) n'est pas la commune : la fiche gardée ne part pas telle
    quelle, la fiche anonyme est recomposée avec la commune pour adresse."""
    villa = {**BIENS_P[0], "adresse": "Résidence Les Hauts, Champel"}
    m = monde_du_panneau(tmp_path, monkeypatch, avec_panneau(CONF_WA))
    monkeypatch.setattr(test_lot7_4, "ANNONCES", [villa, *BIENS_P[1:]])
    run(dans_le_panneau(TOUR_P, lambda: m.a["fiche_pdf"]("anonyme", "fr", Tour(GREG, "c1"), slug="cologny-villa-lac")))
    assert m.composees[-1][0]["adresse"] == "Résidence Les Hauts, Champel"
    assert m.etats.lire(GREG, CLE_DERNIERE_FICHE)["client"] is False
    pret, _ = run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "c2", slug="cologny-villa-lac")))
    assert APERCU_ANONYME in pret and len(m.composees) == 2
    assert m.composees[-1][0]["adresse"] == "Cologny" and "Résidence" not in json.dumps(m.composees[-1][0], ensure_ascii=False)


def test_prix_change_recompose(tmp_path, monkeypatch):
    """La fiche d'un site public, gardée : le prix de l'annonce change après sa composition, elle est recomposée (anonyme,
    sans prix comme celle montrée) ; inchangée, elle part telle quelle."""
    m = monde_du_panneau(tmp_path, monkeypatch, avec_panneau(CONF_WA))
    run(dans_le_panneau(TOUR_P, lambda: m.a["fiche_pdf"]("anonyme", "fr", Tour(GREG, "x1"), slug="marbella-villa-olie",
                                                         sans_prix=True)))
    gardee = m.etats.lire(GREG, CLE_DERNIERE_FICHE)
    assert gardee["client"] is True
    pret, _ = run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "x2", slug="marbella-villa-olie")))
    assert "partira telle quelle" in pret and len(m.composees) == 1
    monkeypatch.setattr(test_lot7_4, "ANNONCES", [BIENS_P[0], {**BIENS_P[1], "prix": "EUR 1’000’000"}, *BIENS_P[2:]])
    pret, _ = run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "x3", slug="marbella-villa-olie")))
    assert APERCU_ANONYME in pret and len(m.composees) == 2 and m.composees[-1][1:] == ("anonyme", True)
    assert m.etats.lire(GREG, "envoi_a_confirmer")["document"]["document"] == "MEDIA2"
    assert gardee["etat"]["prix"] == BIENS_P[1]["prix"]
    # Masquée depuis : recomposée aussi.
    m.etats.ecrire(GREG, CLE_DERNIERE_FICHE, gardee)
    monkeypatch.setattr(test_lot7_4, "ANNONCES", [BIENS_P[0], {**BIENS_P[1], "masquee": True}, *BIENS_P[2:]])
    run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "x4", slug="marbella-villa-olie")))
    assert len(m.composees) == 3


def test_autre_bien_recompose(tmp_path, monkeypatch):
    m = monde_du_panneau(tmp_path, monkeypatch, avec_panneau(CONF_WA))
    run(dans_le_panneau(TOUR_P, lambda: m.a["fiche_pdf"]("anonyme", "fr", Tour(GREG, "a1"), slug="cologny-villa-lac", sans_prix=True)))
    # « Envoie la fiche de l'autre bien à Anne » : la fiche gardée ne part pas, l'anonyme est composée, avec son prix.
    pret, _ = run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "a2", slug="marbella-villa-olie")))
    assert APERCU_ANONYME in pret
    assert len(m.composees) == 2 and m.composees[-1][1:] == ("anonyme", False)
    assert m.etats.lire(GREG, "envoi_a_confirmer")["document"]["document"] == "MEDIA2"


def test_vieille_fiche_recompose(tmp_path, monkeypatch):
    m = monde_du_panneau(tmp_path, monkeypatch, avec_panneau(CONF_WA))
    m.etats.ecrire(GREG, CLE_DERNIERE_FICHE, {"media": "MEDIA9", "nom": "vieille.pdf", "legende": "Villa", "slug": "cologny-villa-lac",
                                              "quand": time.time() - 25 * 3600})
    assert derniere_fiche(m.s, GREG, "cologny-villa-lac") is None
    pret, _ = run(dans_le_panneau(TOUR_Q, preparer_fiche(m, "v1", slug="cologny-villa-lac")))
    assert APERCU_ANONYME in pret and len(m.composees) == 1
    assert m.etats.lire(GREG, "envoi_a_confirmer")["document"]["document"] == "MEDIA1"


def _whatsapp_inchange(tmp_path, monkeypatch, conf, nom):
    m = monde_du_panneau(tmp_path, monkeypatch, conf, nom)
    # Hors tour : la fiche sans prix part sur WhatsApp, rien n'est gardé.
    run(m.a["fiche_pdf"]("anonyme", "fr", Tour(GREG, "w1"), slug="cologny-villa-lac", sans_prix=True))
    assert m.brut.pour(GREG, "document") and m.etats.lire(GREG, CLE_DERNIERE_FICHE) is None
    # Même une fiche gardée (d'un tour du panneau) ne sert pas hors tour : la fiche anonyme est composée, comme avant.
    with panneau.dans_le_tour(TOUR_P, GREG, "greg@agence.ch"):
        garder_derniere_fiche(m.s, GREG, "MEDIA9", "gardee.pdf", "Villa", "cologny-villa-lac", client=True)
    pret = run(preparer_fiche(m, "w2", slug="cologny-villa-lac")())
    assert pret.startswith(f"À confirmer (envoi à Anne Essai, +41790000002) : {APERCU_ANONYME}.")
    assert len(m.composees) == 2 and m.composees[-1][1:] == ("anonyme", False)
    assert m.etats.lire(GREG, "envoi_a_confirmer")["document"]["document"] == "MEDIA2"
    # L'aperçu part dans la conversation WhatsApp du courtier, comme avant.
    assert m.brut.pour(GREG, "document")[-1][3] == "MEDIA2"
    # Sans slug, le refus d'avant.
    with pytest.raises(ValueError, match="fiche : avec l'annonce du bien"):
        run(preparer_fiche(m, "w3")())


def test_whatsapp_reglage_eteint_inchange(tmp_path, monkeypatch):
    _whatsapp_inchange(tmp_path, monkeypatch, CONF_WA, "eteint")


def test_whatsapp_reglage_allume_inchange(tmp_path, monkeypatch):
    _whatsapp_inchange(tmp_path, monkeypatch, avec_panneau(CONF_WA), "allume")


def test_garder_hors_tour_n_ecrit_rien(tmp_path, monkeypatch):
    m = monde_du_panneau(tmp_path, monkeypatch)
    garder_derniere_fiche(m.s, GREG, "MEDIA9", "x.pdf", "Villa", "cologny-villa-lac")
    assert m.etats.lire(GREG, CLE_DERNIERE_FICHE) is None
    # Un tour fermé (une tâche lancée pendant le tour qui écrit après) : rien non plus.
    with panneau.dans_le_tour(TOUR_P, GREG, "greg@agence.ch"):
        t = panneau.TOUR.get()
    jeton = panneau.TOUR.set(t)
    try:
        garder_derniere_fiche(m.s, GREG, "MEDIA9", "x.pdf", "Villa", "cologny-villa-lac")
        panneau.noter_liste(["cologny-villa-lac"])
    finally:
        panneau.TOUR.reset(jeton)
    assert m.etats.lire(GREG, CLE_DERNIERE_FICHE) is None and t["liste"] == []


def test_fiche_pour_client(tmp_path, monkeypatch):
    from packs.immobilier.annonces import fiche_pour_client

    m = monde_du_panneau(tmp_path, monkeypatch)
    rue, commune = {"adresse": "Chemin du Lac 12, 1223 Cologny"}, {"adresse": "Cologny"}
    assert not fiche_pour_client(m.s, "cologny-villa-lac", "anonyme", rue)
    assert fiche_pour_client(m.s, "marbella-villa-olie", "anonyme", rue)  # un site public montre déjà l'adresse
    assert not fiche_pour_client(m.s, "marbella-villa-olie", "marque", commune)
    # Une résidence ou un quartier n'est pas la commune ; la commune seule, oui.
    residence = {"adresse": "Résidence Les Hauts, Champel"}
    assert not fiche_pour_client(m.s, "cologny-villa-lac", "anonyme", residence, "Cologny")
    assert fiche_pour_client(m.s, "cologny-villa-lac", "anonyme", commune, "Cologny")
    assert fiche_pour_client(m.s, "cologny-villa-lac", "anonyme", {"adresse": ""}, "Cologny")
    assert not fiche_pour_client(m.s, "cologny-villa-lac", "anonyme", commune)
    # Hors du site, pas de commune : l'adresse vide seulement.
    assert fiche_pour_client(m.s, "", "anonyme", {"adresse": ""}) and not fiche_pour_client(m.s, "", "anonyme", rue)
    assert not fiche_pour_client(m.s, "", "anonyme", commune) and not fiche_pour_client(m.s, "", "anonyme", residence)
