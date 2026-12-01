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

Sort 0 sous le seuil ; 1 au-dessus ; 2 sans conclusion (un fichier illisible, aucune mesure, ou moins de 20 mesures) ;
3 sous le seuil, mais avec des confirmations ratées à lire. Le 95e centile est le rang le plus proche (avec 20 mesures, la 19e).
"""

from __future__ import annotations

import json
import math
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
    r = releve(texte)
    ms = r["ms"]
    sortie: dict = {"n": len(ms), "ratees": r["ratees"], "illisibles": r["illisibles"], "seuil": SEUIL_MS}
    if not ms:
        sortie["verdict"] = "aucune ligne recopie_confirmee lisible : pas de conclusion"
        print(json.dumps(sortie, ensure_ascii=False))
        return 2
    sortie.update({"min": min(ms), "mediane": centile(ms, 0.5), "p95": centile(ms, 0.95), "max": max(ms)})
    if len(ms) < MESURES_MIN:
        sortie["verdict"] = f"moins de {MESURES_MIN} mesures : pas de conclusion, continuer à mesurer"
        code = 2
    elif sortie["p95"] > SEUIL_MS:
        sortie["verdict"] = "au-dessus du seuil : ouvrir le chantier D1 (ADR-004)"
        code = 1
    elif r["ratees"]:
        sortie["verdict"] = "sous le seuil, mais des confirmations ratées : à lire avant de conclure"
        code = 3
    else:
        sortie["verdict"] = "sous le seuil : D3 reste"
        code = 0
    print(json.dumps(sortie, ensure_ascii=False))
    return code


if __name__ == "__main__":
    sys.exit(principal(sys.argv))
