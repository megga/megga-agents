"""ImageMath de Pillow est fermé (GHSA-rr9w-vmjp-9cg9, 22.12.2026) : une division de pixels par -1 y arrête le processus.
Alix ne s'en sert pas ; rien ne doit pouvoir l'importer, ni dans le conteneur, ni dans le processus à part des photos."""

import subprocess
import sys
from pathlib import Path

import pytest

RACINE = Path(__file__).resolve().parent.parent
PHOTOS = RACINE / "packs" / "immobilier" / "photos_pdf.py"
IMPORTS = ["from PIL import ImageMath", "import PIL.ImageMath", "import importlib; importlib.import_module('PIL.ImageMath')"]


def lancer(code: str, *options: str) -> str:
    p = subprocess.run([sys.executable, *options, "-c", code], cwd=RACINE, capture_output=True, text=True, timeout=60)
    assert p.returncode == 0, p.stderr
    return p.stdout.strip()


def essai(avant: str, importe: str) -> str:
    return f"{avant}\ntry:\n    {importe}\n    print('ouvert')\nexcept ImportError:\n    print('ferme')"


@pytest.mark.parametrize("importe", IMPORTS)
@pytest.mark.parametrize("avant", ["import noyau", "import noyau.tour", "import packs.immobilier.photos_pdf"])
def test_dans_le_conteneur(avant, importe):
    assert lancer(essai(avant, importe)) == "ferme"


@pytest.mark.parametrize("importe", IMPORTS)
def test_dans_le_processus_a_part_des_photos(importe):
    # Le fichier chargé seul, comme python -I le lance : ni noyau ni packs n'y passent.
    seul = f"import runpy\nrunpy.run_path({str(PHOTOS)!r}, run_name='seul')"
    assert lancer(essai(seul, importe), "-I") == "ferme"


def test_le_reste_de_pillow_marche():
    assert lancer("import noyau\nfrom PIL import Image, ImageOps\n"
                  "print(ImageOps.exif_transpose(Image.new('RGB', (4, 2))).resize((2, 1)).size)") == "(2, 1)"
