"""L'atelier d'essai local de l'admin MEGGA : le vrai atelier (`atelier.app.creer`) sur SQLite, devant une porte simulée.

La porte invente l'activité, les alertes, les clés et deux conversations fictives de six clients (l'atelier ne les rend qu'au
client lui-même : MEGGA n'en lit jamais), sur les modèles
de FaussePorte (tests/test_lot5.py), PorteSuivie (tests/test_suivi.py) et PorteAuxCles (tests/test_lot6_api.py).
L'un d'eux tourne hors Cloudflare : son pilote inventé envoie des relevés signés par `noyau.pilotage.entetes`,
comme `releve_signe` (tests/test_lot6_pilote.py). Il ne sert qu'au développement et aux essais de bout en bout ;
aucun nom de vrai client n'y figure. Le moteur n'est pas modifié.

Environnement :
  ATELIER_JETON    obligatoire : le jeton de MEGGA (l'ADMIN_TOKEN de l'atelier), celui que la console présente
  ATELIER_DONNEES  facultatif : son dossier (par défaut console/.donnees/atelier-essai, base sqlite:///…/atelier.db)

Lancement, depuis console/ : `ATELIER_JETON=… ../.venv/bin/python -m uvicorn atelier_essai:app --app-dir agents --host 127.0.0.1 --port 8198`
"""

from __future__ import annotations

import base64
import json
import logging
import os
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import parse_qsl

import httpx
from agno.models.base import Model
from agno.models.response import ModelResponse
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from atelier.app import creer
from atelier.porte import PorteErreur
from noyau import pilotage
from noyau.config import SANS_WHATSAPP_SCHEMA

journal = logging.getLogger("megga.console.atelier-essai")

HOTE = "127.0.0.1"  # jamais ailleurs : uvicorn se lance avec --host 127.0.0.1
DOSSIER = Path(__file__).resolve().parent.parent / ".donnees" / "atelier-essai"
JOUR = 86400
RELEVE_CHAQUE = 60  # le pilote d'une installation relève chaque minute ; au-delà de 5 minutes, elle serait silencieuse

# Les six clients fictifs, créés par l'atelier lui-même d'après un modèle par métier, comme MEGGA le ferait.
CLIENTS = (
    {"gabarit": "generaliste", "nom_agent": "Lou",
     "client": {"id": "boulangerie-essai", "entreprise": "Boulangerie des Essais", "zone": "europe", "numero_id": "100000000000011"}},
    {"gabarit": "generaliste", "nom_agent": "Max",
     "client": {"id": "garage-essai", "entreprise": "Garage des Essais", "zone": "europe", "numero_id": "100000000000012"}},
    {"gabarit": "immobilier", "nom_agent": "Léa",
     "client": {"id": "agence-essai", "entreprise": "Agence des Essais", "zone": "europe", "numero_id": "100000000000013"}},
    {"gabarit": "generaliste", "nom_agent": "Noé", "client": {"id": "chalet-essai", "entreprise": "Chalet des Essais", "zone": "client"}},
    {"gabarit": "generaliste", "nom_agent": "Zoé",
     "client": {"id": "fleuriste-essai", "entreprise": "Fleuriste des Essais", "zone": "europe", "numero_id": "100000000000014"}},
    {"gabarit": "generaliste", "nom_agent": "Tom",
     "client": {"id": "librairie-essai", "entreprise": "Librairie des Essais", "zone": "europe", "numero_id": "100000000000015"}},
)
CHALET = "chalet-essai"
INJOIGNABLES = {"fleuriste-essai"}  # en service, mais son conteneur ne répond plus : la porte rend 503 à tout suivi
BROUILLONS = {"librairie-essai"}  # jamais mis en service : un brouillon, inconnu de la porte
# Le pays de chacun, pour la carte du monde ; la librairie n'en a pas.
PAYS = {"boulangerie-essai": "CH", "garage-essai": "FR", "agence-essai": "ES", "chalet-essai": "CH", "fleuriste-essai": "AE"}
# Deux forfaits et quatre abonnements : un actif, un en retard, un en essai, un à l'année ; le fleuriste et la librairie n'en ont pas.
FORFAITS = {"devise": "USD", "multiplicateur": 3, "forfaits": [
    {"id": "essentiel", "nom": "Essentiel", "prix_mensuel": 290, "conversations": 200, "remise_annuelle": 20,
     "recharge": {"conversations": 100, "prix": 120}},
    {"id": "pro", "nom": "Pro", "prix_mensuel": 790, "conversations": 600, "remise_annuelle": 20,
     "recharge": {"conversations": 250, "prix": 290}}],
    "proposes": ["essentiel", "pro"]}
ABONNEMENTS = {
    "boulangerie-essai": {"forfait": "essentiel", "statut": "actif", "seuil_recharge": 60},
    "garage-essai": {"forfait": "pro", "statut": "retard"},
    "agence-essai": {"forfait": "essentiel", "statut": "essai"},
    "chalet-essai": {"forfait": "pro", "statut": "actif", "rythme": "annuel"},
}
# Un seul modèle a son tarif : le secours (deepseek-v4-pro), la voix et l'écoute sortent « sans tarif ».
TARIFS = {"devise": "USD", "modeles": {"claude-sonnet-5-5": {"entree": 3, "sortie": 15, "cache_lecture": 0.3, "cache_ecriture": 3.75}}}

# Ce que fait chaque agent en un jour ; le suivi d'une période en est le multiple. personnes et rappels : sur toute période.
# dits : les vocaux dits, chacun un voix_caracteres au journal du noyau (noyau/autour.py) ; voix : leurs caractères.
PAR_JOUR = {
    "boulangerie-essai": {"tours": 14, "tours_api": 2, "secours": 0, "personnes": 2, "rappels": 1, "voix": 1800, "entendus": 2, "dits": 1},
    "garage-essai": {"tours": 9, "tours_api": 0, "secours": 1, "personnes": 4, "rappels": 0, "voix": 0, "entendus": 1, "dits": 0},
    "agence-essai": {"tours": 6, "tours_api": 0, "secours": 0, "personnes": 3, "rappels": 2, "voix": 0, "entendus": 0, "dits": 0},
    "chalet-essai": {"tours": 4, "tours_api": 1, "secours": 0, "personnes": 2, "rappels": 0, "voix": 0, "entendus": 0, "dits": 0},
}

# Deux conversations fictives, les mêmes pour chaque client (aucun vrai numéro) : lues seulement au nom du client.
CONVERSATIONS = {
    "+41790000001": [("recu", "Bonjour, êtes-vous ouverts dimanche ?"), ("envoye", "Bonjour ! Oui, de 8 h à 12 h.")],
    "api:caisse:ticket-42": [("recu", "Le client demande un devis."), ("envoye", "Je lui envoie le devis tout de suite.")],
}

# Le journal du noyau : (genre, il y a combien d'heures, détail). Seul le garage a des échecs.
ECHECS = {
    "garage-essai": (("tour_echec", 2, "RuntimeError"), ("envoi_refuse", 5, "131047"), ("tour_echec", 30, "TimeoutError"),
                     ("tour_echec", 220, "RuntimeError")),
}

# Les pannes du conteneur, gardées par la porte : (quoi, il y a combien de minutes, message, résolue il y a combien de minutes).
PANNES = {
    "garage-essai": (("demarrage", 180, "secret manquant", 150), ("transmission", 40, "conteneur arrêté", None)),
    "fleuriste-essai": (("transmission", 25, "conteneur injoignable", None),),
}


@dataclass
class ModeleEssai(Model):
    """Le modèle de l'atelier d'essai (l'essai d'une version, l'agent d'accueil) : il répond sans réseau ni clé."""

    id: str = "essai"
    name: str = "Essai"
    provider: str = "essai"

    def _repondre(self, messages):
        des_gens = [m for m in (messages or []) if getattr(m, "role", "") == "user"]
        texte = str(getattr(des_gens[-1], "content", "") or "") if des_gens else ""
        if texte == "ESSAI-PANNE":  # les essais de bout en bout simulent ainsi une panne du modèle
            raise RuntimeError("panne simulée du modèle d'essai")
        reponse = f"Bien reçu\u00a0: «\u00a0{texte}\u00a0». Je transmets à l'équipe."
        # Il compte les messages de la conversation qu'il voit : les essais vérifient ainsi qu'il s'en souvient.
        if len(des_gens) > 1:
            reponse += f" C'est votre {len(des_gens)}e message."
        return ModelResponse(role="assistant", content=reponse)

    def invoke(self, messages=None, **kw):
        return self._repondre(messages)

    async def ainvoke(self, messages=None, **kw):
        return self._repondre(messages)

    def invoke_stream(self, messages=None, **kw):
        yield self._repondre(messages)

    async def ainvoke_stream(self, messages=None, **kw):
        yield self._repondre(messages)

    def _parse_provider_response(self, response, **kw):
        return response

    def _parse_provider_response_delta(self, response):
        return response


class Disque:
    """Ce que la porte (son annuaire, les clés de ses conteneurs) et l'installation (son pilote) gardent d'une relance
    à l'autre, comme l'annuaire D1 de la vraie porte : un fichier JSON, écrit à côté puis remplacé."""

    def __init__(self, fichier: Path):
        self.fichier = fichier
        try:
            self.donnees: dict = json.loads(fichier.read_text())
        except (FileNotFoundError, json.JSONDecodeError):
            self.donnees = {}

    def section(self, nom: str) -> dict:
        return self.donnees.setdefault(nom, {})

    def garder(self) -> None:
        provisoire = self.fichier.with_suffix(".tmp")
        provisoire.write_text(json.dumps(self.donnees, ensure_ascii=False, indent=1))
        os.replace(provisoire, self.fichier)


def jetons(fournisseur: str, tours: int) -> dict:
    return {"fournisseur": fournisseur, "tours": tours, "entree": 2600 * tours, "sortie": 380 * tours,
            "cache_lecture": 9200 * tours, "cache_ecriture": 700 * tours}


def echecs(ident: str, maintenant: float) -> list[dict]:
    return [{"quand": maintenant - h * 3600, "genre": g, "detail": d} for g, h, d in ECHECS.get(ident, ())]


def activite(ident: str, depuis: float, maintenant: float) -> dict:
    """L'activité d'une période, de la forme de noyau/suivi.py (resumer)."""
    jours = max(1, round((maintenant - depuis) / JOUR))
    j = PAR_JOUR[ident]
    tours, secours = j["tours"] * jours, j["secours"] * jours
    modeles = {"claude-sonnet-5-5": jetons("anthropic", tours - secours)}
    if secours:
        modeles["deepseek-v4-pro"] = jetons("deepseek", secours)
    notes: dict[str, dict] = {}
    for a in echecs(ident, maintenant):
        if a["quand"] >= depuis:
            n = notes.setdefault(a["genre"], {"nombre": 0, "quantite": 0.0})
            n["nombre"] += 1
            n["quantite"] += 1
    if j["dits"]:  # le moteur ne note pas vocal_dit : un voix_caracteres par vocal dit, quantité ses caractères
        notes["voix_caracteres"] = {"nombre": j["dits"] * jours, "quantite": float(j["voix"] * jours)}
    if j["entendus"]:
        notes["vocal_entendu"] = {"nombre": j["entendus"] * jours, "quantite": float(j["entendus"] * jours)}
    # Ce que la personne a attendu, comme le relevé (releves) : jusqu'aux coches bleues, jusqu'à la réponse.
    delais = {"lecture": {"nombre": tours, "moyenne": 2.0, "mediane": 1.5, "p95": 4.0},
              "reponse": {"nombre": tours, "moyenne": 7.5, "mediane": 6.0, "p95": 18.0}, "lentes": 0}
    return {"depuis": depuis, "tours": tours, "tours_en_echec": notes.get("tour_echec", {}).get("nombre", 0), "secours": secours,
            "personnes": j["personnes"], "tours_api": j["tours_api"] * jours, "derniere_activite": maintenant - 600,
            "modeles": modeles, "journal": notes, "delais": delais, "rappels_en_attente": j["rappels"]}


def conteneur(ident: str, maintenant: float) -> dict:
    """L'état du conteneur dans l'annuaire : ses pannes (en millisecondes, comme la porte) ; arrêté si l'une dure."""
    ms = maintenant * 1000
    pannes = [{"quand": ms - m * 60_000, "quoi": q, "message": t, "resolue": None if r is None else ms - r * 60_000}
              for q, m, t, r in PANNES.get(ident, ())]
    return {"demarre": all(p["resolue"] for p in pannes), "alertes": pannes}


# Le journal central de la porte (porte/src/journal.js) : quelques gestes sur la base et envois refusés par Meta, en heures
# avant maintenant : (heures, client, genre, action, resultat, raison, detail).
JOURNAL_PORTE = (
    (0.5, "boulangerie-essai", "envois", "envoi_refuse", "refuse", "Re-engagement message",
     {"code": "131047", "message": "Re-engagement message"}),
    (3, "garage-essai", "base", "geler", "ok", None, {"raison": "maintenance"}),
    (3.5, "agence-essai", "base", "geler", "refuse", "Code pas encore à jour.", None),
    (26, "chalet-essai", "envois", "envoi_refuse", "refuse", "Generic user error", {"code": "135000", "message": "Generic user error"}),
    (27, "boulangerie-essai", "base", "exporter", "ok", None, {"genre": "quotidien", "octets": 1_200_000}),
)


class PorteEssai:
    """La porte simulée : l'annuaire et ses mises en service (FaussePorte), le suivi des conteneurs (PorteSuivie),
    les clés des logiciels gardées en empreinte (PorteAuxCles)."""

    def __init__(self, disque: Disque):
        self.disque = disque
        self.annuaire: dict[str, int] = disque.section("annuaire")
        self.gardees: dict[str, list] = disque.section("cles")

    async def activer(self, conf, version):
        self.annuaire[conf.id] = version
        self.disque.garder()
        return {"ok": True, "redemarre": True}

    async def etats(self, ident=None):
        maintenant = time.time()
        return {c: {"id": c, "actif": 1, "version": v, "conteneur": conteneur(c, maintenant)}
                for c, v in self.annuaire.items() if ident in (None, c)}

    async def suivi(self, ident, chemin="", **params):
        """Comme la vraie porte : un client absent de l'annuaire, 404 ; un conteneur qui ne répond pas, 503."""
        if ident not in self.annuaire:
            raise PorteErreur(404, "client inconnu")
        if ident in INJOIGNABLES:
            raise PorteErreur(503, json.dumps({"erreur": "conteneur injoignable"}))
        maintenant = time.time()
        if chemin == "":
            return activite(ident, float(params.get("depuis") or 0), maintenant)
        if chemin == "/conversations":
            return {"conversations": [{"personne": p, "messages": len(m), "derniere": maintenant - 600 * (i + 1)}
                                      for i, (p, m) in enumerate(CONVERSATIONS.items())]}
        if chemin.startswith("/conversations/"):
            personne = chemin.removeprefix("/conversations/")
            return {"personne": personne, "messages": [{"quand": maintenant - 700 + 30 * k, "sens": s, "genre": "texte", "texte": t}
                                                       for k, (s, t) in enumerate(CONVERSATIONS.get(personne, []))]}
        if chemin == "/alertes":
            return {"alertes": [a for a in echecs(ident, maintenant) if a["quand"] >= float(params.get("depuis") or 0)]}
        raise PorteErreur(404, "introuvable")

    async def releves(self, jours):
        """Le relevé chiffré de l'annuaire (porte/src/releves.js, lireReleves) : un jour de PAR_JOUR par jour de la période,
        les échecs de son jour ; un conteneur injoignable n'a jamais rangé de relevé (silencieux), une panne qui dure se voit."""
        maintenant = time.time()
        debut = int(maintenant // JOUR) * JOUR
        clients = []
        for c, v in self.annuaire.items():
            if c not in PAR_JOUR:
                clients.append({"id": c, "zone": "europe", "actif": 1, "version": v, "etat": None, "releve_le": None, "jours": {}})
                continue
            par_jour = {}
            for k in range(jours):
                d = debut - (jours - 1 - k) * JOUR
                a = activite(c, maintenant - JOUR, maintenant)
                a["tours_en_echec"] = sum(1 for e in echecs(c, maintenant) if e["genre"] == "tour_echec" and d <= e["quand"] < d + JOUR)
                a["delais"] = {"lecture": {"nombre": a["tours"], "moyenne": 2.0, "mediane": 1.5, "p95": 4.0},
                               "reponse": {"nombre": a["tours"], "moyenne": 7.5, "mediane": 6.0, "p95": 18.0}, "lentes": 0}
                a["outils"] = {"rappeler": {"appels": 2, "echecs": 0, "duree": 0.4, "mesures": 2}} if a["tours"] else {}
                par_jour[time.strftime("%Y-%m-%d", time.gmtime(d))] = {k2: a[k2] for k2 in
                    ("tours", "tours_api", "tours_en_echec", "secours", "personnes", "modeles", "journal", "delais", "outils")}
            etat = conteneur(c, maintenant)
            en_cours = [{"quoi": p["quoi"], "quand": p["quand"]} for p in etat["alertes"] if not p["resolue"]]
            clients.append({"id": c, "zone": "europe", "actif": 1, "version": v, "releve_le": (maintenant - 300) * 1000,
                            "etat": {"demarre": etat["demarre"], "pannes_en_cours": en_cours}, "jours": par_jour})
        return {"depuis": time.strftime("%Y-%m-%d", time.gmtime(debut - (jours - 1) * JOUR)), "jours": jours, "clients": clients,
                "suivant": None}

    async def journal(self, params: dict[str, str]) -> dict:
        """GET /admin/journal (porte/src/journal.js, lireJournal) : les `limite` lignes les plus récentes de la sélection, leur
        nombre, et le nombre entre chaque paire de bornes (en millisecondes)."""
        ms = time.time() * 1000
        lignes = [{"id": i + 1, "quand": int(ms - h * 3_600_000), "client": c, "genre": g, "action": a, "resultat": r, "raison": x,
                   "qui": None, "detail": d} for i, (h, c, g, a, r, x, d) in enumerate(JOURNAL_PORTE)]
        dans = lambda cle, v: params.get(cle) is None or v in params[cle].split(",")  # noqa: E731
        lignes = [l for l in lignes if dans("genres", l["genre"]) and dans("resultats", l["resultat"]) and dans("clients", l["client"])
                  and dans("perimetre", l["client"]) and l["quand"] >= int(params.get("depuis") or 0)
                  and l["quand"] < int(params.get("jusqua") or 2**62)]
        lignes.sort(key=lambda l: (l["quand"], l["id"]), reverse=True)
        bornes = [int(b) for b in params["bornes"].split(",")] if params.get("bornes") else []
        return {"total": len(lignes), "lignes": lignes[: int(params.get("limite") or 50)],
                "tranches": [sum(1 for l in lignes if a <= l["quand"] < b) for a, b in zip(bornes, bornes[1:])]}

    async def cles(self, ident, methode="GET", chemin="", corps=None):
        liste = self.gardees.setdefault(ident, [])
        if methode == "POST":
            liste.append({"id": corps["id"], "logiciel": corps["logiciel"], "par_minute": corps["par_minute"], "cree": time.time(),
                          "retiree": None})
            self.disque.garder()
            return {"id": corps["id"], "logiciel": corps["logiciel"], "par_minute": corps["par_minute"]}
        if methode == "DELETE":
            en_service = [c for c in liste if c["id"] == chemin[1:] and c["retiree"] is None]
            for c in en_service:
                c["retiree"] = time.time()
            self.disque.garder()
            return {"id": chemin[1:], "retiree": bool(en_service)}
        return {"cles": [dict(c) for c in liste]}


class PiloteEssai:
    """Le pilote inventé de l'installation de chalet-essai : un relevé signé, comme releve_signe (tests/test_lot6_pilote.py).
    Il applique d'office chaque ordre remis (simulé : le vrai pilote vérifie la signature, pilote/service.py) et le dit
    au relevé suivant. Sa clé est tirée au démarrage, jamais écrite ; ce qu'il sert est gardé sur le disque."""

    def __init__(self, cle, disque: Disque):
        self.cle = cle
        self.disque = disque
        self.etat: dict = disque.section("pilote")  # dernier ordre reçu, version de configuration, version d'image
        self.statuts: list[dict] = []
        self.quand = 0.0
        self.branche = False  # sa clé est enregistrée dans l'atelier

    def requete(self) -> tuple[bytes, dict]:
        maintenant = time.time()
        agent = {"ok": True, "version": self.etat.get("image", "0.2.0"), "revision": "essai", "schema": SANS_WHATSAPP_SCHEMA,
                 "licence": {"etat": "valide", "jusqu_au": "2027-12-31"}}
        if self.etat.get("version"):
            agent["configuration"] = {"source": "pilotage", "version": self.etat["version"]}
        fenetres = {str(j): activite(CHALET, maintenant - j * JOUR, maintenant) for j in (1, 7, 30)}
        corps = {"pilotage": "complet", "accord": True, "dernier_ordre": self.etat.get("dernier", 0), "ordres": self.statuts[-20:],
                 "etat": {"agent": agent, "mises_a_jour": False}, "suivi": {"calcule": maintenant, "fenetres": fenetres, "alertes": []}}
        brut = json.dumps(corps).encode()
        return brut, {**pilotage.entetes(CHALET, self.cle, "POST", "/pilotage/releve", brut), "content-type": "application/json"}

    def lire(self, statut: int, reponse: dict) -> bool:
        """La réponse d'un relevé ; vrai s'il a reçu des ordres (le relevé suivant dira qu'ils sont appliqués)."""
        if statut != 200:
            journal.warning("relevé de %s refusé (%s)", CHALET, statut)
            self.branche = statut != 401  # une clé révoquée ou remplacée : il se tait
            return False
        self.quand = time.time()
        recus = [pilotage.contenu(j) for j in reponse.get("ordres", [])]
        for o in recus:
            contenu = o.get("contenu") or {}
            if o.get("genre") == "config":
                self.etat["version"] = contenu.get("version")
            elif o.get("genre") == "image":
                self.etat["image"] = contenu.get("version")
            self.etat["dernier"] = max(self.etat.get("dernier", 0), int(o.get("numero") or 0))
            self.statuts.append({"numero": o.get("numero"), "etat": "applique", "detail": ""})
        if recus:
            self.disque.garder()
        return bool(recus)

    def relever(self, t: TestClient) -> None:
        """Au démarrage : un relevé, et un second s'il a reçu des ordres."""
        for _ in range(2):
            brut, entetes = self.requete()
            r = t.post("/pilotage/releve", content=brut, headers=entetes)
            if not self.lire(r.status_code, r.json()):
                return

    async def relever_au_fil(self, app: FastAPI) -> None:
        """En marche : le même relevé, par l'app elle-même (sans réseau)."""
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://atelier-essai") as c:
            for _ in range(2):
                brut, entetes = self.requete()
                r = await c.post("/pilotage/releve", content=brut, headers=entetes)
                if not self.lire(r.status_code, r.json()):
                    return


def cle_jetable():
    """Une clé Ed25519 et sa forme sur une ligne, comme cle_jetable (tests/test_lot5.py) : tirée au démarrage, jamais écrite."""
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat

    cle = Ed25519PrivateKey.generate()
    return cle, base64.b64encode(cle.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption())).decode()


def attendu(r) -> dict:
    if r.status_code >= 300:
        raise RuntimeError(f"atelier d'essai : {r.request.method} {r.request.url.path} {r.status_code} {r.text[:200]}")
    return r.json()


def peupler(t: TestClient, porte: PorteEssai) -> None:
    """Les tarifs et les six clients, créés (et, sauf un brouillon, mis en service) par l'atelier lui-même."""
    attendu(t.put("/atelier/tarifs", json=TARIFS))
    for c in CLIENTS:
        attendu(t.post("/atelier/clients", json=c))
        if c["client"]["id"] not in BROUILLONS:
            attendu(t.post(f"/atelier/clients/{c['client']['id']}/versions/1/activer", json={"forcer": True}))
    for ident, pays in PAYS.items():
        attendu(t.put(f"/atelier/clients/{ident}/pays", json={"pays": pays}))
    attendu(t.put("/atelier/forfaits", json=FORFAITS))
    debut = time.strftime("%Y-%m-01", time.gmtime())
    for ident, abo in ABONNEMENTS.items():
        attendu(t.put(f"/atelier/clients/{ident}/abonnement", json={"debut": debut, **abo}))
    attendu(t.post("/atelier/clients/boulangerie-essai/recharges", json={"conversations": 100, "prix": 120}))
    attendu(t.post("/atelier/clients/agence-essai/versions", json={"changements": {"ton": "chaleureux et précis, vouvoie en français"}}))
    attendu(t.post("/atelier/clients/agence-essai/versions/2/activer", json={"forcer": True}))
    # Une mise en service interrompue après la porte : l'annuaire sert encore la version 1, d'où l'écart.
    porte.annuaire["agence-essai"] = 1
    porte.disque.garder()
    attendu(t.post("/atelier/clients/boulangerie-essai/cles", json={"logiciel": "caisse", "par_minute": 30}))  # montrée une fois, oubliée


def brancher(t: TestClient, pilote: PiloteEssai) -> None:
    """La clé du pilote, tirée à ce démarrage, enregistrée pour l'installation (sauf révoquée), puis un premier relevé."""
    installations = {i["client"]: i for i in attendu(t.get("/atelier/installations"))["installations"]}
    if CHALET in installations and installations[CHALET]["revoquee"] is not None:
        return
    attendu(t.put(f"/atelier/clients/{CHALET}/installation", json={"cle_publique": pilotage.en_texte(pilote.cle.public_key())}))
    pilote.branche = True
    pilote.relever(t)


class StripeEssai:
    """Un compte Stripe inventé, en mémoire : assez pour facturer une entreprise, noter un virement et résilier. Rien ne sort
    de cette machine ; la page et le PDF d'une facture ont une adresse de Stripe que personne n'ouvre."""

    def __init__(self):
        self.abonnements: dict[str, dict] = {}
        self.factures: dict[str, dict] = {}
        self.nombre = 0

    def __call__(self, r: httpx.Request) -> httpx.Response:
        champs = dict(parse_qsl(r.content.decode(), keep_blank_values=True))
        rendu = self.repondre(r, champs, r.url.path.removeprefix("/v1").strip("/").split("/"))
        if rendu is None:
            return httpx.Response(404, json={"error": {"message": "inconnu du Stripe d'essai"}})
        return httpx.Response(200, json=rendu)

    def ident(self, debut: str) -> str:
        self.nombre += 1
        return f"{debut}_essai{self.nombre}"

    def prix(self, c: dict) -> dict:
        return {"id": self.ident("price"), "unit_amount": int(c["items[0][price_data][unit_amount]"]),
                "currency": c["items[0][price_data][currency]"], "product": c["items[0][price_data][product]"],
                "recurring": {"interval": c["items[0][price_data][recurring][interval]"], "interval_count": 1}}

    def facture(self, client: str, jours: int, devise: str, montant: int) -> dict:
        maintenant = int(time.time())
        f = {"id": self.ident("in"), "customer": client, "status": "draft", "collection_method": "send_invoice",
             "number": None, "created": maintenant, "due_date": maintenant + jours * JOUR,
             "currency": devise, "total": montant, "amount_remaining": montant,
             "hosted_invoice_url": "https://invoice.stripe.com/i/essai", "invoice_pdf": "https://pay.stripe.com/invoice/essai/pdf"}
        self.factures[f["id"]] = f
        return f

    def repondre(self, r: httpx.Request, c: dict, p: list[str]) -> dict | None:
        lire, maintenant = r.method == "GET", int(time.time())
        if p[0] == "events":
            return {"data": [], "has_more": False}
        if p[0] == "customers":
            return {"id": p[1] if len(p) > 1 else self.ident("cus")}
        if p[0] == "products":
            return {"id": p[1] if len(p) > 1 else self.ident("prod")}
        if p[0] in ("subscriptions", "invoices") and lire and len(p) == 1:
            tous = self.abonnements if p[0] == "subscriptions" else self.factures
            q = r.url.params
            return {"data": [x for x in reversed(tous.values()) if x["customer"] == q.get("customer") and x["status"] != "canceled"
                             and q.get("status") in (None, "all", x["status"])]}
        if p == ["subscriptions"]:
            s = {"id": self.ident("sub"), "customer": c["customer"], "status": "active", "collection_method": c["collection_method"],
                 "metadata": {k[9:-1]: v for k, v in c.items() if k.startswith("metadata[")},
                 "days_until_due": int(c["days_until_due"]),
                 "items": {"data": [{"id": self.ident("si"), "price": self.prix(c), "current_period_end": maintenant + 30 * JOUR}]}}
            self.abonnements[s["id"]] = s
            montant = sum(int(v) for k, v in c.items() if k.endswith("[unit_amount]"))
            s["latest_invoice"] = self.facture(c["customer"], int(c["days_until_due"]), c["items[0][price_data][currency]"], montant)["id"]
            return s
        if p == ["invoices"]:
            return self.facture(c["customer"], int(c.get("days_until_due") or 0), c["currency"], 0)
        if p == ["invoiceitems"]:
            f = self.factures[c["invoice"]]
            f["total"] = f["amount_remaining"] = f["total"] + int(c["amount"])
            return {"id": self.ident("ii")}
        if p[0] == "subscriptions" and p[1] in self.abonnements:
            s = self.abonnements[p[1]]
            if r.method == "DELETE":
                s["status"] = "canceled"
            if "cancel_at_period_end" in c:
                s["cancel_at_period_end"] = c["cancel_at_period_end"] == "true"
            if "items[0][price_data][unit_amount]" in c:
                s["items"]["data"][0]["price"] = self.prix(c)
            return s
        if p[0] == "invoices" and p[1] in self.factures:
            if p[-1] == "pay":
                self.factures[p[1]].update(status="paid", amount_remaining=0)
            if p[-1] == "finalize":  # comme Stripe, son numéro ne vient qu'à l'émission
                self.factures[p[1]].update(status="open", number=f"ESSAI-{sum(1 for x in self.factures.values() if x['number']) + 1:04d}")
            return self.factures[p[1]]
        return None


def creer_app() -> FastAPI:
    jeton = os.environ.get("ATELIER_JETON", "")
    if not jeton:
        raise RuntimeError("ATELIER_JETON manquant : le jeton de MEGGA que la console présente")
    dossier = Path(os.environ.get("ATELIER_DONNEES") or DOSSIER)
    dossier.mkdir(parents=True, exist_ok=True)
    _, cle_pilotage = cle_jetable()
    cle_installation, _ = cle_jetable()
    disque = Disque(dossier / "simulation.json")
    porte, pilote = PorteEssai(disque), PiloteEssai(cle_installation, disque)
    app = creer({"ADMIN_TOKEN": jeton, "DATABASE_URL": f"sqlite:///{dossier}/atelier.db", "ESSAIS_DIR": str(dossier / "essais"),
                 "PILOTAGE_CLE": cle_pilotage, "STRIPE_CLE": "sk_test_essai"}, porte=porte, principal_essai=ModeleEssai(),
                transport_stripe=httpx.MockTransport(StripeEssai()))
    app.state.pilote = pilote

    @app.middleware("http")
    async def pilote_au_fil_des_lectures(requete: Request, suite):
        """L'installation reste vivante tant qu'on lit l'atelier : un relevé par minute au plus."""
        if pilote.branche and requete.url.path.startswith("/atelier") and time.time() - pilote.quand > RELEVE_CHAQUE:
            pilote.quand = time.time()
            try:
                await pilote.relever_au_fil(app)
            except Exception as e:  # un relevé manqué ne casse jamais la lecture en cours
                journal.warning("relevé de %s manqué : %s", CHALET, e)
        return await suite(requete)

    t = TestClient(app, headers={"authorization": f"Bearer {jeton}"})
    if os.environ.get("ATELIER_VIDE") == "1":
        # Un atelier sans aucun client ni tarif, comme MEGGA avant son premier client : chaque écran doit le dire.
        return app
    if not attendu(t.get("/atelier/clients"))["clients"]:
        peupler(t, porte)
    brancher(t, pilote)
    return app


app = creer_app()
