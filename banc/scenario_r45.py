"""R45 sur le banc (docs/base-cloudflare/phase-4.md, 5.12 et 5.13) : ce que fait la plateforme à une cellule de l'option B
quand on déploie une nouvelle image pendant qu'elle écrit.

    .venv/bin/python -I banc/scenario_r45.py <banc> <fichier du jeton> <cellule> <sortie.json> <durée max en s> [arrêt doux après s]

Un tour court toutes les 1,2 s, chacun d'une personne parmi soixante (sous les limites de la clé du banc et par personne),
pendant que l'opérateur déploie le banc avec une image changée (wrangler deploy). L'état de la cellule est relevé chaque
seconde : la santé du noyau (le statut, la révision, l'écart de recopie) et l'heure de son dernier démarrage. Le scénario
note chaque coupure (la santé muette, puis revenue). Avec « arrêt doux après », il demande à cet instant l'arrêt doux de la
porte (la politique durable_object : c'est la porte qui fait prendre la nouvelle image). Il s'arrête à la durée maximale, ou
90 s après la fin d'une coupure. À la fin, chaque personne compte ses messages dans la base : chaque tour acquitté doit y
être.

Rien ne sort qu'on ne puisse publier : des étapes, des durées, des comptes, des statuts.
"""

from __future__ import annotations

import json
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

PERSONNES = 60


class Banc:
    def __init__(self, url: str, jeton: str):
        self.url, self.jeton = url.rstrip("/"), jeton

    def appel(self, cellule: str, action: str, corps: dict | None = None, delai: float = 200.0) -> dict:
        donnees = json.dumps(corps).encode() if corps is not None else None
        req = urllib.request.Request(f"{self.url}/p1/{action}?cellule={cellule}", data=donnees, method="POST" if corps is not None else "GET",
                                     headers={"authorization": f"Bearer {self.jeton}", "content-type": "application/json", "user-agent": "banc-megga-r45"})
        try:
            with urllib.request.urlopen(req, timeout=delai) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            return {"statut": e.code, "erreur": e.read(300).decode(errors="replace")}
        except (urllib.error.URLError, TimeoutError, OSError) as e:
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


def releve(b: Banc, cellule: str) -> dict:
    e = b.appel(cellule, "etat", delai=8)
    sante = e.get("sante") or {}
    corps = sante.get("corps") or {}
    base = corps.get("base") or {}
    return {"statut": sante.get("statut"), "revision": corps.get("revision"), "demarre_ms": (e.get("options") or {}).get("demarre_ms"),
            "ecart_s": base.get("ecart_s"), "txid": base.get("txid"), "txid_recopie": base.get("txid_recopie")}


def principal(argv: list[str]) -> dict:
    url, fichier, cellule, sortie, duree = argv[1], argv[2], argv[3], argv[4], float(argv[5])
    doux_apres = float(argv[6]) if len(argv) > 6 else None
    b = Banc(url, Path(fichier).read_text().strip())
    r: dict = {"cellule": cellule, "duree_max_s": duree, "arret_doux_apres_s": doux_apres}
    b.appel(cellule, "regler", {"attente_claude_ms": 0, "tuer_litestream_s": 0})
    r["demarrage"] = b.lancer(cellule)
    t0 = time.time()
    r["debut"] = time.strftime("%H:%M:%S", time.gmtime(t0))
    tours: list[dict] = []
    etats: list[list] = []
    verrou = threading.Lock()

    def tour(n: int) -> None:
        debut = time.time()
        m = b.appel(cellule, "message", {"texte": f"r45 {n}", "personne": f"patient-r45-{n % PERSONNES}"}, delai=120)
        with verrou:
            tours.append({"n": n, "personne": n % PERSONNES, "debut": debut, "fin": time.time(), "statut": m.get("statut")})

    fils, n, coupure, fin_coupure, doux_fait = [], 0, None, None, None
    prochain_etat = time.time()
    while time.time() - t0 < duree:
        f = threading.Thread(target=tour, args=(n,), daemon=True)
        f.start()
        fils.append(f)
        n += 1
        if doux_apres is not None and doux_fait is None and time.time() - t0 >= doux_apres:
            t = time.time()
            a = b.appel(cellule, "arret", {}, delai=200)
            doux_fait = {"a_s": round(t - t0, 1), "duree_s": round(time.time() - t, 1), "reponse": {k: a.get(k) for k in ("tournait", "doux", "vide_ms", "arret_ms", "statut")}}
        if time.time() >= prochain_etat:
            x = releve(b, cellule)
            etats.append([round(time.time() - t0, 1), x])
            prochain_etat = time.time() + 1.0
            if x["statut"] != 200 and coupure is None:
                coupure = time.time()
            if x["statut"] == 200 and coupure is not None and fin_coupure is None:
                fin_coupure = time.time()
            if fin_coupure and time.time() - fin_coupure > 90:
                break
        time.sleep(1.2)  # 50 tours par minute : sous la limite de la clé du banc (60 par minute)
    for f in fils:
        f.join(130)
    r["fin"] = time.strftime("%H:%M:%S", time.gmtime())
    r["arret_doux"] = doux_fait
    r["coupure"] = {"debut_s": round(coupure - t0, 1) if coupure else None, "fin_s": round(fin_coupure - t0, 1) if fin_coupure else None}
    acquittes = [t for t in tours if t["statut"] == 200]
    r["tours"] = {"envoyes": len(tours), "acquittes": len(acquittes),
                  "statuts": {s: sum(1 for t in tours if t["statut"] == s) for s in sorted({t["statut"] for t in tours}, key=str)}}
    # Les changements d'état : la révision servie, le statut de santé, l'heure du démarrage (une ligne par changement).
    changements, avant = [], None
    for t, x in etats:
        cle = (x["statut"], x["revision"], x["demarre_ms"])
        if cle != avant:
            changements.append([t, x])
            avant = cle
    r["changements"] = changements
    # Les comptes : chaque personne, ses messages reçus dans la base, contre ses tours acquittés.
    vus, attendus = {}, {}
    for p in range(PERSONNES):
        c = b.appel(cellule, "compter", {"personne": f"patient-r45-{p}"}, delai=60)
        vus[p] = c.get("recus") if c.get("statut") in (200, None) else None
        attendus[p] = sum(1 for t in acquittes if t["personne"] == p)
    r["acquittes_perdus"] = sum(max(0, attendus[p] - vus[p]) for p in range(PERSONNES)) if all(isinstance(v, int) for v in vus.values()) else None
    r["comptes_illisibles"] = [p for p in range(PERSONNES) if not isinstance(vus[p], int)]
    r["en_trop"] = sum(max(0, vus[p] - attendus[p]) for p in range(PERSONNES) if isinstance(vus[p], int))
    # Autour de la coupure : les tours (départ et fin en secondes depuis le début de la coupure), pour juger une perte.
    if coupure:
        r["tours_autour"] = [[t["n"], round(t["debut"] - coupure, 2), round(t["fin"] - coupure, 2), t["statut"]]
                             for t in sorted(tours, key=lambda t: t["n"]) if -15 < t["debut"] - coupure < 60]
    e = b.appel(cellule, "etat")
    r["alertes"] = [{"quoi": a.get("quoi"), "message": str(a.get("message"))[:160]} for a in (e.get("alertes") or [])][-8:]
    r["gel_final"] = bool(b.appel(cellule, "geler", {"raison": "R45, fin"}).get("gel"))
    Path(sortie).write_text(json.dumps(r, ensure_ascii=False, indent=1))
    return r


if __name__ == "__main__":
    resultat = principal(sys.argv)
    print(json.dumps({k: resultat.get(k) for k in ("debut", "fin", "demarrage", "arret_doux", "coupure", "tours", "acquittes_perdus", "en_trop", "comptes_illisibles", "alertes", "gel_final")}, ensure_ascii=False))
