"""Le droit d'écriture du rôle Neon d'un client, retiré au gel et rendu avant un retour arrière (plan de la base chez
Cloudflare, docs/base-cloudflare/README.md, 6.2, étapes 2 et 8 ; déroulé : docs/base-cloudflare/deroules.md, 11).

    .venv/bin/python -I scripts/droits_neon.py <fichier .env | -> <base> lire
    .venv/bin/python -I scripts/droits_neon.py <fichier .env | -> <base> retirer
    .venv/bin/python -I scripts/droits_neon.py <fichier .env | -> <base> rendre

L'adresse est lue dans le fichier (DATABASE_URL_UNPOOLED, sinon DATABASE_URL), sa base remplacée par <base> ; avec « - »,
elle est saisie en masqué (celle de la cellule, si son rôle n'est pas celui du fichier). Elle ne s'affiche jamais.

Chez Neon, en production, ces écritures (« retirer », « rendre ») sont faites par Julien ou sur son ordre, pour un client
dont la cellule est gelée (prompt.md, règles de sécurité des données). « lire » ne change rien (une session en lecture
seule). Les droits se retirent par le rôle lui-même : il possède ses tables (le noyau les a créées), et un propriétaire
peut retirer, puis rendre, ses propres droits. Le service « migration » vérifie ensuite, avec l'adresse de la cellule,
que ce rôle ne peut plus écrire (la copie) ou qu'il le peut de nouveau (le retour arrière) : un retrait fait avec un autre
rôle ne passe pas inaperçu.

Rien ne sort qu'on ne puisse publier : le nom de la base, des comptes de tables, « oui » ou « non ».
"""

from __future__ import annotations

import getpass
import json
import sys
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE))

from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402

from noyau import migration, stockage  # noqa: E402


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
    return make_url(migration._postgres(url)).set(database=base).render_as_string(hide_password=False)


def etat(url: str) -> dict:
    d = migration.droits(migration.en_lecture_seule(url))
    return {"tables": len(d), "inscriptibles": sum(1 for x in d.values() if x), "sans_droit": sum(1 for x in d.values() if not x)}


def changer(url: str, rendre: bool) -> None:
    quoi, vers = ("GRANT", "TO") if rendre else ("REVOKE", "FROM")
    e = create_engine(migration._postgres(url), isolation_level="AUTOCOMMIT", hide_parameters=True)
    try:
        with e.connect() as c:
            role = c.execute(text("SELECT current_user")).scalar()
            c.execute(text(f'{quoi} INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA "{stockage.SCHEMA}" {vers} "{role}"'))
    finally:
        e.dispose()


def principal(argv: list[str]) -> int:
    if len(argv) != 4 or argv[3] not in ("lire", "retirer", "rendre"):
        print(__doc__.split("L'adresse")[0], file=sys.stderr)
        return 2
    fichier, base, action = argv[1], argv[2], argv[3]
    try:
        url = adresse(fichier, base)
        if action != "lire":
            changer(url, rendre=action == "rendre")
        r = {"base": base, "action": action, **etat(url)}
    except SystemExit:
        raise
    except Exception as e:  # noqa: BLE001 (le type seul : un message de connexion peut citer l'hôte)
        print(json.dumps({"base": base, "action": action, "echec": migration._raison(e)}, ensure_ascii=False))
        return 1
    attendu = {"retirer": r["inscriptibles"] == 0, "rendre": r["sans_droit"] == 0, "lire": True}[action]
    r["fait"] = bool(r["tables"]) and attendu
    print(json.dumps(r, ensure_ascii=False))
    return 0 if r["fait"] else 1


if __name__ == "__main__":
    sys.exit(principal(sys.argv))
