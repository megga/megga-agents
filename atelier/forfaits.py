"""Les forfaits des clients payants (20.11.2026), décisions de Julien : l'unité vendue est la conversation, l'enveloppe
vide se recharge seule sous un seuil, Stripe tiendra les paiements, et le prix vise trois fois notre coût.

Une conversation, c'est une personne servie sur une journée (UTC) : le relevé la compte déjà (« personnes » de chaque
jour). L'enveloppe d'un mois, c'est les conversations du forfait, plus celles des recharges achetées pendant le mois.
Le mois d'un abonnement court d'une date anniversaire à la suivante, quel que soit son rythme de paiement : un forfait
annuel garde une enveloppe par mois.

Le catalogue est un réglage de l'atelier (clé « forfaits ») ; l'abonnement de chaque client et ses recharges ont leurs
tables. Tant que Stripe n'est pas branché, MEGGA les règle à la main ; aucune conversation n'est lue, seulement des chiffres.
"""

from __future__ import annotations

import calendar
import json
import time
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import Column, Float, Index, Integer, String, Text, delete, func, insert, inspect, select, text, update
from sqlalchemy.exc import IntegrityError

from noyau.stockage import SCHEMA, _table, ecriture

CLE = "forfaits"
STATUTS = ("essai", "actif", "retard", "parti")
# Les statuts qui paient leur forfait : un client en retard doit encore son mois.
PAYANTS = ("actif", "retard")
# Proche de l'enveloppe vide sans seuil réglé : moins de 10 % restants.
PROCHE_PART = 0.10


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Recharge(Strict):
    """Le paquet qu'achète une recharge."""

    conversations: int = Field(gt=0, le=1_000_000)
    prix: float = Field(ge=0)


class Forfait(Strict):
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{1,39}$")
    nom: str = Field(min_length=1, max_length=60)
    prix_mensuel: float = Field(ge=0)
    conversations: int = Field(ge=0, le=10_000_000)  # par mois
    remise_annuelle: float = Field(default=0, ge=0, le=50)  # en %, sur le prix mensuel payé à l'année
    recharge: Recharge | None = None


class Catalogue(Strict):
    devise: str = Field(default="USD", pattern=r"^[A-Z]{3}$")
    # Le prix visé, en multiple de notre coût : il ne fixe aucun prix, il sert de repère à l'écran.
    multiplicateur: float = Field(default=3, gt=0, le=50)
    forfaits: list[Forfait] = Field(default=[], max_length=20)
    # Où revient le client après le paiement ou le portail de Stripe.
    retour_paiement: str = Field(default="https://megga.ai", pattern=r"^https://[^\s]{4,300}$")

    @model_validator(mode="after")
    def ids_uniques(self):
        ids = [f.id for f in self.forfaits]
        if len(ids) != len(set(ids)):
            raise ValueError("deux forfaits ont le même identifiant")
        return self


class Abonnement(Strict):
    forfait: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{1,39}$")
    rythme: Literal["mensuel", "annuel"] = "mensuel"
    statut: Literal["essai", "actif", "retard", "parti"] = "essai"
    debut: str  # AAAA-MM-JJ, le premier jour du premier mois
    # Sous ce nombre de conversations restantes, une recharge part seule (Stripe) ; vide : jamais.
    seuil_recharge: int | None = Field(default=None, ge=0, le=1_000_000)

    @field_validator("debut")
    @classmethod
    def date_iso(cls, v: str) -> str:
        try:
            date.fromisoformat(v)
        except ValueError as e:
            raise ValueError("debut : une date AAAA-MM-JJ") from e
        return v


def lire_catalogue(reglages) -> Catalogue:
    return Catalogue.model_validate(reglages.lire(CLE) or {})


def debut_du_mois(debut: date, jour: date) -> date:
    """Le début du mois d'abonnement qui contient `jour` : la dernière date anniversaire de `debut` (le 31 tombe au dernier
    jour d'un mois plus court). Avant le début, le début."""
    if jour <= debut:
        return debut
    annee, mois = jour.year, jour.month
    for _ in range(2):
        d = date(annee, mois, min(debut.day, calendar.monthrange(annee, mois)[1]))
        if d <= jour:
            return max(d, debut)
        annee, mois = (annee - 1, 12) if mois == 1 else (annee, mois - 1)
    return debut


def prix_du_mois(f: Forfait, rythme: str) -> float:
    return round(f.prix_mensuel * (1 - f.remise_annuelle / 100), 2) if rythme == "annuel" else f.prix_mensuel


class Abonnements:
    """L'abonnement de chaque client (megga_abonnements) et ses recharges (megga_recharges)."""

    def __init__(self, url: str):
        self._e, self._a = _table(
            url,
            "megga_abonnements",
            Column("client", String(63), primary_key=True),
            Column("valeur", String(2000), nullable=False, info={"json": True}),
            # Les identifiants Stripe du client et l'état de ses paiements (session, recharges, abonnements résiliés) : sans borne.
            Column("stripe", Text, nullable=True, info={"json": True}),
            Column("maj_le", Float, nullable=False),
        )
        self._elargir_stripe()
        _, self._r = _table(
            url,
            "megga_recharges",
            Column("id", Integer, primary_key=True, autoincrement=True),
            Column("client", String(63), nullable=False, index=True),
            Column("quand", Float, nullable=False),
            Column("conversations", Integer, nullable=False),
            Column("prix", Float, nullable=False),
            Column("source", String(20), nullable=False),
            # La facture Stripe d'une recharge prélevée : un événement rejoué ne la compte pas deux fois. L'index unique
            # (une base neuve seulement : une base qui aurait déjà un doublon le garde, et l'import vers SQLite le refusera).
            Column("reference", String(100), nullable=True),
            Index("ux_megga_recharges_reference", "reference", unique=True, sqlite_where=text("reference IS NOT NULL"),
                  postgresql_where=text("reference IS NOT NULL")),
            sqlite_autoincrement=True,
        )

    def tous(self) -> dict[str, Abonnement]:
        with self._e.connect() as c:
            lignes = c.execute(select(self._a.c.client, self._a.c.valeur)).all()
        return {l.client: Abonnement.model_validate(json.loads(l.valeur)) for l in lignes}

    def regler(self, client: str, a: Abonnement) -> None:
        """L'abonnement réglé par MEGGA. Un statut changé à la main prend l'heure du geste (statut_quand) : un événement de
        Stripe créé avant lui, livré ensuite, ne le défait pas (statut ; phase 5 de la base). Un autre changement (le
        forfait, le seuil) ne touche pas à cette heure."""
        t, v = self._a, json.dumps(a.model_dump(), ensure_ascii=False)
        with ecriture(self._e) as c:
            ligne = c.execute(select(t.c.valeur, t.c.stripe).where(t.c.client == client).with_for_update()).first()
            if ligne is None:
                c.execute(insert(t).values(client=client, valeur=v, maj_le=time.time()))
                return
            valeurs = {"valeur": v, "maj_le": time.time()}
            if json.loads(ligne.valeur).get("statut") != a.statut:
                valeurs["stripe"] = json.dumps({**(json.loads(ligne.stripe) if ligne.stripe else {}), "statut_quand": int(time.time())})
            c.execute(update(t).where(t.c.client == client).values(**valeurs))

    def retirer(self, client: str) -> bool:
        with ecriture(self._e) as c:
            return c.execute(delete(self._a).where(self._a.c.client == client)).rowcount > 0

    def recharger(self, client: str, conversations: int, prix: float, source: str, quand: float | None = None,
                  reference: str | None = None, avec=None) -> dict | None:
        """Une recharge ; None si sa référence (une facture Stripe) est déjà comptée. Deux livraisons du même événement au
        même instant n'en comptent qu'une : sous Postgres, un verrou sur la référence sérialise la lecture et l'écriture
        (READ COMMITTED les laissait passer toutes les deux) ; sous SQLite, le verrou d'écriture pris dès le début.
        `avec(c)` : une écriture de plus dans la même transaction, seulement si la recharge est comptée (l'e-mail du
        parrainage qu'elle doit, atelier/parrainage.py : l'un ne va jamais sans l'autre)."""
        r = {"client": client, "quand": quand or time.time(), "conversations": conversations, "prix": prix, "source": source,
             "reference": reference}
        try:
            with ecriture(self._e, verrou=f"recharge:{reference}" if reference else None) as c:
                if reference and c.execute(select(self._r.c.id).where(self._r.c.reference == reference)).first():
                    return None
                c.execute(insert(self._r).values(**r))
                if avec is not None:
                    avec(c)
        except IntegrityError:  # l'index unique : une autre image l'a comptée au même instant
            if reference:
                return None
            raise
        return r

    def recharge(self, reference: str) -> dict | None:
        """La recharge de cette référence, ou None."""
        with self._e.connect() as c:
            ligne = c.execute(select(self._r).where(self._r.c.reference == reference)).mappings().first()
        return dict(ligne) if ligne else None

    def _elargir_stripe(self) -> None:
        """Une base créée quand la colonne stripe était un VARCHAR(500) : sous Postgres, elle passe en text (les lignes
        restent, l'image précédente la lit toujours). SQLite ne borne pas la longueur."""
        if self._e.dialect.name != "postgresql":
            return
        cols = {c["name"]: c["type"] for c in inspect(self._e).get_columns("megga_abonnements", schema=SCHEMA)}
        if "stripe" in cols and getattr(cols["stripe"], "length", None) is not None:
            with ecriture(self._e) as c:
                c.execute(text(f'ALTER TABLE "{SCHEMA}".megga_abonnements ALTER COLUMN stripe TYPE text'))

    def stripe(self, client: str) -> dict:
        """Ce que l'atelier garde de Stripe pour ce client : client, abonnement, recharge en cours, recharges du mois."""
        with self._e.connect() as c:
            v = c.execute(select(self._a.c.stripe).where(self._a.c.client == client)).scalar()
        return json.loads(v) if v else {}

    def tous_stripe(self) -> dict[str, dict]:
        with self._e.connect() as c:
            lignes = c.execute(select(self._a.c.client, self._a.c.stripe).where(self._a.c.stripe.is_not(None))).all()
        return {l.client: json.loads(l.stripe) or {} for l in lignes}

    def ecrire_stripe(self, client: str, valeur: dict) -> None:
        t = self._a
        with ecriture(self._e) as c:
            c.execute(update(t).where(t.c.client == client).values(stripe=json.dumps(valeur), maj_le=time.time()))

    def fusionner_stripe(self, client: str, champs, garde=None) -> dict | None:
        """Change seulement ces champs, relus et écrits dans une même transaction (ligne verrouillée) : une écriture
        concurrente (le webhook pendant un lien) n'est jamais effacée. garde(actuel) faux : rien n'est écrit, None.
        champs : un dict, ou une fonction de l'état actuel qui le rend (une liste à compléter)."""
        t = self._a
        with ecriture(self._e) as c:
            v = c.execute(select(t.c.stripe).where(t.c.client == client).with_for_update()).scalar()
            actuel = json.loads(v) if v else {}
            if garde is not None and not garde(actuel):
                return None
            nouveau = {**actuel, **(champs(actuel) if callable(champs) else champs)}
            fait = c.execute(update(t).where(t.c.client == client).values(stripe=json.dumps(nouveau), maj_le=time.time()))
        return nouveau if fait.rowcount else None  # un client retiré entre-temps : rien d'écrit

    def par_client_stripe(self, client_stripe: str) -> str | None:
        """Notre client d'après l'identifiant de son client chez Stripe."""
        with self._e.connect() as c:
            for ligne in c.execute(select(self._a.c.client, self._a.c.stripe).where(self._a.c.stripe.is_not(None))):
                if (json.loads(ligne.stripe) or {}).get("client") == client_stripe:
                    return ligne.client
        return None

    def statut(self, client: str, statut: str, quand: int | None = None, forcer: bool = False, si_abonnement: str | None = None) -> bool:
        """Le statut d'un abonnement, d'après Stripe (payé, en retard, résilié). Lu et écrit dans une même transaction,
        la ligne verrouillée : un forfait changé au même instant n'est jamais remis à l'ancien (plan, 5.7).

        `quand` : l'heure de création de l'événement chez Stripe (created). Stripe ne garantit pas l'ordre de livraison :
        un événement créé avant celui qui a posé le statut courant (statut_quand, ou le geste de MEGGA) ne le change pas,
        rend faux (jamais un statut plus ancien sur un plus récent ; phase 5 de la base, plan 6.4). À la même seconde, il
        passe : Stripe ne dit pas lequel vient avant. Sans `quand`, le statut s'applique, comme avant.

        `forcer` : le statut s'applique et prend l'heure `quand`, même plus ancienne (le rejugement d'un second abonnement,
        relié maintenant : son histoire repart de lui ; relecture de la seconde ronde). `si_abonnement` : seulement si cet
        abonnement est encore le relié, lu dans la même transaction (relecture de la troisième ronde)."""
        t = self._a
        with ecriture(self._e) as c:
            ligne = c.execute(select(t.c.valeur, t.c.stripe).where(t.c.client == client).with_for_update()).first()
            if ligne is None:
                return False
            s = json.loads(ligne.stripe) if ligne.stripe else {}
            if si_abonnement is not None and s.get("abonnement") != si_abonnement:
                return False
            avant = s.get("statut_quand")
            if not forcer and quand is not None and isinstance(avant, (int, float)) and quand < avant:
                return False
            a = Abonnement.model_validate(json.loads(ligne.valeur))
            valeurs: dict = {}
            if a.statut != statut:
                valeurs["valeur"] = json.dumps(a.model_copy(update={"statut": statut}).model_dump(), ensure_ascii=False)
            if quand is not None and (forcer or not isinstance(avant, (int, float)) or quand > avant):
                valeurs["stripe"] = json.dumps({**s, "statut_quand": int(quand)})
            if valeurs:
                c.execute(update(t).where(t.c.client == client).values(**valeurs, maj_le=time.time()))
            return True

    def conversations_de(self, source: str) -> int:
        """Toutes les conversations des recharges de cette source (le parrainage : celles qu'il a données)."""
        with self._e.connect() as c:
            return int(c.execute(select(func.coalesce(func.sum(self._r.c.conversations), 0))
                                 .where(self._r.c.source == source)).scalar() or 0)

    def recharges(self, depuis: float) -> list[dict]:
        with self._e.connect() as c:
            return [dict(l) for l in c.execute(select(self._r).where(self._r.c.quand >= depuis).order_by(self._r.c.quand)).mappings()]


def vue(catalogue: Catalogue, abonnements: dict[str, Abonnement], recharges: list[dict], releve: dict, aujourdhui: date,
        stripe: dict[str, dict] | None = None) -> dict:
    """Les clients payants : pour chacun, son mois en cours (enveloppe, conversations, revenu, coût, marge) ; puis les totaux.

    `releve` : le relevé rassemblé (atelier/releves.py) sur au moins 31 jours ; `recharges` : celles des 31 derniers jours.
    La marge ne se calcule que si le catalogue et les tarifs sont dans la même devise.
    """
    forfaits = {f.id: f for f in catalogue.forfaits}
    par_client = {c["id"]: c for c in releve.get("clients") or []}
    meme_devise = releve.get("devise") == catalogue.devise
    lignes = []
    for client, a in sorted(abonnements.items()):
        f = forfaits.get(a.forfait)
        c = par_client.get(client) or {}
        debut = debut_du_mois(date.fromisoformat(a.debut), aujourdhui)
        depuis = debut.isoformat()
        jours = {j: v for j, v in (c.get("jours") or {}).items() if j >= depuis}
        consommees = sum(int(v.get("personnes") or 0) for v in jours.values())
        cout = round(sum(float(v.get("cout") or 0) for v in jours.values()), 4)
        debut_s = _epoch(debut)
        achats = [r for r in recharges if r["client"] == client and r["quand"] >= debut_s]
        enveloppe = (f.conversations if f else 0) + sum(r["conversations"] for r in achats)
        # Un abonnement qui n'a pas commencé n'encaisse rien ce mois-ci.
        paie = a.statut in PAYANTS and date.fromisoformat(a.debut) <= aujourdhui
        revenu = round((prix_du_mois(f, a.rythme) if f and paie else 0) + sum(r["prix"] for r in achats), 2)
        reste = enveloppe - consommees
        seuil = a.seuil_recharge if a.seuil_recharge is not None else enveloppe * PROCHE_PART
        lignes.append({
            "client": client,
            "entreprise": c.get("entreprise"),
            "abonnement": a.model_dump(),
            "forfait_inconnu": f is None,
            "mois": {"debut": depuis},
            "enveloppe": enveloppe,
            "consommees": consommees,
            "reste": reste,
            "proche": a.statut != "parti" and enveloppe > 0 and reste <= seuil,
            "recharges": {"nombre": len(achats), "conversations": sum(r["conversations"] for r in achats),
                          "prix": round(sum(r["prix"] for r in achats), 2)},
            "revenu": revenu,
            "cout": cout,
            "marge": round(revenu - cout, 2) if meme_devise else None,
            # Relié à Stripe (un abonnement payé par carte) ; une recharge prélevée attend la réponse de la banque.
            "stripe": {"relie": bool((stripe or {}).get(client, {}).get("abonnement")),
                       "recharge_en_cours": bool((stripe or {}).get(client, {}).get("recharge_en_cours"))},
        })
    compte = {s: sum(1 for l in lignes if l["abonnement"]["statut"] == s) for s in STATUTS}
    revenu = round(sum(l["revenu"] for l in lignes), 2)
    # Le coût de tous les abonnés, essais compris : un essai coûte sans rapporter, la marge le dit.
    cout = round(sum(l["cout"] for l in lignes), 4)
    return {
        "devise": catalogue.devise,
        "devise_couts": releve.get("devise"),
        "catalogue": catalogue.model_dump(),
        "clients": lignes,
        "totaux": {**compte, "revenu": revenu, "cout": cout, "marge": round(revenu - cout, 2) if meme_devise else None,
                   "proches": sum(1 for l in lignes if l["proche"])},
    }


def _epoch(d: date) -> float:
    """Minuit UTC du jour : les jours du relevé sont en UTC."""
    return float(calendar.timegm(d.timetuple()))
