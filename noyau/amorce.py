"""L'amorce du conteneur : la commande de l'image (python -m noyau.amorce).

Plan : docs/base-cloudflare/README.md, section 5.5. Bibliothèque standard seulement : elle tourne avant le noyau.

Sans MEGGA_RECOPIE=1, que seul l'objet de la porte pose, elle lance le noyau tel quel, avec le même environnement :
Postgres, essais, intégration continue, installation chez le client, zone suisse.

Avec MEGGA_RECOPIE=1 (une cellule passée à l'option B), dans l'ordre :
1. /sante répond 503 (« restauration ») pendant toute la préparation ;
2. elle attend la réserve (GET /_etat), qui rend la lignée, les témoins et, une seule fois par bail, le secret
   que Litestream présentera ; une réserve muette vaut refus ;
3. elle efface la base locale et l'état local de Litestream ;
4. elle restaure, vérifiée contre le témoin :
   - témoin nul (lignée jamais écrite) : restore -if-replica-exists ; si quelque chose est restauré quand même, refus ;
   - témoin non nul : restore -integrity-check quick ; refus si rien n'est restauré ou si le TXID restauré est plus petit ;
   une lignée neuve en préparation se restaure depuis sa source ;
5. un refus n'ouvre jamais la base : /sante répond 503 avec la raison, jusqu'à l'arrêt du conteneur ;
6. elle lance litestream replicate -exec « python -m noyau », lui relaie SIGTERM, et l'arrête au premier refus de bail
   (dans ses journaux, ou à la vérification du bail toutes les 10 secondes).

Le secret n'est jamais écrit sur le disque ni dans un environnement : la configuration de Litestream passe par un tube.
Les journaux ne portent ni contenu, ni secret : des durées, des TXID, des tailles, des raisons.
"""

from __future__ import annotations

import http.server
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

PROTOCOLES = (1,)
RESERVE = os.environ.get("MEGGA_RESERVE_URL", "http://r2.megga.internal")
# Le dossier de la base : /data dans l'image (à l'utilisateur agent) ; un autre pour les essais sur un poste.
DOSSIER = os.environ.get("MEGGA_DOSSIER_BASE", "/data").rstrip("/")
LITESTREAM = os.environ.get("MEGGA_LITESTREAM", "/usr/local/bin/litestream")
ATTENTE_RESERVE_S = float(os.environ.get("MEGGA_ATTENTE_RESERVE_S", "30"))
VERIFICATION_BAIL_S = float(os.environ.get("MEGGA_VERIFICATION_BAIL_S", "10"))
# Une partie de 16 Mio, deux à la fois : une requête à la réserve en porte au plus 32 Mio (porte/src/reserve.js,
# CORPS_MAX), et un conteneur n'y tient pas plus de 32 Mio en mémoire à la fois (revue de sécurité, constat 7).
PARTIE = 16 * 1024 * 1024
# L'arrêt : le noyau s'arrête en 20 s au plus sous SIGTERM (5 s pour uvicorn, 15 s pour la veille et les tours :
# noyau/app.py, DELAI_ARRET_RECOPIE), puisque la porte a déjà vidé les tours par /interne/vider ; puis Litestream fait sa
# dernière recopie (15 s au plus). shutdown-timeout borne le tout à 45 s ; la porte attend 60 s (porte/src/arret.js).
SHUTDOWN_TIMEOUT = "45s"
SHUTDOWN_SYNC_TIMEOUT = "15s"
SECRET = re.compile(r"^[0-9a-f]{32}$")
REFUS_BAIL = "MEGGA-BAIL-RETIRE"


def journal(evt: str, **champs) -> None:
    print(json.dumps({"evt": f"amorce_{evt}", **champs}, ensure_ascii=False), flush=True)


class Refus(Exception):
    """La base n'est pas ouverte : la raison est servie par /sante."""


def chemin_base(url: str) -> str:
    if not url.startswith("sqlite:////"):
        raise Refus("DATABASE_URL : une base SQLite locale est attendue")
    chemin = url[len("sqlite:///"):]
    if os.path.dirname(chemin) != DOSSIER or ".." in chemin or not os.path.basename(chemin):
        raise Refus(f"DATABASE_URL : la base doit vivre dans {DOSSIER}")
    return chemin


class Sante:
    """Le /sante de la préparation (503), jusqu'au lancement du noyau, ou pour toujours après un refus."""

    def __init__(self, port: int):
        self.etat = {"ok": False, "etat": "restauration"}
        sante = self

        class Gestion(http.server.BaseHTTPRequestHandler):
            def _repondre(self):
                corps = json.dumps(sante.etat).encode()
                self.send_response(503)
                self.send_header("content-type", "application/json")
                self.send_header("retry-after", "5")
                self.send_header("content-length", str(len(corps)))
                self.end_headers()
                self.wfile.write(corps)

            def do_GET(self):  # noqa: N802
                self._repondre()

            def do_POST(self):  # noqa: N802
                n = int(self.headers.get("content-length") or 0)
                if n:
                    self.rfile.read(min(n, 1 << 20))
                self._repondre()

            def log_message(self, *_):
                pass

        self.serveur = http.server.ThreadingHTTPServer(("0.0.0.0", port), Gestion)
        self.serveur.daemon_threads = True
        threading.Thread(target=self.serveur.serve_forever, daemon=True).start()

    def fermer(self) -> None:
        self.serveur.shutdown()
        self.serveur.server_close()


def lire_json(chemin: str, delai: float = 5.0) -> dict:
    with urllib.request.urlopen(urllib.request.Request(RESERVE + chemin, headers={"accept": "application/json"}), timeout=delai) as r:
        return json.load(r)


def etat_reserve() -> dict:
    """GET /_etat, réessayé jusqu'à ATTENTE_RESERVE_S. Une réserve muette ou qui refuse vaut refus."""
    fin = time.monotonic() + ATTENTE_RESERVE_S
    derniere = "aucune réponse"
    while time.monotonic() < fin:
        try:
            e = lire_json("/_etat")
            break
        except urllib.error.HTTPError as err:
            if err.code == 403:
                raise Refus("la réserve refuse ce conteneur (bail retiré)") from None
            derniere = f"réserve {err.code}"
        except (OSError, ValueError) as err:
            derniere = type(err).__name__
        time.sleep(0.5)
    else:
        raise Refus(f"réserve muette ({derniere})")
    if e.get("v") not in PROTOCOLES or not e.get("ok"):
        raise Refus("réserve d'une version d'échange inconnue")
    for k in ("lignee", "temoin"):
        if not isinstance(e.get(k), int) or e[k] < 0:
            raise Refus(f"réserve : {k} invalide")
    if e.get("source") is not None and (not isinstance(e.get("source"), int) or not isinstance(e.get("temoin_source"), int)):
        raise Refus("réserve : source invalide")
    if not SECRET.match(str(e.get("secret") or "")):
        raise Refus("le secret de la recopie a déjà été remis : un autre processus l'a demandé")
    return e


def configuration(base: str, lignee: int, secret: str, socket: str | None = None) -> str:
    """La configuration de Litestream (sa forme est essayée dans tests/test_amorce.py, avec le vrai binaire)."""
    texte = f"""dbs:
  - path: {base}
    monitor-interval: 1s
    busy-timeout: 5s
    replica:
      type: s3
      bucket: recopie
      path: "{lignee}"
      endpoint: {RESERVE}
      region: auto
      force-path-style: true
      access-key-id: {secret}
      secret-access-key: {secret}
      sync-interval: 1s
      part-size: {PARTIE}
      concurrency: 2
snapshot:
  interval: 24h
  retention: 192h
shutdown-timeout: {SHUTDOWN_TIMEOUT}
shutdown-sync-timeout: {SHUTDOWN_SYNC_TIMEOUT}
logging:
  stderr: true
"""
    if socket:
        texte += f"socket:\n  enabled: true\n  path: {socket}\n"
    return texte


def tube(texte: str) -> int:
    """Un tube qui porte la configuration : lu une fois par Litestream, jamais sur le disque."""
    lecture, ecriture = os.pipe()
    os.write(ecriture, texte.encode())
    os.close(ecriture)
    return lecture


def effacer_local(base: str) -> None:
    dossier, nom = os.path.split(base)
    for f in os.listdir(dossier):
        # La base, son WAL, et une copie d'export qu'un export interrompu aurait laissée (stockage.COPIE_EXPORT).
        if f == nom or f.startswith(nom + "-") or f.startswith(f".{nom}.export-"):
            os.remove(os.path.join(dossier, f))
    shutil.rmtree(os.path.join(dossier, f".{nom}-litestream"), ignore_errors=True)


class Arret(Exception):
    """SIGTERM pendant la préparation : rien n'a été ouvert, rien n'est écrit dans la recopie."""


def restaurer(base: str, lecture: int, temoin: int, secret: str, arret: threading.Event | None = None) -> dict:
    """La restauration, vérifiée contre le témoin. Rend un résumé ; lève Refus (ou Arret sous SIGTERM)."""
    debut = time.monotonic()
    args = [LITESTREAM, "restore", "-no-expand-env", "-json"]
    args += ["-if-replica-exists"] if temoin == 0 else ["-integrity-check", "quick"]
    fd = tube(configuration(base, lecture, secret))
    try:
        proc = subprocess.Popen(args + ["-config", f"/dev/fd/{fd}", base], pass_fds=(fd,), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    finally:
        os.close(fd)
    sorties: list = []
    lecteur = threading.Thread(target=lambda: sorties.append(proc.communicate()), daemon=True)
    lecteur.start()
    while lecteur.is_alive():
        lecteur.join(0.2)
        if arret is not None and arret.is_set():
            proc.kill()
            lecteur.join()
            raise Arret()
    sortie, erreurs = sorties[0] if sorties else ("", "")
    duree = round(time.monotonic() - debut, 2)
    presente = os.path.exists(base)
    resume = {"lignee_lue": lecture, "temoin": temoin, "duree_s": duree, "code": proc.returncode, "octets": os.path.getsize(base) if presente else 0}
    if proc.returncode != 0:
        derniere = (erreurs.strip().splitlines() or ["?"])[-1][-300:]
        journal("restauration_echec", code=proc.returncode, erreur=derniere)
        # Sans -if-replica-exists, Litestream sort en erreur quand la lignée est vide : une recopie vide, témoin non nul.
        if temoin and "no matching backup" in erreurs:
            raise Refus("rien n'a été restauré alors que le témoin n'est pas nul : la recopie est vide")
        raise Refus(f"restauration en échec (code {proc.returncode})")
    if temoin == 0:
        if presente:
            raise Refus("une recopie existe alors que le témoin est nul : rien n'est ouvert")
        resume["txid"] = 0
        return resume
    if not presente:
        raise Refus("rien n'a été restauré alors que le témoin n'est pas nul")
    try:
        txid = int(json.loads(sortie)["txid"], 16)
    except (ValueError, KeyError, TypeError):
        raise Refus("TXID de la restauration illisible") from None
    resume["txid"] = txid
    if txid < temoin:
        raise Refus(f"restauration en retard sur le témoin ({txid} < {temoin})")
    return resume


def bail_valide() -> bool | None:
    """Le bail de ce conteneur est-il encore le bon ? None si la réserve ne répond pas."""
    try:
        return lire_json("/_bail").get("valide") is not False
    except (OSError, ValueError):
        return None


def servir(base: str, etat: dict) -> int:
    """Litestream recopie la lignée courante et lance le noyau ; l'amorce relaie les signaux et surveille le bail."""
    socket = os.path.join(os.path.dirname(base), "litestream.sock")
    # Un chemin de socket Unix tient en 104 octets sur macOS (108 sous Linux) : sur un poste d'essai au dossier
    # profond, la socket est nommée depuis le dossier de la base, où Litestream et le noyau sont lancés.
    dossier_travail = None
    if len(socket.encode()) > 100:
        socket, dossier_travail = "litestream.sock", os.path.dirname(base)
    arrete = threading.Event()
    proc: list = []

    def relayer(signum, _frame):
        # Un seul signal relayé : un second interromprait l'arrêt de Litestream avant sa dernière recopie. Posé avant le
        # lancement : un SIGTERM qui arrive pendant le lancement n'est pas perdu (revue de sécurité, constat 13).
        if not arrete.is_set():
            arrete.set()
            if proc:
                proc[0].send_signal(signum)

    signal.signal(signal.SIGTERM, relayer)
    signal.signal(signal.SIGINT, relayer)
    fd = tube(configuration(base, etat["lignee"], etat["secret"], socket))
    env = {**os.environ, "MEGGA_LITESTREAM_SOCKET": socket}
    proc.append(subprocess.Popen(
        [LITESTREAM, "replicate", "-no-expand-env", "-config", f"/dev/fd/{fd}", "-exec", f"{sys.executable} -m noyau"],
        pass_fds=(fd,), env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1, cwd=dossier_travail,
    ))
    os.close(fd)
    p = proc[0]
    if arrete.is_set():  # SIGTERM reçu pendant le lancement
        p.send_signal(signal.SIGTERM)

    def arreter(raison: str) -> None:
        if not arrete.is_set():
            arrete.set()
            journal("arret", raison=raison)
            p.send_signal(signal.SIGTERM)

    def veiller_bail() -> None:
        while p.poll() is None and not arrete.wait(VERIFICATION_BAIL_S):
            if bail_valide() is False:
                arreter("bail retiré : un autre conteneur a pris la base")
            # une réserve injoignable ne coupe pas le service : Litestream réessaie, l'écart de recopie alerte

    threading.Thread(target=veiller_bail, daemon=True).start()
    for ligne in p.stdout:
        sys.stdout.write(ligne)
        sys.stdout.flush()
        # Une ligne qui parle d'un bail retiré ne décide de rien : le noyau aussi écrit ici, et un texte venu d'un
        # message pourrait la contenir. Elle fait seulement vérifier le bail tout de suite (constat 10).
        if REFUS_BAIL in ligne and not arrete.is_set() and bail_valide() is False:
            arreter("la réserve refuse le bail de ce conteneur")
    return p.wait()


def principal() -> None:
    if os.environ.get("MEGGA_RECOPIE") != "1":
        os.execv(sys.executable, [sys.executable, "-m", "noyau"])
    sante = Sante(int(os.environ.get("PORT", "8080")))
    arret = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: arret.set())
    try:
        base = chemin_base(os.environ.get("DATABASE_URL", ""))
        etat = etat_reserve()
        source = etat.get("source")
        lecture, temoin = (source, etat["temoin_source"]) if source else (etat["lignee"], etat["temoin"])
        effacer_local(base)
        resume = restaurer(base, lecture, temoin, etat["secret"], arret)
        journal("restauration", **resume, lignee=etat["lignee"])
    except Arret:
        journal("arret", raison="SIGTERM pendant la préparation")
        sys.exit(0)
    except Refus as r:
        sante.etat = {"ok": False, "etat": "refus", "raison": str(r)}
        journal("refus", raison=str(r))
        while not arret.wait(3600):
            pass
        sys.exit(0)
    if arret.is_set():
        sys.exit(0)
    sante.fermer()
    sys.exit(servir(base, etat))


if __name__ == "__main__":
    principal()
