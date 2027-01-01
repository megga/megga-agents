"""Les sauvegardes logiques d'une base, chiffrées (plan de la base chez Cloudflare, docs/base-cloudflare/README.md,
sections 5.4, 5.9 et 5.11 ; ADR-013).

Un export (noyau/stockage.py, format 2) est compressé puis chiffré dans le conteneur, au fil de l'écriture, avant de
partir dans le seau des exports par l'entrée des exports (porte/src/exports.js). Rien n'en est écrit en clair.

**Le chiffrement par enveloppe.** Une clé de données (32 octets) tirée pour chaque export chiffre le contenu en
AES-256-GCM, par morceaux de 1 Mio (le numéro du morceau et un drapeau « dernier » dans le nonce : un morceau enlevé,
déplacé ou ajouté se voit). La clé de données est enveloppée pour la clé publique de MEGGA (X25519, une clé éphémère par
export, HKDF-SHA256, AES-256-GCM). Le conteneur n'a que la clé publique ; la clé privée vit hors de la plateforme
(question 7 du plan). L'en-tête, en clair, ne porte que des données techniques ; il est lié à chaque morceau (AAD).

**Restaurer depuis un export** : la personne qui garde la clé privée ouvre l'enveloppe d'un seul export sur son poste
(`cle-donnees`) et donne cette clé de données à la route de restauration ; le service « restauration » ne déchiffre que
cet export-là. La clé privée ne touche jamais la plateforme.

Le contenu chiffré : une première ligne {"sauvegarde": 1, "effacements": {entrees, cle_scellee}} (le registre
d'effacements de la cellule, joint à l'export, plan 5.9 : ses entrées, et sa clé scellée par la porte pour la clé
publique, jamais en clair dans le conteneur), puis l'export au format 2. Une restauration dans la cellule rejoue le
registre de l'objet (l'amorce) ; celui de l'export sert quand l'objet est perdu (`registre`, sur le poste de la clé).

Ligne de commande (sur le poste qui garde la clé privée, sauf « restaurer », que lance l'amorce) :
  python -m noyau.sauvegarde cles <dossier>                       une paire de clés ; la privée dans <dossier>, en 0600
  python -m noyau.sauvegarde cle-donnees <export ou entête> <clé privée>   la clé de données d'un export, en hexadécimal
  python -m noyau.sauvegarde dechiffrer <export> <clé privée> <sortie>      l'export en clair (portabilité, contrôle)
  python -m noyau.sauvegarde registre <export> <clé privée>      le registre joint ({cle, entrees}), pour noyau.effacement
  python -m noyau.sauvegarde restaurer <DATABASE_URL> <clé de l'export> <propriétaire>
                                                                   (la clé de données sur l'entrée standard)
"""

from __future__ import annotations

import base64
import contextlib
import datetime as dt
import gzip
import hashlib
import io
import json
import os
import re
import secrets
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from .journal import avec_statut

MAGIE = b"MEGGA-SAUVEGARDE\n"
FORMAT = 1
ALG = "X25519-HKDF-SHA256-AES256GCM"
MORCEAU = 1 << 20
ENTETE_MAX = 16 * 1024
INFO_ENVELOPPE = b"megga sauvegarde 1 enveloppe"
AAD_CLE = b"megga sauvegarde 1 cle de donnees"
# L'entrée des exports (porte/src/exports.js) : un envoi simple jusqu'à 32 Mio, au-delà des parties de 16 Mio.
EXPORTS = os.environ.get("MEGGA_EXPORTS_URL", "http://exports.megga.internal").rstrip("/")
SIMPLE_MAX = 32 * 1024 * 1024
PARTIE = 16 * 1024 * 1024
DELAI_S = 120.0
GENRES = ("quotidien", "mensuel")
CLE_EXPORT = re.compile(r"^(quotidien|mensuel)/[0-9]{8}T[0-9]{6}Z-[0-9a-f]{16}\.export$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")


class ErreurSauvegarde(Exception):
    """Une sauvegarde ou une restauration refusée : le message ne porte ni contenu, ni clé."""


def _b64(o: bytes) -> str:
    return base64.b64encode(o).decode()


def _de_b64(s: str, n: int | None = None) -> bytes:
    try:
        o = base64.b64decode(s, validate=True)
    except (ValueError, TypeError):
        raise ErreurSauvegarde("base64 invalide") from None
    if n is not None and len(o) != n:
        raise ErreurSauvegarde("longueur de clé invalide")
    return o


def lire_publique(texte: str) -> bytes:
    """La clé publique des sauvegardes : 32 octets X25519 en base64 (MEGGA_SAUVEGARDES_CLE, posée par la porte)."""
    return _de_b64((texte or "").strip(), 32)


def identifiant(publique: bytes) -> str:
    """L'identifiant d'une clé publique : les 16 premiers chiffres de son SHA-256 (retrouver la bonne clé privée)."""
    return hashlib.sha256(publique).hexdigest()[:16]


def _nonce(n: int, dernier: bool) -> bytes:
    return n.to_bytes(11, "big") + (b"\x01" if dernier else b"\x00")


class Chiffrement(io.RawIOBase):
    """Un flux binaire en écriture qui chiffre ce qu'il reçoit dans `sortie` ; close() écrit le dernier morceau (sans
    fermer `sortie`)."""

    def __init__(self, sortie, publique: bytes, meta: dict | None = None):
        super().__init__()
        destinataire = X25519PublicKey.from_public_bytes(publique)
        ephemere = X25519PrivateKey.generate()
        eph = ephemere.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        partage = ephemere.exchange(destinataire)
        kek = HKDF(algorithm=hashes.SHA256(), length=32, salt=eph + publique, info=INFO_ENVELOPPE).derive(partage)
        donnees = secrets.token_bytes(32)
        nonce = secrets.token_bytes(12)
        enveloppe = nonce + AESGCM(kek).encrypt(nonce, donnees, AAD_CLE)
        entete = {"format": FORMAT, "alg": ALG, "cle": identifiant(publique), "ephemere": _b64(eph), "enveloppe": _b64(enveloppe),
                  "morceau": MORCEAU, **(meta or {})}
        ligne = MAGIE + json.dumps(entete, sort_keys=True, separators=(",", ":")).encode() + b"\n"
        if len(ligne) > ENTETE_MAX:
            raise ErreurSauvegarde("en-tête trop long")
        sortie.write(ligne)
        self._sortie = sortie
        self._aad = hashlib.sha256(ligne).digest()
        self._aes = AESGCM(donnees)
        self._n = 0
        self._tampon = bytearray()
        self.octets = len(ligne)

    def writable(self) -> bool:
        return True

    def _morceau(self, clair: bytes, dernier: bool) -> None:
        chiffre = self._aes.encrypt(_nonce(self._n, dernier), clair, self._aad)
        self._sortie.write(chiffre)
        self.octets += len(chiffre)
        self._n += 1

    def write(self, b) -> int:
        self._tampon += b
        # Un morceau plein part seulement quand d'autres octets le suivent : le dernier, même plein, part à close().
        while len(self._tampon) > MORCEAU:
            self._morceau(bytes(self._tampon[:MORCEAU]), False)
            del self._tampon[:MORCEAU]
        return len(b)

    def close(self) -> None:
        if not self.closed:
            self._morceau(bytes(self._tampon), True)
            self._tampon.clear()
        super().close()


def lire_entete(f) -> tuple[dict, bytes]:
    """L'en-tête d'un export chiffré (lu en tête de `f`) et son empreinte (l'AAD des morceaux)."""
    magie = f.read(len(MAGIE))
    if magie != MAGIE:
        raise ErreurSauvegarde("ce n'est pas une sauvegarde chiffrée de MEGGA")
    ligne = f.readline(ENTETE_MAX)
    if not ligne.endswith(b"\n"):
        raise ErreurSauvegarde("en-tête tronqué")
    try:
        entete = json.loads(ligne)
    except ValueError:
        raise ErreurSauvegarde("en-tête illisible") from None
    if entete.get("format") != FORMAT or entete.get("alg") != ALG or entete.get("morceau") != MORCEAU:
        raise ErreurSauvegarde("format de sauvegarde inconnu")
    return entete, hashlib.sha256(magie + ligne).digest()


def ouvrir_enveloppe(entete: dict, privee: bytes) -> bytes:
    """La clé de données d'un export, par la clé privée de MEGGA (sur le poste qui la garde, jamais sur la plateforme)."""
    cle = X25519PrivateKey.from_private_bytes(privee)
    publique = cle.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    if entete.get("cle") != identifiant(publique):
        raise ErreurSauvegarde(f"export chiffré pour une autre clé ({entete.get('cle')})")
    eph = _de_b64(entete.get("ephemere", ""), 32)
    enveloppe = _de_b64(entete.get("enveloppe", ""))
    kek = HKDF(algorithm=hashes.SHA256(), length=32, salt=eph + publique, info=INFO_ENVELOPPE).derive(
        cle.exchange(X25519PublicKey.from_public_bytes(eph)))
    try:
        return AESGCM(kek).decrypt(enveloppe[:12], enveloppe[12:], AAD_CLE)
    except Exception:
        raise ErreurSauvegarde("enveloppe refusée") from None


class Dechiffrement(io.RawIOBase):
    """Un flux binaire en lecture : le contenu clair d'un export chiffré, morceau par morceau. Un morceau abîmé, enlevé
    ou ajouté, une mauvaise clé de données : ErreurSauvegarde."""

    def __init__(self, f, donnees: bytes, aad: bytes):
        super().__init__()
        if len(donnees) != 32:
            raise ErreurSauvegarde("clé de données invalide")
        self._f = f
        self._aes = AESGCM(donnees)
        self._aad = aad
        self._n = 0
        self._fini = False
        self._clair = b""
        self._suivant = f.read(MORCEAU + 16)

    def readable(self) -> bool:
        return True

    def _remplir(self) -> None:
        courant = self._suivant
        apres = self._f.read(MORCEAU + 16) if len(courant) == MORCEAU + 16 else b""
        dernier = not apres
        try:
            self._clair = self._aes.decrypt(_nonce(self._n, dernier), courant, self._aad)
        except Exception:
            raise ErreurSauvegarde("morceau refusé : export abîmé, tronqué, ou mauvaise clé de données") from None
        self._n += 1
        self._suivant = apres
        self._fini = dernier

    def readinto(self, b) -> int:
        while not self._clair:
            if self._fini:
                return 0
            self._remplir()
        n = min(len(b), len(self._clair))
        b[:n] = self._clair[:n]
        self._clair = self._clair[n:]
        return n


def _fichier_prive(dossier: Path, suffixe: str) -> Path:
    chemin = dossier / f".sauvegarde-{secrets.token_hex(6)}{suffixe}"
    os.close(os.open(chemin, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600))
    return chemin


def _dossier(url: str) -> Path:
    if url.startswith("sqlite:///"):
        return Path(url[len("sqlite:///"):]).resolve().parent
    return Path(os.environ.get("TMPDIR", "/tmp"))


def _requete(methode: str, chemin: str, corps: bytes | None = None, entetes: dict | None = None) -> dict:
    req = urllib.request.Request(EXPORTS + chemin, data=corps, method=methode, headers=entetes or {})
    try:
        with urllib.request.urlopen(req, timeout=DELAI_S) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            raison = json.loads(e.read() or b"{}").get("erreur", "")
        except ValueError:
            raison = ""
        raise avec_statut(ErreurSauvegarde(f"entrée des exports : {e.code} {str(raison)[:120]}"), e.code) from None
    except OSError as e:
        raise ErreurSauvegarde(f"entrée des exports injoignable ({type(e).__name__})") from None


def _envoyer_morceau(methode: str, chemin: str, corps: bytes) -> dict:
    return _requete(methode, chemin, corps, {"content-length": str(len(corps)), "x-megga-sha256": hashlib.sha256(corps).hexdigest(),
                                              "content-type": "application/octet-stream"})


def envoyer(fichier: Path, genre: str) -> dict:
    """L'export chiffré vers le seau des exports, par l'entrée des exports : en un envoi, ou en parties au-delà de 32 Mio.
    Rend {cle, octets} (la clé, choisie par l'entrée)."""
    if genre not in GENRES:
        raise ErreurSauvegarde("genre d'export inconnu")
    taille = fichier.stat().st_size
    if taille <= SIMPLE_MAX:
        return _envoyer_morceau("PUT", f"/{genre}", fichier.read_bytes())
    envoi = _requete("POST", f"/{genre}/envois", b"", {"content-length": "0"})["envoi"]
    try:
        parties = []
        with open(fichier, "rb") as f:
            for n in range(1, 10_001):
                morceau = f.read(PARTIE)
                if not morceau:
                    break
                parties.append({"n": n, "etag": _envoyer_morceau("PUT", f"/envois/{envoi}/{n}", morceau)["etag"]})
        corps = json.dumps({"parties": parties}).encode()
        return _requete("POST", f"/envois/{envoi}/fin", corps, {"content-length": str(len(corps)), "content-type": "application/json"})
    except Exception:
        with contextlib.suppress(Exception):
            _requete("DELETE", f"/envois/{envoi}")
        raise


def sauvegarder(url: str, genre: str, publique: str, effacements: dict | None = None, proprietaire: str | None = None) -> dict:
    """Un export chiffré de la base, envoyé au seau des exports. Sans clé publique, aucun export (jamais en clair).
    Rend {cle, octets, lignes, duree_s} : des chiffres, jamais un contenu."""
    from noyau import stockage

    debut = time.monotonic()
    cle_publique = lire_publique(publique)
    fichier = _fichier_prive(_dossier(url), ".chiffree")
    try:
        with open(fichier, "wb") as brut:
            chiffrement = Chiffrement(brut, cle_publique, {"cree": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")})
            with gzip.GzipFile(fileobj=chiffrement, mode="wb", mtime=0) as gz, io.TextIOWrapper(gz, encoding="utf-8") as texte:
                texte.write(json.dumps({"sauvegarde": 1, "effacements": effacements or {}}) + "\n")
                lignes = stockage.exporter(url, texte, proprietaire=proprietaire)
            chiffrement.close()
        envoye = envoyer(fichier, genre)
    finally:
        fichier.unlink(missing_ok=True)
    return {"cle": envoye.get("cle"), "octets": envoye.get("octets"), "lignes": lignes, "duree_s": round(time.monotonic() - debut, 2)}


def _telecharger(cle: str, destination: Path) -> int:
    if not CLE_EXPORT.match(cle):
        raise ErreurSauvegarde("clé d'export invalide")
    try:
        with urllib.request.urlopen(urllib.request.Request(f"{EXPORTS}/{cle}"), timeout=DELAI_S) as r, open(destination, "wb") as f:
            n = 0
            while morceau := r.read(1 << 20):
                f.write(morceau)
                n += len(morceau)
            return n
    except urllib.error.HTTPError as e:
        raise ErreurSauvegarde(f"export illisible : {e.code}") from None
    except OSError as e:
        raise ErreurSauvegarde(f"entrée des exports injoignable ({type(e).__name__})") from None


def dechiffrer(source, donnees: bytes, sortie) -> dict:
    """Le contenu clair d'un export chiffré (`source`, ouvert en binaire) écrit dans `sortie` (texte), sans sa première
    ligne ; rend cette première ligne ({sauvegarde, effacements})."""
    entete, aad = lire_entete(source)
    with gzip.GzipFile(fileobj=io.BufferedReader(Dechiffrement(source, donnees, aad)), mode="rb") as gz, \
            io.TextIOWrapper(gz, encoding="utf-8") as texte:
        premiere = json.loads(texte.readline() or "{}")
        if premiere.get("sauvegarde") != 1:
            raise ErreurSauvegarde("contenu de sauvegarde inconnu")
        for ligne in texte:
            sortie.write(ligne)
    return premiere


class _SansPremiereLigne(io.TextIOBase):
    """Le contenu clair d'un export, déchiffré au fil, après sa première ligne : ce que lit l'import."""

    def __init__(self, texte):
        self._t = texte
        self.premiere = json.loads(texte.readline() or "{}")
        if self.premiere.get("sauvegarde") != 1:
            raise ErreurSauvegarde("contenu de sauvegarde inconnu")

    def readline(self, *a):
        return self._t.readline(*a)

    def __iter__(self):
        return iter(self._t)


def restaurer(url: str, cle: str, donnees_hex: str, proprietaire: str | None) -> dict:
    """La restauration depuis un export (le service « restauration », lancé par l'amorce avant Litestream) : l'export lu
    par l'entrée des exports, déchiffré au fil avec sa clé de données et importé dans la base (vide) dans le même flux :
    rien de clair n'est écrit à part la base (relecture de la phase 3 : une copie claire doublait la place prise). Le WAL
    est replié dans la base avant Litestream. Le registre d'effacements est rejoué ensuite par l'amorce (celui de l'objet).
    Rend {lignes, octets, duree_s}."""
    from noyau import stockage

    if not HEX64.match(donnees_hex or ""):
        raise ErreurSauvegarde("clé de données attendue : 32 octets en hexadécimal")
    debut = time.monotonic()
    chiffre = _fichier_prive(_dossier(url), ".chiffree")
    try:
        octets = _telecharger(cle, chiffre)
        with open(chiffre, "rb") as source:
            _, aad = lire_entete(source)
            with gzip.GzipFile(fileobj=io.BufferedReader(Dechiffrement(source, bytes.fromhex(donnees_hex), aad)), mode="rb") as gz, \
                    io.TextIOWrapper(gz, encoding="utf-8") as texte:
                lignes = stockage.importer(_SansPremiereLigne(texte), url, proprietaire=proprietaire)
        if url.startswith("sqlite:///"):
            with stockage.moteur(url).connect() as c:
                c.exec_driver_sql("PRAGMA wal_checkpoint(TRUNCATE)")
    finally:
        chiffre.unlink(missing_ok=True)
    return {"lignes": lignes, "octets": octets, "duree_s": round(time.monotonic() - debut, 2)}


def ouvrir_sceau(sceau: dict, privee: bytes) -> str:
    """Un texte scellé par la porte pour la clé publique des sauvegardes (porte/src/effacements.js, sceller), ouvert avec
    la clé privée : la clé du registre d'effacements joint à un export."""
    cle = X25519PrivateKey.from_private_bytes(privee)
    publique = cle.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    if sceau.get("cle") != identifiant(publique) or sceau.get("alg") != ALG:
        raise ErreurSauvegarde("sceau pour une autre clé, ou d'un autre algorithme")
    eph = _de_b64(sceau.get("ephemere", ""), 32)
    info = b"megga sceau 1"
    k = HKDF(algorithm=hashes.SHA256(), length=32, salt=eph + publique, info=info).derive(cle.exchange(X25519PublicKey.from_public_bytes(eph)))
    try:
        return AESGCM(k).decrypt(_de_b64(sceau.get("nonce", ""), 12), _de_b64(sceau.get("chiffre", "")), info).decode()
    except Exception:
        raise ErreurSauvegarde("sceau refusé") from None


def _lire_privee(chemin: str) -> bytes:
    lignes = [l.strip() for l in Path(chemin).read_text().splitlines() if l.strip() and not l.startswith("#")]
    if len(lignes) != 1:
        raise ErreurSauvegarde("fichier de clé privée illisible")
    return _de_b64(lignes[0], 32)


def principal(argv: list[str]) -> int:
    action = argv[1] if len(argv) > 1 else ""
    try:
        if action == "cles" and len(argv) == 3:
            privee = X25519PrivateKey.generate()
            brute = privee.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption())
            publique = privee.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
            chemin = Path(argv[2]) / f"megga-sauvegardes-{identifiant(publique)}.cle"
            fd = os.open(chemin, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w") as f:
                f.write(f"# MEGGA, clé privée des sauvegardes ({identifiant(publique)}) : hors de la plateforme, jamais dans le dépôt\n{_b64(brute)}\n")
            print(json.dumps({"publique": _b64(publique), "identifiant": identifiant(publique), "privee": str(chemin)}))
            return 0
        if action == "cle-donnees" and len(argv) == 4:
            with open(argv[2], "rb") as f:
                entete, _ = lire_entete(f)
            print(ouvrir_enveloppe(entete, _lire_privee(argv[3])).hex())
            return 0
        if action == "dechiffrer" and len(argv) == 5:
            with open(argv[2], "rb") as f:
                entete, _ = lire_entete(f)
            donnees = ouvrir_enveloppe(entete, _lire_privee(argv[3]))
            fd = os.open(argv[4], os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with open(argv[2], "rb") as f, os.fdopen(fd, "w", encoding="utf-8") as sortie:
                premiere = dechiffrer(f, donnees, sortie)
            print(json.dumps({"effacements": len((premiere.get("effacements") or {}).get("entrees") or [])}))
            return 0
        if action == "registre" and len(argv) == 4:
            with open(argv[2], "rb") as f:
                entete, _ = lire_entete(f)
            privee = _lire_privee(argv[3])
            with open(argv[2], "rb") as f, open(os.devnull, "w") as rien:
                premiere = dechiffrer(f, ouvrir_enveloppe(entete, privee), rien)
            r = premiere.get("effacements") or {}
            cle = ouvrir_sceau(r["cle_scellee"], privee) if r.get("cle_scellee") else None
            print(json.dumps({"cle": cle, "entrees": r.get("entrees") or []}))
            return 0
        if action == "restaurer" and len(argv) == 5:
            from noyau import stockage

            resume = restaurer(argv[2], argv[3], sys.stdin.readline().strip(), argv[4] or None)
            stockage.moteur(argv[2]).dispose()
            print(json.dumps({"evt": "sauvegarde_restauree", **resume}), flush=True)
            return 0
    except (ErreurSauvegarde, ValueError, OSError) as e:
        print(json.dumps({"evt": "sauvegarde_refus", "raison": str(e)[:200]}), file=sys.stderr, flush=True)
        return 1
    print(__doc__.split("Ligne de commande")[1], file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(principal(sys.argv))
