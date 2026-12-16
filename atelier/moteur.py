"""Le journal du moteur, pour l'onglet Moteur du journal de la console (toile Console MEGGA, Journal.dc.html, 06.12.2026).

  GET /moteur   MEGGA : les événements du moteur de tous les clients, le plus récent d'abord, par pages de 50

Trois sources, lues sans réveiller aucun conteneur :
  installations  le journal du pilotage des installations hors Cloudflare (megga_pilotage, base de l'atelier)
  base           les gestes sur la base de chaque cellule, dont les exports automatiques (journal central de la porte)
  envois         les envois refusés par Meta, relevés dans chaque conteneur (journal central de la porte)

Paramètres (tous facultatifs) :
  page        1 et plus ; ramenée à la dernière page (PAGE_MAX au plus)
  resultats   ok, refuse, expire, séparés par des virgules (Réussi, Refusé, Expiré)
  genres      installations, base, envois
  depuis      AAAA-MM-JJ, le premier jour (de Zurich) inclus ; jusqua : le dernier, inclus
  clients     les entreprises choisies (identifiants, « :atelier » pour l'atelier) ; vide : aucune
  perimetre   le périmètre d'un membre limité à une liste (ses clients) ; membre : son identifiant, ses propres gestes
              passent aussi (comme le journal de l'équipe, console/src/lib/admin/journal.ts)

Rend {lignes, page, pages, total, par_page, jours, incomplet} : jours, le nombre d'événements de chaque jour de Zurich de la
page sur toute la sélection ; incomplet, les genres que la porte n'a pas pu donner (porte injoignable ou non réglée).
"""

from __future__ import annotations

import datetime as dt
import json
import math
import re
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Request

from .porte import PorteErreur
from .regles import Refus

PAR_PAGE = 50
# La porte rend 5 000 lignes au plus d'un coup (porte/src/journal.js, LIMITE_JOURNAL_MAX) : 100 pages de 50.
PAGE_MAX = 100
GENRES = ("installations", "base", "envois")
RESULTATS = ("ok", "refuse", "expire")
ZURICH = ZoneInfo("Europe/Zurich")
CLIENT = re.compile(r"^(:[a-z]{2,20}|[a-z0-9][a-z0-9-]{1,62})$")
MEMBRE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
JOUR = re.compile(r"^\d{4}-\d{2}-\d{2}$")
# La phrase d'un dépôt d'avant le 06.12.2026, d'où se relisent le genre et la version de l'ordre.
DEPOT_ANCIEN = re.compile(r"^(?:configuration, version (?P<v>\d+)|image (?P<i>\S+)), par (?P<r>\w+)$")


def debut_jour(jour: str) -> float:
    """Le premier instant (secondes) d'un jour de Zurich."""
    a, m, j = (int(x) for x in jour.split("-"))
    return dt.datetime(a, m, j, tzinfo=ZURICH).timestamp()


def lendemain(jour: str) -> str:
    return (dt.date.fromisoformat(jour) + dt.timedelta(days=1)).isoformat()


def jour_de(t: float) -> str:
    """Le jour de Zurich (AAAA-MM-JJ) d'un instant en secondes."""
    return dt.datetime.fromtimestamp(t, ZURICH).date().isoformat()


def iso(t: float) -> str:
    return dt.datetime.fromtimestamp(t, dt.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _liste(v: str | None, motif: re.Pattern | tuple, nom: str, maximum: int = 500) -> list[str] | None:
    if v is None:
        return None
    l = [x for x in v.split(",") if x]
    ok = (lambda x: x in motif) if isinstance(motif, tuple) else (lambda x: bool(motif.fullmatch(x)))
    if len(l) > maximum or not all(ok(x) for x in l):
        raise Refus(400, f"{nom} : une liste séparée par des virgules")
    return list(dict.fromkeys(l))


def _jour(v: str | None, nom: str) -> str | None:
    if v is None or v == "":
        return None
    try:
        if not JOUR.fullmatch(v):
            raise ValueError
        dt.date.fromisoformat(v)
    except ValueError:
        raise Refus(400, f"{nom} : un jour AAAA-MM-JJ") from None
    return v


def lire_filtres(q) -> dict:
    """Les paramètres de la requête, vérifiés : un paramètre mal formé est refusé (400), jamais ignoré."""
    brut = q.get("page") or "1"
    if not re.fullmatch(r"[0-9]{1,6}", brut) or int(brut) < 1:
        raise Refus(400, "page : 1 et plus")
    membre = q.get("membre")
    if membre is not None and not MEMBRE.fullmatch(membre):
        raise Refus(400, "membre : l'identifiant du compte d'un membre")
    depuis, jusqua = _jour(q.get("depuis"), "depuis"), _jour(q.get("jusqua"), "jusqua")
    return {
        "page": int(brut),
        "resultats": _liste(q.get("resultats"), RESULTATS, "resultats"),
        "genres": _liste(q.get("genres"), GENRES, "genres") or list(GENRES),
        "depuis": debut_jour(depuis) if depuis else None,
        "jusqu_a": debut_jour(lendemain(jusqua)) if jusqua else None,
        "clients": _liste(q.get("clients"), CLIENT, "clients"),
        "perimetre": (_liste(q.get("perimetre"), CLIENT, "perimetre") or []) if "perimetre" in q else None,
        "membre": membre,
    }


def de_pilotage(l: dict) -> dict:
    """Une ligne du journal du pilotage, au format commun. Une ligne d'avant le 06.12.2026 n'a que sa phrase (texte)."""
    try:
        donnees = json.loads(l["donnees"]) if l.get("donnees") else None
    except ValueError:
        donnees = None
    ok = l["resultat"] == "ok"
    return {"id": f"installations:{l['id']}", "t": l["quand"], "client": l["client"], "genre": "installations",
            "action": l["evenement"], "resultat": l["resultat"], "raison": None if ok else (l["detail"] or None),
            "qui": l.get("qui"), "detail": donnees, "texte": (l["detail"] or None) if ok else None, "numero": l["numero"]}


def de_porte(l: dict) -> dict:
    """Une ligne du journal central de la porte (quand en millisecondes)."""
    return {"id": f"{l['genre']}:{l['id']}", "t": l["quand"] / 1000, "client": l["client"], "genre": l["genre"],
            "action": l["action"], "resultat": l["resultat"], "raison": l.get("raison"), "qui": l.get("qui"),
            "detail": l.get("detail"), "texte": None, "numero": None}


def vie_des_ordres(evenements: list[dict]) -> dict[tuple[str, int], dict]:
    """La vie de chaque ordre d'après ses événements (le plus ancien d'abord) : genre, version, image, déposé quand et par
    qui, remis quand, son dernier état et quand. Une ligne d'avant le 06.12.2026 se relit dans sa phrase."""
    ordres: dict[tuple[str, int], dict] = {}
    for e in evenements:
        o = ordres.setdefault((e["client"], e["numero"]), {
            "numero": e["numero"], "genre": None, "version": None, "image": None, "depose": None, "par": None, "role": None,
            "remis": None, "etat": None, "etat_le": None})
        if e["evenement"] == "depose":
            try:
                d = json.loads(e["donnees"]) if e.get("donnees") else None
            except ValueError:
                d = None
            if d is None and (m := DEPOT_ANCIEN.match(e["detail"] or "")):
                d = {"genre": "config" if m["v"] else "image", "version": int(m["v"]) if m["v"] else m["i"], "role": m["r"]}
            o.update({k: (d or {}).get(k) for k in ("genre", "version", "image", "role")}, depose=iso(e["quand"]), par=e.get("qui"))
        elif e["evenement"] == "remis":
            o["remis"] = o["remis"] or iso(e["quand"])
        else:
            o["etat"], o["etat_le"] = e["evenement"], iso(e["quand"])
    return ordres


def monter(r: APIRouter, *, identite, megga, bd, canal, porte) -> None:
    journal = canal.journal

    async def lire_porte(params: dict) -> dict:
        return await porte.journal({k: v for k, v in params.items() if v is not None})

    def params_porte(f: dict, genres: list[str]) -> dict:
        ms = lambda t: str(int(round(t * 1000))) if t is not None else None  # noqa: E731
        return {"depuis": ms(f["depuis"]), "jusqua": ms(f["jusqu_a"]), "genres": ",".join(genres),
                "resultats": ",".join(f["resultats"]) if f["resultats"] is not None else None,
                "clients": ",".join(f["clients"]) if f["clients"] is not None else None,
                "perimetre": ",".join(f["perimetre"]) if f["perimetre"] is not None else None, "membre": f["membre"]}

    @r.get("/moteur")
    async def moteur(requete: Request, qui=Depends(identite)):
        megga(qui)
        f = lire_filtres(requete.query_params)
        sql = {k: f[k] for k in ("depuis", "jusqu_a", "clients", "perimetre", "membre", "resultats")}
        voulue = min(f["page"], PAGE_MAX)
        n = voulue * PAR_PAGE
        genres_porte = [g for g in f["genres"] if g != "installations"]
        incomplet: list[str] = []

        lignes, total = [], 0
        if "installations" in f["genres"]:
            lus, total = await bd(journal.lire_tous, n, **sql)
            lignes += [de_pilotage(l) for l in lus]
        lu_porte = None
        if genres_porte:
            if porte is None:
                incomplet += genres_porte
            else:
                try:
                    lu_porte = await lire_porte({**params_porte(f, genres_porte), "limite": str(n)})
                    lignes += [de_porte(l) for l in lu_porte.get("lignes") or []]
                    total += int(lu_porte.get("total") or 0)
                except PorteErreur:
                    incomplet += genres_porte

        pages = max(1, math.ceil(total / PAR_PAGE))
        page = min(voulue, pages)
        lignes.sort(key=lambda x: (x["t"], x["id"]), reverse=True)
        lignes = lignes[(page - 1) * PAR_PAGE:page * PAR_PAGE]

        # Le nombre de chaque jour de la page, sur toute la sélection : une seule lecture par source.
        jours = sorted({jour_de(x["t"]) for x in lignes})
        bornes = sorted({b for j in jours for b in (debut_jour(j), debut_jour(lendemain(j)))})
        comptes = [0] * max(0, len(bornes) - 1)
        if jours:
            if "installations" in f["genres"]:
                comptes = [a + b for a, b in zip(comptes, await bd(journal.compter, bornes, **sql))]
            if lu_porte is not None:
                try:
                    d = await lire_porte({**params_porte(f, genres_porte), "limite": "0",
                                          "bornes": ",".join(str(int(round(b * 1000))) for b in bornes)})
                    comptes = [a + int(b) for a, b in zip(comptes, d.get("tranches") or [])]
                except PorteErreur:
                    incomplet += genres_porte
        par_jour = {j: comptes[bornes.index(debut_jour(j))] for j in jours}

        # La vie des ordres de la page (déposé, par qui, remis, son dernier état), pour le dossier d'un ordre.
        paires = {(x["client"], x["numero"]) for x in lignes if x["genre"] == "installations" and x["numero"] is not None}
        ordres = vie_des_ordres(await bd(journal.des_ordres, paires)) if paires else {}
        sortie = []
        for x in lignes:
            t = x.pop("t")
            o = ordres.get((x["client"], x["numero"])) if x["numero"] is not None else None
            sortie.append({**x, "quand": iso(t), "ordre": o})
        return {"lignes": sortie, "page": page, "pages": min(pages, PAGE_MAX), "total": total, "par_page": PAR_PAGE,
                "jours": par_jour, "incomplet": sorted(set(incomplet))}
