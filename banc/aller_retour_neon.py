"""Phase 2 : l'aller et retour Neon, SQLite, Neon sur une branche Neon (plan de la base chez Cloudflare, section 7).

    .venv/bin/python -I banc/aller_retour_neon.py <fichier .env.local> <hôte de la branche> <base> <dossier> [sortie.json]

Sur une branche Neon créée pour l'essai, jamais sur la production :
  1. les empreintes de la base sur la branche, en session en lecture seule ;
  2. l'export de la branche (REPEATABLE READ, lecture seule), importé dans une base SQLite vide ;
  3. les empreintes de la base SQLite, comparées à celles de la branche ;
  4. l'export de la base SQLite (par VACUUM INTO), importé dans la branche (tables vidées, séquences remises) ;
  5. les empreintes de la branche, comparées à celles du début ;
  6. une insertion dans chaque table à clé auto-incrémentée de la branche, puis annulée : la clé tirée est au-dessus
     de la plus grande clé.

Les gardes : l'adresse de la production est lue dans le fichier sans jamais s'afficher, seul son hôte change pour celui
de la branche, et le script refuse un hôte égal à celui de la production. Rien ne sort qu'on ne puisse publier : des noms
de tables, des comptes, des durées, « identiques » ou non (jamais une ligne, une empreinte ou un paramètre). Les copies
locales (SQLite, exports) vivent dans `dossier`, lisibles du seul utilisateur, et sont effacées à la fin, même en échec.
"""

import json
import os
import shutil
import sys
import time
from pathlib import Path

from sqlalchemy import insert, text
from sqlalchemy.engine import make_url

LECTURE_SEULE = "-c default_transaction_read_only=on -c statement_timeout=120000"
AUTO_INCREMENTEES = ("megga_releves", "megga_regles", "megga_recharges")


def adresse(fichier: str) -> str:
    v = {}
    for l in open(fichier, encoding="utf-8"):
        if "=" in l and not l.lstrip().startswith("#"):
            k, x = l.split("=", 1)
            v[k.strip()] = x.strip().strip('"').strip("'")
    return v.get("DATABASE_URL_UNPOOLED") or v["DATABASE_URL"]


def sur_la_branche(production: str, hote: str, base: str) -> str:
    """L'adresse de la production, son hôte remplacé par celui de la branche et sa base choisie ; jamais affichée."""
    u = make_url(production.replace("postgres://", "postgresql://", 1))
    point = lambda h: (h or "").lower().split(".")[0].removesuffix("-pooler")  # noqa: E731 (le point d'accès, groupé ou non)
    if not hote or point(hote) == point(u.host):
        raise SystemExit("refus : l'hôte donné est celui de la production")
    return u.set(drivername="postgresql+psycopg", host=hote, database=base).render_as_string(hide_password=False)


def en_lecture_seule(url: str) -> str:
    u = make_url(url)
    return u.update_query_dict({"options": LECTURE_SEULE}).render_as_string(hide_password=False)


def verifier_lecture_seule(url: str) -> None:
    from noyau import stockage

    with stockage.moteur(url).connect() as c:
        if c.execute(text("SHOW default_transaction_read_only")).scalar() != "on":
            raise SystemExit("refus : la session de lecture n'est pas en lecture seule")


def preparer_atelier(url: str, tables: list[str]) -> None:
    """Les tables propres à l'atelier, que stockage.preparer ne crée pas (il ne connaît que celles d'un client) : créées
    dans la cible si l'export les nomme."""
    if {"megga_abonnements", "megga_recharges"} & set(tables):
        from atelier.forfaits import Abonnements

        Abonnements(url)
    if "megga_alertes_etats" in tables:
        from atelier.alertes import Etats

        Etats(url)


def chronometre(resultat: dict, nom: str):
    class C:
        def __enter__(self):
            self.t = time.perf_counter()

        def __exit__(self, *a):
            resultat["durees_s"][nom] = round(time.perf_counter() - self.t, 3)

    return C()


def principal(fichier_env: str, hote: str, base: str, dossier: Path) -> dict:
    from noyau import stockage

    branche = sur_la_branche(adresse(fichier_env), hote, base)
    lecture = en_lecture_seule(branche)
    verifier_lecture_seule(lecture)
    dossier.mkdir(mode=0o700, parents=True, exist_ok=False)  # un dossier neuf, au seul utilisateur
    os.umask(0o077)
    sqlite = f"sqlite:///{dossier / 'base.db'}"
    r: dict = {"date": time.strftime("%Y-%m-%d %H:%M:%S %Z"), "base": base, "durees_s": {}}
    try:
        with chronometre(r, "empreintes_branche"):
            debut = stockage.empreintes(lecture)
        r["tables"] = {t: {"lignes": e["lignes"]} for t, e in sorted(debut.items())}
        with chronometre(r, "export_branche"):
            r["lignes_exportees"] = stockage.exporter(lecture, dossier / "aller.jsonl", proprietaire=base)
        entete = json.loads(open(dossier / "aller.jsonl", encoding="utf-8").readline())
        r["tables_laissees"] = entete.get("ignorees", [])
        preparer_atelier(sqlite, entete.get("tables", []))
        with chronometre(r, "import_sqlite"):
            stockage.importer(dossier / "aller.jsonl", sqlite, proprietaire=base)
        with chronometre(r, "empreintes_sqlite"):
            ecarts = stockage.comparer(debut, stockage.empreintes(sqlite))
        r["ecarts_neon_sqlite"] = ecarts
        if ecarts:
            r["arret"] = "empreintes différentes entre la branche et SQLite : rien n'est réimporté dans la branche"
            return r
        with chronometre(r, "export_sqlite"):
            r["lignes_reexportees"] = stockage.exporter(sqlite, dossier / "retour.jsonl", proprietaire=base)
        with chronometre(r, "import_branche"):
            stockage.importer(dossier / "retour.jsonl", branche, proprietaire=base)
        with chronometre(r, "empreintes_branche_apres"):
            r["ecarts_neon_neon"] = stockage.comparer(debut, stockage.empreintes(lecture))
        # Une insertion dans chaque table à clé auto-incrémentée, puis annulée : elle doit réussir, au-dessus du maximum.
        e = stockage.moteur(branche)
        meta = stockage._tables(e)
        r["insertions"] = {}
        for nom in AUTO_INCREMENTEES:
            t = meta.tables.get(f"{stockage.SCHEMA}.{nom}")
            if t is None:
                r["insertions"][nom] = "table absente de cette base"
                continue
            valeurs = {c.name: (0 if c.type.python_type in (int, float) else "x") for c in t.columns if not c.nullable and not c.primary_key}
            with e.connect() as c:  # une transaction, annulée à la fin
                plus_grande = c.execute(text(f'SELECT max(id) FROM "{stockage.SCHEMA}"."{nom}"')).scalar() or 0
                cle = c.execute(insert(t).values(**valeurs).returning(t.c.id)).scalar()
                c.rollback()
            r["insertions"][nom] = {"reussie": True, "au_dessus_du_maximum": cle > plus_grande}
        return r
    finally:
        for moteur in [k for k in stockage._MOTEURS if str(dossier) in k]:
            stockage._MOTEURS.pop(moteur).dispose()
        shutil.rmtree(dossier, ignore_errors=True)
        r["copies_locales_effacees"] = not dossier.exists()


if __name__ == "__main__":
    if len(sys.argv) < 5:
        raise SystemExit(__doc__)
    try:
        sortie = principal(sys.argv[1], sys.argv[2], sys.argv[3], Path(sys.argv[4]))
    except SystemExit:
        raise
    except Exception as e:  # le type seul : un message d'erreur de la base pourrait citer une valeur
        raise SystemExit(f"échec : {type(e).__name__}") from None
    texte = json.dumps(sortie, ensure_ascii=False, indent=1)
    if len(sys.argv) > 5:
        Path(sys.argv[5]).write_text(texte + "\n", encoding="utf-8")
    print(texte)
