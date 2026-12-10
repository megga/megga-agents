"""Le vrai processus d'analyse des PDF, joué dans l'image construite (photos_pdf, isolement.py).

  docker run --rm -i <image> python - sonde      # 1 si Landlock s'applique dans ce conteneur, 0 sinon
  docker run --rm -i <image> python - [plaquette] # un petit PDF analysé, ses photos sorties

Le script est lu sur l'entrée : il tourne dans l'image, sous le profil seccomp de Docker, l'utilisateur et les options
que la commande lui donne. Il échoue si le processus à part ne dit pas s'être isolé (seccomp toujours ; Landlock aussi
quand MEGGA_PDF_LANDLOCK_EXIGE=1)."""

import asyncio
import ctypes
import io
import os
import sys

from PIL import Image


def landlock_du_conteneur() -> bool:
    libc = ctypes.CDLL(None, use_errno=True)
    return libc.syscall(444, None, ctypes.c_size_t(0), ctypes.c_uint32(1)) >= 1


def plaquette() -> bytes:
    """Un PDF d'une photo : un dégradé bruité, assez grand pour compter comme une photo."""
    import random

    graine = random.Random(7)
    im = Image.new("RGB", (1200, 800))
    im.putdata([(x * 255 // 1200, y * 255 // 800, graine.randrange(256)) for y in range(800) for x in range(1200)])
    sortie = io.BytesIO()
    im.save(sortie, "PDF", resolution=100.0)
    return sortie.getvalue()


async def jouer(pdf: bytes):
    from packs.immobilier import photos_pdf

    recu = photos_pdf.PdfRecu(pdf)
    b = await photos_pdf._travail(recu._demande("inventaire", photos_max=10))
    inv = photos_pdf._inventaire_de(b.fin)
    sorties = await recu.photos([t.cle for t in inv.photos])
    return b.isolement, inv, sorties


if sys.argv[1:] == ["sonde"]:
    print(1 if landlock_du_conteneur() else 0)
    sys.exit(0)

exige = os.environ.get("MEGGA_PDF_LANDLOCK_EXIGE") == "1"
print(f"uid {os.getuid()}, Landlock du noyau dans ce conteneur : {'oui' if landlock_du_conteneur() else 'non'}, "
      f"exigé : {'oui' if exige else 'non'}", flush=True)
couches, inv, sorties = asyncio.run(jouer(plaquette()))  # ValueError (« pas traité en sécurité ») si le résultat n'est pas isolé
print("couches du processus à part :", ", ".join(couches), flush=True)
assert "seccomp" in couches, couches
assert not exige or any(c.startswith("landlock") for c in couches), couches
assert len(inv.photos) == 1 and all(c is None for c in sorties.values()), (inv.photos, sorties)
print("photo sortie, processus isolé")
