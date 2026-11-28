"""Phase 2 : les attentes de verrou, et l'effet de BEGIN IMMEDIATE sur la boucle asyncio (plan de la base chez Cloudflare,
2.3 et 5.7). Aucune donnée de client : des écritures fabriquées, sur un fichier SQLite local et, si on le donne, un
Postgres local (jamais Neon).

    .venv/bin/python banc/mesure_verrous.py <dossier> [binaire litestream] [adresse Postgres locale] > mesure.json

Trois mesures, chacune pendant DUREE secondes :
  1. contention : FILS fils écrivent en même temps par nos classes (le fil, un état, la mise à jour d'un abonnement
     lu puis écrit) ; durée de chaque transaction, et sous SQLite l'attente de BEGIN IMMEDIATE (stockage.ATTENTES) ;
  2. boucle : une boucle asyncio qui écrit comme Agno (upsert_run, en synchrone, sur la boucle) à chaque tour, pendant
     qu'un fil écrit à côté comme le noyau (asyncio.to_thread) ; le retard de la boucle relevé toutes les 10 ms ;
  3. la même boucle, Litestream recopiant la base (une recopie dans un dossier local, sync-interval d'une seconde).
"""

import asyncio
import json
import os
import shutil
import statistics
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

DUREE = 15.0
FILS = 4


def quantiles(valeurs: list[float]) -> dict:
    if not valeurs:
        return {"n": 0}
    v = sorted(valeurs)
    q = lambda p: round(v[min(len(v) - 1, int(p * len(v)))] * 1000, 3)  # noqa: E731
    return {"n": len(v), "p50_ms": q(0.50), "p95_ms": q(0.95), "p99_ms": q(0.99), "max_ms": round(v[-1] * 1000, 3)}


def contention(url: str) -> dict:
    from atelier.forfaits import Abonnement, Abonnements
    from noyau import stockage

    stockage.migrer(url)
    fil, etats, abonnements = stockage.Fil(url), stockage.Etats(url), Abonnements(url)
    abonnements.regler("exemple", Abonnement(forfait="essentiel", debut="2026-11-01"))
    abonnements.ecrire_stripe("exemple", {"n": 0})
    stockage.ATTENTES = []
    durees, fusions, fin = [], [], time.monotonic() + DUREE

    def ecrire(k: int):
        i = 0
        while time.monotonic() < fin:
            t0 = time.perf_counter()
            if i % 3 == 0:
                fil.noter(f"+4179000000{k}", "recu", "texte", "x" * 200)
            elif i % 3 == 1:
                etats.ecrire(f"+4179000000{k}", "brouillon", {"i": i, "texte": "y" * 500})
            else:
                abonnements.fusionner_stripe("exemple", lambda a: {"n": int(a.get("n", 0)) + 1})
                fusions.append(1)
            durees.append(time.perf_counter() - t0)
            i += 1

    fils = [threading.Thread(target=ecrire, args=(k,)) for k in range(FILS)]
    for f in fils:
        f.start()
    for f in fils:
        f.join()
    attentes, stockage.ATTENTES = stockage.ATTENTES, None
    n = abonnements.stripe("exemple")["n"]
    return {"transactions": quantiles(durees), "attente_begin_immediate": quantiles(attentes) if url.startswith("sqlite") else None,
            "par_seconde": round(len(durees) / DUREE, 1), "fusions_faites": len(fusions), "fusions_comptees": n}


def boucle(url: str, voisin: bool, cadence: float = 0.0) -> dict:
    """La boucle écrit un tour d'Agno toutes les 50 ms ; un fil voisin écrit par nos classes (s'il y en a un), sans répit
    (cadence nulle : la saturation) ou une écriture toutes les `cadence` secondes (une charge plausible, déjà haute)."""
    from agno.run.agent import RunOutput
    from agno.run.base import RunStatus
    from agno.session import AgentSession

    from noyau import stockage

    stockage.migrer(url)
    db = stockage.base_agno(url)
    session = f"s-{uuid.uuid4().hex[:6]}"
    db.upsert_session(AgentSession(session_id=session, agent_id="agent", user_id="+41790000000", created_at=int(time.time())))
    fil = stockage.Fil(url)
    stockage.ATTENTES = []
    arret = threading.Event()

    def voisin_ecrit():
        while not arret.is_set():
            fil.noter("+41790000001", "recu", "texte", "z" * 300)
            if cadence:
                arret.wait(cadence)

    retards, ecritures = [], []

    async def principal():
        fin = time.monotonic() + DUREE

        async def battre():
            while time.monotonic() < fin:
                t0 = time.perf_counter()
                await asyncio.sleep(0.01)
                retards.append(max(0.0, time.perf_counter() - t0 - 0.01))

        async def agno():
            while time.monotonic() < fin:
                t0 = time.perf_counter()
                db.upsert_run(RunOutput(run_id=uuid.uuid4().hex, session_id=session, agent_id="agent", user_id="+41790000000",
                                        content="r" * 2000, status=RunStatus.completed), session_id=session, user_id="+41790000000")
                ecritures.append(time.perf_counter() - t0)
                await asyncio.sleep(0.05)

        await asyncio.gather(battre(), agno())

    f = threading.Thread(target=voisin_ecrit) if voisin else None
    if f:
        f.start()
    try:
        asyncio.run(principal())
    finally:
        arret.set()
        if f:
            f.join()
    attentes, stockage.ATTENTES = stockage.ATTENTES, None
    return {"retard_boucle": quantiles(retards), "ecriture_agno_sur_la_boucle": quantiles(ecritures),
            "attente_begin_immediate_du_voisin": quantiles(attentes) if url.startswith("sqlite") else None}


def avec_litestream(dossier: Path, binaire: str, cadence: float = 0.0) -> dict:
    # Une base et une recopie à chaque mesure : un moteur déjà ouvert sur un fichier effacé écrirait dans le vide.
    nom = f"litestream-{int(cadence * 1000)}"
    base, recopie = dossier / f"{nom}.db", dossier / f"recopie-{nom}"
    conf = dossier / f"{nom}.yml"
    conf.write_text(f"dbs:\n  - path: {base}\n    monitor-interval: 1s\n    replica:\n      type: file\n      path: {recopie}\n"
                    f"      sync-interval: 1s\n", encoding="utf-8")
    from noyau import stockage

    url = f"sqlite:///{base}"
    stockage.migrer(url)  # la base existe avant que Litestream ne la suive
    p = subprocess.Popen([binaire, "replicate", "-config", str(conf)], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    try:
        time.sleep(2)
        if p.poll() is not None:
            raise RuntimeError("Litestream s'est arrêté : " + p.stderr.read().decode()[-300:])
        r = boucle(url, voisin=True, cadence=cadence)
    finally:
        p.terminate()
        p.wait(30)
    r["fichiers_recopies"] = sum(1 for _ in recopie.rglob("*.ltx"))
    return r


if __name__ == "__main__":
    dossier = Path(sys.argv[1])
    shutil.rmtree(dossier, ignore_errors=True)  # un dossier de travail à lui : tout ce qu'il contient s'efface
    dossier.mkdir(parents=True)
    litestream = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] else None
    pg = sys.argv[3] if len(sys.argv) > 3 else None
    sortie = {"date": time.strftime("%Y-%m-%d"), "duree_s": DUREE, "fils": FILS}
    sortie["sqlite"] = {"contention": contention(f"sqlite:///{dossier / 'contention.db'}"),
                        "boucle_seule": boucle(f"sqlite:///{dossier / 'boucle-seule.db'}", voisin=False),
                        "boucle_avec_voisin": boucle(f"sqlite:///{dossier / 'boucle.db'}", voisin=True),
                        "boucle_avec_voisin_20_par_s": boucle(f"sqlite:///{dossier / 'boucle-20.db'}", voisin=True, cadence=0.05)}
    if litestream:
        os.environ["MEGGA_RECOPIE"] = "1"  # wal_autocheckpoint=0 : Litestream mène les points de contrôle, comme dans le conteneur
        sortie["sqlite"]["boucle_avec_voisin_et_litestream"] = avec_litestream(dossier, litestream)
        sortie["sqlite"]["boucle_avec_voisin_20_par_s_et_litestream"] = avec_litestream(dossier, litestream, cadence=0.05)
        del os.environ["MEGGA_RECOPIE"]
    if pg:
        sortie["postgres"] = {"contention": contention(pg), "boucle_avec_voisin": boucle(pg, voisin=True)}
    print(json.dumps(sortie, ensure_ascii=False, indent=1))
