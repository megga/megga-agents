"""La migration d'une cellule de Neon vers l'option B, et son retour arrière (plan de la base chez Cloudflare,
docs/base-cloudflare/README.md, section 6.2 ; phase 4).

Lancée par l'amorce dans le conteneur du service « migration » (noyau/amorce.py), jamais par le noyau :

  python -m noyau.migration copier <DATABASE_URL locale> <propriétaire>
  python -m noyau.migration verifier <DATABASE_URL locale>
  python -m noyau.migration revenir <DATABASE_URL locale> <propriétaire>

L'adresse Neon arrive par l'environnement (DATABASE_URL_NEON, posée par l'objet pour ce seul service), jamais en argument.
Le registre d'effacements et les empreintes attendues arrivent sur l'entrée standard (JSON). Le résumé sort en une ligne
JSON sur la sortie standard, lue par l'amorce ; un refus sort sur la sortie d'erreur, sa raison seule. Rien ne sort qu'on
ne puisse journaliser : des noms de tables, des comptes, des durées, jamais une adresse, une valeur ou une ligne (les
empreintes ne vont qu'à l'amorce, qui les remet à l'objet).

- copier : Neon en session `default_transaction_read_only` (vérifiée), le rôle sans aucun droit d'écriture (vérifié : le
  plan, 6.2, étape 2, le fait retirer au gel), la version des tables égale à celle de l'image ; les empreintes de Neon,
  puis l'export de Neon (un instantané REPEATABLE READ) importé au fil dans une base SQLite vide, sans rien en clair sur
  le disque ; les empreintes de la copie, identiques à celles de Neon sur toutes les tables, et 100 lignes tirées au
  hasard par table, égales ; puis le registre d'effacements rejoué (avant Litestream : une personne effacée n'entre jamais dans la recopie), et les empreintes
  attendues de la recopie.
- verifier : après une vraie restauration depuis R2 (l'amorce) : les empreintes de Neon, inchangées depuis la copie (le
  droit d'écriture toujours retiré) ; celles de la base restaurée, égales aux attendues ; et 100 lignes tirées au hasard
  par table, comparées valeur à valeur entre Neon et la base restaurée, par un autre chemin que les empreintes.
- revenir : le rôle Neon avec son droit d'écriture rendu (vérifié) ; les empreintes de la base de l'option B (restaurée
  et son registre rejoué par l'amorce), puis son export importé au fil dans Neon (tables vidées, une transaction,
  séquences remises : ADR-010), le registre rejoué sur Neon, et les empreintes de Neon, égales, plus 100 lignes au hasard.
"""

from __future__ import annotations

import contextlib
import decimal
import json
import os
import random
import sys
import threading
import time

from sqlalchemy import and_, func, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError

from noyau import effacement, stockage

# Une session Neon de lecture : le serveur refuse toute écriture, même une erreur de notre code.
LECTURE_SEULE = "-c default_transaction_read_only=on"
# Les droits d'écriture d'un rôle sur une table : retirés pendant la copie, rendus avant le retour arrière.
ECRITURE = ("INSERT", "UPDATE", "DELETE", "TRUNCATE")
# Ceux qu'exige le retour arrière (vider, remplir, verrouiller les tables) ; TRUNCATE n'y sert pas.
ECRITURE_RETOUR = {"INSERT", "UPDATE", "DELETE"}
LIGNES_AU_HASARD = 100


class Refus(Exception):
    """Une étape refusée ; sa raison est sûre à journaliser (aucune adresse, aucune valeur)."""


@contextlib.contextmanager
def chrono(durees: dict, nom: str):
    t = time.perf_counter()
    try:
        yield
    finally:
        durees[nom] = round(time.perf_counter() - t, 3)


def _postgres(url: str) -> str:
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


def adresse_neon() -> str:
    """L'adresse Neon de la cellule, donnée par l'objet au seul service « migration »."""
    url = _postgres(os.environ.get("DATABASE_URL_NEON", ""))
    if not url.startswith("postgresql+psycopg://"):
        raise Refus("DATABASE_URL_NEON : une base Postgres est attendue")
    return url


def en_lecture_seule(url: str) -> str:
    """La même adresse, en session de lecture seule ; une option déjà présente (celle de Neon pour un point d'accès)
    est gardée. Une adresse groupée de Neon (un hôte en « -pooler ») passe par le point d'accès direct de la même base :
    le regroupement (PgBouncer) peut refuser une option de session, et une session de lecture n'a rien à regrouper."""
    u = make_url(_postgres(url))
    hote = u.host or ""
    premier, _, reste = hote.partition(".")
    if premier.endswith("-pooler") and reste.endswith("neon.tech"):
        u = u.set(host=f"{premier.removesuffix('-pooler')}.{reste}")
    avant = u.query.get("options")
    if isinstance(avant, tuple):
        avant = " ".join(avant)
    options = " ".join(x for x in (avant, LECTURE_SEULE) if x)
    return u.update_query_dict({"options": options}).render_as_string(hide_password=False)


def verifier_lecture_seule(url: str) -> None:
    """La session et sa transaction en lecture seule (stockage.moteur ne garde aucune connexion d'une telle session : une
    connexion rendue au pool après un instantané y repartirait en lecture et écriture)."""
    with stockage.moteur(url).connect() as c:
        if c.execute(text("SHOW default_transaction_read_only")).scalar() != "on" or c.execute(text("SHOW transaction_read_only")).scalar() != "on":
            raise Refus("la session de lecture de Neon n'est pas en lecture seule")


def droits(url: str) -> dict[str, set[str]]:
    """Pour chaque table portable du schéma de nos tables : les droits d'écriture qu'y a le rôle de la session."""
    privileges = ", ".join(f"has_table_privilege(c.oid, '{d}')" for d in ECRITURE)
    with stockage.moteur(url).connect() as c:
        lignes = c.execute(text(f"SELECT c.relname, {privileges} FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                                "WHERE n.nspname = :s AND c.relkind IN ('r', 'p')"), {"s": stockage.SCHEMA}).all()
    return {nom: {d for d, oui in zip(ECRITURE, oui_non) if oui} for nom, *oui_non in lignes if stockage.portable(nom)}


def version_des_tables(url: str) -> int | None:
    """La version de nos tables (megga_schema), lue sans rien créer : None si la table manque."""
    e = stockage.moteur(url)
    with e.connect() as c:
        t = next((x for x in stockage._tables(e, c).sorted_tables if x.name == "megga_schema"), None)
        if t is None:
            return None
        v = c.execute(select(t.c.version).where(t.c.cle == "megga")).scalar()
    return int(v) if v is not None else None


def _chemin_sqlite(url: str) -> str:
    if not url.startswith("sqlite:////"):
        raise Refus("la base locale doit être une base SQLite à un chemin absolu")
    return url[len("sqlite:///"):]


def copier_au_fil(source: str, cible: str, proprietaire: str) -> int:
    """L'export de `source` importé dans `cible` au fil, par un tube : rien en clair sur le disque, et la place d'une seule
    base. L'import vérifie la ligne de fin (un export interrompu est refusé, et rien n'est changé dans la cible) et le
    propriétaire (ADR-010). Rend le nombre de lignes."""
    lecture, ecriture = os.pipe()
    resultat: dict = {}

    def exporter():
        try:
            with os.fdopen(ecriture, "w", encoding="utf-8") as f:
                resultat["exportees"] = stockage.exporter(source, f, proprietaire=proprietaire)
        except BaseException as e:  # noqa: BLE001 (relevée plus bas, dans le fil principal)
            resultat["erreur"] = e

    fil = threading.Thread(target=exporter, daemon=True)
    fil.start()
    try:
        with os.fdopen(lecture, "r", encoding="utf-8") as f:
            importees = stockage.importer(f, cible, proprietaire=proprietaire)
    except BaseException:
        # Le tube fermé, l'export s'arrête (BrokenPipeError). Une erreur de l'export est la vraie cause : elle passe devant.
        fil.join(timeout=120)
        erreur = resultat.get("erreur")
        if erreur is not None and not isinstance(erreur, BrokenPipeError):
            raise erreur from None
        raise
    fil.join()
    if "erreur" in resultat:
        raise resultat["erreur"]
    if resultat.get("exportees") != importees:
        raise Refus("lignes exportées et importées différentes")
    return importees


def _table_nommee(e, c, nom: str):
    return next((t for t in stockage._tables(e, c).sorted_tables if t.name == nom), None)


def _ligne(c, table, cle: list, valeurs: tuple) -> dict | None:
    """Une ligne lue par sa clé primaire ; un null JSON rendu JSON_NUL, comme l'export et les empreintes."""
    json_cols = stockage._colonnes_json(table)
    q = select(table, *[col.is_(None).label(f"__nul_{col.name}") for col in json_cols]).where(and_(*[col == v for col, v in zip(cle, valeurs)]))
    r = c.execute(q).mappings().first()
    if r is None:
        return None
    ligne = {col.name: r[col.name] for col in table.columns}
    for col in json_cols:
        if ligne[col.name] is None and not r[f"__nul_{col.name}"]:
            ligne[col.name] = stockage.JSON_NUL
    return ligne


def _valeur_egale(x, y) -> bool:
    if x is stockage.JSON_NUL or y is stockage.JSON_NUL:
        return x is y
    if isinstance(x, decimal.Decimal) or isinstance(y, decimal.Decimal):
        try:
            return decimal.Decimal(str(x)) == decimal.Decimal(str(y))
        except decimal.InvalidOperation:
            return False
    return x == y


def egales(a: dict, b: dict) -> bool:
    """Deux lignes de deux moteurs, comparées valeur à valeur par l'égalité de Python (un autre chemin que l'empreinte :
    1 et True, 5 et 5.0 se valent ; un texte, un JSON lu, une date se comparent tels quels). Une colonne NULL vaut une
    colonne absente (la colonne deleted_at qu'Agno 3.2 n'a que sous Postgres)."""
    a = {k: v for k, v in a.items() if v is not None}
    b = {k: v for k, v in b.items() if v is not None}
    return a.keys() == b.keys() and all(_valeur_egale(a[k], b[k]) for k in a)


def tirage(lignes, n: int, hasard: random.Random) -> list[tuple]:
    """`n` clés tirées au hasard, uniformément, en un passage et sans les garder toutes en mémoire (l'échantillonnage par
    réservoir) : une table de millions de lignes ne remplit pas la mémoire du conteneur (première relecture)."""
    reservoir: list[tuple] = []
    for i, ligne in enumerate(lignes):
        if i < n:
            reservoir.append(tuple(ligne))
        else:
            j = hasard.randint(0, i)
            if j < n:
                reservoir[j] = tuple(ligne)
    return reservoir


def lignes_au_hasard(url_a: str, url_b: str, nom: str, n: int = LIGNES_AU_HASARD, hasard: random.Random | None = None) -> dict:
    """`n` lignes de la table `nom` tirées au hasard dans `url_a`, cherchées par leur clé dans `url_b` et comparées.
    Rend {comparees, ecarts} ; une table absente de `url_b` compte ses lignes comme écarts."""
    hasard = hasard or random.SystemRandom()
    ea, eb = stockage.moteur(url_a), stockage.moteur(url_b)
    with ea.connect() as ca, eb.connect() as cb:
        ta, tb = _table_nommee(ea, ca, nom), _table_nommee(eb, cb, nom)
        if ta is None:
            return {"comparees": 0, "ecarts": 0}
        cle_a = list(ta.primary_key.columns)
        if tb is None:
            n_a = ca.execute(select(func.count()).select_from(ta)).scalar() or 0
            return {"comparees": 0, "ecarts": int(n_a)}
        cle_b = [tb.c[col.name] for col in cle_a]
        tirees = tirage(ca.execute(select(*cle_a).execution_options(yield_per=10_000)), n, hasard)
        ecarts = 0
        for k in tirees:
            la, lb = _ligne(ca, ta, cle_a, k), _ligne(cb, tb, cle_b, k)
            if la is None or lb is None or not egales(la, lb):
                ecarts += 1
    return {"comparees": len(tirees), "ecarts": ecarts}


def _rejouer(url: str, registre: dict) -> dict:
    entrees = registre.get("entrees") or []
    if not entrees:
        return {"effacees": 0, "lignes": 0}
    return effacement.rejouer(url, str(registre.get("cle") or ""), entrees)


def copier(local: str, proprietaire: str, registre: dict) -> dict:
    """La copie de Neon dans une base SQLite vide (plan, 6.2, étape 3). Rend le résumé, avec les empreintes de Neon et
    celles attendues de la recopie (après le rejeu du registre)."""
    durees: dict = {}
    if os.path.exists(_chemin_sqlite(local)):
        raise Refus("la base locale existe déjà : la copie part d'une base vide")
    source = en_lecture_seule(adresse_neon())
    verifier_lecture_seule(source)
    d = droits(source)
    if not d:
        raise Refus("aucune de nos tables dans la base Neon")
    ecrivables = sorted(n for n, x in d.items() if x)
    if ecrivables:
        raise Refus(f"le rôle Neon peut encore écrire dans {len(ecrivables)} table(s) : retirer son droit d'écriture avant la copie")
    version = version_des_tables(source)
    if version != stockage.SCHEMA_VERSION:
        raise Refus(f"base Neon à la version {version} des tables, image à la {stockage.SCHEMA_VERSION} : la laisser démarrer sur cette image avant la copie")
    with chrono(durees, "empreintes_neon"):
        neon = stockage.empreintes(source)
    with chrono(durees, "copie"):
        lignes = copier_au_fil(source, local, proprietaire)
    with chrono(durees, "empreintes_copie"):
        copie = stockage.empreintes(local)
    ecarts = stockage.comparer(neon, copie)
    if ecarts:
        raise Refus(f"la copie diffère de Neon dans {len(ecarts)} table(s) : {', '.join(ecarts[:5])}")
    # Des lignes tirées au hasard dans toutes les tables, avant le rejeu (qui en touchera certaines) : la copie égale à Neon
    # ligne à ligne, par un autre chemin que les empreintes.
    hasard: dict = {}
    with chrono(durees, "lignes_au_hasard"):
        for nom in sorted(n for n, x in neon.items() if x["lignes"]):
            hasard[nom] = lignes_au_hasard(source, local, nom)
    ecarts_hasard = sorted(n for n, h in hasard.items() if h["ecarts"])
    if ecarts_hasard:
        raise Refus(f"des lignes de la copie diffèrent de Neon dans {len(ecarts_hasard)} table(s) : {', '.join(ecarts_hasard[:5])}")
    with chrono(durees, "rejeu"):
        rejeu = _rejouer(local, registre)
    attendu = stockage.empreintes(local) if rejeu["lignes"] else copie
    return {"ok": True, "lignes": lignes, "tables": len(neon), "neon": neon, "attendu": attendu, "touchees": stockage.comparer(copie, attendu),
            "effacees": rejeu.get("effacees", 0), "ecarts": [], "comparees": sum(h["comparees"] for h in hasard.values()), "durees": durees}


def verifier(local: str, neon_attendu: dict, attendu: dict, touchees: list[str]) -> dict:
    """La réconciliation après une vraie restauration depuis R2 (plan, 6.2, étape 4) : `ecarts` liste les tables où Neon a
    changé depuis la copie, où la base restaurée diffère de l'attendu, ou dont une ligne tirée au hasard diffère."""
    durees: dict = {}
    _chemin_sqlite(local)
    source = en_lecture_seule(adresse_neon())
    verifier_lecture_seule(source)
    if any(droits(source).values()):
        raise Refus("le droit d'écriture du rôle Neon a été rendu pendant la migration : rien ne bascule")
    with chrono(durees, "empreintes_neon"):
        neon = stockage.empreintes(source)
    with chrono(durees, "empreintes_recopie"):
        recopie = stockage.empreintes(local)
    ecarts_neon = stockage.comparer(neon_attendu, neon)
    ecarts_recopie = stockage.comparer(attendu, recopie)
    hasard: dict = {}
    with chrono(durees, "lignes_au_hasard"):
        # Les tables que le rejeu du registre a touchées diffèrent de Neon par construction : leurs empreintes suffisent.
        for nom in sorted(set(neon) - set(touchees)):
            hasard[nom] = lignes_au_hasard(source, local, nom)
    ecarts_hasard = sorted(n for n, h in hasard.items() if h["ecarts"])
    return {"ok": True, "ecarts": sorted(set(ecarts_neon) | set(ecarts_recopie) | set(ecarts_hasard)), "ecarts_neon": ecarts_neon,
            "ecarts_recopie": ecarts_recopie, "ecarts_hasard": ecarts_hasard, "comparees": sum(h["comparees"] for h in hasard.values()),
            "tables": len(recopie), "lignes": sum(x["lignes"] for x in recopie.values()), "durees": durees}


def revenir(local: str, proprietaire: str, registre: dict) -> dict:
    """Le retour arrière (plan, 6.2, étape 8) : la base de l'option B (restaurée, son registre déjà rejoué par l'amorce)
    ramenée dans Neon, dans des tables vidées, en une transaction ; le registre rejoué sur Neon ; puis comparée."""
    durees: dict = {}
    if not os.path.exists(_chemin_sqlite(local)):
        raise Refus("base locale absente : rien à ramener")
    cible = adresse_neon()
    d = droits(cible)
    if not d:
        raise Refus("aucune de nos tables dans la base Neon")
    manquent = sorted(n for n, x in d.items() if not ECRITURE_RETOUR <= x)
    if manquent:
        raise Refus(f"le rôle Neon ne peut pas encore écrire dans {len(manquent)} table(s) : lui rendre son droit d'écriture avant le retour")
    with chrono(durees, "empreintes_locale"):
        source = stockage.empreintes(local)
    with chrono(durees, "copie"):
        lignes = copier_au_fil(local, cible, proprietaire)
    with chrono(durees, "rejeu"):
        rejeu = _rejouer(cible, registre)
    lecture = en_lecture_seule(cible)
    with chrono(durees, "empreintes_neon"):
        neon = stockage.empreintes(lecture)
    ecarts = stockage.comparer(source, neon)
    hasard: dict = {}
    with chrono(durees, "lignes_au_hasard"):
        for nom in sorted(n for n, x in source.items() if x["lignes"]):
            hasard[nom] = lignes_au_hasard(local, lecture, nom)
    ecarts_hasard = sorted(n for n, h in hasard.items() if h["ecarts"])
    return {"ok": True, "ecarts": sorted(set(ecarts) | set(ecarts_hasard)), "ecarts_empreintes": ecarts, "ecarts_hasard": ecarts_hasard,
            "comparees": sum(h["comparees"] for h in hasard.values()), "lignes": lignes, "tables": len(source),
            "effacees": rejeu.get("effacees", 0), "touchees": [], "durees": durees}


def _raison(e: BaseException) -> str:
    """La raison d'un refus, sûre à journaliser : la nôtre ; une erreur de la base, son type et sa contrainte ; une autre
    erreur, son type seul (le texte d'une erreur de connexion peut citer l'hôte)."""
    if isinstance(e, (Refus, ValueError)) and not isinstance(e, DBAPIError):
        return str(e)[:200]
    if isinstance(e, DBAPIError):
        return stockage.message(e)
    return type(e).__name__


def principal(argv: list[str]) -> int:
    action = argv[1] if len(argv) > 1 else ""
    try:
        entree = json.loads(sys.stdin.read() or "{}")
        if action == "copier" and len(argv) == 4:
            resume = copier(argv[2], argv[3], entree.get("registre") or {})
        elif action == "verifier" and len(argv) == 3:
            resume = verifier(argv[2], entree.get("neon") or {}, entree.get("attendu") or {}, entree.get("touchees") or [])
        elif action == "revenir" and len(argv) == 4:
            resume = revenir(argv[2], argv[3], entree.get("registre") or {})
        else:
            print(__doc__.split("Lancée par")[1].split("L'adresse")[0], file=sys.stderr)
            return 2
    except Exception as e:  # noqa: BLE001 (la raison seule sort, jamais la trace : elle peut citer une adresse)
        print(json.dumps({"evt": "migration_refus", "raison": _raison(e)}, ensure_ascii=False), file=sys.stderr, flush=True)
        return 1
    finally:
        for m in list(stockage._MOTEURS.values()):
            m.dispose()
    print(json.dumps({"evt": f"migration_{action}", **resume}, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(principal(sys.argv))
