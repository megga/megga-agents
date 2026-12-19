"""Le genre d'un message du fil (megga_fil.genre) : 30 caractères depuis la version 4 du schéma. À 12, l'usage d'un envoi
de soi-même (« reponse_visiteur », « suivi_visiteur », « rapprochement ») était refusé, et l'échec avalé en arrière-plan."""

import asyncio
import os
import uuid

import pytest
from sqlalchemy import inspect, text

from noyau import stockage

MOTEURS = ["sqlite"] + (["postgres"] if os.environ.get("TEST_POSTGRES_URL") else [])
P = "+41790000000"

# Les genres écrits au fil par le noyau et les packs (relevés le 19.12.2026) : les messages reçus (noyau/tour.py, les pièces
# de noyau/whatsapp.py), ceux du noyau (noyau/envois.py, noyau/autour.py, le panneau) et les usages des envois de soi-même.
GENRES = ("texte", "vocal", "rappel", "modele", "trace", "bouton", "choix", "document", "liste", "image", "video", "audio",
          "location", "sticker", "contacts", "video_note", "differe", "veille", "zone", "acces", "bonjour", "partenaire",
          "livraison", "ouverture", "demande", "rapprochement", "reponse_visiteur", "suivi_visiteur")


@pytest.fixture
def nouvelle(tmp_path):
    """Une base neuve par appel : un fichier SQLite, ou une base Postgres créée pour l'essai, supprimée à la fin."""
    creees = []

    def faire(genre: str) -> str:
        if genre == "sqlite":
            return f"sqlite:///{tmp_path}/{uuid.uuid4().hex[:8]}.db"
        admin = stockage.moteur(os.environ["TEST_POSTGRES_URL"])
        nom = f"essai_{uuid.uuid4().hex[:10]}"
        with admin.connect().execution_options(isolation_level="AUTOCOMMIT") as c:
            c.execute(text(f'CREATE DATABASE "{nom}"'))
        creees.append(nom)
        return admin.url.set(database=nom).render_as_string(hide_password=False)

    yield faire
    admin = stockage.moteur(os.environ["TEST_POSTGRES_URL"]) if creees else None
    for nom in creees:
        for cle in [k for k in stockage._MOTEURS if k.endswith(f"/{nom}")]:
            stockage._MOTEURS.pop(cle).dispose()
        with admin.connect().execution_options(isolation_level="AUTOCOMMIT") as c:
            c.execute(text(f'DROP DATABASE IF EXISTS "{nom}" WITH (FORCE)'))


def base_en_version_3(url: str, monkeypatch) -> None:
    """Une base telle que la laissait la version 3 : megga_fil avec le genre à 12 (sa garde CHECK sous SQLite), des lignes."""
    stockage.migrer(url, version=3, etapes={k: v for k, v in stockage.ETAPES.items() if k <= 3})
    with monkeypatch.context() as m:
        m.setattr(stockage, "GENRE_FIL", 12)
        fil = stockage.Fil(url)
        for i, genre in enumerate(("texte", "vocal", "modele", "trace")):
            fil.noter(P, "recu" if i % 2 == 0 else "envoye", genre, f"message {i}", quand=1000.0 + i)
    with pytest.raises(Exception):
        stockage.Fil(url).noter(P, "envoye", "reponse_visiteur", "x")


def ddl_sqlite(url: str) -> str:
    with stockage.moteur(url).connect() as c:
        return c.exec_driver_sql("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'megga_fil'").scalar()


@pytest.mark.parametrize("genre", MOTEURS)
def test_chaque_genre_connu_s_ecrit_et_se_relit(nouvelle, genre):
    url = nouvelle(genre)
    assert stockage.migrer(url) == stockage.SCHEMA_VERSION
    fil = stockage.Fil(url)
    for i, g in enumerate(GENRES):
        fil.noter(P, "envoye", g, f"message {i}", quand=1000.0 + i)
    assert [m["genre"] for m in fil.messages(P, limite=100)] == list(GENRES)
    assert max(map(len, GENRES)) <= stockage.GENRE_FIL
    # Au-delà de la borne, les deux moteurs refusent pareil.
    with pytest.raises(Exception):
        fil.noter(P, "envoye", "x" * (stockage.GENRE_FIL + 1), "trop long")


def test_une_base_neuve_nait_a_la_bonne_borne(tmp_path):
    url = f"sqlite:///{tmp_path}/neuve.db"
    stockage.migrer(url)
    stockage.Fil(url)
    ddl = ddl_sqlite(url)
    assert f'length("genre") <= {stockage.GENRE_FIL}' in ddl and ddl.rstrip().endswith("STRICT")


def test_la_version_4_refait_la_table_sous_sqlite(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path}/v3.db"
    base_en_version_3(url, monkeypatch)
    assert 'length("genre") <= 12' in ddl_sqlite(url)
    avant = stockage.Fil(url).messages(P)
    assert stockage.migrer(url) == stockage.SCHEMA_VERSION == 4
    ddl = ddl_sqlite(url)
    assert f'length("genre") <= {stockage.GENRE_FIL}' in ddl and 'length("genre") <= 12' not in ddl
    assert ddl.rstrip().endswith("STRICT") and 'CREATE TABLE "megga_fil"' in ddl
    assert 'length("personne") <= 80' in ddl and "ck_megga_fil_genre_longueur" in ddl
    e = stockage.moteur(url)
    assert "megga_fil_neuve" not in inspect(e).get_table_names()
    assert {i["name"] for i in inspect(e).get_indexes("megga_fil")} == {"ix_megga_fil_personne_quand"}
    with e.connect() as c:
        assert c.exec_driver_sql("PRAGMA integrity_check").scalar() == "ok"
        assert c.exec_driver_sql("PRAGMA foreign_key_check").all() == []
    assert stockage.Fil(url).messages(P) == avant  # les lignes gardées, dans l'ordre
    stockage.Fil(url).noter(P, "envoye", "reponse_visiteur", "bonjour", quand=2000.0)
    assert stockage.Fil(url).messages(P)[-1]["genre"] == "reponse_visiteur"
    # Rejouée sans effet ; l'image précédente démarre sur la base migrée, et y écrit.
    assert stockage.migrer(url) == 4 and ddl_sqlite(url) == ddl
    assert stockage.migrer(url, version=3, etapes={k: v for k, v in stockage.ETAPES.items() if k <= 3}) == 4
    cle = (e.url.render_as_string(hide_password=True), "megga_fil")
    with monkeypatch.context() as m:
        m.setattr(stockage, "GENRE_FIL", 12)
        m.setattr(stockage, "_PRETES", stockage._PRETES - {cle})
        stockage.Fil(url).noter(P, "envoye", "suivi_visiteur", "relance", quand=3000.0)
        assert stockage.Fil(url).messages(P)[-1]["genre"] == "suivi_visiteur"
    assert ddl_sqlite(url) == ddl  # l'image précédente n'y a rien changé


def test_la_version_4_garde_l_export_et_les_empreintes(tmp_path, monkeypatch):
    """Les empreintes d'avant la migration et d'après sont les mêmes ; l'export d'une base migrée se relit ailleurs."""
    url = f"sqlite:///{tmp_path}/v3.db"
    base_en_version_3(url, monkeypatch)
    avant = stockage.empreintes(url)
    stockage.migrer(url)
    apres = stockage.empreintes(url)
    assert stockage.comparer(avant, apres) == ["megga_schema"]  # seule la version change
    stockage.exporter(url, tmp_path / "e.jsonl")
    cible = f"sqlite:///{tmp_path}/c.db"
    stockage.importer(tmp_path / "e.jsonl", cible)
    assert stockage.migrer(cible) == 4 and stockage.comparer(apres, stockage.empreintes(cible)) == []
    assert f'length("genre") <= {stockage.GENRE_FIL}' in ddl_sqlite(cible)


@pytest.mark.skipif(not os.environ.get("TEST_POSTGRES_URL"), reason="sans Postgres d'essai")
def test_la_version_4_elargit_le_genre_sous_postgres(nouvelle, monkeypatch):
    url = nouvelle("postgres")
    base_en_version_3(url, monkeypatch)
    e = stockage.moteur(url)

    def longueur():
        return next(c for c in inspect(e).get_columns("megga_fil", schema=stockage.SCHEMA) if c["name"] == "genre")["type"].length

    assert longueur() == 12
    avant = stockage.Fil(url).messages(P)
    assert stockage.migrer(url) == 4
    assert longueur() == stockage.GENRE_FIL
    assert stockage.Fil(url).messages(P) == avant
    assert {i["name"] for i in inspect(e).get_indexes("megga_fil", schema=stockage.SCHEMA)} == {"ix_megga_fil_personne_quand"}
    stockage.Fil(url).noter(P, "envoye", "reponse_visiteur", "bonjour", quand=2000.0)
    assert stockage.Fil(url).messages(P)[-1]["genre"] == "reponse_visiteur"
    assert stockage.migrer(url) == 4
    assert stockage.migrer(url, version=3, etapes={k: v for k, v in stockage.ETAPES.items() if k <= 3}) == 4


def test_un_echec_du_fil_devient_une_alerte(tmp_path, monkeypatch):
    """Le fil refuse un message (ici, la table d'une base restée à la version 3) : une alerte fil_echec au journal, avec le
    genre et la classe de l'erreur, jamais le texte ni la personne ; l'envoi lui-même n'en souffre pas."""
    from attente import finir
    from test_app import FauxAgent, FauxExpediteur

    from noyau.config import lire
    from noyau.tour import Conversations

    url = f"sqlite:///{tmp_path}/v3.db"
    base_en_version_3(url, monkeypatch)
    journal = stockage.Journal(url)
    c = Conversations(lire("clients/exemple.yaml"), FauxAgent(reponse="ok"), FauxExpediteur(), attente=0.01, journal=journal,
                      fil=stockage.Fil(url))

    async def tout():
        c.noter_envoi(P, "reponse_visiteur", "Texte confidentiel")
        c.noter_envoi(P, "texte", "Un message accepté")
        await finir(c.taches)

    asyncio.run(tout())
    alertes = journal.alertes(0)
    assert [(a["genre"], a["detail"]) for a in alertes] == [("fil_echec", "reponse_visiteur IntegrityError")]
    assert "confidentiel" not in repr(alertes) and P not in repr(alertes)
    assert [m["texte"] for m in stockage.Fil(url).messages(P)][-1] == "Un message accepté"
    assert "fil_echec" in stockage.Journal.ALERTES


def test_un_journal_absent_ne_fait_pas_tomber_l_alerte(tmp_path, caplog):
    """Sans journal, l'échec du fil se dit au journal du conteneur et ne lève rien."""
    from attente import finir
    from test_app import FauxAgent, FauxExpediteur

    from noyau.config import lire
    from noyau.tour import Conversations

    class FilEnPanne:
        def noter(self, *a, **k):
            raise RuntimeError("base perdue")

    c = Conversations(lire("clients/exemple.yaml"), FauxAgent(reponse="ok"), FauxExpediteur(), attente=0.01, fil=FilEnPanne())

    async def tout():
        c.noter_envoi(P, "texte", "x")
        await finir(c.taches)

    asyncio.run(tout())
    erreurs = [r.getMessage() for r in caplog.records if r.levelname == "ERROR"]
    assert erreurs == ["fil en échec (exemple, genre texte) : RuntimeError"], erreurs


def test_l_alerte_du_fil_dans_les_regles_et_la_console():
    """fil_echec arrive aux règles d'alerte (proposée, envoyée par e-mail) et à la Santé de la console, avec son libellé."""
    from pathlib import Path

    from atelier.alertes import JOURNAL, MESURES, PROPOSEES

    assert JOURNAL["fil_echec"] == ("fil_echec",) and MESURES["fil_echec"][0] == "Message non gardé au fil"
    assert any(r["mesure"] == "fil_echec" for r in PROPOSEES)
    console = Path(__file__).resolve().parent.parent / "console" / "src" / "lib"
    soucis = (console / "admin" / "releves.ts").read_text().split("SOUCIS_DU_JOURNAL")[1].split("];")[0]
    connus = (console / "admin" / "suivi.ts").read_text().split("GENRES_CONNUS")[1].split("];")[0]
    assert '"fil_echec"' in soucis and '"fil_echec"' in connus
    for textes in (console / "admin" / "textes.ts", console / "textes.ts"):
        assert 'fil_echec: "Message non gardé au fil"' in textes.read_text()
