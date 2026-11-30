"""Le droit d'écriture sur la base Neon de la console, retiré au gel et rendu avant un retour arrière (phase 6, lot 6 ;
docs/base-cloudflare/phase-6.md, section 4 ; ADR-018) : le mode « console » de scripts/droits_neon.py, écrit à part pour ne
rien changer au chemin des clients.

    .venv/bin/python -I scripts/droits_neon_console.py lire
    .venv/bin/python -I scripts/droits_neon_console.py retirer
    .venv/bin/python -I scripts/droits_neon_console.py rendre

Deux différences avec droits_neon.py, qui ne sert pas tel quel à la console :
- l'adresse de la base Neon de la console n'est dans aucun fichier (ni dans .env.local) : elle est saisie en masqué, ou lue
  sur l'entrée standard quand ce n'est pas un terminal. Elle ne s'affiche jamais. Une adresse par le regroupement de Neon
  (un hôte en « -pooler ») est refusée : la lecture seule n'y tient pas (R38), et la migration la refuserait ensuite ;
- la garde : au lieu du propriétaire que garde une base de client (megga_reglages), la base doit porter les tables de
  Better Auth et admin_semis (console/migration/liste.ts, TABLES_DE_GARDE), qu'aucune base de client ni de l'atelier n'a.
  Une faute de frappe ne touche jamais la base d'un autre.

Les actions sont celles de droits_neon.py, reprises telles quelles (changer, etat) :
- retirer : la base en lecture seule par défaut (`ALTER DATABASE … SET default_transaction_read_only = on`), puis les autres
  sessions du rôle sur cette base fermées ;
- rendre : `ALTER DATABASE … RESET default_transaction_read_only` ;
- lire : rien ne change (une session en lecture seule, le catalogue seul).

Chez Neon, en production, « retirer » et « rendre » sont faits par Julien ou sur son ordre, la console gelée (prompt.md,
règles de sécurité des données). La migration (console/migration) vérifie ensuite d'elle-même, avec l'adresse que l'objet lui
donne, que la base est en lecture seule (la copie, la vérification) ou qu'elle ne l'est plus (le retour arrière).

Rien ne sort qu'on ne puisse publier : le nom de la base, « oui » ou « non », des comptes.
"""

from __future__ import annotations

import getpass
import json
import sys
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE))
sys.path.insert(0, str(RACINE / "scripts"))

from sqlalchemy import text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402

import droits_neon  # noqa: E402
from noyau import migration, stockage  # noqa: E402

# Les tables qui font d'une base celle de la console : celles de Better Auth, et admin_semis (console/migration/liste.ts).
GARDE = ("user", "session", "account", "verification", "twoFactor", "passkey", "admin_semis")


def adresse() -> str:
    """L'adresse saisie en masqué (ou lue sur l'entrée standard hors d'un terminal), vérifiée sans être montrée."""
    if sys.stdin.isatty():
        url = getpass.getpass("Adresse de la base Neon de la console (postgresql://…) : ")
    else:
        url = sys.stdin.readline()
    url = url.strip()
    if not url:
        raise SystemExit("aucune adresse")
    try:
        u = make_url(migration._postgres(url))
        u.port  # noqa: B018 (lu pour lever ici)
        if not u.host or not u.database:
            raise ValueError
    except Exception:  # noqa: BLE001 (le texte de l'erreur cite une partie du mot de passe et l'hôte)
        raise SystemExit("adresse illisible (un caractère à encoder dans le mot de passe ?)") from None
    if u.host.split(".")[0].endswith("-pooler"):
        raise SystemExit("l'adresse passe par le regroupement de Neon (un hôte en « -pooler ») : donner l'adresse directe")
    return u.render_as_string(hide_password=False)


def tables_manquantes(url: str) -> list[str]:
    """Les tables de la garde absentes du schéma public, lues dans le catalogue en session de lecture seule (aucune ligne)."""
    e = stockage.moteur(migration.en_lecture_seule(url))
    with e.connect() as c:
        presentes = {r[0] for r in c.execute(text(
            "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')"))}
    return [t for t in GARDE if t not in presentes]


def principal(argv: list[str]) -> int:
    if len(argv) != 2 or argv[1] not in ("lire", "retirer", "rendre"):
        print(__doc__.split("Deux différences")[0], file=sys.stderr)
        return 2
    action = argv[1]
    r: dict = {"action": action}
    try:
        url = adresse()
        base = make_url(url).database or ""
        if not droits_neon.BASE.match(base):
            raise SystemExit("nom de base invalide")
        r["base"] = base
        manquent = tables_manquantes(url)
        r["console_conforme"] = not manquent
        if manquent:
            r["echec"] = f"la base n'est pas celle de la console (il lui manque {', '.join(manquent)}) : rien n'est changé"
            print(json.dumps(r, ensure_ascii=False))
            return 1
        if action != "lire":
            r["sessions_fermees"] = droits_neon.changer(url, base, retirer=action == "retirer")
        r.update(droits_neon.etat(url))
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
