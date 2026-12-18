"""Le sommeil d'un client sur le banc (PR 382, porte/src/agent.js, endormir) : l'arrêt réel par SIGTERM, puis le réveil.

  python3 banc/scenario_sommeil.py <adresse du banc> <fichier du jeton> <résultat.json> [cellule]

Les étapes, chacune vérifiée et chronométrée :

  1. lancer une cellule sur l'option B, attendre la santé du conteneur ;
  2. trois tours par l'API (des messages notés dans la base) ;
  3. le sommeil : la dernière conversation reculée de 16 minutes, l'alarme tout de suite (commande alarme) ; attendu :
     le conteneur arrêté, l'arrêt doux (doux: true, raison « sommeil »), aucune alerte « arret », l'alarme suivante dans
     environ 15 minutes. Sur une cellule neuve, l'export du jour est dû : il réveille le conteneur aussitôt après l'arrêt,
     et l'alarme suivante (4 minutes) le rendort ; l'attente va jusqu'à 5 minutes ;
  4. une alarme de plus, sans reculer : la cellule reste endormie, le conteneur n'est pas relancé ;
  5. un webhook pendant le sommeil : gardé (202), puis l'alarme le rejoue en réveillant le conteneur ;
  6. un tour par l'API après le sommeil : servi, et la conversation d'avant le sommeil retrouvée (restaurée de la recopie).

Réussite : chaque étape tenue, aucun destroy() de dernier recours, aucune alerte en cours à la fin, les trois tours d'avant
le sommeil présents au réveil. Le jeton est lu dans un fichier, jamais affiché. Aucune donnée réelle : un client fabriqué,
un faux Claude. À la fin, la cellule est gelée : son alarme ne relance plus de conteneur.
"""

import json
import sys
import time
import urllib.error
import urllib.request

BASE, JETON, SORTIE = sys.argv[1], open(sys.argv[2]).read().strip(), sys.argv[3]
CELLULE = sys.argv[4] if len(sys.argv) > 4 else f"som-{int(time.time())}"
R = {"cellule": CELLULE, "debut": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "etapes": {}}
PERSONNE = "patient-sommeil"
# Les erreurs HTTP du banc, gardées tout du long et écrites dans le résultat : une étape ne note que ce qu'elle lit
# (« statut », « ms »), donc une réponse en erreur y devient un « null » sans code ni corps, et la panne n'est plus
# explicable après coup. Elles ne décident pas du verdict : une erreur dans une étape la fait déjà tomber, et une
# erreur pendant une attente (où le banc est interrogé en boucle) ne doit pas condamner un passage dont tout tient.
# Seules les erreurs HTTP entrent ici ; un banc injoignable, un délai dépassé ou un corps illisible ne sont pas
# rattrapés par p1() et deviennent l'étape « erreur », donc une liste vide ne veut pas dire un passage sans panne.
# Bornée : une attente interroge le banc toutes les secondes, et un banc en panne remplirait sinon le résultat de
# centaines de copies de la même erreur. Au-delà, les suivantes sont seulement comptées.
ERREURS_MAX = 50
ERREURS = []
ERREURS_EN_TROP = 0


def p1(action, corps=None, delai=300):
    req = urllib.request.Request(f"{BASE}/p1/{action}?cellule={CELLULE}", data=json.dumps(corps).encode() if corps is not None else None,
                                 method="POST" if corps is not None else "GET",
                                 headers={"authorization": f"Bearer {JETON}", "content-type": "application/json", "user-agent": "banc-megga-sommeil"})
    try:
        with urllib.request.urlopen(req, timeout=delai) as r:
            return json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        corps_erreur = e.read().decode(errors="replace")[:300]
        global ERREURS_EN_TROP
        if len(ERREURS) < ERREURS_MAX:
            ERREURS.append({"quand": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "action": action,
                            "code": e.code, "corps": corps_erreur})
        else:
            ERREURS_EN_TROP += 1
        print(f"erreur HTTP sur {action} : {e.code} {corps_erreur[:120]}", flush=True)
        return {"statut_http": e.code, "corps": corps_erreur}


def attendre(condition, limite_s, pas_s=2):
    debut = time.time()
    while time.time() - debut < limite_s:
        e = p1("etat")
        if condition(e):
            return e, round(time.time() - debut, 1)
        time.sleep(pas_s)
    return p1("etat"), None


def tourne(e):
    return bool((e.get("base") or {}).get("conteneur"))


def noter(nom, tenu, **details):
    R["etapes"][nom] = {"tenu": bool(tenu), **details}
    print(f"{nom} : {'tenu' if tenu else 'NON TENU'} {json.dumps(details, ensure_ascii=False)[:400]}", flush=True)


def fin():
    p1("geler", {"raison": "fin du scénario du sommeil"})
    R["fin"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    R["erreurs_http"] = ERREURS
    R["erreurs_http_en_trop"] = ERREURS_EN_TROP
    R["reussi"] = bool(R["etapes"]) and all(x["tenu"] for x in R["etapes"].values())
    with open(SORTIE, "w") as f:
        json.dump(R, f, ensure_ascii=False, indent=2)
    print("réussi" if R["reussi"] else "échec", flush=True)


def alertes_de(e):
    return [x.get("quoi") for x in (e.get("base") or {}).get("alertes", [])]


def alarmer(reculer_ms=0):
    """La commande alarme du banc ; levée si elle manque (un banc d'avant cette commande), au lieu d'attendre pour rien."""
    a = p1("alarme", {"reculer_ms": reculer_ms} if reculer_ms else {})
    if not isinstance(a, dict) or "activite_le" not in a:
        raise RuntimeError(f"commande alarme refusée : {str(a)[:200]}")
    return a


# Endormi pour de bon : le conteneur arrêté par le sommeil, et l'alarme suivante posée à plus de 10 minutes (pendant le
# passage de l'alarme, elle n'est pas encore posée ; quand l'export a rallumé le conteneur, elle est à 4 minutes).
def endormi(e):
    z = e.get("sommeil") or {}
    return not tourne(e) and (z.get("dernier_arret") or {}).get("raison") == "sommeil" and (z.get("alarme") or 0) > time.time() * 1000 + 600_000


def scenario():
    # 1. Lancer
    p1("lancer", {})
    e, s = attendre(lambda e: (e.get("sante") or {}).get("statut") == 200, 600, 3)
    noter("1_lancer", s is not None, secondes=s, demarre_ms=(e.get("options") or {}).get("demarre_ms"))
    if s is None:
        return

    # 2. Trois tours
    tours = [p1("message", {"texte": f"Tour {i} avant le sommeil", "personne": PERSONNE}) for i in (1, 2, 3)]
    noter("2_tours", all(x.get("statut") == 200 for x in tours), statuts=[x.get("statut") for x in tours], ms=[x.get("ms") for x in tours])
    compte_avant = p1("compter", {"personne": PERSONNE})

    # 3. Le sommeil. Un arrêt doux peut durer jusqu'à 180 s (VIDER_MS puis ARRET_DOUX_MS), deux fois si l'export du jour
    # a rallumé le conteneur : jusqu'à 8 minutes d'attente.
    alarmer(16 * 60_000)
    e, s = attendre(endormi, 480, 1)
    z = e.get("sommeil") or {}
    arret, alarme = z.get("dernier_arret") or {}, z.get("alarme")
    noter("3_sommeil", s is not None and arret.get("doux") is True and not alertes_de(e),
          secondes=s, arret=arret, alertes=alertes_de(e), activite_le=z.get("activite_le"),
          alarme_dans_s=round((alarme - time.time() * 1000) / 1000) if alarme else None)

    # 4. Une alarme de plus, sans reculer : elle passe (et repose l'alarme à 15 minutes), rien ne se relance, la dernière
    # conversation et le dernier arrêt restent ceux de l'étape 3.
    alarmer()
    time.sleep(20)
    e4 = p1("etat")
    z4 = e4.get("sommeil") or {}
    noter("4_reste_endormi", not tourne(e4) and (z4.get("alarme") or 0) > time.time() * 1000 + 600_000
          and z4.get("activite_le") == z.get("activite_le") and (z4.get("dernier_arret") or {}).get("quand") == arret.get("quand"),
          conteneur=tourne(e4), alarme=z4.get("alarme"))

    # 5. Un webhook pendant le sommeil : gardé (202) ; la porte pose elle-même l'alarme tout de suite (garderWebhook), qui
    # réveille le conteneur et le rejoue. Aucune commande alarme ici : c'est ce que l'étape prouve.
    w = p1("webhook", {})
    gardes = p1("etat").get("webhooks_gardes")
    e, s = attendre(lambda e: tourne(e) and not e.get("webhooks_gardes"), 600, 3)
    noter("5_webhook", (not w.get("perdu")) and 202 in (w.get("statuts") or []) and s is not None and not alertes_de(e),
          statuts=w.get("statuts"), gardes_avant=gardes, reveil_et_rejeu_s=s, alertes=alertes_de(e))

    # 6. Un tour après le sommeil : la conversation d'avant retrouvée (le disque d'un conteneur est neuf à chaque
    # démarrage : sous l'option B, la base vient de la recopie ; l'amorce du démarrage est notée).
    m = p1("message", {"texte": "Tour après le sommeil", "personne": PERSONNE})
    compte_apres = p1("compter", {"personne": PERSONNE})
    e = p1("etat")
    avant_textes = set(compte_avant.get("textes") or [])
    noter("6_reveil", m.get("statut") == 200 and not alertes_de(e) and len(avant_textes) >= 3 and avant_textes <= set(compte_apres.get("textes") or []),
          statut=m.get("statut"), ms=m.get("ms"), compte_avant=compte_avant, compte_apres=compte_apres, alertes=alertes_de(e),
          amorce=(e.get("base") or {}).get("amorce"))


try:
    scenario()
except Exception as x:  # un banc injoignable ou une commande absente : le résultat est écrit, la cellule gelée
    noter("erreur", False, erreur=str(x)[:300])
finally:
    fin()
sys.exit(0 if R["reussi"] else 1)
