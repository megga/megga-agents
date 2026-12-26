"""Le noyau des agents MEGGA."""

import sys

# ImageMath de Pillow est fermé avant tout import de Pillow : une division de pixels par -1 y arrête le processus
# (GHSA-rr9w-vmjp-9cg9). Rien ici ne s'en sert. Le processus à part des photos le ferme aussi (packs/immobilier/photos_pdf.py).
# À retirer avec l'exception de .github/securite/exceptions-audit.json, quand Pillow sort son correctif.
sys.modules["PIL.ImageMath"] = None
