"""Le seul point du noyau qui parle à la base.

Rien d'autre dans le code n'ouvre de connexion. Changer de base (Neon, Postgres
d'Exoscale, Postgres du client, puis SQLite chez Cloudflare) se fait ici.

  DATABASE_URL  postgresql://… (Postgres) ou sqlite:///chemin (essais, SQLite)

L'export et l'import d'un client entier servent au changement de zone, à
l'installation chez le client et à la future migration vers Cloudflare : toutes
les tables de la base, ligne à ligne, en JSON.
"""

from __future__ import annotations

import base64
import contextlib
import datetime as dt
import decimal
import gzip
import hashlib
import json
import logging
import math
import os
import re
import secrets
import shutil
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Iterator

from sqlalchemy import (JSON, REAL, TEXT, CheckConstraint, Column, Float, Index, Integer, MetaData, String, Table, Text, UniqueConstraint, and_,
                        create_engine, delete, event, func, insert, inspect, or_, select, text, update)
from sqlalchemy.engine import Engine
from sqlalchemy.exc import DBAPIError, IntegrityError, InvalidRequestError
from sqlalchemy.pool import NullPool

log = logging.getLogger("megga.stockage")

# Le format des exports. 2 (phase 2 de la base chez Cloudflare) : l'en-tête nomme les tables exportées, et une ligne de
# fin les compte ; l'import refuse un export tronqué. Le format 1 (sans fin) se relit encore.
FORMAT = 2
FORMATS_LUS = (1, 2)
# La version de nos tables (préfixe megga_). Chaque migration est additive : une image démarre
# aussi sur une base migrée par la version suivante (retour arrière), pas au-delà.
SCHEMA_VERSION = 4
# La longueur d'une personne : un numéro WhatsApp, ou « api:<logiciel>:<identifiant> » (noyau/api.py).
PERSONNE = 80
# La longueur du genre d'un message du fil : la même borne que celle du journal (megga_journal.genre).
GENRE_FIL = 30


def _elargir_personnes(c, schema) -> None:
    """Version 2 : la personne passe de 32 à 80 caractères (les conversations par API). SQLite ne borne pas
    la longueur ; sous Postgres, élargir garde les lignes et reste lisible par l'image précédente."""
    if c.dialect.name != "postgresql":
        return
    for table in ("megga_contacts", "megga_rappels", "megga_fil"):
        c.execute(text(f'ALTER TABLE IF EXISTS "{schema}"."{table}" ALTER COLUMN personne TYPE VARCHAR({PERSONNE})'))


# Les index des requêtes d'un tour (plan de la base chez Cloudflare, 5.8, mesurés en phase 2 : docs/base-cloudflare/phase-2.md),
# à la place de ceux que posait index=True : {table: (index neufs, colonnes des index remplacés)}. Les mêmes noms sur les
# deux moteurs ; le WHERE d'un index partiel s'écrit pareil sous SQLite et sous Postgres.
INDEX_DES_TOURS = {
    "megga_fil": (('CREATE INDEX IF NOT EXISTS ix_megga_fil_personne_quand ON {t} (personne, quand)',), ("personne", "quand")),
    "megga_rappels": (("CREATE INDEX IF NOT EXISTS ix_megga_rappels_attente ON {t} (quand) WHERE etat = 'attente'",), ("quand",)),
    "megga_journal": (('CREATE INDEX IF NOT EXISTS ix_megga_journal_quand_genre ON {t} (quand, genre)',), ("quand",)),
}


def _index_des_tours(c, schema) -> None:
    """Version 3 : les index de 5.8 dans une base qui a déjà ces tables ; les index d'une seule colonne qu'ils remplacent
    (ix_<table>_<colonne> sous SQLite, ix_ai_<table>_<colonne> sous Postgres) s'en vont. Rien ne change pour l'image
    précédente, qui ne lit pas les index. Sous SQLite, PRAGMA optimize ensuite."""
    existantes = set(inspect(c).get_table_names(schema=schema))
    for table, (creer, remplaces) in INDEX_DES_TOURS.items():
        if table not in existantes:
            continue
        nom = f'"{schema}"."{table}"' if schema else f'"{table}"'
        for ordre in creer:
            c.execute(text(ordre.format(t=nom)))
        for col in remplaces:
            ancien = f'"{schema}"."ix_{schema}_{table}_{col}"' if schema else f'"ix_{table}_{col}"'
            c.execute(text(f"DROP INDEX IF EXISTS {ancien}"))
    if c.dialect.name == "sqlite":
        c.exec_driver_sql("PRAGMA optimize")


def _elargir_genre_du_fil(c, schema) -> None:
    """Version 4 : le genre d'un message du fil passe de 12 à GENRE_FIL caractères (l'usage d'un envoi de soi-même,
    « reponse_visiteur », était refusé). Sous Postgres, élargir un VARCHAR ne réécrit pas la table. Sous SQLite, la garde
    de longueur est un CHECK, qui ne se change pas : la table est refaite dans la transaction de la migration, comme le
    dit SQLite (une table neuve, la copie, l'ancienne supprimée, la neuve renommée, ses index recréés). Une table déjà à
    la bonne borne n'est pas touchée. L'image précédente lit et écrit la table élargie comme avant, mais elle ne recharge
    pas l'export d'une base en version 4 qui porte un genre long : importer crée megga_fil à 12 et refuse la ligne. Un
    retour arrière par export se fait donc avec une image en version 4 au moins. Sous SQLite, PRAGMA optimize ensuite :
    la table refaite a perdu ses statistiques."""
    if "megga_fil" not in inspect(c).get_table_names(schema=schema):
        return
    if c.dialect.name == "postgresql":
        col = next(x for x in inspect(c).get_columns("megga_fil", schema=schema) if x["name"] == "genre")
        if (getattr(col["type"], "length", None) or GENRE_FIL) < GENRE_FIL:
            c.execute(text(f'ALTER TABLE "{schema}"."megga_fil" ALTER COLUMN genre TYPE VARCHAR({GENRE_FIL})'))
        return
    ddl = c.exec_driver_sql("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'megga_fil'").scalar() or ""
    borne = re.search(r'length\("genre"\)\s*<=\s*(\d+)', ddl)
    if borne is None or int(borne.group(1)) >= GENRE_FIL:
        return  # sans garde (une table d'avant STRICT), rien ne refuse un genre long
    colonnes = _colonnes_fil()
    anciennes = {x["name"] for x in inspect(c).get_columns("megga_fil")}
    if anciennes - {x.name for x in colonnes}:
        raise RuntimeError(f"megga_fil : colonnes inconnues {sorted(anciennes - {x.name for x in colonnes})}, rien n'est changé")
    index = [s for (s,) in c.exec_driver_sql("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'megga_fil' "
                                             "AND sql IS NOT NULL")]
    Table("megga_fil_neuve", MetaData(), *colonnes, *_gardes_sqlite("megga_fil", colonnes), sqlite_strict=True).create(c)
    noms = ", ".join(f'"{x.name}"' for x in colonnes if x.name in anciennes)
    c.exec_driver_sql(f'INSERT INTO "megga_fil_neuve" ({noms}) SELECT {noms} FROM "megga_fil"')
    c.exec_driver_sql('DROP TABLE "megga_fil"')
    c.exec_driver_sql('ALTER TABLE "megga_fil_neuve" RENAME TO "megga_fil"')
    for ordre in index:
        c.exec_driver_sql(ordre)
    c.exec_driver_sql("PRAGMA optimize")


# Les étapes de migration, de la version n-1 à n : {n: fonction(connexion, schéma)}. Une étape travaille sur la connexion
# qu'on lui donne, jamais sur une autre (elle attendrait la transaction de la migration).
ETAPES: dict = {2: _elargir_personnes, 3: _index_des_tours, 4: _elargir_genre_du_fil}
# Le schéma Postgres des tables d'Agno (SQLite n'a pas de schéma).
SCHEMA = "ai"  # celui d'Agno par défaut, qu'il emploie dans tous les cas


# Un seul moteur (et une seule réserve de connexions) par base, partagé par tout le noyau :
# les bases des clients partagent le calcul de Neon et son nombre de connexions.
_MOTEURS: dict[str, Engine] = {}
_VERROU = threading.Lock()

# Les réglages de SQLite, posés sur chaque connexion dès la création du moteur (plan de la base chez Cloudflare,
# docs/base-cloudflare/README.md, section 5.5). Avant, Agno posait les clés étrangères et le WAL à la création de sa
# base seulement : les connexions ouvertes avant (stockage.migrer) n'avaient pas les clés étrangères.
# busy_timeout en premier : le passage en WAL d'une base neuve demande un verrou, et sans délai déjà posé une connexion
# qui arrive pendant l'écriture d'une autre échoue tout de suite (« database is locked »). Le pilote en pose un de
# lui-même à l'ouverture (5 s) ; les réglages ne comptent pas sur lui.
REGLAGES_SQLITE = ("PRAGMA busy_timeout=5000", "PRAGMA journal_mode=WAL", "PRAGMA synchronous=NORMAL",
                   "PRAGMA foreign_keys=ON", "PRAGMA secure_delete=ON")


def _regler_sqlite(e: Engine) -> None:
    # Sous Litestream (MEGGA_RECOPIE=1), lui seul mène les points de contrôle du WAL. Sans lui (essais, poste), SQLite
    # garde les siens : sinon le WAL grandirait sans fin.
    sous_litestream = os.environ.get("MEGGA_RECOPIE") == "1"

    @event.listens_for(e, "connect")
    def _reglages(connexion, _):
        c = connexion.cursor()
        try:
            for r in REGLAGES_SQLITE:
                c.execute(r)
            if sous_litestream:
                c.execute("PRAGMA wal_autocheckpoint=0")
        finally:
            c.close()


def moteur(url: str) -> Engine:
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    if not (url.startswith("postgresql+psycopg://") or url.startswith("sqlite:///")):
        raise ValueError("DATABASE_URL : Postgres ou SQLite seulement")
    with _VERROU:
        if url not in _MOTEURS:
            # hide_parameters : une erreur de la base ne cite jamais ses paramètres (des numéros, du texte de conversation).
            # Une session en lecture seule (les outils de mesure du banc) n'a jamais de pool : SQLAlchemy remet read_only à
            # False sur une connexion rendue au pool après un instantané en lecture seule (postgresql_readonly), et la
            # transaction suivante, « BEGIN READ WRITE », passerait outre l'option de la session (trouvé par l'essai de la
            # phase 4).
            seule = {"poolclass": NullPool} if "default_transaction_read_only" in url else {}
            e = create_engine(url, pool_pre_ping=True, hide_parameters=True, **seule)
            if e.dialect.name == "sqlite":
                _regler_sqlite(e)
            _MOTEURS[url] = e
        return _MOTEURS[url]


def message(e: BaseException, longueur: int = 200) -> str:
    """Le texte d'une erreur pour un journal. Une erreur de la base ne dit que son type et sa contrainte : son texte cite
    des valeurs (le DETAIL de Postgres, « Key (personne)=(+41...) already exists »), que hide_parameters ne couvre pas."""
    return genre(e) if isinstance(e, DBAPIError) else str(e)[:longueur]


def genre(e: BaseException) -> str:
    """Le type d'une erreur, jamais son texte ; celui du pilote et la contrainte pour une erreur de la base."""
    if not isinstance(e, DBAPIError):
        return type(e).__name__
    orig = getattr(e, "orig", None)
    contrainte = getattr(getattr(orig, "diag", None), "constraint_name", None)
    return f"{type(e).__name__} ({type(orig).__name__}{', ' + contrainte if contrainte else ''})"


# Les attentes du verrou d'écriture de SQLite, en secondes, quand un banc ou un essai les relève (une liste) ; None sinon.
ATTENTES: list[float] | None = None
# Le relevé du jour des attentes du verrou (phase 3, R24) : leur nombre, la plus longue et celles au-delà d'ATTENTE_LENTE,
# par jour UTC. Lu par le relevé chiffré (noyau/base_locale.py) ; des nombres seulement.
VERROU: dict = {"jour": "", "n": 0, "max_s": 0.0, "lentes": 0, "derniere": None}


def _noter_attente(attente: float) -> None:
    jour = time.strftime("%Y-%m-%d", time.gmtime())
    v = VERROU
    if v["jour"] != jour:
        v.update(jour=jour, n=0, max_s=0.0, lentes=0, derniere=None)
    v["n"] += 1
    v["max_s"] = max(v["max_s"], attente)
    if attente >= ATTENTE_LENTE:
        v["lentes"] += 1
        v["derniere"] = time.time()  # l'heure de la dernière attente lente (secondes UTC), pour lever l'alerte ensuite
# Au-delà, une attente du verrou se dit dans le journal (sans contenu) : un tour attend, et la boucle avec lui si
# l'appel est synchrone (ADR-009).
ATTENTE_LENTE = 1.0


@contextlib.contextmanager
def ecriture(e: Engine, verrou: str | None = None, *autres: str) -> Iterator:
    """Une transaction d'écriture (ADR-009).

    Sous SQLite, elle prend le verrou d'écriture dès son début (BEGIN IMMEDIATE, la recette de SQLAlchemy pour pysqlite) :
    ce qu'elle lit et ce qu'elle écrit viennent de la même base, sans écriture d'un autre entre les deux. Sans lui, pysqlite
    n'ouvre la transaction qu'à la première écriture : une lecture faite avant échappe à la transaction (une mise à jour
    perdue). L'attente du verrou est bornée par busy_timeout.

    Sous Postgres, une transaction ordinaire (READ COMMITTED) ; `verrou` y prend un verrou consultatif de transaction sur
    ce nom, pour sérialiser les écritures d'une même chose (une facture, par exemple) que rien d'autre ne garde ; `autres` :
    d'autres noms, pris ensuite dans cet ordre. Sous SQLite, le verrou de la base suffit.
    """
    with e.begin() as c:
        if e.dialect.name == "sqlite":
            debut = time.perf_counter()
            c.exec_driver_sql("BEGIN IMMEDIATE")
            attente = time.perf_counter() - debut
            if ATTENTES is not None:
                ATTENTES.append(attente)
            _noter_attente(attente)
            if attente >= ATTENTE_LENTE:
                log.warning("verrou d'écriture attendu %.2f s", attente)
        else:
            for v in filter(None, (verrou, *autres)):
                c.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:v, 0))"), {"v": v})
        yield c


# Les tables déjà créées (et complétées) par ce processus : une seule fois chacune, pas à chaque objet.
_PRETES: set[tuple[str, str]] = set()


def _litteral(v) -> str:
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def _completer(e: Engine, t: Table) -> None:
    """Les colonnes déclarées qui manquent à une table déjà là (create_all ne touche pas une table existante) : ajoutées,
    avec leur valeur par défaut. Une colonne ajoutée à une de nos tables ne casse plus une base créée avant elle
    (relecture du 16.11.2026)."""
    from sqlalchemy import inspect

    existantes = {c["name"] for c in inspect(e).get_columns(t.name, schema=t.schema)}
    manquantes = [c for c in t.columns if c.name not in existantes]
    if not manquantes:
        return
    pg = e.dialect.name == "postgresql"
    nom = f'"{SCHEMA}"."{t.name}"' if pg else f'"{t.name}"'
    with e.begin() as c:
        for col in manquantes:
            if col.primary_key:
                raise RuntimeError(f"{t.name}.{col.name} : une clé ne s'ajoute pas à une table existante")
            defaut = col.default.arg if col.default is not None and not callable(col.default.arg) else None
            sql = f'ALTER TABLE {nom} ADD COLUMN {"IF NOT EXISTS " if pg else ""}"{col.name}" {col.type.compile(e.dialect)}'
            if defaut is not None:
                sql += f" DEFAULT {_litteral(defaut)}" + ("" if col.nullable else " NOT NULL")
            c.execute(text(sql))


def _gardes_sqlite(nom: str, colonnes: tuple) -> list:
    """Ce que SQLite ne vérifie pas de lui-même et que Postgres vérifie (plan, 5.8) : la longueur d'un texte borné
    (VARCHAR(n)) et un JSON valide (colonnes marquées info={"json": True}). Des CHECK posés sous SQLite seulement ; et
    les types de la table stricte (STRICT n'admet que INTEGER, REAL, TEXT, BLOB, ANY), sans rien changer sous Postgres."""
    gardes = []
    for col in colonnes:
        if not isinstance(col, Column):
            continue
        if isinstance(col.type, String) and not isinstance(col.type, Text) and col.type.length:
            gardes.append(CheckConstraint(f'length("{col.name}") <= {col.type.length}', name=f"ck_{nom}_{col.name}_longueur")
                          .ddl_if(dialect="sqlite"))
            col.type = col.type.with_variant(TEXT(), "sqlite")
        elif isinstance(col.type, Float):
            col.type = col.type.with_variant(REAL(), "sqlite")
        if col.info.get("json"):
            gardes.append(CheckConstraint(f'json_valid("{col.name}")', name=f"ck_{nom}_{col.name}_json").ddl_if(dialect="sqlite"))
    return gardes


def _table(url: str, nom: str, *colonnes: Column, **options) -> tuple[Engine, Table]:
    """Une de nos tables (préfixe megga_), créée au besoin, dans le schéma d'Agno sous Postgres, et complétée des
    colonnes qui lui manquent. Sous SQLite, une table stricte (STRICT), avec les gardes de _gardes_sqlite. `options` :
    celles de la table (sqlite_autoincrement=True : une clé effacée n'est jamais redonnée, comme une séquence de Postgres)."""
    e = moteur(url)
    pg = e.dialect.name == "postgresql"
    meta = MetaData(schema=SCHEMA if pg else None)
    t = Table(nom, meta, *colonnes, *_gardes_sqlite(nom, colonnes), sqlite_strict=True, **options)
    cle = (e.url.render_as_string(hide_password=True), nom)
    if cle not in _PRETES:
        if pg:
            with e.begin() as c:
                c.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{SCHEMA}"'))
        try:
            meta.create_all(e)
        except DBAPIError:
            # Un autre démarrage l'a créée entre la vérification et la création (« already exists ») : la vérification de
            # create_all la voit maintenant. Une autre erreur retombe ici une seconde fois.
            meta.create_all(e)
        _completer(e, t)
        _PRETES.add(cle)
    return e, t


def base_agno(url: str):
    """La base d'Agno (sessions, mémoire, traces) sur ce moteur."""
    e = moteur(url)
    if e.dialect.name == "sqlite":
        from agno.db.sqlite import SqliteDb

        return SqliteDb(db_engine=e)
    from agno.db.postgres import PostgresDb

    return PostgresDb(db_engine=e)


def oublier_en_memoire(url: str, personne: str, base=None) -> None:
    """Après l'effacement d'une personne : ce que ce processus garde de ses lignes. Les requêtes déjà préparées portent les valeurs
    de leur premier emploi ; la base d'Agno (`base`), les tours qu'elle a relus, par session (« <personne> » ou « <personne>:<heure> »)."""
    if base is not None:
        relus = base._run_object_cache
        for session in list(relus._per_session):
            if session == personne or session.startswith(f"{personne}:"):
                relus.drop_session(session)
    while True:
        try:
            return moteur(url).clear_compiled_cache()
        except RuntimeError:  # un autre fil y ajoute une requête
            continue


# Les marques de l'export, pour ce que le JSON n'écrit pas : {"$t": genre, "v": valeur}. Un JSON de la base qui a lui-même
# cette forme (une colonne JSON d'Agno) sort enveloppé dans la marque « tel », et l'import le rend tel quel : sans elle,
# il devenait un null, une date ou des octets, ou faisait refuser l'import. Les autres valeurs sortent comme avant.
_GENRES = frozenset({"jnull", "date", "decimal", "octets", "tel"})


def _en_json(v: Any) -> Any:
    if v is JSON_NUL:
        return {"$t": "jnull", "v": None}
    if isinstance(v, (dt.datetime, dt.date, dt.time)):
        return {"$t": "date", "v": v.isoformat()}
    if isinstance(v, decimal.Decimal):
        return {"$t": "decimal", "v": str(v)}
    if isinstance(v, uuid.UUID):
        return str(v)
    if isinstance(v, (bytes, bytearray, memoryview)):
        return {"$t": "octets", "v": base64.b64encode(bytes(v)).decode()}
    if isinstance(v, dict) and set(v) == {"$t", "v"} and isinstance(v["$t"], str) and v["$t"] in _GENRES:
        return {"$t": "tel", "v": v}
    return v


def _depuis_json(v: Any) -> Any:
    if isinstance(v, dict) and set(v) == {"$t", "v"}:
        if v["$t"] == "tel":
            return v["v"]
        if v["$t"] == "date":
            return dt.datetime.fromisoformat(v["v"])
        if v["$t"] == "decimal":
            return decimal.Decimal(v["v"])
        if v["$t"] == "octets":
            return base64.b64decode(v["v"])
        if v["$t"] == "jnull":
            return JSON.NULL
    return v


# Un null JSON (la valeur JSON « null ») dans une colonne JSON ou JSONB, qu'un NULL SQL ne doit pas remplacer : à la lecture,
# les deux rendent None. L'export et les empreintes les distinguent (col IS NULL), l'import les remet tels quels.
JSON_NUL = object()

# Ce que Postgres ne peut pas garder et que SQLite accepte (relecture des phases 1 à 3, I7) : le caractère NUL dans un
# texte ou dans un JSON, un substitut Unicode seul (une moitié de paire, qui ne s'écrit pas en UTF-8), NaN et l'infini
# dans un JSON. Une seule règle, la même sur les deux moteurs (assainir) : le NUL est retiré (ce qu'Agno fait déjà sous
# Postgres), un substitut seul devient U+FFFD, NaN et l'infini dans un JSON deviennent null. L'export, lui, reste fidèle.
# L'import applique la règle et compte ; les empreintes se font sur
# cette forme : un aller et retour fidèle ne montre pas d'écart. Le compromis : deux valeurs qui ne diffèrent que par
# ces caractères ont la même empreinte. Une clé primaire qui en porte un peut changer de valeur ou de rang à l'import :
# l'écart est alors signalé (une clé en double, une empreinte différente), jamais caché.
_SUBSTITUT = re.compile("[\ud800-\udfff]")
_A_ASSAINIR = re.compile("[\x00\ud800-\udfff]")


def assainir(v: Any, dans_json: bool = False) -> tuple[Any, bool]:
    """La valeur sous la forme que les deux moteurs gardent, et si elle a changé. Un texte : sans NUL, un substitut seul
    en U+FFFD. Dans un JSON (`dans_json`), ses textes et ses clés de même, et un réel non fini en null. Le reste, et un
    réel d'une colonne de nombres, tels quels."""
    if isinstance(v, str):
        if not _A_ASSAINIR.search(v):
            return v, False
        return _SUBSTITUT.sub("\ufffd", v.replace("\x00", "")), True
    if not dans_json:
        return v, False
    if isinstance(v, float):
        return (v, False) if math.isfinite(v) else (None, True)
    if isinstance(v, dict):
        paires = [(assainir(k, True) if isinstance(k, str) else (k, False), assainir(x, True)) for k, x in v.items()]
        if not any(ck or cx for (_, ck), (_, cx) in paires):
            return v, False
        return {k: x for (k, _), (x, _) in paires}, True
    if isinstance(v, (list, tuple)):
        elements = [assainir(x, True) for x in v]
        if not any(c for _, c in elements):
            return v, False
        return [x for x, _ in elements], True
    return v, False


def assainir_ligne(ligne: dict, json_cols: frozenset, nul: Any = JSON_NUL) -> tuple[dict, int]:
    """Une ligne assainie, et le nombre de ses valeurs changées. Un réel non fini seul dans une colonne JSON devient le
    null JSON (`nul` : JSON_NUL pour une ligne lue, JSON.NULL pour une ligne à écrire), pas un NULL SQL."""
    sortie, n = {}, 0
    for k, v in ligne.items():
        x, change = assainir(v, k in json_cols)
        if change:
            n += 1
            if x is None:
                x = nul
        sortie[k] = x
    return (sortie, n) if n else (ligne, 0)


def _ecrivable(texte: str) -> str:
    """Une ligne d'export qui s'écrit en UTF-8 : un substitut seul (dans un JSON écrit par Agno sous SQLite) passe en
    échappement JSON (\\udxxx), que l'import relit tel quel. Le reste est déjà du JSON valide."""
    return _SUBSTITUT.sub(lambda m: f"\\u{ord(m.group()):04x}", texte) if _SUBSTITUT.search(texte) else texte


# Les tables d'un propriétaire, et elles seules, s'exportent, s'importent et se comptent (plan, 5.5) : les nôtres (megga_)
# et celles d'Agno (agno_). Jamais celles de Litestream (_litestream_seq, _litestream_lock), ni aucune autre.
PREFIXES = ("megga_", "agno_")


def portable(nom: str) -> bool:
    return nom.startswith(PREFIXES)


def _tables(e: Engine, c=None) -> MetaData:
    """Les tables portables de la base : dans le schéma SCHEMA sous Postgres, toute la base sous SQLite."""
    meta = MetaData(schema=SCHEMA if e.dialect.name == "postgresql" else None)
    meta.reflect(bind=c if c is not None else e, only=lambda nom, _: portable(nom))
    return meta


def _ignorees(e: Engine, c) -> list[str]:
    """Les tables de la base hors de la liste : laissées, nommées (jamais leur contenu)."""
    return sorted(n for n in inspect(c).get_table_names(schema=SCHEMA if e.dialect.name == "postgresql" else None) if not portable(n))


def _colonnes_json(table: Table) -> list[Column]:
    return [col for col in table.columns if isinstance(col.type, JSON)]


def _lire(c, table: Table, ordre=None) -> Iterator[dict]:
    """Les lignes d'une table, par paquets ; un null JSON rendu JSON_NUL, un NULL SQL None."""
    json_cols = _colonnes_json(table)
    q = select(table, *[col.is_(None).label(f"__nul_{col.name}") for col in json_cols])
    if ordre is not None:
        q = q.order_by(*ordre)
    for ligne in c.execute(q.execution_options(yield_per=1000)).mappings():
        l = {col.name: ligne[col.name] for col in table.columns}
        for col in json_cols:
            if l[col.name] is None and not ligne[f"__nul_{col.name}"]:
                l[col.name] = JSON_NUL
        yield l


def _base_sqlite(e: Engine) -> Path | None:
    """Le fichier d'une base SQLite, qui doit exister : une adresse mal tapée créerait une base vide (et son export,
    vide, effacerait la cible de l'import). None pour une base en mémoire."""
    base = e.url.database
    if not base or base == ":memory:":
        return None
    chemin = Path(base).resolve()
    if not chemin.is_file():
        raise FileNotFoundError(f"base SQLite absente : {chemin.name}")
    return chemin


def _effacer_copie(copie: Path) -> None:
    for f in (copie, *(copie.with_name(copie.name + s) for s in ("-wal", "-shm", "-journal"))):
        f.unlink(missing_ok=True)


# Le nom des copies d'export, à côté de la base : l'amorce efface celles qu'un export interrompu aurait laissées.
COPIE_EXPORT = ".{base}.export-"


@contextlib.contextmanager
def _instantane(e: Engine) -> Iterator:
    """Une lecture de toute la base à un seul instant, même si l'agent écrit pendant ce temps : (connexion, tables).

    Sous Postgres, une transaction REPEATABLE READ en lecture seule. Sous SQLite, une copie prise par VACUUM INTO, à côté
    de la base (lisible du seul processus, effacée à la fin) : la copie est rapide et ne retient le WAL que pendant elle ;
    la lecture, longue, se fait sur la copie (plan, 5.5). Elle demande la place de la base sur le disque : sans elle (plus
    une marge), l'export est refusé avant de rien copier, pour ne jamais remplir le disque des écritures du service.
    """
    if e.dialect.name == "postgresql":
        with e.connect().execution_options(isolation_level="REPEATABLE READ", postgresql_readonly=True) as c, c.begin():
            yield c, _tables(e, c), _ignorees(e, c)
        return
    chemin = _base_sqlite(e)
    dossier = chemin.parent if chemin else Path(tempfile.gettempdir())
    if chemin:
        taille = sum(f.stat().st_size for f in (chemin, chemin.with_name(chemin.name + "-wal")) if f.exists())
        if shutil.disk_usage(dossier).free < taille * 1.2 + 64 * 2**20:
            raise OSError(f"place insuffisante pour la copie de l'export ({taille // 2**20} Mio)")
    copie = dossier / (COPIE_EXPORT.format(base=chemin.name if chemin else "memoire") + secrets.token_hex(6))
    os.close(os.open(copie, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600))  # VACUUM INTO accepte un fichier vide
    lecteur = None
    try:
        brute = e.raw_connection()
        try:
            brute.driver_connection.execute("VACUUM INTO ?", (str(copie),))
        finally:
            brute.close()
        lecteur = create_engine(f"sqlite:///{copie}", poolclass=NullPool, hide_parameters=True)
        with lecteur.connect() as c:
            yield c, _tables(lecteur, c), _ignorees(lecteur, c)
    finally:
        if lecteur is not None:
            lecteur.dispose()
        _effacer_copie(copie)


def _ouvrir(fichier: str | Path, mode: str, gz: bool):
    return gzip.open(fichier, mode + "t", encoding="utf-8") if gz else open(fichier, mode, encoding="utf-8")


# Le propriétaire de la base (l'identifiant du client), gardé dans la base même (megga_reglages) au premier démarrage du
# noyau : l'export le lit dans la base, l'import le compare à celui de la cible. Une étiquette donnée par l'appelant ne
# suffit pas : elle ne dit rien de la base qu'une adresse mal tapée désigne.
CLE_PROPRIETAIRE = "proprietaire"
# Les tables et lignes qui ne sont pas des données : une base démarrée sans rien d'autre est une base vide.
TABLES_DE_VERSION = ("megga_schema", "agno_schema_versions")


def _proprietaire_lu(c, meta: MetaData) -> str | None:
    t = next((x for x in meta.sorted_tables if x.name == "megga_reglages"), None)
    if t is None:
        return None
    v = c.execute(select(t.c.valeur).where(t.c.cle == CLE_PROPRIETAIRE)).scalar()
    try:
        lu = json.loads(v) if v else None
    except ValueError:
        return None
    return lu if isinstance(lu, str) else None


def proprietaire(url: str) -> str | None:
    """Le propriétaire gardé dans la base, ou None (une base d'avant, ou de l'atelier)."""
    lu = Reglages(url).lire(CLE_PROPRIETAIRE)
    return lu if isinstance(lu, str) else None


def poser_proprietaire(url: str, ident: str) -> str | None:
    """Au démarrage du noyau : garde le propriétaire dans la base s'il n'y est pas encore ; rend celui qui y est."""
    r = Reglages(url)
    r.changer(CLE_PROPRIETAIRE, None, ident)
    lu = r.lire(CLE_PROPRIETAIRE)
    return lu if isinstance(lu, str) else None


def _lignes_de_donnees(c, meta: MetaData) -> int:
    """Les lignes de la base, sans celles des versions (TABLES_DE_VERSION) ni la ligne du propriétaire."""
    n = 0
    for t in meta.sorted_tables:
        if t.name in TABLES_DE_VERSION:
            continue
        q = select(func.count()).select_from(t)
        if t.name == "megga_reglages":
            q = q.where(t.c.cle != CLE_PROPRIETAIRE)
        n += c.execute(q).scalar() or 0
    return n


def _cle_unique(table: Table) -> Column | None:
    """La clé auto-incrémentée d'une table : une seule colonne entière."""
    cle = list(table.primary_key.columns)
    return cle[0] if len(cle) == 1 and isinstance(cle[0].type, Integer) else None


def _sequences(e: Engine, c, meta: MetaData) -> dict[str, int]:
    """Pour chaque table à clé auto-incrémentée, la prochaine clé que la base donnerait : celle de la séquence sous
    Postgres, celle de sqlite_sequence (AUTOINCREMENT) sous SQLite. Une clé effacée n'est ainsi jamais redonnée, même
    après un passage d'un moteur à l'autre."""
    sortie = {}
    for t in meta.sorted_tables:
        col = _cle_unique(t)
        if col is None:
            continue
        if e.dialect.name == "postgresql":
            nom = f'"{t.schema}"."{t.name}"'
            seq = c.execute(text("SELECT pg_get_serial_sequence(:t, :c)"), {"t": nom, "c": col.name}).scalar()
            if seq:
                dernier, appele = c.execute(text(f"SELECT last_value, is_called FROM {seq}")).one()
                sortie[t.name] = int(dernier) + 1 if appele else int(dernier)
        elif inspect(c).has_table("sqlite_sequence"):
            n = c.execute(text("SELECT seq FROM sqlite_sequence WHERE name = :t"), {"t": t.name}).scalar()
            if n is not None:
                sortie[t.name] = int(n) + 1
    return sortie


def exporter(url: str, fichier: str | Path, gz: bool | None = None, retouche=None, proprietaire: str | None = None) -> int:
    """Les lignes des tables portables de la base, lues à un seul instant (_instantane), dans un fichier JSON Lines
    (compressé si `gz`, ou si le nom finit par .gz) ; rend leur nombre.

    Format 2 : un en-tête (le format, le moteur, le propriétaire s'il est donné, les tables exportées, celles laissées, les
    prochaines clés des tables à clé auto-incrémentée), une ligne par ligne de table ({"table", "ligne"}), les tables dans
    l'ordre de leurs clés étrangères, puis une ligne de fin qui compte les lignes de chaque table ({"fin", "lignes"}).
    `retouche(table, ligne)` change une ligne avant de l'écrire, ou rend None pour la laisser.

    Le propriétaire de l'en-tête est celui que la base garde (CLE_PROPRIETAIRE) ; à défaut (une base d'avant), celui que
    donne l'appelant. Une base qui en garde un autre que celui donné est refusée.
    """
    e = moteur(url)
    n = 0
    with _instantane(e) as (c, meta, ignorees):
        garde = _proprietaire_lu(c, meta)
        if proprietaire is not None and garde is not None and garde != proprietaire:
            raise ValueError("la base source appartient à un autre propriétaire que celui donné")
        proprietaire = garde or proprietaire
        # Un flux de texte déjà ouvert (la sauvegarde chiffrée, noyau/sauvegarde.py) s'écrit tel quel : rien en clair sur le disque.
        flux = contextlib.nullcontext(fichier) if hasattr(fichier, "write") else _ouvrir(fichier, "w", str(fichier).endswith(".gz") if gz is None else gz)
        with flux as f:
            n = _ecrire_export(f, e, c, meta, ignorees, proprietaire, retouche)
    if ignorees:
        log.info("export : tables hors de la liste laissées : %s", ", ".join(ignorees))
    return n


def _ecrire_export(f, e: Engine, c, meta: MetaData, ignorees: list[str], proprietaire: str | None, retouche) -> int:
    n = 0
    noms = [t.name for t in meta.sorted_tables]
    compte = dict.fromkeys(noms, 0)
    f.write(json.dumps({"format": FORMAT, "moteur": e.dialect.name, "proprietaire": proprietaire, "tables": noms,
                        "ignorees": ignorees, "sequences": _sequences(e if e.dialect.name == "postgresql" else c.engine, c, meta)},
                       ensure_ascii=False) + "\n")
    for table in meta.sorted_tables:
        # Par paquets : une grosse table ne se charge pas entière en mémoire (relecture du 16.11.2026, I20).
        for brute in _lire(c, table):
            l = brute if retouche is None else retouche(table.name, brute)
            if l is None:
                continue
            f.write(_ecrivable(json.dumps({"table": table.name, "ligne": {k: _en_json(v) for k, v in l.items()}}, ensure_ascii=False, default=str)) + "\n")
            compte[table.name] += 1
            n += 1
    f.write(json.dumps({"fin": compte, "lignes": n}) + "\n")
    return n


# Les empreintes des tables (plan, 6.2, étape 4) : identiques sur SQLite et sur Postgres pour les mêmes données.


# Les marques de _canon, pour ce qui n'est pas du JSON : un dictionnaire d'une seule clé, parmi celles-ci. Un dictionnaire
# de la base qui a cette forme est enveloppé ({"$e": …}) : une colonne JSON qui vaut {"$j": null} n'a pas l'empreinte
# d'un null JSON.
_MARQUES = frozenset({"$j", "$d", "$t", "$o", "$e"})


def _canon(v: Any, racine: bool = True) -> Any:
    """Une valeur sous une forme qui ne dépend pas du moteur : un booléen de colonne en 0 ou 1 (BOOLEAN sous Postgres,
    INTEGER sous SQLite), mais un booléen dans un JSON reste un booléen (true n'est pas 1) ; un nombre entier en entier
    (5.0 et 5 se valent) ; un JSON lu par le moteur (JSONB, JSON) parcouru pour ses nombres (l'ordre de ses clés se fixe à
    l'écriture) ; un null JSON marqué, distinct d'un NULL SQL ; une date en ISO ; des octets en hexadécimal. Le texte
    reste tel quel, en UTF-8 (la ligne est assainie avant : _ligne_canon)."""
    if v is JSON_NUL:
        return {"$j": None}
    if isinstance(v, bool):
        return int(v) if racine else v
    if isinstance(v, float):
        if not (math.isfinite(v) and v.is_integer()):
            return v
        # Un réel entier vaut l'entier de son écriture la plus courte : sa valeur exacte sous 2**53. À partir de 1e16, cette
        # écriture passe en puissance de dix (1e+16), et JSONB la garde en entier (2.0**60 y devient 1152921504606847000)
        # quand SQLite relit un réel : les deux ont la même empreinte. Un entier, lui, reste exact.
        return int(v) if abs(v) < 2**53 else int(decimal.Decimal(repr(v)))
    if isinstance(v, decimal.Decimal):
        if v == v.to_integral_value():
            return int(v)
        return _canon(float(v)) if decimal.Decimal(repr(float(v))) == v else {"$d": str(v)}
    if isinstance(v, dict):
        d = {str(k): _canon(x, False) for k, x in v.items()}
        return {"$e": d} if len(d) == 1 and next(iter(d)) in _MARQUES else d
    if isinstance(v, (list, tuple)):
        return [_canon(x, False) for x in v]
    if isinstance(v, (dt.datetime, dt.date, dt.time)):
        return {"$t": v.isoformat()}
    if isinstance(v, (bytes, bytearray, memoryview)):
        return {"$o": bytes(v).hex()}
    return v


def _ligne_canon(ligne: dict, json_cols: frozenset = frozenset()) -> bytes:
    """Une ligne en octets : ses colonnes non NULL, triées par nom. Une colonne NULL vaut une colonne absente : la colonne
    deleted_at qu'Agno 3.2 donne à agno_component_configs sous Postgres seulement ne change pas l'empreinte. Un null JSON,
    lui, compte (JSON_NUL). Dans une colonne JSON (`json_cols`), même un booléen seul reste un booléen. La ligne est
    d'abord assainie (assainir) : l'empreinte est celle de ce que les deux moteurs peuvent garder."""
    ligne, _ = assainir_ligne(ligne, json_cols)
    return json.dumps({k: _canon(v, k not in json_cols) for k, v in ligne.items() if v is not None}, sort_keys=True,
                      ensure_ascii=False, separators=(",", ":"), allow_nan=True).encode("utf-8") + b"\n"


def _cle_tri(valeurs: tuple) -> tuple:
    """La clé de tri d'une ligne, comparable d'une ligne à l'autre dans l'ordre du moteur : une date en ISO, des octets
    en hexadécimal (deux formes qui gardent l'ordre), un booléen en 0 ou 1, un nombre entier en entier."""
    sortie = []
    for v in valeurs:
        if v is None:
            raise ValueError("clé primaire NULL")
        if isinstance(v, (dt.datetime, dt.date, dt.time)):
            v = v.isoformat()
        elif isinstance(v, (bytes, bytearray, memoryview)):
            v = bytes(v).hex()
        else:
            v = _canon(v)
        sortie.append(v)
    return tuple(sortie)


def empreintes(url: str) -> dict[str, dict]:
    """Pour chaque table portable : {"lignes": nombre, "sha256": empreinte des lignes triées par clé primaire}, lues à un
    seul instant. Le tri se fait par l'ordre des points de code (COLLATE "C" sous Postgres, l'ordre binaire de SQLite), et
    se vérifie ligne à ligne : un ordre différent est une erreur, jamais une empreinte fausse. Aucun contenu ne sort."""
    e = moteur(url)
    pg = e.dialect.name == "postgresql"
    if not pg:
        _base_sqlite(e)  # une base absente n'est pas une base vide
    sortie: dict[str, dict] = {}
    options = {"isolation_level": "REPEATABLE READ", "postgresql_readonly": True} if pg else {}
    with e.connect().execution_options(**options) as c:
        if not pg:  # pysqlite n'ouvre pas de transaction pour une lecture : toutes les tables au même instant
            c.exec_driver_sql("BEGIN")
        for table in sorted(_tables(e, c).sorted_tables, key=lambda t: t.name):
            cle = list(table.primary_key.columns)
            if not cle:
                raise ValueError(f"{table.name} : sans clé primaire, pas d'empreinte")
            ordre = [col.collate("C") if pg and isinstance(col.type, String) else col for col in cle]
            h, n, avant = hashlib.sha256(), 0, None
            json_cols = frozenset(col.name for col in _colonnes_json(table))
            for ligne in _lire(c, table, ordre):
                k = _cle_tri(tuple(ligne[col.name] for col in cle))
                try:
                    if avant is not None and not avant < k:
                        raise ValueError(f"{table.name} : lignes mal triées par le moteur")
                except TypeError:
                    raise ValueError(f"{table.name} : clés de types mêlés") from None
                avant = k
                h.update(_ligne_canon(ligne, json_cols))
                n += 1
            sortie[table.name] = {"lignes": n, "sha256": h.hexdigest()}
        if not pg:
            c.rollback()
    return sortie


def comparer(a: dict, b: dict) -> list[str]:
    """Les tables dont les empreintes diffèrent ; une table absente vaut une table vide."""
    vide = {"lignes": 0, "sha256": hashlib.sha256().hexdigest()}
    return sorted(n for n in set(a) | set(b) if a.get(n, vide) != b.get(n, vide))


class BaseTropRecente(RuntimeError):
    pass


def _table_schema(url: str) -> tuple[Engine, Table]:
    """La version de nos tables (table megga_schema), une ligne."""
    return _table(url, "megga_schema", Column("cle", String(20), primary_key=True), Column("version", Integer, nullable=False))


def migree(url: str) -> bool:
    """La base a-t-elle déjà été migrée par un agent ? Le pilote attend ce moment avant d'y créer ses tables."""
    e, t = _table_schema(url)
    with e.connect() as c:
        return c.execute(select(t.c.version).where(t.c.cle == "megga")).scalar() is not None


# La version des tables d'avant les migrations (lot 6) : une base qui les a sans megga_schema en est là.
VERSION_DE_DEPART = 1
# Sous Postgres, le temps laissé à une étape de migration pour obtenir un verrou (le même que pour l'import).
VERROU_MIGRATION = "30s"


def migrer(url: str, version: int | None = None, etapes: dict | None = None, _relu: bool = False) -> int:
    """Joue au démarrage les migrations de nos tables qui manquent ; rend la version de la base.

    Refuse une base migrée au-delà de la version suivante : deux versions sont soutenues à la fois.
    `version` et `etapes` remplacent SCHEMA_VERSION et ETAPES (essais).
    Sous Postgres, une étape qui n'obtient pas un verrou en VERROU_MIGRATION fait échouer toute la migration : rien n'est
    changé (une seule transaction), le démarrage échoue, et elle se rejoue au démarrage suivant.
    """
    from sqlalchemy import inspect

    cible = SCHEMA_VERSION if version is None else version
    etapes = ETAPES if etapes is None else etapes
    e, t = _table_schema(url)
    schema = SCHEMA if e.dialect.name == "postgresql" else None
    try:
        # Une transaction sur les deux moteurs, verrou d'écriture pris dès le début sous SQLite (ecriture : sans lui,
        # pysqlite y jouerait le DDL hors de toute transaction) ; deux conteneurs qui démarrent ensemble ne migrent pas
        # deux fois (le verrou consultatif sous Postgres). Une étape ne travaille que sur la connexion qu'on lui donne :
        # une autre attendrait le verrou d'écriture jusqu'à busy_timeout, puis échouerait.
        with ecriture(e) as c:
            if e.dialect.name == "postgresql":
                c.execute(text("SELECT pg_advisory_xact_lock(4242)"))
            actuelle = c.execute(select(t.c.version).where(t.c.cle == "megga")).scalar()
            if actuelle is None:
                nos_tables = [n for n in inspect(c).get_table_names(schema=schema) if n.startswith("megga_") and n != "megga_schema"]
                # Une base neuve : nos tables seront créées à la version de l'image. Une base d'avant les
                # migrations : elle est à la version de départ, et ses étapes restent à jouer.
                actuelle = VERSION_DE_DEPART if nos_tables else cible
                c.execute(insert(t).values(cle="megga", version=actuelle))
            actuelle = int(actuelle)
            if actuelle > cible + 1:
                raise BaseTropRecente(f"base à la version {actuelle}, image à la {cible} : trop ancienne pour cette base")
            if cible > actuelle and e.dialect.name == "postgresql":
                # Une étape demande des verrous exclusifs sur des tables en service (DROP INDEX, ALTER TABLE) : derrière
                # une lecture longue elle attendrait, et toutes les requêtes de la table derrière elle. Posé après le
                # verrou consultatif : un démarrage attend sans limite la migration qu'un autre mène.
                c.execute(text(f"SET LOCAL lock_timeout = '{VERROU_MIGRATION}'"))
            for n in range(actuelle + 1, cible + 1):
                etapes[n](c, schema)
            if cible > actuelle:
                c.execute(update(t).where(t.c.cle == "megga").values(version=cible))
            return max(actuelle, cible)
    except IntegrityError:
        # Deux démarrages simultanés sur une base neuve : l'autre a écrit la version entre-temps ; on relit, une fois.
        if _relu:
            raise
        return migrer(url, version, etapes, _relu=True)
    except DBAPIError as err:
        if getattr(getattr(err, "orig", None), "sqlstate", None) != "55P03":  # lock_not_available : le délai du verrou
            raise
        raise RuntimeError(f"migration des tables : un verrou n'a pas été obtenu en {VERROU_MIGRATION} ; rien n'est changé, "
                           "elle se rejoue au démarrage suivant") from None


def preparer(url: str) -> None:
    """Crée dans une base neuve toutes les tables : celles d'Agno et les nôtres."""
    base = base_agno(url)
    creer = getattr(base, "_create_all_tables", None)  # Agno ne crée ses tables qu'au premier usage
    if creer:
        creer()
    # Les traces d'Agno (noyau/traces.py) ne sont pas dans _create_all_tables : sans elles, la copie ou la restauration
    # d'une base qui en a refuse l'import (« table absente de la base cible : agno_traces »). Les traces d'abord : les
    # spans y renvoient par une clé étrangère.
    lire_table = getattr(base, "_get_table", None)
    if lire_table:
        for genre in ("traces", "spans"):
            lire_table(table_type=genre, create_table_if_not_found=True)
    # Toutes nos tables, celles du pack immobilier (lot 7) comprises : sans elles, l'import d'une base qui les a échoue
    # (relecture du 16.11.2026, I14). Un essai vérifie qu'aucune n'est oubliée (tests/test_noyau.py).
    for table in TABLES:
        table(url)
    _table_schema(url)


# Les tables d'un autre propriétaire que les clients, que preparer ne connaît pas : l'atelier (phase 5 de la base chez
# Cloudflare ; plan, 6.4). Elles naissent de leur propre code (leurs gardes, leurs index, leurs clés), jamais d'une copie
# de l'export. L'import les crée quand l'export les nomme : la copie depuis Neon, le retour arrière, la restauration d'un
# export. Un essai vérifie qu'aucune table de l'atelier n'est oubliée ici (tests/test_atelier_base.py).
TABLES_D_AILLEURS = {nom: "atelier.tables" for nom in (
    "megga_abonnements", "megga_recharges", "megga_alertes_etats", "megga_parrainage_codes", "megga_parrainages",
    "megga_stripe_evenements", "megga_entreprises_fiches", "megga_entreprises_logos", "megga_factures",
    "megga_demandes_forfait")}


def preparer_d_ailleurs(url: str, noms) -> list[str]:
    """Les tables d'un autre propriétaire nommées par un export, créées par le module qui les tient (son preparer(url)) ;
    rend les modules appelés. Un nom inconnu ici ne crée rien : l'import le refusera (« table absente »)."""
    import importlib

    modules = sorted({TABLES_D_AILLEURS[n] for n in noms if isinstance(n, str) and n in TABLES_D_AILLEURS})
    for m in modules:
        importlib.import_module(m).preparer(url)
    return modules


def _vers_colonnes(table: Table, valeurs: dict) -> dict:
    """Une colonne de l'export que la table cible n'a pas : laissée si elle est NULL (la colonne deleted_at qu'Agno 3.2
    donne à agno_component_configs sous Postgres seulement, qu'il n'écrit jamais), refusée sinon : rien ne se perd sans bruit."""
    for k in [k for k in valeurs if k not in table.c]:
        if valeurs[k] is not None:
            raise ValueError(f"{table.name}.{k} : colonne absente de la base cible, et remplie dans l'export")
        del valeurs[k]
    return valeurs


def _remettre_sequences(c, meta: MetaData, prochaines: dict[str, int]) -> list[str]:
    """Chaque clé auto-incrémentée (megga_releves, megga_regles, megga_recharges) reprend au-dessus de la plus grande clé
    et de la prochaine clé de la base d'origine (l'en-tête de l'export) : jamais une clé déjà prise ou déjà donnée. Sous
    Postgres, setval sur la séquence ; sous SQLite, sqlite_sequence pour une table en AUTOINCREMENT. Rend les tables."""
    pg = c.dialect.name == "postgresql"
    faites = []
    for t in meta.sorted_tables:
        col = _cle_unique(t)
        if col is None:
            continue
        nom = f'"{t.schema}"."{t.name}"' if t.schema else f'"{t.name}"'
        plus_grande = c.execute(text(f'SELECT max("{col.name}") FROM {nom}')).scalar() or 0
        prochaine = max(int(plus_grande) + 1, int(prochaines.get(t.name) or 0))
        if pg:
            sequence = c.execute(text("SELECT pg_get_serial_sequence(:t, :c)"), {"t": nom, "c": col.name}).scalar()
            if sequence:
                c.execute(text("SELECT setval(CAST(:s AS regclass), :n, false)"), {"s": sequence, "n": prochaine})
                faites.append(t.name)
        elif "AUTOINCREMENT" in (c.execute(text("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = :t"),
                                           {"t": t.name}).scalar() or "").upper():
            if c.execute(text("UPDATE sqlite_sequence SET seq = :n WHERE name = :t"), {"n": prochaine - 1, "t": t.name}).rowcount == 0:
                c.execute(text("INSERT INTO sqlite_sequence (name, seq) VALUES (:t, :n)"), {"t": t.name, "n": prochaine - 1})
            faites.append(t.name)
    return faites


# L'import garde en mémoire les lignes d'une table arrivée avant une table dont elle dépend dans la cible (_a_retenir) :
# au plus ce volume de texte, au-delà l'import est refusé plutôt que de remplir la mémoire du conteneur.
RETENUE_MAX = 64 * 1024 * 1024


def _a_retenir(meta: MetaData, annoncees: list[str] | None) -> set[str]:
    """Les tables de l'export dont les lignes attendent la fin de la lecture : celles qui arrivent avant une table dont
    elles dépendent par une clé étrangère de la CIBLE (ou qui dépendent d'une table retenue). Sous SQLite, Agno ne pose
    pas les clés étrangères de agno_component_configs et agno_component_links vers agno_components ; sous Postgres, si :
    un export SQLite sort donc les configurations avant leurs composants (relecture des phases 1 à 3, I8). `annoncees` :
    l'ordre des tables de l'export (son en-tête) ; un export au format 1 ne l'annonce pas, toute table qui dépend d'une
    autre est alors retenue."""
    depend = {t.name: {cle.column.table.name for cle in t.foreign_keys} - {t.name} for t in meta.sorted_tables}
    if annoncees is None:
        return {nom for nom, de in depend.items() if de}
    rang = {nom: i for i, nom in enumerate(annoncees)}
    retenues: set[str] = set()
    for nom in annoncees:
        if any(d in retenues or rang.get(d, -1) > rang[nom] for d in depend.get(nom, ())):
            retenues.add(nom)
    return retenues


def importer(fichier: str | Path, url: str, proprietaire: str | None = None, forcer: bool = False,
             ancien_format: bool = False, assainies: dict | None = None) -> int:
    """Charge un export dans une base (plan, 5.8 ; ADR-010) ; rend le nombre de lignes.

    Dans une seule transaction : les tables portables de la base (celles de l'export et les autres) vidées, puis remplies
    des lignes de l'export, puis les clés auto-incrémentées remises au-dessus de la plus grande et de celle de la base
    d'origine. La base finit égale à l'export, ni plus (aucune ligne d'avant ne reste, ni dans une table absente de
    l'export) ni moins (un export tronqué ou incomplet est refusé, et rien n'est changé). Les tables sont créées au besoin.
    Les lignes s'insèrent dans l'ordre des clés étrangères de la cible, quel que soit l'ordre des tables de l'export
    (_a_retenir). Chaque valeur est assainie (assainir : ce que Postgres ne peut pas garder, pareil vers les deux moteurs) ;
    les valeurs changées sont comptées par table, journalisées, et rendues dans `assainies` s'il est donné (des noms de
    tables et des comptes, jamais une valeur).
    Sous SQLite, la transaction prend le verrou d'écriture dès son début (ecriture) ; sous Postgres, elle verrouille les
    tables (ACCESS EXCLUSIVE) : aucune écriture ne passe pendant l'import.

    Les gardes, puisque l'import efface la cible :
      - le propriétaire : celui de l'export (lu dans la base source) doit être celui que garde la cible, et celui que
        donne l'appelant (`proprietaire`) ; un export d'un autre client est refusé ; un export au format 1 ne dit pas
        le sien : celui que garde la cible doit alors être celui que donne l'appelant ;
      - un export sans aucune ligne de données (les versions des tables et le propriétaire n'en sont pas) ne remplace
        pas une base qui en a (une source mal tapée, ou une base démarrée sans rien), sauf `forcer` ;
      - un export au format 1 (sans ligne de fin, sa complétude ne se vérifie pas) seulement avec `ancien_format`.
    """
    preparer(url)
    e = moteur(url)
    n = 0
    # Un flux de texte déjà ouvert (la restauration d'une sauvegarde chiffrée, déchiffrée au fil : noyau/sauvegarde.py).
    flux = hasattr(fichier, "readline")
    if not flux:
        with open(fichier, "rb") as f:
            gz = f.read(2) == b"\x1f\x8b"  # un export compressé (les sauvegardes du pilote)
    with (contextlib.nullcontext(fichier) if flux else _ouvrir(fichier, "r", gz)) as f:
        entete = json.loads(f.readline() or "{}")
        # Les tables d'un autre propriétaire (l'atelier) que l'export nomme, créées avant la transaction : leur code ouvre
        # ses propres connexions, que le verrou d'écriture de l'import bloquerait sous SQLite (phase 5 ; plan, 6.4).
        # Seulement dans la base de ce propriétaire, ou dans une base vide qui n'en garde aucun (la copie, la restauration
        # d'un export) : jamais dans la base d'un autre, ni dans une base pleine sans propriétaire (une base de client
        # d'avant la phase 4), que l'import viderait ; celles-là restent refusées (« table absente »), comme avant.
        if isinstance(entete, dict) and isinstance(entete.get("tables"), list) and entete.get("proprietaire"):
            de_l_export, garde = entete.get("proprietaire"), Reglages(url).lire(CLE_PROPRIETAIRE)
            if proprietaire is None or de_l_export == proprietaire:
                vide = False
                if garde is None:
                    with e.connect() as c:
                        vide = _lignes_de_donnees(c, _tables(e, c)) == 0
                if garde == de_l_export or (garde is None and vide):
                    preparer_d_ailleurs(url, entete["tables"])
        with ecriture(e) as c:
            meta = _tables(e, c)
            tables = {t.name: t for t in meta.sorted_tables}
            format_ = entete.get("format")
            if format_ not in FORMATS_LUS:
                raise ValueError("export d'un format inconnu")
            if format_ == 1 and not ancien_format:
                raise ValueError("export au format 1 : sa complétude ne se vérifie pas (ancien_format=True pour le recharger)")
            de_la_cible = _proprietaire_lu(c, meta)
            if format_ >= 2:
                annoncees = entete.get("tables")
                if not isinstance(annoncees, list) or not all(isinstance(x, str) for x in annoncees):
                    raise ValueError("export sans la liste de ses tables")
                # Le propriétaire d'abord : un export d'un autre se refuse pour cette raison, même quand la cible n'a pas
                # ses tables (celles de l'atelier ne naissent que pour un export accepté ; phase 5).
                de_l_export = entete.get("proprietaire")
                if proprietaire is not None and de_l_export != proprietaire:
                    raise ValueError("export d'un autre propriétaire que la base cible")
                if de_la_cible is not None and de_l_export != de_la_cible:
                    raise ValueError("export d'un autre propriétaire que celui de la base cible")
                for nom in annoncees:
                    if not portable(nom):
                        raise ValueError(f"table hors de la liste dans l'export : {nom}")
                    if nom not in tables:
                        raise ValueError(f"table absente de la base cible : {nom}")
            # La garde de la cible vaut pour tous les formats : un export au format 1 ne dit pas son propriétaire, mais la
            # base qu'il viderait garde le sien, et l'appelant dit pour qui il importe.
            if proprietaire is not None and de_la_cible is not None and de_la_cible != proprietaire:
                raise ValueError("la base cible garde un autre propriétaire que celui donné")
            if e.dialect.name == "postgresql":  # aucune écriture pendant l'import ; une session oubliée ne le bloque pas sans fin
                c.execute(text("SET LOCAL lock_timeout = '30s'"))
                noms = ", ".join(f'"{t.schema}"."{t.name}"' for t in meta.sorted_tables)
                c.execute(text(f"LOCK TABLE {noms} IN ACCESS EXCLUSIVE MODE"))
            avant = _lignes_de_donnees(c, meta)
            for t in reversed(meta.sorted_tables):  # les tables qui en référencent d'autres d'abord
                c.execute(delete(t))
            for t in meta.sorted_tables:  # None écrit un NULL SQL, JSON_NUL (JSON.NULL) le null JSON
                for col in _colonnes_json(t):
                    col.type.none_as_null = True
            compte: dict[str, int] = {}
            lot: list[dict] = []
            lot_table: Table | None = None

            def vider_lot():
                if lot:
                    try:
                        c.execute(insert(lot_table), lot)
                    except IntegrityError:
                        # Une ligne refusée par une contrainte de la cible (une clé, une valeur unique en double : une base
                        # d'avant un index unique) : la table nommée, jamais une valeur (relecture de la phase 5).
                        raise ValueError(f"{lot_table.name} : une ligne refusée par une contrainte de la base cible "
                                         "(une clé ou une valeur unique en double ?)") from None
                    lot.clear()

            def ajouter(table: Table, valeurs: dict) -> None:
                nonlocal lot_table
                if table is not lot_table or len(lot) >= 500 or (lot and lot[0].keys() != valeurs.keys()):
                    vider_lot()
                    lot_table = table
                lot.append(valeurs)

            colonnes_json = {t.name: frozenset(col.name for col in _colonnes_json(t)) for t in meta.sorted_tables}
            changees: dict[str, int] = {}
            a_retenir = _a_retenir(meta, entete.get("tables") if format_ >= 2 else None)
            retenues: dict[str, list[dict]] = {}
            retenu = 0
            fin = None
            for brut in f:
                l = json.loads(brut)
                if "fin" in l:
                    fin = l
                    break
                nom = l.get("table")
                if not isinstance(nom, str) or not portable(nom):
                    raise ValueError(f"table hors de la liste dans l'export : {nom}")
                table = tables.get(nom)
                if table is None:
                    raise ValueError(f"table absente de la base cible : {nom}")
                valeurs = _vers_colonnes(table, {k: _depuis_json(v) for k, v in l["ligne"].items()})
                valeurs, touchees = assainir_ligne(valeurs, colonnes_json[nom], JSON.NULL)
                if touchees:
                    changees[nom] = changees.get(nom, 0) + touchees
                if nom in a_retenir:
                    retenu += len(brut)
                    if retenu > RETENUE_MAX:
                        raise ValueError(f"{nom} : trop de lignes à remettre dans l'ordre des clés étrangères de la base cible")
                    retenues.setdefault(nom, []).append(valeurs)
                else:
                    ajouter(table, valeurs)
                compte[nom] = compte.get(nom, 0) + 1
                n += 1
            for t in meta.sorted_tables:  # les tables retenues, dans l'ordre des clés étrangères de la cible
                for valeurs in retenues.pop(t.name, ()):
                    ajouter(t, valeurs)
            vider_lot()
            if format_ >= 2:
                if fin is None:
                    raise ValueError("export tronqué : la ligne de fin manque")
                if f.readline().strip():
                    raise ValueError("export abîmé : des lignes après la ligne de fin")
                attendu = {k: v for k, v in (fin.get("fin") or {}).items() if v}
                if attendu != compte or fin.get("lignes") != n:
                    raise ValueError("export incomplet : les lignes lues ne sont pas celles que compte sa ligne de fin")
            if avant and not forcer and _lignes_de_donnees(c, meta) == 0:
                raise ValueError(f"export sans données pour une base qui en a ({avant} lignes) : refusé sans forcer=True")
            _remettre_sequences(c, meta, entete.get("sequences") or {})
    if changees:
        log.warning("import : valeurs assainies (NUL, substitut seul, réel non fini dans un JSON) : %s",
                    ", ".join(f"{nom} {k}" for nom, k in sorted(changees.items())))
    if assainies is not None:
        assainies.update(changees)
    return n


class Contacts:
    """Nos propres tables, à côté de celles d'Agno (même schéma, préfixe megga_) :
    pour chaque personne, l'heure de son dernier message, qui ouvre la fenêtre de
    24 heures de WhatsApp. Elle doit survivre au sommeil du conteneur. Et le nom
    qu'elle s'est donné sur WhatsApp, pour le journal des conversations (le
    courtier veut savoir qui a écrit, 16.11.2026).
    """

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_contacts",
            Column("personne", String(PERSONNE), primary_key=True),
            Column("dernier_entrant", Float, nullable=False),
            Column("nom", String(80), nullable=True),
        )

    def noter(self, personne: str, quand: float, nom: str = "") -> None:
        """Retient le message le plus récent de la personne, et son nom WhatsApp s'il est donné."""
        nom = " ".join(str(nom or "").split())[:80]
        with ecriture(self._e) as c:
            t = self._t
            r = c.execute(update(t).where(t.c.personne == personne, t.c.dernier_entrant < quand)
                          .values(dernier_entrant=quand, **({"nom": nom} if nom else {})))
            if r.rowcount == 0:
                if c.execute(select(t.c.personne).where(t.c.personne == personne)).first() is None:
                    c.execute(insert(t).values(personne=personne, dernier_entrant=quand, nom=nom or None))
                elif nom:
                    c.execute(update(t).where(t.c.personne == personne).values(nom=nom))

    def depuis(self, quand: float, limite: int = 200) -> list[dict]:
        """Les personnes qui ont écrit depuis `quand`, la plus récente d'abord : {personne, dernier_entrant, nom}."""
        t = self._t
        with self._e.connect() as c:
            lignes = c.execute(select(t.c.personne, t.c.dernier_entrant, t.c.nom).where(t.c.dernier_entrant >= quand)
                               .order_by(t.c.dernier_entrant.desc()).limit(limite))
            return [dict(l._mapping) for l in lignes]

    def dernier(self, personne: str) -> float | None:
        with self._e.connect() as c:
            return c.execute(select(self._t.c.dernier_entrant).where(self._t.c.personne == personne)).scalar()


class Rappels:
    """Les rappels demandés à l'agent (« rappelle-moi jeudi de… »), table megga_rappels.

    états : attente (à envoyer), differe (l'heure est passée hors des 24 heures sans
    modèle Meta : part au prochain message de la personne), envoye, annule, echec.

    Un envoi réserve son rappel (reserver) : `reserve_le` reçoit l'heure de la réservation, sans changer l'état. Pendant
    BAIL_RAPPEL, aucun autre passage, d'aucun processus, ne le reprend ; au-delà (un conteneur arrêté en route), il repart
    de lui-même, une seconde fois au pire, jamais perdu. L'image précédente, qui ne lit pas la réservation, le voit
    toujours dans son état (plan, 5.7).
    """

    BAIL_RAPPEL = 600.0  # au-dessus du plus long envoi d'un rappel (un vocal compris)

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_rappels",
            Column("id", String(36), primary_key=True),
            Column("personne", String(PERSONNE), nullable=False, index=True),
            Column("quand", Float, nullable=False),
            Column("texte", String(500), nullable=False),
            Column("etat", String(10), nullable=False, default="attente"),
            Column("cree", Float, nullable=False),
            Column("reserve_le", Float, nullable=True),  # l'heure de la réservation par un envoi en cours (reserver)
            # Les échus et le prochain : les seuls rappels en attente, pas tous ceux d'avant (5.8)
            Index("ix_megga_rappels_attente", "quand", sqlite_where=text("etat = 'attente'"), postgresql_where=text("etat = 'attente'")),
        )

    def ajouter(self, personne: str, quand: float, texte: str) -> str:
        import time as _t

        ident = uuid.uuid4().hex[:12]
        with ecriture(self._e) as c:
            c.execute(insert(self._t).values(id=ident, personne=personne, quand=quand, texte=texte, etat="attente", cree=_t.time()))
        return ident

    def lister(self, personne: str) -> list[dict]:
        t = self._t
        with self._e.connect() as c:
            lignes = c.execute(select(t).where(t.c.personne == personne, t.c.etat.in_(("attente", "differe"))).order_by(t.c.quand))
            return [dict(l._mapping) for l in lignes]

    def recents(self, personne: str, depuis: float, limite: int = 50) -> list[dict]:
        """Les rappels de cette personne pour le panneau d'Alix de la gestion : ceux en attente, et ceux envoyés ou différés
        dont l'heure est après `depuis`, du plus récent au plus ancien, `limite` au plus ; rend {id, texte, quand, etat}."""
        t = self._t
        condition = or_(t.c.etat == "attente", and_(t.c.etat.in_(("envoye", "differe")), t.c.quand >= depuis))
        with self._e.connect() as c:
            lignes = c.execute(select(t.c.id, t.c.texte, t.c.quand, t.c.etat).where(t.c.personne == personne, condition)
                               .order_by(t.c.quand.desc(), t.c.id.desc()).limit(limite))
            return [dict(l._mapping) for l in lignes]

    def annuler(self, personne: str, ident: str) -> bool:
        t = self._t
        with ecriture(self._e) as c:
            r = c.execute(update(t).where(t.c.id == ident, t.c.personne == personne, t.c.etat.in_(("attente", "differe"))).values(etat="annule"))
            return r.rowcount > 0

    def _libre(self, maintenant: float):
        """Ni réservé, ni réservé depuis plus de BAIL_RAPPEL (un envoi arrêté en route)."""
        t = self._t
        return or_(t.c.reserve_le.is_(None), t.c.reserve_le < maintenant - self.BAIL_RAPPEL)

    def echus(self, maintenant: float) -> list[dict]:
        t = self._t
        with self._e.connect() as c:
            return [dict(l._mapping) for l in c.execute(select(t).where(t.c.etat == "attente", t.c.quand <= maintenant,
                                                                        self._libre(maintenant)).order_by(t.c.quand))]

    def differes(self, personne: str, maintenant: float | None = None) -> list[dict]:
        t = self._t
        maintenant = time.time() if maintenant is None else maintenant
        with self._e.connect() as c:
            return [dict(l._mapping) for l in c.execute(select(t).where(t.c.personne == personne, t.c.etat == "differe",
                                                                        self._libre(maintenant)).order_by(t.c.quand))]

    def reserver(self, ident: str, depuis: str, maintenant: float | None = None) -> float | None:
        """Réserve un rappel encore dans l'état `depuis` (attente, differe) pour l'envoyer : une écriture conditionnelle,
        qu'un seul passage gagne. Rend la marque de la réservation (à rendre à liberer), ou None s'il est déjà pris."""
        t, maintenant = self._t, time.time() if maintenant is None else maintenant
        with ecriture(self._e) as c:
            pris = c.execute(update(t).where(t.c.id == ident, t.c.etat == depuis, self._libre(maintenant))
                             .values(reserve_le=maintenant)).rowcount
        return maintenant if pris else None

    def liberer(self, ident: str, marque: float) -> None:
        """L'envoi a échoué : la réservation est rendue (seulement la sienne), le rappel repart au passage suivant."""
        t = self._t
        with ecriture(self._e) as c:
            c.execute(update(t).where(t.c.id == ident, t.c.reserve_le == marque).values(reserve_le=None))

    def marquer(self, ident: str, etat: str, depuis: tuple[str, ...] | None = None) -> bool:
        """Change l'état d'un rappel (seulement depuis ces états, si `depuis`), et rend sa réservation ; vrai s'il a changé."""
        q = update(self._t).where(self._t.c.id == ident)
        if depuis:
            q = q.where(self._t.c.etat.in_(depuis))
        with ecriture(self._e) as c:
            return c.execute(q.values(etat=etat, reserve_le=None)).rowcount > 0

    def etat(self, ident: str) -> str | None:
        with self._e.connect() as c:
            return c.execute(select(self._t.c.etat).where(self._t.c.id == ident)).scalar()

    def en_attente(self) -> int:
        from sqlalchemy import func

        t = self._t
        with self._e.connect() as c:
            return c.execute(select(func.count()).where(t.c.etat.in_(("attente", "differe")))).scalar() or 0

    def prochain(self) -> float | None:
        from sqlalchemy import func

        t = self._t
        with self._e.connect() as c:
            return c.execute(select(func.min(t.c.quand)).where(t.c.etat == "attente", self._libre(time.time()))).scalar()


class Jetons:
    """Les jetons d'accès des clients à l'atelier (table megga_jetons, dans la base de l'atelier).

    Seule leur empreinte est gardée : un jeton se montre une fois, à sa création.
    """

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_jetons",
            Column("empreinte", String(64), primary_key=True),
            Column("client", String(63), nullable=False, index=True),
            Column("cree", Float, nullable=False),
        )

    @staticmethod
    def _empreinte(jeton: str) -> str:
        import hashlib

        return hashlib.sha256(jeton.encode()).hexdigest()

    def creer(self, client: str) -> str:
        import secrets
        import time as _t

        jeton = "mgc_" + secrets.token_urlsafe(32)
        with ecriture(self._e) as c:
            c.execute(insert(self._t).values(empreinte=self._empreinte(jeton), client=client, cree=_t.time()))
        return jeton

    def client(self, jeton: str) -> str | None:
        """Le client de ce jeton, ou None."""
        if not jeton:
            return None
        with self._e.connect() as c:
            return c.execute(select(self._t.c.client).where(self._t.c.empreinte == self._empreinte(jeton))).scalar()

    def revoquer(self, client: str) -> int:
        with ecriture(self._e) as c:
            return c.execute(delete(self._t).where(self._t.c.client == client)).rowcount


class ClesApi:
    """Les clés des logiciels qui parlent à l'agent par API (table megga_cles_api, dans la base du client).

    Seule leur empreinte est gardée : une clé se montre une fois, à sa création (par l'atelier, ou chez le
    client par python -m noyau.cles). Une clé retirée reste listée, marquée, et ne sert plus.
    """

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_cles_api",
            Column("id", String(12), primary_key=True),
            Column("empreinte", String(64), nullable=False, unique=True),
            Column("logiciel", String(20), nullable=False),
            Column("par_minute", Integer, nullable=False),
            Column("cree", Float, nullable=False),
            Column("retiree", Float, nullable=True),
            Column("par_jour", Integer, nullable=True),  # son plafond du jour ; vide : ceux de tous seulement (garde.Plafond)
        )

    def ajouter(self, ident: str, logiciel: str, empreinte: str, par_minute: int, quand: float | None = None, *,
                par_jour: int | None = None) -> bool:
        """Faux si cet identifiant ou cette empreinte existent déjà."""
        try:
            with ecriture(self._e) as c:
                c.execute(insert(self._t).values(id=ident, empreinte=empreinte, logiciel=logiciel, par_minute=par_minute,
                                                 cree=quand or time.time(), retiree=None, par_jour=par_jour))
            return True
        except IntegrityError:
            return False

    def par_empreinte(self, empreinte: str) -> dict | None:
        """La clé en service de cette empreinte : {id, logiciel, par_minute, par_jour}, ou None."""
        t = self._t
        with self._e.connect() as c:
            l = c.execute(select(t.c.id, t.c.logiciel, t.c.par_minute, t.c.par_jour).where(t.c.empreinte == empreinte, t.c.retiree.is_(None))).first()
        return dict(l._mapping) if l else None

    def lister(self) -> list[dict]:
        t = self._t
        with self._e.connect() as c:
            lignes = c.execute(select(t.c.id, t.c.logiciel, t.c.par_minute, t.c.par_jour, t.c.cree, t.c.retiree).order_by(t.c.cree))
            return [dict(l._mapping) for l in lignes]

    def retirer(self, ident: str, quand: float | None = None) -> bool:
        t = self._t
        with ecriture(self._e) as c:
            return c.execute(update(t).where(t.c.id == ident, t.c.retiree.is_(None)).values(retiree=quand or time.time())).rowcount > 0


class Bloques:
    """Les numéros que le client a bloqués (table megga_bloques) : jamais lus, jamais répondus (noyau/roles.py)."""

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_bloques",
            Column("personne", String(PERSONNE), primary_key=True),
            Column("quand", Float, nullable=False),
            Column("par", String(PERSONNE), nullable=False, default=""),
            Column("nom", String(120), nullable=False, default=""),
        )

    def bloquer(self, personne: str, par: str = "", quand: float | None = None, nom: str = "") -> bool:
        """Faux s'il l'était déjà : son heure avance alors, et son nom est mis à jour s'il en est donné un."""
        t, quand = self._t, quand or time.time()
        with ecriture(self._e) as c:
            depuis = c.execute(select(t.c.quand).where(t.c.personne == personne)).scalar()
            if depuis is not None:
                c.execute(update(t).where(t.c.personne == personne).values(quand=max(depuis, quand), **({"nom": nom[:120]} if nom else {})))
                return False
            c.execute(insert(t).values(personne=personne, quand=quand, par=par, nom=nom[:120]))
            return True

    def debloquer(self, personne: str) -> bool:
        with ecriture(self._e) as c:
            return c.execute(delete(self._t).where(self._t.c.personne == personne)).rowcount > 0

    def bloque(self, personne: str) -> bool:
        with self._e.connect() as c:
            return c.execute(select(self._t.c.personne).where(self._t.c.personne == personne)).first() is not None

    def lister(self) -> list[dict]:
        with self._e.connect() as c:
            return [dict(l._mapping) for l in c.execute(select(self._t).order_by(self._t.c.quand.desc()))]


# Ce qui part d'office à un partenaire, sans demander au gestionnaire (packs/immobilier/reseau.py).
REGLES_PARTENAIRE = ("partenaire", "normale", "lignes", "rien")


class Partenaires:
    """Les partenaires inscrits par le client (table megga_partenaires) : une agence, un indépendant.

    `famille` : le nom de famille, pour trier la liste ; `regle` : ce qui lui part d'office (REGLES_PARTENAIRE),
    vide pour demander chaque fois au gestionnaire. Un partenaire retiré est effacé (ses demandes gardent son nom).
    """

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_partenaires",
            Column("personne", String(PERSONNE), primary_key=True),
            Column("nom", String(120), nullable=False, default=""),
            Column("ajoute", Float, nullable=False),
            Column("par", String(PERSONNE), nullable=False, default=""),
            Column("famille", String(60), nullable=False, default=""),
            Column("agence", String(120), nullable=False, default=""),
            Column("regle", String(12), nullable=False, default=""),
        )

    def inscrire(self, personne: str, nom: str = "", par: str = "", quand: float | None = None, famille: str = "", agence: str = "") -> bool:
        """Faux s'il l'était déjà : son heure avance alors, et son nom, sa famille et son agence sont mis à jour."""
        t, quand = self._t, quand or time.time()
        with ecriture(self._e) as c:
            depuis = c.execute(select(t.c.ajoute).where(t.c.personne == personne)).scalar()
            if depuis is not None:
                champs = {k: v for k, v in {"nom": nom[:120], "famille": famille[:60], "agence": agence[:120]}.items() if v}
                c.execute(update(t).where(t.c.personne == personne).values(ajoute=max(depuis, quand), **champs))
                return False
            c.execute(insert(t).values(personne=personne, nom=nom[:120], ajoute=quand, par=par, famille=famille[:60],
                                       agence=agence[:120], regle=""))
            return True

    def retirer(self, personne: str) -> bool:
        with ecriture(self._e) as c:
            return c.execute(delete(self._t).where(self._t.c.personne == personne)).rowcount > 0

    def inscrit(self, personne: str) -> bool:
        with self._e.connect() as c:
            return c.execute(select(self._t.c.personne).where(self._t.c.personne == personne)).first() is not None

    def lire(self, personne: str) -> dict | None:
        with self._e.connect() as c:
            l = c.execute(select(self._t).where(self._t.c.personne == personne)).first()
        return dict(l._mapping) if l else None

    def regle(self, personne: str, regle: str) -> bool:
        """La règle d'un partenaire (REGLES_PARTENAIRE), ou « » pour l'effacer ; faux s'il n'est pas inscrit."""
        if regle and regle not in REGLES_PARTENAIRE:
            raise ValueError(f"règle inconnue : {regle}")
        with ecriture(self._e) as c:
            return c.execute(update(self._t).where(self._t.c.personne == personne).values(regle=regle)).rowcount > 0

    def lister(self) -> list[dict]:
        """Par nom de famille (sinon par nom), puis par nom."""
        with self._e.connect() as c:
            lignes = [dict(l._mapping) for l in c.execute(select(self._t))]
        return sorted(lignes, key=lambda p: ((p["famille"] or p["nom"]).lower(), p["nom"].lower()))


GARDE_DEMANDE = 30 * 86400  # une demande de partenaire sert un mois, puis s'efface
GARDE_QUESTION = 30 * 86400  # une question de visiteur aussi
GARDE_DIFFERE = 30 * 86400  # un message gardé hors des 24 heures aussi (un média chez Meta vit 30 jours)
GARDE_RECHERCHE = 90 * 86400  # une recherche gardée, trois mois après la dernière fois


def _ident(n: int = 8) -> str:
    return "".join(secrets.choice("abcdefghijkmnpqrstuvwxyz23456789") for _ in range(n))


class Reseau:
    """Les demandes des partenaires et les recherches de leurs clients (packs/immobilier/reseau.py).

      megga_demandes      une recherche d'un partenaire, transmise à un gestionnaire (le nom du partenaire y est copié)
      megga_propositions  les biens de cette demande (trois au plus) : la référence, ce que la vitrine en dit,
                          le choix du gestionnaire et ce qu'il en est advenu
      megga_recherches    les recherches gardées trois mois : un bien qui entre en ligne et y répond devient une demande

    Jamais de prix ni d'adresse d'un bien : seulement ce que la vitrine en dit.
    """

    def __init__(self, url: str):
        self._e, self._d = _table(
            url,
            "megga_demandes",
            Column("id", String(16), primary_key=True),
            Column("partenaire", String(PERSONNE), nullable=False, index=True),
            Column("nom", String(200), nullable=False, default=""),
            Column("gestionnaire", String(PERSONNE), nullable=False, index=True),
            Column("recherche", String(400), nullable=False, default=""),
            Column("suite", String(16), nullable=False, default=""),  # la recherche gardée d'où vient la demande
            Column("depuis", Float, nullable=True),  # sa dernière fois
            Column("cree", Float, nullable=False, index=True),
            Column("statut", String(12), nullable=False, default="nouvelle"),
            Column("masques", Integer, nullable=False, default=0),  # les biens masqués du courtier qui répondent aussi
        )
        _, self._p = _table(
            url,
            "megga_propositions",
            Column("demande", String(16), primary_key=True),
            Column("rang", Integer, primary_key=True, autoincrement=False),
            Column("reference", String(40), nullable=False),
            Column("bien", Text, nullable=False, default="{}", info={"json": True}),
            Column("choix", String(12), nullable=True),
            Column("etat", String(12), nullable=True),
            Column("decide", Float, nullable=True),
        )
        _, self._r = _table(
            url,
            "megga_recherches",
            Column("id", String(16), primary_key=True),
            Column("partenaire", String(PERSONNE), nullable=False, index=True),
            Column("criteres", Text, nullable=False, info={"json": True}),
            Column("resume", String(400), nullable=False),
            Column("cree", Float, nullable=False),
            Column("derniere", Float, nullable=False),
            Column("close", Float, nullable=True),
        )

    def creer(self, partenaire: str, nom: str, gestionnaire: str, recherche: str, biens: list[dict], suite: dict | None = None,
              maintenant: float | None = None, masques: int = 0) -> str:
        """Une demande et ses biens (trois au plus), avec le nombre de biens masqués du courtier qui répondent aussi ;
        efface celles de plus d'un mois. Rend son identifiant."""
        maintenant = maintenant or time.time()
        d, p = self._d, self._p
        ident = _ident()
        with ecriture(self._e) as c:
            vieilles = select(d.c.id).where(d.c.cree < maintenant - GARDE_DEMANDE)
            c.execute(delete(p).where(p.c.demande.in_(vieilles)))
            c.execute(delete(d).where(d.c.cree < maintenant - GARDE_DEMANDE))
            c.execute(insert(d).values(id=ident, partenaire=partenaire, nom=nom[:200], gestionnaire=gestionnaire, recherche=recherche[:400],
                                       suite=(suite or {}).get("recherche", ""), depuis=(suite or {}).get("depuis"), cree=maintenant,
                                       statut="nouvelle", masques=max(int(masques or 0), 0)))
            for rang, b in enumerate((biens or [])[:3]):
                c.execute(insert(p).values(demande=ident, rang=rang, reference=str(b.get("reference") or "")[:40], bien=_json(b)))
        return ident

    def lire(self, ident: str) -> dict | None:
        """La demande et ses propositions, ou None."""
        d, p = self._d, self._p
        with self._e.connect() as c:
            l = c.execute(select(d).where(d.c.id == str(ident))).first()
            if l is None:
                return None
            props = [dict(x._mapping) for x in c.execute(select(p).where(p.c.demande == str(ident)).order_by(p.c.rang))]
        for x in props:
            x["bien"] = _de_json(x["bien"]) or {}
        return {**dict(l._mapping), "propositions": props}

    def marquer(self, ident: str, statut: str) -> None:
        with ecriture(self._e) as c:
            c.execute(update(self._d).where(self._d.c.id == str(ident)).values(statut=statut))

    def reserver(self, ident: str, rang: int, choix: str, perime: float | None = None) -> dict:
        """Retient le choix d'une proposition s'il n'y en a pas déjà un : {ok: True}, ou {ok: False, choix, etat}.
        En une écriture conditionnelle : deux choix simultanés ne passent pas tous les deux. `perime` : un choix resté « en
        cours » depuis avant cette heure se reprend (le processus qui l'envoyait s'est arrêté)."""
        p = self._p
        libre = p.c.choix.is_(None)
        if perime is not None:
            libre = or_(libre, and_(p.c.etat == "en cours", p.c.decide < perime))
        with ecriture(self._e) as c:
            n = c.execute(update(p).where(p.c.demande == str(ident), p.c.rang == int(rang), libre)
                          .values(choix=choix, etat="en cours", decide=time.time())).rowcount
            if n:
                return {"ok": True}
            l = c.execute(select(p.c.choix, p.c.etat).where(p.c.demande == str(ident), p.c.rang == int(rang))).first()
        return {"ok": False, "inconnue": l is None, **(dict(l._mapping) if l else {})}

    def terminer(self, ident: str, rang: int, etat: str) -> None:
        """Ce qu'il est advenu du choix ; « liberer » l'efface (un envoi qui a échoué se retente)."""
        p = self._p
        valeurs = {"choix": None, "etat": None, "decide": None} if etat == "liberer" else {"etat": etat}
        with ecriture(self._e) as c:
            c.execute(update(p).where(p.c.demande == str(ident), p.c.rang == int(rang)).values(**valeurs))

    def _demandes(self, condition, limite: int) -> list[dict]:
        d = self._d
        with self._e.connect() as c:
            ids = [x[0] for x in c.execute(select(d.c.id).where(condition).order_by(d.c.cree.desc()).limit(limite))]
        return [x for x in (self.lire(i) for i in ids) if x]

    def de_partenaire(self, partenaire: str, depuis: float) -> list[dict]:
        """Ses demandes depuis cette date, les plus récentes d'abord (cinq au plus)."""
        return self._demandes(and_(self._d.c.partenaire == partenaire, self._d.c.cree >= depuis), 5)

    def en_attente(self, gestionnaire: str, depuis: float) -> list[dict]:
        """Les demandes adressées à ce gestionnaire dont un bien attend encore un choix (dix au plus)."""
        d, p = self._d, self._p
        attend = select(p.c.demande).where(p.c.choix.is_(None))
        return self._demandes(and_(d.c.gestionnaire == gestionnaire, d.c.cree >= depuis, d.c.id.in_(attend)), 10)

    def deja_propose(self, partenaire: str, reference: str, depuis: float) -> bool:
        d, p = self._d, self._p
        norme = lambda r: re.sub(r"[^0-9A-Z]", "", str(r or "").upper())  # noqa: E731
        with self._e.connect() as c:
            refs = c.execute(select(p.c.reference).join(d, d.c.id == p.c.demande).where(d.c.partenaire == partenaire, d.c.cree >= depuis))
            return any(norme(r[0]) == norme(reference) for r in refs)

    def retenir(self, partenaire: str, criteres: dict, resume: str, maintenant: float | None = None) -> str:
        """Garde la recherche du client d'un partenaire ; la même, refaite, est seulement rafraîchie."""
        maintenant = maintenant or time.time()
        r = self._r
        with ecriture(self._e) as c:
            deja = c.execute(select(r.c.id).where(r.c.partenaire == partenaire, r.c.resume == resume[:400], r.c.close.is_(None))).first()
            if deja:
                c.execute(update(r).where(r.c.id == deja[0]).values(derniere=maintenant, criteres=_json(criteres)))
                return deja[0]
            ident = f"r{_ident(7)}"
            c.execute(insert(r).values(id=ident, partenaire=partenaire, criteres=_json(criteres), resume=resume[:400], cree=maintenant,
                                       derniere=maintenant))
            return ident

    def recherches(self, partenaire: str | None = None, maintenant: float | None = None) -> list[dict]:
        """Les recherches gardées en cours (ni closes, ni vieilles de plus de trois mois), les plus récentes d'abord."""
        maintenant = maintenant or time.time()
        r = self._r
        condition = and_(r.c.close.is_(None), r.c.derniere >= maintenant - GARDE_RECHERCHE)
        if partenaire:
            condition = and_(condition, r.c.partenaire == partenaire)
        with self._e.connect() as c:
            lignes = [dict(l._mapping) for l in c.execute(select(r).where(condition).order_by(r.c.derniere.desc()))]
        for x in lignes:
            x["criteres"] = _de_json(x["criteres"]) or {}
        return lignes

    def clore(self, ident: str) -> dict | None:
        """Clôt une recherche gardée ; rend la recherche, ou None."""
        r = self._r
        with ecriture(self._e) as c:
            l = c.execute(select(r).where(r.c.id == str(ident), r.c.close.is_(None))).first()
            if l is None:
                return None
            c.execute(update(r).where(r.c.id == str(ident)).values(close=time.time()))
        return dict(l._mapping)

    def reprendre_demande(self, d: dict, propositions: list[dict], suite: dict | None = None) -> bool:
        """Une demande reprise d'un autre agent (packs/immobilier/reprise.py), avec son identifiant et ses choix ;
        faux si elle existe déjà."""
        with ecriture(self._e) as c:
            if c.execute(select(self._d.c.id).where(self._d.c.id == d["id"])).first() is not None:
                return False
            c.execute(insert(self._d).values(id=d["id"], partenaire=d["partenaire"], nom=d.get("nom", "")[:200], gestionnaire=d["gestionnaire"],
                                             recherche=(d.get("recherche") or "")[:400], suite=(suite or {}).get("recherche", ""),
                                             depuis=(suite or {}).get("depuis"), cree=d["cree"], statut=d.get("statut") or "nouvelle"))
            for x in propositions:
                c.execute(insert(self._p).values(demande=d["id"], rang=int(x["rang"]), reference=str(x["reference"])[:40], bien=_json(x.get("bien") or {}),
                                                 choix=x.get("choix"), etat=x.get("etat"), decide=x.get("decide")))
        return True

    def reprendre_recherche(self, r: dict) -> bool:
        """Une recherche gardée reprise d'un autre agent, avec son identifiant ; faux si elle existe déjà."""
        with ecriture(self._e) as c:
            if c.execute(select(self._r.c.id).where(self._r.c.id == r["id"])).first() is not None:
                return False
            c.execute(insert(self._r).values(id=r["id"][:16], partenaire=r["partenaire"], criteres=_json(r["criteres"]), resume=r["resume"][:400],
                                             cree=r["cree"], derniere=r["derniere"], close=r.get("close")))
        return True

    def oublier_partenaire(self, partenaire: str) -> None:
        """Un partenaire retiré : ses recherches ne sont plus suivies."""
        with ecriture(self._e) as c:
            c.execute(update(self._r).where(self._r.c.partenaire == partenaire, self._r.c.close.is_(None)).values(close=time.time()))


class Questions:
    """Les questions d'un visiteur transmises à un gestionnaire (table megga_questions), et leur suivi :
    sa réponse, relayée au visiteur ; ou, sans réponse à l'heure dite (`prevenir`), le visiteur prévenu une fois."""

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_questions",
            Column("id", String(8), primary_key=True),
            Column("visiteur", String(PERSONNE), nullable=False, index=True),
            Column("gestionnaire", String(PERSONNE), nullable=False, index=True),
            Column("nom", String(120), nullable=False, default=""),
            Column("question", String(600), nullable=False),
            Column("sujet", String(160), nullable=False, default=""),
            Column("langue", String(8), nullable=False, default=""),
            Column("cree", Float, nullable=False),
            Column("prevenir", Float, nullable=True, index=True),  # l'heure du suivi, effacée une fois fait ou inutile
            Column("reponse", Text, nullable=True),
            Column("prise", Float, nullable=True),  # le gestionnaire s'en charge lui-même
            Column("prevenu", Float, nullable=True),
            Column("en_route", Float, nullable=True),  # sa réponse part : l'heure où, sans confirmation, l'envoi est perdu
            Column("doutes", Integer, nullable=True),  # les envois du pont dont personne ne sait s'ils sont arrivés
        )

    def poser(self, visiteur: str, gestionnaire: str, question: str, sujet: str, langue: str, prevenir: float | None,
              nom: str = "", maintenant: float | None = None) -> str:
        t = self._t
        maintenant = maintenant or time.time()
        with ecriture(self._e) as c:  # les questions de plus d'un mois s'effacent : leurs identifiants courts se libèrent
            c.execute(delete(t).where(t.c.cree < maintenant - GARDE_QUESTION))
        for _ in range(8):
            ident = "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(3))
            try:
                with ecriture(self._e) as c:
                    c.execute(insert(t).values(id=ident, visiteur=visiteur, gestionnaire=gestionnaire, nom=nom[:120], question=question[:600],
                                               sujet=sujet[:160], langue=langue[:8], cree=maintenant, prevenir=prevenir))
                return ident
            except IntegrityError:
                continue
        raise RuntimeError("question non rangée")

    def lire(self, ident: str) -> dict | None:
        with self._e.connect() as c:
            l = c.execute(select(self._t).where(self._t.c.id == str(ident).upper())).first()
        return dict(l._mapping) if l else None

    def repondre(self, ident: str, reponse: str | None, prise: bool = False) -> None:
        """La réponse du gestionnaire (ajoutée à la précédente, pour un complément), ou sa prise en charge : plus de suivi.
        La réponse d'avant est lue et complétée dans une même transaction, la ligne verrouillée (ADR-009) : deux
        compléments au même instant restent tous les deux."""
        t = self._t
        with ecriture(self._e) as c:
            q = c.execute(select(t.c.id, t.c.reponse).where(t.c.id == str(ident).upper()).with_for_update()).first()
            if q is None:
                return
            valeurs: dict = {"prevenir": None, "en_route": None}
            if prise:
                valeurs["prise"] = time.time()
            if reponse:
                valeurs["reponse"] = f"{q.reponse}\n{reponse}" if q.reponse else reponse
            c.execute(update(t).where(t.c.id == q.id).values(**valeurs))

    def repondre_si_ouverte(self, ident: str, reponse: str, en_route: float, douter: bool = False) -> bool:
        """Une réponse prend la question avant de partir (WhatsApp, le panneau, le clone du gestionnaire,
        docs/pont-agent-clone.md) : seulement si elle est encore ouverte, sans réponse ni prise en charge. Une seule écriture,
        qui porte sa condition : de deux réponses au même instant, une seule passe. Rend vrai si celle-ci a pris la question.
        `en_route` : l'heure où, sans confirmation (confirmer), l'envoi est tenu pour perdu. Le suivi des six heures reste posé.
        `douter` (le pont) : l'envoi est compté dans `doutes` dès la prise, que seul un échec sûr retire (rendre). Un serveur
        arrêté au milieu laisse donc son doute, sans que rien ait à le noter après."""
        t = self._t
        with ecriture(self._e) as c:
            r = c.execute(update(t).where(t.c.id == str(ident).upper(), t.c.reponse.is_(None), t.c.prise.is_(None))
                          .values(reponse=reponse, en_route=en_route, **({"doutes": func.coalesce(t.c.doutes, 0) + 1} if douter else {})))
            return r.rowcount == 1

    def douter(self, ident: str) -> None:
        """Un doute de plus : le gestionnaire a été prévenu, une fois."""
        t = self._t
        with ecriture(self._e) as c:
            c.execute(update(t).where(t.c.id == str(ident).upper()).values(doutes=func.coalesce(t.c.doutes, 0) + 1))

    def confirmer(self, ident: str, reponse: str) -> bool:
        """La réponse prise par repondre_si_ouverte est partie : plus de suivi. Rouverte pendant un envoi trop lent, la question
        reprend cette réponse. Rend vrai si la question attendait cette confirmation."""
        t = self._t
        with ecriture(self._e) as c:
            r = c.execute(update(t).where(t.c.id == str(ident).upper(),
                                          or_(and_(t.c.reponse == reponse, t.c.en_route.is_not(None)), t.c.reponse.is_(None)))
                          .values(reponse=reponse, prevenir=None, en_route=None))
            return r.rowcount == 1

    def rendre(self, ident: str, reponse: str, sans_doute: bool = False) -> None:
        """Défaire repondre_si_ouverte quand le message n'a pas pu partir : la question se rouvre avec son suivi, si sa réponse
        est encore celle-là et n'est pas confirmée (un complément du gestionnaire, arrivé depuis, la garde).
        `sans_doute` : l'échec est sûr, le doute compté à la prise se retire."""
        t = self._t
        with ecriture(self._e) as c:
            c.execute(update(t).where(t.c.id == str(ident).upper(), t.c.reponse == reponse, t.c.en_route.is_not(None))
                      .values(reponse=None, en_route=None, **({"doutes": t.c.doutes - 1} if sans_doute else {})))

    def rouvrir_perdues(self, maintenant: float, ident: str = "") -> int:
        """Les réponses en route que rien n'a confirmées à l'heure dite (le serveur s'est arrêté au milieu) : leurs questions
        se rouvrent, avec leur suivi. `ident` : cette question seulement. Rend leur nombre."""
        t = self._t
        with ecriture(self._e) as c:
            q = update(t).where(t.c.en_route <= maintenant)
            return c.execute((q.where(t.c.id == str(ident).upper()) if ident else q).values(reponse=None, en_route=None)).rowcount

    def depuis(self, quand: float) -> list[dict]:
        """Toutes les questions posées depuis `quand`, de tous les gestionnaires, dans l'ordre."""
        t = self._t
        with self._e.connect() as c:
            return [dict(l._mapping) for l in c.execute(select(t).where(t.c.cree >= quand).order_by(t.c.cree))]

    def du_visiteur(self, visiteur: str, depuis: float) -> list[dict]:
        t = self._t
        with self._e.connect() as c:
            return [dict(l._mapping) for l in c.execute(select(t).where(t.c.visiteur == visiteur, t.c.cree >= depuis).order_by(t.c.cree))]

    def du_gestionnaire(self, gestionnaire: str, depuis: float) -> list[dict]:
        t = self._t
        with self._e.connect() as c:
            return [dict(l._mapping) for l in c.execute(select(t).where(t.c.gestionnaire == gestionnaire, t.c.cree >= depuis).order_by(t.c.cree))]

    def a_prevenir(self, maintenant: float) -> list[dict]:
        t = self._t
        with self._e.connect() as c:
            return [dict(l._mapping) for l in c.execute(select(t).where(t.c.prevenir.is_not(None), t.c.prevenir <= maintenant, t.c.en_route.is_(None)))]

    def prevenu(self, ident: str, quand: float | None) -> None:
        """Le suivi est fait (`quand`), ou abandonné (None) : il ne se refait pas."""
        with ecriture(self._e) as c:
            c.execute(update(self._t).where(self._t.c.id == ident).values(prevenir=None, prevenu=quand))

    def prochain(self) -> float | None:
        t = self._t
        with self._e.connect() as c:
            heures = [c.execute(select(func.min(t.c.prevenir)).where(t.c.prevenir.is_not(None), t.c.en_route.is_(None))).scalar(),
                      c.execute(select(func.min(t.c.en_route)).where(t.c.en_route.is_not(None))).scalar()]
        return min((h for h in heures if h is not None), default=None)


class Differes:
    """Les messages que l'agent envoie de lui-même et qui n'ont pas pu partir hors des 24 heures de WhatsApp
    (table megga_differes) : ils partent au prochain message de la personne, avant sa réponse.
    `contenu` : une liste de messages, {"texte": …} ou {"document": identifiant chez Meta, "nom": …, "legende": …}."""

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_differes",
            Column("id", String(32), primary_key=True),
            Column("personne", String(PERSONNE), nullable=False, index=True),
            Column("contenu", Text, nullable=False, info={"json": True}),
            Column("quand", Float, nullable=False),
        )

    def garder(self, personne: str, contenu: list[dict], quand: float | None = None) -> str:
        """`quand` : l'heure où il a été gardé la première fois (un message remis en file ne rajeunit pas)."""
        ident = uuid.uuid4().hex
        contenu = [{k: v for k, v in m.items() if k != "_quand"} for m in contenu]
        with ecriture(self._e) as c:
            c.execute(insert(self._t).values(id=ident, personne=personne, contenu=_json(contenu), quand=quand or time.time()))
        return ident

    def prendre(self, personne: str, maintenant: float | None = None) -> list[dict]:
        """Les messages gardés pour cette personne, dans l'ordre, retirés de la table (chacun une fois), avec l'heure
        où ils ont été gardés (« _quand »). Ceux de plus de GARDE_DIFFERE sont effacés sans partir : un document
        déposé chez Meta n'y vit pas plus longtemps, et ce qui a tant attendu n'a plus de sens."""
        t = self._t
        limite = (maintenant or time.time()) - GARDE_DIFFERE
        # Lus et retirés par une même instruction (DELETE ... RETURNING) : deux prises au même instant ne rendent jamais
        # le même message (plan, 5.7). Lire puis effacer en deux temps le rendait aux deux sous Postgres (READ COMMITTED).
        with ecriture(self._e) as c:
            lignes = sorted(c.execute(delete(t).where(t.c.personne == personne).returning(t.c.id, t.c.contenu, t.c.quand)),
                            key=lambda l: (l.quand, l.id))
        return [{**m, "_quand": l.quand} for l in lignes if l.quand >= limite for m in (_de_json(l.contenu) or [])]

    def a_envoyer(self, personne: str, maintenant: float | None = None) -> list[dict]:
        """Les messages gardés pour cette personne, dans l'ordre, sans les retirer : {ligne, quand, messages}. Chaque
        ligne se retire une fois envoyée (retirer) : un conteneur qui tombe en route ne perd rien. Ceux de plus de
        GARDE_DIFFERE sont effacés sans partir."""
        t = self._t
        limite = (maintenant or time.time()) - GARDE_DIFFERE
        with ecriture(self._e) as c:
            c.execute(delete(t).where(t.c.personne == personne, t.c.quand < limite))
            lignes = list(c.execute(select(t).where(t.c.personne == personne).order_by(t.c.quand)))
        return [{"ligne": l.id, "quand": l.quand, "messages": _de_json(l.contenu) or []} for l in lignes]

    def remplacer(self, ligne: str, contenu: list[dict]) -> None:
        """Ce qui reste d'une ligne gardée : la même ligne, à la même heure ; rien si elle est déjà retirée."""
        with ecriture(self._e) as c:
            c.execute(update(self._t).where(self._t.c.id == ligne).values(contenu=_json(contenu)))

    def retirer(self, ligne: str) -> bool:
        """Faux si elle n'y était déjà plus."""
        with ecriture(self._e) as c:
            return c.execute(delete(self._t).where(self._t.c.id == ligne)).rowcount > 0

    def effacer(self, personne: str) -> int:
        """Ce qui attendait cette personne ne lui partira pas (un partenaire retiré, un numéro bloqué)."""
        with ecriture(self._e) as c:
            return c.execute(delete(self._t).where(self._t.c.personne == personne)).rowcount


RELEVES_MAX = 2000  # relevés du carnet du marché, par client


class Carnet:
    """Le carnet du marché du client (table megga_releves) : des prix au m², chacun avec sa source (packs/immobilier/
    carnet.py) ; partagé par ses gestionnaires. Une annonce déjà notée (même lien) est mise à jour ; plein, les plus
    anciennes annonces s'en vont d'abord."""

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_releves",
            Column("id", Integer, primary_key=True, autoincrement=True),
            Column("nature", String(10), nullable=False),
            Column("lieu", String(80), nullable=False),
            Column("quartier", String(80), nullable=True),
            Column("famille", String(12), nullable=False),
            Column("devise", String(3), nullable=False),
            Column("prix", Float, nullable=True),
            Column("surface", Float, nullable=True),
            Column("prix_m2", Float, nullable=False),
            Column("bas", Float, nullable=True),
            Column("haut", Float, nullable=True),
            Column("texte", String(300), nullable=True),
            Column("lien", String(300), nullable=True, index=True),
            Column("date", Float, nullable=False),
            Column("note", Float, nullable=False),
            Column("par", String(PERSONNE), nullable=True),
            sqlite_autoincrement=True,
        )

    CHAMPS = ("nature", "lieu", "quartier", "famille", "devise", "prix", "surface", "prix_m2", "bas", "haut", "texte", "lien", "date", "note")

    def noter(self, r: dict, par: str | None = None) -> tuple[int, bool]:
        """(numéro du relevé, nouveau ?)."""
        t = self._t
        valeurs = {k: r.get(k) for k in self.CHAMPS}
        with ecriture(self._e) as c:
            if r.get("lien"):  # la même annonce, relevée de nouveau ; une vente au même lien est un autre relevé
                deja = c.execute(select(t.c.id).where(t.c.lien == r["lien"], t.c.nature == r.get("nature"))).scalar()
                if deja is not None:
                    c.execute(update(t).where(t.c.id == deja).values(**{k: v for k, v in valeurs.items() if k not in ("nature", "bas", "haut", "texte", "lien")}))
                    return int(deja), False
            if (c.execute(select(func.count()).select_from(t)).scalar() or 0) >= RELEVES_MAX:
                annonces = c.execute(select(func.count()).where(t.c.nature == "annonce")).scalar() or 0
                vieux = select(t.c.id).where(t.c.nature == "annonce") if annonces else select(t.c.id)
                ids = [x[0] for x in c.execute(vieux.order_by(t.c.date).limit(50))]
                c.execute(delete(t).where(t.c.id.in_(ids)))
            ident = c.execute(insert(t).values(**valeurs, par=par)).inserted_primary_key[0]
        return int(ident), True

    def releves(self) -> list[dict]:
        t = self._t
        with self._e.connect() as c:
            return [dict(l._mapping) for l in c.execute(select(t).order_by(t.c.date.desc(), t.c.id.desc()))]

    def retirer(self, ident: int) -> dict | None:
        t = self._t
        with ecriture(self._e) as c:
            l = c.execute(select(t).where(t.c.id == int(ident))).first()
            if l is None:
                return None
            c.execute(delete(t).where(t.c.id == int(ident)))
        return dict(l._mapping)


class Veilles:
    """Ce qui se refait à l'heure dite pour une personne (table megga_veilles) : une veille du marché (une recherche
    relancée chaque jour ou chaque semaine) ou le suivi d'une zone (chaque semaine). `donnees` : en JSON ;
    `prochaine` : l'heure du prochain passage, réservée avant de le faire (deux réveils ne le font pas deux fois)."""

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_veilles",
            Column("id", String(16), primary_key=True),
            Column("personne", String(PERSONNE), nullable=False, index=True),
            Column("genre", String(8), nullable=False),  # veille, zone
            Column("donnees", Text, nullable=False, info={"json": True}),
            Column("prochaine", Float, nullable=False, index=True),
            Column("cree", Float, nullable=False),
        )

    def ajouter(self, personne: str, genre: str, donnees: dict, prochaine: float, ident: str | None = None) -> str:
        """`ident` : un identifiant donné (une reprise, packs/immobilier/reprise.py) ; sinon tiré au hasard."""
        ident = ident or f"{genre[0]}{_ident(6)}"
        with ecriture(self._e) as c:
            c.execute(insert(self._t).values(id=ident, personne=personne, genre=genre, donnees=_json(donnees), prochaine=prochaine,
                                             cree=time.time()))
        return ident

    def _lignes(self, condition) -> list[dict]:
        t = self._t
        with self._e.connect() as c:
            lignes = [dict(l._mapping) for l in c.execute(select(t).where(condition).order_by(t.c.prochaine))]
        for l in lignes:
            l["donnees"] = _de_json(l["donnees"]) or {}
        return lignes

    def existe(self, ident: str) -> bool:
        with self._e.connect() as c:
            return c.execute(select(self._t.c.id).where(self._t.c.id == ident)).first() is not None

    def de(self, personne: str, genre: str | None = None) -> list[dict]:
        t = self._t
        return self._lignes(and_(t.c.personne == personne, t.c.genre == genre) if genre else t.c.personne == personne)

    def echues(self, maintenant: float) -> list[dict]:
        return self._lignes(self._t.c.prochaine <= maintenant)

    def reserver(self, ident: str, avant: float, prochaine: float) -> bool:
        """Repousse le passage à `prochaine` s'il était encore à `avant` : faux si un autre réveil l'a déjà pris."""
        t = self._t
        with ecriture(self._e) as c:
            return c.execute(update(t).where(t.c.id == ident, t.c.prochaine == avant).values(prochaine=prochaine)).rowcount > 0

    def mettre(self, ident: str, donnees: dict) -> None:
        with ecriture(self._e) as c:
            c.execute(update(self._t).where(self._t.c.id == ident).values(donnees=_json(donnees)))

    def retirer(self, ident: str, personne: str | None = None, genre: str | None = None) -> dict | None:
        """Retire une veille ou un suivi, seulement de cette personne et de cette sorte s'il les donne."""
        t = self._t
        condition = t.c.id == ident
        if personne is not None:
            condition = and_(condition, t.c.personne == personne)
        if genre is not None:
            condition = and_(condition, t.c.genre == genre)
        lignes = self._lignes(condition)
        if not lignes:
            return None
        with ecriture(self._e) as c:
            c.execute(delete(t).where(t.c.id == ident))
        return lignes[0]

    def prochaine(self) -> float | None:
        with self._e.connect() as c:
            return c.execute(select(func.min(self._t.c.prochaine))).scalar()


REGLES_MAX = 30  # règles de travail par personne


class Regles:
    """Les règles de travail qu'un gestionnaire a apprises à l'agent en le corrigeant (table megga_regles), relues à
    chaque tour (packs/immobilier/travail.py). `portee` : partout, une personne (`qui`), ou un site."""

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_regles",
            Column("id", Integer, primary_key=True, autoincrement=True),
            Column("personne", String(PERSONNE), nullable=False, index=True),
            Column("texte", String(240), nullable=False),
            Column("portee", String(40), nullable=False),
            Column("qui", String(80), nullable=True),
            Column("cree", Float, nullable=False),
            sqlite_autoincrement=True,  # « oublie la règle 3 » ne vise jamais une règle venue après
        )

    def de(self, personne: str) -> list[dict]:
        t = self._t
        with self._e.connect() as c:
            return [dict(l._mapping) for l in c.execute(select(t).where(t.c.personne == personne).order_by(t.c.id))]

    def apprendre(self, personne: str, texte: str, portee: str, qui: str | None = None, remplace: int | None = None) -> dict:
        """{id, deja, ancienne} ; une ValueError s'il y en a déjà REGLES_MAX ou si la règle à remplacer n'existe pas."""
        t = self._t
        with ecriture(self._e) as c:
            ancienne = None
            # La même règle déjà là : rien n'est remplacé (ni effacé), on le dit. Comparée ici, sans la casse : lower() de
            # SQLite ne connaît que l'ASCII (« É » y reste « É »), celui de Postgres tout Unicode (plan, 5.8).
            pareille = next((l.id for l in c.execute(select(t.c.id, t.c.texte).where(t.c.personne == personne))
                             if l.texte.casefold() == texte[:240].casefold()), None)
            if pareille is not None:
                return {"id": int(pareille), "deja": True, "ancienne": None}
            if remplace:
                ancienne = c.execute(select(t.c.id, t.c.texte).where(t.c.id == int(remplace), t.c.personne == personne)).first()
                if ancienne is None:
                    raise ValueError(f"pas de règle {remplace} à remplacer")
                c.execute(delete(t).where(t.c.id == ancienne.id))
            if (c.execute(select(func.count()).where(t.c.personne == personne)).scalar() or 0) >= REGLES_MAX:
                raise ValueError(f"déjà {REGLES_MAX} règles : demande laquelle retirer")
            ident = c.execute(insert(t).values(personne=personne, texte=texte[:240], portee=portee[:40], qui=(qui or None) and qui[:80],
                                               cree=time.time())).inserted_primary_key[0]
        return {"id": int(ident), "deja": False, "ancienne": ancienne.texte if ancienne else None}

    def oublier(self, personne: str, ident: int) -> dict | None:
        t = self._t
        with ecriture(self._e) as c:
            l = c.execute(select(t).where(t.c.id == int(ident), t.c.personne == personne)).first()
            if l is None:
                return None
            c.execute(delete(t).where(t.c.id == l.id))
        return dict(l._mapping)


class Medias:
    """Les médias reçus de chaque personne (table megga_medias), numérotés dans l'ordre d'arrivée : « média 3 »
    dans la conversation désigne le même fichier pour l'agent et ses outils. Seul l'identifiant chez Meta est
    gardé, jamais le fichier : un outil le télécharge s'il en a besoin."""

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_medias",
            Column("id", String(32), primary_key=True),
            Column("personne", String(PERSONNE), nullable=False, index=True),
            Column("n", Integer, nullable=False),
            Column("genre", String(12), nullable=False),  # image, video, document
            Column("media_id", String(80), nullable=False),
            Column("type", String(80), nullable=False, default=""),
            Column("nom", String(120), nullable=False, default=""),
            Column("quand", Float, nullable=False),
            UniqueConstraint("personne", "n", name="megga_medias_personne_n"),
        )

    def noter(self, personne: str, genre: str, media_id: str, type_: str = "", nom: str = "", quand: float | None = None) -> int:
        """Range un média et rend son numéro pour cette personne (1, 2, 3…)."""
        t = self._t
        for _ in range(3):
            with ecriture(self._e) as c:
                n = (c.execute(select(func.max(t.c.n)).where(t.c.personne == personne)).scalar() or 0) + 1
                try:
                    c.execute(insert(t).values(id=uuid.uuid4().hex, personne=personne, n=n, genre=genre[:12], media_id=media_id[:80],
                                               type=type_[:80], nom=nom[:120], quand=quand or time.time()))
                    return n
                except IntegrityError:
                    continue
        raise RuntimeError("média non rangé")

    def lire(self, personne: str, n: int) -> dict | None:
        t = self._t
        with self._e.connect() as c:
            l = c.execute(select(t).where(t.c.personne == personne, t.c.n == n)).first()
        return dict(l._mapping) if l else None

    def derniers(self, personne: str, limite: int = 20) -> list[dict]:
        t = self._t
        with self._e.connect() as c:
            lignes = list(c.execute(select(t).where(t.c.personne == personne).order_by(t.c.n.desc()).limit(limite)))
        return [dict(l._mapping) for l in reversed(lignes)]


class Etats:
    """Ce qu'un outil garde d'un tour à l'autre pour une personne (table megga_etats) : un brouillon, une action
    à confirmer… En JSON, par clé ; survit au sommeil du conteneur."""

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_etats",
            Column("personne", String(PERSONNE), primary_key=True),
            Column("cle", String(40), primary_key=True),
            Column("valeur", Text, nullable=False, info={"json": True}),
            Column("quand", Float, nullable=False),
        )

    def lire(self, personne: str, cle: str) -> Any:
        t = self._t
        with self._e.connect() as c:
            v = c.execute(select(t.c.valeur).where(t.c.personne == personne, t.c.cle == cle)).scalar()
        return _de_json(v)

    def ecrire(self, personne: str, cle: str, valeur: Any) -> None:
        with ecriture(self._e) as c:
            _ecrire_etat(c, self._t, personne, cle, valeur)

    @contextlib.contextmanager
    def ensemble(self, personne: str, verrou: str | None = None) -> Iterator[EtatsEnsemble]:
        """Plusieurs lectures et écritures d'une personne dans une seule transaction d'écriture (ecriture) : rien d'un
        autre processus ne s'écrit entre les deux. `verrou` : sous Postgres, le nom du verrou consultatif à prendre."""
        with ecriture(self._e, verrou) as c:
            yield EtatsEnsemble(c, self._t, personne)

    def trouver(self, cle: str) -> tuple[str, Any] | None:
        """(la personne, la valeur) de cet état, quand seule sa clé est connue (un accusé de Meta sans numéro) ; None s'il n'y en
        a pas. Pour une clé qu'une seule personne porte."""
        with self._e.connect() as c:
            return _trouver_etat(c, self._t, cle)

    def par_prefixe(self, prefixe: str) -> list[tuple[str, str, Any]]:
        """Les états dont la clé commence par `prefixe`, pour toutes les personnes : [(personne, clé, valeur)], les plus anciens
        d'abord."""
        t = self._t
        with self._e.connect() as c:
            lignes = list(c.execute(select(t.c.personne, t.c.cle, t.c.valeur).where(t.c.cle.startswith(prefixe, autoescape=True)).order_by(t.c.quand)))
        return [(p, cle, _de_json(v)) for p, cle, v in lignes]

    def purger(self, prefixe: str, avant: float, limite: int = 200) -> int:
        """Les états dont la clé commence par `prefixe` et écrits avant `avant`, pour toutes les personnes : `limite` au
        plus, les plus anciens d'abord ; rend leur nombre. Un état récrit entre-temps reste."""
        t = self._t
        with ecriture(self._e) as c:
            lignes = list(c.execute(select(t.c.personne, t.c.cle).where(t.c.cle.startswith(prefixe, autoescape=True), t.c.quand < avant)
                                    .order_by(t.c.quand).limit(limite)))
            for personne, cle in lignes:
                c.execute(delete(t).where(t.c.personne == personne, t.c.cle == cle, t.c.quand < avant))
        return len(lignes)


def _ecrire_etat(c, t: Table, personne: str, cle: str, valeur: Any) -> None:
    c.execute(delete(t).where(t.c.personne == personne, t.c.cle == cle))
    if valeur is not None:
        c.execute(insert(t).values(personne=personne, cle=cle, valeur=_json(valeur), quand=time.time()))


def _trouver_etat(c, t: Table, cle: str) -> tuple[str, Any] | None:
    ligne = c.execute(select(t.c.personne, t.c.valeur).where(t.c.cle == cle).limit(1)).first()
    return (ligne[0], _de_json(ligne[1])) if ligne is not None else None


class EtatsEnsemble:
    """Les états d'une personne dans une transaction ouverte (Etats.ensemble)."""

    def __init__(self, c, t: Table, personne: str):
        self._c, self._t, self._personne = c, t, personne

    def lire(self, cle: str) -> Any:
        t = self._t
        return _de_json(self._c.execute(select(t.c.valeur).where(t.c.personne == self._personne, t.c.cle == cle)).scalar())

    def ecrire(self, cle: str, valeur: Any) -> None:
        _ecrire_etat(self._c, self._t, self._personne, cle, valeur)

    def pour(self, personne: str) -> EtatsEnsemble:
        """Les états d'une autre personne, dans la même transaction."""
        return EtatsEnsemble(self._c, self._t, personne)

    def trouver(self, cle: str) -> tuple[str, Any] | None:
        """Comme Etats.trouver, dans cette transaction."""
        return _trouver_etat(self._c, self._t, cle)


class Journal:
    """Ce qu'Agno ne garde pas : les échecs autour d'un tour et les volumes de voix (table megga_journal).

    Jamais de texte de message ni de numéro de personne : un genre, une quantité, un détail technique.
    """

    # mise_a_jour_bloquee : le pilote ne peut plus avancer seul une mise à jour de l'image (retour non fait, ligne retouchée)
    # envoi_refuse : Meta a refusé un envoi après l'avoir accepté ; message_ancien : un message reçu trop tard pour une réponse ;
    # plafond : le plafond de tours du jour atteint (noyau/garde.py, Plafond)
    # reponse_lente : une réponse partie trop tard (lecture ou réponse, noyau/tour.py) ; delai_lecture et delai_reponse en gardent les secondes
    # fiche_defaut : une fiche PDF partie avec un défaut de mise en page (packs/immobilier/annonces.py, noter_defauts)
    # fil_echec : un message que le fil n'a pas gardé (noyau/tour.py, _noter_fil) ; en détail, son genre et la classe de l'erreur
    # credit_epuise : un fournisseur de modèles sans crédit (noyau/credit.py), pour MEGGA seule ; hors d'ALERTES, que le client lit
    ALERTES = ("tour_echec", "envoi_echec", "vocal_illisible", "voix_echec", "rappel_echec", "mise_a_jour_bloquee", "envoi_refuse",
               "message_ancien", "plafond", "reponse_lente", "fiche_defaut", "fil_echec")

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_journal",
            Column("id", String(32), primary_key=True),
            Column("quand", Float, nullable=False),
            Column("genre", String(30), nullable=False),
            Column("quantite", Float, nullable=False, default=1),
            Column("detail", String(200), nullable=False, default=""),
            Index("ix_megga_journal_quand_genre", "quand", "genre"),  # une période, puis un genre (5.8)
        )

    def noter(self, genre: str, quantite: float = 1, detail: str = "", quand: float | None = None) -> None:
        import time as _t

        with ecriture(self._e) as c:
            c.execute(insert(self._t).values(id=uuid.uuid4().hex, quand=quand or _t.time(), genre=genre[:30],
                                             quantite=quantite, detail=detail[:200]))

    def totaux(self, depuis: float, jusqu_a: float | None = None) -> dict[str, dict]:
        from sqlalchemy import func

        t = self._t
        filtre = [t.c.quand >= depuis] + ([t.c.quand < jusqu_a] if jusqu_a is not None else [])
        with self._e.connect() as c:
            lignes = c.execute(select(t.c.genre, func.count(), func.sum(t.c.quantite)).where(*filtre).group_by(t.c.genre))
            return {g: {"nombre": n, "quantite": float(q or 0)} for g, n, q in lignes}

    def valeurs(self, genre: str, depuis: float, jusqu_a: float | None = None, limite: int = 5000) -> list[float]:
        """Les quantités notées sous ce genre (des délais, en secondes), pour la médiane et les cas lents."""
        t = self._t
        filtre = [t.c.genre == genre, t.c.quand >= depuis] + ([t.c.quand < jusqu_a] if jusqu_a is not None else [])
        with self._e.connect() as c:
            # Au-delà de `limite`, les plus récents : la médiane d'un jour très chargé porte sur ses dernières réponses.
            return [float(q or 0) for (q,) in c.execute(select(t.c.quantite).where(*filtre).order_by(t.c.quand.desc()).limit(limite))]

    def purger(self, avant: float) -> int:
        """Le journal ne grossit pas sans fin : ce qui précède `avant` s'efface."""
        with ecriture(self._e) as c:
            return c.execute(delete(self._t).where(self._t.c.quand < avant)).rowcount

    def alertes(self, depuis: float, limite: int = 100) -> list[dict]:
        t = self._t
        with self._e.connect() as c:
            lignes = c.execute(select(t.c.quand, t.c.genre, t.c.detail).where(t.c.quand >= depuis, t.c.genre.in_(self.ALERTES))
                               .order_by(t.c.quand.desc()).limit(limite))
            return [dict(l._mapping) for l in lignes]

    def evenements(self, genre: str, depuis: float, limite: int = 100) -> list[dict]:
        """Les entrées d'un genre depuis `depuis`, la plus récente d'abord, avec leur clé (id) : le relevé les donne à la porte,
        qui les range une seule fois chacune au journal central (porte/src/journal.js)."""
        t = self._t
        with self._e.connect() as c:
            lignes = c.execute(select(t.c.id, t.c.quand, t.c.detail).where(t.c.genre == genre, t.c.quand >= depuis)
                               .order_by(t.c.quand.desc()).limit(limite))
            return [dict(l._mapping) for l in lignes]


def _colonnes_fil() -> tuple:
    """Les colonnes de megga_fil, neuves à chaque appel (une colonne n'appartient qu'à une table) : la classe Fil et la
    table refaite par la version 4."""
    return (
        Column("id", String(32), primary_key=True),
        Column("personne", String(PERSONNE), nullable=False),
        Column("quand", Float, nullable=False),
        Column("sens", String(8), nullable=False),  # recu, envoye
        # texte, vocal, rappel, modele, trace (le panneau de la gestion), et l'usage d'un envoi de soi-même (noyau/envois.py)
        Column("genre", String(GENRE_FIL), nullable=False),
        Column("texte", Text, nullable=False, default=""),
    )


class Fil:
    """Le fil de chaque conversation, tel que la personne l'a vécu (table megga_fil).

    Ce qu'elle a envoyé (texte, vocal transcrit) et ce qu'elle a reçu (réponses, vocaux,
    rappels, messages du noyau), dans l'ordre. Même base et même confidentialité que
    l'historique d'Agno, qui garde déjà ces textes.
    """

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_fil",
            *_colonnes_fil(),
            Index("ix_megga_fil_personne_quand", "personne", "quand"),  # le fil d'une personne, le plus récent d'abord (5.8)
        )

    def noter(self, personne: str, sens: str, genre: str, texte: str, quand: float | None = None, ident: str | None = None) -> None:
        """`ident` : l'identifiant du message, quand l'appelant doit le connaître (le panneau d'Alix de la gestion) ; sinon tiré ici."""
        import time as _t

        with ecriture(self._e) as c:
            # Un texte venu d'un tiers : assaini à l'écriture (assainir), Postgres ne garde pas un caractère NUL.
            c.execute(insert(self._t).values(id=ident or uuid.uuid4().hex, personne=personne, quand=quand or _t.time(),
                                             sens=sens, genre=genre, texte=assainir(texte or "")[0]))

    def vide(self) -> bool:
        with self._e.connect() as c:
            return c.execute(select(self._t.c.id).limit(1)).first() is None

    def masquer(self, personne: str, chaine: str, remplacement: str = "[masqué]") -> int:
        """Une chaîne exacte (un mot de passe dicté) remplacée dans le fil de cette personne ; rend le nombre de messages
        touchés."""
        if not chaine:
            return 0
        t = self._t
        with ecriture(self._e) as c:
            lignes = list(c.execute(select(t.c.id, t.c.texte).where(t.c.personne == personne,
                                                                     t.c.texte.contains(chaine, autoescape=True))))
            for ident, texte in lignes:
                c.execute(update(t).where(t.c.id == ident).values(texte=texte.replace(chaine, remplacement)))
        return len(lignes)

    def masquer_recus(self, personne: str, textes: list[str], depuis: float, remplacement: str = "[masqué]") -> int:
        """Les messages reçus de cette personne depuis `depuis` dont le texte (sans le numéro d'un média) se lit dans
        `textes` (ce que l'agent a entendu d'un tour), remplacés en entier ; rend leur nombre."""
        import re as _re

        t = self._t
        with ecriture(self._e) as c:
            lignes = list(c.execute(select(t.c.id, t.c.texte).where(t.c.personne == personne, t.c.sens == "recu",
                                                                     t.c.quand >= depuis)))
            touches = [i for i, texte in lignes
                       if (coeur := _re.sub(r"^\[média \d+\]\s*", "", texte or "").strip()) and coeur != remplacement
                       and any(coeur in x for x in textes)]
            for ident in touches:
                c.execute(update(t).where(t.c.id == ident).values(texte=remplacement))
        return len(touches)

    def conversations(self, limite: int = 50) -> list[dict]:
        from sqlalchemy import func

        t = self._t
        with self._e.connect() as c:
            lignes = c.execute(select(t.c.personne, func.count(), func.max(t.c.quand)).group_by(t.c.personne)
                               .order_by(func.max(t.c.quand).desc()).limit(limite))
            return [{"personne": p, "messages": n, "derniere": d} for p, n, d in lignes]

    def messages(self, personne: str, limite: int = 50) -> list[dict]:
        t = self._t
        with self._e.connect() as c:
            lignes = list(c.execute(select(t.c.quand, t.c.sens, t.c.genre, t.c.texte).where(t.c.personne == personne)
                                    .order_by(t.c.quand.desc(), t.c.id.desc()).limit(limite)))
        return [dict(l._mapping) for l in reversed(lignes)]

    def derniere_reponse(self, personne: str, avant: float, sauf: tuple[str, ...] = ()) -> float:
        """Le `quand` de la dernière réponse de l'agent à cette personne (écrite ou dite, à la fin d'un tour), `avant` compris ;
        0 s'il n'y en a pas. Ni ce qu'un outil envoie pendant un tour (une fiche, une photo), ni ce que l'agent envoie de
        lui-même (un rappel, une demande de visiteur) : ils peuvent partir avant la réponse du tour en cours. `sauf` : les
        textes qui n'en sont pas une (l'excuse d'un tour en échec, qui ne montre rien de ce qu'il a préparé)."""
        from sqlalchemy import func

        t = self._t
        with self._e.connect() as c:
            return float(c.execute(select(func.max(t.c.quand)).where(
                t.c.personne == personne, t.c.sens == "envoye", t.c.genre.in_(("texte", "vocal")), t.c.quand <= avant,
                t.c.texte.not_in(sauf))).scalar() or 0)

    def traces(self, personne: str, limite: int = 5) -> list[dict]:
        """Les traces (genre `trace`, écrites par le panneau de la gestion) de cette personne depuis son dernier message reçu,
        les `limite` plus récentes, de la plus ancienne à la plus récente ; rend {quand, texte}."""
        from sqlalchemy import func

        t = self._t
        with self._e.connect() as c:
            dernier = c.execute(select(func.max(t.c.quand)).where(t.c.personne == personne, t.c.sens == "recu")).scalar()
            condition = [t.c.personne == personne, t.c.genre == "trace", t.c.texte != ""]
            if dernier is not None:
                condition.append(t.c.quand > dernier)
            lignes = list(c.execute(select(t.c.quand, t.c.texte).where(*condition)
                                    .order_by(t.c.quand.desc(), t.c.id.desc()).limit(limite)))
        return [dict(l._mapping) for l in reversed(lignes)]

    def page(self, personne: str, genres: tuple[str, ...], avant: float | None = None, limite: int = 30) -> list[dict]:
        """Une page du fil de cette personne pour le panneau d'Alix de la gestion : ses messages des `genres` donnés, non
        vides, plus anciens que `avant` (son `quand`, exclu), du plus récent au plus ancien, `limite` au plus ; rend
        {id, quand, sens, genre, texte}."""
        t = self._t
        condition = [t.c.personne == personne, t.c.genre.in_(genres), t.c.texte != ""]
        if avant is not None:
            condition.append(t.c.quand < avant)
        with self._e.connect() as c:
            lignes = c.execute(select(t.c.id, t.c.quand, t.c.sens, t.c.genre, t.c.texte).where(*condition)
                               .order_by(t.c.quand.desc(), t.c.id.desc()).limit(limite))
            return [dict(l._mapping) for l in lignes]


class Suivi:
    """La lecture des tours d'Agno (table agno_runs) pour le suivi : volumes, modèles, et l'historique d'avant le fil.

    Un tour = un message (ou un regroupement de messages) d'une personne et la réponse de l'agent.
    """

    def __init__(self, url: str):
        self._e = moteur(url)
        self._schema = SCHEMA if self._e.dialect.name == "postgresql" else None
        self._table: Table | None = None

    def _runs(self) -> Table | None:
        """La table des tours, lue une fois dans le catalogue de la base ; None tant qu'elle n'y est pas (Agno la crée au premier
        tour). Lève si la base refuse la lecture."""
        if self._table is None:
            meta = MetaData(schema=self._schema)
            try:
                meta.reflect(bind=self._e, only=["agno_runs"])
            except InvalidRequestError:
                return None
            self._table = meta.tables.get(f"{self._schema}.agno_runs" if self._schema else "agno_runs")
        return self._table

    @staticmethod
    def _donnees(brut: Any) -> dict:
        if isinstance(brut, dict):
            return brut
        try:
            d = json.loads(brut or "{}")
            return d if isinstance(d, dict) else {}
        except (TypeError, ValueError):
            return {}

    def tours(self, depuis: float, debut: str = "", outils: bool = True) -> list[dict]:
        """Les tours depuis cette date : personne, heure, statut, modèles et jetons (sans texte).

        Seules les métriques sont lues dans la base, pas les messages de chaque tour. `debut` : seulement les personnes dont le
        nom commence ainsi. `outils` faux : les appels d'outils ne sont pas lus.
        """
        t = self._runs()
        if t is None:
            return []
        from sqlalchemy.types import JSON

        json_natif = isinstance(t.c.run_data.type, JSON)
        metriques = t.c.run_data["metrics"] if json_natif else t.c.run_data
        appels_lus = json_natif and outils
        colonnes = [t.c.user_id, t.c.created_at, t.c.status, metriques.label("m"),
                    *([t.c.run_data["tools"].label("o")] if appels_lus else [])]
        filtres = [t.c.created_at >= int(depuis)] + ([t.c.user_id.startswith(debut, autoescape=True)] if debut else [])
        sortie = []
        with self._e.connect() as c:
            for l in c.execute(select(*colonnes).where(*filtres)):
                m = self._donnees(l.m)
                appels = l.o if appels_lus else m.get("tools") if outils else None
                if "metrics" in m and not json_natif:
                    m = m.get("metrics") or {}
                modeles = [x for liste in (m.get("details") or {}).values() for x in (liste or [])]
                sortie.append({"personne": l.user_id, "quand": l.created_at, "statut": l.status, "modeles": modeles,
                               "outils": self._outils(appels)})
        return sortie

    @classmethod
    def _outils(cls, brut: Any) -> list[dict]:
        """Les appels d'outils d'un tour : le nom, l'échec, la durée ; jamais les arguments ni le résultat."""
        if isinstance(brut, str):
            try:
                brut = json.loads(brut)
            except ValueError:
                return []
        sortie = []
        for o in brut if isinstance(brut, list) else []:
            if not isinstance(o, dict) or not isinstance(o.get("tool_name"), str):
                continue
            duree = (o.get("metrics") or {}).get("duration") if isinstance(o.get("metrics"), dict) else None
            sortie.append({"nom": o["tool_name"], "erreur": bool(o.get("tool_call_error")),
                           "duree": float(duree) if isinstance(duree, (int, float)) and duree >= 0 else None})
        return sortie

    def conversations(self, limite: int = 50) -> list[dict]:
        """Les personnes qui ont écrit d'après les tours (avant le fil), la plus récente d'abord."""
        from sqlalchemy import func

        t = self._runs()
        if t is None:
            return []
        with self._e.connect() as c:
            lignes = c.execute(select(t.c.user_id, func.count(), func.max(t.c.created_at)).where(t.c.user_id.is_not(None))
                               .group_by(t.c.user_id).order_by(func.max(t.c.created_at).desc()).limit(limite))
            return [{"personne": p, "messages": 2 * n, "derniere": d} for p, n, d in lignes]

    def messages(self, personne: str, limite: int = 50, excuse: str = "") -> list[dict]:
        """Le fil d'avant megga_fil, rebâti des tours : ce que la personne a dit, ce que l'agent a répondu.

        Un tour en échec a valu à la personne l'excuse du noyau, pas le contenu du tour.
        """
        t = self._runs()
        if t is None:
            return []
        with self._e.connect() as c:
            # À la seconde près, deux tours se départagent par leur rang dans la conversation.
            ordre = [t.c.created_at.desc()] + ([t.c.run_index.desc()] if "run_index" in t.c else [])
            lignes = list(c.execute(select(t.c.created_at, t.c.status, t.c.run_data).where(t.c.user_id == personne)
                                    .order_by(*ordre).limit(max(1, limite // 2))))
        sortie = []
        for l in reversed(lignes):
            d = self._donnees(l.run_data)
            entree = d.get("input")
            brut = entree.get("input_content") if isinstance(entree, dict) else entree
            echec = str(l.status or "").upper() in {"ERROR", "CANCELLED"}
            sortie.append({"quand": l.created_at, "sens": "recu", "genre": "texte", "texte": "" if brut is None else str(brut)})
            reponse = excuse if echec else str(d.get("content") or "")
            if reponse:
                sortie.append({"quand": l.created_at, "sens": "envoye", "genre": "texte", "texte": reponse})
        return sortie[-limite:]


class Reglages:
    """Des réglages en JSON par clé (table megga_reglages) : dans l'atelier, les tarifs ; chez le client,
    la mise à jour d'image en cours (pilote)."""

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_reglages",
            Column("cle", String(40), primary_key=True),
            Column("valeur", String(20000), nullable=False, info={"json": True}),
        )

    def lire(self, cle: str) -> Any:
        with self._e.connect() as c:
            v = c.execute(select(self._t.c.valeur).where(self._t.c.cle == cle)).scalar()
        return json.loads(v) if v is not None else None

    def ecrire(self, cle: str, valeur: Any) -> None:
        donnees = json.dumps(_fini(valeur), ensure_ascii=False, allow_nan=False)
        with ecriture(self._e) as c:
            c.execute(delete(self._t).where(self._t.c.cle == cle))
            c.execute(insert(self._t).values(cle=cle, valeur=donnees))

    def changer(self, cle: str, attendu: Any, valeur: Any) -> bool:
        """Écrit `valeur` seulement si la clé vaut encore `attendu` (lu juste avant) ; faux sinon : un autre
        processus l'a changée entre-temps (le pilote et la commande du script de l'hôte, par exemple)."""
        t, avant, apres = self._t, json.dumps(_fini(attendu), ensure_ascii=False), json.dumps(_fini(valeur), ensure_ascii=False, allow_nan=False)
        try:
            with ecriture(self._e) as c:
                if attendu is None and c.execute(select(t.c.valeur).where(t.c.cle == cle)).scalar() is None:
                    c.execute(insert(t).values(cle=cle, valeur=apres))
                    return True
                return c.execute(update(t).where(t.c.cle == cle, t.c.valeur == avant).values(valeur=apres)).rowcount > 0
        except IntegrityError:  # écrite au même instant par l'autre
            return False


# Le pilotage des installations hors Cloudflare (noyau/pilotage.py, pilote/, atelier/pilotage.py)


def _fini(v: Any) -> Any:
    """Un réel non fini (NaN, l'infini) en null : le JSON n'en a pas, SQLite le refuse (json_valid) quand Postgres le
    garderait dans un texte. Pareil sur les deux moteurs."""
    if isinstance(v, float) and not math.isfinite(v):
        return None
    if isinstance(v, dict):
        return {k: _fini(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_fini(x) for x in v]
    return v


def _json(v: Any) -> str | None:
    return None if v is None else json.dumps(_fini(v), ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def _de_json(v: Any) -> Any:
    try:
        return json.loads(v) if v else None
    except ValueError:
        return None


class Ordres:
    """Les ordres de pilotage (table megga_ordres), des deux côtés du canal.

    Chez MEGGA (base de l'atelier) : ceux déposés pour chaque installation, et ce qu'elle en dit.
    Chez le client : ceux que son pilote a reçus et vérifiés, et ce qu'ils sont devenus.

    états : en_attente (déposé, pas encore remis), remis, attente_accord (le oui du client),
    a_appliquer, applique, propose (une image, quand le pilote n'installe pas les mises à jour :
    le client l'installe à la main), refuse, echec, remplace (par un ordre plus récent), retire
    (le client revient à son fichier), expire.
    """

    SERVIS = ("a_appliquer", "applique")

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_ordres",
            Column("client", String(63), primary_key=True),
            Column("numero", Integer, primary_key=True, autoincrement=False),
            Column("genre", String(10), nullable=False),
            Column("jeton", Text, nullable=False),
            Column("etat", String(20), nullable=False),
            Column("detail", String(200), nullable=False, default=""),
            Column("cree", Float, nullable=False),
            Column("expire", Float, nullable=False),
            Column("maj", Float, nullable=False),
        )

    def deposer(self, client: str, genre: str, signer, duree: float, maintenant: float | None = None, minimum: int = 0) -> dict:
        """Un nouvel ordre (chez MEGGA), au numéro suivant (au-delà de `minimum`), signé par `signer(numero, quand)`.

        Les ordres du même genre encore en attente, jamais remis, sont remplacés : ils ne partiront plus.
        """
        t = self._t
        quand = time.time() if maintenant is None else maintenant
        with ecriture(self._e) as c:
            numero = max(c.execute(select(func.max(t.c.numero)).where(t.c.client == client)).scalar() or 0, minimum) + 1
            remplaces = self._remplacer(c, client, genre, ("en_attente",), numero, quand)
            c.execute(insert(t).values(client=client, numero=numero, genre=genre, jeton=signer(numero, quand), etat="en_attente",
                                       detail="", cree=quand, expire=int(quand) + duree, maj=quand))
        return {"numero": numero, "remplaces": remplaces}

    def ajouter(self, client: str, numero: int, genre: str, jeton: str, etat: str, detail: str, cree: float, expire: float,
                maintenant: float | None = None) -> bool:
        """Un ordre reçu (chez le client) ; faux s'il est déjà là."""
        try:
            with ecriture(self._e) as c:
                c.execute(insert(self._t).values(client=client, numero=numero, genre=genre, jeton=jeton, etat=etat,
                                                 detail=detail[:200], cree=cree, expire=expire,
                                                 maj=time.time() if maintenant is None else maintenant))
            return True
        except IntegrityError:
            return False

    def lire(self, client: str, numero: int) -> dict | None:
        t = self._t
        with self._e.connect() as c:
            l = c.execute(select(t).where(t.c.client == client, t.c.numero == numero)).first()
        return dict(l._mapping) if l else None

    def lister(self, client: str, limite: int = 20, etats: tuple[str, ...] | None = None) -> list[dict]:
        """Les ordres d'un client, le plus récent d'abord."""
        t = self._t
        q = select(t).where(t.c.client == client)
        if etats:
            q = q.where(t.c.etat.in_(etats))
        with self._e.connect() as c:
            return [dict(l._mapping) for l in c.execute(q.order_by(t.c.numero.desc()).limit(limite))]

    def dernier_numero(self, client: str) -> int:
        t = self._t
        with self._e.connect() as c:
            return int(c.execute(select(func.max(t.c.numero)).where(t.c.client == client)).scalar() or 0)

    def changer(self, client: str, numero: int, etat: str, detail: str = "", depuis: tuple[str, ...] | None = None,
                maintenant: float | None = None) -> bool:
        """Change l'état d'un ordre (seulement depuis ces états, si `depuis`) ; vrai s'il a changé."""
        t = self._t
        q = update(t).where(t.c.client == client, t.c.numero == numero)
        if depuis:
            q = q.where(t.c.etat.in_(depuis))
        with ecriture(self._e) as c:
            r = c.execute(q.values(etat=etat, detail=detail[:200], maj=time.time() if maintenant is None else maintenant))
            return r.rowcount > 0

    def _remplacer(self, c, client: str, genre: str, depuis: tuple[str, ...], par: int, quand: float) -> list[int]:
        """Chaque ordre est changé seulement s'il est encore dans l'un de ces états : un changement venu entre-temps
        (un accord du client, par exemple) n'est jamais écrasé."""
        t = self._t
        changes = []
        for (n,) in c.execute(select(t.c.numero).where(t.c.client == client, t.c.genre == genre, t.c.etat.in_(depuis),
                                                       t.c.numero < par)).all():
            r = c.execute(update(t).where(t.c.client == client, t.c.numero == n, t.c.etat.in_(depuis))
                          .values(etat="remplace", detail=f"remplacé par l'ordre {par}", maj=quand))
            if r.rowcount:
                changes.append(n)
        return changes

    def remplacer(self, client: str, genre: str, depuis: tuple[str, ...], par: int, maintenant: float | None = None) -> list[int]:
        """Les ordres plus anciens de ce genre, dans ces états, remplacés par l'ordre `par` ; rend leurs numéros."""
        with ecriture(self._e) as c:
            return self._remplacer(c, client, genre, depuis, par, time.time() if maintenant is None else maintenant)

    def a_servir(self, client: str) -> dict | None:
        """La configuration que l'agent doit servir (chez le client) : le dernier ordre « config » à appliquer ou appliqué."""
        t = self._t
        with self._e.connect() as c:
            l = c.execute(select(t).where(t.c.client == client, t.c.genre == "config", t.c.etat.in_(self.SERVIS))
                          .order_by(t.c.numero.desc()).limit(1)).first()
        return dict(l._mapping) if l else None

    def expirer(self, client: str, maintenant: float) -> list[int]:
        """Chez MEGGA : les ordres qui n'ont pas abouti avant leur échéance (pas encore reçus, ou sans accord)
        expirent ; rend leurs numéros."""
        t = self._t
        vivants = ("en_attente", "remis", "attente_accord")  # une fois acceptée, la suite est rapportée par l'installation
        with ecriture(self._e) as c:
            expires = [n for (n,) in c.execute(select(t.c.numero).where(t.c.client == client, t.c.etat.in_(vivants),
                                                                       t.c.expire < maintenant)).all()]
            for n in expires:
                c.execute(update(t).where(t.c.client == client, t.c.numero == n, t.c.etat.in_(vivants))
                          .values(etat="expire", detail="pas abouti dans la semaine", maj=maintenant))
        return expires

    def a_remettre(self, client: str, apres: int, maintenant: float) -> tuple[list[dict], list[int]]:
        """Chez MEGGA : les ordres à remettre à l'installation (numéro au-delà du dernier qu'elle a reçu, encore
        valables). Rend ces ordres et ceux remis pour la première fois."""
        t = self._t
        attente = ("en_attente", "remis")
        valable = (t.c.client == client, t.c.numero > apres, t.c.expire >= maintenant)
        with ecriture(self._e) as c:
            # Marqués d'abord, sous condition ; puis relus : un ordre remplacé entre-temps n'est jamais remis.
            nouveaux = [n for (n,) in c.execute(select(t.c.numero).where(*valable, t.c.etat == "en_attente")).all()]
            nouveaux = [n for n in nouveaux if c.execute(update(t).where(t.c.client == client, t.c.numero == n,
                                                                          t.c.etat == "en_attente")
                                                         .values(etat="remis", maj=maintenant)).rowcount]
            lignes = [dict(l._mapping) for l in c.execute(select(t).where(*valable, t.c.etat.in_(attente)).order_by(t.c.numero))]
        return lignes, nouveaux

    REPORTES = ("attente_accord", "a_appliquer", "applique", "propose", "refuse", "echec", "remplace", "retire", "expire")
    # Un ordre arrivé là ne change plus : un état rapporté ensuite (rejoué, ou annoncé sans être signé) est ignoré.
    FINAUX = ("refuse", "echec", "remplace", "retire", "expire")

    def noter_etats(self, client: str, etats: list, maintenant: float) -> list[dict]:
        """Chez MEGGA : ce que l'installation dit de ses ordres (le dernier mot par ordre) ; rend ceux qui ont changé,
        d'état, ou de détail pour un ordre en cours (une mise à jour d'image avance sans changer d'état : vérifiée, lancée).
        Un ordre jamais remis (en_attente) n'a pas d'état chez elle ; un ordre arrivé à un état final n'en change plus."""
        t = self._t
        derniers: dict[int, tuple[str, str]] = {}
        for e in etats[:50]:
            if not isinstance(e, dict):
                continue
            numero, etat = e.get("numero"), e.get("etat")
            if isinstance(numero, int) and not isinstance(numero, bool) and etat in self.REPORTES:
                derniers[numero] = (etat, str(e.get("detail") or "")[:200])
        changes = []
        with ecriture(self._e) as c:
            for numero, (etat, detail) in derniers.items():
                r = c.execute(update(t).where(t.c.client == client, t.c.numero == numero,
                                              or_(t.c.etat != etat, and_(t.c.etat == "a_appliquer", t.c.detail != detail)),
                                              t.c.etat.notin_(("en_attente",) + self.FINAUX))
                              .values(etat=etat, detail=detail, maj=maintenant))
                if r.rowcount:
                    changes.append({"numero": numero, "etat": etat, "detail": detail})
        return changes


class JournalPilotage:
    """Le journal du pilotage (table megga_pilotage), des deux côtés : chaque ordre et ce qu'il devient,
    chaque clé enregistrée ou révoquée, chaque accord du client. Jamais de conversation.

    Depuis le 06.12.2026, qui a agi (l'identifiant du membre de la console, vide pour le moteur ou une ligne d'avant) et un
    détail en champs séparés (donnees, JSON) ; detail reste la phrase d'avant, que les lignes anciennes gardent seule. L'atelier
    lit ce journal pour tous les clients à la fois (lire_tous, compter), l'onglet Moteur du journal de la console."""

    # Le résultat d'un événement, tel que l'onglet Moteur le filtre : refusé (ou en échec chez l'installation), expiré, sinon réussi.
    REFUSES = ("refuse", "echec")
    EXPIRES = ("expire",)

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_pilotage",
            Column("id", String(32), primary_key=True),
            Column("quand", Float, nullable=False, index=True),
            Column("client", String(63), nullable=False, index=True),
            Column("numero", Integer, nullable=True),
            Column("evenement", String(30), nullable=False),
            Column("detail", String(300), nullable=False, default=""),
            # Ajoutées le 06.12.2026, vides pour les lignes d'avant (_completer les ajoute à une table déjà là).
            Column("qui", String(64), nullable=True),
            Column("donnees", Text, nullable=True, info={"json": True}),
        )

    def noter(self, client: str, evenement: str, numero: int | None = None, detail: str = "", quand: float | None = None,
              qui: str | None = None, donnees: dict | None = None) -> None:
        # Un détail démesuré n'est pas coupé (un JSON coupé serait illisible) : il n'est pas gardé, la phrase reste.
        lu = json.dumps(donnees, ensure_ascii=False) if donnees else None
        with ecriture(self._e) as c:
            c.execute(insert(self._t).values(id=uuid.uuid4().hex, quand=time.time() if quand is None else quand, client=client,
                                             numero=numero, evenement=evenement[:30], detail=str(detail)[:300],
                                             qui=qui[:64] if qui else None, donnees=lu if lu and len(lu) <= 2000 else None))

    def _resultat(self):
        t = self._t
        from sqlalchemy import case

        return case((t.c.evenement.in_(self.REFUSES), "refuse"), (t.c.evenement.in_(self.EXPIRES), "expire"), else_="ok")

    def _filtres(self, depuis: float | None, jusqu_a: float | None, clients: list[str] | None, perimetre: list[str] | None,
                 membre: str | None, resultats: list[str] | None) -> list:
        """Les conditions de l'onglet Moteur. perimetre (avec membre) : un membre limité à une liste voit ses clients et ses
        propres gestes ; clients : la sélection (vide, rien) ; resultats : ok, refuse, expire."""
        t = self._t
        f = []
        if depuis is not None:
            f.append(t.c.quand >= depuis)
        if jusqu_a is not None:
            f.append(t.c.quand < jusqu_a)
        if clients is not None:
            f.append(t.c.client.in_(clients) if clients else text("1 = 0"))
        if perimetre is not None:
            ou = ([t.c.client.in_(perimetre)] if perimetre else []) + ([t.c.qui == membre] if membre else [])
            f.append(or_(*ou) if ou else text("1 = 0"))
        if resultats is not None and set(resultats) != {"ok", "refuse", "expire"}:
            f.append(self._resultat().in_(resultats) if resultats else text("1 = 0"))
        return f

    def lire_tous(self, limite: int, **filtres) -> tuple[list[dict], int]:
        """Les `limite` événements les plus récents de tous les clients (filtres : voir _filtres), et leur nombre total."""
        t = self._t
        f = self._filtres(**filtres)
        with self._e.connect() as c:
            total = c.execute(select(func.count()).select_from(t).where(*f)).scalar_one()
            lignes = c.execute(select(t, self._resultat().label("resultat")).where(*f)
                               .order_by(t.c.quand.desc(), t.c.id.desc()).limit(limite)) if limite else []
            return [dict(l._mapping) for l in lignes], int(total)

    def compter(self, bornes: list[float], **filtres) -> list[int]:
        """Le nombre d'événements entre chaque paire de bornes successives (des instants croissants, en secondes)."""
        if len(bornes) < 2:
            return []
        from sqlalchemy import case

        t = self._t
        sommes = [func.sum(case((and_(t.c.quand >= a, t.c.quand < b), 1), else_=0)) for a, b in zip(bornes, bornes[1:])]
        with self._e.connect() as c:
            return [int(n or 0) for n in c.execute(select(*sommes).where(*self._filtres(**filtres))).one()]

    def des_ordres(self, paires: set[tuple[str, int]]) -> list[dict]:
        """Tous les événements de ces ordres (client, numéro), le plus ancien d'abord : la vie de chacun, pour le dossier."""
        if not paires:
            return []
        t = self._t
        with self._e.connect() as c:
            lignes = c.execute(select(t).where(or_(*[and_(t.c.client == cl, t.c.numero == n) for cl, n in paires]))
                               .order_by(t.c.quand, t.c.id))
            return [dict(l._mapping) for l in lignes]

    def lire(self, client: str, limite: int = 50) -> list[dict]:
        """Les derniers événements, le plus récent d'abord."""
        t = self._t
        with self._e.connect() as c:
            lignes = c.execute(select(t.c.quand, t.c.numero, t.c.evenement, t.c.detail).where(t.c.client == client)
                               .order_by(t.c.quand.desc(), t.c.id.desc()).limit(limite))
            return [dict(l._mapping) for l in lignes]


class Installations:
    """Les installations pilotées, vues de MEGGA (table megga_installations, base de l'atelier) : la clé
    publique enregistrée à la mise en service, et le dernier relevé de leur pilote (état, suivi)."""

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_installations",
            Column("client", String(63), primary_key=True),
            Column("cle", String(200), nullable=False),
            Column("enregistree", Float, nullable=False),
            Column("revoquee", Float, nullable=True),
            Column("releve", Float, nullable=True),
            Column("etat", Text, nullable=True, info={"json": True}),
            Column("suivi", Text, nullable=True, info={"json": True}),
        )

    def enregistrer(self, client: str, cle: str, quand: float) -> None:
        """La clé d'une installation (une nouvelle remplace l'ancienne, et lève une révocation)."""
        t = self._t
        with ecriture(self._e) as c:
            r = c.execute(update(t).where(t.c.client == client).values(cle=cle, enregistree=quand, revoquee=None))
            if r.rowcount == 0:
                c.execute(insert(t).values(client=client, cle=cle, enregistree=quand))

    def client_de_cle(self, cle: str) -> str | None:
        """Le client dont c'est la clé en service, s'il y en a un : une clé ne sert qu'une installation."""
        t = self._t
        with self._e.connect() as c:
            return c.execute(select(t.c.client).where(t.c.cle == cle, t.c.revoquee.is_(None))).scalar()

    def revoquer(self, client: str, quand: float) -> bool:
        t = self._t
        with ecriture(self._e) as c:
            return c.execute(update(t).where(t.c.client == client, t.c.revoquee.is_(None)).values(revoquee=quand)).rowcount > 0

    def cle(self, client: str) -> str | None:
        """La clé en service de cette installation, si elle n'est pas révoquée."""
        t = self._t
        with self._e.connect() as c:
            return c.execute(select(t.c.cle).where(t.c.client == client, t.c.revoquee.is_(None))).scalar()

    def noter_releve(self, client: str, etat: dict, suivi: dict | None, quand: float) -> None:
        """Le dernier relevé : l'état à chaque fois, le suivi quand il arrive (toutes les quelques minutes)."""
        valeurs = {"releve": quand, "etat": _json(etat)}
        if suivi is not None:
            valeurs["suivi"] = _json(suivi)
        with ecriture(self._e) as c:
            c.execute(update(self._t).where(self._t.c.client == client).values(**valeurs))

    def lire(self, client: str) -> dict | None:
        with self._e.connect() as c:
            l = c.execute(select(self._t).where(self._t.c.client == client)).first()
        if not l:
            return None
        d = dict(l._mapping)
        return {**d, "etat": _de_json(d["etat"]), "suivi": _de_json(d["suivi"])}

    def toutes(self) -> list[dict]:
        """Toutes les installations et leur dernier état, sans leur suivi."""
        t = self._t
        with self._e.connect() as c:
            lignes = c.execute(select(t.c.client, t.c.cle, t.c.enregistree, t.c.revoquee, t.c.releve, t.c.etat).order_by(t.c.client))
            return [{**dict(l._mapping), "etat": _de_json(l.etat)} for l in lignes]


class Vus:
    """Les identifiants des messages de Meta déjà traités (table megga_vus) : Meta renvoie un webhook en cas de doute,
    et un message déjà lu avant un redémarrage du conteneur ne reçoit pas deux réponses. Gardés trois jours.

    Un identifiant de Meta porte le numéro de son expéditeur (numeros). À l'effacement d'une personne
    (noyau/effacement.py), les siens sont voilés (voile) : le numéro n'y est plus, et un webhook renvoyé reste un doublon."""

    GARDE = 3 * 86400

    def __init__(self, url: str):
        self._e, self._t = _table(url, "megga_vus", Column("id", String(100), primary_key=True), Column("quand", Float, nullable=False, index=True))
        # La boîte durable (étude whatsapp-boite.md, PR 346) : un message reçu y est écrit avec son identifiant, dans
        # la même transaction, avant que le noyau réponde « reçu » ; effacé une fois sa réponse partie ; repris au démarrage.
        # Le même moteur que megga_vus (moteur() garde un moteur par adresse).
        _, self._b = _table(url, "megga_entrants", Column("id", String(100), primary_key=True),
                            Column("personne", String(PERSONNE), nullable=False, index=True), Column("corps", Text, nullable=False),
                            Column("quand", Float, nullable=False), Column("essais", Integer, nullable=False, default=0))
        self._n = 0

    @staticmethod
    def numeros(ident: str) -> set[str]:
        """Les numéros (« +41… ») que porte l'identifiant d'un message de Meta : après « wamid. », du base64 où le numéro
        de la personne est écrit en chiffres, précédé de leur nombre. Meta ne décrit pas ce format : il est lu sur ses
        identifiants, et peut changer ; un identifiant d'une autre forme ne rend rien."""
        if not isinstance(ident, str) or not ident.startswith("wamid."):
            return set()
        corps = ident[len("wamid."):].rstrip("=")
        try:
            octets = base64.b64decode(corps[: len(corps) // 4 * 4], validate=True)
        except ValueError:
            return set()
        champs = ((n, octets[i + 1:i + 1 + n]) for i, n in enumerate(octets) if 6 <= n <= 20)
        return {"+" + chiffres.decode() for n, chiffres in champs if len(chiffres) == n and chiffres.isdigit()}

    @staticmethod
    def voile(ident: str) -> str:
        """Un identifiant sous une forme qui ne dit plus rien de son expéditeur et que nouveau reconnaît encore : son
        SHA-256. L'identifiant porte aussi un aléa tiré par le téléphone : le numéro ne s'y retrouve pas par essais."""
        return "sha256:" + hashlib.sha256(ident.encode("utf-8", "replace")).hexdigest()

    def nouveau(self, ident: str, maintenant: float | None = None, garder: tuple[str, str] | None = None) -> bool:
        """Vrai la première fois. `garder` (la personne, le message en JSON) : écrit dans la boîte durable avec
        l'identifiant, dans la même transaction."""
        if not ident:
            return True
        maintenant = time.time() if maintenant is None else maintenant
        self._n += 1
        ident = ident[:100]
        try:
            with ecriture(self._e) as c:
                if self._n % 200 == 1:
                    c.execute(delete(self._t).where(self._t.c.quand < maintenant - self.GARDE))
                c.execute(insert(self._t).values(id=ident, quand=maintenant))
                # Déjà traité, puis voilé à l'effacement de son expéditeur : un doublon. Cherché après l'insertion, qui
                # attend sous Postgres la fin d'un effacement en cours : aucun doublon ne passe entre les deux.
                if c.execute(select(self._t.c.id).where(self._t.c.id == self.voile(ident))).first() is not None:
                    c.execute(delete(self._t).where(self._t.c.id == ident))
                    return False
                if garder is not None:
                    c.execute(insert(self._b).values(id=ident, personne=garder[0][:PERSONNE], corps=garder[1], quand=maintenant, essais=0))
            return True
        except IntegrityError:
            return False

    def annuler(self, ident: str) -> None:
        """Un message lu mais pas confié au tour (une erreur juste après nouveau) : son identifiant et sa ligne de la boîte
        retirés, pour que le webhook rejoué par la porte le traite au lieu de l'écarter comme doublon."""
        if ident:
            with ecriture(self._e) as c:
                c.execute(delete(self._t).where(self._t.c.id == ident[:100]))
                c.execute(delete(self._b).where(self._b.c.id == ident[:100]))

    def commencer(self, idents: list[str]) -> None:
        """Le tour de ces messages commence : un essai de plus (reprendre ne relance pas sans fin un tour qui tombe)."""
        idents = [i[:100] for i in idents if i]
        if idents:
            with ecriture(self._e) as c:
                c.execute(update(self._b).where(self._b.c.id.in_(idents)).values(essais=self._b.c.essais + 1))

    def oublier(self, idents: list[str]) -> None:
        """Les messages dont la réponse est partie (ou qui n'en auront pas) : retirés de la boîte durable."""
        idents = [i[:100] for i in idents if i]
        if idents:
            with ecriture(self._e) as c:
                c.execute(delete(self._b).where(self._b.c.id.in_(idents)))

    ESSAIS_MAX = 2

    def reprendre(self, limite_s: float, maintenant: float | None = None) -> tuple[list[str], int]:
        """Au démarrage : les messages restés dans la boîte (le noyau s'est arrêté avant leur réponse), en JSON, dans
        l'ordre d'arrivée, et le nombre de ceux abandonnés. Abandonnés et effacés : ceux de plus de `limite_s` (WhatsApp ne
        permet plus d'y répondre), et ceux dont le tour a déjà commencé ESSAIS_MAX fois (un message qui fait tomber le
        noyau n'est pas repris sans fin). Un tour interrompu une fois est donc refait une fois, ses actions comprises."""
        maintenant = time.time() if maintenant is None else maintenant
        with ecriture(self._e) as c:
            perdus = or_(self._b.c.quand < maintenant - limite_s, self._b.c.essais >= self.ESSAIS_MAX)
            abandonnes = c.execute(select(func.count()).select_from(self._b).where(perdus)).scalar() or 0
            c.execute(delete(self._b).where(perdus))
            return [r[0] for r in c.execute(select(self._b.c.corps).order_by(self._b.c.quand))], abandonnes


class Nonces:
    """Les nonces des requêtes signées déjà reçues (table megga_nonces) : une requête rejouée est refusée."""

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_nonces",
            Column("nonce", String(32), primary_key=True),
            Column("client", String(63), nullable=False),
            Column("quand", Float, nullable=False, index=True),
        )

    def nouveau(self, client: str, nonce: str, quand: float, garde: float = 900) -> bool:
        """Vrai la première fois ; les nonces plus vieux que `garde` (au-delà de la fenêtre des requêtes) sont oubliés."""
        try:
            with ecriture(self._e) as c:
                c.execute(delete(self._t).where(self._t.c.quand < quand - garde))
                c.execute(insert(self._t).values(nonce=nonce, client=client, quand=quand))
            return True
        except IntegrityError:
            return False


# Chaque classe qui crée une de nos tables ; preparer() les crée toutes.
TABLES = (Contacts, Rappels, Jetons, ClesApi, Bloques, Partenaires, Reseau, Questions, Differes, Carnet, Veilles, Regles, Medias,
          Etats, Journal, Fil, Reglages, Ordres, JournalPilotage, Installations, Nonces, Vus)
