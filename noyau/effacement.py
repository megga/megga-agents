"""L'effacement d'une personne (plan de la base chez Cloudflare, docs/base-cloudflare/README.md, section 5.9).

Une seule procédure, sur les deux moteurs, en une transaction : toutes les lignes qui appartiennent à la personne
(`personne`, `partenaire`, `visiteur`, les règles qui la visent, et chez Agno `user_id` et ses sessions) sont effacées ;
son numéro dans la ligne d'un autre (`par`, `gestionnaire`) est vidé, la ligne reste. Sous SQLite, `secure_delete`
(posé sur chaque connexion, noyau/stockage.py) efface aussi les pages libérées.

La porte garde la demande dans le registre d'effacements de l'objet, sous une empreinte HMAC à clé, jamais sous le
numéro (porte/src/effacements.js). Après toute restauration (au démarrage d'une cellule de l'option B, après une
restauration à un instant donné, depuis un export, après un retour arrière), le registre est rejoué : chaque personne
de la base dont l'empreinte est au registre est effacée de nouveau (rejouer), mais seulement dans ses lignes d'avant la
demande (plus une marge de 5 minutes) : une personne effacée qui revient plus tard garde ce qu'elle a écrit depuis
(relecture de la phase 3). Chaque table a sa colonne d'heure (HEURES) ; une ligne sans heure connue est effacée. Une
session d'Agno continuée après cette heure garde ses tours d'après. Un blocage ou une inscription de partenaire posés
depuis la demande restent, sans marge (DU_GESTIONNAIRE) : un gestionnaire en a décidé après elle. Une base qui garde
une ligne d'elle d'avant la demande n'a pas encore été effacée (_d_avant) : ses états (megga_etats), qui résument
l'avant avec l'après, partent alors tous.

Une règle apprise « pour une personne » la nomme (packs/immobilier/travail.py) : elle part quand ce nom est l'un de
ceux que la base lui donne au premier effacement (contact, partenaire), sans tenir compte de la casse ni des espaces ;
ensuite, un nom pris depuis la demande ne compte plus, il peut être celui d'un autre.

Les identifiants des messages de Meta déjà traités (megga_vus, contre les webhooks renvoyés) ne nomment personne par une
colonne, mais chacun porte le numéro de son expéditeur. À l'effacement et au rejeu, ceux de la personne sont voilés
(stockage.Vus.voile) : son numéro n'y est plus, et un webhook renvoyé reste reconnu. Les retirer rouvrirait la porte à
un doublon de son dernier message, qui la ferait revenir dans la base. Ceux qui ont passé leur délai de garde, les siens
comme ceux des autres, s'en vont à l'effacement et à la fin du rejeu par la ligne de commande (la purge ordinaire ne
passe qu'une insertion sur 200). Le rejeu lui-même (rejouer) ne dépend jamais de l'heure : deux rejeux du même registre
donnent la même base.

Limite écrite : une mention de la personne dans le texte d'un autre (un gestionnaire qui cite son numéro dans un
message), ou une règle qui la nomme autrement (un surnom), n'est pas cherchée ; seules les colonnes qui la désignent
le sont.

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
import time

from sqlalchemy import Float, Integer, Numeric, delete, exists, func, insert, null, or_, select, update

from noyau import stockage

# Les colonnes qui désignent la personne à qui appartient une ligne : la ligne est effacée.
A_EFFACER: dict[str, tuple[str, ...]] = {
    "megga_contacts": ("personne",),
    "megga_bloques": ("personne",),
    "megga_partenaires": ("personne",),
    "megga_differes": ("personne",),
    "megga_etats": ("personne",),
    "megga_fil": ("personne",),
    "megga_entrants": ("personne",),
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
# Un numéro que le visiteur a tapé dans le formulaire du site : sans forme fixe (_tape_par).
TAPE = "telephone"
# Ce que l'état d'un autre (megga_etats, par clé) garde d'une personne, une liste ou un seul élément : l'élément est retiré.
# clé -> (où l'élément la désigne, son heure) : les biens partis à inscrire, puis l'envoi préparé, celui en route et la
# dernière issue (packs/immobilier/visiteurs.py, INSCRIPTIONS, PREPARE, EN_COURS et ISSUE) ; les visiteurs mis en relation et
# les demandes du site (même fichier) ; l'action qui attend un oui (packs/immobilier/annonces.py, retenir_envoi).
A_ELAGUER: dict[str, tuple[tuple[str, ...], str]] = {
    "envois_a_inscrire": (("vers",), "depuis"), "envoi_a_confirmer": (("numero",), "quand"),
    "envoi_en_cours": (("numero",), "quand"), "envoi_issue": (("numero",), "quand"),
    "contacts_visiteurs": (("personne",), "quand"), "demandes_site": ((TAPE,), "quand"),
    "a_confirmer": (("envoi.vers", "regle.personne"), "quand"),
}
CLE = re.compile(r"^[0-9a-f]{64}$")
# L'heure de chaque ligne, en secondes depuis 1970 : le rejeu daté n'efface que les lignes d'avant la demande.
HEURES: dict[str, str] = {
    "megga_contacts": "dernier_entrant", "megga_bloques": "quand", "megga_partenaires": "ajoute", "megga_differes": "quand",
    "megga_etats": "quand", "megga_fil": "quand", "megga_medias": "quand", "megga_rappels": "cree", "megga_regles": "cree",
    "megga_veilles": "cree", "megga_demandes": "cree", "megga_recherches": "cree", "megga_questions": "cree", "megga_releves": "note",
    "megga_vus": "quand", "megga_entrants": "quand",
}
# Les lignes écrites juste après la demande (un tour en route, un message regroupé) comptent encore comme d'avant.
MARGE_S = 300.0
# Ce qu'un gestionnaire pose lui-même sur une personne, daté sans marge : aucun tour de la personne ne l'écrit.
DU_GESTIONNAIRE = ("megga_bloques", "megga_partenaires")
# Un message reçu ou un tour d'après la demande peut porter une heure un peu plus tôt : tronquée à la seconde, et pour un
# message à l'horloge de Meta (noyau/whatsapp.py, ECART_META).
ECART_S = 2.0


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


def _heure(t):
    """La colonne d'heure d'une table, ou None."""
    col = HEURES.get(t.name) or ("created_at" if t.name.startswith("agno_") else None)
    if col is None or col not in t.c:
        return None
    # Une heure qui n'est pas un nombre de secondes (agno_traces la garde en texte) ne se compare pas : la ligne est
    # effacée sans limite, le choix prudent (seconde relecture de la phase 3).
    return t.c[col] if isinstance(t.c[col].type, (Integer, Float, Numeric)) else None


def _avant(t, avant: float | None):
    """La condition « ligne d'avant la demande » d'une table, ou None (pas de limite, ou une table sans heure)."""
    if avant is None or (heure := _heure(t)) is None:
        return None
    return or_(heure.is_(None), heure <= avant)


def _d_avant(c, tables: dict, personne: str, demande: float) -> bool:
    """La base garde-t-elle une ligne de la personne d'avant la demande ? Si oui, aucun effacement n'y a abouti : refusé, ou défait
    par une restauration."""
    for t in tables.values():
        conditions = _a_elle(t, personne)
        if conditions and (heure := _heure(t)) is not None:
            if c.execute(select(heure).where(or_(*conditions), heure < demande - ECART_S).limit(1)).first() is not None:
                return True
    return False


def _nom(x) -> str:
    """Un nom comparable : espaces resserrés, casse repliée."""
    return " ".join(str(x or "").split()).casefold()


def _noms(c, tables: dict, personne: str, demande: float | None) -> set[str]:
    """Les noms que la base donne à la personne (contact, partenaire) : ceux qu'une règle peut employer pour la viser. `demande` :
    seulement ceux d'avant cette heure ; elle a pu revenir sous le nom d'un autre."""
    noms: set[str] = set()
    for table in ("megga_contacts", "megga_partenaires"):
        t = tables.get(table)
        if t is not None and "nom" in t.c and "personne" in t.c:
            q = select(t.c.nom).where(t.c.personne == personne)
            if (borne := _avant(t, demande)) is not None:
                q = q.where(borne)
            noms.update(_nom(v) for (v,) in c.execute(q))
    return {n for n in noms if len(n) >= 2}


def _oublier_vus(c, vus) -> None:
    """Les identifiants de messages qui ont passé leur délai de garde s'en vont, ceux de tout le monde."""
    if vus is not None:
        c.execute(delete(vus).where(vus.c.quand < time.time() - stockage.Vus.GARDE))


def _voiler_vus(c, vus, personne: str, avant: float | None) -> int:
    """Les identifiants des messages de la personne (son numéro s'y lit : stockage.Vus.numeros) remplacés par leur voile,
    à la même heure. Rend leur nombre."""
    if vus is None:
        return 0
    q = select(vus.c.id, vus.c.quand)
    if (borne := _avant(vus, avant)) is not None:
        q = q.where(borne)
    siens = [(i, quand) for i, quand in c.execute(q) if personne in stockage.Vus.numeros(i)]
    for i, quand in siens:
        voile = stockage.Vus.voile(i)
        c.execute(delete(vus).where(vus.c.id.in_([i, voile])))
        c.execute(insert(vus).values(id=voile, quand=quand))
    return len(siens)


def _elements(valeur) -> list[dict]:
    """Ce que garde un état d'A_ELAGUER : une liste, ou un seul élément."""
    v = stockage._de_json(valeur) or []
    return v if isinstance(v, list) else [v]


def _designes(x: dict, chemins: tuple[str, ...]) -> list[tuple[str, str]]:
    """Ce qu'un élément garde à ces endroits (« vers », « envoi.vers ») : [(l'endroit, la valeur)]."""
    lus = []
    for chemin in chemins:
        v = x
        for cle in chemin.split("."):
            v = v.get(cle) if isinstance(v, dict) else None
        if isinstance(v, str) and v:
            lus.append((chemin, v))
    return lus


def _tape_par(ecrit: str, personne: str) -> bool:
    """Un numéro tapé à la main (« 079… », « 0041 79… », « +41 (0)79… ») est-il celui de la personne ? Ses neuf derniers chiffres
    en décident : l'indicatif manque souvent, et rien ne dit de quel pays."""
    chiffres = re.sub(r"\D", "", ecrit).lstrip("0")[-9:]
    return len(chiffres) >= 8 and personne.startswith("+") and personne.endswith(chiffres)


def _international(ecrit: str) -> str | None:
    """Le numéro tapé, au format +41…, un numéro sans indicatif étant suisse (comme numero_international, packs/immobilier/reseau.py) ;
    None s'il ne se lit pas."""
    n = re.sub(r"\(0\)|[^\d+]", "", ecrit)
    n = re.sub(r"^00", "+", n)
    n = "+41" + n[1:] if re.fullmatch(r"0\d{9}", n) else n
    return n if re.fullmatch(r"\+\d{8,15}", n) else None


def _vise(x: dict, chemins: tuple[str, ...], personne: str) -> bool:
    return any(_tape_par(v, personne) if chemin == TAPE else v == personne for chemin, v in _designes(x, chemins))


def _elaguer(c, etats, personne: str, avant: float | None) -> int:
    """Les éléments qui visent la personne, retirés des états d'A_ELAGUER ; l'heure de la ligne ne bouge pas. Rend leur nombre."""
    n = 0
    for cle, (chemins, heure) in A_ELAGUER.items() if etats is not None else ():
        for a, valeur in list(c.execute(select(etats.c.personne, etats.c.valeur).where(etats.c.cle == cle))):
            liste = _elements(valeur)
            restent = [x for x in liste if not _vise(x, chemins, personne) or (avant is not None and (x.get(heure) or 0) > avant)]
            if len(restent) < len(liste):
                n += len(liste) - len(restent)
                ligne = (etats.c.personne == a) & (etats.c.cle == cle)
                c.execute(update(etats).where(ligne).values(valeur=stockage._json(restent)) if restent else delete(etats).where(ligne))
    return n


def _de_la_personne(t, personne: str) -> list:
    """Les conditions « ligne de la personne » d'une table d'Agno : son user_id, ou une session à elle."""
    conditions = []
    if "user_id" in t.c:
        conditions.append(t.c.user_id == personne)
    if "session_id" in t.c:
        # Les sessions d'Agno s'appellent « <personne> » ou « <personne>:<heure> » (noyau/autour.py) ; substr
        # plutôt que LIKE, où « _ » et « % » d'un identifiant d'API seraient des jokers.
        prefixe = personne + ":"
        conditions.append(or_(t.c.session_id == personne, func.substr(t.c.session_id, 1, len(prefixe)) == prefixe))
    return conditions


def _a_elle(t, personne: str) -> list:
    """Les conditions « ligne à effacer avec la personne » d'une table ; aucune, si rien n'y est à elle."""
    conditions = [t.c[col] == personne for col in A_EFFACER.get(t.name, ()) if col in t.c]
    return conditions + (_de_la_personne(t, personne) if t.name.startswith("agno_") else [])


def _continuer(c, sessions, runs, siennes, avant: float) -> int:
    """Les sessions d'Agno ouvertes avant l'heure et continuées après : elles repartent de leur premier tour gardé, sans ce qu'elles
    disaient des tours effacés (les effacer emporterait les tours gardés, liés par leur clé étrangère). Rend leur nombre."""
    de_la_session = runs.c.session_id == sessions.c.session_id
    q = update(sessions).where(siennes, sessions.c.created_at <= avant, exists().where(de_la_session))
    depuis = select(func.min(runs.c.created_at)).where(de_la_session).scalar_subquery()
    return c.execute(q.values(created_at=depuis, summary=null(), session_data=null())).rowcount


def effacer(url: str, personne: str, avant: float | None = None, demande: float | None = None, rejeu: bool = False) -> dict[str, int]:
    """Efface une personne de toutes les tables, en une transaction. Rend, par table, le nombre de lignes effacées,
    vidées ou voilées (des comptes, jamais une valeur). `avant` (secondes) : seulement les lignes d'avant cette heure.
    `demande` (`avant` moins MARGE_S sans elle) : ce qu'un gestionnaire a posé depuis reste (DU_GESTIONNAIRE) ; après un premier
    effacement (_d_avant), une règle pour un autre dont la personne a pris le nom aussi. `rejeu` : le registre rejoué, où rien ne dépend
    de l'heure qu'il est (megga_vus n'y est pas purgée)."""
    personne = _valide(personne)
    if demande is None and avant is not None:
        demande = avant - MARGE_S
    e = stockage.moteur(url)
    comptes: dict[str, int] = {}
    # Les verrous des états d'A_ELAGUER, ceux que leur auteur prend (Etats.ensemble) : rien ne les réécrit entre-temps.
    with stockage.ecriture(e, *A_ELAGUER) as c:
        meta = stockage._tables(e, c)
        tables = {t.name: t for t in meta.sorted_tables}

        def compter(nom: str, n: int) -> None:
            if n:
                comptes[nom] = comptes.get(nom, 0) + n

        # Une règle « pour une personne » la désigne par le nom que lui donne le gestionnaire (packs/immobilier/travail.py),
        # jamais par son numéro : elle part avec la personne quand ce nom est l'un des siens (son nom de contact, son nom de
        # partenaire), lus avant que leurs lignes partent. La comparaison (casse, espaces) se fait ici, pareille sur les deux
        # moteurs (troisième relecture de la phase 3).
        jamais = demande is not None and _d_avant(c, tables, personne, demande)
        noms = _noms(c, tables, personne, None if jamais else demande)
        if noms and "megga_regles" in tables:
            r = tables["megga_regles"]
            q = select(r.c.id, r.c.qui).where(r.c.portee == "personne", r.c.qui.is_not(None))
            if (borne := _avant(r, avant)) is not None:
                q = q.where(borne)
            ids = [i for i, qui in c.execute(q) if _nom(qui) in noms]
            if ids:
                compter(r.name, c.execute(delete(r).where(r.c.id.in_(ids))).rowcount)
        # Les propositions des demandes de la personne (sans clé étrangère) partent avec elles.
        if "megga_demandes" in tables and "megga_propositions" in tables:
            d, p = tables["megga_demandes"], tables["megga_propositions"]
            q = select(d.c.id).where(d.c.partenaire == personne)
            if (borne := _avant(d, avant)) is not None:
                q = q.where(borne)
            compter(p.name, c.execute(delete(p).where(p.c.demande.in_(q))).rowcount)
        # Les traces de la personne (noyau/traces.py) : agno_traces ne la garde plus, son run_id mène à agno_runs ; une
        # trace d'avant la garde la porte encore en user_id ou session_id. Leurs spans partent d'abord (clé étrangère).
        if "agno_traces" in tables:
            tr = tables["agno_traces"]
            siennes = _de_la_personne(tr, personne)
            runs = tables.get("agno_runs")
            if runs is not None and "run_id" in runs.c and "run_id" in tr.c:
                q = select(runs.c.run_id).where(or_(*_de_la_personne(runs, personne)))
                if (borne := _avant(runs, avant)) is not None:
                    q = q.where(borne)
                siennes.append(tr.c.run_id.in_(q))
            if siennes:
                ids = select(tr.c.trace_id).where(or_(*siennes))
                if (borne := _avant(tr, avant)) is not None:
                    ids = ids.where(borne)
                # En sous-requête, pour les deux : les spans d'abord, tant que leurs traces sont là pour les désigner.
                if "agno_spans" in tables:
                    sp = tables["agno_spans"]
                    compter(sp.name, c.execute(delete(sp).where(sp.c.trace_id.in_(ids))).rowcount)
                compter(tr.name, c.execute(delete(tr).where(tr.c.trace_id.in_(ids))).rowcount)
        # Dans l'ordre des clés étrangères (agno_runs avant agno_sessions) : les tables qui en référencent d'autres d'abord.
        for t in reversed(meta.sorted_tables):
            if conditions := _a_elle(t, personne):
                if t.name == "agno_sessions" and avant is not None and "agno_runs" in tables:
                    compter(t.name, _continuer(c, t, tables["agno_runs"], or_(*conditions), avant))
                q = delete(t).where(or_(*conditions))
                limite = demande if t.name in DU_GESTIONNAIRE else None if jamais and t.name == "megga_etats" else avant
                if (borne := _avant(t, limite)) is not None:
                    q = q.where(borne)
                compter(t.name, c.execute(q).rowcount)
        for nom, colonnes in A_VIDER.items():
            t = tables.get(nom)
            if t is None:
                continue
            for col in colonnes:
                if col in t.c:
                    q = update(t).where(t.c[col] == personne)
                    if (borne := _avant(t, avant)) is not None:
                        q = q.where(borne)
                    compter(nom, c.execute(q.values({col: ""})).rowcount)
        compter("megga_etats", _elaguer(c, tables.get("megga_etats"), personne, avant))
        if not rejeu:
            _oublier_vus(c, tables.get("megga_vus"))
        compter("megga_vus", _voiler_vus(c, tables.get("megga_vus"), personne, avant))
    return comptes


def personnes(url: str) -> set[str]:
    """Toutes les personnes que la base désigne (les colonnes de A_EFFACER et A_VIDER, `user_id` chez Agno, les états
    d'A_ELAGUER, et le numéro que portent les identifiants de messages de megga_vus)."""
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
            if t.name == "megga_etats":
                for cle, (chemins, _) in A_ELAGUER.items():
                    for (v,) in c.execute(select(t.c.valeur).where(t.c.cle == cle)):
                        lus = [lu for x in _elements(v) for lu in _designes(x, chemins)]
                        vues.update(n for chemin, ecrit in lus if (n := _international(ecrit) if chemin == TAPE else ecrit))
            if t.name == "megga_vus":
                vues.update(n for (i,) in c.execute(select(t.c.id)) for n in stockage.Vus.numeros(i))
    return vues


def rejouer(url: str, cle: str, entrees) -> dict:
    """Le registre rejoué sur une base restaurée : chaque personne dont l'empreinte est au registre est effacée, dans ses
    lignes d'avant la demande (plus MARGE_S). `entrees` : [{e, quand (ms)}] ; une empreinte seule (sans heure) efface tout.
    Rend {personnes: combien de la base, effacees: combien au registre, lignes: le total des lignes touchées}.
    Le même registre rejoué sur la même base donne la même base, à toute heure."""
    registre: dict[str, float | None] = {}
    for x in entrees or []:
        e, quand = (x.get("e"), x.get("quand")) if isinstance(x, dict) else (x, None)
        if isinstance(e, str) and CLE.match(e):
            avant = float(quand) / 1000 + MARGE_S if isinstance(quand, (int, float)) and quand > 0 else None
            registre[e] = avant if e not in registre or registre[e] is None or avant is None else max(registre[e], avant)
    toutes = personnes(url) if registre else set()
    effacees, lignes = 0, 0
    for p in sorted(toutes):
        e = empreinte(cle, p)
        if e in registre:
            n = sum(effacer(url, p, registre[e], rejeu=True).values())
            effacees += 1 if n else 0
            lignes += n
    return {"personnes": len(toutes), "effacees": effacees, "lignes": lignes}


def principal(argv: list[str]) -> int:
    if len(argv) != 3 or argv[1] != "rejouer":
        print("usage : python -m noyau.effacement rejouer <DATABASE_URL> (le registre en JSON sur l'entrée standard)", file=sys.stderr)
        return 2
    registre = json.loads(sys.stdin.read() or "{}")
    stockage.preparer(argv[2])
    resume = rejouer(argv[2], str(registre.get("cle") or ""), registre.get("entrees") or registre.get("empreintes") or [])
    # Après le rejeu, qui ne dépend pas de l'heure : les identifiants de messages qui ont passé leur délai de garde.
    e = stockage.moteur(argv[2])
    with stockage.ecriture(e) as c:
        _oublier_vus(c, next((t for t in stockage._tables(e, c).sorted_tables if t.name == "megga_vus"), None))
    print(json.dumps({"evt": "effacements_rejoues", **resume}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(principal(sys.argv))
