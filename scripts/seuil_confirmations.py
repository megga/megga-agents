"""Le seuil du recours de l'ADR-004 pour la console (décision 3 du lot 7 de la phase 6, Julien, 01.12.2026) : une seconde au
95e centile pour la confirmation seule, mesurée par le champ `ms` des lignes `recopie_confirmee` du journal de la console
(console/src/lib/donnees/recopie.ts). Au-dessus, le chantier D1 s'ouvre ; en dessous, D3 (la recopie confirmée) reste.

    .venv/bin/python -I scripts/seuil_confirmations.py <journal exporté>     (ou sur l'entrée standard)

Le journal : les lignes exportées des journaux du Worker megga-console (tableau de bord de Cloudflare, Observability, la
requête `evt = recopie_confirmee`, « Export » en JSON), ou la sortie de `wrangler tail --format json`. L'outil accepte une
ligne JSON par événement, un tableau JSON, et l'événement posé tel quel ou dans un champ de message (`message`, `$metadata`,
`logs`). Il ne garde que `ms` : rien d'autre ne sort (ni txid, ni heure, ni adresse).

Sort 0 sous le seuil, 1 au-dessus, 2 sans aucune mesure. Le 95e centile est le rang le plus proche (avec 20 mesures, la 19e).
"""

from __future__ import annotations

import json
import math
import sys
from typing import Any, Iterator

SEUIL_MS = 1000.0


def evenements(o: Any) -> Iterator[dict]:
    """Les objets `recopie_confirmee`, où qu'ils soient dans ce que l'export a rendu (un texte JSON compris)."""
    if isinstance(o, dict):
        if o.get("evt") == "recopie_confirmee":
            yield o
            return
        for v in o.values():
            yield from evenements(v)
    elif isinstance(o, list):
        for v in o:
            yield from evenements(v)
    elif isinstance(o, str) and "recopie_confirmee" in o:
        try:
            yield from evenements(json.loads(o))
        except ValueError:
            pass


def mesures(texte: str) -> list[float]:
    try:
        racine = [json.loads(texte)]
    except ValueError:
        racine = []
        for ligne in texte.splitlines():
            ligne = ligne.strip()
            if not ligne:
                continue
            try:
                racine.append(json.loads(ligne))
            except ValueError:
                racine.append(ligne)
    ms = []
    for e in evenements(racine):
        v = e.get("ms")
        if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and v >= 0:
            ms.append(float(v))
    return ms


def centile(xs: list[float], p: float) -> float:
    s = sorted(xs)
    return s[max(0, math.ceil(p * len(s)) - 1)]


def principal(argv: list[str]) -> int:
    if len(argv) > 2:
        print(__doc__.split("Le journal")[0], file=sys.stderr)
        return 2
    texte = open(argv[1], encoding="utf-8").read() if len(argv) == 2 else sys.stdin.read()
    ms = mesures(texte)
    if not ms:
        print(json.dumps({"n": 0, "verdict": "aucune ligne recopie_confirmee"}, ensure_ascii=False))
        return 2
    r = {"n": len(ms), "min": min(ms), "mediane": centile(ms, 0.5), "p95": centile(ms, 0.95), "max": max(ms), "seuil": SEUIL_MS}
    r["verdict"] = "sous le seuil : D3 reste" if r["p95"] <= SEUIL_MS else "au-dessus du seuil : ouvrir le chantier D1 (ADR-004)"
    print(json.dumps(r, ensure_ascii=False))
    return 0 if r["p95"] <= SEUIL_MS else 1


if __name__ == "__main__":
    sys.exit(principal(sys.argv))
