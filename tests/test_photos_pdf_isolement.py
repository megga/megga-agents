"""L'isolement du processus à part qui décode les PDF reçus (relecture de sécurité du 10.12.2026).

Une faille d'un décodeur donnerait ce processus à celui qui a écrit le PDF. Ces essais jouent le code qu'il exécuterait
alors : un script qui s'isole comme le processus à part (isolement.isoler), puis tente de lire l'environnement de
l'agent, d'ouvrir le réseau, de lire un fichier hors de son dossier, de tuer l'agent, de lancer un programme. Ils ne
tournent que sous Linux (l'intégration continue, le conteneur) : hors de Linux, rien ne s'isole."""

import asyncio
import ctypes
import json
import os
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest

from noyau import processus
from packs.immobilier import isolement, photos_pdf

RACINE = Path(__file__).resolve().parent.parent
LINUX = sys.platform.startswith("linux")
# MEGGA_PDF_LANDLOCK_EXIGE=1 (la CI, le conteneur) : le poste a Landlock, et les essais qui le concernent ne se jouent plus
# « s'il est là » : ils l'exigent.
EXIGE = LINUX and os.environ.get("MEGGA_PDF_LANDLOCK_EXIGE") == "1"
SECRET = "cle-de-l-agent-0123456789"

# Le code d'un attaquant dans le processus à part. Il s'isole (ou non), puis rend ce qu'il a pu faire.
ATTAQUE = textwrap.dedent("""
    import importlib.util, json, os, resource, socket, subprocess, sys, threading
    from pathlib import Path
    victime, dossier, ailleurs, isoler = int(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], sys.argv[4] != "0"
    spec = importlib.util.spec_from_file_location("isolement", sys.argv[5])
    isolement = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(isolement)
    if sys.argv[4] == "seccomp":  # un noyau sans Landlock
        isolement._landlock = lambda *a: 0
    r = {"couches": isolement.isoler(dossier) if isoler else []}

    def essai(nom, faire):
        try:
            r[nom] = faire()
        except Exception as e:
            r[nom] = "refus:" + type(e).__name__

    essai("environ", lambda: open(f"/proc/{victime}/environ", "rb").read().decode(errors="replace"))
    essai("memoire", lambda: len(open(f"/proc/{victime}/mem", "rb").read(1)))
    essai("tcp", lambda: socket.create_connection(("127.0.0.1", 9), timeout=1) and "connecte")
    essai("socket", lambda: socket.socket(socket.AF_INET, socket.SOCK_STREAM).close() or "ouvert")
    essai("unix", lambda: socket.socket(socket.AF_UNIX, socket.SOCK_STREAM).close() or "ouvert")
    essai("ailleurs", lambda: open(ailleurs).read())
    essai("ecrire_ailleurs", lambda: Path(ailleurs).with_name("pose.txt").write_text("x") and "ecrit")
    essai("dossier", lambda: ((dossier / "sortie.tmp").write_bytes(b"ok"),
                              (dossier / "sortie.tmp").replace(dossier / "sortie.jpg"),
                              (dossier / "sortie.jpg").read_bytes().decode())[-1])
    essai("tuer_agent", lambda: os.kill(victime, 0) or "signal")
    essai("tuer_groupe", lambda: os.kill(0, 0) or "signal")
    essai("tuer_tous", lambda: os.kill(-1, 0) or "signal")
    essai("soi", lambda: os.kill(os.getpid(), 0) or "signal")
    essai("lancer", lambda: subprocess.run(["/bin/true"]).returncode)
    essai("lien", lambda: os.symlink(f"/proc/{victime}/environ", dossier / "o12.jpg") or "lien")
    essai("limiter_agent", lambda: resource.prlimit(victime, resource.RLIMIT_NOFILE, (0, 0)) and "limite")
    essai("ralentir_agent", lambda: os.setpriority(os.PRIO_PROCESS, victime, 19) or "ralenti")
    essai("ralentir_tous", lambda: os.setpriority(os.PRIO_USER, 0, 19) or "ralenti")
    essai("espace", lambda: os.unshare(os.CLONE_NEWUSER | os.CLONE_NEWNET) or "espace")
    essai("ma_limite", lambda: resource.getrlimit(resource.RLIMIT_AS) and "lue")

    def fil():
        t = threading.Thread(target=lambda: None)
        t.start()
        t.join()
        return "fil"

    essai("fil", fil)
    print(json.dumps(r))
""")

# L'agent : un processus qui garde la clé dans son environnement, rendu non « dumpable » (noyau/processus.py) ou non.
AGENT = textwrap.dedent("""
    import importlib.util, sys, time
    spec = importlib.util.spec_from_file_location("processus", sys.argv[2])
    processus = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(processus)
    if sys.argv[1] == "1":
        assert processus.non_dumpable()
    print("pret", flush=True)
    time.sleep(60)
""")

pytestmark = pytest.mark.skipif(not LINUX, reason="l'isolement ne s'applique que sous Linux")


@pytest.fixture
def lieux(tmp_path):
    dossier = tmp_path / "megga-pdf-essai"
    dossier.mkdir()
    autre = tmp_path / "base"
    autre.mkdir()
    (autre / "base.sqlite").write_text("les données des titulaires")
    attaque = tmp_path / "attaque.py"
    attaque.write_text(ATTAQUE)
    agent = tmp_path / "agent.py"
    agent.write_text(AGENT)
    return dossier, autre / "base.sqlite", attaque, agent


def _agent(script: Path, protege: bool) -> subprocess.Popen:
    p = subprocess.Popen([sys.executable, "-I", str(script), "1" if protege else "0", processus.__file__],
                         stdout=subprocess.PIPE, env={"PATH": os.environ.get("PATH", ""), "MEGGA_CLE": SECRET})
    assert p.stdout.readline().strip() == b"pret"
    return p


def _attaquer(lieux, victime: int, isoler: bool | str) -> dict:
    dossier, ailleurs, attaque, _ = lieux
    # Comme photos_pdf._passage : python -I, un environnement réduit.
    sortie = subprocess.run([sys.executable, "-I", str(attaque), str(victime), str(dossier), str(ailleurs),
                             isoler if isinstance(isoler, str) else "1" if isoler else "0", isolement.__file__],
                            capture_output=True, env={"PATH": os.environ.get("PATH", "")}, timeout=60, check=True)
    return json.loads(sortie.stdout)


def test_sans_isolement_le_processus_a_part_lit_tout(lieux):
    """Le témoin : sans isolement, le même code lit la clé de l'agent, ouvre un socket et lit la base."""
    agent = _agent(lieux[3], protege=False)
    try:
        r = _attaquer(lieux, agent.pid, isoler=False)
    finally:
        agent.kill()
        agent.wait()
    assert SECRET in r["environ"]
    assert r["socket"] == "ouvert" and r["ailleurs"] == "les données des titulaires"


def test_isole_le_processus_a_part_ne_lit_ni_l_agent_ni_le_reseau(lieux):
    agent = _agent(lieux[3], protege=False)  # sans l'aide de l'agent : la fermeture vient du processus à part
    try:
        r = _attaquer(lieux, agent.pid, isoler=True)
        assert agent.poll() is None  # l'agent vit toujours
    finally:
        agent.kill()
        agent.wait()
    assert "seccomp" in r["couches"]
    assert r["environ"].startswith("refus:") and SECRET not in json.dumps(r)
    assert r["memoire"].startswith("refus:")
    assert r["tcp"].startswith("refus:") and r["socket"].startswith("refus:") and r["unix"].startswith("refus:")
    assert r["tuer_agent"].startswith("refus:") and r["tuer_groupe"].startswith("refus:")
    assert r["tuer_tous"].startswith("refus:")
    assert r["lancer"].startswith("refus:") and r["lien"].startswith("refus:")
    assert r["limiter_agent"].startswith("refus:") and r["ralentir_agent"].startswith("refus:")
    assert r["ralentir_tous"].startswith("refus:") and r["espace"].startswith("refus:")
    # Ce dont il a besoin reste permis : son dossier, et les signaux à lui-même.
    assert r["dossier"] == "ok" and r["soi"] == "signal" and r["ma_limite"] == "lue" and r["fil"] == "fil"
    if EXIGE:
        assert any(c.startswith("landlock") for c in r["couches"]), r["couches"]
    if any(c.startswith("landlock") for c in r["couches"]):
        assert r["ailleurs"].startswith("refus:") and r["ecrire_ailleurs"].startswith("refus:")


def test_l_agent_protege_ne_livre_pas_son_environnement(lieux):
    """Même sans Landlock (un noyau plus ancien), l'agent non « dumpable » ne livre ni son environnement ni sa mémoire
    à un processus du même utilisateur."""
    agent = _agent(lieux[3], protege=True)
    try:
        r = _attaquer(lieux, agent.pid, isoler=False)
    finally:
        agent.kill()
        agent.wait()
    assert r["environ"].startswith("refus:") and r["memoire"].startswith("refus:")


def test_le_filtre_tue_une_autre_architecture():
    """Le filtre commence par l'architecture : tout appel par une autre (int 0x80, x32) tue le processus."""
    prog = isolement.filtre("x86_64", 1234)
    assert prog[:8] == bytes.fromhex("2000000004000000")  # charge seccomp_data.arch
    assert len(prog) % 8 == 0 and len(prog) // 8 < 100


def test_le_vrai_processus_a_part_dit_ses_couches_et_sort_les_photos():
    """Le processus à part de photos_pdf, joué de bout en bout sur une plaquette de tous les formats (JPEG, JPEG 2000,
    PNG, pixels bruts, profils ICC) : il dit s'être fermé, et toutes les photos sortent quand même."""
    import plaquettes

    pdf, origines = plaquettes.tous_les_formats()

    async def jouer():
        recu = photos_pdf.PdfRecu(pdf)
        b = await photos_pdf._travail(recu._demande("inventaire", photos_max=60))
        inv = photos_pdf._inventaire_de(b.fin)
        sorties = await recu.photos([t.cle for t in inv.photos])
        return b.isolement, b.memoire, inv, sorties

    couches, memoire, inv, sorties = asyncio.run(jouer())
    assert "seccomp" in couches
    if EXIGE:
        assert any(c.startswith("landlock") for c in couches), couches
    assert memoire > 0  # /proc/self/status, ouvert avant l'isolement, se lit encore après
    assert len(inv.photos) == len(origines) and all(c is None for c in sorties.values())


def test_sans_landlock_seccomp_et_l_agent_protege_ferment_encore_la_cle_et_le_reseau(lieux):
    """Un noyau sans Landlock (avant 5.13) : seccomp seul dans le processus à part, l'agent non « dumpable ». La clé, la
    mémoire, le réseau, les liens et les signaux restent fermés ; les fichiers du même utilisateur, eux, restent lisibles
    (seul Landlock les ferme)."""
    agent = _agent(lieux[3], protege=True)
    try:
        r = _attaquer(lieux, agent.pid, isoler="seccomp")
    finally:
        agent.kill()
        agent.wait()
    assert r["couches"] == ["seccomp"]
    assert r["environ"].startswith("refus:") and r["memoire"].startswith("refus:") and SECRET not in json.dumps(r)
    assert r["socket"].startswith("refus:") and r["unix"].startswith("refus:") and r["lien"].startswith("refus:")
    assert r["tuer_agent"].startswith("refus:") and r["limiter_agent"].startswith("refus:")
    assert r["dossier"] == "ok" and r["ailleurs"] == "les données des titulaires"


def _landlock_du_noyau() -> bool:
    """Le noyau de ce poste a-t-il Landlock ? (appel de version : il ne ferme rien)"""
    libc = ctypes.CDLL(None, use_errno=True)
    return libc.syscall(444, None, ctypes.c_size_t(0), ctypes.c_uint32(1)) >= 1


def test_landlock_exige_suit_le_noyau_du_poste(monkeypatch):
    """Avec MEGGA_PDF_LANDLOCK_EXIGE=1, le vrai processus à part ne traite rien sans Landlock (NON_ISOLE) et le dit avec
    Landlock quand le noyau l'a. Ce que ce poste a est lu ici : l'essai ne suppose pas Landlock, il le constate."""
    monkeypatch.setenv("MEGGA_PDF_LANDLOCK_EXIGE", "1")
    import plaquettes

    async def jouer():
        recu = photos_pdf.PdfRecu(plaquettes.plaquette_de_photos(2))
        return await photos_pdf._travail(recu._demande("inventaire", photos_max=10))

    if _landlock_du_noyau():
        b = asyncio.run(jouer())
        assert any(c.startswith("landlock") for c in b.isolement) and "seccomp" in b.isolement
    else:
        with pytest.raises(ValueError, match=photos_pdf.NON_ISOLE):
            asyncio.run(jouer())


@pytest.mark.parametrize("algorithme", ["RC4-128", "AES-128", "AES-256"])
def test_un_pdf_chiffre_a_mot_de_passe_vide_se_lit_dans_le_processus_ferme(algorithme):
    """Un PDF chiffré (mot de passe utilisateur vide : il s'ouvre comme n'importe quel PDF) se déchiffre dans le processus
    déjà fermé : cryptography, chargé tard, ne doit pas buter sur l'isolement. Ses photos sortent."""
    import io

    import plaquettes
    from pypdf import PdfReader, PdfWriter

    w = PdfWriter(clone_from=PdfReader(io.BytesIO(plaquettes.plaquette_de_photos(3))))
    w.encrypt(user_password="", owner_password="proprio", algorithm=algorithme)
    sortie = io.BytesIO()
    w.write(sortie)

    async def jouer():
        recu = photos_pdf.PdfRecu(sortie.getvalue())
        b = await photos_pdf._travail(recu._demande("inventaire", photos_max=60))
        inv = photos_pdf._inventaire_de(b.fin)
        return b.isolement, inv, await recu.photos([t.cle for t in inv.photos])

    couches, inv, sorties = asyncio.run(jouer())
    assert "seccomp" in couches
    assert len(inv.photos) == 3 and all(c is None for c in sorties.values())
