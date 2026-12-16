"""Le document de fiche (étape 2 du plan de la fiche PDF, 16.12.2026). Pour une annonce du site, la fiche se lit et se
range dans la gestion avec la révision de l'annonce (sha) : une écriture d'après une révision dépassée est refusée (409)
et devient FicheModifiee. Pour un bien hors du site, la dernière fiche composée se garde dans l'état de la personne,
une seule, sans rien changer à ce que fiche_pdf rend ou envoie."""

import json

import httpx
import pytest

from packs.immobilier import annonces as module_annonces
from packs.immobilier import fiche as fiches
from packs.immobilier.annonces import (CHAMPS_FICHE, FicheModifiee, ecrire_fiche, fiche_du_site, fiche_hors_site, lire_fiche,
                                       outils)
from test_fiche_lien_15_12 import LIEN, Site
from test_fiche_lien_15_12 import monter as monter_lien
from test_fiche_pdf_10_12 import Exp, Lectrice, services
from test_lot7_2 import GREG, Tour, run
from test_lot7_3 import jpeg_vrai

SLUG = "cologny-villa-lac"
F = {"titre": "Villa sur le lac", "accroche": "Le lac.", "description": ["Un paragraphe.", ["titre", "Le jardin"], ["liste", ["Piscine", "Pool house"]]],
     "details": [["Type", "Villa"], ["Surface du terrain", "3’200 m²"]], "equipements": ["Piscine"],
     "photos": ["/gestion/images/b.jpg", "/gestion/images/a.jpg"]}
RECOMPOSEE = {"langue": "fr", "titre": "Villa sur le lac", "adresse": "Cologny", "prix": "CHF 9’500’000", "accroche": "",
              "description": ["Un paragraphe."], "chiffres": [{"libelle": "Chambres", "valeur": "5"}], "details": [],
              "equipements": [], "reference": "FSP-1", "photos": ["/gestion/images/a.jpg"], "contact": None}


# Les deux 409 de la gestion (templates/myproperties/gestion/depot.mjs du site).
CHANGEE = "L'annonce a changé entre-temps. Rechargez la page."
MISE_A_JOUR = "Le site est en cours de mise à jour. Réessayez dans une minute."


class Gestion:
    """La route de la fiche de la gestion, selon le contrat du 16.12.2026 : GET rend {fiche, sha, enregistree}, PUT range
    les six champs d'après la révision lue (409 sinon)."""

    def __init__(self):
        self.sha, self.rangees, self.appels = "r1", {}, []

    def __call__(self, r: httpx.Request) -> httpx.Response:
        chemin = r.url.path.removeprefix("/api/gestion")
        corps = json.loads(r.content) if r.content else None
        self.appels.append((r.method, chemin, dict(r.url.params), corps, r.headers.get("x-gestion-compte")))
        if chemin != f"/annonces/{SLUG}/fiche":
            return httpx.Response(404, json={"erreur": "annonce inconnue"})
        if r.method == "GET":
            langue = r.url.params.get("langue")
            rangee = self.rangees.get(langue)
            fiche = {**RECOMPOSEE, **rangee} if rangee else RECOMPOSEE
            return httpx.Response(200, json={"fiche": fiche, "sha": self.sha, "enregistree": bool(rangee)})
        if r.method == "PUT":
            if corps.get("sha") != self.sha:
                return httpx.Response(409, json={"erreur": CHANGEE})
            if set(corps["fiche"]) != set(CHAMPS_FICHE):
                return httpx.Response(400, json={"erreur": "forme invalide"})
            self.rangees[corps["langue"]] = corps["fiche"]
            self.sha = f"r{int(self.sha[1:]) + 1}"
            return httpx.Response(200, json={"fiche": {**RECOMPOSEE, **corps["fiche"]}, "sha": self.sha, "enregistree": True})
        return httpx.Response(405)


def avec_gestion(tmp_path, gestion):
    tmp_path.mkdir(parents=True, exist_ok=True)
    s = services(f"sqlite:///{tmp_path}/fsp.db", Lectrice())
    s.gestion._transport = httpx.MockTransport(gestion)
    return s


# La fiche rangée d'une annonce du site

def test_lire_la_fiche_jamais_modifiee_puis_rangee(tmp_path):
    g = Gestion()
    s = avec_gestion(tmp_path, g)
    lue = run(lire_fiche(s, "greg@agence.ch", SLUG, "fr"))
    assert lue == {"fiche": RECOMPOSEE, "sha": "r1", "enregistree": False}
    assert g.appels[-1][:3] == ("GET", f"/annonces/{SLUG}/fiche", {"langue": "fr"}) and g.appels[-1][4] == "greg@agence.ch"
    ecrite = run(ecrire_fiche(s, "greg@agence.ch", SLUG, "fr", F, lue["sha"]))
    assert ecrite["sha"] == "r2" and ecrite["enregistree"] is True and ecrite["fiche"]["details"] == F["details"]
    relue = run(lire_fiche(s, "greg@agence.ch", SLUG, "fr"))
    assert relue["enregistree"] is True and relue["sha"] == "r2" and relue["fiche"]["description"] == F["description"]
    # L'anglais n'a rien de rangé : il reste recomposé.
    assert run(lire_fiche(s, "greg@agence.ch", SLUG, "en"))["enregistree"] is False


def test_l_ecriture_n_envoie_que_les_six_champs(tmp_path):
    g = Gestion()
    s = avec_gestion(tmp_path, g)
    # La fiche lue entière, avec ses autres champs et une description du site : seuls les six champs partent.
    tout = {**RECOMPOSEE, **F, "description_site": "## Le texte du site", "sha": "r1", "enregistree": False}
    run(ecrire_fiche(s, "greg@agence.ch", SLUG, "en", tout, "r1"))
    methode, chemin, _, corps, _ = g.appels[-1]
    assert (methode, chemin) == ("PUT", f"/annonces/{SLUG}/fiche")
    assert set(corps) == {"langue", "sha", "fiche"} and corps["langue"] == "en" and corps["sha"] == "r1"
    assert list(corps["fiche"]) == list(CHAMPS_FICHE) and corps["fiche"] == F


def test_une_revision_depassee_devient_fiche_modifiee(tmp_path):
    g = Gestion()
    s = avec_gestion(tmp_path, g)
    lue = run(lire_fiche(s, "greg@agence.ch", SLUG, "fr"))
    run(ecrire_fiche(s, "greg@agence.ch", SLUG, "fr", F, lue["sha"]))  # Greg range la sienne
    with pytest.raises(FicheModifiee, match="modifiée entre-temps : relis-la"):
        run(ecrire_fiche(s, "greg@agence.ch", SLUG, "fr", {**F, "titre": "Autre"}, lue["sha"]))  # Alix, d'après l'ancienne
    assert g.rangees["fr"]["titre"] == "Villa sur le lac"  # rien d'écrasé
    # Relue, la modification repasse.
    relue = run(lire_fiche(s, "greg@agence.ch", SLUG, "fr"))
    assert run(ecrire_fiche(s, "greg@agence.ch", SLUG, "fr", {**F, "titre": "Autre"}, relue["sha"]))["fiche"]["titre"] == "Autre"


def test_le_site_en_cours_de_mise_a_jour_n_est_pas_fiche_modifiee(tmp_path):
    """L'autre 409 de la gestion : trois conflits d'écriture de suite, la fiche n'a pas changé ; la même écriture repasse."""
    g = Gestion()
    s = avec_gestion(tmp_path, lambda r: httpx.Response(409, json={"erreur": MISE_A_JOUR}) if r.method == "PUT" else g(r))
    lue = run(lire_fiche(s, "greg@agence.ch", SLUG, "fr"))
    with pytest.raises(ValueError, match="en cours de mise à jour : réessaie dans une minute") as e:
        run(ecrire_fiche(s, "greg@agence.ch", SLUG, "fr", F, lue["sha"]))
    assert not isinstance(e.value, FicheModifiee)
    s.gestion._transport = httpx.MockTransport(g)  # une minute plus tard : la même écriture, la même révision
    assert run(ecrire_fiche(s, "greg@agence.ch", SLUG, "fr", F, lue["sha"]))["sha"] == "r2"


def test_les_autres_refus_ne_sont_pas_fiche_modifiee(tmp_path):
    s = avec_gestion(tmp_path, lambda r: httpx.Response(403, json={"erreur": "hors de tes droits"}))
    with pytest.raises(ValueError, match="la gestion du site refuse : hors de tes droits") as e:
        run(ecrire_fiche(s, "greg@agence.ch", SLUG, "fr", F, "r1"))
    assert not isinstance(e.value, FicheModifiee)
    with pytest.raises(ValueError, match="la gestion du site refuse : hors de tes droits"):
        run(lire_fiche(s, "greg@agence.ch", SLUG, "fr"))
    s = avec_gestion(tmp_path / "b", lambda r: httpx.Response(400, json={"erreur": "forme invalide"}))
    with pytest.raises(ValueError, match="forme invalide") as e:
        run(ecrire_fiche(s, "greg@agence.ch", SLUG, "fr", F, "r1"))
    assert not isinstance(e.value, FicheModifiee)


def test_rien_ne_part_sans_les_six_champs_ni_la_revision(tmp_path):
    g = Gestion()
    s = avec_gestion(tmp_path, g)
    with pytest.raises(ValueError, match="champs de la fiche manquants : photos"):
        run(ecrire_fiche(s, "greg@agence.ch", SLUG, "fr", {k: v for k, v in F.items() if k != "photos"}, "r1"))
    with pytest.raises(ValueError, match="révision"):
        run(ecrire_fiche(s, "greg@agence.ch", SLUG, "fr", F, ""))
    with pytest.raises(ValueError, match="langue"):
        run(ecrire_fiche(s, "greg@agence.ch", SLUG, "de", F, "r1"))
    with pytest.raises(ValueError, match="langue"):
        run(lire_fiche(s, "greg@agence.ch", SLUG, "de"))
    assert g.appels == []
    # Un slug qui sortirait de la route est refusé par la gestion du socle, avant tout appel.
    with pytest.raises(ValueError, match="chemin de gestion"):
        run(ecrire_fiche(s, "greg@agence.ch", "villa#x", "fr", F, "r1"))
    assert g.appels == []


def test_une_lecture_sans_revision_est_refusee(tmp_path):
    s = avec_gestion(tmp_path, lambda r: httpx.Response(200, json={"fiche": RECOMPOSEE}))
    with pytest.raises(ValueError, match="sans sa révision"):
        run(lire_fiche(s, "greg@agence.ch", SLUG, "fr"))


class Choisisseuse:
    """Claude qui choisit la couverture et l'ordre : il retourne les photos, et note chaque appel."""

    def __init__(self):
        self.appels = 0

    async def ordonner(self, photos, maximum=None):
        self.appels += 1
        return list(reversed(photos))


def du_site(tmp_path, monkeypatch):
    """La gestion de la fiche, Claude qui choisit, le compositeur remplacé, et chaque contrôle anonyme noté."""
    g = Gestion()
    s = avec_gestion(tmp_path, g)
    s.choisisseuse = Choisisseuse()
    composees, controles = [], []

    async def composer(fiche, photos, modele, version="marque", sans_prix=False, marque=""):
        composees.append((fiche, photos))
        pdf = fiches.Fiche(b"%PDF-1.7 fiche")
        pdf.photos = len(photos)
        return pdf

    async def octets(compte, chemin, maximum=0):
        return PHOTOS_SITE[chemin.rsplit("/", 1)[-1]]

    verifier = fiches.verifier_anonyme

    def verifier_note(fiche, noms):
        controles.append((fiche, noms))
        return verifier(fiche, noms)

    monkeypatch.setattr(fiches, "composer", composer)
    monkeypatch.setattr(fiches, "verifier_anonyme", verifier_note)
    s.gestion.octets = octets
    return g, s, composees, controles


PHOTOS_SITE = {"a.jpg": jpeg_vrai(400, 300, graine=1), "b.jpg": jpeg_vrai(400, 300, graine=2)}


def test_fiche_du_site_compose_la_fiche_rangee_sans_sha_ni_enregistree(tmp_path, monkeypatch):
    g, s, composees, controles = du_site(tmp_path, monkeypatch)
    g.rangees["fr"] = F
    pdf, nom, fiche = run(fiche_du_site(s, "greg@agence.ch", SLUG, "marque", "fr", False))
    envoyee, photos = composees[-1]
    assert "sha" not in envoyee and "enregistree" not in envoyee and "sha" not in fiche and "enregistree" not in fiche
    assert envoyee["description"] == F["description"] and envoyee["details"] == F["details"] and envoyee["titre"] == F["titre"]
    assert envoyee["prix"] == RECOMPOSEE["prix"] and nom == "villa-sur-le-lac.pdf" and fiche["nb_photos"] == 2
    # Les photos dans l'ordre de la fiche rangée (b, puis a) : Claude ne choisit rien, même appelé avec choisir.
    assert s.choisisseuse.appels == 0 and photos == [PHOTOS_SITE["b.jpg"], PHOTOS_SITE["a.jpg"]]
    assert controles == []  # la version de marque ne se contrôle pas


def test_une_fiche_rangee_anonyme_se_controle(tmp_path, monkeypatch):
    """Étape 3 (16.12.2026) : le refus nomme le passage avec les mots du courtier (fiche_blocs.verifier_anonyme), et la
    fiche ne se compose qu'une fois sans photos, pour trouver la page du passage."""
    g, s, composees, controles = du_site(tmp_path, monkeypatch)
    g.rangees["fr"] = F
    run(fiche_du_site(s, "greg@agence.ch", SLUG, "anonyme", "fr", False))
    assert composees[-1][0]["contact"] is None and controles == []
    # Un téléphone ou le nom de l'agence ajouté à la main : la fiche ne part pas.
    for ajout, trouve in (("Visites au +41 22 700 11 22.", "un téléphone"), (f"Une exclusivité {s.marque}.", "le nom de l'agence")):
        g.rangees["fr"] = {**F, "description": [*F["description"], ajout]}
        avant = len(composees)
        with pytest.raises(fiches.FicheRefusee, match=f"la fiche anonyme ne part pas : le paragraphe qui commence par .* contient {trouve}"):
            run(fiche_du_site(s, "greg@agence.ch", SLUG, "anonyme", "fr", False))
        assert [photos for _, photos in composees[avant:]] == [[]]


def test_une_fiche_jamais_enregistree_ne_change_pas(tmp_path, monkeypatch):
    """Rien de rangé : la fiche d'aujourd'hui telle quelle, Claude choisit l'ordre, aucun contrôle anonyme de plus."""
    g, s, composees, controles = du_site(tmp_path, monkeypatch)
    g.rangees.clear()
    RECOMPOSEE_2 = {**RECOMPOSEE, "photos": ["/gestion/images/a.jpg", "/gestion/images/b.jpg"]}
    s.gestion._transport = httpx.MockTransport(
        lambda r: httpx.Response(200, json={"fiche": RECOMPOSEE_2, "sha": "r1", "enregistree": False}))
    for version in ("marque", "anonyme"):
        run(fiche_du_site(s, "greg@agence.ch", SLUG, version, "fr", False))
        fiche, photos = composees[-1]
        assert photos == [PHOTOS_SITE["b.jpg"], PHOTOS_SITE["a.jpg"]]  # retournées par Claude
    assert composees[0][0] == RECOMPOSEE_2 and composees[1][0] == fiches.anonymiser(RECOMPOSEE_2, s.marque)
    assert s.choisisseuse.appels == 2 and controles == []
    # Une réponse d'avant le contrat (sans sha ni enregistree) : pareil.
    s.gestion._transport = httpx.MockTransport(lambda r: httpx.Response(200, json={"fiche": RECOMPOSEE_2}))
    run(fiche_du_site(s, "greg@agence.ch", SLUG, "anonyme", "fr", False))
    assert s.choisisseuse.appels == 3 and controles == []


# La dernière fiche d'un bien hors du site

class ExpDistinct(Exp):
    """Une photo différente par média, pour suivre leur ordre."""

    async def telecharger(self, media_id, maximum=0):
        if media_id.startswith("DOC"):
            return b"%PDF-1.7"
        return jpeg_vrai(400, 300, graine=int(media_id.removeprefix("IMG")))


def hors_du_site(tmp_path, monkeypatch, echecs=None):
    tmp_path.mkdir(parents=True, exist_ok=True)
    s = services(f"sqlite:///{tmp_path}/fsp.db", Lectrice())
    s.exp = ExpDistinct()
    s.medias.noter(GREG, "document", "DOC1", "application/pdf", "cologny.pdf")  # média 1
    for i in (2, 3, 4):
        s.medias.noter(GREG, "image", f"IMG{i}", "image/jpeg")  # médias 2 à 4
    composees = []

    async def composer(fiche, photos, modele, version="marque", sans_prix=False, marque=""):
        if echecs:
            raise echecs.pop(0)
        composees.append((fiche, photos))
        pdf = fiches.Fiche(b"%PDF-1.7 fiche")
        pdf.photos = len(photos)
        return pdf

    monkeypatch.setattr(fiches, "composer", composer)
    return {f.__name__: f for f in outils(s)}, s, composees


def test_la_fiche_hors_du_site_se_garde_puis_se_remplace(tmp_path, monkeypatch):
    o, s, composees = hors_du_site(tmp_path, monkeypatch)
    assert fiche_hors_site(s, GREG) is None
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[3, 2, 4], titre="Villa à Cologny",
                       description="Une villa lumineuse ouverte sur le lac et les Alpes, avec un grand jardin.", sans_prix=True))
    gardee = fiche_hors_site(s, GREG)
    fiche, photos = composees[-1]
    assert gardee["fiche"] == json.loads(json.dumps(fiche)) and gardee["fiche"]["titre"] == "Villa à Cologny"
    assert gardee["medias"] == [3, 2, 4] and gardee["source"] is None
    assert (gardee["version"], gardee["langue"], gardee["sans_prix"]) == ("anonyme", "fr", True)
    assert isinstance(gardee["quand"], float)
    assert "IMG" not in json.dumps(gardee) and len(json.dumps(gardee)) < 5000  # des numéros, jamais les octets
    # Une nouvelle fiche, d'une plaquette : elle remplace la première.
    run(o["fiche_pdf"]("marque", "fr", Tour(GREG, "t2"), medias=[4, 2], pdf=1, titre="Propriété à Cologny"))
    gardee = fiche_hors_site(s, GREG)
    assert gardee["source"] == {"pdf": 1} and gardee["medias"] == [4, 2]
    assert (gardee["version"], gardee["langue"], gardee["sans_prix"]) == ("marque", "fr", False)
    assert gardee["fiche"]["titre"] == "Propriété à Cologny"
    assert gardee["fiche"] == json.loads(json.dumps(composees[-1][0]))
    assert [k for k in s.etats.lire(GREG, "fiche_hors_site")] == ["fiche", "version", "langue", "sans_prix", "medias", "source", "quand"]


def test_les_medias_suivent_l_ordre_choisi(tmp_path, monkeypatch):
    o, s, composees = hors_du_site(tmp_path, monkeypatch)

    class Choisisseuse:
        async def ordonner(self, photos, maximum=None):
            return list(reversed(photos))[:maximum] if maximum else list(reversed(photos))

    s.choisisseuse = Choisisseuse()
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2, 3, 4], titre="Villa à Cologny",
                       description="Une villa lumineuse ouverte sur le lac et les Alpes, avec un grand jardin."))
    assert fiche_hors_site(s, GREG)["medias"] == [4, 3, 2]


def test_une_photo_illisible_n_a_pas_de_media_dans_la_fiche_gardee(tmp_path, monkeypatch):
    o, s, composees = hors_du_site(tmp_path, monkeypatch)
    s.medias.noter(GREG, "image", "IMG9", "image/jpeg")  # média 5
    telecharger = s.exp.telecharger

    async def sauf_le_9(media_id, maximum=0):
        return b"pas une photo" if media_id == "IMG9" else await telecharger(media_id, maximum)

    s.exp.telecharger = sauf_le_9
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2, 5, 3], titre="Villa à Cologny",
                       description="Une villa lumineuse ouverte sur le lac et les Alpes, avec un grand jardin."))
    assert len(composees[-1][1]) == 2 and fiche_hors_site(s, GREG)["medias"] == [2, 3]


def test_rien_n_est_garde_apres_un_echec(tmp_path, monkeypatch):
    echecs = [fiches.FicheRefusee("la fiche n'est pas envoyée, texte coupé", "texte coupé"), RuntimeError("fiche non composée")]
    o, s, composees = hors_du_site(tmp_path, monkeypatch, echecs)
    for erreur in (fiches.FicheRefusee, RuntimeError):
        with pytest.raises(erreur):
            run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], titre="Villa à Cologny",
                               description="Une villa lumineuse ouverte sur le lac et les Alpes, avec un grand jardin."))
        assert fiche_hors_site(s, GREG) is None
    # Une fiche réussie, puis une qui échoue : la première reste.
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t2"), medias=[2], titre="Villa à Cologny",
                       description="Une villa lumineuse ouverte sur le lac et les Alpes, avec un grand jardin."))
    echecs.append(RuntimeError("fiche non composée"))
    with pytest.raises(RuntimeError):
        run(o["fiche_pdf"]("marque", "fr", Tour(GREG, "t3"), medias=[3, 4], pdf=1, titre="Propriété à Cologny"))
    gardee = fiche_hors_site(s, GREG)
    assert gardee["medias"] == [2] and gardee["source"] is None and gardee["version"] == "anonyme"


def test_un_envoi_rate_ne_garde_rien(tmp_path, monkeypatch):
    """La fiche gardée est celle qui vient de partir : composée mais pas envoyée, rien ne change, la précédente reste."""
    o, s, composees = hors_du_site(tmp_path, monkeypatch)
    texte = "Une villa lumineuse ouverte sur le lac et les Alpes, avec un grand jardin."
    for panne in ("televerser", "document"):
        avant = getattr(s.exp, panne)

        async def en_panne(*a, **k):
            raise RuntimeError("Meta ne répond pas")

        setattr(s.exp, panne, en_panne)
        with pytest.raises(RuntimeError):
            run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], titre="Villa à Cologny", description=texte))
        assert composees and fiche_hors_site(s, GREG) is None, panne
        setattr(s.exp, panne, avant)
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t2"), medias=[2], titre="Villa à Cologny", description=texte))
    assert fiche_hors_site(s, GREG)["medias"] == [2]

    async def en_panne(*a, **k):
        raise RuntimeError("Meta ne répond pas")

    s.exp.document = en_panne
    with pytest.raises(RuntimeError):
        run(o["fiche_pdf"]("marque", "fr", Tour(GREG, "t3"), medias=[3, 4], pdf=1, titre="Propriété à Cologny"))
    gardee = fiche_hors_site(s, GREG)
    assert gardee["medias"] == [2] and gardee["source"] is None and gardee["version"] == "anonyme"


def test_la_sortie_de_fiche_pdf_ne_change_pas(tmp_path, monkeypatch):
    """La même fiche avec et sans l'état gardé (une base des états en panne) : même réponse, mêmes envois."""
    sorties = []
    for i, en_panne in enumerate((False, True)):
        o, s, _ = hors_du_site(tmp_path / str(i), monkeypatch)
        if en_panne:
            def ecrire(*a, **k):
                raise RuntimeError("base muette")

            monkeypatch.setattr(module_annonces, "ranger_fiche_hors_site", ecrire)
        r = run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[3, 2], pdf=1, titre="Villa à Cologny"))
        sorties.append((r, s.exp.envois, [d[1:] for d in s.exp.deposes]))
        assert (fiche_hors_site(s, GREG) is None) is en_panne
    assert sorties[0] == sorties[1]
    assert sorties[0][0].startswith("Fiche PDF envoyée dans la conversation (villa-a-cologny.pdf, anonyme, français, ")


def test_une_fiche_du_site_ne_touche_pas_la_fiche_hors_du_site(tmp_path, monkeypatch):
    o, s, composees = hors_du_site(tmp_path, monkeypatch)
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], titre="Villa à Cologny",
                       description="Une villa lumineuse ouverte sur le lac et les Alpes, avec un grand jardin."))
    avant = fiche_hors_site(s, GREG)
    appel = s.gestion.appel

    async def gestion(compte, methode, chemin, **options):
        if chemin.endswith("/fiche"):
            return {"fiche": RECOMPOSEE, "sha": "r1", "enregistree": False}
        return await appel(compte, methode, chemin, **options)

    async def octets(compte, chemin, maximum=0):
        return jpeg_vrai(400, 300)

    s.gestion.appel, s.gestion.octets = gestion, octets
    r = run(o["fiche_pdf"]("marque", "fr", Tour(GREG, "t2"), slug=SLUG))
    assert "Fiche PDF envoyée" in r and composees[-1][0]["reference"] == "FSP-1"
    assert fiche_hors_site(s, GREG) == avant


def test_la_fiche_d_un_lien_garde_son_lien_et_ses_medias(tmp_path, monkeypatch):
    o, s, composees = monter_lien(tmp_path, monkeypatch, Site())
    run(o["lire_lien"](LIEN, Tour(GREG, "t1")))
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t2"), lien=LIEN))
    gardee = fiche_hors_site(s, GREG)
    assert gardee["source"] == {"lien": LIEN} and gardee["medias"] == list(range(1, 14))
    assert gardee["fiche"] == json.loads(json.dumps(composees[-1][0])) and gardee["fiche"]["contact"] is None


def test_la_fiche_gardee_s_efface_avec_les_transcriptions(tmp_path, monkeypatch):
    """Au bout de TRANSCRIPTION_DUREE, comme pdf_lu: et lien: : purger prend la clé entière comme préfixe (les « _ » de la
    clé échappés, pas des jokers de LIKE) ; une fiche plus récente et les autres états restent."""
    import time

    o, s, composees = hors_du_site(tmp_path, monkeypatch)
    run(o["fiche_pdf"]("anonyme", "fr", Tour(GREG, "t1"), medias=[2], titre="Villa à Cologny",
                       description="Une villa lumineuse ouverte sur le lac et les Alpes, avec un grand jardin."))
    s.etats.ecrire(GREG, "ficheXhorsXsite", {"autre": True})  # un « _ » pris pour un joker l'effacerait
    s.etats.ecrire(GREG, "brouillon", {"champs": {}})
    time.sleep(0.01)
    seuil = time.time()
    s.etats.ecrire("+41790000099", "fiche_hors_site", {"fiche": {"titre": "Récente"}})
    monkeypatch.setattr(module_annonces, "_PURGE", {"le": 0.0})
    run(module_annonces.purger_transcriptions(s, seuil + 1))  # rien n'a encore TRANSCRIPTION_DUREE
    assert fiche_hors_site(s, GREG) is not None
    monkeypatch.setattr(module_annonces, "_PURGE", {"le": 0.0})
    run(module_annonces.purger_transcriptions(s, seuil + module_annonces.TRANSCRIPTION_DUREE))
    assert fiche_hors_site(s, GREG) is None
    assert fiche_hors_site(s, "+41790000099") == {"fiche": {"titre": "Récente"}}
    assert s.etats.lire(GREG, "ficheXhorsXsite") == {"autre": True} and s.etats.lire(GREG, "brouillon") == {"champs": {}}
