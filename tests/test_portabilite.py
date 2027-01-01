"""La portabilité de la base (phase 2 de la base chez Cloudflare, docs/base-cloudflare/README.md, 5.5, 5.8 et 6.2) :
l'export lu à un seul instant, l'import dans des tables vidées, les séquences, les empreintes identiques sur SQLite et sur
Postgres, les gardes de SQLite et les écarts de sémantique entre les deux moteurs."""

import datetime as dt
import itertools
import json
import math
import os
import threading
import time
import uuid

import pytest
from sqlalchemy import JSON, insert, null, select, text
from sqlalchemy.exc import DBAPIError, IntegrityError, StatementError

from atelier.forfaits import Abonnement, Abonnements
from noyau import stockage

MOTEURS = ["sqlite"] + (["postgres"] if os.environ.get("TEST_POSTGRES_URL") else [])
PG = pytest.mark.skipif(not os.environ.get("TEST_POSTGRES_URL"), reason="sans Postgres d'essai")
P1, P2 = "+41790000001", "+41790000002"
LONGUE = "api:logiciel:" + "x" * (stockage.PERSONNE - len("api:logiciel:"))  # une personne à la longueur maximale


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


def remplir(url: str, atelier: bool = True) -> None:
    """Une ligne au moins dans chacune de nos tables et dans celles d'un tour d'Agno, avec des valeurs qui piègent :
    accents, emoji, une personne à la longueur maximale, des réels et des entiers, du JSON imbriqué, des NULL."""
    from agno.db.schemas.memory import UserMemory
    from agno.run.agent import RunOutput
    from agno.run.base import RunStatus
    from agno.session import AgentSession

    stockage.migrer(url)
    stockage.Contacts(url).noter(P1, 1700000000.25, "Éloïse 🌿")
    stockage.Contacts(url).noter(LONGUE, 1700000001.0)
    stockage.Rappels(url).ajouter(P1, 1800000000.0, "rappeler Zoé à propos de l'Œuvre")
    for i, mot in enumerate(["Bonjour", "Ça va ?", "réponse 🙂", "x" * 3000]):
        stockage.Fil(url).noter(P1 if i % 2 else P2, "recu" if i % 2 else "envoye", "texte", mot, quand=1700000000 + i)
    stockage.Journal(url).noter("tour_echec", 0.1 + 0.2, "délai")
    stockage.Journal(url).noter("delai_reponse", 5.0)
    stockage.Etats(url).ecrire(P1, "brouillon", {"zèbre": [1.0, 2.5, None, {"b": 1, "a": "é"}], "n": 10**15})
    stockage.Reglages(url).ecrire("mise_a_jour", {"phase": "prête", "taux": 1e-300})
    carnet = stockage.Carnet(url)
    for i in range(3):
        carnet.noter({"nature": "annonce", "lieu": "Genève", "famille": "villa", "devise": "CHF", "prix_m2": 12000.5 + i,
                      "lien": f"https://exemple.ch/{i}", "date": 1700000000.0 + i, "note": 1.0})
    stockage.Regles(url).apprendre(P1, "Toujours vouvoyer", "partout")
    stockage.Regles(url).apprendre(P1, "Écrire court", "partout")
    stockage.Medias(url).noter(P1, "image", "media-1", "image/jpeg", "photo.jpg")
    stockage.Reseau(url).creer(P2, "Marc Évêque", P1, "villa 5 pièces", [{"reference": "G8LR2DW8", "surface": 120.0}])
    stockage.Reseau(url).retenir(P2, {"pieces": 5, "budget": None}, "villa")
    stockage.Questions(url).poser(P2, P1, "Libre en mars ?", "la villa", "fr", None, nom="Zoé")
    stockage.Veilles(url).ajouter(P1, "veille", {"recherche": "villa", "seuil": 0.5}, 1800000000.0)
    stockage.Differes(url).garder(P1, [{"texte": "gardé 1"}, {"texte": "gardé 2"}])
    stockage.Bloques(url).bloquer("+41790000009", P1, nom="Spam")
    stockage.Partenaires(url).inscrire(P2, "Marc Évêque", P1, famille="Évêque", agence="Agence du Lac")
    stockage.ClesApi(url).ajouter("cle1", "crm", "e" * 64, 60, 1700000000.0)
    stockage.Jetons(url).creer("exemple")
    stockage.Ordres(url).ajouter("exemple", 1, "config", "jeton", "applique", "", 1.0, 2.0)
    stockage.JournalPilotage(url).noter("exemple", "applique", 1, "détail")
    stockage.Installations(url).enregistrer("exemple", "cle-publique", 1700000000.0)
    stockage.Installations(url).noter_releve("exemple", {"etat": "ok", "charge": 0.75}, None, 1700000002.0)
    stockage.Nonces(url).nouveau("exemple", uuid.uuid4().hex, time.time())
    stockage.Vus(url).nouveau("wamid." + uuid.uuid4().hex)
    if atelier:
        a = Abonnements(url)
        a.regler("exemple", Abonnement(forfait="essentiel", debut="2026-11-01"))
        a.ecrire_stripe("exemple", {"client": "cus_1"})
        for i in range(2):
            a.recharger("exemple", 100, 19.5, "stripe", 1700000000.0 + i, reference=f"in_{i}")
    db = stockage.base_agno(url)
    db.upsert_session(AgentSession(session_id="s1", agent_id="agent", user_id=P1, session_data={"résumé": "Zoé", "score": 1.0},
                                   created_at=1700000000))
    for i in range(3):
        db.upsert_run(RunOutput(run_id=f"run-{i}", session_id="s1", agent_id="agent", user_id=P1, content=f"réponse {i} 🙂",
                                status=RunStatus.completed), session_id="s1", user_id=P1)
    db.upsert_user_memory(UserMemory(memory="Préfère être appelé le matin", user_id=P1, memory_id="m1"))


def cibler(url: str) -> str:
    """La base cible d'un import : les tables de l'atelier existent avant (preparer ne crée que celles d'un client)."""
    Abonnements(url)
    return url


@pytest.mark.parametrize("source,cible", list(itertools.product(MOTEURS, MOTEURS)))
def test_aller_et_retour_entre_les_moteurs(nouvelle, tmp_path, source, cible):
    """Une base remplie, exportée, importée ailleurs puis revenue : les mêmes empreintes à chaque étape, sur toutes les tables."""
    a = nouvelle(source)
    remplir(a)
    avant = stockage.empreintes(a)
    assert {"megga_fil", "megga_releves", "megga_recharges", "agno_runs", "agno_sessions", "agno_memories"} <= set(avant)
    assert avant["agno_runs"]["lignes"] == 3 and avant["megga_releves"]["lignes"] == 3
    n = stockage.exporter(a, tmp_path / "aller.jsonl")
    b = cibler(nouvelle(cible))
    assert stockage.importer(tmp_path / "aller.jsonl", b) == n
    assert stockage.comparer(avant, stockage.empreintes(b)) == []
    stockage.exporter(b, tmp_path / "retour.jsonl.gz")
    c = cibler(nouvelle(source))
    stockage.importer(tmp_path / "retour.jsonl.gz", c)
    assert stockage.comparer(avant, stockage.empreintes(c)) == []
    # Le contenu, relu par le code : la conversation d'Agno, la mémoire, nos tables.
    lus = stockage.base_agno(c).get_user_memories(user_id=P1)
    assert [m.memory for m in lus] == ["Préfère être appelé le matin"]
    assert stockage.Etats(c).lire(P1, "brouillon") == {"zèbre": [1.0, 2.5, None, {"b": 1, "a": "é"}], "n": 10**15}
    assert [m["texte"] for m in stockage.Fil(c).messages(P2)][-1] == "réponse 🙂"


@pytest.mark.parametrize("genre", MOTEURS)
def test_apres_l_import_chaque_cle_auto_incrementee_continue(nouvelle, tmp_path, genre):
    """Les trois tables à clé auto-incrémentée (plan, 1.2) : la première insertion après l'import prend la clé suivante,
    jamais une clé déjà prise (sous Postgres, les séquences sont remises par l'import)."""
    a = nouvelle("sqlite")
    remplir(a)
    stockage.exporter(a, tmp_path / "e.jsonl")
    b = cibler(nouvelle(genre))
    stockage.importer(tmp_path / "e.jsonl", b)
    ids = [r["id"] for r in stockage.Carnet(b).releves()]
    assert stockage.Carnet(b).noter({"nature": "vente", "lieu": "Nyon", "famille": "villa", "devise": "CHF", "prix_m2": 9000.0,
                                     "date": 1.0, "note": 1.0})[0] == max(ids) + 1
    assert stockage.Regles(b).apprendre(P2, "Signer Julien", "partout")["id"] == 3
    assert Abonnements(b).recharger("exemple", 10, 1.0, "main", 1.0)
    assert max(r["id"] for r in Abonnements(b).recharges(0)) == 3


@pytest.mark.parametrize("genre", MOTEURS)
def test_l_import_ne_laisse_rien_d_avant(nouvelle, tmp_path, genre):
    """L'import vide toutes les tables portables de la cible, celles que l'export ne nomme pas comprises : la base finit
    égale à l'export (le retour arrière d'une bascule ne fait revenir aucune ligne effacée, plan R10)."""
    a = nouvelle("sqlite")
    stockage.migrer(a)
    stockage.Fil(a).noter(P1, "recu", "texte", "seul message")
    avant = stockage.empreintes(a)
    stockage.exporter(a, tmp_path / "e.jsonl")
    b = nouvelle(genre)
    remplir(b)  # une cible pleine : d'autres conversations, des tables que l'export n'a pas
    stockage.importer(tmp_path / "e.jsonl", b)
    assert stockage.comparer(avant, stockage.empreintes(b)) == []
    assert stockage.importer(tmp_path / "e.jsonl", b) > 0  # rejoué : le même résultat
    assert stockage.comparer(avant, stockage.empreintes(b)) == []


def _lignes(fichier) -> list[str]:
    return open(fichier, encoding="utf-8").read().splitlines()


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_export_tronque_ou_retouche_ne_change_rien(nouvelle, tmp_path, genre):
    """Un export coupé (disque plein, copie interrompue), amputé d'une ligne ou suivi d'autre chose est refusé, et la
    cible reste telle qu'elle était : l'import est une seule transaction."""
    a = nouvelle("sqlite")
    remplir(a, atelier=False)
    stockage.exporter(a, tmp_path / "e.jsonl")
    lignes = _lignes(tmp_path / "e.jsonl")
    b = nouvelle(genre)
    remplir(b, atelier=False)
    # Les tables qui manquent sont créées avant la transaction (par Agno, qui note leur version dans
    # agno_schema_versions) : un import refusé les garde, vides. Aucune donnée d'avant ne change.
    stockage.preparer(b)
    avant = stockage.empreintes(b)
    abimes = {
        "sans fin": lignes[:-1],
        "coupé au milieu": lignes[: len(lignes) // 2],
        "une ligne en moins": lignes[:3] + lignes[4:],
        "une ligne en plus": lignes[:3] + [lignes[3]] + lignes[3:],
        "après la fin": lignes + [lignes[2]],
    }
    for nom, contenu in abimes.items():
        (tmp_path / "abime.jsonl").write_text("\n".join(contenu) + "\n", encoding="utf-8")
        with pytest.raises((ValueError, IntegrityError)):
            stockage.importer(tmp_path / "abime.jsonl", b)
        assert stockage.comparer(avant, stockage.empreintes(b)) == [], nom


def test_un_export_au_format_1_se_relit(tmp_path):
    """Les sauvegardes du pilote d'avant la phase 2 (format 1, sans ligne de fin) se rechargent encore."""
    url = f"sqlite:///{tmp_path}/a.db"
    stockage.migrer(url)
    lignes = [{"format": 1}, {"table": "megga_fil", "ligne": {"id": "a", "personne": P1, "quand": 1.5, "sens": "recu", "genre": "texte",
                                                             "texte": "ancien"}}]
    (tmp_path / "f1.jsonl").write_text("".join(json.dumps(l) + "\n" for l in lignes), encoding="utf-8")
    # Sans ligne de fin, sa complétude ne se vérifie pas : jamais sans le demander, puisque l'import vide la base.
    with pytest.raises(ValueError, match="format 1"):
        stockage.importer(tmp_path / "f1.jsonl", url)
    assert stockage.importer(tmp_path / "f1.jsonl", url, ancien_format=True) == 1
    assert stockage.Fil(url).messages(P1)[0]["texte"] == "ancien"


@pytest.mark.parametrize("genre", MOTEURS)
def test_une_base_d_avant_recoit_par_jour(nouvelle, tmp_path, genre):
    """megga_cles_api sans le plafond du jour, avec une clé : la colonne s'ajoute à l'ouverture, la clé d'avant n'en a pas, et
    celui d'une clé neuve suit l'export."""
    url, cible = nouvelle(genre), nouvelle(genre)
    e = stockage.moteur(url)
    with e.begin() as c:
        if genre == "postgres":
            c.execute(text("CREATE SCHEMA IF NOT EXISTS ai"))
        c.execute(text(f"CREATE TABLE {'ai.' if genre == 'postgres' else ''}megga_cles_api (id VARCHAR(12) PRIMARY KEY, empreinte VARCHAR(64) NOT NULL UNIQUE, "
                       "logiciel VARCHAR(20) NOT NULL, par_minute INTEGER NOT NULL, cree FLOAT NOT NULL, retiree FLOAT)"))
        c.execute(text(f"INSERT INTO {'ai.' if genre == 'postgres' else ''}megga_cles_api VALUES ('ancienne', 'e1', 'crm', 60, 1700000000, NULL)"))
    cles = stockage.ClesApi(url)
    assert cles.par_empreinte("e1") == {"id": "ancienne", "logiciel": "crm", "par_minute": 60, "par_jour": None}
    assert cles.ajouter("neuve", "site", "e2", 30, par_jour=200)
    stockage.exporter(url, tmp_path / "e.jsonl")
    stockage.importer(tmp_path / "e.jsonl", cible)
    assert [(c["id"], c["par_jour"]) for c in stockage.ClesApi(cible).lister()] == [("ancienne", None), ("neuve", 200)]


def test_les_tables_hors_liste_ne_sortent_ni_n_entrent(tmp_path):
    """Les tables de Litestream (et toute autre) ne sont ni exportées, ni comptées, ni touchées par l'import (plan, 5.5)."""
    a, b = f"sqlite:///{tmp_path}/a.db", f"sqlite:///{tmp_path}/b.db"
    remplir(a, atelier=False)
    for url in (a, b):
        with stockage.moteur(url).begin() as c:
            c.exec_driver_sql("CREATE TABLE _litestream_seq (id INTEGER PRIMARY KEY, seq INTEGER)")
            c.exec_driver_sql("CREATE TABLE _litestream_lock (id INTEGER)")
            c.exec_driver_sql("CREATE TABLE autre (x TEXT)")
            c.exec_driver_sql("INSERT INTO _litestream_seq VALUES (1, 42)")
    stockage.exporter(a, tmp_path / "e.jsonl")
    lignes = [json.loads(l) for l in _lignes(tmp_path / "e.jsonl")]
    assert lignes[0]["ignorees"] == ["_litestream_lock", "_litestream_seq", "autre"]
    assert not any(l.get("table", "megga_").startswith(("_", "autre")) for l in lignes[1:])
    assert not [t for t in stockage.empreintes(a) if not stockage.portable(t)]
    stockage.importer(tmp_path / "e.jsonl", b)
    with stockage.moteur(b).connect() as c:
        assert c.exec_driver_sql("SELECT seq FROM _litestream_seq").scalar() == 42
    # Un export qui en porterait une est refusé.
    faux = [lignes[0], {"table": "_litestream_seq", "ligne": {"id": 1, "seq": 1}}, {"fin": {"_litestream_seq": 1}, "lignes": 1}]
    (tmp_path / "faux.jsonl").write_text("".join(json.dumps(l) + "\n" for l in faux), encoding="utf-8")
    with pytest.raises(ValueError, match="hors de la liste"):
        stockage.importer(tmp_path / "faux.jsonl", b)


def test_l_export_sqlite_est_un_instantane_pris_par_une_copie(tmp_path):
    """Sous SQLite, l'export lit une copie prise par VACUUM INTO (plan, 5.5) : une écriture faite pendant l'export n'y
    entre pas, la copie n'est lisible que du processus et disparaît à la fin."""
    url = f"sqlite:///{tmp_path}/client.db"
    remplir(url, atelier=False)
    avant = stockage.empreintes(url)
    vues = []

    def retouche(table, ligne):
        if not vues:
            vues.extend(tmp_path.glob(".client.db.export-*"))
            vues.append(oct(vues[0].stat().st_mode & 0o777))
            stockage.Fil(url).noter(P1, "recu", "texte", "écrit pendant l'export")
            stockage.Vus(url).nouveau("wamid.pendant")
        return ligne

    stockage.exporter(url, tmp_path / "e.jsonl", retouche=retouche)
    assert len(vues) == 2 and vues[1] == "0o600"
    assert list(tmp_path.glob(".client.db.export-*")) == []
    fin = json.loads(_lignes(tmp_path / "e.jsonl")[-1])["fin"]
    assert fin["megga_fil"] == avant["megga_fil"]["lignes"] and fin["megga_vus"] == avant["megga_vus"]["lignes"]
    assert stockage.empreintes(url)["megga_fil"]["lignes"] == avant["megga_fil"]["lignes"] + 1


@pytest.mark.parametrize("genre", MOTEURS)
def test_les_empreintes_ne_dependent_que_des_donnees(nouvelle, genre):
    """L'ordre d'insertion et un réel entier (5.0 contre 5) ne changent pas l'empreinte ; une seule valeur changée change
    celle de sa table, et d'elle seule."""
    a, b = nouvelle(genre), nouvelle(genre)
    stockage.migrer(a)
    stockage.migrer(b)
    for i in range(3):
        stockage.Fil(a).noter(P1, "recu", "texte", f"message {i}", quand=float(1700000000 + i))
    fa, fb = stockage.Fil(a)._t, stockage.Fil(b)._t
    with stockage.moteur(a).connect() as c:
        lignes = [dict(l._mapping) for l in c.execute(fa.select())]
    with stockage.ecriture(stockage.moteur(b)) as c:
        for l in reversed(lignes):  # un autre ordre, et des heures entières passées en entiers
            c.execute(fb.insert().values(**{**l, "quand": int(l["quand"])}))
    ea = stockage.empreintes(a)
    assert ea["megga_fil"]["lignes"] == 3 and stockage.comparer(ea, stockage.empreintes(b)) == []
    with stockage.ecriture(stockage.moteur(b)) as c:
        c.execute(fb.update().where(fb.c.id == lignes[0]["id"]).values(texte="autre"))
    assert stockage.comparer(ea, stockage.empreintes(b)) == ["megga_fil"]


def test_une_valeur_canonique_par_type():
    c = stockage._canon
    assert c(True) == 1 and c(5.0) == 5 and c(5) == 5 and c(0.5) == 0.5 and c(-0.0) == 0
    assert c(float("inf")) == float("inf") and c(2.0**60) == 1152921504606847000
    import decimal

    assert c(decimal.Decimal("5.00")) == 5 and c(decimal.Decimal("0.5")) == 0.5 and c(decimal.Decimal("0.1000000000000000000001")) == {"$d": "0.1000000000000000000001"}
    assert c({"b": [1.0, None], "a": b"\x00"}) == {"b": [1, None], "a": {"$o": "00"}}
    assert stockage._ligne_canon({"b": 1, "a": None, "c": "é"}) == '{"b":1,"c":"é"}\n'.encode()


@PG
def test_la_colonne_deleted_at_d_agno_passe_vide_et_jamais_pleine(nouvelle, tmp_path):
    """Agno 3.2 donne à agno_component_configs une colonne deleted_at sous Postgres, pas sous SQLite (docs/atelier.md),
    et ne l'écrit jamais (code lu). Vide, elle ne passe pas ; remplie, l'import vers SQLite est refusé, sans rien changer."""
    from atelier.versions import Versions
    from noyau.config import Config
    from test_lot5 import conf_exemple

    pg = nouvelle("postgres")
    stockage.migrer(pg)
    v = Versions(stockage.base_agno(pg))
    v.creer(Config.model_validate(conf_exemple(id="exemple")), "megga")
    with stockage.moteur(pg).connect() as c:
        assert c.execute(text('SELECT count(*) FROM ai.agno_component_configs WHERE deleted_at IS NULL')).scalar() >= 1
    stockage.exporter(pg, tmp_path / "e.jsonl")
    sq = nouvelle("sqlite")
    stockage.importer(tmp_path / "e.jsonl", sq)
    assert stockage.comparer(stockage.empreintes(pg), stockage.empreintes(sq)) == []
    lue_pg, lue_sq = Versions(stockage.base_agno(pg)), Versions(stockage.base_agno(sq))
    assert lue_sq.historique("exemple") == lue_pg.historique("exemple") and len(lue_sq.historique("exemple")) == 1
    with stockage.ecriture(stockage.moteur(pg)) as c:
        c.execute(text("UPDATE ai.agno_component_configs SET deleted_at = 1"))
    stockage.exporter(pg, tmp_path / "plein.jsonl")
    avant = stockage.empreintes(sq)
    with pytest.raises(ValueError, match="agno_component_configs.deleted_at"):
        stockage.importer(tmp_path / "plein.jsonl", sq)
    assert stockage.comparer(avant, stockage.empreintes(sq)) == []


def test_nos_tables_sont_strictes_et_gardees_sous_sqlite(tmp_path):
    """Sous SQLite, nos tables sont STRICT et gardent les longueurs et le JSON que Postgres garde de lui-même (plan, 5.8) ;
    celles d'Agno restent telles qu'il les crée."""
    url = f"sqlite:///{tmp_path}/a.db"
    remplir(url)
    e = stockage.moteur(url)
    with e.connect() as c:
        ddl = dict(c.exec_driver_sql("SELECT name, sql FROM sqlite_master WHERE type = 'table'").all())
    assert all(ddl[n].rstrip().endswith("STRICT") for n in ddl if n.startswith("megga_"))
    assert not any(ddl[n].rstrip().endswith("STRICT") for n in ddl if n.startswith("agno_"))
    assert 'CHECK (length("personne") <= 80)' in ddl["megga_fil"] and 'CHECK (json_valid("valeur"))' in ddl["megga_etats"]
    refus = [
        "INSERT INTO megga_fil (id, personne, quand, sens, genre, texte) VALUES ('a', '" + "9" * 81 + "', 1, 'recu', 'texte', '')",
        "INSERT INTO megga_fil (id, personne, quand, sens, genre, texte) VALUES ('b', 'p', 'demain', 'recu', 'texte', '')",
        "INSERT INTO megga_etats (personne, cle, valeur, quand) VALUES ('p', 'k', '{pas du json', 1)",
        "INSERT INTO megga_fil (id, personne, quand, sens, genre) VALUES ('c', NULL, 1, 'recu', 'texte')",
    ]
    for sql in refus:
        with pytest.raises((IntegrityError, DBAPIError)):
            with e.begin() as c:
                c.exec_driver_sql(sql)


@pytest.mark.parametrize("genre", MOTEURS)
def test_une_personne_trop_longue_est_refusee_par_les_deux_moteurs(nouvelle, genre):
    url = nouvelle(genre)
    stockage.migrer(url)
    stockage.Fil(url).noter(LONGUE, "recu", "texte", "ok")
    with pytest.raises((IntegrityError, DBAPIError, StatementError)):
        stockage.Fil(url).noter(LONGUE + "9", "recu", "texte", "trop long")


# Les écarts de sémantique entre les moteurs (plan, 5.8)


@pytest.mark.parametrize("genre", MOTEURS)
def test_une_regle_se_reconnait_sans_la_casse_accents_compris(nouvelle, genre):
    """lower() de SQLite ne connaît que l'ASCII : la comparaison se fait dans le code, pareille sur les deux moteurs."""
    url = nouvelle(genre)
    stockage.migrer(url)
    r = stockage.Regles(url)
    premiere = r.apprendre(P1, "Éviter les abréviations", "partout")
    assert r.apprendre(P1, "éviter les ABRÉVIATIONS", "partout") == {"id": premiere["id"], "deja": True, "ancienne": None}


@pytest.mark.parametrize("genre", MOTEURS)
def test_like_et_tri_des_textes_different_entre_les_moteurs(nouvelle, genre):
    """Ce que le code ne doit pas demander à la base : LIKE ignore la casse ASCII sous SQLite, pas sous Postgres ; lower()
    ne connaît que l'ASCII sous SQLite ; le tri suit les octets sous SQLite, la collation sous Postgres. Nos listes triées
    par nom le sont dans le code, et sortent pareilles des deux moteurs."""
    url = nouvelle(genre)
    with stockage.moteur(url).connect() as c:
        like_ascii = c.execute(text("SELECT 'Villa' LIKE 'villa'")).scalar()
        lower_e = c.execute(text("SELECT lower('É')")).scalar()
    if genre == "sqlite":
        assert like_ascii in (1, True) and lower_e == "É"
    else:
        assert like_ascii is False and lower_e == "é"
    stockage.migrer(url)
    p = stockage.Partenaires(url)
    for numero, nom, famille in ((P1, "Zoé Zuber", "Zuber"), (P2, "Élodie Étienne", "Étienne"), ("+41790000003", "Éric Ebner", "ebner")):
        p.inscrire(numero, nom, famille=famille)
    assert [x["nom"] for x in p.lister()] == ["Éric Ebner", "Zoé Zuber", "Élodie Étienne"]  # ordre des points de code, en minuscules


# Les constats de la relecture indépendante (docs/base-cloudflare/phase-2.md, 5.1)


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_export_vide_mal_adresse_ou_d_un_autre_ne_vide_pas_la_cible(nouvelle, tmp_path, genre):
    """L'import efface la cible : une adresse de source mal tapée (une base absente), un export sans aucune ligne, un
    export d'un autre propriétaire sont refusés, et la cible reste telle qu'elle était."""
    b = nouvelle(genre)
    remplir(b, atelier=False)
    stockage.preparer(b)
    avant = stockage.empreintes(b)
    with pytest.raises(FileNotFoundError):
        stockage.exporter(f"sqlite:///{tmp_path}/bsae.db", tmp_path / "rien.jsonl")
    assert not (tmp_path / "bsae.db").exists()
    vide = f"sqlite:///{tmp_path}/vide.db"
    stockage.moteur(vide).connect().close()  # une base qui existe, sans rien
    stockage.exporter(vide, tmp_path / "vide.jsonl")
    with pytest.raises(ValueError, match="sans données"):
        stockage.importer(tmp_path / "vide.jsonl", b)
    assert stockage.comparer(avant, stockage.empreintes(b)) == []
    a = nouvelle("sqlite")
    stockage.migrer(a)
    stockage.Fil(a).noter(P1, "recu", "texte", "chez un autre client")
    stockage.exporter(a, tmp_path / "autre.jsonl", proprietaire="autre-client")
    with pytest.raises(ValueError, match="autre propriétaire"):
        stockage.importer(tmp_path / "autre.jsonl", b, proprietaire="megga-estates")
    assert stockage.comparer(avant, stockage.empreintes(b)) == []
    assert stockage.importer(tmp_path / "vide.jsonl", b, forcer=True) == 0  # voulu : seulement en le disant
    assert all(e["lignes"] == 0 for e in stockage.empreintes(b).values())


@pytest.mark.parametrize("source,cible", list(itertools.product(MOTEURS, MOTEURS)))
def test_un_null_json_reste_distinct_d_un_null_sql(nouvelle, tmp_path, source, cible):
    """Dans une colonne JSON d'Agno, le null JSON et le NULL SQL passent l'aller et retour tels quels, et l'empreinte
    les distingue (Agno filtre parfois sur IS NULL)."""
    a = nouvelle(source)
    stockage.preparer(a)
    e = stockage.moteur(a)
    t = stockage._tables(e).tables[f"{stockage.SCHEMA}.agno_sessions" if source == "postgres" else "agno_sessions"]
    with stockage.ecriture(e) as c:
        c.execute(insert(t).values(session_id="sql", session_type="agent", created_at=1, summary=null()))
        c.execute(insert(t).values(session_id="json", session_type="agent", created_at=1, summary=JSON.NULL))

    def nuls(url):
        t2 = stockage._tables(stockage.moteur(url)).tables[f"{stockage.SCHEMA}.agno_sessions" if "postgres" in url else "agno_sessions"]
        with stockage.moteur(url).connect() as c:
            return dict(c.execute(select(t2.c.session_id, t2.c.summary.is_(None))).all())

    assert nuls(a) == {"sql": True, "json": False}
    stockage.exporter(a, tmp_path / "e.jsonl")
    b = nouvelle(cible)
    stockage.importer(tmp_path / "e.jsonl", b)
    assert nuls(b) == {"sql": True, "json": False}
    assert stockage.comparer(stockage.empreintes(a), stockage.empreintes(b)) == []
    eb = stockage.moteur(b)
    tb = stockage._tables(eb).tables[f"{stockage.SCHEMA}.agno_sessions" if cible == "postgres" else "agno_sessions"]
    with stockage.ecriture(eb) as c:
        c.execute(tb.update().where(tb.c.session_id == "json").values(summary=null()))
    assert stockage.comparer(stockage.empreintes(a), stockage.empreintes(b)) == ["agno_sessions"]


def _ligne_type(table, **fixe) -> dict:
    """Une ligne qui remplit chaque colonne obligatoire d'après son type."""
    valeurs = {}
    for col in table.columns:
        if col.name in fixe or col.nullable:
            continue
        py = col.type.python_type
        valeurs[col.name] = {int: 0, str: "x", bool: True, dict: {"a": 1}, dt.date: dt.date(2026, 11, 28)}.get(py, 0)
    return {**valeurs, **fixe}


@pytest.mark.parametrize("source,cible", list(itertools.product(MOTEURS, MOTEURS)))
def test_les_empreintes_d_une_table_dont_la_cle_porte_une_date(nouvelle, tmp_path, source, cible):
    """Les métriques d'Agno ont une date dans leur clé, et un booléen : l'empreinte trie ces clés et passe d'un moteur à
    l'autre."""
    a = nouvelle(source)
    stockage.preparer(a)
    e = stockage.moteur(a)
    t = stockage._tables(e).tables[f"{stockage.SCHEMA}.agno_aggregate_metrics" if source == "postgres" else "agno_aggregate_metrics"]
    with stockage.ecriture(e) as c:
        for jour in (28, 3, 15):
            c.execute(insert(t).values(**_ligne_type(t, aggregation_period="daily", date=dt.date(2026, 11, jour), user_id="",
                                                     completed=jour != 3)))
    ea = stockage.empreintes(a)
    assert ea["agno_aggregate_metrics"]["lignes"] == 3
    stockage.exporter(a, tmp_path / "e.jsonl")
    b = nouvelle(cible)
    stockage.importer(tmp_path / "e.jsonl", b)
    assert stockage.comparer(ea, stockage.empreintes(b)) == []


@pytest.mark.parametrize("genre", MOTEURS)
def test_true_et_1_dans_un_json_ne_se_confondent_pas(nouvelle, genre):
    a, b, c = nouvelle(genre), nouvelle(genre), nouvelle(genre)
    for url, valeur in ((a, True), (b, 1), (c, True)):
        stockage.preparer(url)
        e = stockage.moteur(url)
        t = stockage._tables(e).tables[f"{stockage.SCHEMA}.agno_sessions" if genre == "postgres" else "agno_sessions"]
        with stockage.ecriture(e) as x:
            x.execute(insert(t).values(session_id="s", session_type="agent", created_at=1, session_data={"drapeau": valeur}))
    # (agno_schema_versions porte l'heure de création des tables : seule la table des sessions se compare ici)
    ea, eb, ec = (stockage.empreintes(u)["agno_sessions"] for u in (a, b, c))
    assert ea == ec and ea != eb


@pytest.mark.parametrize("source,cible", list(itertools.product(MOTEURS, MOTEURS)))
def test_une_cle_effacee_n_est_jamais_redonnee(nouvelle, tmp_path, source, cible):
    """« Oublie la règle 3 » ne vise jamais une règle venue après : la règle 3 oubliée, la suivante prend le 4, sur les
    deux moteurs (AUTOINCREMENT sous SQLite, la séquence sous Postgres) et après un passage de l'un à l'autre (la
    prochaine clé dans l'en-tête de l'export)."""
    a = nouvelle(source)
    stockage.migrer(a)
    r = stockage.Regles(a)
    for i in range(3):
        r.apprendre(P1, f"règle {i}", "partout")
    assert r.oublier(P1, 3)
    stockage.exporter(a, tmp_path / "e.jsonl")
    assert json.loads(_lignes(tmp_path / "e.jsonl")[0])["sequences"]["megga_regles"] == 4
    b = nouvelle(cible)
    stockage.importer(tmp_path / "e.jsonl", b)
    assert stockage.Regles(b).apprendre(P1, "règle d'après l'import", "partout")["id"] == 4
    assert r.apprendre(P1, "règle d'après l'oubli", "partout")["id"] == 4


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_reel_non_fini_s_ecrit_null_sur_les_deux_moteurs(nouvelle, tmp_path, genre):
    """NaN n'est pas du JSON : SQLite le refuserait (json_valid) quand Postgres le garderait, et la base ne passerait
    plus d'un moteur à l'autre. Il s'écrit null, partout."""
    url = nouvelle(genre)
    stockage.migrer(url)
    stockage.Etats(url).ecrire(P1, "calcul", {"prix_m2": math.nan, "surface": math.inf, "ok": 1.5})
    stockage.Reglages(url).ecrire("releve", {"charge": math.nan})
    assert stockage.Etats(url).lire(P1, "calcul") == {"prix_m2": None, "surface": None, "ok": 1.5}
    assert stockage.Reglages(url).lire("releve") == {"charge": None}
    stockage.exporter(url, tmp_path / "e.jsonl")
    stockage.importer(tmp_path / "e.jsonl", nouvelle("sqlite"))


def test_la_copie_de_l_export_demande_la_place_et_ne_reste_pas(tmp_path, monkeypatch):
    """Sans la place de la base (et une marge), l'export est refusé avant toute copie : le disque des écritures du service
    ne se remplit jamais. Une copie laissée par un export interrompu est effacée par l'amorce au démarrage."""
    import shutil

    from noyau import amorce

    url = f"sqlite:///{tmp_path}/base.db"
    stockage.migrer(url)
    monkeypatch.setattr(stockage.shutil, "disk_usage", lambda d: shutil._ntuple_diskusage(10**9, 10**9 - 1024, 1024))
    with pytest.raises(OSError, match="place insuffisante"):
        stockage.exporter(url, tmp_path / "e.jsonl")
    assert list(tmp_path.glob(".base.db.export-*")) == []
    (tmp_path / ".base.db.export-abc").write_bytes(b"une copie interrompue")
    amorce.effacer_local(str(tmp_path / "base.db"))
    assert list(tmp_path.glob(".base.db*")) == []


# La seconde relecture (docs/base-cloudflare/phase-2.md, 5.1)


@pytest.mark.parametrize("source,cible", list(itertools.product(MOTEURS, MOTEURS)))
def test_une_source_erronee_mais_demarree_ne_vide_pas_la_cible(nouvelle, tmp_path, source, cible):
    """Une adresse mal tapée qui vise une base démarrée (migrée, Agno préparé) mais sans données, ou la base d'un autre
    client : son export ne remplace pas la cible. Le propriétaire est celui que la base garde, pas une étiquette."""
    b = nouvelle(cible)
    remplir(b, atelier=False)
    stockage.poser_proprietaire(b, "megga-estates")
    stockage.preparer(b)
    avant = stockage.empreintes(b)
    demarree = nouvelle(source)
    stockage.migrer(demarree)
    stockage.preparer(demarree)
    stockage.poser_proprietaire(demarree, "megga-estates")
    stockage.exporter(demarree, tmp_path / "demarree.jsonl", proprietaire="megga-estates")
    with pytest.raises(ValueError, match="sans données"):
        stockage.importer(tmp_path / "demarree.jsonl", b, proprietaire="megga-estates")
    autre = nouvelle(source)
    remplir(autre, atelier=False)
    stockage.poser_proprietaire(autre, "autre-client")
    with pytest.raises(ValueError, match="autre propriétaire"):  # l'étiquette donnée ne couvre pas la base lue
        stockage.exporter(autre, tmp_path / "x.jsonl", proprietaire="megga-estates")
    stockage.exporter(autre, tmp_path / "autre.jsonl")  # sans étiquette : le propriétaire de la base va dans l'en-tête
    with pytest.raises(ValueError, match="autre propriétaire"):
        stockage.importer(tmp_path / "autre.jsonl", b)  # la cible garde le sien
    assert stockage.comparer(avant, stockage.empreintes(b)) == []


def test_le_proprietaire_garde_dans_la_base_n_est_jamais_remplace(tmp_path):
    """Posé au premier démarrage du noyau (noyau/app.py) ; un autre client sur la même base ne le remplace pas."""
    url = f"sqlite:///{tmp_path}/client.db"
    stockage.migrer(url)
    assert stockage.proprietaire(url) is None
    assert stockage.poser_proprietaire(url, "exemple") == "exemple"
    assert stockage.poser_proprietaire(url, "autre") == "exemple"  # jamais remplacé
    assert stockage.proprietaire(url) == "exemple"


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_booleen_seul_dans_une_colonne_json_n_est_pas_1(nouvelle, genre):
    a, b = nouvelle(genre), nouvelle(genre)
    for url, valeur in ((a, True), (b, 1)):
        stockage.preparer(url)
        e = stockage.moteur(url)
        t = stockage._tables(e).tables[f"{stockage.SCHEMA}.agno_sessions" if genre == "postgres" else "agno_sessions"]
        with stockage.ecriture(e) as x:
            x.execute(insert(t).values(session_id="s", session_type="agent", created_at=1, summary=valeur))
    assert stockage.empreintes(a)["agno_sessions"] != stockage.empreintes(b)["agno_sessions"]


@pytest.mark.skipif(not os.environ.get("TEST_POSTGRES_URL"), reason="sans Postgres d'essai")
def test_une_erreur_de_la_base_ne_cite_aucune_valeur(nouvelle):
    """Le DETAIL de Postgres cite la clé en double ; le texte écrit au journal (stockage.message) n'en garde que le type
    et la contrainte."""
    url = nouvelle("postgres")
    stockage.migrer(url)
    t = stockage.Contacts(url)._t
    stockage.Contacts(url).noter(P1, 1.0)
    try:
        with stockage.ecriture(stockage.moteur(url)) as c:
            c.execute(t.insert().values(personne=P1, dernier_entrant=2.0))
    except IntegrityError as e:
        assert P1 in str(e)  # ce que le journal écrivait avant
        texte = stockage.message(e)
        assert P1 not in texte and "UniqueViolation" in texte and "megga_contacts_pkey" in texte
    else:
        raise AssertionError("doublon accepté")


# Ce que SQLite accepte et que Postgres refuse (relecture des phases 1 à 3, I7), et l'ordre des clés étrangères (I8).

ASSAINIE = {"dernier": "coup�", "nul": "ab", "taux": None, "liste": [None, 1.5]}


def semer_ce_que_postgres_refuse(url: str) -> None:
    """Dans une base SQLite, ce qu'elle garde et que Postgres refuse, écrit comme avant la correction : un substitut
    Unicode seul, un caractère NUL et des réels non finis dans un JSON d'Agno, un caractère NUL dans un texte du fil."""
    stockage.preparer(url)
    e = stockage.moteur(url)
    tables = stockage._tables(e).tables
    with stockage.ecriture(e) as c:
        c.execute(insert(tables["agno_sessions"]).values(session_id="s-refus", session_type="agent", created_at=1, session_data={
            "dernier": "coup\ud83d", "nul": "a\x00b", "taux": float("nan"), "liste": [float("inf"), 1.5]}))
        c.execute(insert(tables["megga_fil"]).values(id="f-refus", personne=P1, quand=1.0, sens="recu", genre="texte", texte="bonjour\x00fin"))


def lire_ce_qui_etait_refuse(url: str) -> tuple:
    e = stockage.moteur(url)
    tables = {t.name: t for t in stockage._tables(e).sorted_tables}
    with e.connect() as c:
        return (c.execute(select(tables["agno_sessions"].c.session_data).where(tables["agno_sessions"].c.session_id == "s-refus")).scalar(),
                c.execute(select(tables["megga_fil"].c.texte).where(tables["megga_fil"].c.id == "f-refus")).scalar())


def test_la_regle_d_assainissement():
    """Une seule règle : le NUL retiré, un substitut seul en U+FFFD, un réel non fini en null dans un JSON seulement.
    Une valeur saine revient telle quelle, la même."""
    sain = {"a": ["é 🙂", 1.5, None, {"b": True}], "c": "texte"}
    assert stockage.assainir(sain, True) == (sain, False) and stockage.assainir(sain, True)[0] is sain
    assert stockage.assainir("a\x00b\ud83dc") == ("ab�c", True)
    assert stockage.assainir({"k\x00": ["x\udc00", float("-inf")], "n": float("nan")}, True) == ({"k": ["x�", None], "n": None}, True)
    nan = float("nan")
    assert stockage.assainir(nan)[0] is nan and stockage.assainir(nan) == (nan, False)  # une colonne de nombres : laissée
    assert stockage.assainir(b"\x00") == (b"\x00", False)
    ligne, n = stockage.assainir_ligne({"j": float("inf"), "t": "a\x00", "n": 3, "v": None}, frozenset({"j"}))
    assert ligne == {"j": stockage.JSON_NUL, "t": "a", "n": 3, "v": None} and n == 2


def test_l_export_et_les_empreintes_ne_levent_pas_sur_ce_que_postgres_refuse(nouvelle, tmp_path):
    """Un substitut seul dans un JSON d'Agno faisait lever l'export et les empreintes (UnicodeEncodeError). L'export reste
    fidèle : relu, il rend les valeurs telles que la base les garde."""
    a = nouvelle("sqlite")
    remplir(a)
    semer_ce_que_postgres_refuse(a)
    assert stockage.empreintes(a)["agno_sessions"]["lignes"] == 2
    stockage.exporter(a, tmp_path / "e.jsonl")
    lignes = [json.loads(x) for x in (tmp_path / "e.jsonl").read_text(encoding="utf-8").splitlines()]
    brute = next(x["ligne"]["session_data"] for x in lignes if x.get("table") == "agno_sessions" and x["ligne"]["session_id"] == "s-refus")
    assert brute["dernier"] == "coup\ud83d" and brute["nul"] == "a\x00b" and math.isnan(brute["taux"]) and brute["liste"][0] == math.inf
    assert next(x["ligne"]["texte"] for x in lignes if x.get("table") == "megga_fil" and x["ligne"]["id"] == "f-refus") == "bonjour\x00fin"


@pytest.mark.parametrize("cible", MOTEURS)
def test_aller_et_retour_avec_ce_que_postgres_refuse(nouvelle, tmp_path, caplog, cible):
    """SQLite, la cible, puis SQLite : l'import assainit et compte (des tables et des nombres, jamais une valeur), les
    empreintes se font sur la forme assainie et ne montrent aucun écart."""
    a = nouvelle("sqlite")
    remplir(a)
    semer_ce_que_postgres_refuse(a)
    avant = stockage.empreintes(a)
    n = stockage.exporter(a, tmp_path / "aller.jsonl")
    b = cibler(nouvelle(cible))
    assainies: dict = {}
    with caplog.at_level("WARNING", logger="megga.stockage"):
        assert stockage.importer(tmp_path / "aller.jsonl", b, assainies=assainies) == n
    assert assainies == {"agno_sessions": 1, "megga_fil": 1}
    journal = " ".join(r.getMessage() for r in caplog.records)
    assert "agno_sessions 1" in journal and "megga_fil 1" in journal and "bonjour" not in journal and "coup" not in journal
    assert lire_ce_qui_etait_refuse(b) == (ASSAINIE, "bonjourfin")
    assert stockage.comparer(avant, stockage.empreintes(b)) == []
    stockage.exporter(b, tmp_path / "retour.jsonl")
    c = cibler(nouvelle("sqlite"))
    assainies = {}
    stockage.importer(tmp_path / "retour.jsonl", c, assainies=assainies)
    assert assainies == {} and lire_ce_qui_etait_refuse(c) == (ASSAINIE, "bonjourfin")
    assert stockage.comparer(avant, stockage.empreintes(c)) == []
    # Une vraie différence, elle, se voit toujours : la règle ne confond que ce que Postgres ne garde pas.
    with stockage.ecriture(stockage.moteur(c)) as x:
        x.execute(text("UPDATE megga_fil SET texte = 'bonjour fin' WHERE id = 'f-refus'"))
    assert stockage.comparer(avant, stockage.empreintes(c)) == ["megga_fil"]


@pytest.mark.parametrize("genre", MOTEURS)
def test_le_fil_ne_garde_ni_caractere_nul_ni_substitut_seul(nouvelle, genre):
    """Un texte venu d'un tiers est assaini à l'écriture, sur les deux moteurs."""
    url = nouvelle(genre)
    stockage.migrer(url)
    stockage.Fil(url).noter(P1, "recu", "texte", "bonjour\x00fin\ud83d")
    assert [m["texte"] for m in stockage.Fil(url).messages(P1)] == ["bonjourfin�"]


@PG
def test_un_export_sqlite_s_importe_dans_l_ordre_des_cles_etrangeres_de_postgres(nouvelle, tmp_path, monkeypatch):
    """Sous SQLite, Agno ne pose pas la clé étrangère de agno_component_configs vers agno_components : l'export sort les
    configurations avant leurs composants. L'import suit l'ordre de la cible, où cette clé existe."""
    from atelier.versions import Versions
    from noyau.config import Config
    from test_lot5 import conf_exemple

    sq = nouvelle("sqlite")
    stockage.migrer(sq)
    Versions(stockage.base_agno(sq)).creer(Config.model_validate(conf_exemple(id="exemple")), "megga")
    n = stockage.exporter(sq, tmp_path / "e.jsonl")
    lignes = (tmp_path / "e.jsonl").read_text(encoding="utf-8").splitlines()
    annoncees = json.loads(lignes[0])["tables"]
    assert annoncees.index("agno_component_configs") < annoncees.index("agno_components")  # le piège est bien là
    pg = nouvelle("postgres")
    assert stockage.importer(tmp_path / "e.jsonl", pg) == n
    assert stockage.comparer(stockage.empreintes(sq), stockage.empreintes(pg)) == []
    assert Versions(stockage.base_agno(pg)).historique("exemple") == Versions(stockage.base_agno(sq)).historique("exemple")
    # Un export au format 1 n'annonce pas l'ordre de ses tables : le même résultat.
    (tmp_path / "f1.jsonl").write_text("\n".join([json.dumps({"format": 1}), *lignes[1:-1]]) + "\n", encoding="utf-8")
    assert stockage.importer(tmp_path / "f1.jsonl", pg, ancien_format=True) == n
    assert stockage.comparer(stockage.empreintes(sq), stockage.empreintes(pg)) == []
    # La mémoire de l'attente est bornée : au-delà, un refus, et rien n'est changé.
    monkeypatch.setattr(stockage, "RETENUE_MAX", 10)
    with pytest.raises(ValueError, match="ordre des clés étrangères"):
        stockage.importer(tmp_path / "e.jsonl", pg)
    assert stockage.comparer(stockage.empreintes(sq), stockage.empreintes(pg)) == []


# Les mineurs de la relecture des phases 1 à 3 (docs/base-cloudflare/relecture-phases-1-3.md).

GRANDS = {"dix_seize": 1e16, "puissance": 2.0**60, "negatif": -1e17, "enorme": 1.7976931348623157e308, "limite": 2.0**53,
          "petit": 1e15, "fraction": 1.5e-07, "exact": 2**60, "voisin": 2**60 + 1, "liste": [1e16, {"n": 3e20}]}


def test_un_grand_reel_vaut_l_entier_de_son_ecriture_la_plus_courte():
    """Un réel d'au moins 1e16 s'écrit en puissance de dix : JSONB le garde en entier, celui de cette écriture, quand
    SQLite relit un réel. Les deux ont la même forme canonique ; deux entiers exacts différents restent distincts."""
    c = stockage._canon
    assert c(1e16) == 10**16 and isinstance(c(1e16), int) and c(-1e17) == -(10**17)
    assert c(2.0**60) == 1152921504606847000  # l'entier que JSONB garde, pas la valeur exacte du réel (…846976)
    assert c(2.0**53) == 2**53 and c(1e15) == 10**15 and c(1.5e-07) == 1.5e-07
    assert c(2**60) == 2**60 and c(2**60 + 1) == 2**60 + 1

    def ligne(v):
        return stockage._ligne_canon({"j": {"n": v}}, frozenset({"j"}))

    assert ligne(1e16) == ligne(10**16) and ligne(2.0**60) == ligne(1152921504606847000)
    assert ligne(2**60) != ligne(2**60 + 1) and ligne(2**60) != ligne(1152921504606847000)


@PG
def test_un_grand_reel_dans_un_json_passe_de_sqlite_a_postgres_et_retour_sans_ecart(nouvelle, tmp_path):
    """Une base SQLite exportée dans Postgres, puis de nouveau dans SQLite (l'installation chez le client reste sur
    Postgres). Un réel d'au moins 1e16 dans un JSON d'Agno y change de forme (un entier sous JSONB) : les empreintes n'y
    voient pas d'écart."""

    def semer(url):
        stockage.preparer(url)
        e = stockage.moteur(url)
        t = next(x for x in stockage._tables(e).sorted_tables if x.name == "agno_sessions")
        with stockage.ecriture(e) as c:
            c.execute(insert(t).values(session_id="s-grands", session_type="agent", created_at=1, session_data=GRANDS))

    def lue(url):
        e = stockage.moteur(url)
        t = next(x for x in stockage._tables(e).sorted_tables if x.name == "agno_sessions")
        with e.connect() as c:
            return c.execute(select(t.c.session_data).where(t.c.session_id == "s-grands")).scalar()

    a = nouvelle("sqlite")
    semer(a)
    avant = stockage.empreintes(a)
    stockage.exporter(a, tmp_path / "aller.jsonl")
    b = nouvelle("postgres")
    stockage.importer(tmp_path / "aller.jsonl", b)
    # Le piège est bien là : SQLite relit des réels, JSONB rend des entiers à partir de 1e16.
    assert isinstance(lue(a)["dix_seize"], float) and isinstance(lue(a)["puissance"], float)
    assert lue(b)["dix_seize"] == 10**16 and isinstance(lue(b)["dix_seize"], int) and lue(b)["puissance"] == 1152921504606847000
    assert isinstance(lue(b)["limite"], float) and lue(b)["exact"] == 2**60 and lue(b)["voisin"] == 2**60 + 1
    assert stockage.comparer(avant, stockage.empreintes(b)) == []
    stockage.exporter(b, tmp_path / "retour.jsonl")
    c = nouvelle("sqlite")
    stockage.importer(tmp_path / "retour.jsonl", c)
    assert stockage.comparer(avant, stockage.empreintes(c)) == []
    # Deux entiers exacts différents, eux, font toujours un écart.
    d = nouvelle("postgres")
    stockage.importer(tmp_path / "aller.jsonl", d)
    ed = stockage.moteur(d)
    with stockage.ecriture(ed) as x:
        x.execute(text("""UPDATE ai.agno_sessions SET session_data = jsonb_set(session_data, '{exact}', '1152921504606846977')"""))
    assert stockage.comparer(avant, stockage.empreintes(d)) == ["agno_sessions"]


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_json_de_la_forme_d_un_null_marque_n_a_pas_son_empreinte(nouvelle, genre):
    """Une colonne JSON qui vaut le dictionnaire {"$j": null} avait l'empreinte d'un null JSON : deux bases différentes,
    une seule empreinte."""
    empreintes = []
    for valeur in ({"$j": None}, JSON.NULL, {"$e": {"$j": None}}, {"a": {"$j": None}}, {"a": {"$e": {"$j": None}}}):
        url = nouvelle(genre)
        stockage.preparer(url)
        e = stockage.moteur(url)
        t = next(x for x in stockage._tables(e).sorted_tables if x.name == "agno_sessions")
        with stockage.ecriture(e) as c:
            c.execute(insert(t).values(session_id="s", session_type="agent", created_at=1, summary=valeur))
        empreintes.append(stockage.empreintes(url)["agno_sessions"]["sha256"])
    assert len(set(empreintes)) == len(empreintes)


# Des JSON d'Agno qui ont la forme des marques de l'export, et un qui s'en approche seulement.
COMME_DES_MARQUES = {"jnull": {"$t": "jnull", "v": None}, "date": {"$t": "date", "v": "pas une date"}, "octets": {"$t": "octets", "v": "AAAA"},
                     "decimal": {"$t": "decimal", "v": "1.5"}, "tel": {"$t": "tel", "v": {"$t": "jnull", "v": None}},
                     "inconnu": {"$t": "autre", "v": 1}, "ordinaire": {"$t": "date", "v": "2026-11-29", "en_plus": True}}


@pytest.mark.parametrize("source,cible", list(itertools.product(MOTEURS, MOTEURS)))
def test_un_json_de_la_forme_d_une_marque_de_l_export_passe_tel_quel(nouvelle, tmp_path, source, cible):
    """Une colonne JSON d'Agno qui vaut un dictionnaire de la forme de nos marques ({"$t": …, "v": …}) : l'import en
    faisait un null, une date ou des octets, ou était refusé. Elle fait l'aller et retour à l'identique ; les autres
    valeurs sortent de l'export comme avant."""
    def sessions(url):
        e = stockage.moteur(url)
        t = next(x for x in stockage._tables(e).sorted_tables if x.name == "agno_sessions")
        return e, t

    def lues(url):
        e, t = sessions(url)
        with e.connect() as c:
            return dict(c.execute(select(t.c.session_id, t.c.session_data)).all())

    a = nouvelle(source)
    stockage.preparer(a)
    e, t = sessions(a)
    with stockage.ecriture(e) as c:
        for nom, valeur in COMME_DES_MARQUES.items():
            c.execute(insert(t).values(session_id=nom, session_type="agent", created_at=1, session_data=valeur))
    n = stockage.exporter(a, tmp_path / "e.jsonl")
    sorties = {x["ligne"]["session_id"]: x["ligne"]["session_data"] for x in map(json.loads, _lignes(tmp_path / "e.jsonl"))
               if x.get("table") == "agno_sessions"}
    assert sorties["ordinaire"] == COMME_DES_MARQUES["ordinaire"] and sorties["inconnu"] == COMME_DES_MARQUES["inconnu"]
    b = nouvelle(cible)
    assert stockage.importer(tmp_path / "e.jsonl", b) == n
    assert lues(b) == lues(a) == COMME_DES_MARQUES
    assert stockage.comparer(stockage.empreintes(a), stockage.empreintes(b)) == []


def test_une_connexion_attend_le_verrou_des_son_premier_reglage(tmp_path):
    """busy_timeout est posé avant le passage en WAL : sur une base neuve qu'une autre connexion écrit, ce passage attend
    au lieu d'échouer (« database is locked »). La connexion s'ouvre ici sans le délai que le pilote pose de lui-même : les
    réglages ne comptent pas sur lui."""
    import sqlite3

    chemin = tmp_path / "neuve.db"
    tenue = threading.Event()

    def ecrire():
        c = sqlite3.connect(chemin, isolation_level=None)
        c.execute("CREATE TABLE autre (x)")
        c.execute("BEGIN EXCLUSIVE")
        tenue.set()
        time.sleep(0.5)  # une écriture en cours sur la base neuve, pas encore en WAL
        c.execute("COMMIT")
        c.close()

    fil = threading.Thread(target=ecrire)
    fil.start()
    assert tenue.wait(5)
    debut = time.monotonic()
    with stockage.moteur(f"sqlite:///{chemin}?timeout=0").connect() as c:
        assert c.execute(text("PRAGMA journal_mode")).scalar() == "wal" and c.execute(text("PRAGMA busy_timeout")).scalar() == 5000
    fil.join()
    assert time.monotonic() - debut >= 0.2  # elle a attendu la fin de l'autre écriture


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_export_au_format_1_ne_vide_pas_la_base_d_un_autre(nouvelle, tmp_path, genre):
    """Un export au format 1 ne dit pas son propriétaire : celui que donnait l'appelant était ignoré sans bruit, et la
    cible vidée même si elle en gardait un autre. La garde de la cible vaut pour tous les formats."""
    b = nouvelle(genre)
    remplir(b, atelier=False)
    stockage.poser_proprietaire(b, "megga-estates")
    stockage.preparer(b)
    avant = stockage.empreintes(b)
    lignes = [{"format": 1}, {"table": "megga_fil", "ligne": {"id": "a", "personne": P1, "quand": 1.5, "sens": "recu", "genre": "texte",
                                                             "texte": "ancien"}}]
    (tmp_path / "f1.jsonl").write_text("".join(json.dumps(l) + "\n" for l in lignes), encoding="utf-8")
    with pytest.raises(ValueError, match="autre propriétaire"):
        stockage.importer(tmp_path / "f1.jsonl", b, proprietaire="autre-client", ancien_format=True)
    assert stockage.comparer(avant, stockage.empreintes(b)) == []
    # Pour le propriétaire que garde la cible, le format 1 se recharge comme avant.
    assert stockage.importer(tmp_path / "f1.jsonl", b, proprietaire="megga-estates", ancien_format=True) == 1
    assert [m["texte"] for m in stockage.Fil(b).messages(P1)] == ["ancien"]
