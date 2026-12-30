"""Les alertes envoyées de la console de MEGGA (20.11.2026).

Une alerte se règle en trois temps, comme chez Langfuse : la mesure, les seuils, l'envoi. Toutes les 5 minutes, la
porte demande à l'atelier d'évaluer chaque règle sur chaque client actif, d'après le relevé chiffré (atelier/releves.py) :
aucun conteneur n'est réveillé, aucune conversation n'est lue. Un message part au changement d'état (alerte,
avertissement, sans données, rétabli), puis en rappel à l'intervalle choisi, jamais quand la règle est en pause.

Écrit pour la plateforme, d'après le principe des moniteurs de Langfuse (deux seuils, absence de données, rappel),
sans reprendre leur code.
"""

from __future__ import annotations

import json
import re
import time
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import Column, Float, String, delete, insert, select, update

from noyau.stockage import _table, ecriture

ID = r"^[a-z0-9][a-z0-9-]{1,39}$"
FENETRE_MAX = 7  # jours : la période relue à chaque évaluation
REGLES_MAX = 20

# La mesure : son libellé, son unité, et comment la lire dans le relevé d'un client (atelier/releves.py, rassembler).
MESURES: dict[str, tuple[str, str]] = {
    "silencieux": ("Agent silencieux, sans relevé depuis 40 minutes", "oui ou non"),
    "pannes_en_cours": ("Pannes du conteneur en cours", "nombre"),
    "ecart": ("La porte ne sert pas la version en service", "oui ou non"),
    "taux_echec": ("Tours en échec", "%"),
    "secours": ("Recours au modèle de secours", "nombre"),
    "tours": ("Tours", "nombre"),
    "cout": ("Coût des modèles et de la voix", "devise"),
    "reponses_lentes": ("Réponses lentes", "nombre"),
    "reponse_p95": ("Temps de réponse des cas lents (95 % en dessous)", "s"),
    "outils_en_echec": ("Appels d'outils en échec", "nombre"),
    "plafond": ("Plafond du jour atteint", "nombre"),
    "envois_en_echec": ("Envois refusés ou en échec", "nombre"),
    # Les signaux de sécurité, comptés par la garde du noyau (noyau/tour.py).
    "secrets_masques": ("Secrets masqués dans une réponse", "nombre"),
    "debit_depasse": ("Messages arrêtés pour débit excessif", "nombre"),
    # Un message que le fil n'a pas gardé (noyau/tour.py, _ecrire_fil) : Alix l'oublie au résumé du fil.
    "fil_echec": ("Message non gardé au fil", "nombre"),
    # Un fournisseur de modèles sans crédit, une fois par jour et par fournisseur (noyau/credit.py) : le secours répond.
    "credit_epuise": ("Fournisseurs de modèles sans crédit", "nombre"),
    # Un abonnement en retard (atelier/forfaits.py, retard_depuis) : le premier jour compte pour un. Rien ne se coupe tout seul.
    "retard_paiement": ("Jours de retard de paiement", "nombre"),
    # Un forfait demandé depuis l'espace de l'entreprise (atelier/forfaits.py, demandes) : le premier jour compte pour un.
    "demande_forfait": ("Jours d'attente d'une demande de forfait", "nombre"),
}
# Ce qui se juge même sans agent en service, et la date qui le dit dans le client rassemblé.
SANS_AGENT = {"retard_paiement": "retard_depuis", "demande_forfait": "demande_depuis"}
JOURNAL = {"plafond": ("plafond",), "envois_en_echec": ("envoi_refuse", "envoi_echec"),
           "secrets_masques": ("secret_masque",), "debit_depasse": ("debit_depasse",),
           "fil_echec": ("fil_echec",), "credit_epuise": ("credit_epuise",)}
ETATS = ("ok", "avertissement", "alerte", "sans_donnees")


class Regle(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(pattern=ID)
    nom: str = Field(min_length=1, max_length=80)
    mesure: Literal[tuple(MESURES)]  # type: ignore[valid-type]
    comparaison: Literal[">", ">=", "<", "<="] = ">="
    alerte: float
    avertissement: float | None = None
    fenetre_jours: int = Field(1, ge=1, le=FENETRE_MAX)  # 1 : le jour en cours (UTC)
    # Sans données (agent sans tour, sans relevé) : compter bon, garder l'état d'avant, ou le signaler.
    sans_donnees: Literal["ok", "garder", "signaler"] = "ok"
    clients: list[str] = Field(default_factory=list, max_length=200)  # vide : tous les clients
    destinations: list[str] = Field(default_factory=list, max_length=10)
    rappel_heures: int = Field(0, ge=0, le=168)  # 0 : pas de rappel
    en_pause: bool = False

    @model_validator(mode="after")
    def _seuils(self):
        a, v = self.alerte, self.avertissement
        if v is not None and (v >= a if self.comparaison[0] == ">" else v <= a):
            raise ValueError("l'avertissement se franchit avant l'alerte")
        return self


# Proposées tant qu'aucune règle n'est enregistrée ; sans destination, rien ne part.
PROPOSEES = [
    {"id": "silencieux", "nom": "Agent silencieux", "mesure": "silencieux", "alerte": 1, "rappel_heures": 4},
    {"id": "pannes", "nom": "Panne du conteneur", "mesure": "pannes_en_cours", "alerte": 1, "rappel_heures": 4},
    {"id": "echecs", "nom": "Tours en échec", "mesure": "taux_echec", "comparaison": ">", "alerte": 10, "avertissement": 5},
    {"id": "ecart", "nom": "Version non servie", "mesure": "ecart", "alerte": 1},
    {"id": "plafond", "nom": "Plafond du jour atteint", "mesure": "plafond", "alerte": 1, "avertissement": None},
    {"id": "secrets", "nom": "Secret masqué", "mesure": "secrets_masques", "alerte": 1},
    {"id": "fil", "nom": "Message non gardé au fil", "mesure": "fil_echec", "alerte": 1},
    {"id": "credit", "nom": "Crédit d'un modèle épuisé", "mesure": "credit_epuise", "alerte": 1},
    {"id": "retard", "nom": "Paiement en retard", "mesure": "retard_paiement", "alerte": 1, "rappel_heures": 168},
    {"id": "demande", "nom": "Forfait demandé", "mesure": "demande_forfait", "alerte": 1, "rappel_heures": 24},
]


# Les proposées du 20.11.2026, que toute liste enregistrée sans la marque « vues » connaissait. Écrites en dur : une règle
# proposée plus tard n'y entre pas.
VUES_AVANT = ("silencieux", "pannes", "echecs", "ecart", "plafond", "secrets")


def regles_de(brut, vues=None) -> list[Regle]:
    """Les règles enregistrées, ou les proposées tant qu'il n'y en a pas. `vues` : les proposées qui existaient au dernier
    enregistrement. Une proposée née depuis s'ajoute, sauf si une règle suit déjà sa mesure chez tous les clients ; une règle retirée après l'avoir
    vue ne revient pas, et une liste vidée le reste. Elle part vers les destinations du retard de paiement si cette règle vise
    tous les clients et n'est pas en pause : l'adresse d'un seul client ne reçoit jamais les alertes des autres."""
    if brut is None:
        return [Regle.model_validate(r) for r in PROPOSEES]
    regles = [Regle.model_validate(r) for r in brut]
    if not regles:
        return regles
    ids, suivies = {r.id for r in regles} | set(VUES_AVANT if vues is None else vues), {r.mesure for r in regles if not r.clients}
    vers = next((r.destinations for r in regles if r.mesure == "retard_paiement" and not r.clients and not r.en_pause), [])
    nees = [Regle.model_validate({**p, "destinations": vers}) for p in PROPOSEES if p["id"] not in ids and p["mesure"] not in suivies]
    return regles + nees[:max(0, REGLES_MAX - len(regles))]


def valider_regles(brut) -> list[Regle]:
    if not isinstance(brut, list) or len(brut) > REGLES_MAX:
        raise ValueError(f"une liste de {REGLES_MAX} règles au plus")
    regles = [Regle.model_validate(r) for r in brut]
    if len({r.id for r in regles}) != len(regles):
        raise ValueError("deux règles portent le même identifiant")
    return regles


def jours_de_fenetre(client: dict, fenetre: int, maintenant: float) -> list[dict]:
    debut = time.strftime("%Y-%m-%d", time.gmtime(maintenant - (fenetre - 1) * 86400))
    return [j for d, j in (client.get("jours") or {}).items() if d >= debut]


def mesurer(client: dict, mesure: str, fenetre: int, maintenant: float) -> float | None:
    """La valeur d'une mesure pour un client rassemblé, sur ses `fenetre` derniers jours ; None : sans données."""
    if mesure == "silencieux":
        return float(bool(client.get("silencieux")))
    if mesure == "ecart":
        return float(bool(client.get("ecart")))
    if mesure in SANS_AGENT:
        depuis = client.get(SANS_AGENT[mesure])
        return float(max(0, int((maintenant - depuis) // 86400)) + 1) if depuis else 0.0
    if not client.get("releve_le"):
        return None  # aucun relevé : seul le silence se juge
    if mesure == "pannes_en_cours":
        return float(len(((client.get("etat") or {}).get("pannes_en_cours")) or []))
    jours = jours_de_fenetre(client, fenetre, maintenant)
    somme = lambda f: float(sum(f(j) for j in jours))  # noqa: E731
    if mesure == "taux_echec":
        tours = somme(lambda j: j.get("tours") or 0)
        return round(100 * somme(lambda j: j.get("tours_en_echec") or 0) / tours, 1) if tours else None
    if mesure in ("secours", "tours"):
        return somme(lambda j: j.get(mesure) or 0)
    if mesure == "cout":
        return round(somme(lambda j: j.get("cout") or 0), 4)
    if mesure == "reponses_lentes":
        return somme(lambda j: (j.get("delais") or {}).get("lentes") or 0)
    if mesure == "reponse_p95":  # le pire jour de la fenêtre : des centiles ne s'additionnent pas
        p95 = [((j.get("delais") or {}).get("reponse") or {}).get("p95") for j in jours]
        return max((float(v) for v in p95 if v is not None), default=None)
    if mesure == "outils_en_echec":
        return somme(lambda j: sum((o or {}).get("echecs") or 0 for o in (j.get("outils") or {}).values()))
    genres = JOURNAL[mesure]
    return somme(lambda j: sum(((j.get("journal") or {}).get(g) or {}).get("nombre") or 0 for g in genres))


def franchi(valeur: float, comparaison: str, seuil: float) -> bool:
    return {">": valeur > seuil, ">=": valeur >= seuil, "<": valeur < seuil, "<=": valeur <= seuil}[comparaison]


def gravite(r: Regle, valeur: float | None) -> str:
    if valeur is None:
        return "sans_donnees"
    if franchi(valeur, r.comparaison, r.alerte):
        return "alerte"
    if r.avertissement is not None and franchi(valeur, r.comparaison, r.avertissement):
        return "avertissement"
    return "ok"


def decider(r: Regle, avant: dict | None, brute: str, maintenant: float) -> tuple[str, str | None]:
    """Le nouvel état et ce qu'il faut envoyer : « nouveau », « rappel », « retabli » ou rien."""
    precedent = (avant or {}).get("etat") or "ok"
    etat = brute
    if brute == "sans_donnees" and r.sans_donnees != "signaler":
        etat = "ok" if r.sans_donnees == "ok" else precedent
    if r.en_pause:
        return etat, None
    if etat != precedent:
        return etat, "retabli" if etat == "ok" else "nouveau"
    # Le rappel compte depuis le dernier envoi, ou depuis le changement d'état si aucun n'est parti (destinations en panne).
    envoye = (avant or {}).get("envoye_le") or (avant or {}).get("depuis")
    if etat != "ok" and r.rappel_heures and envoye and maintenant - envoye >= r.rappel_heures * 3600:
        return etat, "rappel"
    return etat, None


def nombre(v: float | None, unite: str) -> str:
    if v is None:
        return "sans données"
    if unite == "oui ou non":
        return "oui" if v else "non"
    texte = f"{v:.2f}".rstrip("0").rstrip(".") if v != int(v) else str(int(v))
    return texte.replace(".", ",") + {"%": " %", "s": " s"}.get(unite, "")


# L'e-mail d'une alerte (`i-regle` de la maquette des e-mails), rendu par la porte avec le gabarit commun : son bouton
# mène à Santé, dans la console de MEGGA. Les comparaisons sont celles de la console (lib/admin/textes.ts, comparaisons).
CONSOLE_ALERTES = "https://console.megga.ai/admin/sante"
ETATS_COURRIEL = {"alerte": "Alerte", "avertissement": "Avertissement", "sans_donnees": "Sans données", "ok": "Rétabli"}
COMPARAISONS = {">": "Au-delà de", ">=": "À partir de", "<": "En dessous de", "<=": "Jusqu'à"}


def une_ligne(texte: str, longueur: int) -> str:
    """Un texte sur une ligne, sans caractère de commande ni caractère invisible, borné comme la porte compte (en unités
    UTF-16, celles de String.length en JavaScript) : la porte refuse le reste."""
    propre = " ".join(re.sub(r"[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]", " ", texte).split())
    sortie, unites = [], 0
    for c in propre:
        u = 2 if ord(c) > 0xFFFF else 1
        if unites + u > longueur:
            break
        sortie.append(c)
        unites += u
    return "".join(sortie).strip()


def message(r: Regle, genre: str, etat: str, client: dict, valeur: float | None, devise: str) -> dict:
    """Le message d'un envoi : des chiffres et le nom de l'entreprise, jamais une conversation. « courriel » : les valeurs
    de l'e-mail, que la porte rend avec le gabarit ; « sujet » et « texte » : Slack."""
    libelle, unite = MESURES[r.mesure]
    unite_lue = devise if unite == "devise" else unite
    # une ligne : le sujet d'un courriel ; un nom fait seulement d'espaces ou de caractères de commande ne laisse pas la
    # porte refuser l'e-mail (champ vide) : l'identifiant du client le remplace, de même pour une règle sans nom lisible
    qui = une_ligne(str(client.get("entreprise") or ""), 80) or une_ligne(str(client.get("id")), 80)
    titre = {"alerte": "Alerte", "avertissement": "Avertissement", "sans_donnees": "Sans données", "ok": "Rétabli"}[etat]
    if genre == "rappel":
        titre = f"Rappel, {titre.lower()}"
    seuil = r.alerte if etat == "alerte" else r.avertissement
    detail = f"{libelle} : {nombre(valeur, unite_lue)}"
    if etat in ("alerte", "avertissement") and seuil is not None and unite != "oui ou non":
        detail += f", seuil {r.comparaison} {nombre(seuil, unite_lue)}"
    if unite == "devise" and valeur is not None:
        detail += f" {devise}"
    fenetre = "le jour en cours" if r.fenetre_jours == 1 else f"les {r.fenetre_jours} derniers jours"
    en_devise = (lambda t: f"{t} {devise}" if unite == "devise" and devise else t)
    valeur_lue = une_ligne(en_devise(nombre(valeur, unite_lue)) if valeur is not None else nombre(valeur, unite_lue), 40)
    seuil_lu = None
    if etat in ("alerte", "avertissement") and seuil is not None and unite != "oui ou non":
        seuil_lu = une_ligne(f"{COMPARAISONS[r.comparaison]} {en_devise(nombre(seuil, unite_lue))}", 60)
    periode = fenetre[0].upper() + fenetre[1:]
    apercu = f"{libelle} {valeur_lue}" + (f", seuil {seuil_lu[0].lower()}{seuil_lu[1:]}" if seuil_lu else "") + \
        f", {fenetre.removeprefix('le ').removeprefix('les ')}"
    courriel = {"id": "i-regle", "etat": "Rappel" if genre == "rappel" else ETATS_COURRIEL[etat], "regle": une_ligne(r.nom, 80) or libelle,
                "entreprise": qui, "mesure": libelle, "valeur": valeur_lue, **({"seuil": seuil_lu} if seuil_lu else {}),
                "periode": periode, "apercu": une_ligne(apercu, 200), "lien": CONSOLE_ALERTES}
    return {
        "sujet": f"{titre} : {r.nom}, {qui}",
        "texte": f"{titre} : {r.nom}, {qui}.\n{detail}, sur {fenetre}.",
        "courriel": courriel,
        "donnees": {"regle": r.id, "nom": r.nom, "client": client.get("id"), "entreprise": client.get("entreprise"),
                    "mesure": r.mesure, "valeur": valeur, "comparaison": r.comparaison, "alerte": r.alerte,
                    "avertissement": r.avertissement, "fenetre_jours": r.fenetre_jours, "etat": etat, "envoi": genre},
    }


class Etats:
    """L'état de chaque règle pour chaque client (table megga_alertes_etats)."""

    def __init__(self, url: str):
        self._e, self._t = _table(
            url,
            "megga_alertes_etats",
            Column("regle", String(40), primary_key=True),
            Column("client", String(63), primary_key=True),
            Column("etat", String(20), nullable=False),
            Column("depuis", Float, nullable=False),
            Column("valeur", Float, nullable=True),
            Column("envoye_le", Float, nullable=True),
            # Un envoi à reprendre : {"genre", "destinations"} restées en échec.
            Column("en_attente", String(2000), nullable=True, info={"json": True}),
        )

    def tous(self) -> dict[tuple[str, str], dict]:
        with self._e.connect() as c:
            lignes = c.execute(select(self._t)).mappings().all()
        return {(l["regle"], l["client"]): {**l, "en_attente": json.loads(l["en_attente"]) if l["en_attente"] else None}
                for l in lignes}

    def ecrire(self, regle: str, client: str, valeurs: dict, existe: bool) -> None:
        v = {**valeurs, "en_attente": json.dumps(valeurs["en_attente"]) if valeurs.get("en_attente") else None}
        t = self._t
        with ecriture(self._e) as c:
            if existe:
                c.execute(update(t).where(t.c.regle == regle, t.c.client == client).values(**v))
            else:
                c.execute(insert(t).values(regle=regle, client=client, **v))

    def retirer(self, cles: list[tuple[str, str]]) -> None:
        """Les états d'un client qui n'est plus évalué (inactif, parti, sorti d'une règle) : il repartira de zéro."""
        t = self._t
        with ecriture(self._e) as c:
            for regle, client in cles:
                c.execute(delete(t).where(t.c.regle == regle, t.c.client == client))

    def oublier(self, regles_gardees: set[str]) -> None:
        """Les états des règles retirées s'effacent."""
        with ecriture(self._e) as c:
            c.execute(delete(self._t).where(self._t.c.regle.not_in(regles_gardees) if regles_gardees else True))
