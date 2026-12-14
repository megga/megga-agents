"""Le journal de pilotage d'une migration (plan de la base chez Cloudflare, docs/base-cloudflare/README.md, 6.2 ; déroulé :
docs/base-cloudflare/deroules.md, 11) : suit une migration ou un retour arrière par GET /admin/clients/<id>/base, note
chaque étape avec son heure, puis écrit le compte rendu de réconciliation du client.

    printf '%s' "$ADMIN" | .venv/bin/python -I scripts/suivre_migration.py <porte> <client> <id> <sortie.json> [délai en s]

<id> : l'identifiant que la route a rendu (`…/base/migrer` ou `…/base/revenir`, champ `id`) : le journal ne suit que cette
migration, jamais la précédente. <client> : l'identifiant du client, ou « atelier » pour l'atelier (phase 5 ; déroulé 12),
lu alors sur /admin/atelier/base (« atelier » est réservé : aucun client ne s'appelle ainsi), ou « console » pour la console
(phase 6 ; déroulé 13), lue sur /admin/console/base de son propre Worker : <porte> est alors https://console.megga.ai et le
jeton celui de la console (ADMIN_TOKEN du Worker megga-console), jamais celui de la porte.

Le jeton d'administration arrive sur l'entrée standard (jamais en argument : il serait dans `ps` et l'historique). Le
compte rendu ne porte que ce que la route rend : des étapes, des heures, des comptes de lignes et de tables, des noms de
tables, des durées, des raisons ; jamais une empreinte, une adresse ou un contenu. Il se range dans
docs/base-cloudflare/mesures/ (migration-<client>-<date>.json).

Sort 0 quand la migration est basculée ou le retour fait, sans écart ; 1 en échec ; 2 au délai (5 heures par défaut :
une copie puis une vérification de deux heures chacune au plus), quand cet identifiant n'apparaît pas dans les 10
premières minutes (un identifiant mal tapé), ou tout de suite quand la route refuse le jeton ou n'existe pas (401, 403,
404 : un mauvais jeton, celui de la porte donné pour la console, une mauvaise adresse). Chaque lecture en échec s'affiche.
"""


from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.request

FINIES = {"basculee", "revenue", "echec"}
# Le pire cas d'une migration : la copie, puis la vérification, deux heures chacune au plus (MIGRATION_MAX_MS), avec de
# la marge ; un identifiant qui n'apparaît pas dans ce délai est mal tapé.
DELAI_S = 5 * 3600.0
INCONNU_S = 600.0


def chemin_de_base(client: str) -> str:
    """La route d'état : l'atelier et la console ont la leur (des identifiants réservés), un client la sienne."""
    if client in ("atelier", "console"):
        return f"/admin/{client}/base"
    return f"/admin/clients/{client}/base"


def lire_base(porte: str, client: str, jeton: str) -> dict:
    chemin = chemin_de_base(client)
    req = urllib.request.Request(f"{porte.rstrip('/')}{chemin}",
                                 # Un user-agent nommé : Cloudflare refuse celui de urllib par défaut (erreur 1010, vu sur le banc le 29.11.2026).
                                 headers={"authorization": f"Bearer {jeton}", "user-agent": "megga-suivre-migration"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def principal(argv: list[str]) -> int:
    if len(argv) not in (5, 6):
        print(__doc__.split("Le jeton")[0], file=sys.stderr)
        return 2
    porte, client, ident, sortie = argv[1], argv[2], argv[3], argv[4]
    delai = float(argv[5]) if len(argv) == 6 else DELAI_S
    jeton = sys.stdin.readline().strip()
    if not jeton:
        raise SystemExit("le jeton d'administration est attendu sur l'entrée standard")
    journal: list[dict] = []
    vu = None
    debut = time.time()
    base: dict = {}
    while time.time() - debut < delai:
        try:
            base = lire_base(porte, client, jeton)
        except urllib.error.HTTPError as e:
            journal.append({"quand": time.time(), "lecture": f"en échec (HTTP {e.code})"})
            print(json.dumps(journal[-1], ensure_ascii=False), flush=True)
            if e.code in (401, 403, 404):
                # Rien ne changera en réessayant : le jeton ou l'adresse est faux (relecture du lot 8 : 5 heures muettes).
                print(json.dumps({"erreur": f"la route répond {e.code} : le jeton (celui de {'la console' if client == 'console' else 'la porte'}) ou l'adresse est faux"}, ensure_ascii=False), file=sys.stderr)
                break
            time.sleep(10)
            continue
        except (OSError, ValueError) as e:
            # ValueError : une réponse qui n'est pas du JSON (une page de Cloudflare), une lecture en échec comme une autre.
            journal.append({"quand": time.time(), "lecture": f"en échec ({type(e).__name__})"})
            print(json.dumps(journal[-1], ensure_ascii=False), flush=True)
            time.sleep(10)
            continue
        m = (base.get("recopie") or {}).get("migration") or {}
        if m.get("id") != ident:
            # Une autre migration (la précédente, avant que la route ne réponde) : rien à noter.
            m = {}
            if time.time() - debut >= INCONNU_S:
                print(json.dumps({"erreur": "cet identifiant de migration n'apparaît pas : mal tapé ?"}, ensure_ascii=False), file=sys.stderr)
                break
        etat = (m.get("id"), m.get("etape"), bool(m.get("lance")), bool(m.get("rapport")))
        if etat != vu:
            vu = etat
            journal.append({"quand": time.time(), "etape": m.get("etape"), "lance": m.get("lance"), "conteneur": base.get("conteneur"),
                            "gel": bool(base.get("gel")), "rapport": m.get("rapport")})
            print(json.dumps(journal[-1], ensure_ascii=False), flush=True)
        if m.get("etape") in FINIES and m.get("historise"):
            break
        time.sleep(5)
    m = (base.get("recopie") or {}).get("migration") or {}
    if m.get("id") != ident:
        m = {}
    derniere = next((h for h in reversed(base.get("migrations") or []) if h.get("id") == ident), None)
    compte_rendu = {
        "client": client, "id": ident, "date": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "porte": base.get("versions"),
        "amorce": base.get("amorce"), "etape": m.get("etape"), "genre": m.get("genre"), "lignee": m.get("lignee"),
        "copie": m.get("copie"), "verification": m.get("verification"), "retour": m.get("retour"), "raison": m.get("raison"),
        "historique": derniere, "gel": base.get("gel"), "journal": journal,
    }
    with open(sortie, "w", encoding="utf-8") as f:
        json.dump(compte_rendu, f, ensure_ascii=False, indent=1)
        f.write("\n")
    if m.get("etape") not in FINIES:
        return 2
    return 0 if m.get("etape") in ("basculee", "revenue") else 1


if __name__ == "__main__":
    sys.exit(principal(sys.argv))
