"""Des photos envoyées d'un coup arrivent une à une sur WhatsApp (14.12.2026 : 9 photos en 80 s, 11 s entre la 1re et
la 2e) : le tour attend un calme sans message avant de partir, avec un plafond. Le reste garde l'attente courte."""

import asyncio
import time

from noyau.tour import Conversations
from noyau.whatsapp import Entrant, Media
from test_lot2 import Agent, Exp, conf
from attente import finir


def photo(n: int) -> Entrant:
    return Entrant(id=f"p{n}", de="+41790000000", texte="", envoye=time.time(), genre="image",
                   media=Media(id=f"m{n}", genre="image", type="image/jpeg"))


def texte() -> Entrant:
    return Entrant(id="t1", de="+41790000000", texte="Bonjour", envoye=time.time(), genre="text")


def conversations(**reglages):
    c = Conversations(conf(), Agent(), Exp(), attente=0.05, **reglages)
    tours = []

    async def tour(personne, messages, role):
        tours.append(([m.id for m in messages], time.monotonic()))

    c._tour = tour
    return c, tours


def test_des_photos_espacees_de_moins_que_le_calme_partent_en_un_seul_tour():
    c, tours = conversations(calme_photos=0.3, plafond_photos=5.0)

    async def f():
        for n in range(4):
            c.recevoir(photo(n))
            await asyncio.sleep(0.2)
        await finir(c.taches)

    asyncio.run(f())
    assert [ids for ids, _ in tours] == [["p0", "p1", "p2", "p3"]]


def test_un_texte_seul_part_apres_l_attente_courte():
    c, tours = conversations(calme_photos=5.0, plafond_photos=10.0)

    async def f():
        debut = time.monotonic()
        c.recevoir(texte())
        await finir(c.taches)
        return debut

    debut = asyncio.run(f())
    assert [ids for ids, _ in tours] == [["t1"]]
    assert tours[0][1] - debut < 1.0


def test_le_plafond_coupe_l_attente():
    c, tours = conversations(calme_photos=0.3, plafond_photos=0.6)

    async def f():
        debut = time.monotonic()
        for n in range(6):
            c.recevoir(photo(n))
            await asyncio.sleep(0.2)
        await finir(c.taches)
        return debut

    debut = asyncio.run(f())
    assert len(tours) == 2
    assert tours[0][1] - debut < 0.9
    assert sum(len(ids) for ids, _ in tours) == 6
