"""Les exercices de reprise de la phase 3 (docs/base-cloudflare/README.md, 5.11 et 7), joués sur ce poste avec le vrai
Litestream, le vrai noyau, la vraie amorce et la vraie réserve (porte/test/outils/serveur-reserve.js, R2 simulé) :

  1. une restauration à un instant donné (le service « restauration », une lignée neuve, la bascule vérifiée) ;
  2. une restauration depuis un export chiffré (la clé de données ouverte avec la clé privée, hors du conteneur) ;
  3. une panne brutale sous écriture (tous les processus tués d'un coup), la perte mesurée ;
  4. une bascule de lignée interrompue exprès (le service tué après son premier fichier, avant son compte rendu) ;
  5. l'effacement d'une personne, confirmé dans la recopie, puis rejoué après une restauration d'avant l'effacement.

Chaque exercice est chronométré. MEGGA_EXERCICES_SORTIE=<fichier.json> garde les durées (docs/base-cloudflare/mesures/).
Sautés sans le binaire de Litestream (MEGGA_LITESTREAM_ESSAI) : l'intégration continue le télécharge, vérifié.
"""

import base64
import json
import os
import signal
import sqlite3
import threading
import time

import pytest

from noyau import sauvegarde
from test_amorce import Banc, LITESTREAM, lire  # noqa: F401
from test_sauvegarde import paire

SORTIE = os.environ.get("MEGGA_EXERCICES_SORTIE")
MESURES: dict = {}


def noter(nom: str, **valeurs) -> None:
    MESURES[nom] = valeurs
    if SORTIE:
        anciennes = json.loads(open(SORTIE).read()) if os.path.exists(SORTIE) else {}
        anciennes[nom] = {"quand": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), **valeurs}
        with open(SORTIE, "w") as f:
            json.dump(anciennes, f, ensure_ascii=False, indent=2)


@pytest.fixture
def banc(tmp_path):
    import shutil

    if not LITESTREAM or not shutil.which("node"):
        pytest.skip("Litestream (MEGGA_LITESTREAM_ESSAI) ou Node absent")
    b = Banc(tmp_path)
    yield b
    b.fermer()


def recus(banc, personne: str = "api:essai:patient-1") -> int:
    """Les messages reçus de cette personne dans la base restaurée (megga_fil), lus sur le fichier même."""
    with sqlite3.connect(f"file:{banc.donnees}/base.db?mode=ro", uri=True) as c:
        return c.execute("SELECT count(*) FROM megga_fil WHERE personne = ? AND sens = 'recu'", (personne,)).fetchone()[0]


def attendre_le_fil(banc, nombre: int) -> None:
    """Le fil s'écrit en arrière-plan, après la réponse : ce qui suit lit une base où ces messages sont écrits."""
    fin = time.monotonic() + 10
    while recus(banc) < nombre and time.monotonic() < fin:
        time.sleep(0.05)
    assert recus(banc) == nombre


def personnes(banc) -> set[str]:
    with sqlite3.connect(f"file:{banc.donnees}/base.db?mode=ro", uri=True) as c:
        vues = {r[0] for r in c.execute("SELECT DISTINCT personne FROM megga_fil")}
        vues |= {r[0] for r in c.execute("SELECT DISTINCT user_id FROM agno_sessions WHERE user_id IS NOT NULL")}
    return vues


def servir_restauration(banc, delai: float = 120.0) -> tuple[int, float]:
    """Le service « restauration » : l'amorce seule (pas de noyau), jusqu'à son arrêt. Rend (code, durée)."""
    t0 = time.monotonic()
    p = banc.demarrer(attendre_sante=False, service="restauration")
    code = p.wait(timeout=delai)
    return code, time.monotonic() - t0


def effacees_par_le_service(banc) -> int:
    """Les personnes que le service « restauration » dit avoir effacées en rejouant le registre : son compte rendu, tel
    que l'objet l'a reçu."""
    return banc.harnais("etat", "GET")["restauration"]["rapport"]["effacees"]


def effacees_au_demarrage(banc) -> int:
    """Les personnes que le dernier démarrage normal a encore effacées en rejouant le registre (le journal de l'amorce)."""
    lignes = (banc.dossier / os.path.basename(banc.journal.name)).read_text().splitlines()
    return next(json.loads(l)["effacees"] for l in reversed(lignes) if l.startswith('{"evt": "amorce_restauration",'))


def test_exercice_restauration_a_un_instant_donne(banc):
    p = banc.demarrer()
    for i in range(3):
        assert banc.message(f"avant {i}")[0] == 200
    time.sleep(2.0)  # Litestream recopie chaque seconde : les tours d'avant l'instant sont dans R2, horodatés avant lui
    quand = time.time()
    time.sleep(2.0)
    for i in range(2):
        assert banc.message(f"après {i}")[0] == 200
    assert banc.arreter(p)[0] == 0
    t0 = time.monotonic()
    ouverte = banc.harnais(f"restaurer?quand={int(quand * 1000)}")
    assert ouverte["source"] == 1 and ouverte["cible"] == 2, ouverte
    code, service_s = servir_restauration(banc)
    assert code == 0, (banc.dossier / "amorce.log")
    fin = banc.harnais("terminer")
    assert fin["bascule"] is True, fin
    p = banc.demarrer()
    retour_s = time.monotonic() - t0
    assert recus(banc) == 3, "l'état de l'instant donné : les trois tours d'avant, pas ceux d'après"
    assert banc.message("et maintenant ?")[0] == 200
    assert banc.arreter(p)[0] == 0
    etat = banc.harnais("etat", "GET")
    assert etat["lignee"] == 2 and [a["lignee"] for a in etat["abandonnees"]] == [1]
    noter("instant_donne", service_s=round(service_s, 2), rto_s=round(retour_s, 2), tours_avant=3, tours_apres_ecartes=2)


def test_exercice_restauration_depuis_un_export(banc, tmp_path):
    privee, publique = paire()
    p = banc.demarrer(MEGGA_SAUVEGARDES_CLE=base64.b64encode(publique).decode())
    for i in range(4):
        assert banc.message(f"message {i}")[0] == 200
    t_export = time.monotonic()
    statut, export = lire(f"http://127.0.0.1:{banc.port}/interne/exporter", "POST", {"genre": "quotidien", "effacements": {}}, {"x-megga-interne": "interne"}, delai=60)
    export_s = time.monotonic() - t_export
    assert statut == 200 and export["cle"].startswith("quotidien/"), export
    assert banc.message("après l'export")[0] == 200
    # Une personne présente dans l'export, effacée après lui : la restauration depuis l'export ne doit pas la ramener.
    assert banc.message("bonjour", personne="patient-efface")[0] == 200
    attendre_le_fil(banc, 5)
    t_export_ms = int(time.time() * 1000)
    statut, export2 = lire(f"http://127.0.0.1:{banc.port}/interne/exporter", "POST", {"genre": "quotidien", "effacements": {}}, {"x-megga-interne": "interne"}, delai=60)
    assert statut == 200
    banc.harnais("effacer?personne=api:essai:patient-efface")
    assert lire(f"http://127.0.0.1:{banc.port}/interne/effacer", "POST", {"personne": "api:essai:patient-efface"}, {"x-megga-interne": "interne"})[0] == 200
    assert banc.arreter(p)[0] == 0
    export = export2
    # Sur le poste qui garde la clé privée : l'en-tête de l'export, puis sa clé de données.
    entete = base64.b64decode(banc.harnais(f"entete?cle={export['cle']}", "GET")["entete"])
    import io

    donnees = sauvegarde.ouvrir_enveloppe(sauvegarde.lire_entete(io.BytesIO(entete))[0], privee).hex()
    t0 = time.monotonic()
    ouverte = banc.harnais(f"restaurer?export={export['cle']}&cle_donnees={donnees}")
    assert ouverte["source"] is None, ouverte
    code, service_s = servir_restauration(banc)
    assert code == 0
    # Le registre de l'objet, rejoué par le service lui-même après l'import : la base qu'il a recopiée est sans la
    # personne, et son compte rendu la compte. (Le démarrage normal rejoue aussi le registre : il ne prouve rien du service.)
    assert "api:essai:patient-efface" not in personnes(banc) and "api:essai:patient-1" in personnes(banc)
    assert banc.harnais("terminer")["bascule"] is True
    assert effacees_par_le_service(banc) == 1
    p = banc.demarrer()
    retour_s = time.monotonic() - t0
    assert recus(banc) == 5, "l'état de l'export : rien d'après"
    assert "api:essai:patient-efface" not in personnes(banc)
    assert effacees_au_demarrage(banc) == 0, "la lignée neuve est sans elle : le démarrage n'a plus rien à effacer"
    assert t_export_ms > 0
    assert banc.message("encore là ?")[0] == 200
    assert banc.arreter(p)[0] == 0
    noter("export", export_s=round(export_s, 2), octets=export["octets"], service_s=round(service_s, 2), rto_s=round(retour_s, 2))


def test_exercice_panne_brutale_sous_ecriture(banc):
    # L'exercice vérifie qu'une écriture était acquittée juste avant le coup (troisième relecture : la clé d'essai, à 30
    # messages par minute, et la limite de 20 messages par personne arrêtaient les écrivains bien avant la panne, et
    # « 0 perdu » était acquis d'avance). La clé au débit le plus haut (600 par minute) ; chaque écrivain change de personne
    # tous les 15 messages et écrit 4 tours par seconde, sous ces deux limites (noyau/api.py).
    banc.par_minute = 600
    p = banc.demarrer()
    acquittes: dict[str, list[tuple[int, float]]] = {}
    arret = threading.Event()

    def ecrire(qui):
        i = 0
        while not arret.is_set():
            personne = f"panne-{qui}-{i // 15}"
            try:
                statut = banc.message(f"tour {i}", personne=personne)[0]
            except OSError:
                return
            if statut == 200:
                acquittes.setdefault(personne, []).append((i % 15, time.time()))
                i += 1
            arret.wait(0.25)

    fils = [threading.Thread(target=ecrire, args=(q,)) for q in ("a", "b")]  # deux écrivains à la fois, comme sur le banc
    for f in fils:
        f.start()
    time.sleep(12.0)
    ecart = banc.sante()[1].get("base", {})
    tue = time.time()
    banc.tuer(p)  # l'amorce, Litestream et le noyau d'un coup : une machine qui s'éteint
    arret.set()
    for f in fils:
        f.join(timeout=30)
    p.wait(timeout=10)
    banc.harnais("retirer")
    t0 = time.monotonic()
    p = banc.demarrer()
    redemarrage_s = time.monotonic() - t0
    gardes = {x: recus(banc, f"api:essai:{x}") for x in acquittes}
    perdus = [a for x, v in acquittes.items() for a in v if a[0] >= gardes[x]]
    perte_s = round(tue - min((a[1] for a in perdus), default=tue), 2)
    dernier_s = round(tue - max(a[1] for v in acquittes.values() for a in v if a[1] <= tue), 2)
    assert dernier_s <= 1.0, f"aucune écriture acquittée dans la seconde d'avant la panne ({dernier_s} s) : l'exercice ne prouve rien"
    # La base restaurée est un préfixe exact de ce qui a été écrit : rien d'acquitté avant la perte ne manque.
    assert all(gardes[x] <= len(acquittes[x]) + 1 for x in acquittes)
    assert perte_s <= 2.0, (perte_s, len(perdus), ecart)
    assert banc.arreter(p)[0] == 0
    noter("panne_brutale", tours_acquittes=sum(len(v) for v in acquittes.values()), tours_gardes=sum(gardes.values()), tours_perdus=len(perdus),
          perte_s=perte_s, dernier_acquitte_avant_panne_s=dernier_s, redemarrage_s=round(redemarrage_s, 2),
          ecart_avant={k: ecart.get(k) for k in ("ecart_txid", "ecart_s")})


def test_exercice_bascule_de_lignee_interrompue(banc):
    p = banc.demarrer()
    for i in range(3):
        assert banc.message(f"message {i}")[0] == 200
    time.sleep(2.0)
    quand = time.time()
    assert banc.arreter(p)[0] == 0
    ouverte = banc.harnais(f"restaurer?quand={int(quand * 1000)}")
    cible = ouverte["cible"]
    # Le service démarre, restaure et écrit toute la lignée neuve ; on le tue pendant qu'il remet son compte rendu (le
    # harnais le retient) : le pire moment, la lignée neuve pleine et rien pour le dire à l'objet.
    banc.harnais("retenir_rapport?ms=15000")
    s = banc.demarrer(attendre_sante=False, service="restauration")
    journal = banc.dossier / os.path.basename(banc.journal.name)
    for _ in range(600):
        # L'amorce écrit « compte_rendu » juste avant de l'envoyer : Litestream est arrêté, la lignée neuve est pleine.
        if "amorce_compte_rendu" in journal.read_text():
            break
        time.sleep(0.05)
    else:
        raise AssertionError("le service n'est jamais arrivé à son compte rendu")
    time.sleep(1.0)
    assert s.poll() is None, "le service doit être encore là, son compte rendu retenu"
    assert banc.harnais("etat", "GET")["temoins"].get(str(cible), 0) > 0
    os.killpg(s.pid, signal.SIGKILL)
    s.wait(timeout=10)
    banc.harnais("retenir_rapport?ms=0")
    temoin_cible = banc.harnais("etat", "GET")["temoins"].get(str(cible), 0)
    fin = banc.harnais("terminer")
    assert fin["bascule"] is False and "compte rendu" in fin["raison"], fin
    etat = banc.harnais("etat", "GET")
    assert etat["lignee"] == 1 and cible in [a["lignee"] for a in etat["abandonnees"]]
    # Le service normal repart sur la lignée d'avant, entière.
    p = banc.demarrer()
    assert recus(banc) == 3
    assert banc.arreter(p)[0] == 0
    # La restauration rejouée prend une lignée neuve, jamais celle à moitié écrite, et réussit.
    t0 = time.monotonic()
    rejouee = banc.harnais(f"restaurer?quand={int(quand * 1000)}")
    assert rejouee["cible"] == cible + 1
    code, _ = servir_restauration(banc)
    assert code == 0 and banc.harnais("terminer")["bascule"] is True
    p = banc.demarrer()
    assert recus(banc) == 3
    assert banc.arreter(p)[0] == 0
    noter("bascule_interrompue", temoin_lignee_abandonnee=temoin_cible, reprise_s=round(time.monotonic() - t0, 2))


def test_exercice_effacement_confirme_puis_rejoue_apres_une_restauration(banc):
    p = banc.demarrer()
    assert banc.message("bonjour", personne="patient-1")[0] == 200
    assert banc.message("bonjour", personne="patient-2")[0] == 200
    time.sleep(2.0)
    avant = time.time()
    time.sleep(1.0)
    efface = "api:essai:patient-2"
    banc.harnais(f"effacer?personne={efface}")  # la porte inscrit d'abord au registre
    t0 = time.monotonic()
    statut, r = lire(f"http://127.0.0.1:{banc.port}/interne/effacer", "POST", {"personne": efface}, {"x-megga-interne": "interne"})
    effacement_ms = (time.monotonic() - t0) * 1000
    assert statut == 200 and r["confirme"] is True and r["tables"], r
    assert efface not in personnes(banc)
    assert banc.arreter(p)[0] == 0
    # Une restauration à un instant d'avant l'effacement : le registre rejoué l'efface de nouveau.
    banc.harnais(f"restaurer?quand={int(avant * 1000)}")
    code, _ = servir_restauration(banc)
    assert code == 0
    # Le service a restauré l'état d'avant l'effacement, puis rejoué le registre lui-même : la base qu'il a recopiée est
    # sans elle, et son compte rendu la compte. (Le démarrage normal rejoue aussi le registre : il ne prouve rien du service.)
    assert efface not in personnes(banc) and "api:essai:patient-1" in personnes(banc)
    assert banc.harnais("terminer")["bascule"] is True
    assert effacees_par_le_service(banc) == 1
    p = banc.demarrer()
    assert efface not in personnes(banc) and "api:essai:patient-1" in personnes(banc)
    assert effacees_au_demarrage(banc) == 0, "la lignée neuve est sans elle : le démarrage n'a plus rien à effacer"
    assert banc.arreter(p)[0] == 0
    noter("effacement", effacement_confirme_ms=round(effacement_ms, 1), tables=len(r["tables"]))
