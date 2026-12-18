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



# La carte d'un brouillon de fiche, pour l'éditeur de la gestion (étape 5 du plan de la fiche PDF, 17.12.2026) :
# POST /site/fiche-pdf?carte=1 compose les six champs reçus par-dessus l'annonce, sans rien écrire.

BROUILLON = {"titre": "Villa du brouillon", "accroche": "Le lac, tout près.",
             "description": ["Un premier paragraphe.", ["titre", "Les extérieurs"], ["liste", ["Piscine", "Jardin"]], ["saut"],
                             ["details"], "Un dernier mot."],
             "details": [["Chambres", "5"], ["Surface habitable", "420 m²"]], "equipements": ["Piscine", "Cheminée"], "photos": []}
CARTE = [{"page": 1, "genre": "couverture", "hauteur": None, "blocs": [{"genre": "couverture"}]},
         {"page": 2, "genre": "texte", "hauteur": 312.4, "ecart_avant": None, "blocs": [{"genre": "accroche"}]}]


def poster(t, corps, requete="carte=1", **entetes):
    import json as _json

    texte = corps if isinstance(corps, (str, bytes)) else _json.dumps(corps)
    return t.post(f"/site/fiche-pdf?{requete}", content=texte, headers={**CLE, "content-type": "application/json", **entetes})


def monter_apercu(tmp_path, monkeypatch, photos_annonce=()):
    t, m, exp, composees = monter(tmp_path)
    lues = []

    async def composer(fiche, photos, modele, version="marque", sans_prix=False, marque=""):
        composees.append({"fiche": fiche, "photos": photos, "version": version, "sans_prix": sans_prix})
        pdf = fiches.Fiche(b"%PDF-1.7 fiche")
        pdf.photos, pdf.carte, pdf.hauteur_utile = len(photos), CARTE, 706.49
        pdf.defauts = ["la page 2 de texte est remplie à 5 % alors que la page 1 avait la place"]
        return pdf

    monkeypatch.setattr(fiches, "composer", composer)
    appel = m.s.gestion.appel

    async def gestion(compte, methode, chemin, **options):
        r = await appel(compte, methode, chemin, **options)
        if chemin.count("/") == 2 and photos_annonce:  # /annonces/<slug> : ses photos
            r["annonce"]["photos"] = [[f, ""] for f in photos_annonce]
        return r

    m.s.gestion.appel = gestion

    async def octets(compte, chemin, maximum):
        lues.append(chemin)
        return jpeg_vrai(800, 600)

    m.s.gestion.octets = octets
    journal = []

    class Conv:
        def noter_journal(self, genre, **k):
            journal.append(genre)

    m.s.conversations = Conv()
    return t, m, exp, composees, lues, journal


def test_la_carte_d_un_brouillon(tmp_path, monkeypatch):
    t, m, exp, composees, _, journal = monter_apercu(tmp_path, monkeypatch)
    with t:
        r = poster(t, {"slug": "cologny-villa-lac", "version": "marque", "langue": "fr", "fiche": BROUILLON},
                   **{"x-gestion-compte": "julien@agence.ch"})
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "no-store"
    corps = r.json()
    assert corps["pages"] == 2 and corps["hauteur_utile"] == 706.49 and corps["carte"] == CARTE
    assert corps["photos"]["posees"] == 0 and corps["photos"]["total"] == 0
    # Les six champs du brouillon par-dessus la fiche de l'annonce : adresse, prix et chiffres restent ceux de l'annonce.
    f = composees[-1]["fiche"]
    assert {k: f[k] for k in BROUILLON} == BROUILLON
    assert f["adresse"] == "Chemin du Lac 12, 1223 Cologny" and f["prix"] == "CHF 9’500’000" and f["chiffres"] == [{"libelle": "Chambres", "valeur": "5"}]
    assert composees[-1]["version"] == "marque" and composees[-1]["sans_prix"] is False
    # Rien d'écrit : la gestion n'est que lue, au nom du compte demandé ; ni journal, ni WhatsApp.
    assert {(c[0], c[1]) for c in m.comptes} == {("julien@agence.ch", "GET")}
    assert ("julien@agence.ch", "GET", "/annonces/cologny-villa-lac/fiche") in m.comptes
    assert journal == [] and exp.envois == []


def test_les_photos_du_brouillon(tmp_path, monkeypatch):
    """Les photos dans l'ordre du brouillon, lues sous la gestion ; une photo que l'annonce n'a pas est refusée."""
    t, _, _, composees, lues, _ = monter_apercu(tmp_path, monkeypatch, photos_annonce=("vue lac.jpg", "salon.jpg", "été.jpg"))
    ordre = ["/gestion/images/salon.jpg", "/gestion/images/%C3%A9t%C3%A9.jpg", "/gestion/images/vue%20lac.jpg"]
    base = {"slug": "cologny-villa-lac", "version": "marque", "langue": "fr"}
    with t:
        r = poster(t, {**base, "fiche": {**BROUILLON, "photos": ordre}})
        assert r.status_code == 200, r.text
        assert lues == ordre and len(composees[-1]["photos"]) == 3 and r.json()["photos"]["posees"] == 3
        for photos in (["/gestion/images/autre.jpg"], ["/gestion/images/salon.jpg", "/gestion/images/salon.jpg"],
                       ["https://ailleurs.example/x.jpg"]):
            lues.clear()
            r = poster(t, {**base, "fiche": {**BROUILLON, "photos": photos}})
            assert r.status_code == 400 and lues == [], photos


def test_le_brouillon_anonyme(tmp_path, monkeypatch):
    """La version anonyme : sans contact ni référence, et le contrôle des coordonnées refuse la fiche (422, sa raison)."""
    t, _, _, composees, _, journal = monter_apercu(tmp_path, monkeypatch)
    base = {"slug": "cologny-villa-lac", "version": "anonyme", "langue": "fr"}
    with t:
        r = poster(t, {**base, "fiche": BROUILLON})
        assert r.status_code == 200, r.text
        assert composees[-1]["version"] == "anonyme" and composees[-1]["fiche"]["contact"] is None
        n = len(composees)
        r = poster(t, {**base, "fiche": {**BROUILLON, "description": ["Appelez le +41 22 000 00 00."]}})
    assert r.status_code == 422 and r.headers["cache-control"] == "no-store"
    assert r.json()["erreur"] == "fiche refusée" and "+41 22 000 00 00" in r.json()["raison"]
    # La carte sans photos qui situe le passage est la seule composition ; rien au journal.
    assert len(composees) == n + 1 and composees[-1]["photos"] == [] and journal == []


def test_les_refus_du_brouillon(tmp_path, monkeypatch):
    t, m, _, composees, _, _ = monter_apercu(tmp_path, monkeypatch)
    bon = {"slug": "cologny-villa-lac", "version": "marque", "langue": "fr", "fiche": BROUILLON}
    with t:
        assert t.post("/site/fiche-pdf?carte=1", json=bon).status_code == 401
        assert poster(t, bon, requete="").status_code == 400
        assert poster(t, bon, requete="carte=0").status_code == 400
        for mauvais in ("pas du JSON", "[]", {**bon, "slug": "Villa"}, {**bon, "slug": 3}, {**bon, "version": "autre"},
                        {**bon, "langue": "de"}, {k: v for k, v in bon.items() if k != "fiche"}):
            assert poster(t, mauvais).status_code == 400, mauvais
        sans_photos = {k: v for k, v in BROUILLON.items() if k != "photos"}
        for fiche in ([], "texte", sans_photos, {**BROUILLON, "adresse": "ailleurs"}, {**BROUILLON, "titre": " "},
                      {**BROUILLON, "accroche": None}, {**BROUILLON, "description": [["liste", []]]},
                      {**BROUILLON, "description": [["details"], ["details"]]}, {**BROUILLON, "description": [{"x": 1}]},
                      {**BROUILLON, "details": [["", "5"]]}, {**BROUILLON, "equipements": [""]},
                      {**BROUILLON, "description": ["p"] * 401}):
            r = poster(t, {**bon, "fiche": fiche})
            assert r.status_code == 400 and r.json()["erreur"], fiche
        assert composees == []
        assert poster(t, {**bon, "fiche": {**BROUILLON, "description": ["x" * 300_000]}}).status_code == 413
        # Un corps sans longueur annoncée (découpé en route) : lu quand même, jusqu'à 256 Kio seulement.
        import json as _json

        def decoupe(texte):
            octets = texte.encode()
            return (octets[i:i + 4096] for i in range(0, len(octets), 4096))

        en_route = {**bon, "slug": "inconnue"}
        r = t.post("/site/fiche-pdf?carte=1", content=decoupe(_json.dumps(en_route)), headers={**CLE, "content-type": "application/json"})
        assert "content-length" not in r.request.headers and r.status_code == 404
        trop = _json.dumps({**bon, "fiche": {**BROUILLON, "description": ["x" * 300_000]}})
        r = t.post("/site/fiche-pdf?carte=1", content=decoupe(trop), headers={**CLE, "content-type": "application/json"})
        assert "content-length" not in r.request.headers and r.status_code == 413
        assert poster(t, bon, **{"content-length": "abc"}).status_code == 400
        r = poster(t, {**bon, "slug": "inconnue"})
        assert r.status_code == 404 and r.json() == {"erreur": "annonce inconnue"}

        # Le compositeur qui refuse la fiche : 422 et sa raison ; en panne : 502, sans détail interne.
        async def intenable(*a, **k):
            raise fiches.FicheRefusee("la fiche n'est pas composée : trop de texte", "la fiche a trop de texte")

        monkeypatch.setattr(fiches, "composer", intenable)
        r = poster(t, bon)
        assert r.status_code == 422 and r.json() == {"erreur": "fiche refusée", "raison": "la fiche a trop de texte"}

        async def en_panne(*a, **k):
            raise RuntimeError("fiche non composée : /app/fiche/src/composer.mjs a planté")

        monkeypatch.setattr(fiches, "composer", en_panne)
        r = poster(t, bon)
        assert r.status_code == 502 and r.json() == {"erreur": "fiche non composée"}
    assert all(c[1] == "GET" for c in m.comptes)
    # Sans clé du site, la route n'existe pas.
    t2, *_ = monter(tmp_path / "b", monkeypatch, site=False)
    assert poster(t2, bon).status_code == 404


@avec_service
def test_la_vraie_carte_d_un_brouillon(tmp_path):
    """Avec le vrai service de fiche : la carte du brouillon, page par page, avec ses rangs."""
    t, m, _, _ = monter(tmp_path)
    m.s.gestion.octets = lambda *a, **k: _photo()
    appel = m.s.gestion.appel

    async def gestion(compte, methode, chemin, **options):
        r = await appel(compte, methode, chemin, **options)
        if chemin == "/annonces/cologny-villa-lac":
            r["annonce"]["photos"] = [["a.jpg", ""], ["b.jpg", ""], ["c.jpg", ""]]
        return r

    m.s.gestion.appel = gestion
    fiche = {**BROUILLON, "description": ["Une villa lumineuse, ouverte sur le lac et les Alpes. " * 12, ["titre", "Les extérieurs"],
                                          ["liste", ["Piscine chauffée", "Jardin arboré"]], ["saut"], ["details"],
                                          "Un dernier mot."],
             "photos": ["/gestion/images/c.jpg", "/gestion/images/a.jpg", "/gestion/images/b.jpg"]}
    with t:
        r = poster(t, {"slug": "cologny-villa-lac", "version": "anonyme", "langue": "fr", "fiche": fiche})
    assert r.status_code == 200, r.text
    corps = r.json()
    assert corps["pages"] == len(corps["carte"]) >= 3 and corps["hauteur_utile"] > 0 and corps["photos"]["posees"] == 3
    blocs = [b for p in corps["carte"] for b in p["blocs"]]
    assert {"genre": "saut", "indice": 3} in blocs and {"genre": "detail", "indice": 0} in blocs
    assert any(b["genre"] == "photo" for b in blocs)
    if __import__("os").environ.get("MONTRER_CARTE"):
        print(__import__("json").dumps(corps, ensure_ascii=False, indent=1))
