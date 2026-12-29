"""Les conversations du mois épuisées (28.12.2026, décision de Thomas) : l'entreprise choisit, en souscrivant, ce qui se passe.

  usage  le paiement à l'usage : l'agent continue, et chaque conversation au-delà de l'enveloppe se paie selon la
         consommation des modèles de Google, au tarif de MEGGA ; une seule facture, après la fin du mois ;
  arret  rien n'est facturé en plus : l'agent ne répond plus aux visiteurs jusqu'au mois suivant, ou jusqu'à l'autre choix.

Sans choix (une entreprise d'avant), rien ne change : l'agent continue et rien n'est facturé.

Le paiement à l'usage peut avoir un plafond (28.12.2026) : un montant par mois d'abonnement, en plus de l'abonnement, dans la
devise de l'entreprise. Atteint, l'agent s'arrête jusqu'au mois suivant, ou jusqu'à un plafond relevé. La facture ne le
dépasse jamais : ce que l'agent a dit entre deux relevés, une fois le plafond passé, reste à MEGGA.

Ce qui se facture se garde en rangs de conversations dans le mois (« la 201e à la 260e »), jamais en argent : le montant se
calcule une fois, à la clôture, d'après le relevé, les tarifs et l'enveloppe. Une recharge ou un parrainage arrivés après
retirent donc d'eux-mêmes des conversations à payer, et rien d'avant le choix n'est jamais facturé. Le coût d'un jour se
partage entre ses conversations à parts égales.

L'état vit dans la colonne « stripe » de l'abonnement, qu'une image d'avant relit sans la comprendre et sans l'effacer :
  usage             le choix, le mois suivi et les mois finis à clore (« a_clore ») ; « plafond » arrête l'agent, « garanti »
                    borne la facture du mois, « depense » est le montant du mois au dernier passage (« depense_inconnue » : un
                    tarif manque) ; « plafond_a_revoir » puis « plafond_rang » suivent un plafond abaissé ;
  usage_a_facturer  la facture décidée, tant que Stripe n'a pas dit qu'elle existe ;
  usage_impayes     les factures d'usage pas encore réglées, et dès quand elles arrêtent le paiement à l'usage ;
  suspendu          vrai, faux, ou « doute » : demandé à la porte, sans réponse.
"""

from __future__ import annotations

import calendar
from collections.abc import Callable
from datetime import date, timedelta
from typing import Annotated, Literal

from pydantic import Field

from .couts import Tarifs, couts
from .forfaits import PAYANTS, PROCHE_PART, Abonnement, Devise, Strict, debut_du_mois, plafond_atteint

CLE = "depassement"
CHOIX = ("usage", "arret")
GOOGLE = "gemini-"  # les modèles de Google, d'après leur identifiant (noyau/config.py, petit_de)
PLAFOND_PROCHE = 0.8  # la part du plafond à laquelle l'entreprise est prévenue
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
    # Avec « usage » : le plus qu'un mois peut coûter en plus de l'abonnement. Vide : sans plafond ; absent : il ne change pas.
    plafond: float | None = Field(default=None, ge=1, le=1_000_000, allow_inf_nan=False)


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


def paye(a: Abonnement, s: dict) -> bool:
    """Un abonnement que Stripe encaisse. Un essai ne se facture ni ne s'arrête : son choix vaut dès qu'il paie."""
    return a.statut in PAYANTS and bool(s.get("abonnement"))


def comprises(u: dict) -> int:
    """Les conversations déjà payées du mois suivi, hors recharges : le forfait le plus haut qu'il a eu (un forfait baissé en
    route ne fait pas payer ce qu'il couvrait), et celles de l'essai, qui n'entament pas le premier mois payé. Un forfait à
    zéro n'a pas d'enveloppe : rien ne se compte."""
    return (u.get("conversations") or 0) + (u.get("offertes") or 0) if u.get("conversations") else 0


def garde(u: dict, mois: str, conversations: int) -> int:
    """Ce que ce mois garde en plus du forfait du moment : un forfait baissé en route, les conversations de l'essai."""
    return max(0, comprises(u) - conversations) if u.get("mois") == mois else 0


def regler_plafond(u: dict, plafond: float | None) -> dict:
    """Le plafond choisi. Relevé, ou posé avant toute dépense, il borne aussitôt la facture du mois. Abaissé, il arrête l'agent
    aussitôt, mais ce qui est déjà dépensé reste dû : le premier relevé d'après ce choix dit à quel rang (« plafond_rang »),
    et d'ici là l'ancien plafond (« garanti ») borne la facture."""
    ancien = u.get("garanti")
    if plafond is not None and tranches_de(u) and (ancien is None or plafond < ancien):
        # Un rang déjà noté et pas encore chiffré reste le bon : ce qui l'a suivi était déjà sous un plafond.
        return {**u, "plafond": plafond, **({} if u.get("plafond_rang") is not None else {"plafond_a_revoir": True})}
    return {k: v for k, v in u.items() if k not in ("plafond_a_revoir", "plafond_rang", *(("depense_inconnue",) if plafond is None else ()))} | {"plafond": plafond, "garanti": plafond}


def depense(u: dict, client: dict, achats: int, tarifs: Tarifs, taux: float | None, marge: float | None,
            rang: int | None = None) -> float | None:
    """Ce qu'un mois coûte, sans son plafond, jusqu'à ce rang ; None : un tarif, le taux ou la marge manque."""
    if not u.get("conversations"):
        return 0.0
    tranches = [[a, b if rang is None else rang if b is None else min(b, rang)] for a, b in tranches_de(u)]
    _, cout, sans_tarif = cout_des_rangs(client, u["mois"], u["fin"], comprises(u) + achats, tranches, tarifs)
    return None if sans_tarif or taux is None or marge is None else montant_du(cout, taux, marge)


def au_plus(montant: float, m: dict, au_rang: Callable[[int], float | None]) -> float:
    """Ce qu'un mois se fait payer : jamais plus que son plafond ; s'il a été abaissé, que ce qui était déjà dépensé alors
    (`au_rang` : la dépense jusqu'à un rang)."""
    if m.get("garanti") is not None:
        montant = min(montant, m["garanti"])
    if m.get("plafond_rang") is not None:
        montant = min(montant, max(m["plafond"], au_rang(m["plafond_rang"]) or 0))
    return montant


def noter_depense(u: dict, releve_le: float, au_rang: Callable[[int | None], float | None]) -> dict:
    """À chaque passage, pour un mois qui a un plafond : le rang où un plafond abaissé a pris effet, puis ce que le mois coûte
    et ce que sa facture ne dépassera pas. Un tarif qui manque laisse la dépense inconnue, mais le rang est noté."""
    if u.get("plafond") is None:
        return u
    u = dict(u)
    if u.get("plafond_a_revoir") and releve_le >= (u.get("quand") or 0):
        del u["plafond_a_revoir"]
        u["plafond_rang"] = u.get("rang") or 0
    montant = au_rang(None)
    if montant is None:
        return {**u, "depense_inconnue": True}
    u.pop("depense_inconnue", None)
    u["depense"] = montant
    if not u.get("plafond_a_revoir"):
        u["garanti"] = max(u["plafond"], au_plus(montant, u, au_rang))
        u.pop("plafond_rang", None)
    return u


def rouvrir(u: dict, a: Abonnement) -> dict:
    """Le mois qui suit : il commence où l'autre finit, sans trou ni jour compté deux fois, et ne dure jamais plus d'un mois,
    même si la date de début a changé entre-temps. Celui qui finit rejoint les mois à clore s'il a de quoi se payer."""
    debut = date.fromisoformat(u["fin"])
    fin = mois_suivant(date.fromisoformat(a.debut), debut)
    if not debut < fin <= debut + timedelta(days=31):
        fin = mois_suivant(debut, debut)
    a_clore = list(u.get("a_clore") or [])
    if tranches := tranches_de(u):
        a_clore.append({k: u.get(k) for k in ("mois", "fin", "conversations", "offertes", "abonnement")} | {"tranches": tranches}
                       | ({"garanti": u["garanti"]} if u.get("garanti") is not None else {})
                       # Abaissé sans relevé depuis : le dernier rang connu fait foi, au bénéfice de l'entreprise.
                       | ({"plafond": u["plafond"], "plafond_rang": u.get("rang") or 0 if u.get("plafond_rang") is None else u["plafond_rang"]}
                          if u.get("plafond_a_revoir") or u.get("plafond_rang") is not None else {}))
    u = {k: v for k, v in u.items() if k not in ("depense", "depense_inconnue", "plafond_a_revoir", "plafond_rang")}
    if "plafond" in u:
        u["garanti"] = u["plafond"]
    return {**u, "mois": debut.isoformat(), "fin": fin.isoformat(), "tranches": [], "offertes": 0, "rang": 0,
            "depuis": 0 if u.get("depuis") is not None else None, "a_clore": a_clore}


def avancer(u: dict, a: Abonnement, s: dict, conversations: int | None, client: dict, aujourdhui: date) -> dict:
    """L'état du mois suivi, à ce passage : ouvert s'il ne l'était pas, passé au suivant s'il est fini, son enveloppe relue, et
    la tranche payante ouverte ou fermée au rang du moment quand le choix, le statut ou l'abonnement ont changé."""
    u, neuf = dict(u), False
    if not u.get("mois"):
        debut, neuf = date.fromisoformat(a.debut), True
        u |= {"mois": debut_du_mois(debut, aujourdhui).isoformat(), "fin": mois_suivant(debut, aujourdhui).isoformat(),
              "tranches": [], "depuis": None, "offertes": 0}
    while aujourdhui.isoformat() >= u["fin"]:
        u, neuf = rouvrir(u, a), True
    if conversations is not None:
        u["conversations"] = conversations if neuf or u.get("essai") else max(conversations, u.get("conversations") or 0)
    rang = u["rang"] = consommees(client, u["mois"], u["fin"])
    if a.statut == "essai":
        u["essai"] = True
    elif a.statut == "parti":
        u["parti"] = True
    elif paye(a, s) and (u.get("essai") or u.get("parti")):
        # Un premier paiement, ou un retour : les conversations achetées commencent là. Un retour ne remet pas à zéro ce que
        # ce mois doit déjà à l'usage.
        if u.get("essai") or not tranches_de(u) or rang <= comprises(u):
            u["offertes"] = rang
        u = {k: v for k, v in u.items() if k not in ("essai", "parti")}
    if u.get("choix") == "usage" and paye(a, s):
        u["abonnement"] = s["abonnement"]
        if u.get("depuis") is None:
            u["depuis"] = rang
    elif u.get("depuis") is not None and (not paye(a, s) or (client.get("releve_le") or 0) >= (u.get("quand") or 0)):
        # Revenu à l'arrêt : la tranche ne se ferme qu'avec un relevé d'après ce choix. Sans cela, reprendre l'agent puis
        # l'arrêter entre deux relevés donnerait des conversations que personne ne paie.
        if rang > u["depuis"]:
            u["tranches"] = [*(u.get("tranches") or []), [u["depuis"], rang]]
        u["depuis"] = None
    return u


def pret_a_clore(m: dict, client: dict, maintenant: float) -> bool:
    fin = float(calendar.timegm(date.fromisoformat(m["fin"]).timetuple()))
    if maintenant < fin + CLOTURE_S:
        return False
    return (client.get("releve_le") or 0) >= fin + CLOTURE_S or maintenant >= fin + SILENCE_MAX_S


def impaye(s: dict, maintenant: float) -> bool:
    """Une facture d'usage refusée par la carte, ou envoyée et échue : le paiement à l'usage s'arrête jusqu'à son règlement."""
    return any(x["des"] <= maintenant for x in s.get("usage_impayes") or [])


def montant_du(cout: float, taux: float, marge: float) -> float:
    return round(cout * taux * (1 + marge / 100) + 1e-9, 2)


def doit_se_taire(choix: str | None, enveloppe: int, reste: int) -> bool:
    return choix == "arret" and enveloppe > 0 and reste <= 0


def en_clair(montant: float, devise: str) -> str:
    return f"{montant:.2f}".removesuffix(".00").replace(".", ",") + f" {devise}"


def message_plafond(u: dict, devise: str) -> tuple[str, str, str] | None:
    """L'e-mail du plafond, une fois par mois et par montant choisi : à 80 %, puis quand il est atteint."""
    p, dep = u.get("plafond"), u.get("depense") or 0
    if u.get("choix") != "usage" or p is None or dep < p * PLAFOND_PROCHE or u.get("plafond_a_revoir"):
        return None
    montant = en_clair(p, devise)
    if plafond_atteint(u):
        return (f"plafond-{p:.2f}", "Votre plafond est atteint, votre agent ne répond plus aux visiteurs",
                f"Vos conversations en plus ont atteint le plafond de {montant} que vous avez choisi pour ce mois. Votre agent garde "
                "les messages reçus, mais n'y répond plus jusqu'au mois suivant. "
                f"Pour ce mois, ces conversations vous seront facturées {en_clair(min(dep, u.get('garanti') or dep), devise)}.\n\n"
                f"Pour qu'il reprenne avant, choisissez un plafond de plus de {en_clair(dep, devise)} dans votre espace MEGGA, page Abonnement.")
    return (f"plafond-proche-{p:.2f}", "Votre plafond est bientôt atteint",
            f"Vos conversations en plus coûtent {en_clair(dep, devise)} ce mois-ci, pour un plafond de {montant}. Une fois le plafond "
            "atteint, votre agent ne répondra plus aux visiteurs jusqu'au mois suivant.\n\n"
            "Pour qu'il continue, relevez le plafond dans votre espace MEGGA, page Abonnement.")


def message(choix: str, enveloppe: int, reste: int, du: bool = False) -> tuple[str, str, str] | None:
    """L'e-mail à envoyer à l'entreprise, une fois par mois et par palier : (palier, sujet, texte) ; None : rien à dire.
    `du` : une facture d'usage reste à payer, le paiement à l'usage ne la porte plus."""
    if enveloppe <= 0 or reste > enveloppe * PROCHE_PART:
        return None
    reprise = ("réglez la facture en attente dans votre espace MEGGA, page Abonnement" if du else "choisissez le paiement à l'usage dans votre espace MEGGA, page Abonnement")
    if choix == "arret" or du:
        if reste > 0:
            return ("proche", "Vos conversations du mois sont bientôt épuisées",
                    f"Il vous reste {reste} conversations sur {enveloppe} ce mois-ci. À zéro, votre agent ne répondra plus aux "
                    f"visiteurs jusqu'au mois suivant.\n\nPour qu'il continue, {reprise}.")
        return ("vide", "Votre agent ne répond plus aux visiteurs",
                f"Vos {enveloppe} conversations du mois sont épuisées"
                + (" et votre facture des conversations en plus reste à payer" if du else "") +
                ". Votre agent garde les messages reçus, mais n'y répond plus jusqu'au mois suivant.\n\n"
                f"Pour qu'il reprenne, {reprise}.")
    if reste > 0:
        return None
    suite = "Votre espace MEGGA, page Abonnement, montre le montant du mois en cours."
    fois = next((n for n in (10, 5, 3, 2) if enveloppe - reste >= n * enveloppe), None)
    if fois:
        return (f"x{fois}", f"Votre agent a mené {fois} fois plus de conversations que votre forfait",
                f"Ce mois-ci, votre agent a mené {enveloppe - reste} conversations, pour {enveloppe} comprises. Celles en plus se "
                f"paient à l'usage. {suite} Vous pouvez y arrêter le paiement à l'usage à tout moment.")
    return ("vide", "Vos conversations du mois sont épuisées, votre agent continue",
            f"Vos {enveloppe} conversations du mois sont épuisées. Vous avez choisi le paiement à l'usage : votre agent continue de "
            "répondre. Les conversations suivantes se paient selon l'usage, au tarif de MEGGA, sur une facture envoyée après la "
            f"fin du mois. {suite}")
