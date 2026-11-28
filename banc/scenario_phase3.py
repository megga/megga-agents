"""Les exercices de reprise de la phase 3 sur le banc (docs/base-cloudflare/phase-3.md), par les vraies méthodes de la
porte (CelluleB1 hérite d'AgentEurope) et l'image de production, chacun vérifié et chronométré :

  1. une restauration à un instant donné ;
  2. une restauration depuis un export chiffré (la clé de données ouverte ici, avec la clé privée d'essai du banc) ;
  3. une panne brutale sous écriture (destroy(), sans SIGTERM ni dernière recopie) ;
  4. une bascule de lignée interrompue exprès (le compte rendu du service perdu), puis la reprise ;
  5. l'effacement d'une personne, confirmé dans la recopie.

  .venv/bin/python banc/scenario_phase3.py <adresse du banc> <fichier du jeton> <clé privée d'essai> <résultat.json> [cellule]

ETAPES=1,4,5 (variable d'environnement) ne joue que ces exercices (tous par défaut).

Le jeton et la clé privée sont lus dans des fichiers, jamais affichés. Aucune donnée réelle : un client fabriqué, un faux
Claude. À la fin, la cellule est gelée : son alarme ne relance plus de conteneur (R23).
"""

import base64
import io
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request

from noyau import sauvegarde

BASE, JETON, PRIVEE, SORTIE = sys.argv[1], open(sys.argv[2]).read().strip(), sys.argv[3], sys.argv[4]
CELLULE = sys.argv[5] if len(sys.argv) > 5 else f"p3-{int(time.time())}"
R = {"cellule": CELLULE, "debut": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
ETAPES = set((os.environ.get("ETAPES") or "1,2,3,4,5").split(","))


def p1(action, corps=None, delai=300):
    req = urllib.request.Request(f"{BASE}/p1/{action}?cellule={CELLULE}", data=json.dumps(corps).encode() if corps is not None else None,
                                 method="POST" if corps is not None else "GET",
                                 headers={"authorization": f"Bearer {JETON}", "content-type": "application/json", "user-agent": "banc-megga-phase3"})
    try:
        with urllib.request.urlopen(req, timeout=delai) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        return {"http": e.code, "erreur": e.read().decode()[:500]}
    except OSError as e:
        return {"http": 0, "erreur": type(e).__name__}


def noter(cle, valeur):
    R[cle] = valeur
    print(cle, json.dumps(valeur, ensure_ascii=False)[:500], flush=True)
    json.dump(R, open(SORTIE, "w"), ensure_ascii=False, indent=1)


def verifier(condition, message):
    if not condition:
        noter("echec", message)
        p1("geler", {"raison": "banc : fin sur échec"})
        raise SystemExit(f"ÉCHEC : {message}")


def attendre(condition, delai=400, pas=3):
    debut = time.time()
    e = {}
    while time.time() - debut < delai:
        e = p1("etat")
        if condition(e):
            return e, round(time.time() - debut, 1)
        time.sleep(pas)
    return e, None


def en_service(e):
    return e.get("sante", {}).get("statut") == 200 and not e.get("base", {}).get("gel")


def restaurer(corps, attendu_ok=True):
    """Une restauration par la vraie route de l'objet ; rend (historique, durée jusqu'au retour au service)."""
    avant = len(p1("base").get("restaurations", []))
    t0 = time.time()
    r = p1("restaurer", corps)
    verifier("cible" in r, f"restauration refusée : {r}")
    b = {}
    for _ in range(300):
        b = p1("base")
        if len(b.get("restaurations", [])) > avant:
            break
        time.sleep(3)
    h = b.get("restaurations", [])[-1] if b.get("restaurations") else None
    verifier(h is not None and h["ok"] is attendu_ok, f"restauration : {h}")
    fini = round(time.time() - t0, 1)
    if not attendu_ok:
        return h, fini, None
    _, s = attendre(en_service, 400)
    verifier(s is not None, "la cellule ne revient pas en service après la restauration")
    return h, fini, round(time.time() - t0, 1)


def image_neuve(e):
    """L'image de la phase 3 se reconnaît à son /sante : l'écart de recopie y est aussi en secondes (ecart_s)."""
    return "ecart_s" in (((e.get("sante") or {}).get("corps") or {}).get("base") or {})


def s_assurer_de_l_image(essais=8):
    """Après un déploiement qui change l'image, la plateforme sert un moment l'ancienne ou la nouvelle, d'un démarrage à
    l'autre (vu le 28.11.2026) : on redémarre en douceur jusqu'à tomber sur la nouvelle. Rend le nombre de redémarrages."""
    for n in range(essais):
        e, s = attendre(en_service, 400)
        verifier(s is not None, "la cellule ne revient pas en service")
        if image_neuve(e):
            return n
        p1("arret", {})
        p1("lancer", {})
    verifier(False, "la plateforme sert encore l'ancienne image")


def recus(personne="patient-banc"):
    return p1("compter", {"personne": personne}).get("recus")


# 0. La cellule sur l'option B, en service (GODEBUG=… : le banc local seulement, sous l'émulation amd64).
if os.environ.get("GODEBUG_BANC"):
    p1("regler", {"godebug": os.environ["GODEBUG_BANC"]})
p1("lancer", {})
e, s = attendre(en_service, 400)
verifier(s is not None, "la cellule ne démarre pas")
noter("0_demarrage", {"attente_s": s, "demarre_ms": e["options"].get("demarre_ms"), "image_neuve": image_neuve(e), "redemarrages_pour_l_image": s_assurer_de_l_image()})

# 1. Une restauration à un instant donné.
if "1" in ETAPES:
    for i in range(3):
        verifier(p1("message", {"texte": f"avant {i}"}).get("statut") == 200, "tour avant l'instant")
    time.sleep(5)
    instant = time.time()
    time.sleep(5)
    for i in range(2):
        verifier(p1("message", {"texte": f"après {i}"}).get("statut") == 200, "tour après l'instant")
    h, fini, retour = restaurer({"quand": time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(instant)) + "Z"})
    n = recus()
    verifier(n == 3, f"instant donné : {n} tours au lieu de 3")
    noter("1_instant_donne", {"restauration": h, "fini_s": fini, "rto_s": retour, "recus": n, "recopie": p1("base")["recopie"]["lignee"]})

# 2. Une restauration depuis un export chiffré.
if "2" in ETAPES:
    R.setdefault("redemarrages_pour_l_image", []).append(s_assurer_de_l_image())
    for i in range(2):
        verifier(p1("message", {"texte": f"export {i}"}).get("statut") == 200, "tour avant l'export")
    t0 = time.time()
    x = p1("exporter", {"genre": "quotidien"})
    verifier(x.get("cle"), f"export : {x}")
    export_s = round(time.time() - t0, 1)
    attendu = recus()
    verifier(p1("message", {"texte": "après l'export"}).get("statut") == 200, "tour après l'export")
    entete = base64.b64decode(p1("entete", {"cle": x["cle"]})["entete"])
    donnees = sauvegarde.ouvrir_enveloppe(sauvegarde.lire_entete(io.BytesIO(entete))[0], sauvegarde._lire_privee(PRIVEE)).hex()
    h, fini, retour = restaurer({"export": x["cle"], "cle_donnees": donnees})
    n = recus()
    verifier(n == attendu, f"export : {n} tours au lieu de {attendu}")
    noter("2_export", {"export": {k: x.get(k) for k in ("octets", "lignes", "duree_s")}, "export_appel_s": export_s, "restauration": h, "fini_s": fini, "rto_s": retour,
                       "recus": n})

# 3. Une panne brutale sous écriture : deux écrivains, puis destroy().
if "3" in ETAPES:
    R.setdefault("redemarrages_pour_l_image", []).append(s_assurer_de_l_image())
    acquittes = []
    arret = threading.Event()


    def ecrire(qui):
        i = 0
        while not arret.is_set():
            r = p1("message", {"texte": f"{qui} {i}", "personne": f"panne-{qui}"}, delai=60)
            if r.get("statut") == 200:
                acquittes.append((qui, i, time.time()))
            i += 1


    fils = [threading.Thread(target=ecrire, args=(q,)) for q in ("a", "b")]
    for f in fils:
        f.start()
    time.sleep(20)
    # L'écart de recopie juste avant la panne (en TXID et en secondes) : ce que la panne peut faire perdre.
    ecart_avant = ((p1("etat").get("sante") or {}).get("corps") or {}).get("base") or {}
    tue = p1("panne")
    arret.set()
    for f in fils:
        f.join(timeout=90)
    t0 = time.time()
    p1("lancer", {})
    _, s = attendre(en_service, 400)
    verifier(s is not None, "la cellule ne revient pas après la panne")
    gardes = {q: recus(f"panne-{q}") for q in ("a", "b")}
    perdus = [a for a in acquittes if a[1] >= gardes[a[0]]]
    perte_s = round(tue["tue"] / 1000 - min((a[2] for a in perdus), default=tue["tue"] / 1000), 2)
    noter("3_panne_brutale", {"acquittes": len(acquittes), "gardes": gardes, "perdus": len(perdus), "perte_s": perte_s, "redemarrage_s": round(time.time() - t0, 1),
                              "ecart_avant": {k: ecart_avant.get(k) for k in ("txid", "txid_recopie", "ecart_txid", "ecart_s")}})

# 4. Une bascule de lignée interrompue : le compte rendu du service perdu, la lignée neuve abandonnée.
if "4" in ETAPES:
    R.setdefault("redemarrages_pour_l_image", []).append(s_assurer_de_l_image())
    avant = recus()
    lignee = p1("base")["recopie"]["lignee"]
    p1("regler", {"perdre_rapport": True})
    instant = time.time() - 2
    h, fini, _ = restaurer({"quand": time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(instant)) + "Z"}, attendu_ok=False)
    b = p1("base")
    verifier(b["recopie"]["lignee"] == lignee and b["gel"], f"bascule interrompue : lignée {b['recopie']['lignee']}, gel {b['gel']}")
    p1("regler", {"perdre_rapport": False})
    p1("degeler", {})
    _, s = attendre(en_service, 400)
    verifier(s is not None and recus() == avant, "la cellule ne repart pas entière sur sa lignée")
    h2, fini2, retour2 = restaurer({"quand": time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(time.time() - 2)) + "Z"})
    noter("4_bascule_interrompue", {"echec": h, "fini_s": fini, "abandonnees": b["recopie"]["abandonnees"], "reprise": h2, "reprise_rto_s": retour2,
                                    "lignee": p1("base")["recopie"]["lignee"]})

# 5. L'effacement d'une personne, confirmé dans la recopie.
if "5" in ETAPES:
    R.setdefault("redemarrages_pour_l_image", []).append(s_assurer_de_l_image())
    verifier(p1("message", {"texte": "bonjour", "personne": "a-effacer"}).get("statut") == 200, "tour de la personne à effacer")
    t0 = time.time()
    r = p1("effacer", {"personne": "api:banc:a-effacer"})
    verifier(r.get("confirme") is True and r.get("lignes", 0) > 0, f"effacement : {r}")
    verifier(recus("a-effacer") == 0, "la personne effacée a encore des messages")
    noter("5_effacement", {"lignes": r["lignes"], "appel_s": round(time.time() - t0, 2), "registre": p1("base")["effacements"]})

# La fin : l'inventaire de la recopie et des exports, puis le gel.
noter("inventaire", {"recopie": p1("inventaire"), "exports": p1("exports"), "sli": p1("base").get("sli")})
p1("geler", {"raison": "banc : fin des exercices de la phase 3"})
noter("fin", time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
