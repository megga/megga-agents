"""La route du site pour les rappels des notes (étape 4 de l'espace Notes) : POST /site/notes, la clé du site comme
/site/acces ; le signal seulement marqué (relations.rappels_notes.signaler), 202 {signale: true} ; 404 sans rappels_notes."""

from types import SimpleNamespace

from fastapi.testclient import TestClient
from test_lot7_4 import CLE_SITE, serveur


class DoublureRappels:
    """La doublure de rappels_notes : compte les signaux, sans réseau."""

    def __init__(self):
        self.signaux = 0

    def signaler(self):
        self.signaux += 1


def relations(rappels_notes=None):
    """Des relations réduites à ce que le noyau lit, avec ou sans rappels_notes."""
    r = SimpleNamespace(outils=lambda groupes: [], contexte=lambda groupes: None, choix=None, echeances=[],
                        reseau=SimpleNamespace(s=SimpleNamespace()))
    if rappels_notes is not None:
        r.rappels_notes = rappels_notes
    return r


ENTETE = {"authorization": f"Bearer {CLE_SITE}"}


def test_le_signal_d_une_note(tmp_path):
    rappels = DoublureRappels()
    app, *_ = serveur(tmp_path, relations=relations(rappels))
    with TestClient(app) as t:
        assert t.post("/site/notes", json={"note": "n0123456789ab"}).status_code == 401
        assert t.post("/site/notes", json={"note": "n0123456789ab"}, headers={"authorization": "Bearer " + "x" * 40}).status_code == 401
        assert t.post("/site/notes", content=b"[1]", headers=ENTETE).status_code == 400
        assert rappels.signaux == 0
        r = t.post("/site/notes", json={"note": "n0123456789ab"}, headers=ENTETE)
        assert r.status_code == 202 and r.json() == {"signale": True}
        assert rappels.signaux == 1
        # Le corps n'est pas lu : la prochaine échéance relit toutes les notes.
        assert t.post("/site/notes", json={}, headers=ENTETE).status_code == 202 and rappels.signaux == 2


def test_sans_rappels_notes_ni_cle_du_site(tmp_path):
    app, *_ = serveur(tmp_path, relations=relations())
    with TestClient(app) as t:
        r = t.post("/site/notes", json={"note": "n0123456789ab"}, headers=ENTETE)
        assert r.status_code == 404 and r.json()["erreur"] == "introuvable"
    (tmp_path / "b").mkdir()
    rappels = DoublureRappels()
    app2, *_ = serveur(tmp_path / "b", relations=relations(rappels), site=False)
    assert TestClient(app2).post("/site/notes", json={"note": "x"}, headers=ENTETE).status_code == 404
    assert rappels.signaux == 0
