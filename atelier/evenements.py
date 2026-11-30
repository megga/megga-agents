"""Les événements de Stripe que l'atelier a traités (phase 5 de la base chez Cloudflare ; plan, 6.4) : chacun une seule fois,
par son identifiant, et le point d'où reprendre le rattrapage au démarrage.

Stripe ne garantit ni l'ordre de livraison ni qu'un événement ne revienne pas : il relivre jusqu'à trois jours en production
tant qu'il n'a pas reçu 200, et l'atelier répond 503 tant que la recopie n'est pas confirmée (ADR-015). Sa documentation
(« Receive Stripe events in your webhook endpoint », lue le 29.11.2026) : dédoublonner par l'identifiant, jamais par
`created` (à la seconde, avec des égalités).

Le registre (megga_stripe_evenements) : l'identifiant, le genre, l'heure de création chez Stripe, l'heure du traitement et
son résultat (un texte court de routes_stripe.traiter, sans rien de privé). Un événement déjà au registre n'est pas
retraité : son résultat est relu, et ce qui reste à faire après la recopie confirmée (l'annulation d'un second abonnement)
se reprend ainsi.

Le rattrapage lit GET /v1/events depuis le dernier traité moins la fenêtre des relances de Stripe (un événement créé avant
le dernier traité peut ne pas l'avoir encore été), et jamais avant le repère posé au premier démarrage de ce code
(stripe_repere, dans megga_reglages) : ce qui précède, l'ancien code l'a traité sans registre, et MEGGA a pu changer un
statut à la main depuis.
"""

from __future__ import annotations

import time

from sqlalchemy import BigInteger, Column, Float, Index, Integer, String, delete, func, insert, select, update
from sqlalchemy.exc import IntegrityError

from noyau.stockage import Reglages, _table, ecriture

CLE_REPERE = "stripe_repere"
# Stripe relivre un événement jusqu'à 3 jours en production ; une heure de plus pour les horloges.
MARGE_S = 3 * 86400 + 3600
# Gardés 35 jours : GET /v1/events ne rend que les 30 derniers ; le dernier traité reste toujours (le point de reprise).
GARDE_S = 35 * 86400


class Evenements:
    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_stripe_evenements",
            Column("id", String(255), primary_key=True),
            Column("genre", String(100), nullable=False),
            # created, chez Stripe (secondes) ; l'heure de réception s'il manque. 64 bits sous Postgres : une heure d'après le
            # 19.01.2038 y tient (relecture) ; INTEGER sous SQLite, qui en a déjà 64 (et que STRICT exige).
            Column("cree", BigInteger().with_variant(Integer(), "sqlite"), nullable=False),
            Column("traite_le", Float, nullable=False),
            Column("fait", String(100), nullable=False),
            Index("ix_megga_stripe_evenements_cree", "cree"),
        )
        self._reglages = Reglages(url)

    def fait(self, ident: str) -> str | None:
        """Le résultat d'un événement déjà traité, ou None."""
        with self._e.connect() as c:
            return c.execute(select(self._t.c.fait).where(self._t.c.id == ident)).scalar()

    def noter(self, ident: str, genre: str, cree, fait: str, maintenant: float | None = None) -> bool:
        """Un événement traité ; faux s'il l'était déjà (une autre livraison au même instant : son traitement se rejoue sans
        doublon, et le premier noté reste)."""
        maintenant = time.time() if maintenant is None else maintenant
        quand = int(cree) if isinstance(cree, int) and not isinstance(cree, bool) else int(maintenant)
        try:
            with ecriture(self._e) as c:
                c.execute(insert(self._t).values(id=ident, genre=str(genre)[:100], cree=quand, traite_le=maintenant, fait=str(fait)[:100]))
        except IntegrityError:
            return False
        return True

    def changer(self, ident: str, fait: str, si: str | None = None) -> bool:
        """Le résultat d'un événement, après ce qui ne se fait qu'une fois la recopie confirmée (ou rejugé) ; avec `si`,
        seulement s'il est encore celui-là : deux livraisons au même instant ne se remplacent pas (relecture de la phase 5)."""
        q = update(self._t).where(self._t.c.id == ident)
        if si is not None:
            q = q.where(self._t.c.fait == si)
        with ecriture(self._e) as c:
            return (c.execute(q.values(fait=str(fait)[:100])).rowcount or 0) > 0

    def repere(self, maintenant: float | None = None) -> int:
        """Le repère du premier démarrage de ce code, posé au besoin (jamais changé ensuite)."""
        lu = self._reglages.lire(CLE_REPERE)
        if lu is None:
            self._reglages.changer(CLE_REPERE, None, int(time.time() if maintenant is None else maintenant))
            lu = self._reglages.lire(CLE_REPERE)
        return int(lu)

    def depuis(self, maintenant: float | None = None) -> int:
        """D'où relire les événements au démarrage : le dernier traité moins la fenêtre des relances, jamais avant le repère."""
        repere = self.repere(maintenant)
        with self._e.connect() as c:
            dernier = c.execute(select(func.max(self._t.c.cree))).scalar()
        return repere if dernier is None else max(repere, int(dernier) - MARGE_S)

    def purger(self, maintenant: float | None = None) -> int:
        """Les événements de plus de 35 jours, sauf le dernier traité ; rend leur nombre."""
        t = self._t
        limite = int((time.time() if maintenant is None else maintenant) - GARDE_S)
        with ecriture(self._e) as c:
            dernier = c.execute(select(func.max(t.c.cree))).scalar()
            if dernier is None:
                return 0
            return c.execute(delete(t).where(t.c.cree < min(limite, int(dernier)))).rowcount or 0
