"""Les sauvegardes chiffrées (phase 3 de la base chez Cloudflare, docs/base-cloudflare/README.md, 5.4 et 5.11 ; ADR-013) :
le chiffrement par enveloppe, ses refus, l'envoi par l'entrée des exports (simulée ici ; la vraie, porte/src/exports.js, est
essayée par porte/test/exports.test.js et l'exercice local), la restauration dans une base vide, le registre joint."""

import hashlib
import io
import json
import os
import re
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

from noyau import effacement, sauvegarde, stockage
from test_portabilite import P1, P2, remplir
from pathlib import Path

RACINE = Path(__file__).resolve().parents[1]

CLE_REGISTRE = "cd" * 32


def paire():
    privee = X25519PrivateKey.generate()
    brute = privee.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption())
    publique = privee.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return brute, publique


def chiffrer(clair: bytes, publique: bytes) -> bytes:
    sortie = io.BytesIO()
    c = sauvegarde.Chiffrement(sortie, publique, {"cree": "2026-11-28T00:00:00+00:00"})
    for i in range(0, len(clair), 300_000):  # des écritures de toutes tailles
        c.write(clair[i:i + 300_000])
    c.close()
    return sortie.getvalue()


def dechiffrer(chiffre: bytes, privee: bytes) -> bytes:
    f = io.BytesIO(chiffre)
    entete, aad = sauvegarde.lire_entete(f)
    return io.BufferedReader(sauvegarde.Dechiffrement(f, sauvegarde.ouvrir_enveloppe(entete, privee), aad)).read()


@pytest.mark.parametrize("taille", [0, 1, sauvegarde.MORCEAU - 1, sauvegarde.MORCEAU, sauvegarde.MORCEAU + 1, 2 * sauvegarde.MORCEAU, 2 * sauvegarde.MORCEAU + 12345])
def test_aller_et_retour_du_chiffrement(taille):
    privee, publique = paire()
    clair = os.urandom(taille)
    chiffre = chiffrer(clair, publique)
    assert dechiffrer(chiffre, privee) == clair
    # Rien du contenu ni de la clé de données dans l'en-tête, qui ne dit que l'algorithme et la clé publique visée.
    entete, _ = sauvegarde.lire_entete(io.BytesIO(chiffre))
    assert set(entete) == {"format", "alg", "cle", "ephemere", "enveloppe", "morceau", "cree"}
    assert entete["cle"] == sauvegarde.identifiant(publique)


def test_un_export_abime_tronque_rallonge_ou_retouche_est_refuse():
    privee, publique = paire()
    clair = os.urandom(2 * sauvegarde.MORCEAU + 100)
    chiffre = chiffrer(clair, publique)
    entete_fin = chiffre.index(b"\n", len(sauvegarde.MAGIE)) + 1
    morceau = sauvegarde.MORCEAU + 16
    abimes = {
        "un octet changé": chiffre[:entete_fin + 10] + bytes([chiffre[entete_fin + 10] ^ 1]) + chiffre[entete_fin + 11:],
        "le dernier morceau enlevé": chiffre[:entete_fin + 2 * morceau],
        "tronqué au milieu": chiffre[:entete_fin + morceau + 500],
        "rallongé": chiffre + b"x" * 40,
        "deux morceaux échangés": chiffre[:entete_fin] + chiffre[entete_fin + morceau:entete_fin + 2 * morceau] + chiffre[entete_fin:entete_fin + morceau] + chiffre[entete_fin + 2 * morceau:],
        "sans aucun morceau": chiffre[:entete_fin],
        "l'en-tête retouché": chiffre.replace(b'"cree":"2026-11-28', b'"cree":"2026-11-29', 1),
    }
    for nom, abime in abimes.items():
        with pytest.raises(sauvegarde.ErreurSauvegarde):
            dechiffrer(abime, privee)
            pytest.fail(nom)
    # Une autre clé privée, ou une mauvaise clé de données : refusées.
    autre, _ = paire()
    with pytest.raises(sauvegarde.ErreurSauvegarde, match="autre clé"):
        dechiffrer(chiffre, autre)
    f = io.BytesIO(chiffre)
    _, aad = sauvegarde.lire_entete(f)
    with pytest.raises(sauvegarde.ErreurSauvegarde, match="mauvaise clé"):
        io.BufferedReader(sauvegarde.Dechiffrement(f, os.urandom(32), aad)).read()
    with pytest.raises(sauvegarde.ErreurSauvegarde, match="pas une sauvegarde"):
        sauvegarde.lire_entete(io.BytesIO(b"bonjour\n"))


class FausseEntree(BaseHTTPRequestHandler):
    """L'entrée des exports, comme porte/src/exports.js pour ce qui compte ici : clé choisie par elle, somme SHA-256
    vérifiée, envoi simple ou en parties, lecture."""

    objets: dict = {}
    envois: dict = {}
    requetes: list = []

    def _json(self, statut, corps):
        o = json.dumps(corps).encode()
        self.send_response(statut)
        self.send_header("content-length", str(len(o)))
        self.end_headers()
        self.wfile.write(o)

    def _corps(self):
        corps = self.rfile.read(int(self.headers.get("content-length") or 0))
        return corps

    def do_PUT(self):  # noqa: N802
        corps = self._corps()
        FausseEntree.requetes.append(("PUT", self.path, len(corps)))
        if hashlib.sha256(corps).hexdigest() != self.headers.get("x-megga-sha256"):
            return self._json(400, {"erreur": "somme SHA-256 fausse"})
        if m := re.fullmatch(r"/(quotidien|mensuel)", self.path):
            cle = f"{m[1]}/20261128T020000Z-{os.urandom(8).hex()}.export"
            FausseEntree.objets[cle] = corps
            return self._json(201, {"cle": cle, "octets": len(corps)})
        if m := re.fullmatch(r"/envois/([^/]+)/([0-9]+)", self.path):
            FausseEntree.envois[m[1]]["parties"][int(m[2])] = corps
            return self._json(200, {"etag": hashlib.md5(corps).hexdigest()})
        return self._json(405, {"erreur": "?"})

    def do_POST(self):  # noqa: N802
        corps = self._corps()
        FausseEntree.requetes.append(("POST", self.path, len(corps)))
        if m := re.fullmatch(r"/(quotidien|mensuel)/envois", self.path):
            jeton = os.urandom(8).hex()
            FausseEntree.envois[jeton] = {"genre": m[1], "parties": {}}
            return self._json(201, {"envoi": jeton})
        if m := re.fullmatch(r"/envois/([^/]+)/fin", self.path):
            e = FausseEntree.envois.pop(m[1])
            parties = json.loads(corps)["parties"]
            contenu = b"".join(e["parties"][p["n"]] for p in parties)
            cle = f"{e['genre']}/20261128T020000Z-{os.urandom(8).hex()}.export"
            FausseEntree.objets[cle] = contenu
            return self._json(201, {"cle": cle, "octets": len(contenu)})
        return self._json(405, {"erreur": "?"})

    def do_GET(self):  # noqa: N802
        cle = self.path.lstrip("/")
        if cle not in FausseEntree.objets:
            return self._json(404, {"erreur": "export inconnu"})
        o = FausseEntree.objets[cle]
        self.send_response(200)
        self.send_header("content-length", str(len(o)))
        self.end_headers()
        self.wfile.write(o)

    def do_DELETE(self):  # noqa: N802
        self.send_response(204)
        self.end_headers()

    def log_message(self, *_):
        pass


@pytest.fixture
def entree(monkeypatch):
    serveur = ThreadingHTTPServer(("127.0.0.1", 0), FausseEntree)
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    monkeypatch.setattr(sauvegarde, "EXPORTS", f"http://127.0.0.1:{serveur.server_address[1]}")
    FausseEntree.objets, FausseEntree.envois, FausseEntree.requetes = {}, {}, []
    yield FausseEntree
    serveur.shutdown()


def sceau_de_la_porte(publique: bytes, texte: str) -> dict:
    """Le sceau que pose la porte (porte/src/effacements.js, sceller), par Node : le même format des deux côtés."""
    import shutil

    if not shutil.which("node"):
        pytest.skip("Node absent")
    programme = ("import('./src/effacements.js').then(async (m) => console.log(JSON.stringify(await m.sceller(process.argv[1], process.argv[2]))))")
    r = subprocess.run(["node", "-e", programme, sauvegarde._b64(publique), texte], cwd=RACINE / "porte", capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def aucune_donnee(url: str) -> bool:
    import sqlite3

    chemin = url[len("sqlite:///"):]
    if not os.path.exists(chemin):
        return True
    with sqlite3.connect(chemin) as c:
        tables = [t for (t,) in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'megga_fil'")]
        return not tables or c.execute("SELECT count(*) FROM megga_fil").fetchone()[0] == 0


@pytest.mark.parametrize("en_parties", [False, True])
def test_une_sauvegarde_chiffree_se_restaure_dans_une_base_vide_avec_son_registre(tmp_path, entree, monkeypatch, en_parties):
    if en_parties:  # de petites parties : l'envoi en plusieurs parties sans fabriquer 32 Mio
        monkeypatch.setattr(sauvegarde, "SIMPLE_MAX", 500)
        monkeypatch.setattr(sauvegarde, "PARTIE", 500)
    privee, publique = paire()
    source = f"sqlite:///{tmp_path}/source.db"
    remplir(source, atelier=False)
    stockage.poser_proprietaire(source, "exemple")
    # Le registre joint comme la porte le donne au noyau : les entrées, la clé scellée pour la clé publique, jamais en clair.
    registre = {"entrees": [{"e": effacement.empreinte(CLE_REGISTRE, P2), "quand": int(time.time() * 1000)}], "cle_scellee": sceau_de_la_porte(publique, CLE_REGISTRE)}
    resume = sauvegarde.sauvegarder(source, "quotidien", sauvegarde._b64(publique), registre, proprietaire="exemple")
    assert resume["cle"].startswith("quotidien/") and resume["lignes"] > 0 and resume["octets"] > 0
    if en_parties:
        assert sum(1 for r in entree.requetes if r[1].startswith("/envois/") and r[0] == "PUT") > 1
    # Rien en clair n'est resté à côté de la base, et l'objet envoyé ne contient rien de lisible.
    assert sorted(p.name for p in tmp_path.iterdir() if p.name.startswith(".sauvegarde")) == []
    chiffre = entree.objets[resume["cle"]]
    assert P1.encode() not in chiffre and b"Toujours vouvoyer" not in chiffre and CLE_REGISTRE.encode() not in chiffre
    # La clé de données, ouverte sur le poste qui garde la clé privée, puis la restauration au fil dans une base vide.
    donnees = sauvegarde.ouvrir_enveloppe(sauvegarde.lire_entete(io.BytesIO(chiffre))[0], privee)
    cible = f"sqlite:///{tmp_path}/cible.db"
    r = sauvegarde.restaurer(cible, resume["cle"], donnees.hex(), "exemple")
    assert r["lignes"] == resume["lignes"]
    assert stockage.comparer(stockage.empreintes(source), stockage.empreintes(cible)) == [], "la base restaurée est la source"
    assert sorted(p.name for p in tmp_path.iterdir() if p.name.startswith(".sauvegarde")) == [], "aucune copie claire, aucun reste"
    assert not os.path.exists(f"{tmp_path}/cible.db-wal") or os.path.getsize(f"{tmp_path}/cible.db-wal") == 0, "le WAL replié avant Litestream"
    # Sur le poste de la clé privée, après la perte de l'objet : le registre joint s'ouvre (sa clé scellée aussi) et se rejoue.
    fichier = tmp_path / "export.chiffre"
    fichier.write_bytes(chiffre)
    cle_privee = tmp_path / "cle"
    cle_privee.write_text(f"# essai\n{sauvegarde._b64(privee)}\n")
    rr = subprocess.run([sys.executable, "-m", "noyau.sauvegarde", "registre", str(fichier), str(cle_privee)], capture_output=True, text=True, timeout=60)
    assert rr.returncode == 0, rr.stderr
    joint = json.loads(rr.stdout)
    assert joint["cle"] == CLE_REGISTRE and len(joint["entrees"]) == 1
    assert effacement.rejouer(cible, joint["cle"], joint["entrees"])["effacees"] == 1
    assert P2 not in effacement.personnes(cible) and P1 in effacement.personnes(cible)
    # Une mauvaise clé de données, ou l'export d'un autre propriétaire : refusés, et la base cible reste sans données.
    for nom, cle_d, prop, erreur in (("c2", os.urandom(32).hex(), "exemple", sauvegarde.ErreurSauvegarde), ("c3", donnees.hex(), "autre-client", ValueError)):
        with pytest.raises(erreur):
            sauvegarde.restaurer(f"sqlite:///{tmp_path}/{nom}.db", resume["cle"], cle_d, prop)
        assert aucune_donnee(f"sqlite:///{tmp_path}/{nom}.db"), nom


def test_sans_cle_publique_aucune_sauvegarde(tmp_path, entree):
    url = f"sqlite:///{tmp_path}/b.db"
    remplir(url, atelier=False)
    for mauvaise in ("", "pas du base64 !", sauvegarde._b64(b"court")):
        with pytest.raises(sauvegarde.ErreurSauvegarde):
            sauvegarde.sauvegarder(url, "quotidien", mauvaise)
    with pytest.raises(sauvegarde.ErreurSauvegarde, match="genre"):
        sauvegarde.envoyer(tmp_path / "x", "annuel")
    assert entree.objets == {}


def test_la_ligne_de_commande_du_poste_qui_garde_la_cle(tmp_path, entree):
    r = subprocess.run([sys.executable, "-m", "noyau.sauvegarde", "cles", str(tmp_path)], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    cles = json.loads(r.stdout)
    assert oct(os.stat(cles["privee"]).st_mode & 0o777) == "0o600"
    url = f"sqlite:///{tmp_path}/b.db"
    remplir(url, atelier=False)
    resume = sauvegarde.sauvegarder(url, "mensuel", cles["publique"], {"cle": CLE_REGISTRE, "empreintes": []})
    fichier = tmp_path / "export.chiffre"
    fichier.write_bytes(entree.objets[resume["cle"]])
    r = subprocess.run([sys.executable, "-m", "noyau.sauvegarde", "cle-donnees", str(fichier), cles["privee"]], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0 and re.fullmatch(r"[0-9a-f]{64}", r.stdout.strip())
    sortie = tmp_path / "clair.jsonl"
    r = subprocess.run([sys.executable, "-m", "noyau.sauvegarde", "dechiffrer", str(fichier), cles["privee"], str(sortie)], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    lignes = sortie.read_text().splitlines()
    assert json.loads(lignes[0])["format"] == stockage.FORMAT and "fin" in json.loads(lignes[-1])
    # La restauration par l'amorce : la clé de données sur l'entrée standard, jamais en argument.
    cle_donnees = subprocess.run([sys.executable, "-m", "noyau.sauvegarde", "cle-donnees", str(fichier), cles["privee"]], capture_output=True, text=True).stdout
    env = {**os.environ, "MEGGA_EXPORTS_URL": sauvegarde.EXPORTS}
    r = subprocess.run([sys.executable, "-m", "noyau.sauvegarde", "restaurer", f"sqlite:///{tmp_path}/r.db", resume["cle"], ""], input=cle_donnees,
                       capture_output=True, text=True, timeout=120, env=env)
    assert r.returncode == 0, r.stderr
    assert json.loads(r.stdout.strip().splitlines()[-1])["lignes"] == resume["lignes"]
    assert cle_donnees.strip() not in r.stdout + r.stderr
