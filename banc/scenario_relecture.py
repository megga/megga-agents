"""La relecture des phases 1 à 3 sur la vraie plateforme (docs/base-cloudflare/phase-4.md, 5.6) : deux corrections que le
Mac ne peut pas prouver.

    .venv/bin/python -I banc/scenario_relecture.py <banc> <fichier du jeton> <suffixe des cellules> <sortie.json> [g1,g1_delai,i4,tours_en_route]

G1. Litestream tué (SIGKILL) pendant le service, sous Linux, l'amorce premier processus du conteneur (comme en
production) : le noyau ne doit plus servir, l'amorce doit sortir en quelques secondes, et le démarrage suivant reprend la
base restaurée. Avant la correction, le noyau survivait et acquittait des tours qui n'allaient plus dans R2.

I4. Sous une charge d'écriture continue, aucun fichier d'un niveau de compactage ni instantané ne dépasse le témoin de
niveau 0 de plus de la fenêtre (FENETRE_TXID, 100) : la borne neuve ne refuse rien de légitime. Mesuré par l'état de
l'objet (les témoins par niveau), relevé toutes les 2 s, et l'absence de l'alerte recopie_temoin.

Tours en route (relecture de la phase 4, I1). Litestream tué pendant que plusieurs tours longs sont en route (le faux
Claude répond en 4 s) : aucun tour ne doit être acquitté après le coup, et chaque tour acquitté doit revenir après la
relance. Avant la correction, le noyau, arrêté par SIGTERM, avait 5 s pour finir ses tours : acquittés, puis perdus.

Rien ne sort qu'on ne puisse publier : des étapes, des durées, des comptes.
"""

from __future__ import annotations

import json
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

FENETRE_TXID = 100


class Banc:
    def __init__(self, url: str, jeton: str):
        self.url, self.jeton = url.rstrip("/"), jeton

    def appel(self, cellule: str, action: str, corps: dict | None = None, delai: float = 200.0) -> dict:
        donnees = json.dumps(corps).encode() if corps is not None else None
        req = urllib.request.Request(f"{self.url}/p1/{action}?cellule={cellule}", data=donnees, method="POST" if corps is not None else "GET",
                                     headers={"authorization": f"Bearer {self.jeton}", "content-type": "application/json", "user-agent": "banc-megga-relecture"})
        try:
            with urllib.request.urlopen(req, timeout=delai) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            return {"statut": e.code, "erreur": e.read(300).decode(errors="replace")}
        except (urllib.error.URLError, TimeoutError) as e:
            return {"statut": 0, "erreur": type(e).__name__}

    def lancer(self, cellule: str, attente: float = 180.0) -> dict:
        t0 = time.monotonic()
        self.appel(cellule, "lancer", {})
        while time.monotonic() - t0 < attente:
            o = (self.appel(cellule, "etat").get("options") or {})
            if o.get("demarre_ms") is not None:
                return {"demarre_ms": o["demarre_ms"], "erreur": o.get("erreur"), "attente_s": round(time.monotonic() - t0, 1)}
            time.sleep(2)
        return {"demarre_ms": None, "attente_s": round(time.monotonic() - t0, 1)}


def compte(reponse: dict) -> int | None:
    texte = str((reponse.get("corps") or {}).get("reponse") or "")
    return int(texte.split()[1]) if texte.startswith("Reçu ") else None


def g1(b: Banc, cellule: str, tuer_apres_s: int = 40) -> dict:
    r: dict = {"cellule": cellule, "tuer_apres_s": tuer_apres_s}
    b.appel(cellule, "regler", {"tuer_litestream_s": tuer_apres_s, "litestream_tue_ms": None})
    r["demarrage"] = b.lancer(cellule)
    tours, t0 = [], time.time()
    tue_ms = None
    # A. Un tour par seconde jusqu'au coup (l'objet en reçoit l'heure du tueur), au plus 120 s.
    while time.time() - t0 < 120:
        m = b.appel(cellule, "message", {"texte": "un tour avant le coup", "personne": "patient-g1"}, delai=30)
        tours.append({"t": round(time.time(), 2), "statut": m.get("statut"), "compte": compte(m)})
        tue_ms = (b.appel(cellule, "etat").get("options") or {}).get("litestream_tue_ms")
        if tue_ms:
            break
        time.sleep(1)
    r["coup_recu"] = bool(tue_ms)
    if not tue_ms:
        return r
    # Le prochain démarrage sans tueur.
    b.appel(cellule, "regler", {"tuer_litestream_s": 0})
    coup = tue_ms / 1000
    # B. Aucun tour pendant 40 s : le conteneur doit s'arrêter de lui-même (l'amorce sort), et /sante ne plus répondre.
    releves, arret = [], None
    while time.time() - coup < 40:
        e = b.appel(cellule, "etat")
        s = (e.get("sante") or {}).get("statut")
        conteneur = bool(((e.get("base") or {}).get("conteneur")))
        releves.append({"apres_s": round(time.time() - coup, 1), "conteneur": conteneur, "sante": s})
        if arret is None and not conteneur:
            arret = round(time.time() - coup, 1)
        time.sleep(0.5)
    r["apres_le_coup"] = {"arret_du_conteneur_s": arret, "releves": releves[:6] + releves[-3:], "n_releves": len(releves)}
    acquittes = [t for t in tours if t["statut"] == 200]
    r["tours"] = {"envoyes": len(tours), "acquittes": len(acquittes), "dernier_compte": acquittes[-1]["compte"] if acquittes else None,
                  "acquittes_apres_le_coup": sum(1 for t in acquittes if t["t"] > coup)}
    # C. Un tour relance la cellule : la base restaurée doit garder chaque tour acquitté avant le coup.
    t = time.time()
    m = b.appel(cellule, "message", {"texte": "après le coup", "personne": "patient-g1"}, delai=200)
    r["reprise"] = {"statut": m.get("statut"), "compte": compte(m), "duree_s": round(time.time() - t, 1)}
    avant = sum(1 for x in acquittes if x["t"] <= coup)
    r["reprise"]["attendu_au_moins"] = avant + 1
    r["reprise"]["tours_perdus"] = (avant + 1 - r["reprise"]["compte"]) if r["reprise"]["compte"] is not None else None
    e = b.appel(cellule, "etat")
    r["alertes"] = [{"quoi": a.get("quoi"), "message": str(a.get("message"))[:160]} for a in (e.get("alertes") or [])][-6:]
    r["gel_final"] = bool(b.appel(cellule, "geler", {"raison": "relecture : G1, fin"}).get("gel"))
    return r


def g1_delai(b: Banc, cellule: str, tuer_apres_s: int = 60) -> dict:
    """G1 rejoué pour mesurer le délai : des tours pendant 30 s, puis plus rien autour du coup ; l'état relevé toutes les
    0,5 s jusqu'à l'arrêt du conteneur ; un seul tour, court, 2 s après le coup (le noyau ne doit plus l'acquitter) ; puis
    des relances, chacune attendue jusqu'au bout, jusqu'à la reprise ; enfin les messages comptés dans la base."""
    r: dict = {"cellule": cellule, "tuer_apres_s": tuer_apres_s}
    b.appel(cellule, "regler", {"tuer_litestream_s": tuer_apres_s, "litestream_tue_ms": None})
    r["demarrage"] = b.lancer(cellule)
    t0, acquittes = time.time(), 0
    while time.time() - t0 < 30:
        m = b.appel(cellule, "message", {"texte": "un tour avant le coup", "personne": "patient-g1"}, delai=30)
        acquittes += m.get("statut") == 200
        time.sleep(1)
    r["acquittes_avant"] = acquittes
    tue_ms, arret, apres, sonde = None, None, [], None
    fin = time.time() + 120
    while time.time() < fin:
        e = b.appel(cellule, "etat", delai=10)
        tue_ms = tue_ms or (e.get("options") or {}).get("litestream_tue_ms")
        conteneur = bool((e.get("base") or {}).get("conteneur"))
        if tue_ms:
            ecart = round(time.time() - tue_ms / 1000, 2)
            apres.append({"apres_s": ecart, "conteneur": conteneur, "sante": (e.get("sante") or {}).get("statut")})
            if sonde is None and ecart >= 2:
                m = b.appel(cellule, "message", {"texte": "un tour après le coup", "personne": "patient-g1"}, delai=5)
                sonde = {"apres_s": ecart, "statut": m.get("statut"), "acquitte": m.get("statut") == 200}
            if not conteneur:
                arret = ecart
                break
        time.sleep(0.5)
    r["coup_recu"] = bool(tue_ms)
    r["arret_du_conteneur_s"] = arret
    r["releves"] = apres[:4] + apres[-4:]
    r["tour_apres_le_coup"] = sonde
    b.appel(cellule, "regler", {"tuer_litestream_s": 0})
    essais = []
    for _ in range(4):
        t = time.time()
        m = b.appel(cellule, "message", {"texte": "après le coup", "personne": "patient-g1"}, delai=200)
        essais.append({"depuis_le_coup_s": round(t - (tue_ms or t * 1000) / 1000, 1), "statut": m.get("statut"), "duree_s": round(time.time() - t, 1)})
        if m.get("statut") == 200:
            break
        time.sleep(30)
    r["relances"] = essais
    # Les comptes seulement : compter rend aussi les textes reçus (pour R45), qui ne sortent pas.
    r["dans_la_base"] = {k: v for k, v in b.appel(cellule, "compter", {"personne": "patient-g1"}).items() if k != "textes"}
    r["attendu"] = acquittes + sum(1 for x in essais if x["statut"] == 200) + (1 if sonde and sonde["acquitte"] else 0)
    e = b.appel(cellule, "etat")
    r["alertes"] = [{"quoi": a.get("quoi"), "message": str(a.get("message"))[:160], "resolue": bool(a.get("resolue"))} for a in (e.get("alertes") or [])][-6:]
    r["gel_final"] = bool(b.appel(cellule, "geler", {"raison": "relecture : G1, mesure du délai, fin"}).get("gel"))
    return r


def i4(b: Banc, cellule: str, duree_s: int = 390) -> dict:
    r: dict = {"cellule": cellule, "duree_s": duree_s}
    r["demarrage"] = b.lancer(cellule)
    t0, n, statuts = time.time(), 0, {}
    ecarts: dict[str, int] = {}
    premier = dernier = None
    prochain_releve = t0
    while time.time() - t0 < duree_s:
        personne = f"patient-i4-{n // 15}"  # une personne neuve tous les 15 messages (la limite par personne)
        m = b.appel(cellule, "message", {"texte": f"charge {n}", "personne": personne}, delai=30)
        statuts[str(m.get("statut"))] = statuts.get(str(m.get("statut")), 0) + 1
        n += 1
        if time.time() >= prochain_releve:
            rec = (b.appel(cellule, "base").get("recopie") or {})
            l = str(rec.get("lignee"))
            t0n = (rec.get("temoins") or {}).get(l, 0)
            if premier is None:
                premier = (time.time(), t0n)
            dernier = (time.time(), t0n)
            for niveau, maxi in ((rec.get("niveaux") or {}).get(l) or {}).items():
                ecarts[niveau] = max(ecarts.get(niveau, -10**9), int(maxi) - int(t0n))
            prochain_releve = time.time() + 2
        time.sleep(max(0.0, 1.0 - 0.0))
    r["tours"] = {"envoyes": n, "statuts": statuts}
    if premier and dernier and dernier[0] > premier[0]:
        r["txid_par_s"] = round((dernier[1] - premier[1]) / (dernier[0] - premier[0]), 2)
    r["ecart_max_au_temoin_0"] = ecarts
    r["borne"] = FENETRE_TXID
    r["inventaire"] = b.appel(cellule, "inventaire").get("par_niveau")
    e = b.appel(cellule, "etat")
    r["alertes"] = [{"quoi": a.get("quoi"), "message": str(a.get("message"))[:160]} for a in (e.get("alertes") or [])]
    r["alerte_recopie_temoin"] = any(a["quoi"] == "recopie_temoin" for a in r["alertes"])
    r["gel_final"] = bool(b.appel(cellule, "geler", {"raison": "relecture : I4, fin"}).get("gel"))
    return r


def tours_en_route(b: Banc, cellule: str, tuer_apres_s: int = 40, attente_ms: int = 4000, personnes: int = 10) -> dict:
    """Des tours longs lancés toutes les 0,5 s, chacun d'une personne parmi `personnes` (la limite par personne), jusqu'à
    6 s après le coup : plusieurs sont en route au moment où Litestream meurt. Puis, la cellule relancée, les messages de
    chaque personne comptés par la mémoire d'Agno, contre ceux acquittés."""
    r: dict = {"cellule": cellule, "tuer_apres_s": tuer_apres_s, "attente_claude_ms": attente_ms}
    b.appel(cellule, "regler", {"tuer_litestream_s": tuer_apres_s, "litestream_tue_ms": None, "attente_claude_ms": 0})
    r["demarrage"] = b.lancer(cellule)
    b.appel(cellule, "regler", {"attente_claude_ms": attente_ms})
    tours: list[dict] = []
    verrou = threading.Lock()

    def tour(n: int) -> None:
        debut = time.time()
        m = b.appel(cellule, "message", {"texte": f"tour long {n}", "personne": f"patient-i1-{n % personnes}"}, delai=60)
        with verrou:
            tours.append({"n": n, "personne": n % personnes, "debut": debut, "fin": time.time(), "statut": m.get("statut")})

    fils, n, tue_ms, t0, ecarts = [], 0, None, time.time(), []
    while time.time() - t0 < 150:
        f = threading.Thread(target=tour, args=(n,), daemon=True)
        f.start()
        fils.append(f)
        n += 1
        time.sleep(0.5)
        if n % 2 == 0 and not tue_ms:
            e = b.appel(cellule, "etat", delai=10)
            tue_ms = (e.get("options") or {}).get("litestream_tue_ms")
            # L'écart de recopie que le noyau mesure lui-même (/sante), pour juger une perte au coup.
            base = (((e.get("sante") or {}).get("corps") or {}).get("base")) or {}
            ecarts.append((time.time(), {k: base.get(k) for k in ("txid", "txid_recopie", "ecart_txid", "ecart_s")}))
        if tue_ms and time.time() > tue_ms / 1000 + 6:
            break
    for f in fils:
        f.join(70)
    r["coup_recu"] = bool(tue_ms)
    if not tue_ms:
        return r
    coup = tue_ms / 1000
    b.appel(cellule, "regler", {"tuer_litestream_s": 0, "attente_claude_ms": 0})
    acquittes = [t for t in tours if t["statut"] == 200]
    en_route = [t for t in tours if t["debut"] < coup < t["fin"]]
    r["tours"] = {"envoyes": len(tours), "acquittes": len(acquittes), "en_route_au_coup": len(en_route),
                  "acquittes_parmi_en_route": sum(1 for t in en_route if t["statut"] == 200),
                  "acquittes_apres_le_coup": sum(1 for t in acquittes if t["fin"] > coup),
                  "statuts_en_route": sorted({str(t["statut"]) for t in en_route})}
    # La relance : un tour court, jusqu'à ce que la cellule réponde (la plateforme peut tarder).
    essais = []
    for _ in range(6):
        t = time.time()
        m = b.appel(cellule, "message", {"texte": "après le coup", "personne": "patient-i1-relance"}, delai=200)
        essais.append({"statut": m.get("statut"), "duree_s": round(time.time() - t, 1)})
        if m.get("statut") == 200:
            break
        time.sleep(30)
    r["relances"] = essais
    # Puis un tour par personne : le faux Claude compte les messages de son historique (la mémoire d'Agno, écrite à la
    # fin de chaque tour). Chaque tour acquitté doit y être : au moins les acquittés, plus celui-ci.
    vus, attendus = {}, {}
    for p in range(personnes):
        vus[p] = compte(b.appel(cellule, "message", {"texte": "le compte", "personne": f"patient-i1-{p}"}, delai=60))
        attendus[p] = sum(1 for t in acquittes if t["personne"] == p) + 1
    r["par_personne"] = {"attendus_au_moins": attendus, "comptes": vus}
    r["acquittes_perdus"] = sum(max(0, attendus[p] - vus[p]) for p in range(personnes)) if all(isinstance(v, int) for v in vus.values()) else None
    # Le détail, pour juger les pertes : chaque tour (son numéro, sa personne, son départ et sa fin comptés depuis le coup,
    # son statut). Une perte de tours acquittés juste avant le coup, pas encore recopiés, est celle du RPO (2.2) ; une
    # perte d'un tour acquitté après le coup serait le défaut I1.
    # L'âge vrai du premier TXID pas encore recopié, d'après les relevés eux-mêmes (l'heure où chaque TXID local y est vu
    # pour la première fois, à une seconde près) : l'écart que dit le noyau doit le suivre (relecture de la phase 4, R44).
    apparus: dict[int, float] = {}
    serie = []
    for t, x in ecarts:
        if isinstance(x.get("txid"), int):
            apparus.setdefault(x["txid"], t)
        recopie = x.get("txid_recopie")
        vrai = None
        if isinstance(recopie, int) and isinstance(x.get("txid"), int) and x["txid"] > recopie:
            vrai = round(t - min((u for y, u in apparus.items() if y > recopie), default=t), 1)
        elif isinstance(recopie, int):
            vrai = 0.0
        serie.append([round(t - coup, 1), {**x, "age_vrai_s": vrai}])
    r["ecart_de_recopie"] = [e for e in serie if e[0] > -30]
    avant_le_coup = [e for e in serie if e[0] <= 0 and e[1].get("ecart_s") is not None]
    r["dernier_ecart_avant_le_coup"] = avant_le_coup[-1] if avant_le_coup else None
    r["tours_detail"] = [[t["n"], t["personne"], round(t["debut"] - coup, 2), round(t["fin"] - coup, 2), t["statut"]] for t in sorted(tours, key=lambda t: t["n"])]
    avant = sorted(t["fin"] - coup for t in acquittes if t["fin"] <= coup)
    r["acquittes_avant_le_coup"] = {"dans_la_derniere_seconde": sum(1 for x in avant if x > -1), "dans_les_2_dernieres_s": sum(1 for x in avant if x > -2),
                                    "dans_les_3_dernieres_s": sum(1 for x in avant if x > -3)}
    # Par personne : la fin de ses derniers tours acquittés avant le coup (en secondes avant lui), autant que de pertes.
    # La fenêtre perdue : pour chaque personne, ses k derniers tours acquittés par l'ancien conteneur (partis avant le
    # signal du tueur, qui précède le coup de quelques dixièmes de seconde) sont ceux qui manquent : une restauration garde
    # un préfixe, et les tours servis après la relance s'ajoutent après lui. La plus ancienne de leurs fins, en secondes
    # depuis le signal.
    debuts_perdus = []
    for p in range(personnes):
        k = max(0, attendus[p] - (vus[p] or 0)) if isinstance(vus[p], int) else 0
        anciens = sorted(t["fin"] for t in acquittes if t["personne"] == p and t["debut"] < coup)
        if k and len(anciens) >= k:
            debuts_perdus.append(anciens[-k] - coup)
    r["fenetre_perdue_s"] = round(min(debuts_perdus), 2) if debuts_perdus else 0.0
    r["pertes_par_personne"] = {p: {"perdus": max(0, attendus[p] - vus[p]), "derniers_acquittes_avant_le_coup_s": [
        round(t["fin"] - coup, 2) for t in sorted((t for t in acquittes if t["personne"] == p and t["fin"] <= coup), key=lambda t: t["fin"])[-2:]]}
        for p in range(personnes) if isinstance(vus[p], int) and attendus[p] > vus[p]}
    e = b.appel(cellule, "etat")
    r["alertes"] = [{"quoi": a.get("quoi"), "message": str(a.get("message"))[:160]} for a in (e.get("alertes") or [])][-6:]
    r["gel_final"] = bool(b.appel(cellule, "geler", {"raison": "relecture de la phase 4 : I1, fin"}).get("gel"))
    return r


def principal(argv: list[str]) -> dict:
    banc_url, fichier_jeton, suffixe, _ = argv[1:5]
    b = Banc(banc_url, Path(fichier_jeton).read_text().strip())
    sortie = {"date": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    quoi = (argv[5] if len(argv) > 5 else "g1,i4").split(",")
    if "g1" in quoi:
        sortie["g1"] = g1(b, f"p4-g1{suffixe}")
    if "g1_delai" in quoi:
        sortie["g1_delai"] = g1_delai(b, f"p4-g1{suffixe}")
    if "i4" in quoi:
        sortie["i4"] = i4(b, f"p4-i4{suffixe}")
    if "tours_en_route" in quoi:
        sortie["tours_en_route"] = tours_en_route(b, f"p4-i1{suffixe}")
    return sortie


if __name__ == "__main__":
    if len(sys.argv) not in (5, 6):
        raise SystemExit(__doc__)
    try:
        resultat = principal(sys.argv)
    except SystemExit:
        raise
    except Exception as e:  # le type seul
        raise SystemExit(f"échec : {type(e).__name__}") from None
    texte = json.dumps(resultat, ensure_ascii=False, indent=1)
    Path(sys.argv[4]).write_text(texte + "\n", encoding="utf-8")
    print(texte)
