"""Le bouton « Télécharger le PDF » de la gestion du site (10.12.2026) : GET /site/fiche-pdf compose la fiche d'une annonce
par le même chemin que l'outil fiche_pdf (fiche_du_site), sans rien envoyer sur WhatsApp, avec la clé du site."""

from fastapi.testclient import TestClient

from packs.immobilier import fiche as fiches
from test_lot7_3 import avec_service, jpeg_vrai
from test_lot7_4 import CLE_SITE, Monde, serveur

CLE = {"authorization": f"Bearer {CLE_SITE}"}


def monter(tmp_path, monkeypatch=None, modele="four-seasons-properties", site=True):
    tmp_path.mkdir(parents=True, exist_ok=True)
    m = Monde(f"sqlite:///{tmp_path}/fsp.db")
    m.s.modele_fiche = modele
    m.comptes = []  # le compte de chaque appel à la gestion
    appel = m.s.gestion.appel

    async def noter(compte, methode, chemin, **options):
        m.comptes.append((compte, methode, chemin))
        return await appel(compte, methode, chemin, **options)

    m.s.gestion.appel = noter
    composees = []
    if monkeypatch is not None:
        async def composer(fiche, photos, modele, version="marque", sans_prix=False, marque=""):
            composees.append({"fiche": fiche, "version": version, "sans_prix": sans_prix, "marque": marque})
            pdf = fiches.Fiche(b"%PDF-1.7 fiche")
            pdf.photos = len(photos)
            return pdf

        monkeypatch.setattr(fiches, "composer", composer)
    (tmp_path / "srv").mkdir()
    app, _, exp = serveur(tmp_path / "srv", relations=m.relations, site=site)
    return TestClient(app), m, exp, composees


def test_la_fiche_pdf_d_une_annonce(tmp_path, monkeypatch):
    t, m, exp, composees = monter(tmp_path, monkeypatch)
    with t:
        r = t.get("/site/fiche-pdf?slug=cologny-villa-lac&version=marque&langue=fr", headers={**CLE, "x-gestion-compte": "greg@agence.ch"})
        assert r.status_code == 200 and r.content.startswith(b"%PDF-")
        assert r.headers["content-type"] == "application/pdf" and r.headers["cache-control"] == "no-store"
        assert r.headers["content-disposition"] == 'attachment; filename="villa-contemporaine-avec-vue-sur-le-lac.pdf"'
        assert composees[-1]["version"] == "marque" and composees[-1]["sans_prix"] is False
        assert ("greg@agence.ch", "GET", "/annonces/cologny-villa-lac/fiche") in m.comptes
        # En anglais, le nom du fichier porte -en, comme celui de l'outil ; la version anonyme passe telle quelle.
        r = t.get("/site/fiche-pdf?slug=cologny-villa-lac&version=anonyme&langue=en", headers=CLE)
        assert r.status_code == 200 and r.headers["content-disposition"].endswith('-en.pdf"')
        assert composees[-1]["version"] == "anonyme"
    assert exp.envois == []  # rien sur WhatsApp


def test_le_compte_de_gestion(tmp_path, monkeypatch):
    """Un compte de GESTIONNAIRES est pris tel quel ; un compte inconnu, ou aucun, retombe sur le premier."""
    t, m, _, _ = monter(tmp_path, monkeypatch)
    with t:
        for compte, pris in (("inconnu@ailleurs.ch", "greg@agence.ch"), ("", "greg@agence.ch"), ("julien@agence.ch", "julien@agence.ch")):
            m.comptes.clear()
            r = t.get("/site/fiche-pdf?slug=cologny-villa-lac&version=marque&langue=fr", headers={**CLE, "x-gestion-compte": compte})
            assert r.status_code == 200 and {c[0] for c in m.comptes} == {pris}, compte
        # La gestion qui refuse le compte : 502, sans détail interne.
        m.s.gestion._cle = "autre"
        r = t.get("/site/fiche-pdf?slug=cologny-villa-lac&version=marque&langue=fr", headers=CLE)
        assert r.status_code == 502 and r.json() == {"erreur": "fiche non composée"}


def test_les_refus(tmp_path, monkeypatch):
    t, m, _, composees = monter(tmp_path, monkeypatch)
    bon = "/site/fiche-pdf?slug=cologny-villa-lac&version=marque&langue=fr"
    with t:
        assert t.get(bon).status_code == 401
        assert t.get(bon, headers={"authorization": "Bearer " + "x" * 40}).status_code == 401
        for mauvais in ("slug=Villa&version=marque&langue=fr", "slug=a/b&version=marque&langue=fr", "version=marque&langue=fr",
                        "slug=cologny-villa-lac&version=autre&langue=fr", "slug=cologny-villa-lac&version=marque&langue=de"):
            assert t.get(f"/site/fiche-pdf?{mauvais}", headers=CLE).status_code == 400, mauvais
        r = t.get("/site/fiche-pdf?slug=inconnue&version=marque&langue=fr", headers=CLE)
        assert r.status_code == 404 and r.json() == {"erreur": "annonce inconnue"}

        # Une composition en échec : 502, sans détail interne.
        async def en_panne(*a, **k):
            raise RuntimeError("fiche non composée : /app/fiche/src/composer.mjs a planté")

        monkeypatch.setattr(fiches, "composer", en_panne)
        r = t.get(bon, headers=CLE)
        assert r.status_code == 502 and r.json() == {"erreur": "fiche non composée"}
    assert composees == []
    # Sans clé du site ni modèle de fiche, la route n'existe pas.
    t2, *_ = monter(tmp_path / "b", monkeypatch, site=False)
    assert t2.get(bon, headers=CLE).status_code == 404
    t3, *_ = monter(tmp_path / "c", monkeypatch, modele=None)
    assert t3.get(bon, headers=CLE).status_code == 404


@avec_service
def test_la_vraie_fiche(tmp_path, monkeypatch):
    """Avec le vrai service de fiche : le PDF composé sort tel quel par la route."""
    t, m, _, _ = monter(tmp_path)
    m.s.gestion.octets = lambda *a, **k: _photo()
    fiche_complete = {
        "langue": "fr", "titre": "Villa contemporaine avec vue sur le lac", "adresse": "Cologny, Suisse", "prix": "CHF 9’500’000",
        "accroche": "Le lac.", "description": ["Une villa lumineuse, ouverte sur le lac et les Alpes."],
        "chiffres": [{"libelle": "Chambres", "valeur": "5"}, {"libelle": "Surface habitable", "valeur": "420 m²"}],
        "details": [], "equipements": ["Piscine", "Jardin"], "reference": None, "photos": ["/gestion/images/a.jpg"],
        "contact": {"nom": "Greg", "fonction": "Courtier", "email": "greg@agence.ch", "telephone": "+41 22 000 00 00"},
    }
    appel = m.s.gestion.appel

    async def gestion(compte, methode, chemin, **options):
        if chemin.endswith("/fiche"):
            return {"fiche": fiche_complete}
        return await appel(compte, methode, chemin, **options)

    m.s.gestion.appel = gestion
    with t:
        r = t.get("/site/fiche-pdf?slug=cologny-villa-lac&version=marque&langue=fr", headers=CLE)
    assert r.status_code == 200, r.text
    assert r.content.startswith(b"%PDF-") and len(r.content) > 10_000


async def _photo():
    return jpeg_vrai(800, 600)

