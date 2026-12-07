"""La fiche de chaque entreprise et son logo (06.12.2026) : hors de la configuration, écrits par MEGGA seul."""

import base64
import threading

import pytest
from fastapi.testclient import TestClient

from atelier import fiche as fiches_mod
from atelier.app import creer as creer_atelier
from test_lot5 import ADMIN, MEGGA, FaussePorte, conf_exemple, jeton_client, nouveau_client

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\x0dIHDR" + b"\x00" * 40
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 40
WEBP = b"RIFF" + b"\x24\x00\x00\x00" + b"WEBPVP8 " + b"\x00" * 40
SVG = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'


def b64(o: bytes) -> str:
    return base64.b64encode(o).decode()


@pytest.fixture
def atelier(tmp_path):
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db"}, porte=FaussePorte()))
    nouveau_client(t)
    return t


def versions(t):
    return [v["version"] for v in t.get("/atelier/clients/exemple/versions", headers=MEGGA).json()["versions"]]


def test_fiche_vide_puis_changee_champ_par_champ_sans_version(atelier):
    t = atelier
    lu = t.get("/atelier/clients/exemple", headers=MEGGA).json()
    assert lu["fiche"] == dict.fromkeys(fiches_mod.CHAMPS) and lu["logo"] is None
    avant = versions(t)
    r = t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={
        "numero_entreprise": " CHE-123.456.789 ", "tva": "CHE-123.456.789 TVA", "responsable_nom": "Anne Martin",
        "responsable_email": "anne@exemple.ch", "responsable_telephone": "+41 22 123 45 67", "site": "https://exemple.ch",
        "adresse": "Rue du Rhône 1", "code_postal": "1204", "ville": "Genève"})
    assert r.status_code == 200, r.text
    assert r.json()["fiche"]["numero_entreprise"] == "CHE-123.456.789"  # sans les espaces autour
    # Un champ changé, un vidé : les autres restent.
    r = t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"ville": "Lausanne", "site": ""})
    f = r.json()["fiche"]
    assert f["ville"] == "Lausanne" and f["site"] is None and f["responsable_nom"] == "Anne Martin"
    assert t.get("/atelier/clients/exemple", headers=MEGGA).json()["fiche"] == f
    assert versions(t) == avant  # la configuration de l'agent n'a pas bougé


def test_fiche_refus_champ_par_champ(atelier):
    t = atelier
    r = t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={
        "responsable_email": "pas-une-adresse", "site": "javascript:alert(1)", "ville": "x" * 101, "inconnu": 1,
        "adresse": "ligne\nautre"})
    assert r.status_code == 422
    champs = {d["champ"] for d in r.json()["details"]}
    assert champs == {"responsable_email", "site", "ville", "inconnu", "adresse"}
    for site in ("ftp://exemple.ch", "https://moi@exemple.ch", "data:text/html,x", "//exemple.ch", "https://exemple.ch/ a"):
        assert t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"site": site}).status_code == 422, site
    assert t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"tva": 12}).status_code == 422
    assert t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json=["tva"]).status_code in (400, 422)
    # Rien n'a été écrit.
    assert t.get("/atelier/clients/exemple", headers=MEGGA).json()["fiche"] == dict.fromkeys(fiches_mod.CHAMPS)


def test_fiche_droits(atelier):
    t = atelier
    client = jeton_client(t)
    assert t.patch("/atelier/clients/exemple/fiche", headers=client, json={"ville": "Sion"}).status_code == 403
    assert t.patch("/atelier/clients/inconnu/fiche", headers=MEGGA, json={"ville": "Sion"}).status_code == 404
    t.patch("/atelier/clients/exemple/fiche", headers=MEGGA, json={"ville": "Sion"})
    # Le client lit la sienne ; la console au nom d'un autre client ne la voit pas.
    assert t.get("/atelier/clients/exemple", headers=client).json()["fiche"]["ville"] == "Sion"
    autre = {**MEGGA, "x-megga-client": "autre"}
    assert t.get("/atelier/clients/exemple", headers=autre).status_code == 404


def test_fiche_ecritures_concurrentes_sans_perte(tmp_path):
    """Deux membres, deux champs, au même instant : les deux restent (la révision de la ligne)."""
    url = f"sqlite:///{tmp_path}/f.db"
    f = fiches_mod.Fiches(url)
    champs = ["ville", "adresse", "code_postal", "responsable_nom", "tva", "site"]
    valeurs = {"ville": "Sion", "adresse": "Rue 1", "code_postal": "1950", "responsable_nom": "A", "tva": "FR1", "site": "https://a.ch"}
    fils = [threading.Thread(target=f.changer, args=("exemple", {c: valeurs[c]})) for c in champs]
    for x in fils:
        x.start()
    for x in fils:
        x.join()
    lu = f.lire("exemple")
    assert {c: lu[c] for c in champs} == valeurs


def test_fiche_garde_refuse_apres_cinq_essais(tmp_path, monkeypatch):
    f = fiches_mod.Fiches(f"sqlite:///{tmp_path}/f.db")
    f.changer("exemple", {"ville": "Sion"})
    lire = f.lire

    # Une autre écriture passe toujours entre la lecture et l'écriture : la révision ne correspond jamais.
    from sqlalchemy import update

    def ecrit_entre(*a, **k):
        with f._e.begin() as c:
            c.execute(update(f._t).values(revision=f._t.c.revision + 1))
        return None

    monkeypatch.setattr(fiches_mod, "ecriture", lambda e: _apres(e, ecrit_entre))
    with pytest.raises(fiches_mod.Refus) as e:
        f.changer("exemple", {"ville": "Lausanne"})
    assert e.value.statut == 409
    assert lire("exemple")["ville"] == "Sion"


def _apres(e, avant):
    import contextlib

    from noyau.stockage import ecriture

    @contextlib.contextmanager
    def cm():
        avant()
        with ecriture(e) as c:
            yield c

    return cm()


def test_creation_avec_fiche_et_pays(atelier):
    t = atelier
    corps = {"config": conf_exemple(id="garage"), "pays": "ch",
             "fiche": {"tva": "CHE-999.999.999 TVA", "responsable_email": "chef@garage.ch", "ville": "Sion"}}
    r = t.post("/atelier/clients", headers=MEGGA, json=corps)
    assert r.status_code == 201, r.text
    assert r.json()["fiche"]["ville"] == "Sion" and r.json()["pays"] == "CH"
    lu = t.get("/atelier/clients/garage", headers=MEGGA).json()
    assert lu["fiche"]["responsable_email"] == "chef@garage.ch" and lu["pays"] == "CH"


def test_creation_refusee_avant_tout_si_fiche_ou_pays_invalides(atelier):
    t = atelier
    r = t.post("/atelier/clients", headers=MEGGA, json={"config": conf_exemple(id="garage"), "fiche": {"site": "javascript:x"}})
    assert r.status_code == 422 and r.json()["details"] == [{"champ": "site", "message": "Format non valable."}]
    assert t.post("/atelier/clients", headers=MEGGA, json={"config": conf_exemple(id="garage"), "pays": "ZZ"}).status_code == 422
    assert t.get("/atelier/clients/garage", headers=MEGGA).status_code == 404  # aucun client à moitié créé


@pytest.mark.parametrize("type_image,octets", [("image/png", PNG), ("image/jpeg", JPEG), ("image/webp", WEBP)])
def test_logo_pose_lu_remplace_supprime(atelier, type_image, octets):
    t = atelier
    avant = versions(t)
    r = t.put("/atelier/clients/exemple/logo", headers=MEGGA, json={"type": type_image, "donnees": b64(octets)})
    assert r.status_code == 200, r.text
    meta = r.json()["logo"]
    assert meta["type"] == type_image and meta["octets"] == len(octets) and len(meta["version"]) == 12
    assert t.get("/atelier/clients/exemple", headers=MEGGA).json()["logo"] == meta
    lu = t.get("/atelier/clients/exemple/logo", headers=MEGGA)
    assert lu.status_code == 200 and lu.content == octets
    assert lu.headers["content-type"] == type_image and lu.headers["x-content-type-options"] == "nosniff"
    assert "default-src 'none'" in lu.headers["content-security-policy"]
    # Remplacé : une autre version.
    r = t.put("/atelier/clients/exemple/logo", headers=MEGGA, json={"type": "image/png", "donnees": b64(PNG)})
    assert r.json()["logo"]["version"] != meta["version"]
    assert t.delete("/atelier/clients/exemple/logo", headers=MEGGA).json() == {"client": "exemple", "logo": None, "retire": True}
    assert t.get("/atelier/clients/exemple/logo", headers=MEGGA).status_code == 404
    assert t.get("/atelier/clients/exemple", headers=MEGGA).json()["logo"] is None
    assert versions(t) == avant


def test_logo_refus(atelier):
    t = atelier
    put = lambda corps: t.put("/atelier/clients/exemple/logo", headers=MEGGA, json=corps)  # noqa: E731
    assert put({"type": "image/svg+xml", "donnees": b64(SVG)}).status_code == 422  # le SVG, jamais
    assert put({"type": "image/png", "donnees": b64(SVG)}).status_code == 422  # le type annoncé ne suffit pas
    assert put({"type": "image/png", "donnees": b64(JPEG)}).status_code == 422  # ni un autre format
    assert put({"type": "image/png", "donnees": "pas du base64 !"}).status_code == 422
    assert put({"type": "image/png", "donnees": ""}).status_code == 422
    assert put({"type": "image/png"}).status_code == 422
    trop = PNG + b"\x00" * fiches_mod.LOGO_MAX_OCTETS
    assert put({"type": "image/png", "donnees": b64(trop)}).status_code == 413
    juste = PNG + b"\x00" * (fiches_mod.LOGO_MAX_OCTETS - len(PNG))
    assert put({"type": "image/png", "donnees": b64(juste)}).status_code == 200
    # Les droits : le client lit le sien, n'écrit pas ; un client inconnu, 404.
    client = jeton_client(t)
    assert t.get("/atelier/clients/exemple/logo", headers=client).status_code == 200
    assert t.put("/atelier/clients/exemple/logo", headers=client, json={"type": "image/png", "donnees": b64(PNG)}).status_code == 403
    assert t.delete("/atelier/clients/exemple/logo", headers=client).status_code == 403
    assert t.put("/atelier/clients/inconnu/logo", headers=MEGGA, json={"type": "image/png", "donnees": b64(PNG)}).status_code == 404


def test_export_et_import_portent_fiche_et_logo(tmp_path):
    """Les deux tables partent dans l'export de l'atelier et en reviennent à l'identique (octets compris)."""
    from noyau import stockage

    url = f"sqlite:///{tmp_path}/a.db"
    stockage.migrer(url)
    stockage.poser_proprietaire(url, "megga")  # la base de l'atelier : l'import y crée ses tables
    f = fiches_mod.Fiches(url)
    f.changer("exemple", {"ville": "Sion", "tva": "CHE-1"})
    f.poser_logo("exemple", "image/png", PNG)
    export = tmp_path / "a.jsonl"
    stockage.exporter(url, export)
    cible = f"sqlite:///{tmp_path}/copie.db"
    stockage.importer(export, cible)
    assert stockage.comparer(stockage.empreintes(url), stockage.empreintes(cible)) == []
    copie = fiches_mod.Fiches(cible)
    assert copie.lire("exemple")["ville"] == "Sion" and copie.image("exemple") == ("image/png", PNG)
