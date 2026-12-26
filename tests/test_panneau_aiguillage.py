"""L'aiguillage des envois pendant un tour du panneau d'Alix (lot 4 du panneau, 18.12.2026) : pendant un tour ouvert, ce que
les outils envoient à la personne du tour (fiche, photos, textes) est gardé dans le tour pour le panneau, rien ne part sur
WhatsApp ; un envoi à un autre numéro passe tel quel ; hors d'un tour ouvert, l'expéditeur reçoit exactement les mêmes
appels. Les étapes d'une fiche (photos, texte, page) s'écrivent dans le tour. Numéros et comptes d'essai seulement."""

import asyncio

import pytest
from test_fiche_document_16_12 import RECOMPOSEE, SLUG, hors_du_site
from test_fiche_pdf_10_12 import Lectrice, services
from test_lot7_2 import GREG, Tour, run
from test_lot7_3 import jpeg_vrai

from noyau import panneau
from noyau.panneau import Aiguillage
from packs.immobilier import fiche as fiches
from packs.immobilier.annonces import fiche_du_site, outils

PERSONNE = "+41790000091"
TIERS = "+41790000092"
TOUR = "0123456789abcdef0123456789abcdef"
CLE = "p0123456789abcdef01234567"


class Dessous:
    """L'expéditeur dessous : chaque appel noté tel qu'il arrive, et une valeur à lui."""

    def __init__(self):
        self.appels = []
        self.sans_cartes = set()
        self.remplaceur = None

    def _noter(self, nom, a, k):
        self.appels.append((nom, a, k))
        return {"dessous": nom, "n": len(self.appels)}

    async def texte(self, *a, **k):
        return self._noter("texte", a, k)

    async def modele(self, *a, **k):
        return self._noter("modele", a, k)

    async def reaction(self, *a, **k):
        return self._noter("reaction", a, k)

    async def lu(self, *a, **k):
        return self._noter("lu", a, k)

    async def vocal(self, *a, **k):
        return self._noter("vocal", a, k)

    async def televerser(self, *a, **k):
        self._noter("televerser", a, k)
        return f"M{len(self.appels)}"

    async def image(self, *a, **k):
        return self._noter("image", a, k)

    async def document(self, *a, **k):
        return self._noter("document", a, k)

    async def video(self, *a, **k):
        return self._noter("video", a, k)

    async def liste(self, *a, **k):
        return self._noter("liste", a, k)

    async def boutons(self, *a, **k):
        return self._noter("boutons", a, k)

    async def carrousel(self, *a, **k):
        return self._noter("carrousel", a, k)

    async def formulaire(self, *a, **k):
        return self._noter("formulaire", a, k)

    async def telecharger(self, *a, **k):
        self._noter("telecharger", a, k)
        return b"octets de Meta"

    async def telecharger_vers(self, *a, **k):
        self._noter("telecharger_vers", a, k)
        return 14


# Chaque méthode, appelée comme les outils l'appellent : positionnels et nommés.
APPELS = [
    ("texte", (PERSONNE, "Bonjour"), {"apercu": True}),
    ("modele", (PERSONNE, "rappel", "fr", ["Un rappel"]), {"charge": "x"}),
    ("reaction", (PERSONNE, "wamid.A", "👀"), {}),
    ("lu", ("wamid.A",), {}),
    ("vocal", (PERSONNE, b"ogg", True), {}),
    ("televerser", (b"%PDF-1.7", "application/pdf", "fiche.pdf"), {}),
    ("image", (PERSONNE,), {"media_id": "M1", "legende": "Le salon"}),
    ("document", (PERSONNE, "fiche.pdf"), {"media_id": "M1", "legende": "Villa"}),
    ("video", (PERSONNE,), {"lien": "https://exemple.test/v.mp4"}),
    ("liste", (PERSONNE, "Choisis", "Voir", "Biens", [{"id": "a", "titre": "A"}]), {}),
    ("boutons", (PERSONNE, "Oui ?", [{"id": "o", "titre": "Oui"}]), {}),
    ("carrousel", (PERSONNE, "Trois biens", [{"image": "i", "texte": "t", "bouton": "b", "url": "u"}]), {}),
    ("formulaire", (PERSONNE, "123", "Remplis", "Remplir", "jeton", "ECRAN"), {}),
    ("telecharger", ("M9", 1000), {}),
    ("telecharger_vers", ("M9", "/tmp/x.pdf", 1000), {}),
]


def test_hors_tour_meme_appels():
    async def scenario():
        dessous = Dessous()
        a = Aiguillage(dessous, lecteur=None)
        rendus = []
        for nom, args, nommes in APPELS:
            rendus.append(await getattr(a, nom)(*args, **nommes))
        # Puis dans un tour fermé (sorti du bloc) : pareil.
        with panneau.dans_le_tour(TOUR, PERSONNE):
            pass
        for nom, args, nommes in APPELS:
            rendus.append(await getattr(a, nom)(*args, **nommes))
        return dessous, rendus

    dessous, rendus = run(scenario())
    attendus = [(nom, args, nommes) for nom, args, nommes in APPELS] * 2
    assert dessous.appels == attendus
    for i, ((nom, _, _), rendu) in enumerate(zip(APPELS * 2, rendus)):
        if nom == "televerser":
            assert rendu == f"M{i + 1}"
        elif nom == "telecharger":
            assert rendu == b"octets de Meta"
        elif nom == "telecharger_vers":
            assert rendu == 14
        else:
            assert rendu == {"dessous": nom, "n": i + 1}


def test_le_reste_passe_dessous_et_les_absents_restent_absents():
    class SansDisque:
        remplaceur = None
        sans_cartes = {"+41790000099"}
        _client = "client"

        async def telecharger(self, media_id, maximum=0):
            return b"x"

    a = Aiguillage(SansDisque())
    # Les attributs de l'expéditeur dessous se lisent à travers ; ce qu'il n'a pas, l'enveloppe ne l'a pas non plus.
    assert a.sans_cartes == {"+41790000099"} and a._client == "client"
    assert getattr(a, "telecharger_vers", None) is None
    assert getattr(a, "_numero", None) is None
    assert getattr(Aiguillage(Dessous()), "telecharger_vers", None) is not None


def test_le_tour_se_ferme_meme_s_il_leve():
    with pytest.raises(RuntimeError):
        with panneau.dans_le_tour(TOUR, PERSONNE):
            t = panneau.TOUR.get()
            assert t == {"tour": TOUR, "personne": PERSONNE, "compte": "", "refs": [], "liste": [], "pieces": [], "messages": [],
                         "etapes": [], "televerses": {}, "ouvert": True}
            raise RuntimeError("panne")
    assert t["ouvert"] is False and panneau.TOUR.get() is None
    # L'appel d'avant le lot 4, sans personne : le tour se pose, rien n'est gardé pour personne.
    with panneau.dans_le_tour(TOUR):
        assert panneau.TOUR.get()["personne"] == "" and panneau.TOUR.get()["tour"] == TOUR


def test_fiche_gardee():
    async def scenario():
        dessous = Dessous()
        a = Aiguillage(dessous)
        with panneau.dans_le_tour(TOUR, PERSONNE):
            media = await a.televerser(b"%PDF-1.7 fiche", "application/pdf", "villa.pdf")
            rendu = await a.document("+41 79 000 00 91", "villa.pdf", media_id=media, legende="Villa sur le lac")
            photo = await a.televerser(b"\xff\xd8\xffjpeg", "image/jpeg", "photo.jpg")
            await a.image(PERSONNE, media_id=photo)
            t = panneau.TOUR.get()
        return dessous, media, rendu, t

    dessous, media, rendu, t = run(scenario())
    # Les octets sont partis chez Meta (le media_id sert à confirmer_envoi), rien n'est parti à la personne.
    assert [n for n, *_ in dessous.appels] == ["televerser", "televerser"]
    assert t["pieces"] == [
        {"n": 1, "genre": "document", "nom": "villa.pdf", "type": "application/pdf", "legende": "Villa sur le lac",
         "octets": b"%PDF-1.7 fiche"},
        {"n": 2, "genre": "image", "nom": "photo.jpg", "type": "image/jpeg", "legende": "", "octets": b"\xff\xd8\xffjpeg"},
    ]
    assert set(t["televerses"]) == {media, "M2"}
    # La même forme que la réponse de Meta.
    assert rendu["messages"][0]["id"] and rendu["contacts"][0]["wa_id"] == "41790000091"


def test_les_remplacements_du_client_s_appliquent_a_ce_qui_est_garde():
    from noyau.config import Remplacement
    from noyau.typographie import Remplaceur

    async def scenario():
        dessous = Dessous()
        dessous.remplaceur = Remplaceur([Remplacement(motif="Dupont", par="D.")])
        a = Aiguillage(dessous)
        with panneau.dans_le_tour(TOUR, PERSONNE):
            m = await a.televerser(b"%PDF", "application/pdf", "fiche.pdf")
            await a.document(PERSONNE, "fiche.pdf", media_id=m, legende="Villa de M. Dupont")
            await a.texte(PERSONNE, "Chez Dupont, au lac.")
            return panneau.TOUR.get()

    t = run(scenario())
    assert t["pieces"][0]["legende"] == "Villa de M. D." and t["messages"] == ["Chez D., au lac."]


def test_un_envoi_parti_vers_un_tiers_n_est_pas_garde_pour_le_panneau():
    """L'aiguillage ne retient pas un envoi à quelqu'un d'autre : le confirmé (confirmer_envoi) part dans un tour du panneau."""
    async def scenario():
        dessous = Dessous()
        a = Aiguillage(dessous)
        with panneau.dans_le_tour(TOUR, PERSONNE):
            media = await a.televerser(b"%PDF-1.7", "application/pdf", "fiche.pdf")
            await a.document(TIERS, "fiche.pdf", media_id=media, legende="Pour vous")
            await a.texte(TIERS, "Bonjour")
            t = panneau.TOUR.get()
        return dessous, media, t

    dessous, media, t = run(scenario())
    assert dessous.appels[1:] == [("document", (TIERS, "fiche.pdf"), {"media_id": media, "legende": "Pour vous"}),
                                  ("texte", (TIERS, "Bonjour"), {})]
    assert t["pieces"] == [] and t["messages"] == []


def test_une_reponse_a_un_tiers_attend_pendant_un_tour(tmp_path):
    """Ce qui retient est dans les outils : dans un tour du panneau, repondre_visiteur n'écrit à personne avant « Envoyer »
    (décision de Julien, 23.12.2026 ; tests/test_panneau_envois_retenus.py)."""
    from test_lot7_4 import GREG as COURTIER, VISITEUR, Monde
    from test_lot7_4 import Tour as TourDuNoyau

    m = Monde(f"sqlite:///{tmp_path}/tiers.db")
    dessous = Dessous()
    m.exp = m.s.exp = Aiguillage(dessous)
    m.s.questions.poser(VISITEUR, COURTIER, "Libre ?", "la villa", "fr", None, "Anna Essai")

    async def scenario():
        m.conversations()
        m.ecrit(VISITEUR)
        with panneau.dans_le_tour(TOUR, COURTIER):
            await m.o["repondre_visiteur"](TourDuNoyau(COURTIER, "g1"), visiteur="Anna", message="Oui.")
            pendant = list(dessous.appels)
        await m.o["confirmer_envoi"](TourDuNoyau(COURTIER, "g2"))
        return pendant

    assert run(scenario()) == []
    assert [(n, a) for n, a, _ in dessous.appels] == [("texte", (VISITEUR, "Oui."))]


def test_textes_gardes():
    async def scenario():
        dessous = Dessous()
        a = Aiguillage(dessous)
        with panneau.dans_le_tour(TOUR, PERSONNE):
            await a.texte(PERSONNE, "Le mot de passe de Cologny :")
            await a.texte(PERSONNE, "lac-2026", apercu=False)
            await a.carrousel(PERSONNE, "Trois biens à Cologny", [{"image": "i", "texte": "t", "bouton": "b", "url": "u"}])
            await a.liste(PERSONNE, "Lequel ?", "Voir", "Biens", [{"id": "a", "titre": "A"}])
            await a.modele(PERSONNE, "rappel", "fr", ["Appeler M. Essai"])
            await a.document(PERSONNE, "visite.mp4", lien="https://exemple.test/v.mp4", legende="La visite")
            await a.video(PERSONNE, lien="https://exemple.test/w.mp4")
            await a.reaction(PERSONNE, "wamid.A", "👀")
            with pytest.raises(RuntimeError, match="vocal"):
                await a.vocal(PERSONNE, b"ogg", True)
            t = panneau.TOUR.get()
        return dessous, t

    dessous, t = run(scenario())
    assert dessous.appels == []
    assert t["messages"] == ["Le mot de passe de Cologny :", "lac-2026", "Trois biens à Cologny", "Lequel ?",
                             "Appeler M. Essai"]
    assert t["pieces"] == [{"n": 1, "genre": "lien", "nom": "visite.mp4", "lien": "https://exemple.test/v.mp4",
                            "legende": "La visite"},
                           {"n": 2, "genre": "lien", "nom": "", "lien": "https://exemple.test/w.mp4", "legende": ""}]


def test_formulaire_refuse():
    async def scenario():
        dessous = Dessous()
        a = Aiguillage(dessous)
        with panneau.dans_le_tour(TOUR, PERSONNE):
            with pytest.raises(ValueError, match="le formulaire n'existe que sur WhatsApp"):
                await a.formulaire(PERSONNE, "123", "Remplis", "Remplir", "jeton", "ECRAN")
            # À un autre numéro, il part.
            await a.formulaire(TIERS, "123", "Remplis", "Remplir", "jeton", "ECRAN")
        return dessous

    assert [n for n, *_ in run(scenario()).appels] == ["formulaire"]


def test_une_piece_que_le_tour_n_a_pas_deposee_ne_part_pas():
    async def scenario():
        dessous = Dessous()
        a = Aiguillage(dessous)
        with panneau.dans_le_tour(TOUR, PERSONNE):
            with pytest.raises(RuntimeError, match="panneau"):
                await a.document(PERSONNE, "ancienne.pdf", media_id="M-ancien")
        return dessous

    assert run(scenario()).appels == []


def test_tache_apres_le_tour():
    async def scenario():
        dessous = Dessous()
        a = Aiguillage(dessous)
        porte = asyncio.Event()

        async def plus_tard():
            await porte.wait()
            media = await a.televerser(b"%PDF", "application/pdf", "rappel.pdf")
            await a.document(PERSONNE, "rappel.pdf", media_id=media)
            await a.texte(PERSONNE, "Après le tour.")

        with panneau.dans_le_tour(TOUR, PERSONNE):
            tache = asyncio.create_task(plus_tard())  # hérite du contexte, donc du tour
            t = panneau.TOUR.get()
        porte.set()
        await tache
        return dessous, t

    dessous, t = run(scenario())
    assert [n for n, *_ in dessous.appels] == ["televerser", "document", "texte"]
    assert dessous.appels[2] == ("texte", (PERSONNE, "Après le tour."), {})
    assert t["ouvert"] is False and t["pieces"] == [] and t["messages"] == [] and t["televerses"] == {}


def test_piece_du_panneau(tmp_path):
    lus = []

    async def lecteur(personne, cle):
        lus.append((personne, cle))
        return b"%PDF-1.7 depot"

    async def scenario():
        dessous = Dessous()
        a = Aiguillage(dessous, lecteur)
        with panneau.dans_le_tour(TOUR, PERSONNE, "julien-essai"):
            octets = await a.telecharger(f"panneau:julien-essai:{CLE}", 1000)
            chemin = tmp_path / "depot.pdf"
            taille = await a.telecharger_vers(f"panneau:julien-essai:{CLE}", chemin, 1000)
            # Trop lourd pour le maximum demandé : erreur, rien sur le disque.
            trop = tmp_path / "trop.pdf"
            with pytest.raises(RuntimeError, match="trop lourd"):
                await a.telecharger_vers(f"panneau:julien-essai:{CLE}", trop, 5)
            with pytest.raises(RuntimeError, match="trop lourd"):
                await a.telecharger(f"panneau:julien-essai:{CLE}", 5)
            for mal in ("panneau:", "panneau:julien-essai", f"panneau::{CLE}", "panneau:julien-essai:p123",
                        f"panneau:julien-essai:{CLE}x", f"panneau:a b:{CLE}"):
                with pytest.raises(ValueError, match="panneau"):
                    await a.telecharger(mal)
            # Un média de Meta passe dessous.
            await a.telecharger("M7", 10)
            # Sans lecteur (pas de pack immobilier) : une pièce du panneau ne se lit pas.
            with pytest.raises(RuntimeError, match="panneau"):
                await Aiguillage(Dessous()).telecharger(f"panneau:julien-essai:{CLE}")
        return dessous, octets, taille, chemin, trop

    dessous, octets, taille, chemin, trop = run(scenario())
    # Le lecteur reçoit la personne du tour, jamais le compte écrit dans le media_id.
    assert lus[:2] == [(PERSONNE, CLE), (PERSONNE, CLE)]
    assert octets == b"%PDF-1.7 depot" and taille == 14 and chemin.read_bytes() == b"%PDF-1.7 depot"
    assert not trop.exists()
    assert dessous.appels == [("telecharger", ("M7", 10), {})]


def test_media_id_d_un_autre_compte_refuse(tmp_path):
    """L'identité vient du tour ouvert, jamais du media_id : un autre compte, ou hors d'un tour ouvert, rien n'est lu."""
    lus = []

    async def lecteur(personne, cle):
        lus.append((personne, cle))
        return b"%PDF-1.7 depot"

    async def scenario():
        a = Aiguillage(Dessous(), lecteur)
        with panneau.dans_le_tour(TOUR, PERSONNE, "julien-essai"):
            with pytest.raises(RuntimeError, match="compte"):
                await a.telecharger(f"panneau:autre-essai:{CLE}", 1000)
            with pytest.raises(RuntimeError, match="compte"):
                await a.telecharger_vers(f"panneau:autre-essai:{CLE}", tmp_path / "autre.pdf", 1000)
        # Hors d'un tour, ou dans un tour sans compte ni personne : refusé aussi.
        with pytest.raises(RuntimeError, match="tour"):
            await a.telecharger(f"panneau:julien-essai:{CLE}", 1000)
        with panneau.dans_le_tour(TOUR, PERSONNE):
            with pytest.raises(RuntimeError, match="compte"):
                await a.telecharger(f"panneau:julien-essai:{CLE}", 1000)
        with panneau.dans_le_tour(TOUR, "", "julien-essai"):
            with pytest.raises(RuntimeError, match="tour"):
                await a.telecharger(f"panneau:julien-essai:{CLE}", 1000)

    run(scenario())
    assert lus == [] and not (tmp_path / "autre.pdf").exists()


def test_le_lecteur_lit_la_piece_au_compte_de_la_gestion():
    """Gestion.octets met tel quel le compte reçu en x-gestion-compte : le lecteur de l'app lui donne l'adresse e-mail du
    gestionnaire (GESTIONNAIRES), que la gestion attend (sessionAlix) ; le lecteur réel est essayé dans
    test_site_conversation.test_le_lecteur_reel_lit_la_piece_au_compte_de_la_gestion."""
    import httpx
    from test_lot7_2 import CONF

    from packs.immobilier.gestion import Gestion, GestionErreur

    recues = []

    def site(r):
        recues.append(r)
        return httpx.Response(200, content=b"%PDF-1.7 depot")

    g = Gestion(CONF.gestion, "cle-essai", transport=httpx.MockTransport(site))
    assert run(g.octets("greg@agence.ch", f"/alix/pieces/{CLE}")) == b"%PDF-1.7 depot"
    assert recues[0].url.path == f"/api/gestion/alix/pieces/{CLE}"
    assert recues[0].headers["x-gestion-compte"] == "greg@agence.ch"
    for mal in ("/alix/pieces/p123", f"/alix/pieces/{CLE}/x", "/alix/pieces/../x", f"/api/gestion/alix/pieces/{CLE}"):
        with pytest.raises(GestionErreur):
            run(g.octets("greg@agence.ch", mal))


def test_limite_40_mo(monkeypatch):
    monkeypatch.setattr(panneau, "PIECES_MAX", 100)

    async def scenario():
        dessous = Dessous()
        a = Aiguillage(dessous)
        with panneau.dans_le_tour(TOUR, PERSONNE):
            m1 = await a.televerser(b"a" * 60, "application/pdf", "un.pdf")
            m2 = await a.televerser(b"b" * 60, "application/pdf", "deux.pdf")
            await a.document(PERSONNE, "un.pdf", media_id=m1)
            with pytest.raises(RuntimeError, match=r"pièces d'un tour du panneau : \d+ Mo au plus"):
                await a.document(PERSONNE, "deux.pdf", media_id=m2)
            t = panneau.TOUR.get()
        return dessous, t

    dessous, t = run(scenario())
    # Les deux dépôts sont partis chez Meta ; seul le premier est gardé, et rien n'est parti à la personne.
    assert [n for n, *_ in dessous.appels] == ["televerser", "televerser"]
    assert [p["nom"] for p in t["pieces"]] == ["un.pdf"]
    assert panneau.PIECES_MAX == 100 and 40 * 1024 * 1024 == panneau.PIECES_MAX_PAR_DEFAUT


def test_etape_hors_tour_ne_fait_rien():
    panneau.etape("photos", 3)
    with panneau.dans_le_tour(TOUR, PERSONNE):
        panneau.etape("photos", 3)
        panneau.etape("texte")
        with pytest.raises(ValueError):
            panneau.etape("autre")
        t = panneau.TOUR.get()
    panneau.etape("page")
    assert t["etapes"] == [{"code": "photos", "n": 3}, {"code": "texte", "n": 0}]


def test_etapes_fiche_hors_site(tmp_path, monkeypatch):
    o, s, composees = hors_du_site(tmp_path, monkeypatch)
    dessous = s.exp
    s.exp = Aiguillage(dessous)
    vues = []
    rediger = s.redactrice.rediger
    composer = fiches.composer

    async def rediger_note(*a, **k):
        vues.append(("rediger", [e["code"] for e in panneau.TOUR.get()["etapes"]]))
        return await rediger(*a, **k)

    async def composer_note(*a, **k):
        vues.append(("composer", [e["code"] for e in panneau.TOUR.get()["etapes"]]))
        return await composer(*a, **k)

    s.redactrice.rediger = rediger_note
    monkeypatch.setattr(fiches, "composer", composer_note)

    async def scenario():
        with panneau.dans_le_tour(TOUR, GREG):
            r = await o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2, 3])
            return r, panneau.TOUR.get()

    r, t = run(scenario())
    assert r.startswith("Fiche PDF envoyée dans la conversation")
    assert t["etapes"] == [{"code": "photos", "n": 2}, {"code": "texte", "n": 0}, {"code": "page", "n": 0}]
    # Chaque étape est posée avant ce qu'elle annonce.
    assert vues == [("rediger", ["photos", "texte"]), ("composer", ["photos", "texte", "page"])]
    # Rien n'est parti à la personne : la fiche est une pièce gardée, aux octets déposés chez Meta.
    assert not [e for e in dessous.envois if e[0] == "document"]
    octets, _type, nom = dessous.deposes[-1]
    assert t["pieces"] == [{"n": 1, "genre": "document", "nom": nom, "type": "application/pdf",
                            "legende": composees[-1][0]["titre"], "octets": octets}]


def test_etapes_fiche_du_site(tmp_path, monkeypatch):
    s = services(f"sqlite:///{tmp_path}/fsp.db", Lectrice())
    dessous = s.exp
    s.exp = Aiguillage(dessous)

    async def composer(fiche, photos, modele, version="marque", sans_prix=False, marque=""):
        pdf = fiches.Fiche(b"%PDF-1.7 fiche")
        pdf.photos = len(photos)
        return pdf

    monkeypatch.setattr(fiches, "composer", composer)
    appel = s.gestion.appel

    async def gestion(compte, methode, chemin, **options):
        if chemin.endswith("/fiche"):
            return {"fiche": {**RECOMPOSEE, "photos": ["/gestion/images/a.jpg", "/gestion/images/b.jpg"]},
                    "sha": "r1", "enregistree": False}
        return await appel(compte, methode, chemin, **options)

    async def octets(compte, chemin, maximum=0):
        return jpeg_vrai(400, 300)

    s.gestion.appel, s.gestion.octets = gestion, octets
    o = {f.__name__: f for f in outils(s)}

    async def scenario():
        with panneau.dans_le_tour(TOUR, GREG):
            r = await o["fiche_pdf"]("marque", "fr", Tour(GREG, "t2"), slug=SLUG)
            t = panneau.TOUR.get()
        # Hors du tour, fiche_du_site n'écrit aucune étape.
        await fiche_du_site(s, "greg@agence.ch", SLUG, "marque", "fr", False)
        return r, t

    r, t = run(scenario())
    assert "Fiche PDF envoyée" in r
    assert t["etapes"] == [{"code": "photos", "n": 2}, {"code": "page", "n": 0}]
    assert [p["genre"] for p in t["pieces"]] == ["document"]
    assert not [e for e in dessous.envois if e[0] == "document"]
