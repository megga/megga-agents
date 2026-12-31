"""Les garde-fous du noyau.

- Aucun secret ne sort : ce qui ressemble à une clé, un jeton ou une adresse de base
  est masqué avant l'envoi, même si le modèle l'a écrit.
- Un débit limité par personne : au-delà, une phrase polie au lieu d'un tour de
  modèle (protège la facture d'un client contre une boucle ou un abus).
- Un plafond par jour pour les personnes qui ne sont pas les gens du client (visiteurs,
  partenaires, logiciels) : par personne, par clé d'API, pour toute l'API, et pour tout le client ; gardé dans la base.
  L'API a aussi un budget de jetons par jour, mesuré dans ses tours.
- Un corps JSON trop imbriqué pour être lu est refusé comme un corps illisible.
"""

from __future__ import annotations

import json
import math
import re
import threading
import time
from collections import deque

MASQUE = "[masqué]"
_SECRETS = (
    re.compile(r"\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?)://\S+", re.I),
    re.compile(r"\bsk-[A-Za-z0-9_\-]{16,}"),
    re.compile(r"\bEAA[A-Za-z0-9]{30,}"),
    re.compile(r"\b(?:xi|sk|pk|rk)_[A-Za-z0-9]{20,}"),
)
# Une longue suite de lettres ET de chiffres, sans espace : un jeton, pas un mot ni un numéro.
_JETON = re.compile(r"\b(?=[A-Za-z0-9_\-]*[A-Za-z])(?=[A-Za-z0-9_\-]*\d)[A-Za-z0-9_\-]{40,}\b")
# L'adresse d'une page, jusqu'à ses paramètres : l'identifiant d'une annonce y est long, avec des chiffres
# (« …/property/dubai-high-floor-2-br-apartment-… »), et n'est pas un jeton. Ses paramètres restent regardés.
_ADRESSE = re.compile(r"https?://[^\s?#]+", re.I)


def masquer_secrets(texte):
    if not isinstance(texte, str):
        return texte
    for r in _SECRETS:
        texte = r.sub(MASQUE, texte)
    # Le motif général, partout sauf dans le chemin d'une adresse.
    morceaux, fin = [], 0
    for m in _ADRESSE.finditer(texte):
        morceaux += [_JETON.sub(MASQUE, texte[fin:m.start()]), m.group(0)]
        fin = m.end()
    return "".join([*morceaux, _JETON.sub(MASQUE, texte[fin:])])


def crochet_secrets(run_output) -> None:
    """Crochet de sortie d'Agno : masque les secrets de la réponse."""
    if isinstance(getattr(run_output, "content", None), str):
        run_output.content = masquer_secrets(run_output.content)


def lire_json(brut) -> object:
    """Le JSON d'un corps reçu ; ValueError s'il est illisible, ou trop imbriqué pour être lu."""
    try:
        return json.loads(brut)
    except RecursionError as e:
        raise ValueError("JSON trop imbriqué") from e


TROP = "Vous m'écrivez beaucoup en peu de temps. Je reprends dans quelques minutes."
TROP_TU = "Tu m'écris beaucoup en peu de temps. Je reprends dans quelques minutes."


class Debit:
    """Au plus `maximum` tours par personne sur `fenetre` secondes."""

    BALAYAGE = 1000  # tous les combien de tours on oublie les personnes silencieuses

    def __init__(self, maximum: int = 20, fenetre: float = 600):
        self.maximum, self.fenetre = maximum, fenetre
        self._tours: dict[str, deque] = {}
        self._prevenu: dict[str, float] = {}
        self._comptes = 0

    def _balayer(self, maintenant: float) -> None:
        """Oublie ce qui est sorti de la fenêtre : une personne venue une fois ne reste pas en mémoire."""
        for personne in [p for p, q in self._tours.items() if not q or maintenant - q[-1] > self.fenetre]:
            del self._tours[personne]
        for personne in [p for p, t in self._prevenu.items() if maintenant - t >= self.fenetre]:
            del self._prevenu[personne]

    def permis(self, personne: str, maintenant: float | None = None, maximum: int | None = None) -> bool:
        """`maximum` : celui du rôle de la personne (Role.par_dix_minutes), sinon celui du débit ; 0 : sans limite."""
        maximum = self.maximum if maximum is None else maximum
        if maximum == 0:
            return True
        maintenant = time.monotonic() if maintenant is None else maintenant
        self._comptes += 1
        if self._comptes % self.BALAYAGE == 0:
            self._balayer(maintenant)
        q = self._tours.setdefault(personne, deque())
        while q and maintenant - q[0] > self.fenetre:
            q.popleft()
        if len(q) >= maximum:
            return False
        q.append(maintenant)
        return True

    def libre(self, personne: str, maintenant: float | None = None, maximum: int | None = None) -> bool:
        """Un tour serait-il permis ? Sans le compter (permis le compte)."""
        maximum = self.maximum if maximum is None else maximum
        if maximum == 0:
            return True
        maintenant = time.monotonic() if maintenant is None else maintenant
        q = self._tours.get(personne)
        while q and maintenant - q[0] > self.fenetre:
            q.popleft()
        return not q or len(q) < maximum

    def rendre(self, personne: str) -> None:
        """Rend le dernier tour compté (un tour compté qui n'a finalement pas eu lieu)."""
        q = self._tours.get(personne)
        if q:
            q.pop()

    def attente(self, personne: str, maintenant: float | None = None, maximum: int | None = None) -> int:
        """Les secondes avant qu'un tour se libère (au moins 1) : l'en-tête Retry-After."""
        maximum = self.maximum if maximum is None else maximum
        maintenant = time.monotonic() if maintenant is None else maintenant
        q = self._tours.get(personne)
        if not maximum or not q or len(q) < maximum:
            return 1
        return max(1, math.ceil(q[0] + self.fenetre - maintenant))

    def prevenir(self, personne: str, maintenant: float | None = None) -> bool:
        """Faut-il le dire ? Une fois par fenêtre, pas à chaque message."""
        maintenant = time.monotonic() if maintenant is None else maintenant
        if maintenant - self._prevenu.get(personne, -1e9) < self.fenetre:
            return False
        self._prevenu[personne] = maintenant
        return True

    def oublier(self, personne: str) -> None:
        """Une personne effacée : ni ses tours, ni l'heure où elle a été prévenue."""
        self._tours.pop(personne, None)
        self._prevenu.pop(personne, None)


TROP_JOUR = "J'ai beaucoup échangé aujourd'hui et je dois m'arrêter là. Je reprends demain."
# Les conversations du mois sont épuisées et l'entreprise n'a pas pris le paiement à l'usage (atelier/depassement.py).
SUSPENDU = "Je ne peux pas vous répondre pour le moment. Votre message est bien enregistré."
PAR_PERSONNE_JOUR = 100  # tours par jour pour un visiteur, un partenaire, une personne venue par API
CLIENT_JOUR = 2000  # tours par jour pour tous ceux-là ensemble
API_JOUR = 1000  # tours par jour pour les logiciels ensemble, quand l'agent a aussi WhatsApp (Config.api en règle un autre)
JETONS_API_JOUR = 10_000_000  # jetons neufs par jour pour les logiciels ensemble (Config.api en règle un autre)
MESURE_JETONS_S = 60.0  # entre deux mesures de ces jetons (Plafond.a_mesurer)
SANS_PLAFOND = ("gestionnaire",)  # les gens du client ne sont jamais arrêtés
# Les comptes du jour dans la base (stockage.Etats), {jour, n} : une ligne par personne ; sans personne, celles du client, de
# l'API et de chaque clé (son identifiant à la fin), qui porte aussi l'heure de son dernier tour (vu). Les avis donnés ce
# jour-là (avis) : sur la ligne d'une personne, les phrases qu'elle a reçues (« plafond », « enveloppe ») ; sur celle du
# client, les plafonds notés au journal.
TOURS_JOUR, TOURS_CLIENT, TOURS_API, TOURS_CLE = "tours_jour", "plafond:client", "plafond:api", "plafond:cle:"
LOT_PURGE = 200  # personnes relues par transaction (Plafond.purger)
REPRISE_AVIS_S = 600.0  # avant de redonner un avis dont l'envoi a échoué (Plafond.clore)


def _jour(maintenant: float | None) -> str:
    """Le jour (UTC) d'une heure, « 2027-01-15 »."""
    return time.strftime("%Y-%m-%d", time.gmtime(time.time() if maintenant is None else maintenant))


def _ensemble(a: dict, b: dict) -> dict:
    """Deux parts d'un même compte : les tours s'ajoutent ; l'heure du dernier et tous les avis restent."""
    return {"n": a.get("n", 0) + b.get("n", 0), "vu": max(a.get("vu", 0), b.get("vu", 0)),
            "avis": {*a.get("avis", ()), *b.get("avis", ())}}


class Plafond:
    """Au plus PAR_PERSONNE_JOUR tours par personne et CLIENT_JOUR pour tout le client, par jour (UTC), hors des gens du
    client. Le débit (Debit) arrête une rafale ; le plafond arrête un abus lent, qui ferait sinon 2 880 tours de modèle par
    jour et par numéro (relecture du 16.11.2026, I7). Un tour par API compte aussi pour l'API et pour sa clé, qui ont chacune
    leur plafond s'il est réglé. Compté en mémoire, et gardé dans la base (`etats`, stockage.Etats) : le compte du jour vaut
    pour la journée entière, sommeil du conteneur compris. Les jetons de l'API ne se comptent pas ici : ils se relisent dans ses
    tours (mesurer)."""

    def __init__(self, par_personne: int = PAR_PERSONNE_JOUR, client: int = CLIENT_JOUR, par_role: dict[str, int] | None = None, *,
                 api: int | None = None, jetons_api: int | None = None, etats=None):
        """`par_role` : le plafond par personne d'un rôle (Role.par_jour). Un rôle sans plafond (les gestionnaires) qui en
        reçoit un est compté pour lui seul, jamais dans celui du client. `api` : celui de tous les logiciels ensemble ; None :
        celui du client seulement. `jetons_api` : leur budget de jetons ; None : aucun. Sans `etats`, en mémoire seulement."""
        self.par_personne, self.client, self.api, self.jetons_api = par_personne, client, api, jetons_api
        self.par_role = dict(par_role or {})
        self.etats = etats
        self._jour = ""
        # Les tours du jour que la base compte, lus ou écrits la dernière fois, {(personne, clé d'état): nombre} ; ceux qu'elle n'a
        # pas encore sont dans _a_garder, et un compte est la somme des deux (_compte). Sans base, ou si sa ligne est déjà au
        # lendemain, tous sont ici.
        self._comptes: dict[tuple[str, str], int] = {}
        # Les avis donnés ce jour-là, (personne, quoi) : la phrase qu'elle a reçue ; sans personne, le plafond noté au journal.
        self._avis: set[tuple[str, str]] = set()
        # Ceux qui ne sont pas à donner avant une heure (time.monotonic), {(jour, personne, quoi): heure} : sans fin pendant
        # qu'ils partent, REPRISE_AVIS_S après un échec (clore).
        self._attentes: dict[tuple[str, str, str], float] = {}
        # Les tours et les avis que la base n'a pas encore : {(jour, personne, clé d'état): {n, vu, avis}}.
        self._a_garder: dict[tuple[str, str, str], dict] = {}
        # Les jetons du jour de l'API et l'heure de leur dernière lecture (mesurer) ; None : pas encore lus ce jour-là.
        self._jetons, self._mesuree = 0, None
        # Les personnes dont la base porte peut-être le compte d'un jour passé (purger).
        self._perimes: set[str] = set()
        # La boucle compte, des fils d'arrière-plan lisent et écrivent la base. Jamais tenu pendant un accès à la base.
        self._verrou = threading.RLock()
        # Un fil à la fois tient les comptes de la base (charger, ecrire, purger, effacer), de sa lecture à leur retour en mémoire.
        # Pris avant _verrou, jamais par la boucle.
        self._acces = threading.Lock()
        self._ecriture_attend = False  # un fil attend _acces pour écrire (ecrire)
        # Posé par la porte : au démarrage du conteneur (ENVELOPPE_VIDE), puis à chaque changement (/interne/enveloppe).
        self.suspendu = False

    def _aujourdhui(self, maintenant: float | None) -> None:
        """Un jour plus avancé que celui de la mémoire : les comptes et les avis repartent."""
        jour = _jour(maintenant)
        with self._verrou:
            if jour > self._jour:
                self._perimes.update(qui for qui, ligne in self._comptes if ligne == TOURS_JOUR)
                self._jour, self._comptes, self._avis = jour, {}, set()
                self._jetons, self._mesuree = 0, None
                self._attentes = {avis: t for avis, t in self._attentes.items() if t == math.inf}

    def libre(self, personne: str, role: str, maintenant: float | None = None, *, cle: dict | None = None) -> str | None:
        """None si un tour est permis ; sinon « personne », « cle », « api », « jetons » ou « client », le plafond atteint, ou
        « enveloppe », l'agent suspendu faute de conversations (jamais pour les gens du client). `cle` : la clé d'API du logiciel
        qui parle (stockage.ClesApi). Ne compte rien."""
        if self.suspendu and role not in SANS_PLAFOND:
            self._aujourdhui(maintenant)  # la personne est prévenue une fois par jour, comme pour un plafond
            return "enveloppe"
        if role in SANS_PLAFOND and role not in self.par_role:
            return None
        self._aujourdhui(maintenant)
        if self._compte(personne, TOURS_JOUR) >= self.par_role.get(role, self.par_personne):
            return "personne"
        if cle is not None:
            if cle.get("par_jour") is not None and self._compte("", TOURS_CLE + cle["id"]) >= cle["par_jour"]:
                return "cle"
            if self.api is not None and self._compte("", TOURS_API) >= self.api:
                return "api"
            if self.jetons_api is not None and self._jetons >= self.jetons_api:
                return "jetons"
        if role not in SANS_PLAFOND and self._compte("", TOURS_CLIENT) >= self.client:
            return "client"
        return None

    def compter(self, personne: str, role: str, maintenant: float | None = None, *, cle: dict | None = None) -> None:
        """Un tour de plus, en mémoire ; la base l'aura à la prochaine écriture (ecrire)."""
        quand = time.time() if maintenant is None else maintenant
        with self._verrou:
            self._aujourdhui(quand)
            for qui, ligne in self._lignes(personne, role, cle):
                if self.etats is None:
                    self._comptes[(qui, ligne)] = self._comptes.get((qui, ligne), 0) + 1
                else:
                    self._attendre((self._jour, qui, ligne), {"n": 1, "vu": quand} if ligne.startswith(TOURS_CLE) else {"n": 1})

    def a_mesurer(self, maintenant: float | None = None) -> bool:
        """Les jetons de l'API sont-ils à relire (mesurer) avant de regarder libre ? Au plus toutes les MESURE_JETONS_S ; jamais
        sans budget, ni une fois le budget atteint."""
        if self.jetons_api is None:
            return False
        quand = time.time() if maintenant is None else maintenant
        with self._verrou:
            self._aujourdhui(quand)
            return self._jetons < self.jetons_api and (self._mesuree is None or quand - self._mesuree > MESURE_JETONS_S)

    def mesurer(self, jetons: int, lus: float) -> None:
        """Les jetons du jour de l'API, tels que la base les donnait à l'heure `lus` ; ils ne valent que pour ce jour-là. Tant que
        le conteneur vit, le compte ne redescend pas : une personne effacée emporte ses tours, pas leur dépense. À son réveil, il
        se relit dans les tours gardés."""
        with self._verrou:
            self._aujourdhui(lus)
            if _jour(lus) == self._jour:
                self._jetons, self._mesuree = max(self._jetons, jetons), lus

    def _compte(self, personne: str, ligne: str) -> int:
        """Les tours du jour d'une ligne : ceux de la base, et ceux qu'elle n'a pas encore."""
        with self._verrou:
            return self._comptes.get((personne, ligne), 0) + self._a_garder.get((self._jour, personne, ligne), {"n": 0})["n"]

    def _lignes(self, personne: str, role: str, cle: dict | None) -> list[tuple[str, str]]:
        """Les comptes qu'un tour fait monter : (personne, clé d'état), comme dans la base."""
        if role in SANS_PLAFOND:
            return [(personne, TOURS_JOUR)] if role in self.par_role else []
        par_api = [("", TOURS_API), ("", TOURS_CLE + cle["id"])] if cle is not None else []
        return [(personne, TOURS_JOUR), ("", TOURS_CLIENT), *par_api]

    def charger(self, maintenant: float | None = None) -> None:
        """Au démarrage : les comptes et les avis du jour, repris de la base. Rejouée plus tard (noyau/app.py), la lecture laisse
        ce qui est compté depuis, et la mémoire garde son jour s'il est plus avancé que `maintenant`."""
        if self.etats is None:
            return
        with self._acces:
            lus = [*self.etats.par_prefixe(TOURS_JOUR), *self.etats.par_prefixe("plafond:")]
            with self._verrou:
                self._aujourdhui(maintenant)
                for personne, ligne, v in lus:
                    if v["jour"] == self._jour:
                        self._reprendre(personne, ligne, v)
                    elif ligne == TOURS_JOUR:
                        self._perimes.add(personne)

    def ecrire(self) -> None:
        """Les tours et les avis que la base n'a pas encore, écrits en une transaction ; ce que la base a de plus revient en
        mémoire : deux conteneurs qui se chevauchent comptent ensemble. Ce que la base n'a pas pris part avec l'écriture
        suivante. Un seul fil attend son tour d'écrire : il écrit aussi ce qui s'ajoute d'ici là, et les autres rendent la main.
        Lit et écrit la base : hors de la boucle."""
        with self._verrou:
            if self._ecriture_attend:
                return
            self._ecriture_attend = True
        with self._acces:
            with self._verrou:
                self._ecriture_attend, dus = False, dict(self._a_garder)
            if not dus:
                return
            gardes, seuls = [], []
            with self.etats.ensemble("", verrou="plafond") as e:
                for (jour, qui, ligne), du in dus.items():
                    etat = e.pour(qui)
                    avant = etat.lire(ligne) or {"jour": ""}
                    if avant["jour"] > jour:  # la base est déjà au lendemain : elle garde sa ligne, la mémoire compte seule
                        seuls.append((jour, qui, ligne, du["n"]))
                        continue
                    compte = _ensemble(avant, du) if avant["jour"] == jour else du
                    etat.ecrire(ligne, {"jour": jour, "n": compte["n"], **({"vu": compte["vu"]} if compte["vu"] else {}),
                                        **({"avis": sorted(compte["avis"])} if compte["avis"] else {})})
                    gardes.append((jour, qui, ligne, compte))
            with self._verrou:
                for cle, du in dus.items():
                    reste = self._a_garder.pop(cle)
                    if reste is not du:  # un tour ou un avis s'y est ajouté pendant la transaction (_attendre)
                        self._a_garder[cle] = {**reste, "n": reste["n"] - du["n"]}
                for jour, qui, ligne, n in seuls:
                    if jour == self._jour:
                        self._comptes[(qui, ligne)] = self._comptes.get((qui, ligne), 0) + n
                for jour, qui, ligne, compte in gardes:
                    if jour == self._jour:
                        self._reprendre(qui, ligne, compte)
                    elif ligne == TOURS_JOUR:
                        self._perimes.add(qui)

    def _attendre(self, ligne: tuple[str, str, str], du: dict) -> None:
        self._a_garder[ligne] = _ensemble(self._a_garder.get(ligne, {}), du)

    def _reprendre(self, personne: str, ligne: str, compte: dict) -> None:
        """Un compte de la base et ses avis, remis en mémoire."""
        self._comptes[(personne, ligne)] = compte["n"]
        self._avis.update((personne, quoi) for quoi in compte.get("avis", ()))

    def effacer(self, personne: str, de_la_base, refus_compris: bool = False):
        """Efface une personne par `de_la_base` (dont le résultat est rendu), puis de la mémoire : son compte, ses avis et ses tours à
        garder. Aucune écriture des comptes ne passe entre les deux. Si la base refuse, la mémoire garde tout, sauf `refus_compris`.
        Hors de la boucle."""
        with self._acces:
            try:
                rendu = de_la_base()
            except Exception:
                if refus_compris:
                    self._oublier(personne)
                raise
            self._oublier(personne)
            return rendu

    def _oublier(self, personne: str) -> None:
        with self._verrou:
            self._comptes.pop((personne, TOURS_JOUR), None)
            self._avis = {avis for avis in self._avis if avis[0] != personne}
            self._attentes = {avis: t for avis, t in self._attentes.items() if avis[1] != personne}
            self._perimes.discard(personne)
            self._a_garder = {ligne: v for ligne, v in self._a_garder.items() if ligne[1] != personne}

    def purger(self, maintenant: float | None = None) -> None:
        """Les comptes par personne des jours passés s'effacent, par lots, chacun relu par sa clé ; ceux du client, de l'API et
        des clés se récrivent. Un lot que la base refuse se rejoue au passage suivant."""
        if self.etats is None:
            return
        with self._acces:
            with self._verrou:
                self._aujourdhui(maintenant)
                jour, perimes = self._jour, sorted(self._perimes)
            for i in range(0, len(perimes), LOT_PURGE):
                lot = perimes[i:i + LOT_PURGE]
                with self._verrou:
                    self._perimes.difference_update(lot)
                try:
                    with self.etats.ensemble("", verrou="plafond") as e:
                        for personne in lot:
                            etat = e.pour(personne)
                            compte = etat.lire(TOURS_JOUR)
                            if compte is not None and compte["jour"] < jour:
                                etat.ecrire(TOURS_JOUR, None)
                except Exception:
                    with self._verrou:
                        self._perimes.update(lot)
                    raise

    def prevenir(self, personne: str, phrase: str) -> tuple[str, str, str] | None:
        """L'avis à donner à cette personne (« plafond » ou « enveloppe », la phrase), puis à clore ; None si elle l'a déjà reçu
        ce jour-là, s'il part en ce moment, ou s'il a échoué il y a moins de REPRISE_AVIS_S."""
        return self._reserver(personne, phrase)

    def signaler(self, quoi: str) -> tuple[str, str, str] | None:
        """De même pour la ligne du journal : une par jour et par plafond (ce que rend libre), réservée jusqu'à son écriture."""
        return self._reserver("", quoi)

    def _reserver(self, personne: str, quoi: str) -> tuple[str, str, str] | None:
        with self._verrou:
            avis = (self._jour, personne, quoi)
            if (personne, quoi) in self._avis or self._attentes.get(avis, 0) > time.monotonic():
                return None
            self._attentes[avis] = math.inf
            return avis

    def clore(self, avis: tuple[str, str, str], donne: bool) -> None:
        """La fin d'un avis réservé (prevenir, signaler) : donné, il est à garder à son jour (ecrire) ; sinon, il est de nouveau à
        donner dans REPRISE_AVIS_S. Rien n'en reste si la personne a été oubliée entre-temps."""
        jour, personne, quoi = avis
        with self._verrou:
            if self._attentes.pop(avis, None) is None:
                return
            if jour == self._jour:
                if donne:
                    self._avis.add((personne, quoi))
                else:
                    self._attentes[avis] = time.monotonic() + REPRISE_AVIS_S
            if donne and self.etats is not None:
                self._attendre((jour, personne, TOURS_JOUR if personne else TOURS_CLIENT), {"avis": {quoi}})

    def attente(self, maintenant: float | None = None) -> int:
        """Les secondes jusqu'à minuit (UTC), pour Retry-After."""
        t = time.time() if maintenant is None else maintenant
        return max(1, 86400 - int(t) % 86400)
