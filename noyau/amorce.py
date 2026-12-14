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
6. elle rejoue le registre d'effacements de la cellule sur la base restaurée (noyau/effacement.py), avant Litestream :
   une personne effacée ne revient jamais par une restauration ; un rejeu en échec est un refus ;
7. elle lance litestream replicate -exec « python -m noyau », lui relaie SIGTERM, et l'arrête au premier refus de bail
   (dans ses journaux, ou à la vérification du bail toutes les 10 secondes) ; si Litestream meurt seul, elle arrête le
   noyau, qui n'écrirait plus dans la recopie, et sort en échec.

Le service « restauration » (phase 3 ; plan, 5.11), que l'objet lance sous le gel avec un bail sur une lignée neuve :
1. il restaure la lignée source à l'instant demandé (restore -timestamp), ou il importe un export déchiffré avec la clé
   de données donnée pour lui seul (noyau/sauvegarde.py), dans une base vide ;
2. il rejoue le registre d'effacements ;
3. il recopie la base dans la lignée neuve, attend que tout y soit (la socket de contrôle), arrête Litestream en douceur ;
4. il rend compte à la réserve (POST /_restauration, le TXID recopié) puis s'arrête : l'objet ne bascule sur la lignée
   neuve qu'avec ce compte rendu, vérifié contre le témoin. Un échec, à toute étape, laisse la lignée en préparation.

Le service « migration » (phase 4 ; plan, 6.2), que l'objet lance sous le gel avec un bail sur la lignée de la copie et
l'adresse Neon de la cellule (DATABASE_URL_NEON), en trois étapes (noyau/migration.py) :
- la copie : Neon, en lecture seule, copié dans une base vide, le registre d'effacements rejoué, puis la recopie dans la
  lignée de la copie (la socket de contrôle), Litestream arrêté en douceur ; le compte rendu porte les empreintes ;
- la vérification : une vraie restauration de cette lignée (vérifiée contre le témoin), puis les empreintes et des lignes
  tirées au hasard comparées à Neon ; aucune écriture (la réserve refuse toute écriture à ce bail) ;
- le retour arrière : la restauration de la lignée courante, le registre rejoué, puis la base ramenée dans Neon.
Chaque étape rend compte (POST /_migration) ; l'objet ne bascule qu'après une copie et une vérification sans aucun écart.

Le secret n'est jamais écrit sur le disque ni dans un environnement : la configuration de Litestream passe par un tube.
Les journaux ne portent ni contenu, ni secret : des durées, des TXID, des tailles, des raisons.
"""

from __future__ import annotations

import contextlib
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

from .processus import non_dumpable

# La version de l'échange avec la réserve (porte/src/recopie.js, PROTOCOLE) : 2 depuis la phase 3 (le registre
# d'effacements, le service « restauration »). Une réserve en version 1 (un objet qui garde un moment l'ancien code après
# un déploiement) n'a pas de registre : rien à rejouer.
# 3 (phase 4) : cette amorce sait servir la migration (le service « migration », /_migration) ; l'objet refuse le service
# « migration » à une amorce qui ne l'annonce pas (une image d'avant), tout de suite, au lieu d'attendre son délai.
PROTOCOLES = (1, 2, 3)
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
# Le service « restauration » : le temps laissé à Litestream pour recopier toute la base dans la lignée neuve.
ATTENTE_RECOPIE_S = float(os.environ.get("MEGGA_ATTENTE_RECOPIE_S", "900"))
# Litestream mort seul : le temps laissé au groupe pour disparaître après SIGKILL.
DELAI_ORPHELINS_S = 2.0
# Le code de sortie de l'amorce quand Litestream est mort seul et qu'il n'en a pas laissé un qui dise l'échec.
ECHEC_LITESTREAM = 1
ETAPES_MIGRATION = ("copie", "verification", "retour")
IDENTIFIANT = re.compile(r"^[a-z0-9][a-z0-9-]{1,62}$")
# Le service « migration » : une copie, une vérification ou un retour d'une base de 1 Go, avec de la marge.
DELAI_MIGRATION_S = float(os.environ.get("MEGGA_DELAI_MIGRATION_S", "3600"))
INSTANT = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$")
CLE_DONNEES = re.compile(r"^[0-9a-f]{64}$")
# Les services que l'objet demande (porte/src/recopie.js, SERVICES) ; sans service nommé, le service normal.
SERVICES = (None, "normal", "restauration", "migration")
# La sortie d'un sous-processus (Litestream, le noyau) se lit en texte sans jamais lever : un octet hors UTF-8 y devient
# U+FFFD. Lu en strict, il tuait l'amorce au milieu du relais des journaux, ou le fil du relais en silence, et Litestream
# restait bloqué sur son tube plein.
EN_TEXTE = {"text": True, "errors": "replace"}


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


def lire_json(chemin: str, delai: float = 5.0, secret: str | None = None, corps: dict | None = None) -> dict:
    # Les versions de l'échange que cette amorce lit : la réserve répond dans la plus haute des deux côtés.
    entetes = {"accept": "application/json", "x-megga-protocoles": ",".join(map(str, PROTOCOLES))}
    if secret:
        entetes["x-megga-secret"] = secret
    donnees = None
    if corps is not None:
        donnees = json.dumps(corps).encode()
        entetes["content-type"] = "application/json"
    req = urllib.request.Request(RESERVE + chemin, data=donnees, headers=entetes, method="POST" if corps is not None else "GET")
    with urllib.request.urlopen(req, timeout=delai) as r:
        return json.load(r)


def etat_reserve(arret: threading.Event | None = None) -> dict:
    """GET /_etat, réessayé jusqu'à ATTENTE_RESERVE_S. Une réserve muette ou qui refuse vaut refus. Un SIGTERM (`arret`)
    pendant l'attente lève Arret."""
    fin = time.monotonic() + ATTENTE_RESERVE_S
    derniere = "aucune réponse"
    while time.monotonic() < fin:
        try:
            e = lire_json("/_etat")
            break
        except urllib.error.HTTPError as err:
            if err.code == 403:
                corps = err.read(2048).decode(errors="replace")
                if "MEGGA-VERSION" in corps:
                    raise Refus("la réserve refuse cette image : trop ancienne pour ce service") from None
                raise Refus("la réserve refuse ce conteneur (bail retiré)") from None
            derniere = f"réserve {err.code}"
        except (OSError, ValueError) as err:
            derniere = type(err).__name__
        if arret is None:
            time.sleep(0.5)
        elif arret.wait(0.5):
            raise Arret()
    else:
        raise Refus(f"réserve muette ({derniere})")
    if e.get("v") not in PROTOCOLES or not e.get("ok"):
        raise Refus("réserve d'une version d'échange inconnue")
    if e.get("service") not in SERVICES:  # jamais servi comme le service normal : rien n'est ouvert
        raise Refus("réserve : service inconnu")
    for k in ("lignee", "temoin"):
        if not isinstance(e.get(k), int) or e[k] < 0:
            raise Refus(f"réserve : {k} invalide")
    if e.get("source") is not None and (not isinstance(e.get("source"), int) or not isinstance(e.get("temoin_source"), int)):
        raise Refus("réserve : source invalide")
    if not SECRET.match(str(e.get("secret") or "")):
        raise Refus("le secret de la recopie a déjà été remis : un autre processus l'a demandé")
    if e.get("service") == "restauration":
        r = e.get("restauration")
        if e["v"] < 2:
            raise Refus("restauration : une réserve d'une version d'échange trop ancienne")
        if not isinstance(r, dict) or bool(r.get("quand")) == bool(r.get("export")):
            raise Refus("restauration : un instant ou un export, l'un des deux")
        if r.get("quand") and (not INSTANT.match(str(r["quand"])) or not e.get("source") or not e.get("temoin_source")):
            raise Refus("restauration : instant ou source invalide")
        if r.get("export") and not CLE_DONNEES.match(str(r.get("cle_donnees") or "")):
            raise Refus("restauration : la clé de données de l'export manque")
    if e.get("service") == "migration":
        m = e.get("migration")
        if e["v"] < 2 or not isinstance(m, dict) or m.get("etape") not in ETAPES_MIGRATION:
            raise Refus("migration : demande invalide")
        if not IDENTIFIANT.match(str(m.get("proprietaire") or "")):
            raise Refus("migration : propriétaire invalide")
        if m["etape"] == "verification" and (not isinstance(m.get("neon"), dict) or not isinstance(m.get("attendu"), dict)):
            raise Refus("migration : les empreintes de la copie manquent")
        if m["etape"] == "copie" and (e.get("temoin") or e.get("source")):
            raise Refus("migration : la lignée de la copie n'est pas neuve")
        if m["etape"] != "copie" and not e.get("temoin"):
            raise Refus("migration : la lignée à restaurer est vide")
    return e


def lire_effacements(secret: str) -> dict:
    """Le registre d'effacements de la cellule (GET /_effacements) : {cle, entrees : [{e, quand}]}. Une réserve qui ne le
    rend pas vaut refus : une base restaurée ne s'ouvre jamais sans que le registre y soit rejoué."""
    try:
        r = lire_json("/_effacements", delai=10.0, secret=secret)
    except (OSError, ValueError) as err:
        raise Refus(f"registre d'effacements illisible ({type(err).__name__})") from None
    if not isinstance(r.get("entrees"), list) or (r["entrees"] and not re.fullmatch(r"[0-9a-f]{64}", str(r.get("cle") or ""))):
        raise Refus("registre d'effacements invalide")
    return {"cle": r.get("cle"), "entrees": r["entrees"]}


def _sans_recopie(neon: bool = False) -> dict:
    """L'environnement des travaux de l'amorce sur la base avant Litestream (le rejeu, l'import) : sans MEGGA_RECOPIE,
    SQLite garde ses points de contrôle (wal_autocheckpoint), Litestream ne tournant pas encore. L'adresse Neon du service
    « migration » n'y passe que pour noyau.migration (`neon`)."""
    return {k: v for k, v in os.environ.items() if k != "MEGGA_RECOPIE" and (neon or k != "DATABASE_URL_NEON")}


def _sans_neon() -> dict:
    """L'environnement de Litestream : jamais l'adresse Neon du service « migration »."""
    return {k: v for k, v in os.environ.items() if k != "DATABASE_URL_NEON"}


def rejouer_effacements(base: str, registre: dict) -> dict:
    """Le registre rejoué sur la base restaurée, par le noyau (python -m noyau.effacement), avant Litestream : ses
    écritures entrent dans le premier fichier recopié. Le registre passe par l'entrée standard."""
    if not registre.get("entrees"):
        return {"effacees": 0, "duree_s": 0.0}
    debut = time.monotonic()
    p = subprocess.run([sys.executable, "-m", "noyau.effacement", "rejouer", f"sqlite:///{base}"], input=json.dumps(registre),
                       capture_output=True, **EN_TEXTE, timeout=600, env=_sans_recopie())
    if p.returncode != 0:
        journal("effacements_echec", code=p.returncode)
        raise Refus("le registre d'effacements n'a pas pu être rejoué")
    try:
        resume = json.loads(p.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        raise Refus("rejeu du registre illisible") from None
    return {"effacees": resume.get("effacees", 0), "duree_s": round(time.monotonic() - debut, 2)}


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


def restaurer(base: str, lecture: int, temoin: int, secret: str, arret: threading.Event | None = None, quand: str | None = None) -> dict:
    """La restauration, vérifiée contre le témoin. Rend un résumé ; lève Refus (ou Arret sous SIGTERM).
    `quand` : un instant (service « restauration ») ; l'état restauré ne dépasse alors jamais le témoin de la source."""
    debut = time.monotonic()
    args = [LITESTREAM, "restore", "-no-expand-env", "-json"]
    args += ["-if-replica-exists"] if temoin == 0 else ["-integrity-check", "quick"]
    if quand:
        args += ["-timestamp", quand]
    fd = tube(configuration(base, lecture, secret))
    try:
        proc = subprocess.Popen(args + ["-config", f"/dev/fd/{fd}", base], pass_fds=(fd,), stdout=subprocess.PIPE, stderr=subprocess.PIPE, **EN_TEXTE,
                                env=_sans_neon())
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
        lignes = erreurs.strip().splitlines() or ["?"]
        # Une panique de Go finit par sa pile : la ligne utile est celle qui commence par « panic: » (sans secret : le
        # secret n'est que dans la configuration, passée par un tube).
        panique = next((l for l in lignes if l.startswith(("panic:", "fatal error:"))), None)
        journal("restauration_echec", code=proc.returncode, erreur=(panique or lignes[-1])[-300:])
        # Sans -if-replica-exists, Litestream sort en erreur quand la lignée est vide : une recopie vide, témoin non nul.
        if quand and "no matching backup" in erreurs:
            raise Refus("aucun état de la recopie à cet instant (hors de la fenêtre de restauration)")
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
    if quand:
        if not 1 <= txid <= temoin:
            raise Refus(f"restauration à un instant hors de la lignée source ({txid}, témoin {temoin})")
        return resume
    if txid < temoin:
        raise Refus(f"restauration en retard sur le témoin ({txid} < {temoin})")
    return resume


def importer_export(base: str, r: dict) -> dict:
    """Le service « restauration » depuis un export : le noyau le lit par l'entrée des exports, le déchiffre avec la
    clé de données (par l'entrée standard, jamais en argument ni dans un environnement) et l'importe dans la base vide."""
    debut = time.monotonic()
    p = subprocess.run([sys.executable, "-m", "noyau.sauvegarde", "restaurer", f"sqlite:///{base}", str(r["export"]), str(r.get("proprietaire") or "")],
                       input=str(r["cle_donnees"]) + "\n", capture_output=True, **EN_TEXTE, timeout=3600, env=_sans_recopie())
    if p.returncode != 0:
        raison = "?"
        for ligne in reversed(p.stderr.strip().splitlines()):
            try:
                raison = str(json.loads(ligne).get("raison") or "?")[:200]
                break
            except ValueError:
                continue
        raise Refus(f"export non restauré : {raison}")
    try:
        resume = json.loads(p.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        raise Refus("restauration de l'export illisible") from None
    return {"lignes": resume.get("lignes"), "octets": resume.get("octets"), "duree_s": round(time.monotonic() - debut, 2)}


def _socket_de(base: str) -> tuple[str, str | None]:
    """Le chemin de la socket de contrôle, et le dossier de travail de Litestream quand le chemin est trop long."""
    socket = os.path.join(os.path.dirname(base), "litestream.sock")
    # Un chemin de socket Unix tient en 104 octets sur macOS (108 sous Linux) : sur un poste d'essai au dossier
    # profond, la socket est nommée depuis le dossier de la base, où Litestream et le noyau sont lancés.
    if len(socket.encode()) > 100:
        return "litestream.sock", os.path.dirname(base)
    return socket, None


def recopier_et_finir(base: str, etat: dict, arret: threading.Event) -> int:
    """Le service « restauration » : Litestream recopie la base dans la lignée neuve ; on attend, par la socket de
    contrôle, que tout soit dans R2, puis Litestream s'arrête en douceur. Rend le TXID recopié."""
    from noyau import base_locale  # bibliothèque standard seulement

    socket, dossier = _socket_de(base)
    fd = tube(configuration(base, etat["lignee"], etat["secret"], socket))
    p = subprocess.Popen([LITESTREAM, "replicate", "-no-expand-env", "-config", f"/dev/fd/{fd}"], pass_fds=(fd,), cwd=dossier,
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT, **EN_TEXTE, bufsize=1, env=_sans_neon())
    os.close(fd)
    def relayer_journal():
        for ligne in p.stdout:
            sys.stdout.write(ligne)
            sys.stdout.flush()

    threading.Thread(target=relayer_journal, daemon=True).start()
    if dossier is not None:
        # Un chemin de socket trop long (un poste d'essai) : la socket est nommée depuis le dossier de la base, et l'amorce
        # s'y place pour la joindre (elle n'a rien d'autre à faire ; ses sous-processus ont des chemins absolus).
        os.chdir(dossier)
    chemin_socket = socket
    fin = time.monotonic() + ATTENTE_RECOPIE_S
    txid = 0
    try:
        while time.monotonic() < fin and not arret.is_set():
            if p.poll() is not None:
                raise Refus(f"Litestream arrêté pendant la recopie (code {p.returncode})")
            try:
                r = base_locale.litestream(chemin_socket, "POST", "/sync", {"path": base, "wait": True, "timeout": 30}, delai=35)
                local, recopie = int(r.get("txid") or 0), int(r.get("replicated_txid") or 0)
                if local >= 1 and recopie >= local:
                    txid = recopie
                    break
            except (OSError, RuntimeError, ValueError):
                pass
            time.sleep(0.5)
        if not txid:
            raise Arret() if arret.is_set() else Refus("la base n'a pas été recopiée dans la lignée neuve à temps")
    finally:
        if p.poll() is None:
            p.send_signal(signal.SIGTERM)
        try:
            code = p.wait(timeout=60)
        except subprocess.TimeoutExpired:
            p.kill()
            code = -9
    if code != 0:
        raise Refus(f"Litestream ne s'est pas arrêté proprement (code {code})")
    return txid


def rapporter(secret: str, compte_rendu: dict, chemin: str = "/_restauration") -> None:
    """Le compte rendu du service « restauration » (ou « migration », /_migration) à l'objet : le TXID recopié, ou la
    raison d'un échec. Sans lui, l'objet ne bascule jamais sur la lignée neuve."""
    try:
        lire_json(chemin, delai=15.0, secret=secret, corps=compte_rendu)
    except (OSError, ValueError) as err:
        journal("compte_rendu_echec", erreur=type(err).__name__)
        raise Refus("compte rendu refusé par la réserve") from None


def service_restauration(base: str, etat: dict, arret: threading.Event) -> int:
    """Le service « restauration » de bout en bout (plan, 5.11) ; rend le code de sortie du conteneur."""
    r = etat["restauration"]
    debut = time.monotonic()
    try:
        effacer_local(base)
        if r.get("quand"):
            resume = restaurer(base, etat["source"], etat["temoin_source"], etat["secret"], arret, quand=r["quand"])
        else:
            resume = importer_export(base, r)
        journal("restauration_service", genre="instant" if r.get("quand") else "export", **{k: v for k, v in resume.items() if k in ("txid", "lignes", "octets", "duree_s")})
        rejeu = rejouer_effacements(base, lire_effacements(etat["secret"]))
        txid = recopier_et_finir(base, etat, arret)
        compte_rendu = {"ok": True, "txid": txid, "duree_s": round(time.monotonic() - debut, 2), "effacees": rejeu["effacees"],
                        "txid_source": resume.get("txid"), "lignes": resume.get("lignes")}
        journal("compte_rendu", txid=txid)
        rapporter(etat["secret"], compte_rendu)
        journal("restauration_finie", **compte_rendu)
        return 0
    except Arret:
        journal("arret", raison="SIGTERM pendant la restauration")
        return 0
    except Refus as refus:
        journal("refus", raison=str(refus))
        with contextlib.suppress(Refus):
            rapporter(etat["secret"], {"ok": False, "raison": str(refus)[:200]})
        return 3


def migrer(action: str, base: str, proprietaire: str | None, entree: dict) -> dict:
    """Une étape du service « migration » par noyau.migration, dans un processus à part (l'amorce n'a que la
    bibliothèque standard). Le registre et les empreintes passent par l'entrée standard ; la raison d'un refus, seule,
    remonte (jamais la sortie d'erreur entière : une trace peut citer l'adresse de Neon)."""
    args = [sys.executable, "-m", "noyau.migration", action, f"sqlite:///{base}"] + ([proprietaire] if proprietaire else [])
    try:
        p = subprocess.run(args, input=json.dumps(entree), capture_output=True, **EN_TEXTE, timeout=DELAI_MIGRATION_S, env=_sans_recopie(neon=True))
    except subprocess.TimeoutExpired:
        raise Refus(f"migration ({action}) trop longue") from None
    if p.returncode != 0:
        raison = "?"
        for ligne in reversed(p.stderr.strip().splitlines()):
            try:
                raison = str(json.loads(ligne).get("raison") or "?")[:200]
                break
            except (ValueError, AttributeError):
                continue
        raise Refus(f"migration ({action}) : {raison}")
    try:
        return json.loads(p.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        raise Refus(f"migration ({action}) : résumé illisible") from None


# Ce que le journal garde d'une étape de la migration : des comptes, des durées, des noms de tables ; jamais une empreinte.
_JOURNAL_MIGRATION = ("lignes", "tables", "effacees", "touchees", "ecarts", "ecarts_neon", "ecarts_recopie", "ecarts_hasard",
                      "ecarts_empreintes", "comparees", "durees", "assainies", "laissees")


def service_migration(base: str, etat: dict, arret: threading.Event) -> int:
    """Le service « migration » de bout en bout, pour une étape (plan, 6.2) ; rend le code de sortie du conteneur."""
    m = etat["migration"]
    etape, proprietaire = m["etape"], m["proprietaire"]
    debut = time.monotonic()
    try:
        effacer_local(base)
        if etape == "copie":
            resume = migrer("copier", base, proprietaire, {"registre": lire_effacements(etat["secret"])})
            journal("migration_copie", **{k: resume.get(k) for k in _JOURNAL_MIGRATION})
            txid = recopier_et_finir(base, etat, arret)
            compte_rendu = {"txid": txid, "neon": resume["neon"], "attendu": resume["attendu"]}
        else:
            restaure = restaurer(base, etat["lignee"], etat["temoin"], etat["secret"], arret)
            journal("migration_restauration", **{k: v for k, v in restaure.items() if k in ("txid", "octets", "duree_s")})
            if etape == "verification":
                resume = migrer("verifier", base, None, {"neon": m["neon"], "attendu": m["attendu"], "touchees": m.get("touchees") or []})
            else:
                # Le retour : le registre rejoué sur la base restaurée (comme à tout démarrage), puis la base ramenée dans Neon,
                # où le même registre est rejoué de nouveau (sans effet attendu ; il couvre une base d'avant un effacement).
                registre = lire_effacements(etat["secret"])
                rejouer_effacements(base, registre)
                resume = migrer("revenir", base, proprietaire, {"registre": registre})
            journal(f"migration_{etape}", **{k: resume.get(k) for k in _JOURNAL_MIGRATION})
            compte_rendu = {}
        compte_rendu.update({"ok": True, "etape": etape, "duree_s": round(time.monotonic() - debut, 2), "lignes": resume.get("lignes"),
                             "tables": resume.get("tables"), "effacees": resume.get("effacees", 0), "touchees": resume.get("touchees") or [],
                             "ecarts": resume.get("ecarts") or [], "comparees": resume.get("comparees")})
        rapporter(etat["secret"], compte_rendu, "/_migration")
        journal("migration_finie", etape=etape, ecarts=len(compte_rendu["ecarts"]), duree_s=compte_rendu["duree_s"])
        return 0
    except Arret:
        journal("arret", raison="SIGTERM pendant la migration")
        return 0
    except Refus as refus:
        journal("refus", raison=str(refus))
        with contextlib.suppress(Refus):
            rapporter(etat["secret"], {"ok": False, "etape": etape, "raison": str(refus)[:200]}, "/_migration")
        return 3


def bail_valide() -> bool | None:
    """Le bail de ce conteneur est-il encore le bon ? None si la réserve ne répond pas."""
    try:
        return lire_json("/_bail").get("valide") is not False
    except (OSError, ValueError):
        return None


def _groupe_vivant(groupe: int) -> bool:
    """Reste-t-il un processus dans le groupe de Litestream ? Un orphelin fini que l'amorce a reçu en héritage (elle est
    le premier processus du conteneur) est d'abord recueilli : il ne compte pas."""
    with contextlib.suppress(ChildProcessError):
        while os.waitpid(-groupe, os.WNOHANG)[0]:
            pass
    try:
        os.killpg(groupe, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        pass
    return True


def arreter_orphelins(groupe: int) -> None:
    """Ce qui reste du groupe de Litestream après sa mort (le noyau) : SIGKILL tout de suite. Sous SIGTERM, le noyau
    finissait ses tours en cours pendant 5 s : un tour fini après la mort de Litestream était acquitté, puis perdu au
    redémarrage (relecture de la phase 4, I1). Rien de ce qu'il écrit désormais n'irait dans la recopie : il n'écrit plus."""
    with contextlib.suppress(OSError):
        os.killpg(groupe, signal.SIGKILL)
    fin = time.monotonic() + DELAI_ORPHELINS_S
    while time.monotonic() < fin and _groupe_vivant(groupe):
        time.sleep(0.05)


def servir(base: str, etat: dict, restauration_s: float | None = None, arret: threading.Event | None = None) -> int:
    """Litestream recopie la lignée courante et lance le noyau ; l'amorce relaie les signaux et surveille le bail.
    `arret` : l'événement que pose le SIGTERM de la préparation (principal), relu ici une fois le relais posé.
    Si Litestream meurt seul, le noyau ne lui survit pas : l'amorce l'arrête et sort en échec."""
    socket, dossier_travail = _socket_de(base)
    arrete = threading.Event()
    proc: list = []
    recu: list = []

    def relayer(signum, _frame):
        if not recu:
            recu.append(time.monotonic())
        # Un seul signal relayé : un second interromprait l'arrêt de Litestream avant sa dernière recopie. Posé avant le
        # lancement : un SIGTERM qui arrive pendant le lancement n'est pas perdu (revue de sécurité, constat 13).
        if not arrete.is_set():
            arrete.set()
            if proc:
                proc[0].send_signal(signum)
        # Le journal après le relais, et d'un autre fil : écrire d'ici, peut-être au milieu d'une écriture du fil principal,
        # lèverait. Son échec ne compte pas.
        with contextlib.suppress(Exception):
            threading.Thread(target=journal, args=("signal",), kwargs={"numero": int(signum)}, daemon=True).start()

    signal.signal(signal.SIGTERM, relayer)
    signal.signal(signal.SIGINT, relayer)
    # Un SIGTERM reçu entre la fin de la restauration et la pose du relais (pendant la fermeture du /sante de la
    # préparation) n'est pas perdu : rien n'est lancé, comme pendant la préparation.
    if arret is not None and arret.is_set():
        journal("arret", raison="SIGTERM avant le service")
        return 0
    fd = tube(configuration(base, etat["lignee"], etat["secret"], socket))
    env = {**os.environ, "MEGGA_LITESTREAM_SOCKET": socket}
    if restauration_s is not None:  # un SLI du relevé (plan, 5.12)
        env["MEGGA_RESTAURATION_S"] = f"{restauration_s:.2f}"
    # Litestream dans un groupe de processus à lui, que le noyau (lancé par -exec) hérite : si Litestream meurt seul,
    # l'amorce atteint encore le noyau par ce groupe. Les signaux, eux, ne vont qu'à Litestream, qui arrête le noyau puis
    # fait sa dernière recopie.
    proc.append(subprocess.Popen(
        [LITESTREAM, "replicate", "-no-expand-env", "-config", f"/dev/fd/{fd}", "-exec", f"{sys.executable} -m noyau"],
        pass_fds=(fd,), env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, **EN_TEXTE, bufsize=1, cwd=dossier_travail,
        start_new_session=True,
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

    mort: list = []

    def veiller_litestream() -> None:
        # Litestream sorti alors qu'il reste un processus dans son groupe : le noyau lui a survécu. Il garderait le tube
        # des journaux ouvert et acquitterait des tours qui n'iraient plus dans la recopie : l'amorce l'arrête.
        code = p.wait()
        if _groupe_vivant(p.pid):
            mort.append(arrete.is_set())
            arrete.set()
            journal("litestream_mort", code=code, arret_demande=mort[0])
            arreter_orphelins(p.pid)

    threading.Thread(target=veiller_bail, daemon=True).start()
    veille = threading.Thread(target=veiller_litestream, daemon=True)
    veille.start()
    for ligne in p.stdout:
        sys.stdout.write(ligne)
        sys.stdout.flush()
        # Une ligne qui parle d'un bail retiré ne décide de rien : le noyau aussi écrit ici, et un texte venu d'un
        # message pourrait la contenir. Elle fait seulement vérifier le bail tout de suite (constat 10).
        if REFUS_BAIL in ligne and not arrete.is_set() and bail_valide() is False:
            arreter("la réserve refuse le bail de ce conteneur")
    code = p.wait()
    veille.join()
    if recu:  # Litestream sorti après le signal : sa dernière recopie est finie (ou abandonnée au bout de son délai)
        journal("litestream_fin", code=code, duree_s=round(time.monotonic() - recu[0], 2))
    if mort and not mort[0] and code <= 0:  # Litestream mort seul, sans arrêt demandé : jamais un code de réussite
        code = ECHEC_LITESTREAM
    return code


def principal() -> None:
    if os.environ.get("MEGGA_RECOPIE") != "1":
        os.execv(sys.executable, [sys.executable, "-m", "noyau"])
    non_dumpable()  # l'amorce garde l'environnement entier et le secret de la réserve (noyau/processus.py)
    sante = Sante(int(os.environ.get("PORT", "8080")))
    arret = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: arret.set())
    try:
        debut = time.monotonic()
        base = chemin_base(os.environ.get("DATABASE_URL", ""))
        etat = etat_reserve(arret)
        if etat.get("service") == "restauration":
            code = service_restauration(base, etat, arret)
            if code:
                sante.etat = {"ok": False, "etat": "refus", "raison": "restauration en échec"}
            sys.exit(code)
        if etat.get("service") == "migration":
            code = service_migration(base, etat, arret)
            if code:
                sante.etat = {"ok": False, "etat": "refus", "raison": "migration en échec"}
            sys.exit(code)
        source = etat.get("source")
        lecture, temoin = (source, etat["temoin_source"]) if source else (etat["lignee"], etat["temoin"])
        effacer_local(base)
        resume = restaurer(base, lecture, temoin, etat["secret"], arret)
        rejeu = rejouer_effacements(base, lire_effacements(etat["secret"])) if etat["v"] >= 2 else {"effacees": 0}
        restauration_s = round(time.monotonic() - debut, 2)
        journal("restauration", **resume, lignee=etat["lignee"], effacees=rejeu["effacees"], total_s=restauration_s)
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
    sys.exit(servir(base, etat, restauration_s, arret))


if __name__ == "__main__":
    principal()
