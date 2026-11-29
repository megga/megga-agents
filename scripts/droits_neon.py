"""Le droit d'écriture sur la base Neon d'un client, retiré au gel et rendu avant un retour arrière (plan de la base chez
Cloudflare, docs/base-cloudflare/README.md, 6.2, étapes 2 et 8 ; ADR-018 ; déroulé : docs/base-cloudflare/deroules.md, 11).

    .venv/bin/python -I scripts/droits_neon.py <fichier .env | -> <base> <client> lire
    .venv/bin/python -I scripts/droits_neon.py <fichier .env | -> <base> <client> retirer
    .venv/bin/python -I scripts/droits_neon.py <fichier .env | -> <base> <client> rendre

L'adresse est lue dans le fichier (DATABASE_URL_UNPOOLED, sinon DATABASE_URL), sa base remplacée par <base> ; avec « - »,
elle est saisie en masqué. Elle ne s'affiche jamais. <client> doit être le propriétaire que la base garde (megga_reglages,
posé au premier démarrage du noyau) : une faute de frappe sur <base> ne touche jamais la base d'un autre client.

- retirer : la base passe en lecture seule par défaut (`ALTER DATABASE … SET default_transaction_read_only = on`), puis les
  autres sessions du rôle sur cette base sont fermées (une connexion gardée par le regroupement garderait l'ancien
  réglage). Le rôle de Neon est membre de `neon_superuser`, qui tient `pg_write_all_data` : un REVOKE sur les tables n'y
  retirerait rien (mesuré le 28.11.2026). Le réglage d'une base se change par son propriétaire, le rôle des clients.
- rendre : `ALTER DATABASE … RESET default_transaction_read_only`.
- lire : rien ne change (une session en lecture seule).

Pour la base de l'atelier, chaque action dit aussi `recharges_en_double` : les références de recharge comptées deux fois
(une base créée avant leur index unique). La base de l'option B a cet index : l'import refuserait un doublon pendant le
gel. À lire avant de geler l'atelier ; doit valoir 0 (déroulé 12).

Chez Neon, en production, « retirer » et « rendre » sont faits par Julien ou sur son ordre, pour un client dont la cellule
est gelée (prompt.md, règles de sécurité des données). Le service « migration » vérifie ensuite de lui-même, avec
l'adresse de la cellule, que la base est en lecture seule (la copie) ou qu'elle ne l'est plus (le retour arrière).

Rien ne sort qu'on ne puisse publier : le nom de la base, « oui » ou « non », des comptes.
"""

from __future__ import annotations

import getpass
import json
import re
import sys
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE))

from sqlalchemy import create_engine, func, select, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402
from sqlalchemy.pool import NullPool  # noqa: E402

from noyau import migration, stockage  # noqa: E402

BASE = re.compile(r"^[a-z0-9_]{1,63}$")
CLIENT = re.compile(r"^[a-z0-9][a-z0-9-]{1,62}$")


def adresse(fichier: str, base: str) -> str:
    if fichier == "-":
        url = getpass.getpass("Adresse de la base du client (postgresql://…) : ").strip()
    else:
        v = {}
        for ligne in open(fichier, encoding="utf-8"):
            if "=" in ligne and not ligne.lstrip().startswith("#"):
                k, x = ligne.split("=", 1)
                v[k.strip()] = x.strip().strip('"').strip("'")
        url = v.get("DATABASE_URL_UNPOOLED") or v.get("DATABASE_URL") or ""
    if not url:
        raise SystemExit("aucune adresse")
    try:
        u = make_url(migration._postgres(url))
        u.port  # noqa: B018 (lu pour lever ici)
    except Exception:  # noqa: BLE001 (le texte de l'erreur cite une partie du mot de passe et l'hôte)
        raise SystemExit("adresse illisible (un caractère à encoder dans le mot de passe ?)") from None
    return u.set(database=base).render_as_string(hide_password=False)


def proprietaire(url: str) -> str | None:
    """Le propriétaire que la base garde, lu en session de lecture seule, sans rien créer."""
    e = stockage.moteur(migration.en_lecture_seule(url))
    with e.connect() as c:
        return stockage._proprietaire_lu(c, stockage._tables(e, c))


def recharges_en_double(url: str) -> int | None:
    """Les références de recharge comptées plus d'une fois (la base de l'atelier, créée avant leur index unique), lues en
    session de lecture seule ; None pour une base sans cette table (un client). Un compte, jamais une référence."""
    e = stockage.moteur(migration.en_lecture_seule(url))
    with e.connect() as c:
        t = next((x for x in stockage._tables(e, c).sorted_tables if x.name == "megga_recharges"), None)
        if t is None or "reference" not in t.c:
            return None
        doublons = select(t.c.reference).where(t.c.reference.is_not(None)).group_by(t.c.reference).having(func.count() > 1).subquery()
        return int(c.execute(select(func.count()).select_from(doublons)).scalar() or 0)


def changer(url: str, base: str, retirer: bool) -> int:
    """Retire ou rend le droit d'écriture sur la base ; rend le nombre de sessions fermées (au retrait)."""
    if not BASE.match(base):
        raise SystemExit("nom de base invalide")
    e = create_engine(migration._directe(url).render_as_string(hide_password=False), isolation_level="AUTOCOMMIT", poolclass=NullPool, hide_parameters=True)
    try:
        with e.connect() as c:
            # Cette session-ci seulement : la base déjà en lecture seule la refuserait (« read-only transaction »).
            c.execute(text("SET default_transaction_read_only = off"))
            if not retirer:
                c.execute(text(f'ALTER DATABASE "{base}" RESET default_transaction_read_only'))
                return 0
            c.execute(text(f'ALTER DATABASE "{base}" SET default_transaction_read_only = on'))
            return int(c.execute(text("SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = current_database() "
                                      "AND usename = current_user AND pid <> pg_backend_pid() AND backend_type = 'client backend'")).scalar() or 0)
    finally:
        e.dispose()


def etat(url: str) -> dict:
    return {"lecture_seule": migration.lecture_seule_par_defaut(url), "autres_sessions": migration.autres_sessions(url, attente_s=5.0)}


def principal(argv: list[str]) -> int:
    if len(argv) != 5 or argv[4] not in ("lire", "retirer", "rendre") or not BASE.match(argv[2]) or not CLIENT.match(argv[3]):
        print(__doc__.split("L'adresse")[0], file=sys.stderr)
        return 2
    fichier, base, client, action = argv[1:5]
    r: dict = {"base": base, "client": client, "action": action}
    try:
        url = adresse(fichier, base)
        garde = proprietaire(url)
        r["proprietaire_conforme"] = garde == client
        if garde != client:
            r["echec"] = "la base ne garde pas ce client pour propriétaire : rien n'est changé" if garde else "la base ne garde aucun propriétaire : rien n'est changé"
            print(json.dumps(r, ensure_ascii=False))
            return 1
        if action != "lire":
            r["sessions_fermees"] = changer(url, base, retirer=action == "retirer")
        r.update(etat(url))
        doublons = recharges_en_double(url)
        if doublons is not None:
            r["recharges_en_double"] = doublons
    except SystemExit:
        raise
    except Exception as e:  # noqa: BLE001 (le type seul : un message de connexion peut citer l'hôte)
        r["echec"] = migration._raison(e)
        print(json.dumps(r, ensure_ascii=False))
        return 1
    finally:
        for m in list(stockage._MOTEURS.values()):
            m.dispose()
    r["fait"] = {"retirer": r["lecture_seule"] and r["autres_sessions"] == 0, "rendre": not r["lecture_seule"], "lire": True}[action]
    print(json.dumps(r, ensure_ascii=False))
    return 0 if r["fait"] else 1


if __name__ == "__main__":
    sys.exit(principal(sys.argv))
