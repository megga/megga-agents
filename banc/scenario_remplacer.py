"""L'essai du « remplacer » de la porte sur le banc (docs/base-cloudflare/banc-remplacer.md) : ce que fait à une cellule de
l'option B le déploiement du flux « déployer » en « remplacer » depuis la PR 340, comparé au même sans le changement
immédiat du code des objets.

    .venv/bin/python -I banc/scenario_remplacer.py <banc> <fichier du jeton> <cellule> <sortie.json> <dossier des journaux> \\
        <remplacer|remplacer-differe> [--second-envoi] [--avant-s 60] [--apres-s N] [--sans-tail]

Une cellule neuve est lancée, puis, pendant toute la mesure, quatre choses tournent ensemble :
- les tours de banc/scenario_r45.py : un message par l'entrée par API toutes les 1,4 s environ, d'une personne parmi
  soixante, et la santé de la cellule relevée à chaque tour (le statut, la révision rendue par le noyau, la version du
  code de l'objet) ;
- une requête tenue dans l'objet (/p1/tenir, 20 s, le stockage lu toutes les 50 ms), aussitôt relancée : une
  réinitialisation de l'objet l'arrête à coup sûr, et l'erreur de la plateforme est gardée telle quelle (nom, message,
  drapeaux) ;
- un webhook du banc toutes les 2 s, par le vrai chemin de la porte (transmettreWebhook, sa relance et sa ligne
  « webhook_relance ») ;
- l'écoute du banc (wrangler tail), dans le dossier des journaux.
Après --avant-s secondes, le scénario lance lui-même banc/deployer_banc.sh <mode> avec une étiquette neuve (les options
du flux, la relance de 100146, le contrôle de l'application), puis mesure encore --apres-s secondes après sa fin (420 par
défaut en « remplacer-differe », pour passer les 300 s du report ; 240 sinon). --second-envoi : le même envoi une seconde
fois 30 s après (l'approximation de la relance après 100146).

À la fin : la coupure, la révision rendue après elle (celle du déploiement ou non) et la conclusion qu'en tirerait
scripts/verifier_remplacer.sh (la même règle), les erreurs de réinitialisation vues, les webhooks (relancés, perdus,
gardés jusqu'au bout), et le compte tour par tour (chaque tour acquitté écrit une fois, aucun en double). Quoi qu'il
arrive, la cellule est gelée et la sortie écrite.

Rien ne sort qu'on ne puisse publier : des étapes, des durées, des comptes, des statuts, des étiquettes de version, les
messages d'erreur de la plateforme. Le jeton ne part que vers un Worker nommé megga-agents-banc, en https, sur
workers.dev (banc/scenario_r45.py, adresse_du_banc). Les journaux (wrangler, l'écoute) vont hors de tout dépôt git.
"""

from __future__ import annotations

import argparse
import http.client
import importlib.util
import json
import os
import re
import secrets
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

ICI = Path(__file__).resolve().parent
# Lancé avec -I, le dossier du script n'est pas dans sys.path : scenario_r45 est chargé par son chemin.
_spec = importlib.util.spec_from_file_location("scenario_r45", ICI / "scenario_r45.py")
r45 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(r45)

PERSONNES = r45.PERSONNES
TENIR_MS = 20_000
PAUSE_WEBHOOK_S = 2.0  # sous GARDES_ALERTE (100 webhooks gardés) pour une coupure jusqu'à 200 s
ATTENTE_GARDES_S = 180  # les webhooks gardés pendant la coupure : rejoués par l'alarme de l'objet


class Banc(r45.Banc):
    """Le Banc de banc/scenario_r45.py, qui lit aussi le corps entier d'une erreur du banc (500) : il porte la forme de
    l'erreur levée par l'objet (« forme », banc/src/index.js), que l'essai garde."""

    def appel(self, cellule: str, action: str, corps: dict | None = None, delai: float = 200.0) -> dict:
        donnees = json.dumps(corps).encode() if corps is not None else None
        req = urllib.request.Request(f"{self.url}/p1/{action}?cellule={urllib.parse.quote(cellule)}", data=donnees,
                                     method="POST" if corps is not None else "GET",
                                     headers={"authorization": f"Bearer {self.jeton}", "content-type": "application/json", "user-agent": "banc-megga-remplacer"})
        try:
            with urllib.request.urlopen(req, timeout=delai) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            try:
                brut = e.read(4000).decode(errors="replace")
            except (OSError, http.client.HTTPException):
                brut = ""
            try:
                lu = json.loads(brut)
            except ValueError:
                lu = None
            if isinstance(lu, dict):
                return {"statut": e.code, "erreur": str(lu.get("erreur"))[:300], "forme": lu.get("forme")}
            return {"statut": e.code, "erreur": brut[:300]}
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            return {"statut": 0, "erreur": type(e).__name__}
        except (ValueError, http.client.HTTPException) as e:
            return {"statut": 0, "erreur": type(e).__name__}


def hors_depot(chemin: Path) -> bool:
    """Vrai si le dossier n'est dans aucun dépôt git (les journaux portent l'adresse du banc et le compte)."""
    r = subprocess.run(["git", "-C", str(chemin), "rev-parse", "--is-inside-work-tree"], capture_output=True, text=True)
    return r.stdout.strip() != "true"


def releve(b, cellule: str) -> dict:
    """Comme banc/scenario_r45.py, plus la version du code de l'objet (son étiquette) et ses webhooks gardés."""
    debut = time.time()
    e = b.appel(cellule, "etat", delai=8)
    if "sante" in e:
        sante, banc = e.get("sante") or {}, False
        statut = sante.get("statut")
    else:
        sante, statut = {}, e.get("statut")
        banc = e.get("erreur") == "URLError" or statut in (401, 404)
    corps = sante.get("corps") or {}
    base = e.get("base") or {}
    return {"debut": debut, "banc": banc, "statut": statut, "revision": corps.get("revision"),
            "objet": (base.get("versions") or {}).get("etiquette"), "version": ((base.get("versions") or {}).get("porte") or "")[:8] or None,
            "conteneur": base.get("conteneur"),
            "gardes": e.get("webhooks_gardes"), "forme": e.get("forme")}


def lire_tail(fichier: Path) -> dict:
    """Ce que l'écoute (wrangler tail --format json, des objets JSON à la suite) montre : les lignes de l'essai
    (« webhook_relance », « banc_erreur_objet ») et les exceptions, par nom et début de message ; aucune adresse."""
    if not fichier.exists():
        return {"lu": False}
    texte, dec, i = fichier.read_text(errors="replace"), json.JSONDecoder(), 0
    evenements, lignes, exceptions, issues = 0, [], Counter(), Counter()
    while True:
        m = re.compile(r"\{").search(texte, i)
        if not m:
            break
        try:
            ev, i = dec.raw_decode(texte, m.start())
        except ValueError:
            i = m.start() + 1
            continue
        if not isinstance(ev, dict) or "outcome" not in ev:
            continue
        evenements += 1
        issues[str(ev.get("outcome"))] += 1
        for log in ev.get("logs") or []:
            for msg in log.get("message") or []:
                if isinstance(msg, str) and ('"evt":"webhook_relance"' in msg or '"evt":"banc_erreur_objet"' in msg):
                    try:
                        lignes.append(json.loads(msg))
                    except ValueError:
                        pass
        for x in ev.get("exceptions") or []:
            exceptions[f"{x.get('name')}: {str(x.get('message'))[:160]}"] += 1
    return {"lu": True, "evenements": evenements, "issues": dict(issues),
            "webhook_relance": [l for l in lignes if l.get("evt") == "webhook_relance"][:20],
            "banc_erreur_objet": [l for l in lignes if l.get("evt") == "banc_erreur_objet"][:20],
            "exceptions": dict(exceptions.most_common(12))}


class Ecoute:
    """wrangler tail du banc, relancé s'il s'arrête (un déploiement peut le couper), dans le dossier des journaux."""

    def __init__(self, dossier: Path, cellule: str):
        # Un fichier neuf par cellule : des passages faits l'un après l'autre dans le même dossier ne mêlent plus leurs
        # écoutes (le 02.12.2026, B et C comptaient aussi les événements des passages d'avant). Le fichier ne s'ouvre en
        # ajout que pour les relances de l'écoute d'un même passage. Deux passages en même temps restent mêlés :
        # wrangler tail écoute tout le Worker du banc.
        self.fichier = dossier / f"tail-{cellule}.json"
        if self.fichier.exists():
            raise SystemExit(f"l'écoute {self.fichier.name} existe déjà : une cellule neuve par passage")
        self.fin, self.relances, self.p = False, 0, None
        self.verrou = threading.Lock()  # arreter() et une relance ne se croisent jamais : aucune écoute après l'arrêt
        self.fil = threading.Thread(target=self.tourner, daemon=True)

    def tourner(self) -> None:
        with self.fichier.open("a") as f:
            while True:
                with self.verrou:
                    if self.fin:
                        return
                    # Le même environnement que les envois de banc/deployer_banc.sh (env -i PATH HOME FORCE_COLOR=0).
                    self.p = subprocess.Popen(["npx", "--no", "wrangler", "tail", "megga-agents-banc", "--format", "json"], cwd=ICI,
                                              stdout=f, stderr=subprocess.DEVNULL,
                                              env={"PATH": os.environ["PATH"], "HOME": os.environ["HOME"], "FORCE_COLOR": "0"})
                self.p.wait()
                if not self.fin:
                    self.relances += 1
                    time.sleep(2)

    def arreter(self) -> None:
        with self.verrou:
            self.fin = True
        if self.p and self.p.poll() is None:
            self.p.terminate()
            try:
                self.p.wait(10)
            except subprocess.TimeoutExpired:
                self.p.kill()


DEPLOIEMENTS: list[subprocess.Popen] = []  # arrêtés avec le scénario (Ctrl-C, SIGTERM) : principal(), finally


def arreter_deploiements() -> bool:
    """Arrête un deployer_banc.sh encore en cours et tout son groupe (wrangler compris) ; son piège efface ses copies.
    Vrai si un envoi a été interrompu : le banc peut alors être entre deux versions."""
    coupe = False
    for p in DEPLOIEMENTS:
        if p.poll() is None:
            coupe = True
            try:
                os.killpg(p.pid, signal.SIGTERM)
                p.wait(30)
            except (ProcessLookupError, subprocess.TimeoutExpired):
                try:
                    os.killpg(p.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
    return coupe


def deployer(mode: str, etiquette: str, journal: Path, second: bool) -> dict:
    """banc/deployer_banc.sh, ses heures, et son résumé (la ligne BANC_RESUME)."""
    env = {"PATH": os.environ["PATH"], "HOME": os.environ["HOME"], "BANC_SECOND_ENVOI": "1" if second else "0"}
    if os.environ.get("BANC_WRANGLER"):  # les essais locaux seulement (un faux wrangler) ; le script exige BANC_ESSAI_LOCAL=1
        env["BANC_WRANGLER"] = os.environ["BANC_WRANGLER"]
        env["BANC_ESSAI_LOCAL"] = os.environ.get("BANC_ESSAI_LOCAL", "")
    debut = time.time()
    p = subprocess.Popen(["bash", str(ICI / "deployer_banc.sh"), mode, etiquette, str(journal)], stdout=subprocess.PIPE,
                         stderr=subprocess.STDOUT, text=True, env=env, start_new_session=True)
    DEPLOIEMENTS.append(p)
    sortie, _ = p.communicate()
    fin = time.time()
    resume = None
    for ligne in sortie.splitlines():
        if ligne.startswith("BANC_RESUME "):
            try:
                resume = json.loads(ligne.removeprefix("BANC_RESUME "))
            except ValueError:
                pass
    return {"debut": debut, "fin": fin, "code": p.returncode, "resume": resume, "dernieres_lignes": [l for l in sortie.splitlines() if not l.startswith("BANC_RESUME ")][-3:]}


def conclusion_verifier(revision: str | None, etiquette: str) -> str:
    """La règle de scripts/verifier_remplacer.sh, pour un relevé pris après son lancement : « à jour » si la révision
    commence par l'étiquette (ou l'inverse), sinon « pas à jour »."""
    if not revision or revision == "aucune":
        return "pas à jour (aucune révision)"
    return "à jour" if revision.startswith(etiquette) or etiquette.startswith(revision) else f"pas à jour (révision {revision})"


def principal(argv: list[str]) -> dict:
    a = argparse.ArgumentParser()
    a.add_argument("banc")
    a.add_argument("jeton")
    a.add_argument("cellule")
    a.add_argument("sortie")
    a.add_argument("journaux")
    a.add_argument("mode", choices=["remplacer", "remplacer-differe"])
    a.add_argument("--second-envoi", action="store_true")
    a.add_argument("--avant-s", type=float, default=60.0)
    a.add_argument("--apres-s", type=float, default=None)
    a.add_argument("--sans-tail", action="store_true")
    o = a.parse_args(argv[1:])
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,30}", o.cellule):
        raise SystemExit("cellule : minuscules, chiffres, tirets")
    journaux = Path(o.journaux).resolve()
    if not journaux.is_dir() or not hors_depot(journaux):
        raise SystemExit("le dossier des journaux doit exister, hors de tout dépôt git")
    apres = o.apres_s if o.apres_s is not None else (420.0 if o.mode == "remplacer-differe" else 240.0)
    b = Banc(o.banc, Path(o.jeton).read_text().strip())
    etiquette = secrets.token_hex(6)
    r: dict = {"essai": "le « remplacer » de la porte sur le banc (banc-remplacer.md)", "cellule": o.cellule, "mode": o.mode,
               "second_envoi": o.second_envoi, "etiquette": etiquette, "avant_s": o.avant_s, "apres_s": apres}
    ecoute = None if o.sans_tail else Ecoute(journaux, o.cellule)
    try:
        mesurer(b, o.cellule, r, o, apres, etiquette, journaux, ecoute)
    except BaseException as e:
        r["erreur"] = type(e).__name__
        raise
    finally:
        try:
            if arreter_deploiements():
                r["deploiement_interrompu"] = True
            if ecoute:
                ecoute.arreter()
                r["ecoute"] = {"relances": ecoute.relances, **lire_tail(ecoute.fichier)}
            r["gel_final"] = bool(b.appel(o.cellule, "geler", {"raison": "remplacer, fin"}).get("gel"))
        finally:
            Path(o.sortie).write_text(json.dumps(r, ensure_ascii=False, indent=1))
    return r


def mesurer(b, cellule: str, r: dict, o, apres: float, etiquette: str, journaux: Path, ecoute: Ecoute | None) -> None:
    marque = secrets.token_hex(3)
    b.appel(cellule, "regler", {"attente_claude_ms": 0, "tuer_litestream_s": 0})
    r["demarrage"] = b.lancer(cellule)
    avant = {p: b.compter(cellule, p)["recus"] for p in range(PERSONNES)}
    r["deja_la"] = sum(v for v in avant.values() if isinstance(v, int))
    premier = releve(b, cellule)
    r["avant"] = {"revision": premier["revision"], "objet": premier["objet"], "version": premier["version"], "statut": premier["statut"]}
    # Avant tout envoi : la cellule a démarré, sa santé répond, et le banc a les commandes de l'essai. Sinon, rien n'est
    # déployé (un banc sur un ancien code n'a ni tenir ni webhook : la mesure n'aurait aucun sens).
    essai_tenir = b.appel(cellule, "tenir", {"ms": 200}, delai=40)
    essai_webhook = b.appel(cellule, "webhook", {}, delai=60)
    manques = [m for m, ok in (
        ("la cellule n'a pas démarré", isinstance((r["demarrage"] or {}).get("demarre_ms"), (int, float)) and r["demarrage"]["demarre_ms"] >= 0),
        ("la santé ne rend pas 200 avec une révision", premier["statut"] == 200 and bool(premier["revision"])),
        ("l'étiquette de l'objet manque (le banc déployé sans --tag ?)", bool(premier["objet"])),
        ("la commande tenir manque ou échoue", essai_tenir.get("statut") == 200 and isinstance(essai_tenir.get("corps"), dict)),
        ("la commande webhook manque ou échoue", essai_webhook.get("perdu") is False),
        ("les comptes du début sont illisibles", any(isinstance(v, int) for v in avant.values())),
    ) if not ok]
    r["avant"]["verifications"] = manques or "toutes passées"
    if manques:
        raise SystemExit("avant l'envoi : " + " ; ".join(manques) + ". Rien n'est déployé.")
    if ecoute:
        ecoute.fil.start()
    t0 = time.time()
    r["debut"] = time.strftime("%H:%M:%S", time.gmtime(t0))
    tours, tenues, webhooks, etats = [], [], [], []
    verrou = threading.Lock()
    fini = threading.Event()

    def tour(n: int) -> None:
        debut = time.time()
        m = b.appel(cellule, "message", {"texte": f"remplacer {marque} {n}", "personne": f"patient-r45-{n % PERSONNES}"}, delai=120)
        with verrou:
            tours.append({"n": n, "personne": n % PERSONNES, "debut": debut, "fin": time.time(), "statut": m.get("statut"), "forme": m.get("forme")})

    def tenir() -> None:
        while not fini.is_set():
            x = b.appel(cellule, "tenir", {"ms": TENIR_MS}, delai=TENIR_MS / 1000 + 40)
            with verrou:
                tenues.append({"recu": time.time(), "statut": x.get("statut"), "debut": x.get("debut"), "fin": x.get("fin"),
                               "erreur": x.get("erreur"), "porte": (x.get("corps") or {}).get("porte"),
                               "version": ((x.get("corps") or {}).get("version") or "")[:8] or None, "forme": x.get("forme")})
            # Après une erreur, une courte pause ; le banc ou la cellule n'a pas servi : 2 s (pas de boucle serrée).
            fini.wait(0.2 if x.get("statut") == "erreur" else 0 if x.get("statut") == 200 else 2)

    def webhook() -> None:
        while not fini.is_set():
            x = b.appel(cellule, "webhook", {}, delai=60)
            with verrou:
                webhooks.append({"recu": time.time(), "statut": x.get("statut"), "perdu": x.get("perdu"), "leve": x.get("leve"),
                                 "statuts": x.get("statuts"), "debut": x.get("debut"), "fin": x.get("fin"),
                                 "erreurs": x.get("erreurs") or [], "forme": x.get("forme")})
            fini.wait(PAUSE_WEBHOOK_S)

    fils_fond = [threading.Thread(target=tenir, daemon=True), threading.Thread(target=webhook, daemon=True)]
    for f in fils_fond:
        f.start()
    deploiement: dict = {}
    fil_deploiement = threading.Thread(target=lambda: deploiement.update(deployer(o.mode, etiquette, journaux / f"deploiement-{etiquette}.log", o.second_envoi)), daemon=True)
    fils, n, coupures, lance = [], 0, [], False
    while True:
        maintenant = time.time()
        if not lance and maintenant - t0 >= o.avant_s:
            fil_deploiement.start()
            lance = True
        if lance and not fil_deploiement.is_alive() and not deploiement:  # le fil du déploiement a échoué sans résumé
            r["deploiement_sans_resultat"] = True
            break
        if deploiement and maintenant - deploiement["fin"] >= apres:
            break
        if maintenant - t0 > o.avant_s + 1800:  # un déploiement qui ne finit pas : la mesure s'arrête, la sortie le dira
            r["deploiement_trop_long"] = True
            break
        f = threading.Thread(target=tour, args=(n,), daemon=True)
        f.start()
        fils.append(f)
        n += 1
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
        time.sleep(1.2)
    fin_boucle = time.time()
    fini.set()
    for f in fils + fils_fond:
        f.join(130)
    if fil_deploiement.is_alive():
        fil_deploiement.join(1800)
    # Les webhooks gardés pendant la coupure : rejoués par l'alarme de l'objet ; on attend qu'il n'en reste aucun.
    gardes, t_gardes = None, time.time()
    while time.time() - t_gardes < ATTENTE_GARDES_S:
        gardes = releve(b, cellule)["gardes"]
        if gardes == 0:
            break
        time.sleep(5)
    r["webhooks_gardes_a_la_fin"] = gardes
    r["fin"] = time.strftime("%H:%M:%S", time.gmtime())

    rel = lambda t: round(t - t0, 1) if t else None  # noqa: E731
    d = deploiement
    r["deploiement"] = {"debut_s": rel(d.get("debut")), "fin_s": rel(d.get("fin")), "code": d.get("code"), "resume": d.get("resume")}
    if d.get("resume"):
        for e in d["resume"].get("essais") or []:
            e["debut_s"], e["fin_s"] = rel(e.pop("debut_ms") / 1000), rel(e.pop("fin_ms") / 1000)
    r["coupures"] = [{"debut_s": rel(c[0]), "fin_s": rel(c[1]), "duree_s": round((c[1] or fin_boucle) - c[0], 1), "releves_muets": c[2],
                      "statuts": sorted(c[3], key=str)} for c in coupures]
    r["coupures_qui_comptent"] = [c for c, brut in zip(r["coupures"], coupures) if r45.compte(brut, fin_boucle)]
    r["releves_du_banc_rates"] = sum(1 for _, x in etats if x["banc"])

    # Les changements d'état : la révision rendue par le noyau, la version du code de l'objet, le statut.
    changements, prec = [], None
    for t, x in etats:
        cle = (x["banc"], x["statut"], x["revision"], x["objet"], x["version"], x["conteneur"])
        if cle != prec:
            changements.append([t, {k: x[k] for k in ("statut", "revision", "objet", "version", "conteneur", "gardes")}])
            prec = cle
    r["changements"] = changements
    # Les versions du code de l'objet vues, dans l'ordre (les 8 premiers caractères de leur identifiant) : en C, les deux
    # envois portent la même étiquette, seul l'identifiant de version les distingue.
    vues = []
    for v in [x["version"] for _, x in etats] + [tn["version"] for tn in sorted(tenues, key=lambda y: y["recu"])]:
        if v and v not in vues:
            vues.append(v)
    r["versions_objet_vues"] = vues
    neufs = [t for t, x in etats if x["objet"] and str(x["objet"]).startswith(etiquette)]
    r["objet_neuf_s"] = neufs[0] if neufs else None
    sains = [x for _, x in etats if x["statut"] == 200 and x["revision"]]
    revision_finale = sains[-1]["revision"] if sains else None
    r["revision_finale"] = revision_finale
    r["objet_final"] = next((x["objet"] for _, x in reversed(etats) if x["objet"]), None)
    r["revision_attendue"] = etiquette
    r["conclusion_verifier"] = conclusion_verifier(revision_finale, etiquette)

    # L'heure de Cloudflare (Date.now() dans le banc) ramenée à celle du Mac : l'écart médian entre la réception d'une
    # requête tenue finie et sa fin vue par le banc (il compte le trajet du retour, quelques dizaines de ms).
    ecarts = sorted(tn["recu"] * 1000 - tn["fin"] for tn in tenues if tn["statut"] == 200 and isinstance(tn["fin"], (int, float)))
    decalage = ecarts[len(ecarts) // 2] if ecarts else 0.0
    r["horloge"] = {"decalage_ms": round(decalage), "mesures": len(ecarts),
                    "note": "les heures venues du banc (erreurs) sont ramenées à l'horloge du Mac par ce décalage"}
    cf = lambda ms: rel((ms + decalage) / 1000) if isinstance(ms, (int, float)) and ms else None  # noqa: E731
    # Les requêtes tenues : chaque erreur de la plateforme, sa forme, et son heure depuis le début.
    r["tenues"] = {"total": len(tenues), "finies": sum(1 for t in tenues if t["statut"] == 200),
                   "erreurs": [{"a_s": cf((t["erreur"] or {}).get("quand")), **{k: v for k, v in (t["erreur"] or {}).items() if k != "quand"}}
                               for t in tenues if t["statut"] == "erreur"][:20],
                   "autres": dict(Counter(str(t["statut"]) for t in tenues if t["statut"] not in (200, "erreur")))}
    # Les tours et les relevés en échec : la forme de l'erreur rendue par le banc (500), regroupée.
    cles = ("nom", "message", "retryable", "overloaded", "remote", "durableObjectReset", "proprietes")
    formes = Counter(json.dumps({k: f.get(k) for k in cles}, ensure_ascii=False)
                     for f in [t["forme"] for t in tours] + [x["forme"] for _, x in etats] if isinstance(f, dict))
    r["formes_des_appels_en_echec"] = [{"n": k, **json.loads(f)} for f, k in formes.most_common(8)]
    # Les webhooks : livrés (dernière réponse de l'objet en 2xx), relancés (une erreur puis une réponse), perdus :
    # transmettreWebhook a levé, ou la dernière réponse n'est pas en 2xx (la porte ne lit pas le statut, banc-remplacer.md).
    # Longs : plus de 30 s du début à la fin vus par le banc ; en production l'envoi tourne sous waitUntil, borné à 30 s.
    duree = lambda w: (w["fin"] - w["debut"]) if isinstance(w.get("fin"), (int, float)) and isinstance(w.get("debut"), (int, float)) else None  # noqa: E731
    r["webhooks"] = {"envoyes": len(webhooks),
                     "livres": sum(1 for w in webhooks if w["perdu"] is False),
                     "relances": sum(1 for w in webhooks if w["perdu"] is False and w["erreurs"]),
                     "perdus_leve": sum(1 for w in webhooks if w["perdu"] is True and w["leve"]),
                     "perdus_statut": sum(1 for w in webhooks if w["perdu"] is True and not w["leve"]),
                     "sans_reponse_du_banc": sum(1 for w in webhooks if w["perdu"] is None),
                     "plus_de_30_s": [{"a_s": cf(w["debut"]), "duree_s": round(duree(w) / 1000, 1), "statuts": w["statuts"]}
                                      for w in webhooks if (duree(w) or 0) > 30_000][:20],
                     "duree_max_s": round(max((duree(w) or 0) for w in webhooks) / 1000, 1) if webhooks else None,
                     "statut_final": dict(Counter(str((w["statuts"] or [None])[-1]) for w in webhooks if w["perdu"] is not None)),
                     "statuts_de_l_objet": dict(Counter(str(s) for w in webhooks for s in (w["statuts"] or []))),
                     "erreurs": [{"a_s": cf(e.get("quand")), **{k: v for k, v in e.items() if k != "quand"}}
                                 for w in webhooks for e in w["erreurs"]][:20]}

    acquittes = [t for t in tours if t["statut"] == 200]
    r["tours"] = {"envoyes": len(tours), "acquittes": len(acquittes),
                  "statuts": {s: sum(1 for t in tours if t["statut"] == s) for s in sorted({t["statut"] for t in tours}, key=str)}}
    compter_tours(b, cellule, r, tours, avant, marque)
    e = b.appel(cellule, "etat")
    r["alertes"] = [{"quoi": a.get("quoi"), "message": str(a.get("message"))[:160]} for a in (e.get("alertes") or [])][-8:]


def compter_tours(b, cellule: str, r: dict, tours: list, avant: dict, marque: str) -> None:
    """Le compte tour par tour de banc/scenario_r45.py : chaque tour acquitté écrit une fois, aucun en double, aucun
    tour en échec écrit. Sans les textes (un banc ancien), le compte par personne, et la sortie le dit."""
    lus = {p: b.compter(cellule, p) for p in range(PERSONNES)}
    illisibles = [p for p in range(PERSONNES) if lus[p]["recus"] is None]
    par_tour = all(lus[p]["textes"] is not None for p in range(PERSONNES) if p not in illisibles)
    r["comptes_illisibles"] = illisibles
    if len(illisibles) == PERSONNES:
        r["compte"] = "impossible"
        return
    if par_tour:
        r["compte"] = "tour par tour"
        ecrits = Counter(int(t.split()[2]) for p in range(PERSONNES) if p not in illisibles for t in lus[p]["textes"]
                         if len(t.split()) == 3 and t.split()[:2] == ["remplacer", marque] and t.split()[2].isdigit())
        lisibles = [t for t in tours if t["personne"] not in illisibles]
        r["acquittes_perdus"] = sorted(t["n"] for t in lisibles if t["statut"] == 200 and t["n"] not in ecrits)
        r["ecrits_sans_acquittement"] = sorted(t["n"] for t in lisibles if t["statut"] != 200 and t["n"] in ecrits)
        r["ecrits_en_double"] = sorted(n for n, k in ecrits.items() if k > 1)
    else:
        r["compte"] = "par personne (des pertes et des surplus d'une même personne s'annulent)"
        acquittes = [t for t in tours if t["statut"] == 200]
        vus = {p: lus[p]["recus"] - avant[p] for p in range(PERSONNES) if p not in illisibles and avant[p] is not None}
        attendus = {p: sum(1 for t in acquittes if t["personne"] == p) for p in vus}
        r["acquittes_perdus"] = sum(max(0, attendus[p] - vus[p]) for p in vus)
        r["en_trop"] = sum(max(0, vus[p] - attendus[p]) for p in vus)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))  # le gel final et la sortie, même sur SIGTERM
    resultat = principal(sys.argv)
    print(json.dumps({k: resultat.get(k) for k in ("mode", "etiquette", "avant", "deploiement", "coupures_qui_comptent", "objet_neuf_s",
                                                   "revision_finale", "conclusion_verifier", "versions_objet_vues", "horloge", "tenues", "webhooks", "webhooks_gardes_a_la_fin",
                                                   "tours", "compte", "acquittes_perdus", "ecrits_sans_acquittement", "ecrits_en_double",
                                                   "alertes", "gel_final")}, ensure_ascii=False))
