"""Ce qui vaut pour tous les essais."""

import os

import pytest

from noyau import traces


@pytest.fixture(autouse=True)
def traces_remises_a_zero():
    """Une seule base de traces par processus (noyau/traces.py) : chaque essai rend la place à la fin."""
    yield
    traces.remettre_a_zero()


# La tâche « noyau » de la CI joue la suite en tranches parallèles, chacune sur son propre Postgres neuf :
# MEGGA_TRANCHE=k/n ne garde que les fichiers de la tranche k sur n. Sans la variable, tout se joue, comme avant.
# Chaque tranche ramasse la suite entière puis choisit, de la même façon : l'union des tranches est toute la suite,
# un fichier nouveau compris (il prend la durée par défaut). Un fichier entier reste dans une seule tranche, dans
# l'ordre de toujours, avec ses fixtures et l'état qu'il laisse à ceux qui le suivent dans la même tranche.
#
# Durées mesurées (secondes, suite complète en local le 09.12.2026, 9 min 40), pour équilibrer les tranches ; les
# fichiers absents prennent moins de 3 s. Elles ne décident que de la répartition : une durée fausse ou manquante
# rend une tranche plus longue, jamais un essai sauté.
DUREES = {
    "tests/test_atelier_base.py": 137,
    "tests/test_migration.py": 102,
    "tests/test_amorce.py": 72,
    "tests/test_photos_pdf_greg_06_12.py": 65,
    "tests/test_portabilite.py": 61,
    "tests/test_exercices.py": 57,
    "tests/test_lot6_maj.py": 8,
    "tests/test_effacement.py": 8,
    "tests/test_sauvegarde.py": 7,
    "tests/test_anomalies.py": 6,
    "tests/test_app.py": 6,
    "tests/test_lot6_pilote.py": 4,
    "tests/test_parrainage.py": 3,
    "tests/test_traces.py": 3,
}
DUREE_PAR_DEFAUT = 1


def _tranche():
    valeur = os.environ.get("MEGGA_TRANCHE", "").strip()
    if not valeur:
        return None
    try:
        k, n = (int(x) for x in valeur.split("/"))
    except ValueError:
        raise pytest.UsageError(f"MEGGA_TRANCHE={valeur!r} : attendu k/n, par exemple 2/3")
    if not 1 <= k <= n:
        raise pytest.UsageError(f"MEGGA_TRANCHE={valeur!r} : k doit aller de 1 à n")
    return k, n


def repartir(fichiers, n):
    """Chaque fichier dans une tranche (0 à n-1) : le plus long d'abord, dans la tranche la moins chargée."""
    charges = [0] * n
    tranches = {}
    for f in sorted(fichiers, key=lambda f: (-DUREES.get(f, DUREE_PAR_DEFAUT), f)):
        i = min(range(n), key=lambda i: (charges[i], i))
        tranches[f] = i
        charges[i] += DUREES.get(f, DUREE_PAR_DEFAUT)
    return tranches


def pytest_collection_modifyitems(config, items):
    tranche = _tranche()
    if tranche is None:
        return
    k, n = tranche
    racine = config.rootpath

    def nom(item):
        return item.path.relative_to(racine).as_posix()

    tranches = repartir({nom(i) for i in items}, n)
    gardes, ecartes = [], []
    for item in items:
        (gardes if tranches[nom(item)] == k - 1 else ecartes).append(item)
    if ecartes:
        config.hook.pytest_deselected(items=ecartes)
    items[:] = gardes
