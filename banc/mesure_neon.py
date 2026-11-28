"""Phase 0 : les volumes des bases Neon, en lecture seule (plan, section 7 ; prompt, phase 0, point 1).

    .venv/bin/python banc/mesure_neon.py <fichier .env.local> [sortie.json]

L'adresse est lue dans le fichier sans jamais s'afficher. Chaque session est ouverte en lecture seule
(default_transaction_read_only), avec un délai par instruction. Ne sort que des noms de bases et de tables, des
comptes et des tailles : jamais une ligne, un texte ou un paramètre.
"""

import json
import sys
import time
from urllib.parse import urlsplit, urlunsplit

import psycopg

OPTIONS = "-c default_transaction_read_only=on -c statement_timeout=60000"


def adresse(fichier: str) -> str:
    v = {}
    for l in open(fichier, encoding="utf-8"):
        if "=" in l and not l.lstrip().startswith("#"):
            k, x = l.split("=", 1)
            v[k.strip()] = x.strip().strip('"').strip("'")
    return v.get("DATABASE_URL_UNPOOLED") or v["DATABASE_URL"]


def vers_base(url: str, base: str) -> str:
    p = urlsplit(url)
    return urlunsplit((p.scheme, p.netloc, "/" + base, p.query, p.fragment))


def connecter(url: str):
    c = psycopg.connect(url, options=OPTIONS, connect_timeout=30, autocommit=True)
    assert c.execute("SHOW default_transaction_read_only").fetchone()[0] == "on"
    return c


def existe(c, schema, table) -> bool:
    return c.execute("SELECT to_regclass(%s) IS NOT NULL", (f'"{schema}"."{table}"',)).fetchone()[0]


def mesurer(c) -> dict:
    r = {"octets_base": c.execute("SELECT pg_database_size(current_database())").fetchone()[0]}
    r["tables"] = [
        {"schema": s, "table": t, "lignes_estimees": n, "octets": o}
        for s, t, n, o in c.execute(
            "SELECT schemaname, relname, n_live_tup, pg_total_relation_size(relid) FROM pg_stat_user_tables ORDER BY 4 DESC"
        ).fetchall()
    ]
    if existe(c, "ai", "agno_runs"):
        n, comp, texte, maxi = c.execute(
            "SELECT count(*), avg(pg_column_size(run_data)), avg(octet_length(run_data::text)), max(octet_length(run_data::text)) FROM ai.agno_runs"
        ).fetchone()
        r["agno_runs"] = {"lignes": n, "run_data_moyen_compresse": float(comp or 0), "run_data_moyen_texte": float(texte or 0), "run_data_max_texte": maxi or 0}
        cols = {x[0] for x in c.execute("SELECT column_name FROM information_schema.columns WHERE table_schema='ai' AND table_name='agno_runs'")}
        if "created_at" in cols:
            jours = c.execute(
                "SELECT to_char(to_timestamp(created_at), 'YYYY-MM-DD') AS j, count(*) FROM ai.agno_runs "
                "WHERE created_at > extract(epoch FROM now() - interval '30 days') GROUP BY 1 ORDER BY 1"
            ).fetchall()
            r["tours_par_jour_30j"] = {j: n for j, n in jours}
            premier = c.execute("SELECT min(created_at) FROM ai.agno_runs").fetchone()[0]
            r["premier_tour"] = time.strftime("%Y-%m-%d", time.gmtime(premier)) if premier else None
    for t in ("agno_sessions", "agno_memories", "megga_fil", "megga_journal"):
        if existe(c, "ai", t):
            r.setdefault("comptes", {})[t] = c.execute(f'SELECT count(*) FROM ai."{t}"').fetchone()[0]
    return r


def main():
    url = adresse(sys.argv[1])
    with connecter(url) as c:
        bases = [b for (b,) in c.execute("SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres' ORDER BY 1")]
    sortie = {"quand": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "bases": {}}
    for b in bases:
        debut = time.perf_counter()
        try:
            with connecter(vers_base(url, b)) as c:
                sortie["bases"][b] = mesurer(c)
        except Exception as e:  # une base inaccessible : son nom et le genre d'erreur, jamais le message (il peut porter l'adresse)
            sortie["bases"][b] = {"erreur": type(e).__name__}
        sortie["bases"][b]["duree_s"] = round(time.perf_counter() - debut, 2)
    texte = json.dumps(sortie, ensure_ascii=False, indent=1)
    if len(sys.argv) > 2:
        open(sys.argv[2], "w", encoding="utf-8").write(texte)
    print(texte)


if __name__ == "__main__":
    main()
