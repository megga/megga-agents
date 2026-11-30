"""R45 sur le banc (docs/base-cloudflare/phase-4.md, 5.12 et 5.13) : ce que fait la plateforme à une cellule de l'option B
quand on déploie une nouvelle image pendant qu'elle écrit.

    .venv/bin/python -I banc/scenario_r45.py <banc> <fichier du jeton> <cellule> <sortie.json> <durée max en s> [arrêt doux après s]

Un tour court environ toutes les 1,4 s (une pause de 1,2 s, plus le relevé), chacun d'une personne parmi soixante (sous
les limites de la clé du banc et par personne), pendant que l'opérateur déploie le banc avec une image changée (wrangler
deploy). L'état de la cellule est relevé à chaque tour : la santé du noyau (le statut, la révision, l'écart de recopie) et
l'heure de son dernier démarrage. Le scénario note chaque coupure (la santé muette, puis revenue), avec les statuts vus ;
un relevé que le banc lui-même n'a pas servi (une erreur de réseau, 401 ou 404) n'en est pas une, mais un 500 rendu par
l'objet de la cellule, ou un délai dépassé, en est une. Avec « arrêt doux après », il demande à cet instant l'arrêt doux
de la porte : la coupure d'un redémarrage voulu, comptée depuis la fin de l'arrêt doux. Il s'arrête à la durée maximale,
ou 90 s après la fin d'une coupure d'au moins deux relevés et 6 s (un accroc, ou un seul relevé en délai dépassé, ne
l'arrête pas). Quoi qu'il arrive en route, la cellule est gelée et la sortie écrite.

À la fin, chaque personne relit ses messages dans la base : chaque tour acquitté doit y être, une seule fois, tour par
tour (le texte porte l'étiquette du passage et le numéro du tour). Un banc qui ne rend pas encore les textes (compter,
avant la PR 269) ne permet qu'un compte par personne, depuis les comptes du début : un tour acquitté perdu et un tour en
échec écrit, pour la même personne, s'y annulent (« compte » le dit).

Rien ne sort qu'on ne puisse publier : des étapes, des durées, des comptes, des numéros de tours, des statuts. Le jeton ne
part que vers un Worker nommé megga-agents-banc, en https, sur workers.dev.
"""

from __future__ import annotations

import http.client
import json
import secrets
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

PERSONNES = 60
LIMITE_COMPTER = 200  # compter lit au plus 200 messages par personne (banc/src/phase1.js)
COUPURE_MIN_S = 6.0  # une coupure qui compte : au moins deux relevés muets et cette durée


def compte(c: list, fin: float) -> bool:
    """Une coupure qui compte : deux relevés muets au moins (un seul délai dépassé dure déjà 8 s) et COUPURE_MIN_S."""
    return c[2] >= 2 and (c[1] or fin) - c[0] >= COUPURE_MIN_S


def adresse_du_banc(url: str) -> str:
    """Le jeton du banc ne part que vers un Worker nommé megga-agents-banc, en https, sur workers.dev : jamais vers la
    production. Un Worker de ce nom sur un autre compte passerait : l'adresse vient de l'opérateur."""
    u = urllib.parse.urlsplit(url)
    hote = u.hostname or ""
    if u.scheme != "https" or not hote.startswith("megga-agents-banc.") or not hote.endswith(".workers.dev") or u.path.strip("/"):
        raise SystemExit("adresse refusée : seulement https://megga-agents-banc.<sous-domaine>.workers.dev")
    return f"https://{hote}"


class Banc:
    def __init__(self, url: str, jeton: str):
        self.url, self.jeton = adresse_du_banc(url), jeton

    def appel(self, cellule: str, action: str, corps: dict | None = None, delai: float = 200.0) -> dict:
        donnees = json.dumps(corps).encode() if corps is not None else None
        req = urllib.request.Request(f"{self.url}/p1/{action}?cellule={urllib.parse.quote(cellule)}", data=donnees,
                                     method="POST" if corps is not None else "GET",
                                     headers={"authorization": f"Bearer {self.jeton}", "content-type": "application/json", "user-agent": "banc-megga-r45"})
        try:
            with urllib.request.urlopen(req, timeout=delai) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            try:
                corps = e.read(300).decode(errors="replace")
            except (OSError, http.client.HTTPException):
                corps = ""
            return {"statut": e.code, "erreur": corps}
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            return {"statut": 0, "erreur": type(e).__name__}
        except (ValueError, http.client.HTTPException) as e:
            # Une réponse tronquée ou qui n'est pas du JSON : un appel raté, jamais l'arrêt du scénario.
            return {"statut": 0, "erreur": type(e).__name__}

    def lancer(self, cellule: str, attente: float = 240.0) -> dict:
        t0 = time.monotonic()
        self.appel(cellule, "lancer", {})
        while time.monotonic() - t0 < attente:
            o = (self.appel(cellule, "etat").get("options") or {})
            if o.get("demarre_ms") is not None:
                return {"demarre_ms": o["demarre_ms"], "erreur": o.get("erreur"), "attente_s": round(time.monotonic() - t0, 1)}
            time.sleep(2)
        return {"demarre_ms": None, "attente_s": round(time.monotonic() - t0, 1)}

    def compter(self, cellule: str, p: int) -> dict:
        """Les messages reçus d'une personne : leur nombre, et leurs textes si le banc les rend. None si illisible."""
        c = self.appel(cellule, "compter", {"personne": f"patient-r45-{p}"}, delai=60)
        if c.get("statut") not in (200, None) or not isinstance(c.get("recus"), int) or (c.get("total") or 0) >= LIMITE_COMPTER:
            return {"recus": None, "textes": None}
        return {"recus": c["recus"], "textes": c.get("textes") if isinstance(c.get("textes"), list) else None}


def releve(b: Banc, cellule: str) -> dict:
    """La santé de la cellule. « banc » : le banc lui-même n'a pas répondu (une erreur de réseau, 401 ou 404) ; un autre
    relevé raté (un 500 de l'objet de la cellule, un délai dépassé) garde son statut et compte comme une coupure."""
    debut = time.time()
    e = b.appel(cellule, "etat", delai=8)
    if "sante" in e:
        sante, banc = e.get("sante") or {}, False
        statut = sante.get("statut")
    else:
        sante, statut = {}, e.get("statut")
        banc = e.get("erreur") == "URLError" or statut in (401, 404)
    corps = sante.get("corps") or {}
    base = corps.get("base") or {}
    return {"debut": debut, "banc": banc, "statut": statut, "revision": corps.get("revision"),
            "demarre_ms": (e.get("options") or {}).get("demarre_ms"), "ecart_s": base.get("ecart_s"), "txid": base.get("txid"),
            "txid_recopie": base.get("txid_recopie")}


def principal(argv: list[str]) -> dict:
    url, fichier, cellule, sortie, duree = argv[1], argv[2], argv[3], argv[4], float(argv[5])
    doux_apres = float(argv[6]) if len(argv) > 6 else None
    b = Banc(url, Path(fichier).read_text().strip())
    r: dict = {"cellule": cellule, "duree_max_s": duree, "arret_doux_apres_s": doux_apres}
    # Quoi qu'il arrive en route, la cellule est gelée et la sortie écrite (l'erreur y est nommée, sans son texte).
    try:
        mesurer(b, cellule, r, duree, doux_apres)
    except BaseException as e:
        r["erreur"] = type(e).__name__
        raise
    finally:
        try:
            r["gel_final"] = bool(b.appel(cellule, "geler", {"raison": "R45, fin"}).get("gel"))
        finally:
            Path(sortie).write_text(json.dumps(r, ensure_ascii=False, indent=1))
    return r


def mesurer(b: Banc, cellule: str, r: dict, duree: float, doux_apres: float | None) -> None:
    etiquette = secrets.token_hex(3)
    b.appel(cellule, "regler", {"attente_claude_ms": 0, "tuer_litestream_s": 0})
    r["demarrage"] = b.lancer(cellule)
    # Les comptes du début : une cellule déjà servie n'est jamais prise pour une perte ou un surplus.
    avant = {p: b.compter(cellule, p)["recus"] for p in range(PERSONNES)}
    r["deja_la"] = sum(v for v in avant.values() if isinstance(v, int))
    t0 = time.time()
    r["debut"] = time.strftime("%H:%M:%S", time.gmtime(t0))
    tours: list[dict] = []
    etats: list[list] = []
    verrou = threading.Lock()

    def tour(n: int) -> None:
        debut = time.time()
        m = b.appel(cellule, "message", {"texte": f"r45 {etiquette} {n}", "personne": f"patient-r45-{n % PERSONNES}"}, delai=120)
        with verrou:
            tours.append({"n": n, "personne": n % PERSONNES, "debut": debut, "fin": time.time(), "statut": m.get("statut")})

    # Les coupures : [début (le départ du premier relevé muet), fin (le premier relevé revenu), relevés muets, statuts vus].
    fils, n, coupures, doux_fait = [], 0, [], None
    while time.time() - t0 < duree:
        f = threading.Thread(target=tour, args=(n,), daemon=True)
        f.start()
        fils.append(f)
        n += 1
        if doux_apres is not None and doux_fait is None and time.time() - t0 >= doux_apres:
            t = time.time()
            a = b.appel(cellule, "arret", {}, delai=200)
            doux_fait = {"a_s": round(t - t0, 1), "duree_s": round(time.time() - t, 1), "fin": time.time(),
                         "reponse": {k: a.get(k) for k in ("tournait", "doux", "vide_ms", "arret_ms", "statut")}}
        x = releve(b, cellule)
        etats.append([round(x["debut"] - t0, 1), x])
        if not x["banc"]:
            ouverte = coupures and coupures[-1][1] is None
            if x["statut"] != 200:
                if ouverte:
                    coupures[-1][2] += 1
                    coupures[-1][3].add(x["statut"])
                else:
                    coupures.append([x["debut"], None, 1, {x["statut"]}])
            elif ouverte:
                coupures[-1][1] = time.time()
        finies = [c for c in coupures if c[1] is not None and compte(c, c[1])]
        if finies and time.time() - finies[0][1] > 90:
            break
        time.sleep(1.2)  # un tour toutes les 1,4 s environ : sous la limite de la clé du banc (60 par minute)
    # La fin de la mesure : avant d'attendre les tours en vol, qui ne comptent pas dans la durée d'une coupure ouverte.
    fin_boucle = time.time()
    for f in fils:
        f.join(130)
    r["fin"] = time.strftime("%H:%M:%S", time.gmtime())
    fin_doux = doux_fait.pop("fin") if doux_fait else None
    r["arret_doux"] = doux_fait
    maintenant = fin_boucle
    r["coupures"] = [{"debut_s": round(c[0] - t0, 1), "fin_s": round(c[1] - t0, 1) if c[1] else None, "duree_s": round((c[1] or maintenant) - c[0], 1),
                      "releves_muets": c[2], "statuts": sorted(c[3], key=str)} for c in coupures]
    r["releves_du_banc_rates"] = sum(1 for _, x in etats if x["banc"])
    longue = next((c for c in coupures if compte(c, maintenant)), coupures[0] if coupures else None)
    r["coupure"] = {"debut_s": round(longue[0] - t0, 1) if longue else None, "fin_s": round(longue[1] - t0, 1) if longue and longue[1] else None}
    if fin_doux:
        # La coupure de l'arrêt doux, sans seuil : la première qui finit après lui, déjà ouverte à sa fin ou commencée dans
        # les 15 s qui suivent ; jamais une coupure finie avant, ni une plus tardive sans lien. null : aucune.
        apres = next((c for c in coupures if c[1] and c[1] >= fin_doux and c[0] <= fin_doux + 15), None)
        r["arret_doux"]["coupure_depuis_fin_s"] = round(apres[1] - fin_doux, 1) if apres else None
    acquittes = [t for t in tours if t["statut"] == 200]
    r["tours"] = {"envoyes": len(tours), "acquittes": len(acquittes),
                  "statuts": {s: sum(1 for t in tours if t["statut"] == s) for s in sorted({t["statut"] for t in tours}, key=str)}}
    # Les changements d'état : la révision servie, le statut de santé, l'heure du démarrage (une ligne par changement).
    changements, prec = [], None
    for t, x in etats:
        cle = (x["banc"], x["statut"], x["revision"], x["demarre_ms"])
        if cle != prec:
            changements.append([t, {k: v for k, v in x.items() if k != "debut"}])
            prec = cle
    r["changements"] = changements
    # Les comptes, tour par tour si le banc rend les textes ; sinon par personne, depuis les comptes du début.
    lus = {p: b.compter(cellule, p) for p in range(PERSONNES)}
    illisibles = [p for p in range(PERSONNES) if lus[p]["recus"] is None]
    par_tour = all(lus[p]["textes"] is not None for p in range(PERSONNES) if p not in illisibles)
    if not par_tour:
        illisibles = [p for p in range(PERSONNES) if p in illisibles or avant[p] is None]
    r["comptes_illisibles"] = illisibles
    if len(illisibles) == PERSONNES:
        r["compte"] = "impossible"
    elif par_tour:
        r["compte"] = "tour par tour"
        ecrits = Counter(int(t.split()[2]) for p in range(PERSONNES) if p not in illisibles for t in lus[p]["textes"]
                         if len(t.split()) == 3 and t.split()[:2] == ["r45", etiquette] and t.split()[2].isdigit())
        lisibles = [t for t in tours if t["personne"] not in illisibles]
        r["acquittes_perdus"] = sorted(t["n"] for t in lisibles if t["statut"] == 200 and t["n"] not in ecrits)
        r["ecrits_sans_acquittement"] = sorted(t["n"] for t in lisibles if t["statut"] != 200 and t["n"] in ecrits)
        r["ecrits_en_double"] = sorted(n for n, k in ecrits.items() if k > 1)
    else:
        r["compte"] = "par personne (des pertes et des surplus d'une même personne s'annulent)"
        vus = {p: lus[p]["recus"] - avant[p] for p in range(PERSONNES) if p not in illisibles}
        attendus = {p: sum(1 for t in acquittes if t["personne"] == p) for p in vus}
        r["acquittes_perdus"] = sum(max(0, attendus[p] - vus[p]) for p in vus)
        r["en_trop"] = sum(max(0, vus[p] - attendus[p]) for p in vus)
    # Autour de la coupure : les tours (départ et fin en secondes depuis le début de la coupure), pour juger une perte.
    if longue:
        r["tours_autour"] = [[t["n"], round(t["debut"] - longue[0], 2), round(t["fin"] - longue[0], 2), t["statut"]]
                             for t in sorted(tours, key=lambda t: t["n"]) if -15 < t["debut"] - longue[0] < 60]
    e = b.appel(cellule, "etat")
    r["alertes"] = [{"quoi": a.get("quoi"), "message": str(a.get("message"))[:160]} for a in (e.get("alertes") or [])][-8:]


if __name__ == "__main__":
    resultat = principal(sys.argv)
    print(json.dumps({k: resultat.get(k) for k in ("debut", "fin", "demarrage", "deja_la", "arret_doux", "coupure", "coupures", "tours", "compte",
                                                   "acquittes_perdus", "ecrits_sans_acquittement", "ecrits_en_double", "en_trop",
                                                   "comptes_illisibles", "alertes", "gel_final")},
                     ensure_ascii=False))
