"""Le parrainage des entreprises (27.11.2026, décisions de Thomas, docs/parrainage.md) : une entreprise en recommande une
autre ; au premier abonnement payé de la seconde, les deux reçoivent des conversations, ajoutées au mois en cours comme
une recharge (source « parrainage », prix 0).

Chaque client a un code (8 caractères d'un alphabet sans confusion), créé à la première demande. Un filleul a au plus un
parrain, pour toujours, et se rattache tant qu'il n'a rien payé. Rien n'est donné à l'inscription. Chaque crédit porte
une référence unique (`parrainage:<filleul>:parrain`, `parrainage:<filleul>:filleul`), que la table des recharges refuse
en double : un événement de Stripe relivré ne donne rien de plus, et reprend une remise arrêtée à mi-chemin.

Les courriels partent par la porte, à l'adresse que l'entreprise a donnée à Stripe en payant ; jamais le nom d'un filleul.

Ils ne partent qu'une fois recopié ce qu'ils annoncent (phase 5 de la base chez Cloudflare) : chaque crédit marque son
e-mail dû (a_prevenir) dans la même transaction que lui, le rattachement de même pour le sien ; ils partent après une
recopie confirmée (envoyer_dus : la route des événements de Stripe, le rattrapage, un rattachement). Un e-mail n'annonce
jamais un crédit qu'une panne pourrait effacer. Il n'est retiré qu'une fois parti, refusé pour de bon par la porte, ou
après trois essais en échec dans ce processus ; une réponse perdue (la porte a pu l'envoyer) le compte comme parti. Un
503 (Stripe relivre), une remise arrêtée à mi-chemin, un envoi coupé ou une erreur ne le perdent plus, et les e-mails ne
font jamais échouer un événement ni le rattrapage.
"""

from __future__ import annotations

import asyncio
import calendar
import logging
import re
import secrets
import threading
import time
from datetime import datetime, timezone

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Column, Float, Integer, String, delete, func, insert, select, update
from sqlalchemy.exc import IntegrityError

from noyau import base_locale
from noyau.stockage import _table

from .forfaits import PAYANTS, Abonnements
from .porte import PorteErreur
from .regles import Refus

log = logging.getLogger("megga.atelier")

CLE = "parrainage"
ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
LONGUEUR = 8
FORME = re.compile(f"^[{ALPHABET}]{{{LONGUEUR}}}$")
ETATS = ("inscrit", "recompense", "plafond", "refuse")
SOURCE = "parrainage"  # la source des recharges offertes
# Les e-mails encore dus (colonne a_prevenir, des bits) : au filleul, au parrain récompensé, au parrain arrivé à son
# plafond, au parrain d'un nouveau filleul. Les deux premiers sont posés avec leur crédit, le troisième avec l'état, le
# dernier avec le rattachement.
AU_FILLEUL, AU_PARRAIN, PLAFOND_ATTEINT, A_L_INSCRIPTION = 1, 2, 4, 8
# L'ordre d'envoi : l'inscription avant la récompense.
BITS = (A_L_INSCRIPTION, AU_FILLEUL, AU_PARRAIN, PLAFOND_ATTEINT)
NOMS_DES_BITS = {AU_FILLEUL: "au filleul", AU_PARRAIN: "au parrain", PLAFOND_ATTEINT: "plafond", A_L_INSCRIPTION: "inscription"}
# Un e-mail en échec n'est pas retenté avant ces délais (secondes), quel que soit le nombre d'événements entre-temps (ceux
# d'un même paiement arrivent ensemble) ; au-delà du dernier essai compté, il est abandonné (journalisé). Une porte
# injoignable ou mal réglée ne compte pas : l'e-mail n'y est pour rien, il attend le premier délai (relecture de la
# seconde ronde).
ESPACEMENTS = (60, 600)
ESSAIS = len(ESPACEMENTS) + 1


class Reglage(BaseModel):
    """Le réglage de l'atelier (clé « parrainage »), modifiable par MEGGA dans la console."""

    model_config = ConfigDict(extra="forbid", strict=True)

    actif: bool = True  # faux : plus aucun rattachement ni aucune récompense (les parrainages restent « inscrit »)
    conversations_parrain: int = Field(default=100, ge=0, le=100_000)
    conversations_filleul: int = Field(default=100, ge=0, le=100_000)
    plafond_annuel: int = Field(default=10, ge=0, le=1000)  # parrainages récompensés par parrain et par année civile


def debut_de_l_annee(maintenant: float) -> float:
    """Le 1er janvier, minuit UTC, de l'année de `maintenant`."""
    return float(calendar.timegm((datetime.fromtimestamp(maintenant, timezone.utc).year, 1, 1, 0, 0, 0)))


def nouveau_code() -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(LONGUEUR))


def lire_code(brut) -> str:
    """Un code saisi : espaces et casse ne comptent pas ; une autre forme est refusée."""
    code = brut.strip().replace(" ", "").upper() if isinstance(brut, str) else ""
    if not FORME.fullmatch(code):
        raise Refus(422, f"code de parrainage : {LONGUEUR} lettres ou chiffres")
    return code


class Parrainages:
    """Les codes (megga_parrainage_codes) et les parrainages (megga_parrainages) des entreprises."""

    def __init__(self, url: str, reglages, abonnements: Abonnements):
        self._reglages, self._abonnements = reglages, abonnements
        self._e, self._c = _table(
            url,
            "megga_parrainage_codes",
            Column("code", String(LONGUEUR), primary_key=True),
            Column("client", String(63), nullable=False, index=True),
            Column("actif", Integer, nullable=False, default=1),  # 0 : changé par le client, ou suspendu par MEGGA
            Column("suspendu", Integer, nullable=False, default=0),  # 1 : suspendu par MEGGA (pas d'autre code)
            Column("cree_le", Float, nullable=False),
        )
        _, self._p = _table(
            url,
            "megga_parrainages",
            Column("filleul", String(63), primary_key=True),  # un filleul, un parrain
            Column("parrain", String(63), nullable=True, index=True),  # vide : parrain effacé depuis
            Column("code", String(LONGUEUR), nullable=False),
            Column("etat", String(12), nullable=False, default="inscrit"),
            Column("motif", String(20), nullable=True),  # meme_client, megga
            Column("cree_le", Float, nullable=False),
            Column("paye_le", Float, nullable=True),
            # Les e-mails encore à envoyer (AU_FILLEUL, AU_PARRAIN, PLAFOND_ATTEINT, A_L_INSCRIPTION) ; 0 pour une base
            # d'avant (la colonne ajoutée à 0 : rien n'est renvoyé).
            Column("a_prevenir", Integer, nullable=False, default=0),
        )
        # L'atelier est un seul processus : une écriture du parrainage à la fois. Le paiement arrive par deux événements
        # presque ensemble (fin du paiement, facture payée) ; la référence d'une recharge n'est vérifiée qu'avant l'écriture.
        self._verrou = threading.RLock()
        # Les e-mails dus en cours d'envoi dans ce processus, (filleul, bit) : jamais deux envois du même au même instant ;
        # les essais en échec de chacun ({n, suivant}) ; ceux partis dont le retrait de la base a échoué (seul le retrait se
        # reprend, jamais l'envoi).
        self._en_envoi: set[tuple[str, int]] = set()
        self._essais: dict[tuple[str, int], dict] = {}
        self._a_retirer: set[tuple[str, int]] = set()
        self._verrou_envoi = threading.Lock()

    # Le réglage

    def reglage(self) -> Reglage:
        return Reglage.model_validate(self._reglages.lire(CLE) or {})

    def regler(self, changements: dict) -> Reglage:
        """Le réglage changé (les champs donnés, les autres gardés) ; ValidationError s'il est invalide."""
        r = Reglage.model_validate({**self.reglage().model_dump(), **changements})
        self._reglages.ecrire(CLE, r.model_dump())
        return r

    # Les codes

    def _courant(self, c, client: str):
        """Le code en cours du client : actif, ou suspendu par MEGGA."""
        t = self._c
        return c.execute(select(t).where(t.c.client == client, (t.c.actif == 1) | (t.c.suspendu == 1))
                         .order_by(t.c.cree_le.desc())).mappings().first()

    def _inserer_code(self, c, client: str) -> str:
        for _ in range(20):
            code = nouveau_code()
            if c.execute(select(self._c.c.code).where(self._c.c.code == code)).first() is None:
                c.execute(insert(self._c).values(code=code, client=client, actif=1, suspendu=0, cree_le=time.time()))
                return code
        raise RuntimeError("aucun code de parrainage libre")  # 31^8 codes : n'arrive pas

    def code(self, client: str) -> dict:
        """Le code du client, créé à la première demande : {code, suspendu}."""
        with self._verrou, self._e.begin() as c:
            ligne = self._courant(c, client)
            if ligne is not None:
                return {"code": ligne["code"], "suspendu": bool(ligne["suspendu"])}
            return {"code": self._inserer_code(c, client), "suspendu": False}

    def changer_code(self, client: str) -> dict:
        """Un nouveau code ; l'ancien cesse de valoir, les filleuls déjà rattachés restent. Refusé si MEGGA l'a suspendu."""
        t = self._c
        with self._verrou, self._e.begin() as c:
            ligne = self._courant(c, client)
            if ligne is not None and ligne["suspendu"]:
                raise Refus(409, "votre code de parrainage est suspendu par MEGGA")
            c.execute(update(t).where(t.c.client == client, t.c.actif == 1).values(actif=0))
            return {"code": self._inserer_code(c, client), "suspendu": False}

    def suspendre(self, client: str, suspendu: bool) -> dict:
        """MEGGA suspend le code du client (il ne vaut plus, le client n'en crée pas d'autre), ou le rétablit."""
        t = self._c
        with self._verrou, self._e.begin() as c:
            ligne = self._courant(c, client)
            code = ligne["code"] if ligne is not None else self._inserer_code(c, client)
            c.execute(update(t).where(t.c.code == code).values(suspendu=int(suspendu), actif=int(not suspendu)))
        return {"client": client, "code": code, "suspendu": suspendu}

    # Le rattachement

    def a_paye(self, client: str) -> bool:
        """Le client a-t-il déjà payé un abonnement ? Relié à Stripe (ou l'a été), ou réglé à la main comme payant."""
        s = self._abonnements.stripe(client)
        a = self._abonnements.tous().get(client)
        return bool(s.get("abonnement") or s.get("resilies")) or (a is not None and a.statut in PAYANTS)

    def rattacher(self, filleul: str, brut) -> dict:
        """Rattache ce client au parrain de ce code ; rend {parrain}. L'e-mail au parrain est marqué dû dans la même
        transaction (A_L_INSCRIPTION) : il part après la recopie confirmée du rattachement (envoyer_dus), ou à la
        suivante (relecture de la phase 5 : sans confirmation, il était perdu)."""
        r = self.reglage()
        if not r.actif:
            raise Refus(409, "le parrainage est fermé pour l'instant")
        code = lire_code(brut)
        t = self._c
        with self._verrou:
            with self._e.connect() as c:
                ligne = c.execute(select(t).where(t.c.code == code)).mappings().first()
                deja = c.execute(select(self._p.c.filleul).where(self._p.c.filleul == filleul)).first()
            if ligne is None or not ligne["actif"] or ligne["suspendu"]:
                raise Refus(404, "code de parrainage inconnu ou désactivé")
            if ligne["client"] == filleul:
                raise Refus(422, "c'est votre propre code de parrainage")
            if deja is not None:
                raise Refus(409, "ce client a déjà un parrain")
            if self.a_paye(filleul):
                raise Refus(409, "un code de parrainage se saisit avant le premier paiement")
            try:
                with self._e.begin() as c:
                    c.execute(insert(self._p).values(filleul=filleul, parrain=ligne["client"], code=code, etat="inscrit",
                                                     cree_le=time.time(), a_prevenir=A_L_INSCRIPTION))
            except IntegrityError as e:  # rattaché au même instant par une autre requête
                raise Refus(409, "ce client a déjà un parrain") from e
        return {"parrain": ligne["client"]}

    # La récompense

    def _recompenses_de_l_annee(self, c, parrain: str, maintenant: float) -> int:
        p = self._p
        return c.execute(select(func.count()).select_from(p).where(
            p.c.parrain == parrain, p.c.etat == "recompense", p.c.paye_le >= debut_de_l_annee(maintenant))).scalar() or 0

    def recompenser(self, filleul: str) -> str | None:
        """Le premier abonnement payé de ce client : son parrainage est récompensé, une seule fois. Rejouable : un événement
        relivré reprend seulement les crédits qui manquent. Rend l'état du parrainage (« recompense », « plafond »), ou None.

        Chaque crédit donné marque son e-mail dû dans la même transaction (a_prevenir) ; le plafond atteint, avec l'état.
        Rien ne part d'ici : a_envoyer les envoie, une fois la recopie des crédits confirmée (routes_stripe)."""
        p = self._p
        with self._e.connect() as c:
            ligne = c.execute(select(p).where(p.c.filleul == filleul)).mappings().first()
        if ligne is None or ligne["etat"] == "refuse":
            return None  # le cas de presque tous les paiements : une lecture, rien d'autre
        r = self.reglage()
        if ligne["etat"] == "inscrit" and not r.actif:
            return None  # fermé : rien n'est donné, le parrainage reste inscrit
        parrain = ligne["parrain"]
        with self._verrou:
            etat = ligne["etat"]
            if etat == "inscrit":
                maintenant = time.time()
                client_filleul = self._abonnements.stripe(filleul).get("client")
                if parrain and client_filleul and client_filleul == self._abonnements.stripe(parrain).get("client"):
                    with self._e.begin() as c:
                        c.execute(update(p).where(p.c.filleul == filleul, p.c.etat == "inscrit")
                                  .values(etat="refuse", motif="meme_client", paye_le=maintenant))
                    log.warning("parrainage de %s refusé : même client Stripe que son parrain", filleul)
                    return None
                with self._e.begin() as c:
                    plein = parrain is not None and self._recompenses_de_l_annee(c, parrain, maintenant) >= r.plafond_annuel
                    nouvel = "plafond" if plein else "recompense"
                    # Un seul gagnant, même si deux événements arrivent ensemble ; l'e-mail du plafond dû avec l'état.
                    valeurs = {"etat": nouvel, "paye_le": maintenant}
                    if plein:
                        valeurs["a_prevenir"] = p.c.a_prevenir.op("|")(PLAFOND_ATTEINT)
                    gagne = c.execute(update(p).where(p.c.filleul == filleul, p.c.etat == "inscrit").values(**valeurs)).rowcount > 0
                    etat = nouvel if gagne else c.execute(select(p.c.etat).where(p.c.filleul == filleul)).scalar()
            if etat not in ("recompense", "plafond"):
                return None
            # Les crédits : chacun une seule fois (sa référence) ; ceux qui manquent après une panne sont repris ici.
            if r.conversations_filleul:
                # Son code, que l'e-mail lui annonce, écrit maintenant : avant la confirmation de la recopie (relecture).
                self.code(filleul)
                self._abonnements.recharger(filleul, r.conversations_filleul, 0, SOURCE, reference=f"parrainage:{filleul}:filleul",
                                            avec=self._du(filleul, AU_FILLEUL))
            if etat == "recompense" and parrain and r.conversations_parrain:
                self._abonnements.recharger(parrain, r.conversations_parrain, 0, SOURCE, reference=f"parrainage:{filleul}:parrain",
                                            avec=self._du(filleul, AU_PARRAIN))
        return etat

    def _du(self, filleul: str, bit: int):
        """L'e-mail d'un crédit marqué dû, dans la transaction du crédit (Abonnements.recharger, avec)."""
        p = self._p
        return lambda c: c.execute(update(p).where(p.c.filleul == filleul).values(a_prevenir=p.c.a_prevenir.op("|")(bit)))

    def dus(self) -> list[tuple[str, int]]:
        """Les e-mails de récompense dus à cet instant : (filleul, bits). À relever AVANT la confirmation de la recopie :
        elle ne couvre que ce qui était écrit avant elle, et une récompense écrite pendant qu'elle tourne (un autre événement,
        au même instant) attend sa propre confirmation (relecture de la phase 5)."""
        p = self._p
        with self._e.connect() as c:
            return [(l.filleul, int(l.a_prevenir)) for l in c.execute(select(p.c.filleul, p.c.a_prevenir).where(p.c.a_prevenir != 0))]

    def a_envoyer(self, dus: list[tuple[str, int]]) -> list[dict]:
        """Les e-mails de ces bits, relevés avant une recopie confirmée (dus), prêts à partir ({a, sujet, texte}).
        Chacun est retenu dans ce processus le temps de son envoi (un autre envoi au même instant ne le reprend pas), puis
        conclu (conclure). Pas avant son délai s'il a échoué ; jamais de nouveau s'il est parti et que seul son retrait a
        échoué (le retrait se reprend ici). Sans personne à prévenir (sans adresse, le parrain effacé) ou dépassé (l'e-mail
        d'inscription d'un parrainage qui n'est plus inscrit), son bit est retiré tout de suite. Une erreur ici rend tout
        ce qui a été pris (relecture de la ronde).
        Un arrêt brutal entre l'envoi et la recopie de son retrait le renvoie une fois (le RPO de la base) ; jamais un crédit
        annoncé avant sa recopie. Le texte annonce le crédit donné, pas le réglage du moment."""
        if not dus:
            return []
        p = self._p
        r, sortie, maintenant = self.reglage(), [], time.time()
        try:
            for filleul, bits in dus:
                for bit in BITS:
                    if not bits & bit:
                        continue
                    cle = (filleul, bit)
                    with self._verrou_envoi:
                        if cle in self._en_envoi or self._essais.get(cle, {}).get("suivant", 0) > maintenant:
                            continue
                        self._en_envoi.add(cle)
                        reprendre_le_retrait = cle in self._a_retirer
                    try:
                        if reprendre_le_retrait:
                            self._retirer(filleul, bit)
                            with self._verrou_envoi:
                                self._a_retirer.discard(cle)
                            message = None
                        else:
                            with self._e.connect() as c:
                                ligne = c.execute(select(p.c.parrain, p.c.a_prevenir, p.c.etat).where(p.c.filleul == filleul)).first()
                            du = ligne is not None and bool(ligne.a_prevenir & bit)
                            # Le parrainage fermé un instant par MEGGA : l'e-mail d'inscription d'un parrainage encore inscrit
                            # attend sa réouverture, dû encore (relecture de la troisième ronde : il était perdu).
                            attendre = du and bit == A_L_INSCRIPTION and ligne.etat == "inscrit" and not r.actif
                            message = self._message(filleul, ligne.parrain, bit, r, ligne.etat) if du and not attendre else None
                            if message is None and du and not attendre:
                                self._retirer(filleul, bit)
                    except BaseException:
                        self._liberer(cle)
                        raise
                    if message is None:
                        self._liberer(cle)
                        continue
                    sortie.append({**message, "_cle": cle})
        except BaseException:
            for m in sortie:
                self._liberer(m["_cle"])
            raise
        return sortie

    def _message(self, filleul: str, parrain: str | None, bit: int, r: Reglage, etat: str = "inscrit") -> dict | None:
        if bit == AU_FILLEUL:
            credit = self._abonnements.recharge(f"parrainage:{filleul}:filleul")
            liste = [(filleul, *texte_filleul(r, self.code(filleul)["code"], credit["conversations"] if credit else None))]
        elif bit == AU_PARRAIN and parrain:
            credit = self._abonnements.recharge(f"parrainage:{filleul}:parrain")
            with self._e.connect() as c:
                restants = max(0, r.plafond_annuel - self._recompenses_de_l_annee(c, parrain, time.time()))
            liste = [(parrain, *texte_parrain(r, restants, credit["conversations"] if credit else None))]
        elif bit == PLAFOND_ATTEINT and parrain:
            liste = [(parrain, *texte_plafond(r))]
        elif bit == A_L_INSCRIPTION and parrain and etat == "inscrit" and r.actif:
            # Seulement pour un parrainage encore inscrit et ouvert : il promet des conversations « quand elle s'abonnera »
            # (refusé, récompensé ou fermé, il est dépassé ; relecture de la seconde ronde).
            liste = [(parrain, *texte_inscription(r))]
        else:
            return None
        courriels = self._courriels(liste)
        return courriels[0] if courriels else None

    def _retirer(self, filleul: str, bit: int) -> None:
        p = self._p
        with self._e.begin() as c:
            c.execute(update(p).where(p.c.filleul == filleul, p.c.a_prevenir.op("&")(bit) == bit)
                      .values(a_prevenir=p.c.a_prevenir.op("&")(~bit)))

    def _liberer(self, cle: tuple[str, int]) -> None:
        with self._verrou_envoi:
            self._en_envoi.discard(cle)

    def conclure(self, message: dict, issue: str) -> None:
        """Après un envoi (issue_de) : « parti » ou « refuse », le bit retiré ; « a_reprendre », dû encore, pas avant son
        délai (ESPACEMENTS), et abandonné au-delà de ESSAIS essais (journalisé) ; « en_attente » (la porte injoignable ou
        mal réglée), dû encore, pas avant le premier délai, sans compter d'essai. Puis la clé libérée. Un retrait en échec
        d'un e-mail parti, refusé ou abandonné ne le renvoie jamais : seul le retrait se reprend (relecture)."""
        cle = message.get("_cle")
        if not cle:
            return
        try:
            if issue in ("a_reprendre", "en_attente"):
                with self._verrou_envoi:
                    e = self._essais.setdefault(cle, {"n": 0, "suivant": 0.0})
                    if issue == "a_reprendre":
                        e["n"] += 1
                    n = e["n"]
                    e["suivant"] = time.time() + ESPACEMENTS[min(max(n - 1, 0), len(ESPACEMENTS) - 1)]
                if n < ESSAIS:
                    return
                log.warning("courriel de parrainage abandonné après %d essais : %s, %s", n, cle[0], NOMS_DES_BITS.get(cle[1], cle[1]))
            for essai in range(3):  # une base occupée un instant : réessayé ici, avant de le remettre à plus tard
                try:
                    self._retirer(*cle)
                    break
                except Exception:
                    if essai == 2:
                        with self._verrou_envoi:
                            self._a_retirer.add(cle)
                        raise
                    time.sleep(0.2)
            with self._verrou_envoi:
                self._essais.pop(cle, None)
        finally:
            self._liberer(cle)

    def reprendre_les_retraits(self) -> None:
        """Les retraits en échec d'e-mails partis (_a_retirer), repris : à l'arrêt du serveur, avant que leur trace en mémoire
        ne se perde (relecture de la troisième ronde : l'e-mail repartait au démarrage). Ne lève rien."""
        with self._verrou_envoi:
            cles = list(self._a_retirer)
        for cle in cles:
            try:
                self._retirer(*cle)
            except Exception as e:  # noqa: BLE001
                log.warning("courriel de parrainage : retrait en échec à l'arrêt (%s) : %s, %s", type(e).__name__, cle[0],
                            NOMS_DES_BITS.get(cle[1], cle[1]))
                continue
            with self._verrou_envoi:
                self._a_retirer.discard(cle)

    def envoye(self, message: dict) -> None:
        """L'e-mail est parti : son bit retiré de la base, puis libéré."""
        self.conclure(message, "parti")

    def rendu(self, message: dict) -> None:
        """L'envoi a échoué ou a été coupé : l'e-mail reste dû, libéré pour la confirmation suivante."""
        cle = message.get("_cle")
        if cle:
            self._liberer(cle)

    def _courriels(self, liste: list[tuple[str, str, str]]) -> list[dict]:
        """À chaque client, son adresse donnée à Stripe ; sans adresse, pas de courriel."""
        sortie = []
        for client, sujet, texte in liste:
            a = self._abonnements.stripe(client).get("courriel")
            if a:
                sortie.append({"a": a, "sujet": sujet, "texte": texte})
        return sortie

    # Les gestes de MEGGA

    def refuser(self, filleul: str, motif: str = "megga") -> dict:
        """Refuse un parrainage encore inscrit : personne ne sera crédité."""
        p = self._p
        with self._verrou, self._e.begin() as c:
            fait = c.execute(update(p).where(p.c.filleul == filleul, p.c.etat == "inscrit").values(etat="refuse", motif=motif))
            if not fait.rowcount:
                etat = c.execute(select(p.c.etat).where(p.c.filleul == filleul)).scalar()
                if etat is None:
                    raise Refus(404, "aucun parrainage pour ce client")
                raise Refus(409, f"seul un parrainage encore inscrit se refuse (celui-ci : {etat})")
        return {"filleul": filleul, "etat": "refuse", "motif": motif}

    def effacer(self, client: str) -> None:
        """L'effacement d'un client : son code et son parrainage comme filleul disparaissent ; ceux où il était parrain
        perdent son identifiant (gardés pour les totaux, sans lien vers personne)."""
        p, t = self._p, self._c
        with self._verrou, self._e.begin() as c:
            c.execute(delete(t).where(t.c.client == client))
            c.execute(delete(p).where(p.c.filleul == client))
            c.execute(update(p).where(p.c.parrain == client).values(parrain=None))

    # Les vues

    def vue_client(self, client: str) -> dict:
        """Ce que voit le client : son code, un message prêt à envoyer, les montants, ses nombres (jamais qui), son parrain
        (son état seulement), et s'il peut encore saisir un code."""
        r, mien = self.reglage(), self.code(client)
        p = self._p
        maintenant = time.time()
        with self._e.connect() as c:
            par_etat = dict(c.execute(select(p.c.etat, func.count()).where(p.c.parrain == client).group_by(p.c.etat)).all())
            annee = self._recompenses_de_l_annee(c, client, maintenant)
            parrain = c.execute(select(p.c.etat).where(p.c.filleul == client)).scalar()
        return {
            "code": mien["code"],
            "message": None if mien["suspendu"] or not r.actif else message_a_envoyer(r, mien["code"]),
            "reglage": r.model_dump(),
            "annee": {"recompenses": annee, "restants": max(0, r.plafond_annuel - annee)},
            "inscrits": sum(par_etat.values()),  # tous ceux qui se sont rattachés à son code, quel que soit leur état
            "recompenses": par_etat.get("recompense", 0),
            "suspendu": mien["suspendu"],
            "parrain": None if parrain is None else {"etat": parrain},
            "peut_saisir": r.actif and parrain is None and not self.a_paye(client),
        }

    def vue_megga(self) -> dict:
        p, t = self._p, self._c
        with self._e.connect() as c:
            lignes = [dict(l) for l in c.execute(select(p).order_by(p.c.cree_le.desc())).mappings()]
            codes = c.execute(select(func.count()).select_from(t).where((t.c.actif == 1) | (t.c.suspendu == 1))).scalar() or 0
            suspendus = sorted(c.execute(select(t.c.client).where(t.c.suspendu == 1)).scalars())
        compte = {e: sum(1 for l in lignes if l["etat"] == e) for e in ETATS}
        return {
            "reglage": self.reglage().model_dump(),
            "totaux": {"codes": codes, "inscrits": compte["inscrit"], "recompenses": compte["recompense"],
                       "plafond": compte["plafond"], "refuses": compte["refuse"],
                       "conversations_donnees": self._abonnements.conversations_de(SOURCE)},
            "suspendus": suspendus,
            "parrainages": [{k: l[k] for k in ("filleul", "parrain", "etat", "motif", "cree_le", "paye_le")} for l in lignes],
        }


# Les textes : en français, courts, jamais le nom d'un filleul.

def message_a_envoyer(r: Reglage, code: str) -> str:
    return (f"Bonjour, nous confions nos conversations avec nos clients aux agents de MEGGA, et nous en sommes contents. "
            f"Si vous voulez essayer, donnez ce code de parrainage à MEGGA avant votre premier abonnement : {code}. "
            f"Vous recevrez {r.conversations_filleul} conversations offertes à votre premier paiement.")


def texte_inscription(r: Reglage) -> tuple[str, str]:
    return ("Quelqu'un a rejoint MEGGA grâce à vous",
            f"Bonjour,\n\nUne entreprise que vous avez invitée s'est inscrite chez MEGGA avec votre code de parrainage. "
            f"Vous recevrez {r.conversations_parrain} conversations quand elle s'abonnera.\n\nMerci de votre confiance,\nMEGGA")


def texte_filleul(r: Reglage, code: str, offertes: int | None = None) -> tuple[str, str]:
    """`offertes` : les conversations vraiment créditées (le réglage a pu changer depuis) ; à défaut, celles du réglage."""
    n = r.conversations_filleul if offertes is None else offertes
    return (f"{n} conversations offertes pour votre premier abonnement",
            f"Bonjour,\n\nMerci pour votre premier abonnement. {n} conversations s'ajoutent à votre "
            f"enveloppe de ce mois-ci.\n\nÀ votre tour, recommandez MEGGA : donnez votre code {code} à une entreprise. "
            f"À son premier abonnement, vous recevrez {r.conversations_parrain} conversations, et elle "
            f"{r.conversations_filleul}.\n\nMEGGA")


def texte_parrain(r: Reglage, restants: int, gagnees: int | None = None) -> tuple[str, str]:
    """`gagnees` : les conversations vraiment créditées au parrain ; à défaut, celles du réglage."""
    n = r.conversations_parrain if gagnees is None else gagnees
    return (f"Votre parrainage vous rapporte {n} conversations",
            f"Bonjour,\n\nL'entreprise que vous avez invitée s'est abonnée : {n} conversations "
            f"s'ajoutent à votre enveloppe de ce mois-ci. Il vous reste {restants} parrainage{'s' if restants > 1 else ''} "
            f"récompensé{'s' if restants > 1 else ''} cette année.\n\nMerci,\nMEGGA")


def texte_plafond(r: Reglage) -> tuple[str, str]:
    return ("Votre parrainage a bien compté",
            f"Bonjour,\n\nL'entreprise que vous avez invitée s'est abonnée, merci. Vous avez atteint le plafond de "
            f"{r.plafond_annuel} parrainages récompensés cette année : il revient le 1er janvier.\n\nMEGGA")


def issue_de(erreur: BaseException | None) -> str:
    """L'issue d'un envoi par la porte (route /admin/courriel) :
    - « parti » : envoyé ; ou une réponse perdue après la demande, ou illisible (200) : la porte a pu l'envoyer, et la
      renvoyer à chaque événement de Stripe la doublerait sans borne ; au plus une fois (relecture de la ronde) ;
    - « refuse » : la porte refuse cet e-mail lui-même (son adresse, son sujet, son texte : 400), pour de bon ;
    - « en_attente » : la porte injoignable (aucune connexion établie) ou mal réglée (401, 403, 404, 429, 503) ; l'e-mail
      n'y est pour rien, ses essais ne s'usent pas (relecture de la seconde ronde) ;
    - « a_reprendre » : le reste (le service d'e-mail qui refuse, 502 ; une erreur de la porte) ; ses essais s'usent."""
    if erreur is None:
        return "parti"
    if isinstance(erreur, PorteErreur):
        if 200 <= erreur.statut < 300:
            return "parti"
        if erreur.statut == 0:
            return "en_attente" if erreur.sans_effet else "parti"
        if erreur.statut in (400, 413, 422):
            return "refuse"
        if erreur.statut in (401, 403, 404, 429, 503):
            return "en_attente"
    return "a_reprendre"


# Les envois en cours dans ce processus : chacun dans sa propre tâche, qu'une coupure de celui qui l'attend ne coupe pas ;
# l'arrêt du serveur les attend (attendre_les_envois).
_EN_VOL: set[asyncio.Task] = set()


async def _envoyer_un(porte, m: dict, parrainages: Parrainages | None) -> None:
    """Un e-mail préparé : envoyé, puis conclu selon son issue réelle (relecture de la seconde ronde : coupé pendant
    l'attente de la réponse, il était rendu, et repartait alors que la porte l'avait envoyé). Coupé lui-même (l'arrêt du
    serveur au-delà de son attente), il est compté comme parti, comme une réponse perdue."""
    boucle = asyncio.get_running_loop()
    try:
        await porte.courriel(m["a"], m["sujet"], m["texte"])
        issue = issue_de(None)
    except asyncio.CancelledError:
        if parrainages is not None:
            boucle.run_in_executor(None, parrainages.conclure, m, "parti").add_done_callback(_lire)
        raise
    except Exception as e:  # noqa: BLE001 : jamais l'adresse au journal
        issue = issue_de(e)
        log.warning("courriel de parrainage %s : %s", {"parti": "compté comme parti (réponse perdue)", "refuse": "refusé, abandonné"}
                    .get(issue, "non envoyé"), getattr(e, "statut", None) or type(e).__name__)
    if parrainages is not None:
        # Dans un fil, attendu sous shield : coupé ici, le fil va au bout (le retrait, puis la clé libérée).
        await asyncio.shield(boucle.run_in_executor(None, parrainages.conclure, m, issue))


def _lire(fait) -> None:
    """La conclusion d'un envoi coupé, que personne n'attend : son erreur lue et journalisée (relecture)."""
    if not fait.cancelled() and fait.exception() is not None:
        log.warning("courriel de parrainage : conclusion en échec (%s)", type(fait.exception()).__name__)


def _fini(tache: asyncio.Task) -> None:
    _EN_VOL.discard(tache)
    if not tache.cancelled() and tache.exception() is not None:
        log.warning("courriel de parrainage : conclusion en échec (%s)", type(tache.exception()).__name__)


async def attendre_les_envois(delai: float) -> None:
    """À l'arrêt du serveur : les envois en cours vont au bout, `delai` secondes au plus."""
    boucle = asyncio.get_running_loop()
    taches = [t for t in _EN_VOL if t.get_loop() is boucle and not t.done()]
    if taches:
        await asyncio.wait(taches, timeout=delai)


async def envoyer(porte, messages: list[dict], parrainages: Parrainages | None = None) -> None:
    """Les courriels du parrainage préparés par `parrainages.a_envoyer`, par la porte, l'un après l'autre ; chacun dans sa
    propre tâche (_envoyer_un), qui l'envoie puis le conclut. Un envoi en échec est journalisé (jamais l'adresse) et
    n'empêche jamais la récompense. Coupé en route : ceux qui n'ont pas été tentés restent dus ; celui en cours va au bout."""
    restants = list(messages)
    try:
        while restants:
            m = restants[0]
            if porte is None:
                log.warning("courriel de parrainage non envoyé : porte non réglée")
                return
            tache = asyncio.ensure_future(_envoyer_un(porte, m, parrainages))
            _EN_VOL.add(tache)
            tache.add_done_callback(_fini)
            restants.pop(0)  # désormais à la charge de sa tâche
            await asyncio.shield(tache)
    finally:
        if parrainages is not None:
            for m in restants:
                parrainages.rendu(m)


async def envoyer_dus(porte, parrainages: Parrainages | None, dus: list[tuple[str, int]]) -> None:
    """Les e-mails dus relevés avant une recopie confirmée (dus) : préparés, envoyés, conclus. Une erreur ici (la base, un
    réglage illisible) est journalisée et les laisse dus : jamais elle ne fait échouer un événement de Stripe, le rattrapage
    ou un rattachement (relecture de la ronde). Coupé pendant la préparation, ce que son fil a pris est rendu dès qu'il
    finit."""
    if parrainages is None or not dus:
        return
    prets = asyncio.get_running_loop().run_in_executor(None, parrainages.a_envoyer, dus)
    try:
        messages = await asyncio.shield(prets)
    except asyncio.CancelledError:
        prets.add_done_callback(lambda f: _rendre(parrainages, f))
        raise
    except Exception as e:  # noqa: BLE001
        log.warning("courriels du parrainage non préparés : %s", type(e).__name__)
        return
    try:
        await envoyer(porte, messages, parrainages)
    except Exception as e:  # noqa: BLE001 (la conclusion : la base)
        log.warning("courriels du parrainage : conclusion en échec (%s), ils restent dus", type(e).__name__)


def _rendre(parrainages: Parrainages, fait) -> None:
    """Les e-mails qu'une préparation coupée a pris : rendus, dus encore."""
    if fait.cancelled() or fait.exception() is not None:
        return
    for m in fait.result():
        parrainages.rendu(m)


async def apres_rattachement(porte, parrainages: Parrainages | None, filleul: str) -> None:
    """Le rattachement de ce filleul écrit (son e-mail dû, A_L_INSCRIPTION) : envoyé après la recopie confirmée (sous
    l'option B ; sur Postgres, le commit suffit). Sans elle, il reste dû et part à la confirmation suivante (un événement
    de Stripe, le rattrapage) : jamais perdu, jamais avant (relecture de la ronde). Seulement le sien : la requête
    n'attend pas les e-mails dus des autres (relecture de la seconde ronde)."""
    if parrainages is None:
        return
    try:
        dus = [(f, b) for f, b in await asyncio.to_thread(parrainages.dus) if f == filleul]
        if not dus:
            return
        await asyncio.to_thread(base_locale.confirmer)
    except base_locale.RecopieNonConfirmee as e:
        log.warning("courriel de parrainage en attente : %s", e)
        return
    except Exception as e:  # noqa: BLE001 (la base) : le rattachement est fait, l'e-mail reste dû
        log.warning("courriel de parrainage en attente : %s", type(e).__name__)
        return
    await envoyer_dus(porte, parrainages, dus)
