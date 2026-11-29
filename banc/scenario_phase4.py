"""Phase 4 sur le banc : la migration d'une cellule depuis une branche Neon d'essai, puis son retour arrière, par le vrai
code de la porte, l'image de production et la vraie plateforme (docs/base-cloudflare/phase-4.md).

    .venv/bin/python -I banc/scenario_phase4.py <banc> <fichier du jeton> <fichier .env.local> <fichier de la branche> <base> <cellule> <sortie.json>

Sur une branche Neon créée pour l'essai, jamais sur une base de production. L'adresse de la branche vient de son propre
fichier (DATABASE_URL=…, en 0600), avec un mot de passe propre à la branche : une branche de Neon garde au départ celui
de la production, qui ouvre toutes les bases des clients ; il est changé sur la branche avant l'essai (seconde
relecture). Le script refuse l'hôte de la production et un mot de passe égal à celui de la production (comparés en
mémoire, jamais affichés). Il écrit dans la branche (le noyau, le retour arrière), y retire puis rend le droit
d'écriture (scripts/droits_neon.py) ; il pose l'adresse de la branche dans la cellule du banc (son seul secret). La
cellule porte le nom du propriétaire que la base garde (megga_reglages) : la copie refuse un autre propriétaire.

Les étapes, chacune chronométrée : la cellule sur « Neon » écrit deux tours ; le gel ; le droit d'écriture retiré ; la
migration (copie, vérification après une vraie restauration, bascule) ; le dégel et un tour sur l'option B (la
conversation continue) ; le gel ; le droit rendu ; le retour arrière ; le dégel et un tour sur Neon (tout ce qui a été
écrit sur l'option B y est) ; le gel final. Rien ne sort qu'on ne puisse publier : des étapes, des durées, des comptes.
"""

from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE))
sys.path.insert(0, str(RACINE / "banc"))
sys.path.insert(0, str(RACINE / "scripts"))

from sqlalchemy.engine import make_url  # noqa: E402

from aller_retour_neon import adresse  # noqa: E402
from droits_neon import changer, etat as droits  # noqa: E402


class Banc:
    def __init__(self, url: str, jeton: str, cellule: str):
        self.url, self.jeton, self.cellule = url.rstrip("/"), jeton, cellule

    def appel(self, action: str, corps: dict | None = None, delai: float = 200.0) -> dict:
        donnees = json.dumps(corps).encode() if corps is not None else None
        req = urllib.request.Request(f"{self.url}/p1/{action}?cellule={self.cellule}", data=donnees, method="POST" if corps is not None else "GET",
                                     headers={"authorization": f"Bearer {self.jeton}", "content-type": "application/json",
                                              # Cloudflare refuse le user-agent de urllib par défaut (erreur 1010).
                                              "user-agent": "banc-megga-phase4"})
        try:
            with urllib.request.urlopen(req, timeout=delai) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            return {"statut": e.code, "erreur": e.read(300).decode(errors="replace")}

    def attendre_migration(self, ident: str, finale: set[str], delai: float = 1800.0) -> tuple[dict, list]:
        journal, vu, t0 = [], None, time.monotonic()
        while time.monotonic() - t0 < delai:
            m = (self.appel("base").get("recopie") or {}).get("migration") or {}
            if m.get("id") != ident:  # la migration précédente : pas celle qu'on suit
                time.sleep(5)
                continue
            e = (m.get("etape"), bool(m.get("lance")), bool(m.get("rapport")))
            if e != vu:
                vu = e
                journal.append({"t_s": round(time.monotonic() - t0, 1), "etape": m.get("etape"), "lance": bool(m.get("lance"))})
            if m.get("etape") in finale and m.get("historise"):
                return m, journal
            time.sleep(5)
        raise SystemExit("migration trop longue")


def compte(reponse: dict) -> int | None:
    texte = str((reponse.get("corps") or {}).get("reponse") or "")
    return int(texte.split()[1]) if texte.startswith("Reçu ") else None


def branche_sure(fichier_env: str, fichier_branche: str, base: str) -> str:
    """L'adresse de la branche, sa base choisie ; refusée si elle vise l'hôte de la production ou en garde le mot de passe."""
    production = make_url(adresse(fichier_env).replace("postgres://", "postgresql://", 1))
    u = make_url(adresse(fichier_branche).replace("postgres://", "postgresql://", 1))
    point = lambda h: (h or "").lower().split(".")[0].removesuffix("-pooler")  # noqa: E731
    if point(u.host) == point(production.host):
        raise SystemExit("refus : l'hôte donné est celui de la production")
    if u.password == production.password:
        raise SystemExit("refus : la branche garde le mot de passe de la production ; le changer sur la branche d'abord")
    return u.set(drivername="postgresql+psycopg", database=base).render_as_string(hide_password=False)


def principal(argv: list[str]) -> dict:
    banc_url, fichier_jeton, fichier_env, fichier_branche, base, cellule, _ = argv[1:8]
    branche = branche_sure(fichier_env, fichier_branche, base)
    b = Banc(banc_url, Path(fichier_jeton).read_text().strip(), cellule)
    r: dict = {"date": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "cellule": cellule, "durees_s": {}, "etapes": {}}

    def chrono(nom, f):
        t = time.monotonic()
        sortie = f()
        r["durees_s"][nom] = round(time.monotonic() - t, 2)
        return sortie

    r["versions"] = b.appel("base").get("versions")
    chrono("droits_rendus_avant", lambda: changer(branche, base, retirer=False))
    b.appel("secrets", {"DATABASE_URL": branche})
    tours = [chrono(f"tour_neon_{i}", lambda i=i: b.appel("message", {"texte": f"tour {i} sur Neon"})) for i in range(2)]
    r["etapes"]["neon"] = {"comptes": [compte(t) for t in tours]}
    chrono("gel", lambda: b.appel("geler", {"raison": "phase 4 : migration"}))
    # Le nombre de sessions fermées : 0 si le gel a déjà arrêté le conteneur (pg_terminate_backend alors jamais appelé).
    r["etapes"]["sessions_fermees"] = chrono("droits_retires", lambda: changer(branche, base, retirer=True))
    r["etapes"]["droits_apres_retrait"] = droits(branche)
    t0 = time.monotonic()
    r["etapes"]["migrer"] = b.appel("migrer", {})
    m, journal = b.attendre_migration(r["etapes"]["migrer"].get("id"), {"basculee", "echec"})
    r["durees_s"]["migration"] = round(time.monotonic() - t0, 2)
    r["etapes"]["migration"] = {"etape": m.get("etape"), "raison": m.get("raison"), "copie": m.get("copie"), "verification": m.get("verification"), "journal": journal}
    if m.get("etape") != "basculee":
        return r
    chrono("degel_b", lambda: b.appel("degeler", {}))
    t = chrono("tour_option_b", lambda: b.appel("message", {"texte": "et sur l'option B ?"}))
    r["etapes"]["option_b"] = {"compte": compte(t), "base": {k: (b.appel("base").get("recopie") or {}).get(k) for k in ("active", "lignee", "temoins")}}
    chrono("gel_retour", lambda: b.appel("geler", {"raison": "phase 4 : retour arrière"}))
    chrono("droits_rendus", lambda: changer(branche, base, retirer=False))
    t0 = time.monotonic()
    r["etapes"]["revenir"] = b.appel("revenir", {})
    m, journal = b.attendre_migration(r["etapes"]["revenir"].get("id"), {"revenue", "echec"})
    r["durees_s"]["retour"] = round(time.monotonic() - t0, 2)
    r["etapes"]["retour"] = {"etape": m.get("etape"), "raison": m.get("raison"), "retour": m.get("retour"), "journal": journal}
    if m.get("etape") == "revenue":
        chrono("degel_neon", lambda: b.appel("degeler", {}))
        t = chrono("tour_neon_apres", lambda: b.appel("message", {"texte": "et de retour sur Neon ?"}))
        r["etapes"]["neon_apres"] = {"compte": compte(t)}
    chrono("gel_final", lambda: b.appel("geler", {"raison": "phase 4 : fin du scénario"}))
    return r


if __name__ == "__main__":
    if len(sys.argv) != 8:
        raise SystemExit(__doc__)
    try:
        sortie = principal(sys.argv)
    except SystemExit:
        raise
    except Exception as e:  # le type seul : un message pourrait citer une adresse
        raise SystemExit(f"échec : {type(e).__name__}") from None
    texte = json.dumps(sortie, ensure_ascii=False, indent=1)
    Path(sys.argv[7]).write_text(texte + "\n", encoding="utf-8")
    print(texte)
