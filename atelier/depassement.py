"""Les conversations du mois épuisées (28.12.2026, décision de Thomas) : l'entreprise choisit, en souscrivant, ce qui se passe.

  usage  le paiement à l'usage : l'agent continue, et chaque conversation au-delà de l'enveloppe se paie selon la
         consommation des modèles de Google, au tarif de MEGGA ; une seule facture, après la fin du mois ;
  arret  rien n'est facturé en plus : l'agent ne répond plus aux visiteurs jusqu'au mois suivant, ou jusqu'à l'autre choix.

Sans choix (une entreprise d'avant), rien ne change : l'agent continue et rien n'est facturé.

Ce qui se facture se garde en rangs de conversations dans le mois (« la 201e à la 260e »), jamais en argent : le montant se
calcule une fois, à la clôture, d'après le relevé, les tarifs et l'enveloppe. Une recharge ou un parrainage arrivés après
retirent donc d'eux-mêmes des conversations à payer, et rien d'avant le choix n'est jamais facturé. Le coût d'un jour se
partage entre ses conversations à parts égales.

L'état vit dans la colonne « stripe » de l'abonnement (clés « usage », « usage_a_facturer », « suspendu »), qu'une image
d'avant relit sans la comprendre et sans l'effacer.
"""

from __future__ import annotations

import calendar
from datetime import date, timedelta
from typing import Annotated, Literal

from pydantic import Field

from .couts import Tarifs, couts
from .forfaits import PAYANTS, PROCHE_PART, Abonnement, Devise, Strict, debut_du_mois

CLE = "depassement"
CHOIX = ("usage", "arret")
GOOGLE = "gemini-"  # les modèles de Google, d'après leur identifiant (noyau/config.py, petit_de)
MINIMUM = 0.50  # Stripe ne prélève rien en dessous, dans nos trois devises
CLOTURE_S = 3600  # le relevé qui clôt un mois est pris au moins une heure après sa fin : les derniers tours y sont
SILENCE_MAX_S = 3 * 86_400  # un agent muet depuis la fin du mois : clos sur le dernier relevé connu


class Reglage(Strict):
    """Le réglage de MEGGA. Les coûts se comptent dans la devise des tarifs ; le taux de chaque devise vendue se saisit, il ne
    s'invente pas. `devise_couts` : la devise des tarifs quand les taux ont été saisis ; elle a changé, ils ne valent plus."""

    # En %. Saisie par MEGGA, jamais écrite dans le code (le dépôt est public) ni montrée à une entreprise. Vide : rien à vendre.
    marge: float | None = Field(default=None, ge=0, le=100, allow_inf_nan=False)
    devise_couts: str = Field(default="USD", pattern=r"^[A-Z]{3}$")
    taux: dict[Devise, Annotated[float, Field(gt=0, le=1000)]] = {}  # 1 unité de la devise des coûts vaut …


class Choix(Strict):
    choix: Literal["usage", "arret"]


def lire_reglage(reglages) -> Reglage:
    return Reglage.model_validate(reglages.lire(CLE) or {})


def taux_vers(r: Reglage, devise_couts: str, devise: str) -> float | None:
    """Le taux de la devise des coûts vers celle du client ; None : pas saisi, donc rien à vendre ni à facturer."""
    if devise == devise_couts:
        return 1.0
    return r.taux.get(devise) if r.devise_couts == devise_couts else None


def mois_suivant(debut: date, jour: date) -> date:
    """Le premier jour du mois d'abonnement qui suit celui de `jour`."""
    d = debut_du_mois(debut, max(jour, debut))
    annee, mois = (d.year + 1, 1) if d.month == 12 else (d.year, d.month + 1)
    return date(annee, mois, min(debut.day, calendar.monthrange(annee, mois)[1]))


def jours_du_mois(client: dict, debut: str, fin: str) -> list[tuple[str, dict]]:
    return sorted((j, v) for j, v in (client.get("jours") or {}).items() if debut <= j < fin)


def consommees(client: dict, debut: str, fin: str) -> int:
    return sum(int(v.get("personnes") or 0) for _, v in jours_du_mois(client, debut, fin))


def cout_des_rangs(client: dict, debut: str, fin: str, enveloppe: int, tranches: list[list[int | None]],
                   tarifs: Tarifs) -> tuple[int, float, list[str]]:
    """Le nombre de conversations à payer, leur coût chez Google et les modèles de Google sans tarif. `tranches` : les rangs
    couverts par le choix « usage », [de, à] ; un « à » vide court jusqu'à la fin du mois."""
    rang, nombre, cout, sans_tarif = 0, 0, 0.0, set()
    for _, v in jours_du_mois(client, debut, fin):
        n = int(v.get("personnes") or 0)
        payes = sum(max(0, min(rang + n, rang + n if b is None else b) - max(rang, a, enveloppe)) for a, b in tranches)
        rang += n
        if not payes:
            continue
        google = {"modeles": {m: x for m, x in (v.get("modeles") or {}).items() if m.startswith(GOOGLE)}}
        c = couts(google, tarifs)
        sans_tarif.update(c["sans_tarif"])
        nombre += payes
        cout += sum(c["postes"].values()) * payes / n
    return nombre, cout, sorted(sans_tarif)


def tranches_de(u: dict) -> list[list[int | None]]:
    return [*(u.get("tranches") or []), *([[u["depuis"], None]] if u.get("depuis") is not None else [])]


def avancer(u: dict, a: Abonnement, s: dict, conversations: int | None, client: dict, aujourdhui: date) -> dict:
    """L'état du mois suivi, à ce passage : ouvert s'il ne l'était pas, son enveloppe relue, et la tranche payante ouverte ou
    fermée au rang du moment quand le choix, le statut ou l'abonnement ont changé. Un mois fini n'avance plus : il se clôt."""
    u = dict(u)
    if not u.get("mois"):
        debut = date.fromisoformat(a.debut)
        u |= {"mois": debut_du_mois(debut, aujourdhui).isoformat(), "fin": mois_suivant(debut, aujourdhui).isoformat(),
              "tranches": [], "depuis": None}
    if aujourdhui.isoformat() >= u["fin"]:
        return u
    if conversations is not None:
        u["conversations"] = conversations
    # Rien ne se compte pendant l'essai ni sans abonnement chez Stripe : il n'y aurait personne à facturer.
    compte = u.get("choix") == "usage" and a.statut in PAYANTS and bool(s.get("abonnement"))
    rang = consommees(client, u["mois"], u["fin"])
    if compte:
        u["abonnement"] = s["abonnement"]
        if u.get("depuis") is None:
            u["depuis"] = rang
    elif u.get("depuis") is not None:
        if rang > u["depuis"]:
            u["tranches"] = [*(u.get("tranches") or []), [u["depuis"], rang]]
        u["depuis"] = None
    return u


def pret_a_clore(u: dict, client: dict, maintenant: float) -> bool:
    fin = float(calendar.timegm(date.fromisoformat(u["fin"]).timetuple()))
    if maintenant < fin + CLOTURE_S:
        return False
    return (client.get("releve_le") or 0) >= fin + CLOTURE_S or maintenant >= fin + SILENCE_MAX_S


def rouvrir(u: dict, a: Abonnement) -> dict:
    """Le mois qui suit celui qu'on vient de clore : il commence où l'autre finit, sans trou ni jour compté deux fois."""
    debut = date.fromisoformat(u["fin"])
    # Une date de début changée entre-temps : l'anniversaire d'après la fin, jamais avant.
    fin = mois_suivant(date.fromisoformat(a.debut), debut)
    if fin <= debut:
        fin = debut + timedelta(days=31)
    return {**{k: v for k, v in u.items() if k != "attente"}, "mois": debut.isoformat(), "fin": fin.isoformat(), "tranches": [],
            "depuis": 0 if u.get("depuis") is not None else None}


def montant_du(cout: float, taux: float, marge: float) -> float:
    return round(cout * taux * (1 + marge / 100) + 1e-9, 2)


def doit_se_taire(choix: str | None, enveloppe: int, reste: int) -> bool:
    return choix == "arret" and enveloppe > 0 and reste <= 0


def message(choix: str, enveloppe: int, reste: int) -> tuple[str, str, str] | None:
    """L'e-mail à envoyer à l'entreprise, une fois par mois et par palier : (palier, sujet, texte) ; None : rien à dire."""
    if enveloppe <= 0 or reste > enveloppe * PROCHE_PART:
        return None
    if choix == "arret":
        if reste > 0:
            return ("proche", "Vos conversations du mois sont bientôt épuisées",
                    f"Il vous reste {reste} conversations sur {enveloppe} ce mois-ci. À zéro, votre agent ne répondra plus aux "
                    "visiteurs jusqu'au mois suivant.\n\nPour qu'il continue, choisissez le paiement à l'usage dans votre espace "
                    "MEGGA, page Abonnement.")
        return ("vide", "Votre agent ne répond plus aux visiteurs",
                f"Vos {enveloppe} conversations du mois sont épuisées. Votre agent garde les messages reçus, mais n'y répond plus "
                "jusqu'au mois suivant.\n\nPour qu'il reprenne, choisissez le paiement à l'usage dans votre espace MEGGA, page "
                "Abonnement.")
    if reste > 0:
        return None
    return ("vide", "Vos conversations du mois sont épuisées, votre agent continue",
            f"Vos {enveloppe} conversations du mois sont épuisées. Vous avez choisi le paiement à l'usage : votre agent continue de "
            f"répondre. Les conversations suivantes se paient selon l'usage, au tarif de MEGGA, sur une facture envoyée après la "
            "fin du mois. Votre espace MEGGA, page Abonnement, montre le montant du mois en cours.")
