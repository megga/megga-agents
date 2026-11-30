"""Phase 5 sur le banc (question 21) : la migration de l'atelier depuis une base fabriquée sur une branche Neon d'essai,
une restauration depuis un export, puis le retour arrière, par le vrai code de la porte (la classe Atelier et les outils
qu'elle emprunte), l'image de production (le service « atelier ») et la vraie plateforme (docs/base-cloudflare/phase-5.md).

    .venv/bin/python -I banc/scenario_phase5.py <banc> <fichier du jeton> <fichier .env.local> <fichier de la branche> <clé privée du banc> <sortie.json>

Sur une branche Neon d'essai, jamais sur une base de production : le script refuse l'hôte de la production et un mot de
passe égal au sien (comparés en mémoire, jamais affichés). Il crée sur la branche une base neuve, sans aucune donnée réelle,
et y fabrique un atelier : son propriétaire « megga », ses tables, un catalogue, deux abonnements, une recharge, un code de
parrainage, deux événements de Stripe au registre. Il pose l'adresse de cette base dans l'atelier du banc (son seul
secret), y retire puis rend le droit d'écriture (scripts/droits_neon.py). L'atelier du banc s'appelle « megga », comme en
production : le service de l'atelier exige ce propriétaire.

Les étapes, chacune chronométrée : l'atelier sur « Neon » sert la base fabriquée ; le gel ; le droit retiré ; la migration
(la copie, la vérification après une vraie restauration, la bascule) ; le dégel et l'atelier sur l'option B ; une écriture
(le catalogue) ; un export ; une restauration depuis cet export (sa clé de données ouverte ici, par la clé privée d'essai du
banc) ; le gel ; le droit rendu ; le retour arrière ; le dégel et l'atelier de nouveau sur Neon, l'écriture de l'option B
lue dans la branche ; le gel final. Rien ne sort qu'on ne puisse publier : des étapes, des durées, des comptes.
"""

from __future__ import annotations

import base64
import io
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

from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402
from sqlalchemy.exc import OperationalError  # noqa: E402
from sqlalchemy.pool import NullPool  # noqa: E402

from aller_retour_neon import adresse  # noqa: E402
from droits_neon import changer, etat as droits  # noqa: E402

PROPRIETAIRE = "megga"
CATALOGUE = {"devise": "CHF", "multiplicateur": 3,
             "forfaits": [{"id": "essentiel", "nom": "Essentiel", "prix_mensuel": 290, "conversations": 1000,
                           "recharge": {"conversations": 500, "prix": 120}}]}
# L'écriture faite sur l'option B : le même catalogue, un autre multiplicateur ; elle doit survivre à la restauration
# depuis l'export pris après elle, puis revenir chez « Neon » avec le retour arrière.
CATALOGUE_B = {**CATALOGUE, "multiplicateur": 4}


class Banc:
    def __init__(self, url: str, jeton: str):
        self.url, self.jeton = url.rstrip("/"), jeton

    def appel(self, action: str, corps: dict | None = None, delai: float = 200.0) -> dict:
        donnees = json.dumps(corps).encode() if corps is not None else None
        req = urllib.request.Request(f"{self.url}/p5/{action}", data=donnees, method="POST" if corps is not None else "GET",
                                     headers={"authorization": f"Bearer {self.jeton}", "content-type": "application/json",
                                              # Cloudflare refuse le user-agent de urllib par défaut (erreur 1010).
                                              "user-agent": "banc-megga-phase5"})
        try:
            with urllib.request.urlopen(req, timeout=delai) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            return {"statut": e.code, "erreur": e.read(300).decode(errors="replace")}

    def requete(self, chemin: str, methode: str = "GET", corps: dict | None = None) -> dict:
        return self.appel("requete", {"chemin": chemin, "methode": methode, "corps": corps})

    def attendre_service(self, delai: float = 480.0) -> float:
        """L'atelier jusqu'à ce que /sante réponde 200 (un démarrage à froid : une à trois minutes) ; rend la durée."""
        t0 = time.monotonic()
        while time.monotonic() - t0 < delai:
            if self.requete("/sante").get("statut") == 200:
                return round(time.monotonic() - t0, 1)
            time.sleep(5)
        raise SystemExit("l'atelier ne répond pas")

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

    def attendre_restauration(self, avant: int, delai: float = 1800.0) -> dict:
        """Jusqu'à ce que l'historique des restaurations s'allonge : rend la dernière (ok, durées, raison)."""
        t0 = time.monotonic()
        while time.monotonic() - t0 < delai:
            faites = self.appel("base").get("restaurations") or []
            if len(faites) > avant:
                return faites[-1]
            time.sleep(5)
        raise SystemExit("restauration trop longue")


def branche_sure(fichier_env: str, fichier_branche: str):
    """L'adresse de la branche ; refusée si elle vise l'hôte de la production ou en garde le mot de passe."""
    production = make_url(adresse(fichier_env).replace("postgres://", "postgresql://", 1))
    u = make_url(adresse(fichier_branche).replace("postgres://", "postgresql://", 1))
    point = lambda h: (h or "").lower().split(".")[0].removesuffix("-pooler")  # noqa: E731
    if point(u.host) == point(production.host):
        raise SystemExit("refus : l'hôte donné est celui de la production")
    if u.password == production.password:
        raise SystemExit("refus : la branche garde le mot de passe de la production ; le changer sur la branche d'abord")
    return u.set(drivername="postgresql+psycopg")


def base_neuve(branche, nom: str) -> str:
    """Crée la base `nom` sur la branche (aucune autre base n'est lue) ; rend son adresse."""
    # La base système « postgres », sinon « neondb » : jamais une base qui porte des données.
    for systeme in ("postgres", "neondb"):
        e = create_engine(branche.set(database=systeme).render_as_string(hide_password=False), isolation_level="AUTOCOMMIT",
                          poolclass=NullPool, hide_parameters=True)
        try:
            with e.connect() as c:
                c.execute(text(f'CREATE DATABASE "{nom}"'))
            return branche.set(database=nom).render_as_string(hide_password=False)
        except OperationalError:
            if systeme == "neondb":
                raise
        finally:
            e.dispose()
    raise SystemExit("base neuve impossible")


def fabriquer(url: str) -> dict:
    """Un atelier sans donnée réelle, par le code de l'atelier lui-même : ses tables et quelques lignes."""
    from atelier import tables
    from atelier.evenements import Evenements
    from atelier.forfaits import Abonnement, Abonnements
    from atelier.parrainage import Parrainages
    from noyau import stockage

    stockage.migrer(url)
    assert stockage.poser_proprietaire(url, PROPRIETAIRE) in (None, PROPRIETAIRE)
    tables.preparer(url)
    reglages = stockage.Reglages(url)
    reglages.ecrire("forfaits", CATALOGUE)
    ab = Abonnements(url)
    for client, statut in (("banc-un", "actif"), ("banc-deux", "essai")):
        ab.regler(client, Abonnement(forfait="essentiel", statut=statut, debut=time.strftime("%Y-%m-01", time.gmtime())))
    ab.recharger("banc-un", 500, 120, "stripe", reference="in_banc_1")
    Parrainages(url, reglages, ab).code("banc-un")
    ev = Evenements(url)
    maintenant = int(time.time())
    ev.noter("evt_banc_1", "checkout.session.completed", maintenant - 60, "lie")
    ev.noter("evt_banc_2", "invoice.paid", maintenant - 30, "recharge")
    return {"tables_de_l_atelier": len(tables.NOMS), "abonnements": 2, "recharges": 1, "evenements": 2}


def lire_catalogue(url: str) -> dict | None:
    """Le catalogue lu dans la base de la branche, en session de lecture seule."""
    from noyau import migration, stockage

    e = stockage.moteur(migration.en_lecture_seule(url))
    try:
        with e.connect() as c:
            brut = c.execute(text(f"SELECT valeur FROM \"{stockage.SCHEMA}\".megga_reglages WHERE cle = 'forfaits'")).scalar()
    finally:
        e.dispose()
    return json.loads(brut) if isinstance(brut, str) else brut


def principal(argv: list[str]) -> dict:
    banc_url, fichier_jeton, fichier_env, fichier_branche, privee, _ = argv[1:7]
    branche = branche_sure(fichier_env, fichier_branche)
    b = Banc(banc_url, Path(fichier_jeton).read_text().strip())
    nom = f"atelier_banc_{time.strftime('%Y%m%d%H%M', time.gmtime())}"
    r: dict = {"date": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "base": nom, "durees_s": {}, "etapes": {}}

    def chrono(etape, f):
        t = time.monotonic()
        sortie = f()
        r["durees_s"][etape] = round(time.monotonic() - t, 2)
        return sortie

    r["versions"] = b.appel("base").get("versions")
    url = chrono("base_neuve", lambda: base_neuve(branche, nom))
    r["etapes"]["fabrique"] = chrono("fabrique", lambda: fabriquer(url))
    # 1. Sur « Neon » : l'atelier du banc sert la base fabriquée.
    r["etapes"]["secrets"] = b.appel("secrets", {"DATABASE_URL": url})
    r["durees_s"]["demarrage_neon"] = b.attendre_service()
    r["etapes"]["neon"] = {"forfaits": b.requete("/atelier/forfaits"), "droits": droits(url)}
    # 2. Le gel, le droit retiré, la migration.
    t_gel = time.monotonic()
    r["etapes"]["gel"] = chrono("gel", lambda: b.appel("geler", {"raison": "phase 5 : migration de l'atelier du banc"}))
    r["etapes"]["sessions_fermees"] = chrono("droits_retires", lambda: changer(url, nom, retirer=True))
    r["etapes"]["droits_apres_retrait"] = droits(url)
    t0 = time.monotonic()
    r["etapes"]["migrer"] = b.appel("migrer", {})
    m, journal = b.attendre_migration(r["etapes"]["migrer"].get("id"), {"basculee", "echec"})
    r["durees_s"]["migration"] = round(time.monotonic() - t0, 2)
    r["etapes"]["migration"] = {"etape": m.get("etape"), "raison": m.get("raison"), "copie": m.get("copie"),
                                "verification": m.get("verification"), "journal": journal}
    if m.get("etape") != "basculee":
        return r
    # 3. Le dégel : l'atelier sur l'option B.
    chrono("degel_b", lambda: b.appel("degeler", {}))
    r["durees_s"]["demarrage_b"] = b.attendre_service()
    r["durees_s"]["gel_total"] = round(time.monotonic() - t_gel, 2)
    base_b = b.appel("base")
    r["etapes"]["option_b"] = {"forfaits": b.requete("/atelier/forfaits"),
                               "recopie": {k: (base_b.get("recopie") or {}).get(k) for k in ("active", "lignee", "temoins")},
                               "amorce": base_b.get("amorce"), "surveillance": base_b.get("surveillance"), "alertes": base_b.get("alertes")}
    # 4. Une écriture sur l'option B, puis un export, puis la restauration depuis cet export.
    r["etapes"]["ecriture_b"] = chrono("ecriture_b", lambda: b.requete("/atelier/forfaits", "PUT", CATALOGUE_B))
    x = chrono("export", lambda: b.appel("exporter", {"genre": "quotidien"}))
    r["etapes"]["export"] = {k: x.get(k) for k in ("cle", "octets", "lignes", "duree_s", "erreur")}
    if not x.get("cle"):
        return r
    from noyau import sauvegarde

    entete = base64.b64decode(b.appel("entete", {"cle": x["cle"]})["entete"])
    donnees = sauvegarde.ouvrir_enveloppe(sauvegarde.lire_entete(io.BytesIO(entete))[0], sauvegarde._lire_privee(privee)).hex()
    avant = len(b.appel("base").get("restaurations") or [])
    t0 = time.monotonic()
    r["etapes"]["restaurer"] = {k: v for k, v in b.appel("restaurer", {"export": x["cle"], "cle_donnees": donnees}).items() if k != "cle_donnees"}
    h = b.attendre_restauration(avant)
    r["durees_s"]["restauration"] = round(time.monotonic() - t0, 2)
    r["etapes"]["restauration"] = h
    r["durees_s"]["demarrage_apres_restauration"] = b.attendre_service()
    r["etapes"]["apres_restauration"] = {"forfaits": b.requete("/atelier/forfaits")}
    # 5. Le retour arrière : le gel, le droit rendu, le retour ; l'écriture de l'option B doit être dans la branche.
    chrono("gel_retour", lambda: b.appel("geler", {"raison": "phase 5 : retour arrière de l'atelier du banc"}))
    chrono("droits_rendus", lambda: changer(url, nom, retirer=False))
    t0 = time.monotonic()
    r["etapes"]["revenir"] = b.appel("revenir", {})
    m, journal = b.attendre_migration(r["etapes"]["revenir"].get("id"), {"revenue", "echec"})
    r["durees_s"]["retour"] = round(time.monotonic() - t0, 2)
    r["etapes"]["retour"] = {"etape": m.get("etape"), "raison": m.get("raison"), "retour": m.get("retour"), "journal": journal}
    if m.get("etape") == "revenue":
        chrono("degel_neon", lambda: b.appel("degeler", {}))
        r["durees_s"]["demarrage_neon_apres"] = b.attendre_service()
        r["etapes"]["neon_apres"] = {"forfaits": b.requete("/atelier/forfaits"),
                                     "multiplicateur_dans_la_branche": (lire_catalogue(url) or {}).get("multiplicateur")}
    chrono("gel_final", lambda: b.appel("geler", {"raison": "phase 5 : fin du scénario"}))
    r["etapes"]["fin"] = {k: b.appel("base").get(k) for k in ("gel", "alertes")}
    return r


if __name__ == "__main__":
    if len(sys.argv) != 7:
        raise SystemExit(__doc__)
    try:
        sortie = principal(sys.argv)
    except SystemExit:
        raise
    except Exception as e:  # le type seul : un message pourrait citer une adresse
        raise SystemExit(f"échec : {type(e).__name__}") from None
    texte = json.dumps(sortie, ensure_ascii=False, indent=1)
    Path(sys.argv[6]).write_text(texte + "\n", encoding="utf-8")
    print(texte)
