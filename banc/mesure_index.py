"""Phase 2 : la mesure avant et après des index de 5.8 (plan de la base chez Cloudflare), sur SQLite et sur Postgres.

    .venv/bin/python -I banc/mesure_index.py <dossier de travail> [adresse Postgres locale] > mesure.json

Des données fabriquées (aucune donnée de client), à l'échelle d'un gros client sur plusieurs années : 200 000 messages du
fil (dont 20 000 d'une même personne), 50 000 rappels passés et 20 en attente, 300 000 lignes du journal. Pour chaque
requête d'un tour qui touche ces tables : son plan et sa durée médiane (sur 200 passages), avec les index d'avant
(ceux de SQLAlchemy, index=True) puis avec ceux de 5.8. Postgres : seulement une base d'essai locale, jamais Neon.
"""

import json
import random
import statistics
import sys
import time
import uuid
from pathlib import Path

from sqlalchemy import create_engine, text

AVANT = {
    "megga_fil": ["CREATE INDEX ix_fil_personne ON {s}megga_fil (personne)", "CREATE INDEX ix_fil_quand ON {s}megga_fil (quand)"],
    "megga_rappels": ["CREATE INDEX ix_rappels_personne ON {s}megga_rappels (personne)",
                      "CREATE INDEX ix_rappels_quand ON {s}megga_rappels (quand)"],
    "megga_journal": ["CREATE INDEX ix_journal_quand ON {s}megga_journal (quand)"],
}
APRES = {
    "megga_fil": ["CREATE INDEX ix_fil_personne_quand ON {s}megga_fil (personne, quand)"],
    "megga_rappels": ["CREATE INDEX ix_rappels_personne ON {s}megga_rappels (personne)",
                      "CREATE INDEX ix_rappels_attente ON {s}megga_rappels (quand) WHERE etat = 'attente'"],
    "megga_journal": ["CREATE INDEX ix_journal_quand_genre ON {s}megga_journal (quand, genre)"],
}
MAINTENANT = 1_800_000_000.0
LOURD = "+41790000000"
REQUETES = {
    # Fil.messages : le fil relu à chaque tour (TenueDuFil), la personne la plus bavarde
    "fil.messages": ("SELECT quand, sens, genre, texte FROM {s}megga_fil WHERE personne = :p ORDER BY quand DESC, id DESC LIMIT 80",
                     {"p": LOURD}),
    # Rappels.echus et Rappels.prochain : à chaque passage des rappels (l'alarme de la porte)
    "rappels.echus": ("SELECT * FROM {s}megga_rappels WHERE etat = 'attente' AND quand <= :t ORDER BY quand", {"t": MAINTENANT}),
    "rappels.prochain": ("SELECT min(quand) FROM {s}megga_rappels WHERE etat = 'attente'", {}),
    # Rappels.lister : le Contexte de chaque tour
    "rappels.lister": ("SELECT * FROM {s}megga_rappels WHERE personne = :p AND etat IN ('attente', 'differe') ORDER BY quand", {"p": LOURD}),
    # Journal : la purge à chaque passage des rappels, et les lectures du suivi
    "journal.purger": ("SELECT count(*) FROM {s}megga_journal WHERE quand < :t", {"t": MAINTENANT - 90 * 86400}),
    "journal.valeurs": ("SELECT quantite FROM {s}megga_journal WHERE genre = 'delai_reponse' AND quand >= :t ORDER BY quand DESC LIMIT 5000",
                        {"t": MAINTENANT - 86400}),
    "journal.alertes": ("SELECT quand, genre, detail FROM {s}megga_journal WHERE quand >= :t AND genre IN ('tour_echec', 'envoi_echec') "
                        "ORDER BY quand DESC LIMIT 100", {"t": MAINTENANT - 86400}),
}


def creer(e, s: str, index: dict) -> None:
    with e.begin() as c:
        for t in ("megga_fil", "megga_rappels", "megga_journal"):
            c.execute(text(f"DROP TABLE IF EXISTS {s}{t}"))
        c.execute(text(f"CREATE TABLE {s}megga_fil (id VARCHAR(32) PRIMARY KEY, personne VARCHAR(80) NOT NULL, quand FLOAT NOT NULL, "
                       "sens VARCHAR(8) NOT NULL, genre VARCHAR(12) NOT NULL, texte TEXT NOT NULL)"))
        c.execute(text(f"CREATE TABLE {s}megga_rappels (id VARCHAR(36) PRIMARY KEY, personne VARCHAR(80) NOT NULL, quand FLOAT NOT NULL, "
                       "texte VARCHAR(500) NOT NULL, etat VARCHAR(10) NOT NULL, cree FLOAT NOT NULL)"))
        c.execute(text(f"CREATE TABLE {s}megga_journal (id VARCHAR(32) PRIMARY KEY, quand FLOAT NOT NULL, genre VARCHAR(30) NOT NULL, "
                       "quantite FLOAT NOT NULL, detail VARCHAR(200) NOT NULL)"))
    hasard = random.Random(28112026)
    personnes = [LOURD] * 20 + [f"+4179{i:07d}" for i in range(1, 181)]
    with e.begin() as c:
        lot = []
        for i in range(200_000):
            p = LOURD if i < 20_000 else hasard.choice(personnes[20:])
            lot.append({"id": uuid.UUID(int=hasard.getrandbits(128)).hex, "personne": p, "quand": MAINTENANT - hasard.random() * 3 * 365 * 86400,
                        "sens": "recu", "genre": "texte", "texte": "x" * 120})
            if len(lot) == 5000:
                c.execute(text(f"INSERT INTO {s}megga_fil VALUES (:id, :personne, :quand, :sens, :genre, :texte)"), lot)
                lot = []
        lot = [{"id": uuid.UUID(int=hasard.getrandbits(128)).hex, "personne": hasard.choice(personnes), "quand": MAINTENANT - hasard.random() * 3 * 365 * 86400,
                "texte": "rappel", "etat": "envoye", "cree": 0.0} for _ in range(50_000)]
        lot += [{"id": uuid.UUID(int=hasard.getrandbits(128)).hex, "personne": hasard.choice(personnes), "quand": MAINTENANT + hasard.random() * 86400 - 3600,
                 "texte": "rappel", "etat": "attente", "cree": 0.0} for _ in range(20)]
        for k in range(0, len(lot), 5000):
            c.execute(text(f"INSERT INTO {s}megga_rappels VALUES (:id, :personne, :quand, :texte, :etat, :cree)"), lot[k:k + 5000])
        genres = ["delai_reponse", "delai_lecture", "tour_echec", "envoi_echec", "voix"] + ["tour"] * 15
        for k in range(0, 300_000, 5000):
            c.execute(text(f"INSERT INTO {s}megga_journal VALUES (:id, :quand, :genre, :q, '')"),
                      [{"id": uuid.UUID(int=hasard.getrandbits(128)).hex, "quand": MAINTENANT - hasard.random() * 180 * 86400,
                        "genre": hasard.choice(genres), "q": hasard.random() * 10} for _ in range(5000)])
    with e.begin() as c:
        for ordres in index.values():
            for o in ordres:
                c.execute(text(o.format(s=s)))
        c.execute(text("ANALYZE"))


def plan(e, sql: str, p: dict) -> list[str]:
    with e.connect() as c:
        if e.dialect.name == "sqlite":
            return [l[3] for l in c.execute(text("EXPLAIN QUERY PLAN " + sql), p)]
        return [l[0] for l in c.execute(text("EXPLAIN (COSTS OFF) " + sql), p)]


def duree(e, sql: str, p: dict, n: int = 200) -> float:
    with e.connect() as c:
        c.execute(text(sql), p).fetchall()  # en cache
        mesures = []
        for _ in range(n):
            t0 = time.perf_counter()
            c.execute(text(sql), p).fetchall()
            mesures.append((time.perf_counter() - t0) * 1000)
    return round(statistics.median(mesures), 3)


def mesurer(e, s: str) -> dict:
    sortie = {}
    for nom, index in (("avant", AVANT), ("apres", APRES)):
        creer(e, s, index)
        sortie[nom] = {r: {"plan": plan(e, sql.format(s=s), p), "mediane_ms": duree(e, sql.format(s=s), p)} for r, (sql, p) in REQUETES.items()}
    return sortie


if __name__ == "__main__":
    dossier = Path(sys.argv[1])
    resultat = {"date": time.strftime("%Y-%m-%d"), "sqlite": mesurer(create_engine(f"sqlite:///{dossier / 'index.db'}"), "")}
    if len(sys.argv) > 2:
        pg = create_engine(sys.argv[2].replace("postgresql://", "postgresql+psycopg://", 1))
        with pg.begin() as c:
            c.execute(text("CREATE SCHEMA IF NOT EXISTS mesure"))
        resultat["postgres"] = mesurer(pg, "mesure.")
        with pg.begin() as c:
            c.execute(text("DROP SCHEMA mesure CASCADE"))
    print(json.dumps(resultat, ensure_ascii=False, indent=1))
