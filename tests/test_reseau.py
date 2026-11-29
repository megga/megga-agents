"""Le refus des noms internes de la plateforme par le noyau (noyau/reseau.py ; ADR-008)."""

import asyncio
import socket
import urllib.request

import pytest

from noyau import reseau


@pytest.fixture
def garde():
    avant = (socket.getaddrinfo, socket.gethostbyname, socket.gethostbyname_ex)
    reseau.interdire_noms_internes()
    yield
    socket.getaddrinfo, socket.gethostbyname, socket.gethostbyname_ex = avant


def test_les_noms_internes():
    assert reseau.nom_interdit("r2.megga.internal") and reseau.nom_interdit("R2.MEGGA.INTERNAL.") and reseau.nom_interdit(b"x.internal")
    assert not reseau.nom_interdit("exports.megga.internal") and not reseau.nom_interdit("api.anthropic.com") and not reseau.nom_interdit(None)


def test_tous_les_chemins_de_resolution_refusent(garde):
    for appel in (lambda: socket.getaddrinfo("r2.megga.internal", 80), lambda: socket.gethostbyname("r2.megga.internal"),
                  lambda: socket.gethostbyname_ex("r2.megga.internal")):
        with pytest.raises(socket.gaierror):
            appel()
    with pytest.raises(OSError):
        urllib.request.urlopen("http://r2.megga.internal/_etat", timeout=2)

    async def boucle():
        await asyncio.get_running_loop().getaddrinfo("r2.megga.internal", 80)

    with pytest.raises(socket.gaierror):
        asyncio.run(boucle())
    assert socket.getaddrinfo("localhost", 80)
