"""Le vocal de Greg du 26.11.2026 : « je demande à Alix le dossier d'une maison, il manque des photos ; je le lui dis, elle
me le renvoie avec toutes les photos ». La fiche d'une annonce n'en prenait que 11 par défaut (photos_max), et le choix
des photos par Claude écartait les autres : le premier envoi était incomplet sans que l'outil le dise.

Le cas est celui du bien d'essai du site (tests/gestion-faux.mjs du dépôt fourseasonsproperties, PR #160 et #162) :
essai-propriete-off-market, le double de la maison de Cologny, avec ses 15 photos."""

import asyncio
import re
import tempfile

import httpx
import pytest

from noyau import stockage
from noyau.roles import Personnes, lire_gestionnaires
from packs.immobilier import annonces as module_annonces
from packs.immobilier import fiche as fiches
from packs.immobilier.annonces import Services, fiche_du_site, outils
from packs.immobilier.gestion import Gestion
from packs.immobilier.redaction import POIDS_PHOTO, Choisisseuse
from test_lot7_2 import CONF, GREG, FausseRedactrice, FauxSite, Tour, run
from test_lot7_3 import JPEG, ExpPdf, avec_service

ESSAI = "essai-propriete-off-market"
# Les 15 photos du bien d'essai, dans l'ordre de l'annonce (celles de cologny-demeure-de-prestige-vue-lac).
PHOTOS_ESSAI = ["cologny-10-reception.jpg", "cologny-01-vue-lac.jpg", "cologny-02-parc-lac.jpg", "cologny-03-vue-aerienne.jpg",
                "cologny-04-piscine-aerienne.jpg", "cologny-05-portail.jpg", "cologny-06-cour-garages.jpg", "cologny-07-facade.jpg",
                "cologny-08-terrasse-vue-lac.jpg", "cologny-09-salon-cheminee.jpg", "cologny-11-chambre-vue-lac.jpg",
                "cologny-12-chambre.jpg", "cologny-13-sejour.jpg", "cologny-14-salle-a-manger.jpg", "cologny-15-cuisine.jpg"]


def photo(nom: str) -> bytes:
    """Une photo JPEG que pdf-lib sait poser, propre à chaque nom."""
    return JPEG + nom.encode()


class SiteEssai(FauxSite):
    """La gestion du site avec le bien d'essai : sa fiche et ses 15 photos. `pannes` : les photos qui échouent une fois
    (une panne passagère), `absentes` : celles qui ne se lisent jamais, `lourdes` : celles qui pèsent ce poids."""

    def __init__(self, pannes=(), absentes=(), lourdes=None):
        super().__init__()
        self.annonces[ESSAI] = {"slug": ESSAI, "titre": "Propriété d'essai off-market", "localite": "Cologny", "prix": "CHF 20’000’000.-",
                                "categorie": "Maison individuelle", "photos": [[p, ""] for p in PHOTOS_ESSAI], "courtier": "greg"}
        self.pannes, self.absentes, self.lourdes = set(pannes), set(absentes), lourdes or {}
        self.lues = []

    def __call__(self, r: httpx.Request) -> httpx.Response:
        if r.url.path.startswith("/gestion/images/"):
            nom = r.url.path.rsplit("/", 1)[1]
            self.lues.append(nom)
            if nom in self.pannes:
                self.pannes.discard(nom)
                return httpx.Response(503, text="indisponible")
            if nom in self.absentes:
                return httpx.Response(404, text="absente")
            return httpx.Response(200, content=photo(nom) + bytes(self.lourdes.get(nom, 0)))
        if r.url.path.endswith(f"/annonces/{ESSAI}/fiche"):
            return httpx.Response(200, json={"fiche": {
                "langue": "fr", "titre": "Propriété d'essai off-market", "adresse": "Cologny, adresse sur demande",
                "confidentiel": "Document confidentiel, mandat off-market", "prix": "CHF 20’000’000.-", "accroche": "Face au lac.",
                "description": ["Une maison de maître."], "chiffres": [], "details": [], "equipements": [], "reference": "ESSA-I000",
                "photos": [f"/gestion/images/{p}" for p in PHOTOS_ESSAI], "contact": None}})
        return super().__call__(r)


class ClaudeDuChoix:
    """Claude qui choisit les photos d'une fiche comme sa consigne le demande : « au plus N photos ». `garde` : les numéros
    qu'il rend (il écarte les autres) ; par défaut, toutes les photos montrées, dans leur ordre, jusqu'au plafond."""

    def __init__(self, garde=None):
        self.messages = self
        self.garde = garde
        self.demandes = []

    async def create(self, **k):
        contenu = k["messages"][0]["content"]
        montrees = sum(1 for c in contenu if c["type"] == "image")
        plafond = int(re.search(r"au plus (\d+) photos", contenu[-1]["text"]).group(1))
        self.demandes.append((montrees, plafond))
        ordre = (self.garde or list(range(1, montrees + 1)))[:plafond]
        return type("R", (), {"content": [type("B", (), {"text": '{"ordre": %s}' % ordre})()]})()


def services(site, claude=None, exp=None):
    personnes = Personnes(CONF, lire_gestionnaires('{"' + GREG + '": "greg@agence.ch"}'))
    url = f"sqlite:///{tempfile.mkdtemp()}/fsp.db"
    exp = exp or ExpPdf()
    choix = Choisisseuse("cle", CONF.entreprise, client=claude or ClaudeDuChoix())
    s = Services(Gestion(CONF.gestion, "cle-gestion", transport=httpx.MockTransport(site)), personnes, stockage.Medias(url),
                 stockage.Etats(url), exp, FausseRedactrice(), CONF.gestion.noms_interdits, None, choix, CONF.gestion.fiche, CONF.entreprise)
    return s, {f.__name__: f for f in outils(s)}, exp


@pytest.fixture
def composees(monkeypatch):
    """Les photos que reçoit le service de fiche, sans Node : une liste par fiche composée."""
    vues = []

    async def composer(fiche, photos, modele, version="marque", sans_prix=False, marque=""):
        vues.append(list(photos))
        return b"%PDF-1.7 fiche"

    monkeypatch.setattr(fiches, "composer", composer)
    return vues


@avec_service
def test_le_dossier_du_bien_d_essai_part_avec_toutes_ses_photos():
    """Le vocal de Greg, rejoué sur le bien d'essai : « le dossier de la maison », sans nombre de photos. Le PDF composé
    par le vrai service de fiche porte les 15 photos de l'annonce (il en portait 11), et l'outil le dit."""
    site, claude = SiteEssai(), ClaudeDuChoix()
    _, o, exp = services(site, claude)
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI))
    pdf = exp.deposes[0][0]
    assert pdf.startswith(b"%PDF") and len(re.findall(rb"/Subtype\s*/Image", pdf)) == 15
    assert "15 photo(s), toutes celles de l'annonce" in r
    assert claude.demandes == [(15, 15)]  # Claude choisit la couverture et l'ordre de toutes, sans plafond plus bas


def test_le_choix_de_claude_n_ecarte_aucune_photo(composees):
    """Claude rend la couverture et quatre photos (il écarte les autres) : elles passent d'abord, et les dix autres
    suivent dans l'ordre de l'annonce. Une photo trop lourde pour lui être montrée reste aussi dans la fiche."""
    lourde = "cologny-15-cuisine.jpg"
    site = SiteEssai(lourdes={lourde: POIDS_PHOTO})
    _, o, _ = services(site, ClaudeDuChoix(garde=[2, 8, 1, 13, 12]))
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI))
    envoyees = composees[0]
    rang = {photo(p): i for i, p in enumerate(PHOTOS_ESSAI)}
    assert len(envoyees) == 15 and "15 photo(s), toutes celles de l'annonce" in r
    assert [rang[p] for p in envoyees[:5]] == [1, 7, 0, 12, 11]  # la couverture et l'ordre de Claude
    assert [rang.get(p, 14) for p in envoyees[5:]] == [2, 3, 4, 5, 6, 8, 9, 10, 13, 14]  # puis les autres, sans en perdre


def test_une_photo_qui_ne_se_lit_pas_du_premier_coup(composees):
    """Une panne passagère de la gestion ne fait plus sauter une photo sans bruit : elle est relue. Une photo qui ne se lit
    jamais manque, et l'outil le dit, pour qu'Alix ne dise pas qu'elles y sont toutes."""
    site = SiteEssai(pannes={"cologny-03-vue-aerienne.jpg"}, absentes={"cologny-12-chambre.jpg"})
    _, o, _ = services(site)
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI))
    assert site.lues.count("cologny-03-vue-aerienne.jpg") == 2 and site.lues.count("cologny-12-chambre.jpg") == 1  # 404 : pas relue
    assert len(composees[0]) == 14 and photo("cologny-03-vue-aerienne.jpg") in composees[0]
    assert "14 photo(s) sur les 15 de l'annonce (1 illisible(s))" in r and "sans dire qu'elles y sont toutes" in r


def test_trop_lourdes_pour_un_pdf_envoye_sur_whatsapp(composees, monkeypatch):
    """Des photos qui, ensemble, dépasseraient le poids d'un PDF qu'on peut envoyer : celles qui tiennent partent, et l'outil
    dit combien manquent et pourquoi."""
    monkeypatch.setattr(module_annonces, "POIDS_FICHE", sum(len(photo(p)) for p in PHOTOS_ESSAI[:13]))
    _, o, _ = services(SiteEssai())
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI))
    assert len(composees[0]) == 13
    assert "13 photo(s) sur les 15 de l'annonce (2 trop lourde(s) pour un PDF envoyé sur WhatsApp)" in r


def test_moins_de_photos_seulement_sur_demande(composees):
    """photos_max, s'il en veut moins ; garder_ordre sans nombre : toutes, dans l'ordre de l'annonce ; la fiche partenaire
    (reseau.py, fiche_du_site sans nombre) : toutes aussi."""
    s, o, _ = services(SiteEssai())
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI, photos_max=6))
    assert len(composees[-1]) == 6 and "6 photo(s) sur les 15 de l'annonce, comme demandé" in r
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI, garder_ordre=True))
    assert composees[-1] == [photo(p) for p in PHOTOS_ESSAI]
    _, _, f = asyncio.run(fiche_du_site(s, "greg@agence.ch", ESSAI, "anonyme", "fr", True))
    assert f["nb_photos"] == 15 and len(composees[-1]) == 15


def test_la_fiche_d_un_bien_hors_du_site_garde_toutes_les_photos_recues(composees):
    """Le même défaut pour un bien hors du site : 15 photos reçues, 11 dans la fiche. Toutes y sont désormais."""
    s, o, _ = services(SiteEssai())
    numeros = [s.medias.noter(GREG, "image", f"IMG{i}", "image/jpeg") for i in range(15)]
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=numeros, titre="Maison de maître avec vue sur le lac",
                           description="Une maison de maître face au lac, avec son parc et sa piscine.", adresse="Cologny"))
    assert len(composees[0]) == 15 and "15 photo(s), toutes celles reçues" in r
