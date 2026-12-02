"""Ce qui vaut pour tous les essais."""

import pytest

from noyau import traces


@pytest.fixture(autouse=True)
def traces_remises_a_zero():
    """Une seule base de traces par processus (noyau/traces.py) : chaque essai rend la place à la fin."""
    yield
    traces.remettre_a_zero()
