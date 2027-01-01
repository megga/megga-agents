import os

from .journal import poser
from .processus import non_dumpable
from .reseau import interdire_noms_internes

# Ni l'environnement ni la mémoire du noyau à un autre processus du même utilisateur (noyau/processus.py).
non_dumpable()

# Les noms de la plateforme en .internal (la réserve de la recopie) : jamais depuis le noyau ni ses outils
# (plan de la base chez Cloudflare, section 5.4). L'amorce, qui en a besoin, ne passe pas par ici.
interdire_noms_internes()

# Le journal garde d'une ligne d'Agno son texte, le nom de l'outil et la classe de l'erreur (noyau/journal.py) : l'agent
# d'un client et l'atelier exécutent tous deux des outils.
poser()

# Une seule image : l'agent d'un client, l'atelier de MEGGA (MEGGA_SERVICE=atelier), ou le pilote
# d'une installation hors Cloudflare (MEGGA_SERVICE=pilote).
service = os.environ.get("MEGGA_SERVICE")
if service == "atelier":
    from atelier.app import principal
elif service == "pilote":
    from pilote.service import principal
else:
    from .app import principal

principal()
