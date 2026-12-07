"""Le journal du moteur (06.12.2026) : l'onglet Moteur du journal de la console, lu par l'atelier pour tous les clients.

Trois sources : le pilotage des installations (base de l'atelier), les gestes sur la base et les envois refusés (journal
central de la porte). Qui a agi est noté par l'identifiant du membre de la console, le détail en champs séparés.
"""

import datetime as dt
import json
import time
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from atelier import moteur as moteur_mod
from atelier.app import creer as creer_atelier
from atelier.porte import PorteErreur
from noyau import pilotage, stockage
from noyau.suivi import envois_refuses
from test_lot5 import ADMIN, CLE_PILOTAGE_TEXTE, MEGGA, FaussePorte, cle_jetable, jeton_client
from test_lot6_pilote import conf_client
from test_suivi import INTERNE, serveur

CLE, _ = cle_jetable()
CLE_PUBLIQUE = pilotage.en_texte(CLE.public_key())
IMAGE = "ghcr.io/megga/megga-agents@sha256:" + "c" * 64
MEMBRE = "u4fQ2pX9"


class PorteJournal(FaussePorte):
    """Une porte qui tient un journal central en mémoire et le lit comme porte/src/journal.js (sans le périmètre)."""

    def __init__(self, lignes=(), refus=None):
        super().__init__()
        self.lignes, self.refus_journal, self.demandes = list(lignes), refus, []

    async def journal(self, params):
        self.demandes.append(params)
        if self.refus_journal:
            raise PorteErreur(*self.refus_journal)
        genres = params.get("genres", "base,envois").split(",")
        clients = params["clients"].split(",") if "clients" in params else None
        resultats = params["resultats"].split(",") if "resultats" in params else None
        l = [x for x in self.lignes if x["genre"] in genres and (clients is None or x["client"] in clients)
             and (resultats is None or x["resultat"] in resultats)
             and ("depuis" not in params or x["quand"] >= int(params["depuis"]))
             and ("jusqua" not in params or x["quand"] < int(params["jusqua"]))]
        l.sort(key=lambda x: (x["quand"], x["id"]), reverse=True)
        bornes = [int(b) for b in params["bornes"].split(",")] if params.get("bornes") else []
        tranches = [sum(1 for x in l if a <= x["quand"] < b) for a, b in zip(bornes, bornes[1:])]
        return {"total": len(l), "tranches": tranches, "lignes": l[:int(params.get("limite", "50"))]}


def ligne_porte(n, client, genre, action, quand_s, resultat="ok", qui=None, detail=None, raison=None):
    return {"id": n, "quand": int(quand_s * 1000), "client": client, "genre": genre, "action": action, "resultat": resultat,
            "raison": raison, "qui": qui, "detail": detail}


@pytest.fixture
def atelier(tmp_path):
    def creer(porte=None):
        url = f"sqlite:///{tmp_path}/atelier.db"
        app = creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": url, "PILOTAGE_CLE": CLE_PILOTAGE_TEXTE,
                             "ESSAIS_DIR": str(tmp_path / "essais")}, porte=porte if porte is not None else PorteJournal())
        t = TestClient(app)
        t.url = url
        if t.get("/atelier/clients/exemple", headers=MEGGA).status_code == 404:
            assert t.post("/atelier/clients", headers=MEGGA, json={"config": conf_client()}).status_code == 201
        return t
    return creer


def moteur(t, **params):
    r = t.get("/atelier/moteur", headers=MEGGA, params=params)
    assert r.status_code == 200, r.text
    return r.json()


def test_qui_a_agi_et_le_detail_en_champs_separes(atelier):
    t = atelier()
    par = {**MEGGA, "x-megga-membre": MEMBRE}
    assert t.put("/atelier/clients/exemple/installation", headers=par, json={"cle_publique": CLE_PUBLIQUE}).status_code == 200
    r = t.post("/atelier/clients/exemple/installation/image", headers=par, json={"version": "0.2.0", "image": IMAGE})
    assert r.status_code == 201
    m = moteur(t)
    assert m["total"] == 2 and m["incomplet"] == [] and m["par_page"] == 50
    depot, cle = m["lignes"]
    assert (depot["genre"], depot["action"], depot["resultat"], depot["qui"], depot["numero"]) == ("installations", "depose", "ok", MEMBRE, 1)
    assert depot["detail"] == {"genre": "image", "version": "0.2.0", "role": "megga", "image": IMAGE}
    assert depot["ordre"]["image"] == IMAGE and depot["ordre"]["par"] == MEMBRE and depot["ordre"]["remis"] is None
    assert depot["ordre"]["depose"] == depot["quand"] and depot["quand"].endswith("Z")
    assert cle["action"] == "cle_enregistree" and cle["detail"] == {"empreinte": pilotage.empreinte(CLE_PUBLIQUE)}
    assert cle["ordre"] is None and cle["id"].startswith("installations:")
    # Le jour de Zurich de la page, compté sur toute la sélection.
    assert m["jours"] == {moteur_mod.jour_de(time.time()): 2}
    # Le journal d'un client (GET …/installation) reste celui d'avant : la phrase, sans changement.
    vieux = t.get("/atelier/clients/exemple/installation", headers=MEGGA).json()["journal"]
    assert vieux[0]["detail"] == "image 0.2.0, par megga" and set(vieux[0]) == {"quand", "numero", "evenement", "detail"}
    # Sans en-tête, l'auteur reste vide (un script) ; un en-tête mal formé est refusé, jamais noté.
    assert t.delete("/atelier/clients/exemple/installation", headers=MEGGA).status_code == 200
    assert moteur(t)["lignes"][0]["qui"] is None
    assert t.get("/atelier/moteur", headers={**MEGGA, "x-megga-membre": "anne@exemple.ch"}).status_code == 400


def test_la_mise_en_service_note_le_membre(atelier):
    t = atelier()
    t.put("/atelier/clients/exemple/installation", headers=MEGGA, json={"cle_publique": CLE_PUBLIQUE})
    r = t.post("/atelier/clients/exemple/versions/1/activer", headers={**MEGGA, "x-megga-membre": MEMBRE}, json={"forcer": True})
    assert r.status_code == 200, r.text
    depot = moteur(t, resultats="ok")["lignes"][0]
    assert depot["action"] == "depose" and depot["qui"] == MEMBRE
    assert depot["detail"] == {"genre": "config", "version": 1, "role": "megga"}


def test_les_lignes_d_avant_restent_lisibles(tmp_path):
    """Une table d'avant le 06.12.2026 (sans qui ni donnees) : complétée sans rien perdre, ses lignes lues telles quelles."""
    url = f"sqlite:///{tmp_path}/vieille.db"
    e = create_engine(url)
    with e.begin() as c:
        c.execute(text("CREATE TABLE megga_pilotage (id VARCHAR(32) PRIMARY KEY, quand FLOAT NOT NULL, client VARCHAR(63) NOT NULL, "
                       "numero INTEGER, evenement VARCHAR(30) NOT NULL, detail VARCHAR(300) NOT NULL DEFAULT '')"))
        for ev, n, d, q in (("depose", 4, "configuration, version 7, par megga", 100.0), ("remis", 4, "remis à l'installation", 200.0),
                            ("expire", 4, "pas abouti dans la semaine", 300.0)):
            c.execute(text("INSERT INTO megga_pilotage VALUES (:i, :q, 'exemple', :n, :e, :d)"),
                      {"i": uuid.uuid4().hex, "q": q, "n": n, "e": ev, "d": d})
    j = stockage.JournalPilotage(url)
    lignes, total = j.lire_tous(10, depuis=None, jusqu_a=None, clients=None, perimetre=None, membre=None, resultats=None)
    assert total == 3 and [l["resultat"] for l in lignes] == ["expire", "ok", "ok"]
    assert lignes[0]["qui"] is None and lignes[0]["donnees"] is None
    vie = moteur_mod.vie_des_ordres(j.des_ordres({("exemple", 4)}))[("exemple", 4)]
    assert (vie["genre"], vie["version"], vie["role"], vie["etat"]) == ("config", 7, "megga", "expire")
    assert vie["remis"] == moteur_mod.iso(200.0) and vie["etat_le"] == moteur_mod.iso(300.0) and vie["par"] is None
    sortie = moteur_mod.de_pilotage(lignes[0])
    assert sortie["raison"] == "pas abouti dans la semaine" and sortie["texte"] is None and sortie["detail"] is None
    assert moteur_mod.de_pilotage(lignes[2])["texte"] == "configuration, version 7, par megga"
    j.noter("exemple", "cle_revoquee", None, "x", qui=MEMBRE, donnees={"a": 1})  # la table complétée prend les nouvelles colonnes
    assert j.lire_tous(1, depuis=None, jusqu_a=None, clients=None, perimetre=None, membre=None, resultats=None)[0][0]["qui"] == MEMBRE


def test_trois_sources_fusionnees_pages_et_jours_de_zurich(atelier):
    maintenant = time.time()
    lignes = [ligne_porte(i, "exemple" if i % 2 else "autre", "envois" if i % 5 == 0 else "base", "exporter", maintenant - i * 3600,
                          resultat="refuse" if i % 5 == 0 else "ok") for i in range(1, 61)]
    porte = PorteJournal(lignes)
    t = atelier(porte)
    j = stockage.JournalPilotage(t.url)
    for i in range(1, 11):
        j.noter("exemple", "echec" if i == 1 else "applique", i, "refusé par l'agent", quand=maintenant - i * 3600 - 1800)
    m = moteur(t)
    assert m["total"] == 70 and m["pages"] == 2 and len(m["lignes"]) == 50
    quand = [x["quand"] for x in m["lignes"]]
    assert quand == sorted(quand, reverse=True), "le plus récent d'abord, toutes sources mêlées"
    assert {x["genre"] for x in m["lignes"]} == {"installations", "base", "envois"}
    # Les nombres par jour : les jours de la page, chacun compté exactement sur toute la sélection (70 lignes), pas seulement
    # sur la page.
    instants = [maintenant - i * 3600 for i in range(1, 61)] + [maintenant - i * 3600 - 1800 for i in range(1, 11)]
    de_la_page = {moteur_mod.jour_de(dt.datetime.fromisoformat(q).timestamp()) for q in quand}
    attendus = {j: sum(1 for x in instants if moteur_mod.jour_de(x) == j) for j in de_la_page}
    assert m["jours"] == attendus
    tout = {x["id"] for x in m["lignes"]} | {x["id"] for x in moteur(t, page=2)["lignes"]}
    assert len(tout) == 70
    # La porte a reçu la limite de la page, les genres et, pour les jours, des bornes croissantes en millisecondes.
    lecture, comptes = porte.demandes[-2:]
    assert lecture["limite"] == "100" and lecture["genres"] == "base,envois"
    bornes = [int(b) for b in comptes["bornes"].split(",")]
    assert comptes["limite"] == "0" and bornes == sorted(bornes)
    assert moteur(t, page=9)["page"] == 2, "une page trop loin est ramenée à la dernière"
    # Résultat : refusé, des deux côtés (l'échec chez l'installation est un refus).
    refuses = moteur(t, resultats="refuse")
    assert refuses["total"] == 13 and {x["resultat"] for x in refuses["lignes"]} == {"refuse"}
    echec = next(x for x in refuses["lignes"] if x["genre"] == "installations")
    assert echec["raison"] == "refusé par l'agent" and echec["texte"] is None
    # Entreprise et genre.
    assert {x["client"] for x in moteur(t, clients="autre")["lignes"]} == {"autre"}
    assert moteur(t, clients="")["total"] == 0
    avant = len(porte.demandes)
    assert moteur(t, genres="installations")["total"] == 10 and len(porte.demandes) == avant  # la porte n'est pas lue
    assert moteur(t, genres="envois")["total"] == 12


def test_periode_en_jours_de_zurich(atelier):
    t = atelier()
    j = stockage.JournalPilotage(t.url)
    # 23 h 30 à Zurich le 5 décembre (22 h 30 UTC) et 00 h 30 le 6 (23 h 30 UTC le 5).
    veille = dt.datetime(2026, 12, 5, 22, 30, tzinfo=dt.timezone.utc).timestamp()
    jour = dt.datetime(2026, 12, 5, 23, 30, tzinfo=dt.timezone.utc).timestamp()
    j.noter("exemple", "remis", 1, "", quand=veille)
    j.noter("exemple", "remis", 2, "", quand=jour)
    m = moteur(t, depuis="2026-12-06", jusqua="2026-12-06")
    assert [x["numero"] for x in m["lignes"]] == [2] and m["jours"] == {"2026-12-06": 1}
    assert moteur(t, jusqua="2026-12-05")["jours"] == {"2026-12-05": 1}
    assert moteur(t, depuis="2026-12-05")["jours"] == {"2026-12-05": 1, "2026-12-06": 1}


def test_perimetre_d_un_membre_limite(atelier):
    t = atelier()
    j = stockage.JournalPilotage(t.url)
    j.noter("exemple", "depose", 1, "", qui="autre-membre")
    j.noter("ailleurs", "depose", 1, "", qui=MEMBRE)
    j.noter("ailleurs", "depose", 2, "", qui="autre-membre")
    assert {(x["client"], x["qui"]) for x in moteur(t, perimetre="exemple", membre=MEMBRE)["lignes"]} == {
        ("exemple", "autre-membre"), ("ailleurs", MEMBRE)}
    assert moteur(t, perimetre="", membre=MEMBRE)["total"] == 1
    assert moteur(t, perimetre="")["total"] == 0


def test_porte_injoignable_ou_absente(atelier):
    t = atelier(PorteJournal(refus=(0, "sans réponse")))
    stockage.JournalPilotage(t.url).noter("exemple", "remis", 1, "")
    m = moteur(t)
    assert m["total"] == 1 and m["incomplet"] == ["base", "envois"]


def test_droits_et_parametres(atelier):
    t = atelier()
    assert t.get("/atelier/moteur", headers=jeton_client(t)).status_code == 403
    for mauvais in ({"page": "0"}, {"page": "x"}, {"resultats": "peut-etre"}, {"genres": "tout"}, {"depuis": "05.12.2026"},
                    {"jusqua": "2026-02-30"}, {"clients": "Pas Un Client"}, {"membre": "a@b"}):
        r = t.get("/atelier/moteur", headers=MEGGA, params=mauvais)
        assert r.status_code == 400, mauvais


def test_le_releve_porte_les_envois_refuses_code_et_message_separes(tmp_path):
    app, url = serveur(tmp_path)
    j = stockage.Journal(url)
    j.noter("envoi_refuse", detail="131026 Message undeliverable")
    j.noter("envoi_refuse", detail="? Erreur sans code")
    j.noter("tour_echec", detail="RuntimeError")
    with TestClient(app) as t:
        r = t.get("/interne/releve?jours=1", headers=INTERNE).json()
    envois = sorted(r["envois_refuses"], key=lambda e: e["message"])
    assert [(e["code"], e["message"]) for e in envois] == [(None, "Erreur sans code"), ("131026", "Message undeliverable")]
    assert all(len(e["ref"]) == 32 for e in envois) and "RuntimeError" not in json.dumps(r)
    assert envois_refuses([{"id": "a" * 32, "quand": 1.0, "detail": ""}]) == [{"ref": "a" * 32, "quand": 1.0, "code": None, "message": None}]
