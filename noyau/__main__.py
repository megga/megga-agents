import os

from .journal import poser
from .processus import non_dumpable
from .reseau import interdire_noms_internes

# Ni l'environnement ni la mémoire du noyau à un autre processus du même utilisateur (noyau/processus.py).
non_dumpable()

# Les noms de la plateforme en .internal (la réserve de la recopie) : jamais depuis le noyau ni ses outils
# (plan de la base chez Cloudflare, section 5.4). L'amorce, qui en a besoin, ne passe pas par ici.
interdire_noms_internes()

# Le journal garde d'une erreur sa classe, son statut et l'endroit, et d'une ligne d'Agno son texte et le nom de l'outil
# (noyau/journal.py) : la règle vaut pour les trois services.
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
