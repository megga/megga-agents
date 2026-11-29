"""Le pilote de la passerelle SQL : la base SQLite de l'objet du client, vue de Python (plan, section 5.5).

Option A, écartée le 28.11.2026 sur la mesure de la phase 0 (docs/base-cloudflare/phase-0.md, section 7) : ce
prototype reste dans le banc comme trace, hors du noyau.

Prototype de la phase 0 (docs/base-cloudflare/phase-0.md) : le strict nécessaire pour mesurer. Un module DB-API 2.0
(paramstyle « qmark ») et un dialecte SQLAlchemy « sqlite+passerelle » dont le nom reste « sqlite » : stockage.base_agno
choisit donc SqliteDb sans changement.

Adresse : sqlite+passerelle://base.megga/ en production (l'objet vient des props de l'interception, le conteneur ne
le choisit pas) ; sqlite+passerelle://127.0.0.1:8787/<objet> sur le banc local, où l'objet est nommé dans l'adresse.

Chaque instruction est sa propre transaction (autocommit). commit() ne fait rien ; rollback() ne peut rien annuler et
le dit dans le journal quand des écritures ont eu lieu depuis le dernier commit : c'est ainsi que la phase 0 repère le
code qui comptait sur une annulation.
"""

from __future__ import annotations

import base64
import logging
import os
import random
import re
import threading
import time
import uuid

import httpx

journal = logging.getLogger("megga.passerelle")

apilevel = "2.0"
threadsafety = 1
paramstyle = "qmark"
# La version de SQLite de workerd (Durable Objects), pour les choix du dialecte de SQLAlchemy (RETURNING, etc.).
sqlite_version_info = (3, 46, 0)
sqlite_version = "3.46.0"

PARAMS_MAX = 100
INSTRUCTION_MAX = 100_000
ENTIER_MAX = 2**53
DELAI_S = 10.0
ESSAIS = 3


class Warning(Exception):  # noqa: A001 (nom imposé par la DB-API)
    pass


class Error(Exception):
    pass


class InterfaceError(Error):
    pass


class DatabaseError(Error):
    pass


class DataError(DatabaseError):
    pass


class OperationalError(DatabaseError):
    pass


class IntegrityError(DatabaseError):
    pass


class InternalError(DatabaseError):
    pass


class ProgrammingError(DatabaseError):
    pass


class NotSupportedError(DatabaseError):
    pass


_GENRES = {"integrite": IntegrityError, "programmation": ProgrammingError, "operation": OperationalError, "interface": InterfaceError}
_LECTURE = re.compile(r"^\s*(SELECT|PRAGMA|EXPLAIN|VALUES)\b", re.I)

Binary = bytes


def _param(v):
    if isinstance(v, bool):
        return int(v)
    if isinstance(v, int) and abs(v) >= ENTIER_MAX:
        raise DataError("entier au-delà de 2^53 : refusé plutôt que tronqué")
    if isinstance(v, (bytes, bytearray, memoryview)):
        return {"$b64": base64.b64encode(bytes(v)).decode()}
    return v


def _valeur(v):
    if isinstance(v, dict) and "$b64" in v:
        return base64.b64decode(v["$b64"])
    return v


def _verifier(sql: str, params) -> list:
    if len(sql.encode()) > INSTRUCTION_MAX:
        raise DataError(f"instruction de plus de {INSTRUCTION_MAX} octets")
    params = list(params or ())
    if len(params) > PARAMS_MAX:
        raise DataError(f"{len(params)} paramètres : {PARAMS_MAX} au plus par instruction")
    return [_param(p) for p in params]


class Mesure:
    """Ce que la phase 0 compte : appels, temps d'aller et retour, lignes. Sans aucun texte ni paramètre."""

    def __init__(self):
        self.verrou = threading.Lock()
        self.durees: list[float] = []
        self.appels = 0
        self.annulations_vaines = 0
        self.ou: list = []

    def noter(self, duree: float):
        with self.verrou:
            self.appels += 1
            self.durees.append(duree)


MESURE = Mesure()


class Connection:
    def __init__(self, adresse: str, objet: str | None = None, jeton: str | None = None, delai: float = DELAI_S):
        entetes = {}
        if objet:
            entetes["x-banc-objet"] = objet
        if jeton:
            entetes["x-megga-interne"] = jeton
        self._http = httpx.Client(base_url=adresse, headers=entetes, timeout=delai)
        self._ecrit = False
        self.ferme = False

    def _appel(self, route: str, corps: dict) -> dict:
        """Un appel à la passerelle, retenté pour les seules erreurs réessayables, avec la même clé idem."""
        attente = 0.1
        for essai in range(ESSAIS):
            debut = time.perf_counter()
            try:
                r = self._http.post(route, json=corps)
                rep = r.json()
            except (httpx.TransportError, ValueError) as e:
                if essai == ESSAIS - 1:
                    raise OperationalError(f"passerelle injoignable : {type(e).__name__}") from None
                time.sleep(attente * (1 + random.random()))
                attente *= 2
                continue
            finally:
                MESURE.noter(time.perf_counter() - debut)
            if rep.get("ok"):
                return rep
            if rep.get("reessayable") and essai < ESSAIS - 1:
                time.sleep(attente * (1 + random.random()))
                attente *= 2
                continue
            raise _GENRES.get(rep.get("genre"), DatabaseError)(rep.get("message", "erreur de la passerelle"))
        raise OperationalError("passerelle : essais épuisés")

    def cursor(self) -> "Cursor":
        if self.ferme:
            raise InterfaceError("connexion fermée")
        return Cursor(self)

    def commit(self):
        self._ecrit = False

    def rollback(self):
        if self._ecrit:
            MESURE.annulations_vaines += 1
            import traceback

            MESURE.ou.append((os.environ.get("PYTEST_CURRENT_TEST", ""), [f"{f.filename.rsplit('/', 2)[-1]}:{f.lineno} {f.name}" for f in traceback.extract_stack()[-12:-1] if "site-packages" not in f.filename]))
            journal.warning("rollback() sans effet : des écritures étaient déjà validées (passerelle en autocommit)")
        self._ecrit = False

    def close(self):
        if not self.ferme:
            self._http.close()
            self.ferme = True

    def sante(self) -> dict:
        return self._http.get("/v1/sante").json()

    # SQLAlchemy (pysqlite) appelle ces fonctions à la connexion ; la passerelle n'en a pas besoin.
    def create_function(self, *args, **kwargs):
        pass


class Cursor:
    arraysize = 1

    def __init__(self, connexion: Connection):
        self.connection = connexion
        self.description = None
        self.rowcount = -1
        self.lastrowid = None
        self._lignes: list = []
        self._pos = 0

    def _resultat(self, r: dict):
        colonnes = r.get("colonnes") or []
        self.description = tuple((c, None, None, None, None, None, None) for c in colonnes) if colonnes else None
        self._lignes = [tuple(_valeur(v) for v in l) for l in r.get("lignes") or []]
        self._pos = 0
        self.rowcount = r.get("changees", -1) if not colonnes else -1
        self.lastrowid = r.get("dernier_id")

    def execute(self, sql: str, params=()):
        params = _verifier(sql, params)
        corps = {"sql": sql, "params": params}
        ecriture = not _LECTURE.match(sql)
        if ecriture:
            corps["idem"] = uuid.uuid4().hex
        r = self.connection._appel("/v1/requete", corps)
        if ecriture:
            self.connection._ecrit = True
        self._resultat(r)
        return self

    def executemany(self, sql: str, suite):
        instructions = [{"sql": sql, "params": _verifier(sql, p)} for p in suite]
        if not instructions:
            self.rowcount = 0
            return self
        r = self.connection._appel("/v1/lot", {"instructions": instructions, "idem": uuid.uuid4().hex})
        self.connection._ecrit = True
        self._resultat(r["resultats"][-1])
        self.rowcount = sum(x.get("changees", 0) for x in r["resultats"])
        return self

    def fetchone(self):
        if self._pos >= len(self._lignes):
            return None
        l = self._lignes[self._pos]
        self._pos += 1
        return l

    def fetchmany(self, n=None):
        n = n or self.arraysize
        l = self._lignes[self._pos : self._pos + n]
        self._pos += len(l)
        return l

    def fetchall(self):
        l = self._lignes[self._pos :]
        self._pos = len(self._lignes)
        return l

    def __iter__(self):
        return iter(self.fetchone, None)

    def close(self):
        self._lignes = []

    def setinputsizes(self, *a):
        pass

    def setoutputsize(self, *a):
        pass


def connect(adresse: str, objet: str | None = None, jeton: str | None = None, delai: float = DELAI_S) -> Connection:
    return Connection(adresse, objet, jeton, delai)


# Le dialecte SQLAlchemy.
from sqlalchemy.dialects.sqlite.base import SQLiteDialect  # noqa: E402
from sqlalchemy.dialects import registry  # noqa: E402


class DialectePasserelle(SQLiteDialect):
    driver = "passerelle"
    supports_statement_cache = True
    default_paramstyle = "qmark"

    @classmethod
    def import_dbapi(cls):
        import sys

        return sys.modules[__name__]

    def create_connect_args(self, url):
        hote = url.host or "base.megga"
        port = f":{url.port}" if url.port else ""
        objet = (url.database or "").strip("/") or None
        return [], {"adresse": f"http://{hote}{port}", "objet": objet, "jeton": os.environ.get("INTERNE_TOKEN")}

    def _get_server_version_info(self, connection):
        return sqlite_version_info

    def get_isolation_level_values(self, dbapi_connection):
        return ["SERIALIZABLE", "AUTOCOMMIT"]

    def get_isolation_level(self, dbapi_connection):
        return "SERIALIZABLE"

    def set_isolation_level(self, dbapi_connection, level):
        pass

    def get_default_isolation_level(self, dbapi_conn):
        return "SERIALIZABLE"

    def get_table_names(self, connection, schema=None, **kw):
        # Les tables de la passerelle et celle, cachée, du stockage clé-valeur ne sont pas des tables du noyau :
        # ni réflexion, ni export, ni réconciliation (plan, 5.5).
        return [n for n in super().get_table_names(connection, schema, **kw) if not n.startswith(("_passerelle_", "__cf_", "_cf_"))]

    def _get_table_pragma(self, connection, pragma, table_name, schema=None):
        # Un Durable Object refuse le schéma « temp » (SQLITE_AUTH) : la réflexion ne lit que « main ».
        return super()._get_table_pragma(connection, pragma, table_name, schema or "main")

    def is_disconnect(self, e, connection, cursor):
        return isinstance(e, OperationalError) and "injoignable" in str(e)


registry.register("sqlite.passerelle", __name__, "DialectePasserelle")
