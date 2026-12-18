"""Le vocal de Greg du 26.11.2026 : « je demande à Alix le dossier d'une maison, il manque des photos ; je le lui dis, elle
me le renvoie avec toutes les photos ». La fiche d'une annonce n'en prenait que 11 par défaut (photos_max), et le choix
des photos par Claude écartait les autres : le premier envoi était incomplet sans que l'outil le dise.

Le cas est celui du bien d'essai du site (tests/gestion-faux.mjs du dépôt fourseasonsproperties, PR #160 et #162) :
essai-propriete-off-market, le double de la maison de Cologny, avec ses 15 photos. La relecture du 27.11.2026 a ajouté
photos_max (jamais moins que demandé), le poids et la mémoire, les photos vraiment posées et le message de l'outil."""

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
FIN = "Dis-le en une phrase, sans répéter son contenu."


def photo(nom: str) -> bytes:
    """Une photo JPEG que pdf-lib sait poser, propre à chaque nom."""
    return JPEG + nom.encode()


class SiteEssai(FauxSite):
    """La gestion du site avec le bien d'essai : sa fiche et ses photos (les 15 du bien d'essai, ou `photos`). `pannes` :
    les photos qui échouent une fois, avec ce statut (503 par défaut) ; `absentes` : celles qui ne se lisent jamais ;
    `lourdes` : celles qui pèsent ce poids de plus."""

    def __init__(self, pannes=(), absentes=(), lourdes=None, photos=None):
        super().__init__()
        self.noms = list(photos or PHOTOS_ESSAI)
        self.annonces[ESSAI] = {"slug": ESSAI, "titre": "Propriété d'essai off-market", "localite": "Cologny", "prix": "CHF 20’000’000.-",
                                "categorie": "Maison individuelle", "photos": [[p, ""] for p in self.noms], "courtier": "greg"}
        self.pannes = dict(pannes) if isinstance(pannes, dict) else {p: 503 for p in pannes}
        self.absentes, self.lourdes = set(absentes), lourdes or {}
        self.lues = []

    def __call__(self, r: httpx.Request) -> httpx.Response:
        if r.url.path.startswith("/gestion/images/"):
            nom = r.url.path.rsplit("/", 1)[1]
            self.lues.append(nom)
            if nom in self.pannes:
                return httpx.Response(self.pannes.pop(nom), text="indisponible")
            if nom in self.absentes:
                return httpx.Response(404, text="absente")
            return httpx.Response(200, content=photo(nom) + bytes(self.lourdes.get(nom, 0)))
        if r.url.path.endswith(f"/annonces/{ESSAI}/fiche"):
            return httpx.Response(200, json={"fiche": {
                "langue": "fr", "titre": "Propriété d'essai off-market", "adresse": "Cologny, adresse sur demande",
                "confidentiel": "Document confidentiel, mandat off-market", "prix": "CHF 20’000’000.-", "accroche": "Face au lac.",
                "description": ["Une maison de maître."], "chiffres": [], "details": [], "equipements": [], "reference": "ESSA-I000",
                "photos": [f"/gestion/images/{p}" for p in self.noms], "contact": None}})
        return super().__call__(r)


class ModeleDuChoix:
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


def services(site, choisisseur=None, exp=None):
    personnes = Personnes(CONF, lire_gestionnaires('{"' + GREG + '": "greg@agence.ch"}'))
    url = f"sqlite:///{tempfile.mkdtemp()}/fsp.db"
    exp = exp or ExpPdf()
    choix = Choisisseuse("cle", CONF.entreprise, client=choisisseur or ModeleDuChoix())
    s = Services(Gestion(CONF.gestion, "cle-gestion", transport=httpx.MockTransport(site)), personnes, stockage.Medias(url),
                 stockage.Etats(url), exp, FausseRedactrice(), CONF.gestion.noms_interdits, None, choix, CONF.gestion.fiche, CONF.entreprise)
    return s, {f.__name__: f for f in outils(s)}, exp


@pytest.fixture
def composees(monkeypatch):
    """Les photos que reçoit le service de fiche, sans Node : une liste par fiche composée. `posees` : ce que le service
    dirait avoir posé (toutes, par défaut)."""
    class Vues(list):
        posees = None

    vues = Vues()

    async def composer(fiche, photos, modele, version="marque", sans_prix=False, marque=""):
        vues.append(list(photos))
        pdf = fiches.Fiche(b"%PDF-1.7 fiche")
        pdf.photos = vues.posees if vues.posees is not None else len(photos)
        return pdf

    monkeypatch.setattr(fiches, "composer", composer)
    monkeypatch.setattr(module_annonces, "PAUSE_RELECTURE", 0)
    return vues


def rangs(photos, noms=PHOTOS_ESSAI, lourde=None):
    """Le rang de chaque photo dans l'annonce (une photo alourdie se reconnaît par son nom)."""
    index = {photo(n): i for i, n in enumerate(noms)}
    return [index.get(p, noms.index(lourde) if lourde else -1) for p in photos]


@avec_service
def test_le_dossier_du_bien_d_essai_part_avec_toutes_ses_photos():
    """Le vocal de Greg, rejoué sur le bien d'essai : « le dossier de la maison », sans nombre de photos. Le PDF composé
    par le vrai service de fiche porte les 15 photos de l'annonce (il en portait 11), et l'outil le dit."""
    site, choisisseur = SiteEssai(), ModeleDuChoix()
    _, o, exp = services(site, choisisseur)
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI))
    pdf = exp.deposes[0][0]
    assert pdf.startswith(b"%PDF") and dessinees(pdf) == 15
    assert r.endswith(f"15 photo(s), toutes celles de l'annonce). {FIN}")
    assert choisisseur.demandes == [(15, 15)]  # le modèle choisit la couverture et l'ordre de toutes, sans plafond plus bas


def dessinees(pdf: bytes) -> int:
    """Les photos dessinées dans le PDF. Typst écrit une seule fois une image posée plusieurs fois (les photos d'essai,
    réécrites depuis le même JPEG, sont identiques) : on compte ce que les pages dessinent, pas les objets image."""
    import io

    from pypdf import PdfReader

    lecteur = PdfReader(io.BytesIO(pdf))
    return sum(fiches._images_dessinees(p, lecteur) for p in lecteur.pages)


@avec_service
def test_une_photo_que_pdf_lib_ne_pose_pas_est_comptee():
    """Le service de fiche saute sans bruit une image qu'il ne sait pas lire : l'outil compte les photos vraiment posées."""
    vieux = SiteEssai().__call__

    def appel(r):
        if r.url.path.endswith("/cologny-07-facade.jpg"):
            return httpx.Response(200, content=b"\xff\xd8\xffpas une image")
        return vieux(r)

    _, o, exp = services(appel)
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI))
    assert dessinees(exp.deposes[0][0]) == 14
    assert f"14 photo(s) sur les 15 de l'annonce). {FIN} Il en manque 1 (1 illisible(s)) : dis-le à Greg." in r


def test_le_choix_de_claude_n_ecarte_aucune_photo(composees):
    """Le modèle rend la couverture et quatre photos (il écarte les autres) : elles passent d'abord, puis celles qu'il a
    écartées, dans l'ordre de l'annonce. Une photo trop lourde pour lui être montrée telle quelle (plus de 3 Mo) est
    réduite pour la fiche, et il la voit (06.12.2026 : avant, il ne la voyait pas)."""
    lourde = "cologny-15-cuisine.jpg"
    choix = ModeleDuChoix(garde=[2, 8, 1, 13, 12])
    _, o, _ = services(SiteEssai(lourdes={lourde: POIDS_PHOTO}), choix)
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI))
    assert "15 photo(s), toutes celles de l'annonce" in r and choix.demandes == [(15, 15)]
    assert rangs(composees[0], lourde=lourde) == [1, 7, 0, 12, 11, 2, 3, 4, 5, 6, 8, 9, 10, 13, 14]
    assert max(map(len, composees[0])) <= module_annonces.POIDS_PHOTO_FICHE


def test_photos_max_ne_donne_jamais_moins_que_demande(composees):
    """Relecture du 27.11.2026 : avec photos_max, Claude pouvait en écarter (10 gardées sur 15), et l'outil disait « comme
    demandé ». Au moins autant de photos que les photos du bien : toutes ; moins : les plus belles, complétées des autres."""
    choisisseur = ModeleDuChoix(garde=list(range(1, 11)))
    _, o, _ = services(SiteEssai(), choisisseur)
    for demande in (15, 80):
        r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI, photos_max=demande))
        assert len(composees[-1]) == 15 and "15 photo(s), toutes celles de l'annonce" in r and "Il en manque" not in r
    assert rangs(composees[-1]) == list(range(15))  # les 10 de Claude, puis les 5 écartées
    noms = [f"photo-{i:02d}.jpg" for i in range(60)]
    _, o, _ = services(SiteEssai(photos=noms), choisisseur)
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI, photos_max=40))
    assert len(composees[-1]) == 40 and "40 photo(s) sur les 60 de l'annonce, comme demandé" in r
    # Les 10 du modèle parmi les 30 qu'il voit, puis celles qu'il n'a pas vues (de la 31e à la 40e), puis les écartées
    assert rangs(composees[-1], noms)[:20] == list(range(10)) + list(range(30, 40))
    assert choisisseur.demandes[-1] == (30, 40)


def test_moins_de_photos_seulement_sur_demande(composees):
    """photos_max, s'il en veut moins, même avec une photo absente (une autre la remplace) ; garder_ordre sans nombre :
    toutes, dans l'ordre de l'annonce ; fiche_du_site sans nombre : toutes."""
    s, o, _ = services(SiteEssai(absentes={"cologny-01-vue-lac.jpg"}))
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI, photos_max=6))
    assert len(composees[-1]) == 6 and r.endswith(f"6 photo(s) sur les 15 de l'annonce, comme demandé). {FIN}")
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI, photos_max=6, garder_ordre=True))
    assert rangs(composees[-1]) == [0, 2, 3, 4, 5, 6] and "comme demandé" in r
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI, garder_ordre=True))
    assert rangs(composees[-1]) == [0, *range(2, 15)]
    # Deux photos absentes, 14 demandées : il en manque une seule, et la raison compte celle-là
    _, o2, _ = services(SiteEssai(absentes={"cologny-01-vue-lac.jpg", "cologny-02-parc-lac.jpg"}))
    r = run(o2["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI, photos_max=14, garder_ordre=True))
    assert r.endswith(f"13 photo(s) sur les 14 demandées). {FIN} Il en manque 1 (1 illisible(s)) : dis-le à Greg.")
    _, _, f = asyncio.run(fiche_du_site(s, "greg@agence.ch", ESSAI, "anonyme", "fr", True))
    assert f["nb_photos"] == 14 and len(composees[-1]) == 14


def test_une_photo_qui_ne_se_lit_pas_du_premier_coup(composees):
    """Une panne passagère (503, 408, 429, pas de réponse) ne fait plus sauter une photo sans bruit : elle est relue après
    une courte pause. Une photo absente ne se relit pas ; elle manque, et une phrase à part le dit."""
    site = SiteEssai(pannes={"cologny-03-vue-aerienne.jpg": 503, "cologny-04-piscine-aerienne.jpg": 408,
                             "cologny-05-portail.jpg": 429}, absentes={"cologny-12-chambre.jpg"})
    _, o, _ = services(site)
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI))
    for nom in ("cologny-03-vue-aerienne.jpg", "cologny-04-piscine-aerienne.jpg", "cologny-05-portail.jpg"):
        assert site.lues.count(nom) == 2 and photo(nom) in composees[0]
    assert site.lues.count("cologny-12-chambre.jpg") == 1  # 404 : pas relue
    assert len(composees[0]) == 14
    assert r.endswith(f"14 photo(s) sur les 15 de l'annonce). {FIN} Il en manque 1 (1 illisible(s)) : dis-le à Greg.")


def test_une_photo_de_quinze_mega_octets_du_site(composees):
    """Le site accepte une photo jusqu'à 15 Mio (POIDS_PHOTO de sa gestion) : entre 15 Mo et 15 Mio, elle n'est plus
    refusée comme illisible."""
    nom = "cologny-01-vue-lac.jpg"
    _, o, _ = services(SiteEssai(lourdes={nom: 15 * 1024 * 1024 - 100 - len(photo(nom))}))
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI))
    assert len(composees[0]) == 15 and "toutes celles de l'annonce" in r


def test_la_lecture_s_arrete_au_poids_d_une_fiche(composees, monkeypatch):
    """Des photos qui, ensemble, dépasseraient le poids d'une fiche : la lecture s'arrête dès qu'il est atteint (les
    suivantes ne sont pas lues, la mémoire du conteneur est petite), celles qui tiennent partent, et l'outil dit combien
    manquent et pourquoi."""
    assert module_annonces.POIDS_FICHE == 30_000_000
    monkeypatch.setattr(module_annonces, "POIDS_FICHE", sum(len(photo(p)) for p in PHOTOS_ESSAI[:13]))
    site = SiteEssai()
    _, o, _ = services(site)
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI))
    assert len(composees[0]) == 13 and site.lues == PHOTOS_ESSAI[:14]
    assert f"13 photo(s) sur les 15 de l'annonce). {FIN} Il en manque 2 (2 au-delà des " in r and r.endswith(" : dis-le à Greg.")


def test_un_pdf_trop_lourd_pour_whatsapp_ne_part_pas(composees, monkeypatch):
    """Au-delà de la limite d'un document WhatsApp, une erreur claire, et rien n'est déposé chez Meta."""
    monkeypatch.setattr(fiches, "DOCUMENT_MAX", 10)
    _, o, exp = services(SiteEssai())
    with pytest.raises(ValueError, match="d'un document WhatsApp : elle ne part pas"):
        run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), slug=ESSAI))
    assert exp.deposes == []


def test_une_composition_a_la_fois(monkeypatch):
    """Deux fiches demandées en même temps se composent l'une après l'autre : la mémoire du conteneur est petite."""
    en_cours, plus = [0], [0]

    class Flux:
        def __init__(self, contenu=b""):
            self.contenu, self.ecrit = contenu, bytearray()

        def write(self, d):
            self.ecrit += d

        async def drain(self):
            await asyncio.sleep(0)

        def close(self):
            pass

        async def read(self):
            return self.contenu

    demandes = []

    class Processus:
        returncode = 0

        def __init__(self):
            self.stdin, self.stdout = Flux(), Flux(b"%PDF-1.7")
            self.stderr = Flux(b'fiche : image illisible\n{"photos": 1}\n')
            demandes.append(self.stdin.ecrit)

        async def wait(self):
            en_cours[0] += 1
            plus[0] = max(plus[0], en_cours[0])
            await asyncio.sleep(0.01)
            en_cours[0] -= 1

    async def lancer(*_, **__):
        return Processus()

    monkeypatch.setattr(fiches.asyncio, "create_subprocess_exec", lancer)
    # Le contrôle avant envoi a ses propres essais (tests/test_fiche_pdfme_10_12.py) : ici, un faux PDF, seul le verrou compte.
    # La préparation des photos aussi (tests/test_fiche_typst_16_12.py) : ici, telles quelles.
    async def telles_quelles(photos):
        return fiches.Preparees(photos)

    monkeypatch.setattr(fiches, "preparer_photos", telles_quelles)
    controles = []
    monkeypatch.setattr(fiches, "controler", lambda pdf, bilan: controles.append(bilan))

    async def deux():
        return await asyncio.gather(*(fiches.composer({}, [JPEG, JPEG], "m") for _ in range(2)))

    a, b = asyncio.run(deux())
    assert plus[0] == 1 and a == b"%PDF-1.7" and a.photos == 1 and b.photos == 1 and controles == [{"photos": 1}] * 2
    # La demande, écrite photo par photo, est le même JSON qu'avant
    import base64
    import json

    assert json.loads(bytes(demandes[0])) == {"modele": "m", "fiche": {}, "version": "marque", "sans_prix": False, "marque": "",
                                               "photos": [base64.b64encode(JPEG).decode()] * 2}


class ExpPhotos(ExpPdf):
    """Meta qui rend chaque photo reçue avec ses propres octets."""

    async def telecharger(self, media_id, maximum=0):
        return photo(media_id)


def test_un_bien_hors_du_site_garde_toutes_les_photos_recues_dans_l_ordre(composees):
    """22 photos reçues : le modèle les voit toutes, garde la 5e en couverture, puis la 2e et la 9e, et écarte les autres.
    Toutes sont dans la fiche : son choix, puis celles qu'il a écartées, dans leur ordre."""
    choisisseur = ModeleDuChoix(garde=[5, 2, 9])
    s, o, _ = services(SiteEssai(), choisisseur, ExpPhotos())
    noms = [f"IMG{i}" for i in range(22)]
    numeros = [s.medias.noter(GREG, "image", n, "image/jpeg") for n in noms]
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=numeros, titre="Maison de maître avec vue sur le lac",
                           description="Une maison de maître face au lac, avec son parc et sa piscine.", adresse="Cologny"))
    assert r.endswith(f"22 photo(s), toutes celles reçues). {FIN}") and choisisseur.demandes == [(22, 22)]
    assert rangs(composees[0], noms) == [4, 1, 8, 0, 2, 3, 5, 6, 7, *range(9, 22)]
    assert photo("IMG0") in composees[0]  # écartée par Claude, et pourtant dans la fiche


def test_plus_de_quatre_vingts_photos_recues(composees):
    """Une fiche porte 80 photos au plus : au-delà, l'outil le dit, ce n'est pas « comme demandé »."""
    s, o, _ = services(SiteEssai(), exp=ExpPhotos())
    numeros = [s.medias.noter(GREG, "image", f"IMG{i}", "image/jpeg") for i in range(85)]
    r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=numeros, titre="Maison de maître avec vue sur le lac",
                           description="Une maison de maître face au lac, avec son parc et sa piscine.", adresse="Cologny"))
    assert len(composees[0]) == 80
    assert r.endswith(f"80 photo(s) sur les 85 reçues). {FIN} Il en manque 5 (5 au-delà des 80 photos qu'une fiche peut porter) "
                      ": dis-le à Greg.")
