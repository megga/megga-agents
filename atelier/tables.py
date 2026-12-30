"""Les tables propres à l'atelier, que noyau/stockage.py (preparer) ne connaît pas : les abonnements, leurs recharges et
les forfaits demandés, le parrainage, les états des alertes, le registre des événements de Stripe, la fiche et le logo des entreprises.

L'import d'un export les crée par ici quand l'export les nomme (stockage.TABLES_D_AILLEURS) : la restauration d'un
export de l'atelier (phase 5 de la base chez Cloudflare ; plan, 6.4).
Chaque table naît de son propre code, avec ses gardes, ses index et ses clés, jamais d'une copie de l'export.
"""

from __future__ import annotations


def preparer(url: str) -> list[str]:
    """Crée les tables de l'atelier qui manquent dans cette base ; rend leurs noms (toutes, créées ou déjà là)."""
    from noyau.stockage import Reglages

    from .alertes import Etats
    from .evenements import Evenements
    from .fiche import Fiches
    from .forfaits import Abonnements
    from .parrainage import Parrainages

    reglages = Reglages(url)
    abonnements = Abonnements(url)
    Parrainages(url, reglages, abonnements)
    Etats(url)
    Evenements(url)
    Fiches(url)
    return sorted(NOMS)


# Les noms, pour l'essai qui vérifie que stockage.TABLES_D_AILLEURS n'en oublie aucune.
NOMS = frozenset({"megga_abonnements", "megga_recharges", "megga_alertes_etats", "megga_parrainage_codes", "megga_parrainages",
                  "megga_stripe_evenements", "megga_entreprises_fiches", "megga_entreprises_logos", "megga_factures",
                  "megga_demandes_forfait"})
