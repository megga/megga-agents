"""L'état de la base locale sous Litestream (option B ; plan de la base chez Cloudflare, docs/base-cloudflare/README.md,
sections 5.5 et 5.12) : sa taille, l'heure du dernier commit, l'écart de recopie (en TXID et en secondes), la
confirmation des écritures critiques, et les SLI du jour pour le relevé chiffré.

Sans rien de privé : des tailles, des heures, des TXID, des durées. Litestream répond par sa socket de contrôle (HTTP sur
une socket Unix, MEGGA_LITESTREAM_SOCKET, posée par l'amorce).
"""

from __future__ import annotations

import datetime as dt
import http.client
import json
import os
import shutil
import socket
import threading
import time
import urllib.parse


class _ConnexionUnix(http.client.HTTPConnection):
    def __init__(self, chemin: str, delai: float):
        super().__init__("litestream", timeout=delai)
        self.chemin = chemin

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.chemin)


def litestream(socket_chemin: str, methode: str, route: str, corps: dict | None = None, delai: float = 3.0) -> dict:
    c = _ConnexionUnix(socket_chemin, delai)
    try:
        c.request(methode, route, body=json.dumps(corps) if corps is not None else None, headers={"content-type": "application/json"})
        r = c.getresponse()
        d = json.loads(r.read() or b"{}")
        if r.status >= 400:
            raise RuntimeError(f"litestream {r.status}")
        return d
    finally:
        c.close()


def _chemin(url: str) -> str:
    return url[len("sqlite:///"):]


def _iso(t: str | None) -> float | None:
    if not t:
        return None
    try:
        return dt.datetime.fromisoformat(t.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


class Apparitions:
    """L'heure (monotone) où chaque TXID local de Litestream a été vu pour la première fois (GET /txid chaque seconde, et
    chaque relevé) : l'âge de la plus vieille écriture pas encore dans R2 est le temps écoulé depuis l'apparition du
    premier TXID au-dessus du dernier recopié. Litestream donne un TXID par recopie locale du WAL (chaque seconde, et à
    chaque POST /sync), qui porte les écritures validées depuis la précédente : une borne basse, à environ deux secondes
    près. Dans la vie d'un noyau, la lignée ne change pas et le TXID local ne recule jamais : un TXID plus petit que le
    dernier noté est une notation arrivée en retard (deux fils qui notent), ignorée (relecture de la correction : une
    remise à zéro y effaçait l'historique en plein retard). Garde aussi le plus haut TXID recopié vu : pendant une panne
    de R2, Litestream perd sa position de recopie et rend 0, alors que R2 garde ce qui y est déjà."""

    GARDER = 4096

    def __init__(self):
        self._v = threading.Lock()
        self._vus: list[tuple[int, float]] = []  # (TXID, première fois vu), croissants
        self.recopie_max = 0

    def noter(self, txid: int, quand: float) -> None:
        if txid <= 0:
            return
        with self._v:
            if not self._vus or txid > self._vus[-1][0]:
                self._vus.append((txid, quand))
                del self._vus[:-self.GARDER]

    def recopie(self, recopie: int) -> int:
        """Le plus haut TXID recopié vu par ce noyau, `recopie` compris."""
        with self._v:
            self.recopie_max = max(self.recopie_max, recopie)
            return self.recopie_max

    def age(self, recopie: int, maintenant: float) -> float | None:
        """Le temps depuis l'apparition du premier TXID au-dessus de `recopie`, ou None s'il n'a pas été vu."""
        with self._v:
            for txid, quand in self._vus:
                if txid > recopie:
                    return max(0.0, maintenant - quand)
        return None


APPARITIONS = Apparitions()


def observer(socket_chemin: str, chemin: str) -> None:
    """Le TXID local de Litestream (GET /txid : une lecture, qui ne force aucune recopie), noté avec l'heure."""
    r = litestream(socket_chemin, "GET", f"/txid?path={urllib.parse.quote(chemin)}", delai=2.0)
    APPARITIONS.noter(int(r.get("txid") or 0), time.monotonic())


def ecart(socket_chemin: str, chemin: str, maintenant: float | None = None, monotone: float | None = None) -> dict:
    """L'écart de recopie : en TXID (le local contre le dernier recopié), et en secondes, l'âge de la plus vieille
    écriture validée qui n'est peut-être pas encore dans R2 (plan, 2.2). Nul quand tout est recopié ; sinon le plus grand
    de deux temps : depuis l'apparition du premier TXID pas encore recopié (Apparitions), et depuis la dernière recopie
    réussie (Litestream la note à chaque passage réussi). Le second seul ne voyait pas une recopie qui réussit chaque
    seconde en prenant du retard : sous une charge soutenue, l'écart restait sous 3 s quand un arrêt brutal perdait de
    3,5 à 10 s de tours (relecture de la phase 4, R44)."""
    maintenant = time.time() if maintenant is None else maintenant
    monotone = time.monotonic() if monotone is None else monotone
    # Une recopie demandée sans attendre : Litestream rend son TXID local (le WAL relu) et le dernier recopié.
    r = litestream(socket_chemin, "POST", "/sync", {"path": chemin, "wait": False, "timeout": 2})
    local = int(r.get("txid") or 0)
    recopie = APPARITIONS.recopie(int(r.get("replicated_txid") or 0))
    APPARITIONS.noter(local, monotone)
    d = {"txid": local, "txid_recopie": recopie, "ecart_txid": max(0, local - recopie), "ecart_s": 0.0}
    if local > recopie:
        derniere = None
        for b in litestream(socket_chemin, "GET", "/list").get("databases") or []:
            if b.get("path") == chemin:
                derniere = _iso(b.get("last_sync_at"))
        mesures = [x for x in (maintenant - derniere if derniere else None, APPARITIONS.age(recopie, monotone)) if x is not None]
        d["ecart_s"] = round(max(0.0, *mesures), 1) if mesures else None
    return d


def etat(url: str, socket_chemin: str | None) -> dict:
    """La taille de la base (fichier et WAL), l'heure du dernier commit, et l'écart de recopie."""
    chemin = _chemin(url)
    tailles, heures = 0, []
    for f in (chemin, chemin + "-wal"):
        try:
            s = os.stat(f)
        except FileNotFoundError:
            continue
        tailles += s.st_size
        heures.append(s.st_mtime)
    # La place libre du disque du conteneur (éphémère : 4 Go en « basic ») : la base ne doit jamais le remplir.
    d: dict = {"octets": tailles, "disque_libre_octets": shutil.disk_usage(os.path.dirname(chemin) or ".").free}
    if heures:
        d["dernier_commit"] = dt.datetime.fromtimestamp(max(heures), dt.timezone.utc).isoformat(timespec="seconds")
    if socket_chemin:
        d.update(ecart(socket_chemin, chemin))
    return d


class RecopieNonConfirmee(RuntimeError):
    """Une écriture critique n'est pas confirmée dans R2 : ne pas l'acquitter (Stripe la renverra)."""


def confirmer(url: str | None = None, socket_chemin: str | None = None, delai: float = 10.0) -> dict | None:
    """Une écriture critique (plan, 5.5) : rend la main seulement quand Litestream a recopié dans R2 tout ce qui est
    validé dans la base, au moins jusqu'à l'appel (POST /sync avec wait : la recopie locale, puis l'envoi). Hors de
    l'option B (Postgres, essais, installation chez le client), le commit suffit : rend None.
    Lève RecopieNonConfirmee si R2 ou la réserve refuse, ou au-delà du délai."""
    if os.environ.get("MEGGA_RECOPIE") != "1":
        return None
    url = url or os.environ.get("DATABASE_URL", "")
    socket_chemin = socket_chemin or os.environ.get("MEGGA_LITESTREAM_SOCKET")
    if not url.startswith("sqlite:///") or not socket_chemin:
        raise RecopieNonConfirmee("recopie sans base locale ou sans socket de contrôle")
    debut = time.monotonic()
    try:
        r = litestream(socket_chemin, "POST", "/sync", {"path": _chemin(url), "wait": True, "timeout": max(1, int(delai))}, delai=delai + 2)
    except (OSError, RuntimeError, ValueError) as e:
        raise RecopieNonConfirmee(f"recopie non confirmée ({type(e).__name__})") from None
    local, recopie = int(r.get("txid") or 0), int(r.get("replicated_txid") or 0)
    if recopie < local:
        raise RecopieNonConfirmee(f"recopie en retard ({recopie} < {local})")
    ms = round((time.monotonic() - debut) * 1000, 1)
    RELEVE.noter_confirmation(ms)
    return {"txid": local, "ms": ms}


# Les bornes de l'histogramme de l'écart de recopie, en secondes (plan, 2.2 : p95 de 2 s au plus, alerte au-delà de 10 s).
BORNES_S = (0.0, 0.5, 1, 2, 3, 5, 10, 20, 30, 60, 120, 300, 900)
# La boucle n'est pas jugée pendant la première minute du conteneur : le démarrage (imports, première lecture de la base)
# la bloque deux secondes sans qu'aucun tour attende. Le 01.12.2026, l'alerte base_verrou s'est levée ainsi chez deux
# clients à la fois, Megga Estates sans aucune activité ; et, faite du maximum du jour, elle restait jusqu'à minuit UTC.
GRACE_DEMARRAGE_S = 60.0
# Une boucle ou une attente du verrou est lente à partir d'une seconde (R24, comme stockage.ATTENTE_LENTE).
BOUCLE_LENTE_MS = 1000.0


class Releve:
    """Les SLI du jour de la base locale, en mémoire (perdus à l'arrêt, repris par le relevé de la porte toutes les
    15 minutes) : l'écart de recopie échantillonné (histogramme et maximum), la boucle asyncio en retard, les écritures
    critiques confirmées. Des nombres seulement."""

    def __init__(self):
        self._v = threading.Lock()
        self.jour = ""
        self._remettre()
        self.restauration_s: float | None = None

    def _remettre(self) -> None:
        self.ecarts = [0] * (len(BORNES_S) + 1)
        self.ecart_max = 0.0
        self.ecart_actuel: float | None = None
        self.echantillons_rates = 0
        self.boucle_max_ms = 0.0
        self.boucle_lentes = 0
        self.boucle_derniere_lente: float | None = None
        self.confirmations = 0
        self.confirmation_max_ms = 0.0

    def _jour(self) -> None:
        j = time.strftime("%Y-%m-%d", time.gmtime())
        if j != self.jour:
            self.jour = j
            self._remettre()

    def noter_ecart(self, s: float | None) -> None:
        with self._v:
            self._jour()
            if s is None:
                self.echantillons_rates += 1
                return
            self.ecart_actuel = s
            self.ecart_max = max(self.ecart_max, s)
            self.ecarts[sum(1 for b in BORNES_S if s > b)] += 1

    def noter_boucle(self, ms: float, depuis_depart_s: float | None = None) -> None:
        """Un retard de la boucle. `depuis_depart_s` : le temps écoulé depuis le départ du conteneur ; dans la minute du
        démarrage (GRACE_DEMARRAGE_S), le retard n'est pas compté."""
        if depuis_depart_s is not None and depuis_depart_s < GRACE_DEMARRAGE_S:
            return
        with self._v:
            self._jour()
            self.boucle_max_ms = max(self.boucle_max_ms, ms)
            if ms >= BOUCLE_LENTE_MS:
                self.boucle_lentes += 1
                self.boucle_derniere_lente = time.time()

    def noter_confirmation(self, ms: float) -> None:
        with self._v:
            self._jour()
            self.confirmations += 1
            self.confirmation_max_ms = max(self.confirmation_max_ms, ms)

    def p95_ecart(self) -> float | None:
        """La borne haute de la tranche qui contient le 95e centile (une valeur prudente : jamais en dessous)."""
        n = sum(self.ecarts)
        if not n:
            return None
        cumul = 0
        for i, k in enumerate(self.ecarts):
            cumul += k
            if cumul >= 0.95 * n:
                return float(BORNES_S[i]) if i < len(BORNES_S) else self.ecart_max
        return self.ecart_max

    def carte(self) -> dict:
        from noyau import stockage

        with self._v:
            self._jour()
            v = stockage.VERROU if stockage.VERROU.get("jour") == self.jour else {"n": 0, "max_s": 0.0, "lentes": 0, "derniere": None}
            # L'heure (secondes UTC) de la dernière lenteur : la porte lève l'alerte quand il n'y en a plus eu depuis une
            # heure, sans attendre la fin du jour (porte/src/alertes.js, alertesDeLaBase).
            heure = lambda t: round(t) if t is not None else None  # noqa: E731
            return {
                "jour": self.jour,
                "ecart_recopie_s": {"actuel": self.ecart_actuel, "p95": self.p95_ecart(), "max": round(self.ecart_max, 1),
                                    "echantillons": sum(self.ecarts), "rates": self.echantillons_rates},
                "verrou": {"attentes": v["n"], "max_ms": round(v["max_s"] * 1000, 1), "lentes": v["lentes"],
                           "derniere_lente": heure(v.get("derniere"))},
                "boucle": {"max_ms": round(self.boucle_max_ms, 1), "lentes": self.boucle_lentes,
                           "derniere_lente": heure(self.boucle_derniere_lente)},
                "confirmations": {"n": self.confirmations, "max_ms": round(self.confirmation_max_ms, 1)},
                "restauration_s": self.restauration_s,
            }


RELEVE = Releve()
