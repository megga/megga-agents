"""Le seuil du recours de l'ADR-004 pour la console (décision 3 du lot 7 de la phase 6, Julien, 01.12.2026) : une seconde au
95e centile pour la confirmation seule, mesurée par le champ `ms` des lignes `recopie_confirmee` du journal de la console
(console/src/lib/donnees/recopie.ts). Au-dessus, le chantier D1 s'ouvre ; en dessous, D3 (la recopie confirmée) reste.

    .venv/bin/python -I scripts/seuil_confirmations.py <journal exporté>     (ou sur l'entrée standard)

Le journal : les lignes exportées des journaux du Worker megga-console (tableau de bord de Cloudflare, Observability, la
requête `evt = "recopie_confirmee" OR evt = "recopie_non_confirmee"`, « Export » en JSON), ou la sortie de
`wrangler tail --format json`. L'outil accepte une ligne JSON par enregistrement, un tableau JSON d'enregistrements, ou la
réponse de l'API d'observabilité ; l'événement peut être posé tel quel ou dans un champ de message, une ou plusieurs fois
dans le même enregistrement : il compte une fois.

Il compte aussi les confirmations ratées (`recopie_non_confirmee` : la recopie n'a pas confirmé dans les 10 s, le geste a
reçu 503). Elles n'entrent pas dans le centile (la décision 3 ne nomme que les lignes `recopie_confirmee`) : elles se lisent
à part, et Julien décide de ce qu'elles valent. Ne sort que des comptes et des durées (ni txid, ni heure, ni adresse) : la
sortie peut se verser dans `docs/base-cloudflare/mesures/`, jamais l'export brut (le dépôt est public).

Il lit aussi l'état de la console, `GET /admin/console/base` enregistré tel quel (`console "$CONSOLE/admin/console/base" >
etat-console.json`) : le cumul du relevé des confirmations (`sli.confirmations.cumul`, que la veille de l'objet tient, le journal
des conteneurs n'arrivant pas chez Cloudflare). Son 95e centile est lu à la borne haute de son seau (une borne tombe juste
sur 1000 ms) : la conclusion au seuil est la même qu'avec chaque mesure.

Sort 0 sous le seuil ; 1 au-dessus ; 2 sans conclusion (un fichier illisible, aucune mesure, ou moins de 20 mesures) ;
3 sous le seuil, mais avec des confirmations ratées à lire ; 4 des confirmations ratées sans aucune réussie (un signal, pas
une absence de données : à lire avant tout). Le 95e centile est le rang le plus proche (avec 20 mesures, la 19e).
"""

from __future__ import annotations

import json
import math
import re
import sys
from typing import Any, Iterator

SEUIL_MS = 1000.0
MESURES_MIN = 20
CONFIRMEE = "recopie_confirmee"
RATEE = "recopie_non_confirmee"


def evenements(o: Any) -> Iterator[dict]:
    """Les événements de la recopie (confirmés ou ratés), où qu'ils soient dans un enregistrement (un texte JSON compris)."""
    if isinstance(o, dict):
        if o.get("evt") in (CONFIRMEE, RATEE):
            yield o
            return
        for v in o.values():
            yield from evenements(v)
    elif isinstance(o, list):
        for v in o:
            yield from evenements(v)
    elif isinstance(o, str) and "recopie_" in o:
        try:
            yield from evenements(json.loads(o))
        except ValueError:
            pass


def enregistrements(texte: str) -> list[Any]:
    """Les enregistrements de l'export : une ligne chacun, les éléments d'un tableau, ou les événements de la réponse de l'API."""
    try:
        racine = json.loads(texte)
    except ValueError:
        racine = None
    if racine is None:
        lignes = []
        for ligne in texte.splitlines():
            ligne = ligne.strip()
            if not ligne:
                continue
            try:
                lignes.append(json.loads(ligne))
            except ValueError:
                lignes.append(ligne)
        return lignes
    if isinstance(racine, list):
        return racine
    if isinstance(racine, dict):
        api = ((racine.get("result") or {}).get("events") or {}).get("events")
        if isinstance(api, list):
            return api
    return [racine]


def releve(texte: str) -> dict:
    """Les mesures (`ms` des confirmations) et les comptes ; un même événement répété dans un enregistrement compte une fois."""
    ms: list[float] = []
    ratees = illisibles = 0
    for e in enregistrements(texte):
        vus: set[str] = set()
        for ev in evenements(e):
            cle = json.dumps(ev, sort_keys=True, ensure_ascii=False)
            if cle in vus:
                continue
            vus.add(cle)
            if ev.get("evt") == RATEE:
                ratees += 1
                continue
            v = ev.get("ms")
            if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and v >= 0:
                ms.append(float(v))
            else:
                illisibles += 1
    return {"ms": ms, "ratees": ratees, "illisibles": illisibles}


def cumul_de_l_etat(texte: str) -> dict | None:
    """Le cumul du relevé des confirmations dans l'état de la console (`sli.confirmations.cumul`), ou None si ce n'en est pas un."""
    try:
        racine = json.loads(texte)
    except ValueError:
        return None
    cumul = racine
    for cle in ("sli", "confirmations", "cumul"):
        cumul = cumul.get(cle) if isinstance(cumul, dict) else None
    if not isinstance(cumul, dict):
        return None
    nombre = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and v >= 0  # noqa: E731
    n, ratees, p95, maxi = cumul.get("n"), cumul.get("ratees"), cumul.get("p95_ms"), cumul.get("max_ms")
    if not (isinstance(n, int) and nombre(n) and isinstance(ratees, int) and nombre(ratees)):
        return None
    if n and not (nombre(p95) and nombre(maxi)):
        return None
    depuis = cumul.get("depuis")
    if not (isinstance(depuis, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", depuis)):
        depuis = None
    return {"n": n, "ratees": ratees, "p95": float(p95) if n else None, "max": float(maxi) if n else None, "depuis": depuis}


def est_un_etat(texte: str) -> bool:
    """Un état de la console (une racine qui porte `sli`), qu'il ait un relevé des confirmations ou non."""
    try:
        racine = json.loads(texte)
    except ValueError:
        return False
    return isinstance(racine, dict) and "sli" in racine


def verdict(sortie: dict, n: int, p95: float, ratees: int) -> int:
    """Le verdict d'un relevé d'au moins une mesure, écrit dans `sortie` ; rend le code de sortie."""
    if n < MESURES_MIN:
        sortie["verdict"] = f"moins de {MESURES_MIN} mesures : pas de conclusion, continuer à mesurer"
        return 2
    if p95 > SEUIL_MS:
        sortie["verdict"] = "au-dessus du seuil : ouvrir le chantier D1 (ADR-004)"
        return 1
    if ratees:
        sortie["verdict"] = "sous le seuil, mais des confirmations ratées : à lire avant de conclure"
        return 3
    sortie["verdict"] = "sous le seuil : D3 reste"
    return 0


RATEES_SEULES = "des confirmations ratées, aucune réussie : à lire avant tout, le seuil ne se mesure pas"


def mesures(texte: str) -> list[float]:
    return releve(texte)["ms"]


def centile(xs: list[float], p: float) -> float:
    s = sorted(xs)
    return s[max(0, math.ceil(p * len(s)) - 1)]


def principal(argv: list[str]) -> int:
    if len(argv) > 2:
        print(__doc__.split("Le journal")[0], file=sys.stderr)
        return 2
    try:
        texte = open(argv[1], encoding="utf-8").read() if len(argv) == 2 else sys.stdin.read()
    except (OSError, UnicodeDecodeError) as e:
        print(json.dumps({"n": 0, "verdict": f"journal illisible ({type(e).__name__}) : pas de conclusion"}, ensure_ascii=False))
        return 2
    etat = cumul_de_l_etat(texte)
    if etat is not None:
        sortie = {"source": "etat", "depuis": etat["depuis"], "n": etat["n"], "ratees": etat["ratees"], "seuil": SEUIL_MS}
        if not etat["n"]:
            sortie["verdict"] = RATEES_SEULES if etat["ratees"] else "aucune confirmation au relevé : pas de conclusion"
            print(json.dumps(sortie, ensure_ascii=False))
            return 4 if etat["ratees"] else 2
        sortie.update({"p95": etat["p95"], "max": etat["max"]})
        code = verdict(sortie, etat["n"], etat["p95"], etat["ratees"])
        print(json.dumps(sortie, ensure_ascii=False))
        return code
    if est_un_etat(texte):
        print(json.dumps({"source": "etat", "n": 0, "verdict": "état sans relevé des confirmations lisible : pas de conclusion"}, ensure_ascii=False))
        return 2
    r = releve(texte)
    ms = r["ms"]
    sortie: dict = {"n": len(ms), "ratees": r["ratees"], "illisibles": r["illisibles"], "seuil": SEUIL_MS}
    if not ms:
        sortie["verdict"] = RATEES_SEULES if r["ratees"] else "aucune ligne recopie_confirmee lisible : pas de conclusion"
        print(json.dumps(sortie, ensure_ascii=False))
        return 4 if r["ratees"] else 2
    sortie.update({"min": min(ms), "mediane": centile(ms, 0.5), "p95": centile(ms, 0.95), "max": max(ms)})
    code = verdict(sortie, len(ms), sortie["p95"], r["ratees"])
    print(json.dumps(sortie, ensure_ascii=False))
    return code


if __name__ == "__main__":
    sys.exit(principal(sys.argv))
