"""L'effacement d'une personne (plan de la base chez Cloudflare, docs/base-cloudflare/README.md, section 5.9).

Une seule procédure, sur les deux moteurs, en une transaction : toutes les lignes qui appartiennent à la personne
(`personne`, `partenaire`, `visiteur`, les règles qui la visent, et chez Agno `user_id` et ses sessions) sont effacées ;
son numéro dans la ligne d'un autre (`par`, `gestionnaire`) est vidé, la ligne reste. Sous SQLite, `secure_delete`
(posé sur chaque connexion, noyau/stockage.py) efface aussi les pages libérées.

La porte garde la demande dans le registre d'effacements de l'objet, sous une empreinte HMAC à clé, jamais sous le
numéro (porte/src/effacements.js). Après toute restauration (au démarrage d'une cellule de l'option B, après une
restauration à un instant donné, depuis un export, après un retour arrière), le registre est rejoué : chaque personne
de la base dont l'empreinte est au registre est effacée de nouveau (rejouer).

Limite écrite : une mention de la personne dans le texte d'un autre (un gestionnaire qui cite son numéro dans un
message) n'est pas cherchée ; seules les colonnes qui la désignent le sont.

Ligne de commande (l'amorce, avant le lancement de Litestream ; le registre arrive sur l'entrée standard, jamais sur le
disque ni dans un environnement) :
  python -m noyau.effacement rejouer <DATABASE_URL>
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import sys

from sqlalchemy import delete, func, or_, select, update

from noyau import stockage

# Les colonnes qui désignent la personne à qui appartient une ligne : la ligne est effacée.
A_EFFACER: dict[str, tuple[str, ...]] = {
    "megga_contacts": ("personne",),
    "megga_bloques": ("personne",),
    "megga_partenaires": ("personne",),
    "megga_differes": ("personne",),
    "megga_etats": ("personne",),
    "megga_fil": ("personne",),
    "megga_medias": ("personne",),
    "megga_rappels": ("personne",),
    "megga_regles": ("personne", "qui"),  # la règle d'un gestionnaire, ou celle qui vise la personne
    "megga_veilles": ("personne",),
    "megga_demandes": ("partenaire",),
    "megga_recherches": ("partenaire",),
    "megga_questions": ("visiteur",),
}
# Les colonnes qui la nomment dans la ligne d'un autre : vidées, la ligne reste (le blocage d'un numéro par elle, la
# demande d'un partenaire qu'elle gérait).
A_VIDER: dict[str, tuple[str, ...]] = {
    "megga_bloques": ("par",),
    "megga_partenaires": ("par",),
    "megga_demandes": ("gestionnaire",),
    "megga_questions": ("gestionnaire",),
    "megga_releves": ("par",),
}
CLE = re.compile(r"^[0-9a-f]{64}$")


def empreinte(cle: str, personne: str) -> str:
    """L'empreinte d'une personne au registre : HMAC-SHA256 de son identifiant (tel que la base le garde), sous la clé
    de la cellule (32 octets en hexadécimal)."""
    if not CLE.match(cle or ""):
        raise ValueError("clé du registre invalide")
    return hmac.new(bytes.fromhex(cle), personne.encode("utf-8"), hashlib.sha256).hexdigest()


def _valide(personne: str) -> str:
    if not isinstance(personne, str) or not personne or len(personne) > stockage.PERSONNE:
        raise ValueError("personne : un identifiant de 1 à 80 caractères")
    return personne


def effacer(url: str, personne: str) -> dict[str, int]:
    """Efface une personne de toutes les tables, en une transaction. Rend, par table, le nombre de lignes effacées ou
    vidées (des comptes, jamais une valeur)."""
    personne = _valide(personne)
    e = stockage.moteur(url)
    comptes: dict[str, int] = {}
    with stockage.ecriture(e) as c:
        meta = stockage._tables(e, c)
        tables = {t.name: t for t in meta.sorted_tables}

        def compter(nom: str, n: int) -> None:
            if n:
                comptes[nom] = comptes.get(nom, 0) + n

        # Les propositions des demandes de la personne (sans clé étrangère) partent avec elles.
        if "megga_demandes" in tables and "megga_propositions" in tables:
            d, p = tables["megga_demandes"], tables["megga_propositions"]
            compter(p.name, c.execute(delete(p).where(p.c.demande.in_(select(d.c.id).where(d.c.partenaire == personne)))).rowcount)
        # Dans l'ordre des clés étrangères (agno_runs avant agno_sessions) : les tables qui en référencent d'autres d'abord.
        for t in reversed(meta.sorted_tables):
            conditions = [t.c[col] == personne for col in A_EFFACER.get(t.name, ()) if col in t.c]
            if t.name.startswith("agno_"):
                if "user_id" in t.c:
                    conditions.append(t.c.user_id == personne)
                if "session_id" in t.c:
                    # Les sessions d'Agno s'appellent « <personne> » ou « <personne>:<heure> » (noyau/autour.py) ; substr
                    # plutôt que LIKE, où « _ » et « % » d'un identifiant d'API seraient des jokers.
                    prefixe = personne + ":"
                    conditions.append(or_(t.c.session_id == personne, func.substr(t.c.session_id, 1, len(prefixe)) == prefixe))
            if conditions:
                compter(t.name, c.execute(delete(t).where(or_(*conditions))).rowcount)
        for nom, colonnes in A_VIDER.items():
            t = tables.get(nom)
            if t is None:
                continue
            for col in colonnes:
                if col in t.c:
                    compter(nom, c.execute(update(t).where(t.c[col] == personne).values({col: ""})).rowcount)
    return comptes


def personnes(url: str) -> set[str]:
    """Toutes les personnes que la base désigne (les colonnes de A_EFFACER et A_VIDER, et `user_id` chez Agno)."""
    e = stockage.moteur(url)
    vues: set[str] = set()
    with e.connect() as c:
        meta = stockage._tables(e, c)
        for t in meta.sorted_tables:
            colonnes = [*A_EFFACER.get(t.name, ()), *A_VIDER.get(t.name, ())]
            if t.name.startswith("agno_") and "user_id" in t.c:
                colonnes.append("user_id")
            for col in colonnes:
                if col in t.c:
                    vues.update(v for (v,) in c.execute(select(t.c[col]).distinct()) if isinstance(v, str) and v)
    return vues


def rejouer(url: str, cle: str, empreintes) -> dict:
    """Le registre rejoué sur une base restaurée : chaque personne dont l'empreinte est au registre est effacée.
    Rend {personnes: combien de la base, effacees: combien au registre, lignes: le total des lignes touchées}."""
    registre = {x for x in empreintes if isinstance(x, str) and CLE.match(x)}
    toutes = personnes(url) if registre else set()
    effacees, lignes = 0, 0
    for p in sorted(toutes):
        if empreinte(cle, p) in registre:
            effacees += 1
            lignes += sum(effacer(url, p).values())
    return {"personnes": len(toutes), "effacees": effacees, "lignes": lignes}


def principal(argv: list[str]) -> int:
    if len(argv) != 3 or argv[1] != "rejouer":
        print("usage : python -m noyau.effacement rejouer <DATABASE_URL> (le registre en JSON sur l'entrée standard)", file=sys.stderr)
        return 2
    registre = json.loads(sys.stdin.read() or "{}")
    stockage.preparer(argv[2])
    resume = rejouer(argv[2], str(registre.get("cle") or ""), registre.get("empreintes") or [])
    print(json.dumps({"evt": "effacements_rejoues", **resume}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(principal(sys.argv))
