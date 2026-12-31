"""Les forfaits des clients payants (20.11.2026), décisions de Julien : l'unité vendue est la conversation, l'enveloppe
vide se recharge seule sous un seuil, Stripe tiendra les paiements, et le prix vise trois fois notre coût.

Une conversation, c'est une personne servie sur une journée (UTC) : le relevé la compte déjà (« personnes » de chaque
jour). L'enveloppe d'un mois, c'est les conversations du forfait, plus celles des recharges achetées pendant le mois.
Le mois d'un abonnement court d'une date anniversaire à la suivante, quel que soit son rythme de paiement : un forfait
annuel garde une enveloppe par mois.

Le catalogue est un réglage de l'atelier (clé « forfaits ») ; l'abonnement de chaque client et ses recharges ont leurs
tables. Tant que Stripe n'est pas branché, MEGGA les règle à la main ; aucune conversation n'est lue, seulement des chiffres.

Plusieurs devises (07.12.2026, décision de Julien) : chaque entreprise a la sienne (atelier/devises.py), et chaque forfait
comme sa recharge ont un prix saisi pour chaque devise (prix_devises), jamais converti. Un catalogue d'avant n'avait qu'une
devise (« devise ») et un prix (prix_mensuel, recharge.prix) : il se lit comme un seul prix, dans cette devise, jusqu'à ce
que les autres soient saisis ; une entreprise d'une autre devise n'a alors pas de prix (prix_manquant), jamais un prix
converti. Les factures payées ou refusées par Stripe sont gardées (megga_factures) avec leur devise, leur montant et ce que
le paiement a réglé : la devise du compte, le montant et le taux (le taux du jour du paiement, gardé avec la facture).

Le palier Entreprise (25.12.2026) : un contrat à la mesure d'une entreprise (son prix, ses conversations, sa recharge, sa
mise en service, son échéance), gardé à côté de son abonnement (colonne « contrat »), qui porte alors le forfait
« sur-contrat ». Une image d'avant lit cet abonnement comme un forfait inconnu, sans prix : rien ne casse, rien n'est inventé.
"""

from __future__ import annotations

import calendar
import json
import time
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import Column, Float, Index, Integer, String, Text, delete, func, insert, inspect, select, text, update
from sqlalchemy.exc import IntegrityError

from noyau.stockage import SCHEMA, _table, ecriture

from .devises import DEVISES

CLE = "forfaits"
CLE_PROPOSES = "forfaits_proposes"  # les identifiants montrés aux entreprises
STATUTS = ("essai", "actif", "retard", "parti")
# Les statuts qui paient leur forfait : un client en retard doit encore son mois.
PAYANTS = ("actif", "retard")
# Proche de l'enveloppe vide sans seuil réglé : moins de 10 % restants.
PROCHE_PART = 0.10
# Le règlement d'une facture lu sans réponse ne se relit qu'un jour plus tard.
REESSAI_REGLEMENT_S = 86_400
# Le forfait d'une entreprise sous contrat : jamais un forfait du catalogue, ses chiffres sont dans son contrat.
SUR_CONTRAT = "sur-contrat"


def plafond_atteint(u: dict) -> bool:
    """Le paiement à l'usage de ce mois a atteint le plafond choisi par l'entreprise (atelier/depassement.py)."""
    return u.get("choix") == "usage" and u.get("plafond") is not None and (u.get("depense") or 0) >= u["plafond"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


Devise = Literal["CHF", "EUR", "USD"]
# Un prix saisi pour chaque devise : une devise absente n'a pas de prix (jamais converti d'une autre).
PrixDevises = dict[Devise, Annotated[float, Field(ge=0, le=10_000_000)]]


class Recharge(Strict):
    """Le paquet qu'achète une recharge."""

    conversations: int = Field(gt=0, le=1_000_000)
    # Le prix d'avant, dans la devise du catalogue ; prix_devises, quand il est là, fait foi.
    prix: float = Field(default=0, ge=0)
    prix_devises: PrixDevises | None = None


class Forfait(Strict):
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{1,39}$")
    nom: str = Field(min_length=1, max_length=60)
    # Le prix d'avant, dans la devise du catalogue ; prix_devises, quand il est là, fait foi.
    prix_mensuel: float = Field(default=0, ge=0)
    prix_devises: PrixDevises | None = None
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

    @model_validator(mode="after")
    def prix_par_devise(self):
        """Un catalogue d'avant (sans prix_devises) se lit comme un seul prix, dans sa devise ; un prix saisi dans la devise
        du catalogue se reporte sur l'ancien champ, que les lecteurs d'avant lisent encore."""
        for x in [*self.forfaits, *(f.recharge for f in self.forfaits if f.recharge)]:
            ancien = "prix_mensuel" if isinstance(x, Forfait) else "prix"
            if x.prix_devises is None:
                if self.devise in DEVISES:
                    x.prix_devises = {self.devise: getattr(x, ancien)}
            elif self.devise in x.prix_devises:
                setattr(x, ancien, x.prix_devises[self.devise])
        return self


def au_centime(v: float) -> float:
    """Un montant de contrat se facture tel quel : pas plus de deux décimales."""
    if round(v, 2) != v:
        raise ValueError("deux décimales au plus")
    return v


class RechargeContrat(Strict):
    conversations: int = Field(gt=0, le=1_000_000)
    prix: float = Field(gt=0, le=10_000_000)

    _centimes = field_validator("prix")(au_centime)


class Contrat(Strict):
    """Le contrat d'une entreprise, hors catalogue : ses montants sont dans sa devise, celle de sa fiche."""

    nom: str = Field(default="Entreprise", min_length=1, max_length=60)
    prix_mensuel: float = Field(gt=0, le=10_000_000)
    devise: Devise
    conversations: int = Field(ge=0, le=10_000_000)  # par mois
    remise_annuelle: float = Field(default=0, ge=0, le=50)  # en %, sur le prix mensuel payé à l'année
    recharge: RechargeContrat | None = None
    # Facturée une seule fois, avec le premier paiement.
    mise_en_service: float = Field(default=0, ge=0, le=10_000_000)
    # « facture » : une facture par période, à payer sous echeance_jours ; « carte » : le lien de paiement.
    paiement: Literal["facture", "carte"] = "facture"
    echeance_jours: int = Field(default=30, ge=1, le=90)
    # Le numéro de commande que l'entreprise veut lire sur ses factures.
    bon_de_commande: str | None = Field(default=None, max_length=60, pattern=r"^[^\x00-\x1f\x7f]+$")

    _centimes = field_validator("prix_mensuel", "mise_en_service")(au_centime)

    def forfait(self) -> Forfait:
        """Ses chiffres sous la forme d'un forfait : le reste de l'atelier compte un contrat comme un forfait du catalogue."""
        r = self.recharge
        return Forfait(id=SUR_CONTRAT, nom=self.nom, prix_mensuel=self.prix_mensuel, prix_devises={self.devise: self.prix_mensuel},
                       conversations=self.conversations, remise_annuelle=self.remise_annuelle,
                       recharge=Recharge(conversations=r.conversations, prix=r.prix, prix_devises={self.devise: r.prix}) if r else None)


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


def lire_proposes(reglages) -> list[str]:
    """Les forfaits que les entreprises voient dans leur espace, ceux que MEGGA a cochés. Aucun par défaut : un ancien tarif ou
    un forfait taillé pour une entreprise ne se montre jamais aux autres sans que quelqu'un l'ait voulu. À part du catalogue :
    un atelier d'avant, qui refuse un champ inconnu, le lit encore."""
    lus = reglages.lire(CLE_PROPOSES)
    return [x for x in lus if isinstance(x, str)] if isinstance(lus, list) else []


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


def prix_en(x: Forfait | Recharge, devise: str) -> float | None:
    """Le prix saisi dans cette devise (le mois d'un forfait, le paquet d'une recharge) ; None : aucun prix dans cette devise."""
    return (x.prix_devises or {}).get(devise)


def prix_du_mois(f: Forfait, rythme: str, devise: str | None = None) -> float | None:
    """Le prix d'un mois, remise à l'année comprise : dans la devise donnée (None sans prix), sinon l'ancien prix."""
    base = f.prix_mensuel if devise is None else prix_en(f, devise)
    if base is None:
        return None
    return round(base * (1 - f.remise_annuelle / 100), 2) if rythme == "annuel" else base


def forfait_du_client(catalogue: Catalogue, a: Abonnement, contrat: Contrat | None) -> Forfait | None:
    """Le forfait d'un abonnement : celui de son contrat, sinon celui du catalogue ; None s'il n'existe plus."""
    if a.forfait == SUR_CONTRAT:
        return contrat.forfait() if contrat else None
    return next((f for f in catalogue.forfaits if f.id == a.forfait), None)


def achat_de(f: Forfait, a: Abonnement, devise: str) -> dict | None:
    """Ce que Stripe encaisse à chaque période : le forfait, le rythme, le prix de la période (douze mois à l'année) et la
    devise ; None sans prix dans cette devise."""
    mois = prix_du_mois(f, a.rythme, devise)
    if mois is None:
        return None
    return {"forfait": f.id, "rythme": a.rythme, "prix": round(mois * (12 if a.rythme == "annuel" else 1), 2), "devise": devise}


def prix_preleve(s: dict, devise: str) -> float | None:
    """Le prix d'un mois que Stripe encaisse vraiment (« preleve », écrit quand l'abonnement est relié ou change de prix) :
    un prix changé au catalogue ne change pas un abonnement déjà pris. None : pas relié, ou relié avant que ce prix soit gardé."""
    p = s.get("preleve") or {}
    if not s.get("abonnement") or p.get("devise") != devise or not isinstance(p.get("prix"), (int, float)):
        return None
    return round(p["prix"] / 12, 2) if p.get("rythme") == "annuel" else p["prix"]


def deja_facture(s: dict) -> bool:
    """Stripe a déjà facturé cette entreprise, ou l'a peut-être fait (« ouverture », un geste coupé). Ce que l'atelier en garde
    (son client Stripe, ses abonnements résiliés, sa mise en service) ne s'efface plus : sans lui, tout se facturerait deux fois."""
    return any(s.get(k) for k in ("abonnement", "ouverture", "resilies", "seconds_resilies", "mise_en_service_facturee"))


def _retard(s: dict, statut: str, quand: float, depuis: float | None = None) -> dict:
    """L'état de Stripe avec la date du début du retard : posée au premier passage en retard, retirée dès qu'il est payé.
    `depuis` : l'échéance de la plus ancienne facture impayée, quand on la connaît."""
    if statut == "retard" and depuis is not None:
        return {**s, "retard_depuis": int(depuis)}
    if statut == "retard":
        return s if s.get("retard_depuis") else {**s, "retard_depuis": int(quand)}
    return {k: v for k, v in s.items() if k != "retard_depuis"}


class Abonnements:
    """L'abonnement de chaque client (megga_abonnements), son contrat s'il en a un, et ses recharges (megga_recharges)."""

    def __init__(self, url: str):
        self._e, self._a = _table(
            url,
            "megga_abonnements",
            Column("client", String(63), primary_key=True),
            Column("valeur", String(2000), nullable=False, info={"json": True}),
            # Les identifiants Stripe du client et l'état de ses paiements (session, recharges, abonnements résiliés) : sans borne.
            Column("stripe", Text, nullable=True, info={"json": True}),
            Column("maj_le", Float, nullable=False),
            # Le contrat de l'entreprise (Contrat) ; vide : un forfait du catalogue. Sa colonne s'ajoute seule à une table d'avant.
            Column("contrat", Text, nullable=True, info={"json": True}),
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
            # La devise du prix (07.12.2026) ; vide : une recharge d'avant, dans la devise du catalogue.
            Column("devise", String(3), nullable=True),
            Index("ux_megga_recharges_reference", "reference", unique=True, sqlite_where=text("reference IS NOT NULL"),
                  postgresql_where=text("reference IS NOT NULL")),
            sqlite_autoincrement=True,
        )
        # Les factures de Stripe, payées ou refusées : une ligne par facture (son identifiant), jamais deux.
        _, self._f = _table(
            url,
            "megga_factures",
            Column("id", String(100), primary_key=True),
            Column("client", String(63), nullable=False, index=True),
            Column("quand", Float, nullable=False, index=True),
            Column("genre", String(20), nullable=False),  # abonnement, recharge
            Column("statut", String(10), nullable=False),  # payee, refusee
            Column("devise", String(3), nullable=False),
            Column("montant", Float, nullable=False),
            Column("forfait", String(40), nullable=True),
            # Ce que le paiement a réglé (la transaction de Stripe) : la devise du compte, le montant, le taux du jour.
            Column("devise_reglement", String(3), nullable=True),
            Column("montant_regle", Float, nullable=True),
            Column("taux", Float, nullable=True),
            # La dernière lecture du règlement restée sans réponse (aucun paiement par carte, une transaction pas encore
            # écrite, un refus de Stripe) : la facture ne se relit qu'un jour plus tard (sans_reglement).
            Column("reglement_essaye", Float, nullable=True),
        )

        # Le forfait qu'une entreprise demande depuis son espace : une demande au plus par entreprise, qui ne change ni son
        # abonnement ni son paiement. MEGGA y répond.
        _, self._d = _table(
            url,
            "megga_demandes_forfait",
            Column("client", String(63), primary_key=True),
            Column("forfait", String(40), nullable=False),
            Column("rythme", String(10), nullable=False),
            Column("quand", Float, nullable=False),
        )

    def demandes(self) -> dict[str, dict]:
        """Les demandes sans réponse : {client: {forfait, rythme, quand}}."""
        with self._e.connect() as c:
            return {l.client: {"forfait": l.forfait, "rythme": l.rythme, "quand": l.quand} for l in c.execute(select(self._d)).all()}

    def demander(self, client: str, forfait: str, rythme: str) -> bool:
        """Remplace la demande de l'entreprise. La même demande refaite garde sa date : son attente ne repart pas de zéro.
        Faux si le forfait est déjà le sien ou si un contrat vient d'être établi : relu sous le verrou que `regler` prend aussi."""
        d, t = self._d, self._a
        with ecriture(self._e, verrou=f"demande:{client}") as c:
            ligne = c.execute(select(t.c.valeur).where(t.c.client == client)).scalar()
            a = json.loads(ligne) if ligne else {}
            if a.get("forfait") == SUR_CONTRAT or (a.get("statut") != "parti" and (a.get("forfait"), a.get("rythme")) == (forfait, rythme)):
                return False
            avant = c.execute(select(d).where(d.c.client == client)).first()
            if avant is not None and (avant.forfait, avant.rythme) == (forfait, rythme):
                return True
            c.execute(delete(d).where(d.c.client == client))
            c.execute(insert(d).values(client=client, forfait=forfait, rythme=rythme, quand=time.time()))
        return True

    def oublier_demande(self, client: str) -> bool:
        with ecriture(self._e) as c:
            return c.execute(delete(self._d).where(self._d.c.client == client)).rowcount > 0

    def tous(self) -> dict[str, Abonnement]:
        with self._e.connect() as c:
            lignes = c.execute(select(self._a.c.client, self._a.c.valeur)).all()
        return {l.client: Abonnement.model_validate(json.loads(l.valeur)) for l in lignes}

    def contrats(self) -> dict[str, Contrat]:
        with self._e.connect() as c:
            lignes = c.execute(select(self._a.c.client, self._a.c.contrat).where(self._a.c.contrat.is_not(None))).all()
        return {l.client: Contrat.model_validate(json.loads(l.contrat)) for l in lignes}

    def contrat(self, client: str) -> Contrat | None:
        with self._e.connect() as c:
            v = c.execute(select(self._a.c.contrat).where(self._a.c.client == client)).scalar()
        return Contrat.model_validate(json.loads(v)) if v else None

    def regler(self, client: str, a: Abonnement, contrat: Contrat | None = None, encaisse: str | None = None) -> None:
        """L'abonnement réglé par MEGGA, et son contrat s'il est donné, dans la même transaction. Un statut changé à la main
        prend l'heure du geste (statut_quand) : un événement de Stripe créé avant lui, livré ensuite, ne le défait pas
        (statut ; phase 5 de la base). Un autre changement (le forfait, le seuil) ne touche pas à cette heure.

        Le statut relu ici reste, quoi qu'en dise la page : avec un contrat, pour une entreprise payée sur facture (son retard se
        lit chez Stripe), et si l'abonnement que Stripe encaissait au début du geste (`encaisse`) a été résilié entre-temps."""
        t = self._a
        en_plus = {"contrat": json.dumps(contrat.model_dump(), ensure_ascii=False)} if contrat else {}
        d = self._d
        with ecriture(self._e, verrou=f"demande:{client}") as c:
            # Sa demande a sa réponse : le forfait demandé, ou un contrat.
            voulue = d.c.client == client
            c.execute(delete(d).where(voulue if a.forfait == SUR_CONTRAT else voulue & (d.c.forfait == a.forfait) & (d.c.rythme == a.rythme)))
            ligne = c.execute(select(t.c.valeur, t.c.stripe).where(t.c.client == client).with_for_update()).first()
            quand = int(time.time())
            etat = json.loads(ligne.stripe) if ligne is not None and ligne.stripe else {}
            if ligne is not None and (contrat or etat.get("encaissement") == "facture" or (encaisse and etat.get("abonnement") != encaisse)):
                a = a.model_copy(update={"statut": json.loads(ligne.valeur)["statut"]})
            v = json.dumps(a.model_dump(), ensure_ascii=False)
            if ligne is None:
                if a.statut == "retard":
                    en_plus["stripe"] = json.dumps(_retard({}, a.statut, quand))
                c.execute(insert(t).values(client=client, valeur=v, maj_le=time.time(), **en_plus))
                return
            valeurs = {"valeur": v, "maj_le": time.time(), **en_plus}
            if json.loads(ligne.valeur).get("statut") != a.statut:
                valeurs["stripe"] = json.dumps({**_retard(etat, a.statut, quand), "statut_quand": quand})
            c.execute(update(t).where(t.c.client == client).values(**valeurs))

    def retirer(self, client: str) -> bool:
        with ecriture(self._e) as c:
            return c.execute(delete(self._a).where(self._a.c.client == client)).rowcount > 0

    def recharger(self, client: str, conversations: int, prix: float, source: str, quand: float | None = None,
                  reference: str | None = None, avec=None, devise: str | None = None) -> dict | None:
        """Une recharge ; None si sa référence (une facture Stripe) est déjà comptée. Deux livraisons du même événement au
        même instant n'en comptent qu'une : sous Postgres, un verrou sur la référence sérialise la lecture et l'écriture
        (READ COMMITTED les laissait passer toutes les deux) ; sous SQLite, le verrou d'écriture pris dès le début.
        `avec(c)` : une écriture de plus dans la même transaction, seulement si la recharge est comptée (l'e-mail du
        parrainage qu'elle doit, atelier/parrainage.py : l'un ne va jamais sans l'autre)."""
        r = {"client": client, "quand": quand or time.time(), "conversations": conversations, "prix": prix, "source": source,
             "reference": reference, "devise": devise}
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

    # Les factures

    def noter_facture(self, f: dict) -> None:
        """Une facture de Stripe, notée une fois (son identifiant) ; rejouée, rien ne change, sauf une facture refusée puis
        payée, qui passe payée. Jamais payée puis refusée : l'ordre des livraisons n'est pas garanti."""
        t = self._f
        try:
            with ecriture(self._e, verrou=f"facture:{f['id']}") as c:
                avant = c.execute(select(t.c.statut).where(t.c.id == f["id"])).scalar()
                if avant is None:
                    c.execute(insert(t).values(**f))
                elif avant == "refusee" and f["statut"] == "payee":
                    c.execute(update(t).where(t.c.id == f["id"]).values(statut="payee", quand=f["quand"], montant=f["montant"]))
        except IntegrityError:  # notée au même instant par une autre livraison : la sienne vaut celle-ci
            return

    def factures(self, depuis: float) -> list[dict]:
        with self._e.connect() as c:
            return [dict(l) for l in c.execute(select(self._f).where(self._f.c.quand >= depuis).order_by(self._f.c.quand.desc())).mappings()]

    def sans_reglement(self, limite: int, maintenant: float | None = None) -> list[str]:
        """Les factures payées dont on n'a pas encore lu le règlement, les plus récentes d'abord ; une facture déjà essayée
        sans réponse attend un jour (REESSAI_REGLEMENT_S) avant d'être relue."""
        t = self._f
        avant = (time.time() if maintenant is None else maintenant) - REESSAI_REGLEMENT_S
        with self._e.connect() as c:
            return list(c.execute(select(t.c.id).where(t.c.statut == "payee", t.c.taux.is_(None),
                                                       (t.c.reglement_essaye.is_(None)) | (t.c.reglement_essaye < avant))
                                  .order_by(t.c.quand.desc()).limit(limite)).scalars())

    def reglement_essaye(self, facture: str, maintenant: float | None = None) -> None:
        """Le règlement de cette facture n'a rien donné cette fois : relu dans un jour au plus tôt."""
        t = self._f
        with ecriture(self._e) as c:
            c.execute(update(t).where(t.c.id == facture, t.c.taux.is_(None))
                      .values(reglement_essaye=time.time() if maintenant is None else maintenant))

    def payeurs(self) -> set[str]:
        """Les clients qui ont au moins une facture payée par Stripe."""
        t = self._f
        with self._e.connect() as c:
            return {x for (x,) in c.execute(select(t.c.client).where(t.c.statut == "payee").distinct())}

    def a_paye(self, client: str) -> bool:
        """Au moins une facture payée par Stripe (un abonnement ou une recharge)."""
        t = self._f
        with self._e.connect() as c:
            return c.execute(select(t.c.id).where(t.c.client == client, t.c.statut == "payee").limit(1)).first() is not None

    def poser_reglement(self, facture: str, devise: str, montant: float, taux: float) -> None:
        """Ce que le paiement a réglé, lu une fois chez Stripe : jamais réécrit ensuite."""
        t = self._f
        with ecriture(self._e) as c:
            c.execute(update(t).where(t.c.id == facture, t.c.taux.is_(None))
                      .values(devise_reglement=devise, montant_regle=montant, taux=taux))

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

    def retards(self) -> dict[str, float]:
        """Depuis quand chaque client en retard l'est (secondes) ; un retard d'avant cette date gardée compte depuis sa mise à jour."""
        with self._e.connect() as c:
            lignes = c.execute(select(self._a.c.client, self._a.c.valeur, self._a.c.stripe, self._a.c.maj_le)).all()
        return {l.client: (json.loads(l.stripe) if l.stripe else {}).get("retard_depuis") or l.maj_le
                for l in lignes if json.loads(l.valeur).get("statut") == "retard"}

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

    def statut(self, client: str, statut: str, quand: int | None = None, depuis: float | None = None) -> bool:
        """Le statut d'un abonnement, d'après Stripe (payé, en retard, résilié). Lu et écrit dans une même transaction,
        la ligne verrouillée : un forfait changé au même instant n'est jamais remis à l'ancien (plan, 5.7).

        `quand` : l'heure de création de l'événement chez Stripe (created). Stripe ne garantit pas l'ordre de livraison :
        un événement créé avant celui qui a posé le statut courant (statut_quand, ou le geste de MEGGA) ne le change pas,
        rend faux (jamais un statut plus ancien sur un plus récent ; phase 5 de la base, plan 6.4). À la même seconde, il
        passe : Stripe ne dit pas lequel vient avant. Sans `quand`, le statut s'applique, comme avant. (Le rejugement d'un
        second abonnement repose statut_quand dans la transaction de son lien : routes_stripe.traiter.)"""
        t = self._a
        with ecriture(self._e) as c:
            ligne = c.execute(select(t.c.valeur, t.c.stripe).where(t.c.client == client).with_for_update()).first()
            if ligne is None:
                return False
            s = json.loads(ligne.stripe) if ligne.stripe else {}
            avant = s.get("statut_quand")
            if quand is not None and isinstance(avant, (int, float)) and quand < avant:
                return False
            a = Abonnement.model_validate(json.loads(ligne.valeur))
            valeurs: dict = {}
            nouveau = _retard(s, statut, quand if quand is not None else time.time(), depuis)
            if a.statut != statut:
                valeurs["valeur"] = json.dumps(a.model_copy(update={"statut": statut}).model_dump(), ensure_ascii=False)
            if quand is not None and (not isinstance(avant, (int, float)) or quand > avant):
                nouveau = {**nouveau, "statut_quand": int(quand)}
            if nouveau != s:
                valeurs["stripe"] = json.dumps(nouveau)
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
        stripe: dict[str, dict] | None = None, devises: dict[str, str] | None = None,
        contrats: dict[str, Contrat] | None = None) -> dict:
    """Les clients payants : pour chacun, son mois en cours (enveloppe, conversations, revenu, coût, marge) ; puis les totaux.

    `releve` : le relevé rassemblé (atelier/releves.py) sur au moins 31 jours ; `recharges` : celles des 31 derniers jours.
    `devises` : la devise de chaque client (atelier/devises.py) ; sans elle, celle du catalogue, comme avant.
    `contrats` : le contrat de chaque entreprise qui en a un ; il ne compte que si son abonnement est « sur-contrat ».

    Chaque montant reste dans sa devise : le revenu de chacun dans la sienne (revenu), et par devise (revenu_par_devise)
    quand une recharge d'avant est dans une autre ; les totaux, par devise. La console les convertit dans la devise de lecture
    au taux de chaque facture. La marge ne se calcule ici que dans la devise du relevé.
    """
    par_client = {c["id"]: c for c in releve.get("clients") or []}
    devise_couts = releve.get("devise")
    lignes = []
    for client, a in sorted(abonnements.items()):
        devise = (devises or {}).get(client) or catalogue.devise
        contrat, s = (contrats or {}).get(client), (stripe or {}).get(client) or {}
        f = forfait_du_client(catalogue, a, contrat)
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
        affiche = prix_du_mois(f, a.rythme, devise) if f else None
        # Relié à Stripe, le mois compte ce que Stripe encaisse vraiment, pas le prix du catalogue d'aujourd'hui.
        preleve = prix_preleve(s, devise)
        prix = affiche if preleve is None else preleve
        # Les recharges du mois, par devise : une recharge d'avant, sans devise, est dans celle du catalogue.
        recharges_par_devise: dict[str, float] = {}
        for r in achats:
            d = r.get("devise") or catalogue.devise
            recharges_par_devise[d] = recharges_par_devise.get(d, 0) + r["prix"]
        par_devise: dict[str, float] = dict(recharges_par_devise)
        if prix is not None and paie:
            par_devise[devise] = par_devise.get(devise, 0) + prix
        par_devise = {d: round(v, 2) for d, v in par_devise.items() if v}
        recharges_par_devise = {d: round(v, 2) for d, v in recharges_par_devise.items() if v}
        revenu = par_devise.get(devise, 0)
        seule = set(par_devise) <= {devise}
        reste = enveloppe - consommees
        seuil = a.seuil_recharge if a.seuil_recharge is not None else enveloppe * PROCHE_PART
        lignes.append({
            "client": client,
            "entreprise": c.get("entreprise"),
            "devise": devise,
            "abonnement": a.model_dump(),
            "forfait_inconnu": f is None,
            "forfait_nom": f.nom if f else None,
            "contrat": contrat.model_dump() if contrat and a.forfait == SUR_CONTRAT else None,
            "mois": {"debut": depuis},
            "enveloppe": enveloppe,
            "consommees": consommees,
            "reste": reste,
            "proche": a.statut != "parti" and enveloppe > 0 and reste <= seuil,
            # prix : les recharges dans la devise du client ; prix_par_devise : toutes, chacune dans la sienne.
            "recharges": {"nombre": len(achats), "conversations": sum(r["conversations"] for r in achats),
                          "prix": recharges_par_devise.get(devise, 0), "prix_par_devise": recharges_par_devise},
            "revenu": revenu,
            "revenu_par_devise": par_devise,
            # Aucun prix du forfait dans la devise du client : rien n'est compté, rien n'est converti.
            "prix_manquant": f is not None and prix is None,
            "cout": cout,
            "marge": round(revenu - cout, 2) if seule and devise == devise_couts else None,
            # Relié à Stripe (un abonnement payé par carte) ; une recharge prélevée attend la réponse de la banque.
            "stripe": {"relie": bool(s.get("abonnement")), "recharge_en_cours": bool(s.get("recharge_en_cours")),
                       # Comment Stripe encaisse : « facture » (à payer sous échéance) ou « carte » ; null, pas relié.
                       "encaissement": (s.get("encaissement") or "carte") if s.get("abonnement") else None,
                       # La fin d'un abonnement résilié pour la fin de sa période (secondes).
                       "fin_prevue": s.get("fin_prevue") if s.get("abonnement") else None,
                       "periode_fin": s.get("periode_fin") if s.get("abonnement") else None,
                       # La mise en service du contrat est déjà partie sur une facture : elle ne se facture qu'une fois.
                       "mise_en_service_facturee": bool(s.get("mise_en_service_facturee")),
                       # Déjà facturée par Stripe : son dossier ne se retire plus.
                       "deja_facture": deja_facture(s),
                       # Le mois que Stripe encaisse, quand il n'est plus celui du forfait : un prix ou un rythme changé depuis.
                       "ecart_prix": preleve if preleve is not None and affiche is not None and (
                           preleve != round(affiche, 2) or s["preleve"].get("rythme") != a.rythme) else None},
            "retard_depuis": s.get("retard_depuis") if a.statut == "retard" else None,
            # Ce que l'entreprise a choisi pour ses conversations épuisées (atelier/depassement.py) ; « attente » : ce qui manque
            # pour facturer un mois clos.
            "depassement": {"choix": (s.get("usage") or {}).get("choix"), "suspendu": s.get("suspendu") is True,
                            "plafond": (s.get("usage") or {}).get("plafond"), "plafond_atteint": plafond_atteint(s.get("usage") or {}),
                            "plafond_aveugle": bool((s.get("usage") or {}).get("depense_inconnue")),
                            "attente": next((m["attente"] for m in (s.get("usage") or {}).get("a_clore") or [] if m.get("attente")), None)
                            or (s.get("usage_a_facturer") or {}).get("erreur"),
                            "impaye": any(x["des"] <= time.time() for x in s.get("usage_impayes") or []), "facture": s.get("usage_facture"),
                            "a_facturer": bool(s.get("usage_a_facturer"))},
        })
    compte = {s: sum(1 for l in lignes if l["abonnement"]["statut"] == s) for s in STATUTS}
    par_devise: dict[str, float] = {}
    for l in lignes:
        for d, v in l["revenu_par_devise"].items():
            par_devise[d] = round(par_devise.get(d, 0) + v, 2)
    # Le revenu d'une seule devise s'additionne ; plusieurs : seulement par devise (la console les convertit).
    une = set(par_devise) <= {catalogue.devise}
    revenu = par_devise.get(catalogue.devise, 0) if une else None
    # Le coût de tous les abonnés, essais compris : un essai coûte sans rapporter, la marge le dit.
    cout = round(sum(l["cout"] for l in lignes), 4)
    return {
        "devise": catalogue.devise,
        "devise_couts": devise_couts,
        "catalogue": catalogue.model_dump(),
        "clients": lignes,
        "totaux": {**compte, "revenu": revenu, "revenu_par_devise": par_devise, "cout": cout,
                   "marge": round(revenu - cout, 2) if revenu is not None and catalogue.devise == devise_couts else None,
                   "proches": sum(1 for l in lignes if l["proche"])},
    }


def _epoch(d: date) -> float:
    """Minuit UTC du jour : les jours du relevé sont en UTC."""
    return float(calendar.timegm(d.timetuple()))
