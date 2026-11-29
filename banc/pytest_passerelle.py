"""Greffon pytest du banc (phase 0, option A) : toute la suite du noyau, rejouée à travers la passerelle locale.

    PYTHONPATH=banc .venv/bin/python -m pytest -p pytest_passerelle -q

Le banc local doit tourner, sans conteneur et avec ses routes SQL locales :
    cd banc && npx wrangler dev --port 8787 --var BANC_LOCAL:1 --enable-containers=false

Chaque adresse sqlite:///<fichier> des essais devient sqlite+passerelle://127.0.0.1:8787/<objet>, un objet neuf par
fichier : les essais ne changent pas, et le noyau non plus (le moteur de la passerelle est créé ici). En fin de séance,
le greffon écrit le nombre d'appels et la distribution des temps d'aller et retour.

L'option A a été écartée le 28.11.2026 (docs/base-cloudflare/phase-0.md, section 7) : ce greffon et banc/passerelle.py
restent comme trace des mesures.
"""

import hashlib
import os
import uuid

import pytest

BANC = os.environ.get("BANC_PASSERELLE", "127.0.0.1:8787")
SEANCE = uuid.uuid4().hex[:8]


def _vers_passerelle(url: str) -> str:
    if isinstance(url, str) and url.startswith("sqlite:///"):
        objet = "e" + SEANCE + hashlib.sha256(url.encode()).hexdigest()[:16]
        return f"sqlite+passerelle://{BANC}/{objet}"
    return url


def pytest_configure(config):
    import passerelle  # noqa: F401 (enregistre le dialecte sqlite+passerelle)
    import sqlalchemy

    from noyau import stockage

    c_origine = sqlalchemy.create_engine
    m_origine = stockage.moteur

    def moteur(url):
        u = _vers_passerelle(url)
        if not u.startswith("sqlite+passerelle"):
            return m_origine(url)  # le noyau garde ses refus (adresses qui ne sont ni Postgres ni SQLite)
        with stockage._VERROU:
            if u not in stockage._MOTEURS:
                # Par la passerelle, une connexion n'est qu'une adresse : pas de pool_pre_ping (un aller et retour de plus).
                stockage._MOTEURS[u] = c_origine(u, pool_pre_ping=False)
            return stockage._MOTEURS[u]

    stockage.moteur = moteur

    def create_engine(url, *a, **k):
        u = _vers_passerelle(str(url)) if isinstance(url, str) else url
        if isinstance(u, str) and u.startswith("sqlite+passerelle"):
            k.pop("connect_args", None)
            k.pop("poolclass", None)
        return c_origine(u, *a, **k)

    sqlalchemy.create_engine = create_engine
    import sqlalchemy.engine

    sqlalchemy.engine.create_engine = create_engine


PAR_ESSAI: dict = {}


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_call(item):
    from passerelle import MESURE

    avant = MESURE.appels
    yield
    PAR_ESSAI[item.nodeid] = MESURE.appels - avant


def pytest_terminal_summary(terminalreporter):
    from passerelle import MESURE

    for nom, n in sorted(PAR_ESSAI.items(), key=lambda x: -x[1])[: int(os.environ.get("BANC_TOP", "0"))]:
        terminalreporter.write_line(f"  {n:6d} appels  {nom}")

    d = sorted(MESURE.durees)
    if not d:
        return

    def p(q):
        return d[min(len(d) - 1, int(q * len(d)))] * 1000

    terminalreporter.write_line(
        f"passerelle : {MESURE.appels} appels ; aller et retour p50 {p(0.5):.2f} ms, p95 {p(0.95):.2f} ms, p99 {p(0.99):.2f} ms ;"
        f" rollback() sans effet après écriture : {MESURE.annulations_vaines}"
    )
    for essai, pile in MESURE.ou:
        terminalreporter.write_line(f"  rollback() vain dans {essai} : {' > '.join(pile)}")
