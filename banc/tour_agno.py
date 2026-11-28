"""Banc (phase 0) : combien d'instructions SQL un tour d'Agno fait à travers la passerelle, et en combien de temps.

    PYTHONPATH=banc:.:tests .venv/bin/python banc/tour_agno.py [nombre de tours]

Le modèle est un faux serveur (aucun appel à Claude). Le banc local doit tourner, avec ses routes SQL locales :
    cd banc && npx wrangler dev --port 8787 --var BANC_LOCAL:1 --enable-containers=false
"""

import asyncio
import json
import statistics
import sys
import time
import uuid

import httpx2 as httpx
from agno.db.sqlite import SqliteDb
from passerelle import MESURE
from sqlalchemy import create_engine

from noyau.agent import construire, modele
from test_lot3 import conf

REPONSE = {"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-sonnet-5-5", "stop_reason": "end_turn",
           "content": [{"type": "text", "text": "Bonjour."}], "usage": {"input_tokens": 10, "output_tokens": 2}}


def main(tours: int):
    url = f"sqlite+passerelle://127.0.0.1:8787/tour{uuid.uuid4().hex[:8]}"
    m = modele("claude-sonnet-5-5", {"ANTHROPIC_API_KEY": "cle-d-essai"}, cache=True)
    m.http_client = httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(200, json=REPONSE)))

    async def contexte(personne):
        return "rien"

    moteur = create_engine(url, pool_pre_ping=False)
    agent = construire(conf(), SqliteDb(db_engine=moteur), {}, principal=m, contexte=contexte)
    appels, durees_sql, durees_tour = [], [], []

    async def jouer():
        for i in range(tours):
            a0, s0, t0 = MESURE.appels, sum(MESURE.durees), time.perf_counter()
            await agent.arun(f"Message {i}", user_id="41790000000", session_id="s")
            appels.append(MESURE.appels - a0)
            durees_sql.append((sum(MESURE.durees) - s0) * 1000)
            durees_tour.append((time.perf_counter() - t0) * 1000)

    asyncio.run(jouer())
    print(json.dumps({
        "tours": tours,
        "instructions_par_tour": {"premier": appels[0], "mediane": statistics.median(appels), "max": max(appels)},
        "temps_sql_par_tour_ms": {"mediane": round(statistics.median(durees_sql), 1), "max": round(max(durees_sql), 1)},
        "taille_base_octets": moteur.raw_connection().driver_connection.sante()["taille_octets"],
    }, ensure_ascii=False))


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 20)
