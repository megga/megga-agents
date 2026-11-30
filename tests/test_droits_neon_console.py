"""Le mode « console » du droit d'écriture sur une base Neon (scripts/droits_neon_console.py ; phase 6, lot 6 ; ADR-018).

Sur un Postgres local (TEST_POSTGRES_URL, jamais Neon) qui joue la base Neon de la console : une base neuve, à un rôle neuf
qui la possède et n'est pas superutilisateur (test_migration.BaseNeon), qui porte les tables de la garde. L'adresse passe
par l'entrée standard, comme Julien la tape en masqué ; elle ne sort jamais.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool

from noyau import migration

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
pytestmark = pytest.mark.skipif(not os.environ.get("TEST_POSTGRES_URL"), reason="TEST_POSTGRES_URL absent (un Postgres local, jamais Neon)")

GARDE = ("user", "session", "account", "verification", "twoFactor", "passkey", "admin_semis")


@pytest.fixture
def neon():
    from test_migration import BaseNeon

    b = BaseNeon()
    yield b
    b.fermer()


def _executer(url: str, *ordres: str) -> None:
    e = create_engine(migration._postgres(url), poolclass=NullPool)
    try:
        with e.begin() as c:
            for o in ordres:
                c.execute(text(o))
    finally:
        e.dispose()


def lancer(action: str, adresse: str) -> tuple[int, dict, str]:
    p = subprocess.run([sys.executable, "-I", "scripts/droits_neon_console.py", action], input=adresse + "\n", capture_output=True, text=True,
                       cwd=RACINE, timeout=60)
    sortie = p.stdout + p.stderr
    return p.returncode, (json.loads(p.stdout.strip().splitlines()[-1]) if p.stdout.strip() else {}), sortie


def test_retirer_puis_rendre_le_droit_d_ecriture_de_la_console(neon):
    _executer(neon.url, *[f'CREATE TABLE "{t}" (id text PRIMARY KEY)' for t in GARDE])
    code, r, sortie = lancer("lire", neon.url)
    assert code == 0 and r["console_conforme"] and r["lecture_seule"] is False, r
    # Une session ouverte (la console qui tourne encore) : « retirer » la ferme.
    gardee = create_engine(migration._postgres(neon.url), poolclass=NullPool)
    with gardee.connect() as c:
        code, r, sortie = lancer("retirer", neon.url)
        # La session gardée est fermée (au moins elle : une session de lecture de l'outil, tout juste fermée, peut l'être aussi).
        assert code == 0 and r["lecture_seule"] is True and r["autres_sessions"] == 0 and r["sessions_fermees"] >= 1 and r["fait"], r
        with pytest.raises(Exception):
            c.execute(text("SELECT 1"))
    gardee.dispose()
    # Une session neuve du rôle ne peut plus écrire.
    with pytest.raises(Exception, match="read-only"):
        _executer(neon.url, 'INSERT INTO admin_semis (id) VALUES (\'x\')')
    code, r, sortie = lancer("rendre", neon.url)
    assert code == 0 and r["lecture_seule"] is False and r["fait"], r
    _executer(neon.url, "INSERT INTO admin_semis (id) VALUES ('x')")
    mot = make_url(migration._postgres(neon.url)).password
    assert mot and mot not in sortie and "127.0.0.1" not in sortie and "localhost" not in sortie and "://" not in sortie


def test_une_base_qui_n_est_pas_celle_de_la_console_n_est_jamais_touchee(neon):
    """Une base de client (ses tables megga_*) : « retirer » est refusé, rien n'est changé (elle reste inscriptible)."""
    _executer(neon.url, "CREATE TABLE megga_reglages (cle text PRIMARY KEY, valeur text)", "CREATE TABLE \"user\" (id text PRIMARY KEY)")
    code, r, _ = lancer("retirer", neon.url)
    assert code == 1 and r["console_conforme"] is False and "session" in r["echec"] and "lecture_seule" not in r, r
    _executer(neon.url, "INSERT INTO megga_reglages VALUES ('proprietaire', 'un-client')")


def test_une_adresse_par_le_regroupement_ou_illisible_est_refusee_sans_sortir():
    for adresse in ("postgresql://role:motdepasse-secret@ep-calme-a1b2-pooler.c-2.eu-central-1.aws.neon.tech/neondb?sslmode=require",
                    "postgresql://role:debut@FIN-DU-SECRET:suite@hote-fictif.example.invalid/base"):
        p = subprocess.run([sys.executable, "-I", "scripts/droits_neon_console.py", "retirer"], input=adresse + "\n", capture_output=True, text=True,
                           cwd=RACINE, timeout=60)
        sortie = p.stdout + p.stderr
        assert p.returncode != 0
        for secret in ("motdepasse-secret", "FIN-DU-SECRET", "hote-fictif", "neon.tech"):
            assert secret not in sortie, sortie
        assert "regroupement" in sortie or "illisible" in sortie or "echec" in sortie, sortie
