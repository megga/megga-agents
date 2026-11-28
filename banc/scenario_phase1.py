"""Les essais de la phase 1 sur le banc (docs/base-cloudflare/phase-1.md), dans l'ordre, avec leurs mesures.

  python3 banc/scenario_phase1.py <adresse du banc> <fichier du jeton> <résultat.json> [cellule]

Le jeton est lu dans un fichier et jamais affiché. Chaque étape vérifie ce qu'elle doit, mesure ce qu'elle peut, et le
résultat complet part dans le fichier JSON. Aucune donnée réelle : un client fabriqué, un faux Claude.
"""

import json
import sys
import time
import urllib.error
import urllib.request

BASE, JETON, SORTIE = sys.argv[1], open(sys.argv[2]).read().strip(), sys.argv[3]
CELLULE = sys.argv[4] if len(sys.argv) > 4 else f"b1-{int(time.time())}"
R = {"cellule": CELLULE, "debut": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}


def p1(action, corps=None, cellule=CELLULE, delai=300):
    req = urllib.request.Request(f"{BASE}/p1/{action}?cellule={cellule}", data=json.dumps(corps).encode() if corps is not None else None,
                                 method="POST" if corps is not None else "GET", headers={"authorization": f"Bearer {JETON}", "content-type": "application/json", "user-agent": "banc-megga-phase1"})
    try:
        with urllib.request.urlopen(req, timeout=delai) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        return {"http": e.code, "erreur": e.read().decode()[:500]}


def attendre(condition, delai=240, pas=3):
    debut = time.time()
    while time.time() - debut < delai:
        e = p1("etat")
        if condition(e):
            return e, round(time.time() - debut, 1)
        time.sleep(pas)
    return e, None


def noter(cle, valeur):
    R[cle] = valeur
    print(cle, json.dumps(valeur, ensure_ascii=False)[:600], flush=True)
    json.dump(R, open(SORTIE, "w"), ensure_ascii=False, indent=1)


def verifier(condition, message):
    if not condition:
        noter("echec", message)
        raise SystemExit(f"ÉCHEC : {message}")


# 1. Le premier démarrage, à vide : incarnation, bail, restauration (témoin nul), recopie.
p1("lancer", {})
e, s = attendre(lambda e: e.get("sante", {}).get("statut") == 200, 400)
verifier(s is not None, "la cellule ne démarre pas")
noter("1_demarrage", {"attente_s": s, "demarre_ms": e["options"].get("demarre_ms"), "base": e["sante"]["corps"].get("base"), "recopie": e["base"]["recopie"]})

# 2. Des tours écrits par le vrai chemin (entrée par API).
m1 = p1("message", {"texte": "Bonjour, je m'appelle Jeanne."})
verifier(m1.get("corps") == {"reponse": "Reçu 1 message(s) de vous."}, f"premier tour : {m1}")
noter("2_tour", m1)

# 3. L'arrêt doux pendant un tour long : la réponse part, rien n'est perdu.
t = p1("tour-long", {"attente_ms": 8000, "arret_apres_ms": 2500})
verifier(t["reponse"].get("corps") == {"reponse": "Reçu 2 message(s) de vous."}, f"tour long : {t}")
verifier(t["arret"].get("doux") is True, f"arrêt doux : {t['arret']}")
noter("3_arret_doux_tour_long", t)

# 4. Le redémarrage : la restauration vérifiée contre le témoin ; la conversation retrouvée.
p1("lancer", {})
e, s = attendre(lambda e: e.get("sante", {}).get("statut") == 200, 400)
verifier(s is not None, "pas de redémarrage")
temoin = t["temoins"]["1"]
verifier(e["sante"]["corps"]["base"]["txid"] >= temoin, f"TXID restauré sous le témoin : {e}")
m3 = p1("message", {"texte": "Et maintenant ?"})
verifier(m3.get("corps") == {"reponse": "Reçu 3 message(s) de vous."}, f"conversation perdue : {m3}")
noter("4_redemarrage", {"attente_s": s, "demarre_ms": e["options"].get("demarre_ms"), "base": e["sante"]["corps"]["base"], "temoin_avant": temoin, "tour": m3})

# 5. Le gel : webhooks gardés même conteneur allumé, autres routes en 503 ; le dégel rejoue.
g = p1("geler", {"raison": "essai du banc"})
verifier(g["arret"]["doux"] in (True, None) or g["arret"].get("tournait") is False, f"gel : {g}")
w = p1("webhooks", {"n": 3})
verifier(w["statuts"] == [202, 202, 202] and w["gardes"] == 3, f"webhooks pendant le gel : {w}")
api = p1("message", {"texte": "pendant le gel"})
noter("5_gel", {"gel": g, "webhooks": w, "api_pendant_gel": api})
p1("degeler", {})
e, s = attendre(lambda e: e.get("sante", {}).get("statut") == 200 and e.get("webhooks_gardes") == 0, 300)
verifier(s is not None, f"dégel : webhooks non rejoués ({e.get('webhooks_gardes')})")
noter("5_degel", {"attente_s": s, "webhooks_gardes": e["webhooks_gardes"]})

# La conversation compte ses messages : chaque réponse dit combien le modèle en a vu (la mémoire, donc la base).
N = {"vus": 3}


def compte(m):
    t = (m.get("corps") or {}).get("reponse", "")
    return int(t.split()[1]) if t.startswith("Reçu ") else None


def tour_suivant(texte, gardes_possibles=0, perdus_possibles=0):
    """Un tour ; il voit tous les messages gardés. Aux seuls endroits où un titulaire est remplacé pendant qu'il sert,
    un tour répondu peut avoir été gardé (`gardes_possibles`) ou perdu (`perdus_possibles`) selon le moment, dans le
    RPO (R19). Jamais un trou au-delà. Rend sa réponse."""
    m = p1("message", {"texte": texte})
    c = compte(m)
    bas, haut = N["vus"] + 1 - perdus_possibles, N["vus"] + 1 + gardes_possibles
    verifier(c is not None and bas <= c <= haut, f"continuité : de {bas} à {haut} attendus, {m}")
    N["vus"] = c
    return m


# 6. Une écriture en cours pendant un changement de bail : l'objet attend sa fin, la lignée ne change pas. Le tour de
# l'essai répond depuis l'ancien titulaire : son écriture arrive après le changement de bail et est refusée (R19).
b = p1("bail-ecriture", {"retenir_ms": 6000})
verifier(b["ecritures_en_cours"] >= 1 and b["lignee_neuve"] is False, f"bail pendant une écriture : {b}")
verifier(compte(b["tour"]) == N["vus"] + 1, f"tour de l'essai 6 : {b['tour']}")
e, s = attendre(lambda e: e["options"].get("perime_arrete_ms") is not None, 120)
noter("6_bail_pendant_ecriture", {**b, "perime_arrete_ms": e["options"].get("perime_arrete_ms")})

# 7. Au-delà du délai d'attente : lignée neuve, alerte ; puis le successeur restaure depuis la source.
p1("lancer", {})
e, s = attendre(lambda e: e.get("sante", {}).get("statut") == 200, 400)
p1("regler", {"perime_arrete_ms": None})
b2 = p1("bail-ecriture", {"retenir_ms": 9000, "attente_ms": 2000})
verifier(b2["lignee_neuve"] is True and b2["source"] is not None, f"attente expirée : {b2}")
# Le tour de l'essai 6 a pu être gardé ou perdu ; celui de l'essai 7 voit l'un ou l'autre état, jamais un trou.
c7 = compte(b2["tour"])
verifier(c7 in (N["vus"] + 1, N["vus"] + 2), f"tour de l'essai 7 : {b2['tour']}")
N["vus"] = c7 - 1
e, s = attendre(lambda e: e["options"].get("perime_arrete_ms") is not None, 120)
p1("lancer", {})
e, s = attendre(lambda e: e.get("sante", {}).get("statut") == 200, 400)
verifier(s is not None, "le successeur ne restaure pas depuis la source")
# Les tours répondus par un titulaire périmé (essais 6 et 7) ne sont pas dans la base restaurée : c'est voulu (R19).
m4 = tour_suivant("Après la lignée neuve ?", gardes_possibles=1)
noter("7_lignee_neuve", {"bail": b2, "redemarrage_s": s, "recopie": e["base"]["recopie"], "tour": m4, "alertes": e["alertes"][-2:]})

# 8. Un conteneur périmé : un successeur prend le bail ; l'ancien s'arrête de lui-même.
p1("regler", {"perime_arrete_ms": None})
su = p1("successeur", {})
e, s = attendre(lambda e: e["options"].get("perime_arrete_ms") is not None, 150)
verifier(e["options"].get("perime_arrete_ms") is not None, "le conteneur périmé sert encore")
noter("8_conteneur_perime", {**su, "perime_arrete_ms": e["options"]["perime_arrete_ms"]})

# 9. Les refus : recopie tronquée (témoin au-dessus), recopie vide (lignée vide au témoin non nul), réserve muette.
p1("arret", {})
avant = p1("forcer", {"temoin": 10_000})
r1 = p1("refus", {})
verifier(r1["refus"] and "en retard" in (r1["raison"] or "") and not r1["conteneur"], f"recopie tronquée : {r1}")
p1("forcer", {"retablir": avant["avant"]})
avant = p1("forcer", {"lignee_vide": True})
r2 = p1("refus", {})
verifier(r2["refus"] and "rien n'a été restauré" in (r2["raison"] or "") and not r2["conteneur"], f"recopie vide : {r2}")
p1("forcer", {"retablir": avant["avant"]})
p1("regler", {"muette": True})
r3 = p1("refus", {})
verifier(r3["refus"] and "muette" in (r3["raison"] or "") and not r3["conteneur"], f"réserve muette : {r3}")
p1("regler", {"muette": False})
noter("9_refus", {"tronquee": r1, "vide": r2, "muette": r3})
p1("lancer", {})
e, s = attendre(lambda e: e.get("sante", {}).get("statut") == 200, 400)
verifier(s is not None, "la cellule ne repart pas après les refus")
# Le successeur de l'essai 8 a pris le bail juste après le tour précédent : celui-ci a pu ne pas être recopié.
m5 = tour_suivant("Tout est revenu ?", perdus_possibles=1)
noter("9_retour", {"attente_s": s, "tour": m5, "base": e["sante"]["corps"]["base"]})
p1("arret", {})

# 10. La capture des opérations à travers l'interception, l'inventaire de la recopie, les alertes.
noter("10_capture", p1("capture"))
noter("10_inventaire", p1("inventaire"))
noter("10_alertes", p1("etat")["alertes"])
R["fin"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
json.dump(R, open(SORTIE, "w"), ensure_ascii=False, indent=1)
print("Scénario réussi.")
