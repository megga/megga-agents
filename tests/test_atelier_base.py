"""L'atelier sur l'option B (phase 5 de la base chez Cloudflare ; docs/base-cloudflare/README.md, 6.4).

Sur les deux moteurs (SQLite ; Postgres avec TEST_POSTGRES_URL, une base neuve par essai : l'atelier y pose son
propriétaire, jamais dans la base partagée des essais) :
- les tables de l'atelier créées par l'import quand un export les nomme ;
- la base de l'atelier garde son propriétaire (« megga », le nom de son objet) ;
- les événements de Stripe : un seul traitement par identifiant (le registre), jamais un statut plus ancien sur un plus
  récent, les e-mails du parrainage seulement après la recopie confirmée, et le rattrapage au démarrage (GET /v1/events),
  dans l'ordre, avant d'ouvrir la route ;
- la demande d'export de la porte (/interne/exporter).
"""

from __future__ import annotations

import os
import secrets
import time

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from atelier.app import creer as creer_atelier
from noyau import stockage
from test_alertes import PorteAlertes
from test_forfaits import CATALOGUE
from test_lot5 import ADMIN, MEGGA, nouveau_client
from test_parrainage import abonner, code_de, creer_filleul, offertes, payer, resume, sujets
from test_releve import AUJOURDHUI
from test_stripe import SECRET, FauxStripe, evenement
from test_migration import neon  # noqa: F401 (la fixture : une base et un rôle neufs, comme une base de Neon)

MOTEURS = ["sqlite"] + (["postgres"] if os.environ.get("TEST_POSTGRES_URL") else [])


def _postgres(url: str) -> str:
    return url.replace("postgresql://", "postgresql+psycopg://", 1) if url.startswith("postgresql://") else url


class BaseNeuve:
    """Une base Postgres neuve, effacée à la fin : l'atelier y pose son propriétaire."""

    def __init__(self):
        u = make_url(_postgres(os.environ["TEST_POSTGRES_URL"]))
        self.nom = f"essai_atelier_{secrets.token_hex(4)}"
        self.admin = create_engine(u, isolation_level="AUTOCOMMIT")
        with self.admin.connect() as c:
            c.execute(text(f'CREATE DATABASE "{self.nom}"'))
        self.url = u.set(database=self.nom).render_as_string(hide_password=False)

    def fermer(self):
        for k in [k for k in stockage._MOTEURS if self.nom in k]:
            stockage._MOTEURS.pop(k).dispose()
        stockage._PRETES.difference_update({p for p in stockage._PRETES if self.nom in p[0]})
        with self.admin.connect() as c:
            c.execute(text(f'DROP DATABASE IF EXISTS "{self.nom}" WITH (FORCE)'))
        self.admin.dispose()


@pytest.fixture(params=MOTEURS)
def url(request, tmp_path):
    if request.param == "sqlite":
        yield f"sqlite:///{tmp_path}/atelier.db"
        return
    b = BaseNeuve()
    yield b.url
    b.fermer()


def ouvrir(url: str, faux: FauxStripe | None = None, porte=None, **env) -> TestClient:
    faux = faux or FauxStripe()
    porte = porte or PorteAlertes()
    t = TestClient(creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": url, "STRIPE_CLE": "sk_test_essai", "STRIPE_SIGNATURE": SECRET, **env},
                                 porte=porte, transport_stripe=httpx.MockTransport(faux)))
    t.stripe, t.porte, t.url = faux, porte, url
    return t


def preparer_client(t) -> None:
    nouveau_client(t)
    t.post("/atelier/clients/exemple/versions/1/activer", headers=MEGGA, json={"forcer": True})
    t.put("/atelier/forfaits", headers=MEGGA, json=CATALOGUE)
    r = t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={"forfait": "essentiel", "statut": "essai", "debut": AUJOURDHUI})
    assert r.status_code == 200, r.text


def statut(t, ident: str = "exemple") -> str:
    return next(c for c in t.get("/atelier/abonnements", headers=MEGGA).json()["clients"] if c["client"] == ident)["abonnement"]["statut"]


PAYE = {"mode": "subscription", "customer": "cus_1", "subscription": "sub_1", "payment_status": "paid",
        "metadata": {"client": "exemple", "forfait": "essentiel"}}


@pytest.fixture
def atelier(url):
    t = ouvrir(url)
    preparer_client(t)
    return t


@pytest.fixture
def parrainage(url):
    """L'atelier du parrainage (comme tests/test_parrainage.py), sur les deux moteurs : le parrain a payé, avec son adresse."""
    t = ouvrir(url)
    nouveau_client(t)
    t.put("/atelier/forfaits", headers=MEGGA, json=CATALOGUE)
    abonner(t, "exemple")
    payer(t, "exemple", "cus_p", "sub_p", courriel="parrain@exemple.ch")
    t.porte.courriels.clear()
    return t


# Les tables de l'atelier, créées par l'import (plan, 6.4 : « les tables de l'atelier se créent avant l'import »).

def remplir_atelier(url: str) -> None:
    """Une base d'atelier, faite par le code de l'atelier lui-même : ses tables propres, quelques lignes."""
    from atelier.alertes import Etats
    from atelier.forfaits import Abonnement, Abonnements
    from atelier.parrainage import Parrainages

    stockage.migrer(url)
    stockage.poser_proprietaire(url, "megga")
    reglages = stockage.Reglages(url)
    a = Abonnements(url)
    a.regler("exemple", Abonnement(forfait="essentiel", debut=AUJOURDHUI))
    a.fusionner_stripe("exemple", {"client": "cus_1", "abonnement": "sub_1"})
    a.recharger("exemple", 100, 5.0, "stripe", reference="in_1")
    p = Parrainages(url, reglages, a)
    p.rattacher("filleul", p.code("exemple")["code"])
    Etats(url).ecrire("enveloppe", "exemple", {"etat": "alerte", "depuis": 1.0, "valeur": 0.5, "envoye_le": None, "en_attente": None}, False)


def test_l_import_cree_les_tables_de_l_atelier(url, tmp_path):
    """Avant : « table absente de la base cible : megga_abonnements » ; la copie d'un atelier, comme la restauration de son
    export, échouait."""
    remplir_atelier(url)
    export = tmp_path / "atelier.jsonl"
    stockage.exporter(url, export)
    cible = f"sqlite:///{tmp_path}/copie.db"
    stockage.importer(export, cible)
    source = stockage.empreintes(url)
    assert source["megga_abonnements"]["lignes"] == 1 and source["megga_parrainages"]["lignes"] == 1
    assert stockage.comparer(source, stockage.empreintes(cible)) == []


def test_l_import_connait_toutes_les_tables_de_l_atelier(tmp_path):
    """Chaque table de l'atelier est connue de l'import (stockage.TABLES_D_AILLEURS) et naît de atelier/tables.py : une table
    oubliée ferait refuser la copie de l'atelier, ou la restauration d'un de ses exports. Comparé à l'atelier démarré
    (creer_atelier, tout son code) et aux tables que déclare son code, pas à la liste de tables.py (relecture de la phase 5)."""
    import pathlib
    import re

    from sqlalchemy import inspect

    from atelier import tables

    client, demarre, prepare = (f"sqlite:///{tmp_path}/{n}.db" for n in ("client", "demarre", "prepare"))
    stockage.preparer(client)
    ouvrir(demarre)
    stockage.preparer(prepare)
    tables.preparer(prepare)

    def noms(u: str) -> set:
        return set(inspect(stockage.moteur(u)).get_table_names())

    propres = noms(demarre) - noms(client)
    source = "".join(f.read_text(encoding="utf-8") for f in pathlib.Path("atelier").glob("*.py"))
    declarees = set(re.findall(r'_table\(\s*\w+,\s*"(\w+)"', source))
    assert len(declarees) == source.count("_table(")  # chaque appel lu, chacun sa table
    assert propres == declarees == set(stockage.TABLES_D_AILLEURS) == set(tables.NOMS)
    assert noms(prepare) - noms(client) == propres


def test_l_import_ne_cree_rien_dans_la_base_d_un_autre(tmp_path):
    """Un export de l'atelier importé par erreur dans la base d'un client : refusé (le propriétaire), et aucune table de
    l'atelier n'y naît."""
    from sqlalchemy import inspect

    source, cible = f"sqlite:///{tmp_path}/atelier.db", f"sqlite:///{tmp_path}/client.db"
    remplir_atelier(source)
    export = tmp_path / "atelier.jsonl"
    stockage.exporter(source, export)
    stockage.migrer(cible)
    stockage.poser_proprietaire(cible, "un-client")
    with pytest.raises(ValueError, match="propriétaire"):
        stockage.importer(export, cible)
    assert "megga_abonnements" not in inspect(stockage.moteur(cible)).get_table_names()


# Le propriétaire de la base de l'atelier.

def test_l_atelier_garde_son_proprietaire(url):
    """Avant : aucun ; le retour arrière de l'atelier était refusé (« la base Neon ne garde aucun propriétaire »)."""
    ouvrir(url)
    assert stockage.proprietaire(url) == "megga"


def test_l_atelier_refuse_la_base_d_un_client(url):
    stockage.migrer(url)
    stockage.poser_proprietaire(url, "un-client")
    with pytest.raises(RuntimeError, match="propriétaire"):
        ouvrir(url)


# Les événements de Stripe.

def test_un_evenement_relivre_n_est_traite_qu_une_fois(atelier):
    """Sans heure de création (le garde du statut ne joue pas) : seul l'identifiant protège. Avant : l'échec relivré
    (sa réponse perdue) remettait « en retard » un abonnement payé depuis."""
    t = atelier
    evenement(t, "checkout.session.completed", PAYE)
    evenement(t, "invoice.payment_failed", {"customer": "cus_1", "subscription": "sub_1", "metadata": {}}, ident="evt_echec")
    assert statut(t) == "retard"
    evenement(t, "invoice.paid", {"customer": "cus_1", "subscription": "sub_1", "amount_paid": 29000, "metadata": {}}, ident="evt_paye")
    assert statut(t) == "actif"
    r = evenement(t, "invoice.payment_failed", {"customer": "cus_1", "subscription": "sub_1", "metadata": {}}, ident="evt_echec")
    assert r.status_code == 200 and r.json() == {"recu": True}
    assert statut(t) == "actif"


def test_un_statut_plus_ancien_n_ecrase_pas_un_plus_recent(atelier):
    """Stripe ne garantit pas l'ordre de livraison : un paiement créé avant un échec, livré après lui, ne remet pas
    l'abonnement « actif ». Avant : il le remettait."""
    t = atelier
    t0 = int(time.time()) - 3600
    evenement(t, "checkout.session.completed", PAYE, cree=t0)
    assert statut(t) == "actif"
    evenement(t, "invoice.payment_failed", {"customer": "cus_1", "subscription": "sub_1", "metadata": {}}, cree=t0 + 200)
    assert statut(t) == "retard"
    evenement(t, "invoice.paid", {"customer": "cus_1", "subscription": "sub_1", "amount_paid": 29000, "metadata": {}}, cree=t0 + 100)
    assert statut(t) == "retard"
    evenement(t, "customer.subscription.updated", {"id": "sub_1", "customer": "cus_1", "status": "active", "metadata": {}}, cree=t0 + 150)
    assert statut(t) == "retard"
    # Plus récent : il passe ; à la même seconde aussi (Stripe ne dit pas lequel vient avant).
    evenement(t, "invoice.paid", {"customer": "cus_1", "subscription": "sub_1", "amount_paid": 29000, "metadata": {}}, cree=t0 + 300)
    assert statut(t) == "actif"
    evenement(t, "invoice.payment_failed", {"customer": "cus_1", "subscription": "sub_1", "metadata": {}}, cree=t0 + 300)
    assert statut(t) == "retard"


def test_un_statut_pose_par_megga_n_est_pas_ecrase_par_un_evenement_plus_ancien(atelier):
    from atelier.forfaits import Abonnements

    t = atelier
    echec = {"customer": "cus_1", "subscription": "sub_1", "metadata": {}}
    t0 = int(time.time()) - 3600
    evenement(t, "checkout.session.completed", PAYE, cree=t0)
    evenement(t, "invoice.payment_failed", echec, cree=t0 + 10)
    assert statut(t) == "retard"
    # MEGGA règle la situation à la main (un virement reçu) : un échec plus ancien, livré ensuite, n'y revient pas.
    abonnement = {"forfait": "essentiel", "statut": "actif", "debut": AUJOURDHUI}
    assert t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json=abonnement).status_code == 200
    evenement(t, "invoice.payment_failed", echec, cree=t0 + 20)
    assert statut(t) == "actif"
    quand = Abonnements(t.url).stripe("exemple")["statut_quand"]
    assert quand >= t0 + 3600 - 60, "l'heure du geste de MEGGA"
    # Un changement du seuil seul ne touche pas à l'heure du statut.
    assert t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={**abonnement, "seuil_recharge": 100}).status_code == 200
    assert Abonnements(t.url).stripe("exemple")["statut_quand"] == quand
    # Un échec plus récent que le geste passe.
    evenement(t, "invoice.payment_failed", echec, cree=int(time.time()) + 5)
    assert statut(t) == "retard"


def test_un_second_abonnement_n_est_annule_qu_une_fois(atelier):
    """Le second abonnement payé (deux sessions ouvertes) est annulé ; l'événement relivré ne l'annule pas de nouveau, sauf
    si l'annulation avait échoué (Stripe indisponible). Avant : chaque livraison l'annulait."""
    t = atelier
    evenement(t, "checkout.session.completed", PAYE)
    second = {**PAYE, "subscription": "sub_2"}
    t.stripe.annuler = 503
    assert evenement(t, "checkout.session.completed", second, ident="evt_second").status_code == 503
    t.stripe.annuler = 200
    assert evenement(t, "checkout.session.completed", second, ident="evt_second").status_code == 200
    assert evenement(t, "checkout.session.completed", second, ident="evt_second").status_code == 200
    annulations = [p for m, p, _, _ in t.stripe.appels if m == "DELETE"]
    assert annulations == ["/v1/subscriptions/sub_2", "/v1/subscriptions/sub_2"], "un échec, puis une seule annulation"


def en_retard(*_a, **_k):
    from noyau import base_locale

    raise base_locale.RecopieNonConfirmee("recopie en retard")


def test_les_courriels_du_parrainage_attendent_la_recopie_confirmee(parrainage, monkeypatch):
    """La résolution f8e02bde (fusion de la phase 3) les envoyait avant la confirmation : un e-mail annonçait des crédits
    qu'une panne pouvait effacer, et le rejeu les redonnait puis renvoyait l'e-mail. Désormais : aucun e-mail sans la
    recopie confirmée ; le rejeu confirmé les envoie, une seule fois."""
    from noyau import base_locale

    t = parrainage
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    payer(t, "f1", "cus_1", "sub_1", statut="unpaid", courriel="filleul@f1.ch")
    t.porte.courriels.clear()
    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    paye = {"id": "in_1", "customer": "cus_1", "amount_paid": 29000, "subscription": "sub_1", "metadata": {}}
    assert evenement(t, "invoice.paid", paye, ident="evt_paye").status_code == 503
    attendues = {"f1": ["parrainage:f1:filleul"], "exemple": ["parrainage:f1:parrain"]}
    assert offertes(t) == attendues, "les crédits sont dans la base locale"
    assert t.porte.courriels == [], "aucun e-mail tant que la recopie n'est pas confirmée"
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)
    r = evenement(t, "invoice.paid", paye, ident="evt_paye")
    assert r.status_code == 200 and r.json() == {"recu": True}
    prevenus = [("filleul@f1.ch", "e-filleul 100"),
                ("parrain@exemple.ch", "e-parrain 100")]
    assert offertes(t) == attendues and sujets(t) == prevenus
    # La fin de session du même paiement, puis une autre facture : rien de plus.
    payer(t, "f1", "cus_1", "sub_1", courriel="filleul@f1.ch")
    evenement(t, "invoice.paid", {"id": "in_2", "customer": "cus_1", "amount_paid": 29000, "subscription": "sub_1", "metadata": {}})
    assert sujets(t) == prevenus


def test_une_remise_arretee_a_mi_chemin_previent_les_deux(parrainage, monkeypatch):
    """Le crédit du parrain en panne après celui du filleul : Stripe relivre, le crédit du parrain est repris, et les deux
    sont prévenus. Avant : l'e-mail du filleul était perdu (le rejeu ne le rendait plus)."""
    from atelier.forfaits import Abonnements

    t = parrainage
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    t.porte.courriels.clear()
    vrai, pannes = Abonnements.recharger, {"n": 1}

    def recharger(self, client, conversations, prix, source, quand=None, reference=None, **k):
        if reference == "parrainage:f1:parrain" and pannes["n"]:
            pannes["n"] -= 1
            raise RuntimeError("base injoignable")
        return vrai(self, client, conversations, prix, source, quand, reference, **k)

    monkeypatch.setattr(Abonnements, "recharger", recharger)
    with pytest.raises(RuntimeError):
        payer(t, "f1", "cus_1", "sub_1", courriel="filleul@f1.ch")
    assert offertes(t) == {"f1": ["parrainage:f1:filleul"]}
    assert t.porte.courriels == []
    payer(t, "f1", "cus_1", "sub_1", courriel="filleul@f1.ch")
    assert offertes(t) == {"f1": ["parrainage:f1:filleul"], "exemple": ["parrainage:f1:parrain"]}
    assert sorted(sujets(t)) == [("filleul@f1.ch", "e-filleul 100"),
                                 ("parrain@exemple.ch", "e-parrain 100")]


def test_une_autre_confirmation_n_envoie_pas_les_courriels_d_une_recompense_ecrite_apres_elle(parrainage, monkeypatch):
    """Ma relecture : la confirmation d'un événement couvre ce qui est écrit avant elle. Une récompense écrite pendant
    qu'elle tourne (un autre événement, au même instant) n'est pas encore recopiée : ses e-mails attendent leur propre
    confirmation. Avant : la confirmation du premier les envoyait."""
    from atelier.forfaits import Abonnements
    from atelier.parrainage import Parrainages
    from noyau import base_locale

    t = parrainage
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    payer(t, "f1", "cus_1", "sub_1", statut="unpaid", courriel="filleul@f1.ch")
    t.porte.courriels.clear()

    def pendant(*_a, **_k):
        # La récompense de f1 s'écrit pendant cette confirmation-ci, après son départ : elle n'est pas dans ce qu'elle couvre.
        Parrainages(t.url, stockage.Reglages(t.url), Abonnements(t.url)).recompenser("f1")
        monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)

    monkeypatch.setattr(base_locale, "confirmer", pendant)
    r = evenement(t, "invoice.payment_failed", {"customer": "cus_p", "subscription": "sub_p", "metadata": {}})
    assert r.status_code == 200
    assert t.porte.courriels == [], "pas avant la confirmation qui couvre la récompense"
    evenement(t, "invoice.paid", {"id": "in_1", "customer": "cus_1", "amount_paid": 29000, "subscription": "sub_1", "metadata": {}})
    assert sujets(t) == [("filleul@f1.ch", "e-filleul 100"),
                         ("parrain@exemple.ch", "e-parrain 100")]


# Le rattrapage au démarrage (GET /v1/events).

def recharge_payee(ident: str, facture: str, cree: int) -> dict:
    return {"id": ident, "object": "event", "type": "invoice.paid", "created": cree,
            "data": {"object": {"id": facture, "customer": "cus_1", "currency": "usd", "amount_paid": 12000,
                                "metadata": {"type": "recharge", "client": "exemple", "conversations": "100"}}}}


def recharges(t) -> list[str]:
    from atelier.forfaits import Abonnements

    return sorted(r["reference"] for r in Abonnements(t.url).recharges(0) if r["source"] == "stripe")


def relancer(t) -> TestClient:
    """Le même atelier redémarré (le cycle de vie du serveur compris : TestClient en contexte), sur la même base."""
    return ouvrir(t.url, faux=t.stripe, porte=t.porte)


def test_le_rattrapage_au_demarrage_traite_les_evenements_manques(atelier):
    """Des événements que l'atelier n'a jamais reçus (un gel : Stripe a reçu 503) sont traités au démarrage, dans l'ordre,
    avant la route. Avant : rien, jusqu'à la relance de Stripe (des heures plus tard, et jamais après un 200)."""
    t = atelier
    evenement(t, "checkout.session.completed", PAYE)
    maintenant = int(time.time())
    t.stripe.evenements = [
        recharge_payee("evt_r1", "in_r1", maintenant + 1),
        {"id": "evt_e", "object": "event", "type": "invoice.payment_failed", "created": maintenant + 2,
         "data": {"object": {"customer": "cus_1", "subscription": "sub_1", "metadata": {}}}},
    ]
    with relancer(t) as t2:
        # Un événement plus récent arrive : la route attend la fin du rattrapage.
        r = evenement(t2, "customer.subscription.updated", {"id": "sub_1", "customer": "cus_1", "status": "active", "metadata": {}}, cree=maintenant + 3)
        assert r.status_code == 200
        assert recharges(t2) == ["in_r1"]
        assert statut(t2) == "actif", "l'échec rattrapé (créé avant) n'écrase pas la mise à jour plus récente"
        # Livré ensuite par Stripe (sa relance) : déjà traité, acquitté sans rien refaire.
        assert t2.post("/stripe").status_code == 400
        corps = recharge_payee("evt_r1", "in_r1", maintenant + 1)
        r = evenement(t2, corps["type"], corps["data"]["object"], ident="evt_r1", cree=corps["created"])
        assert r.status_code == 200 and recharges(t2) == ["in_r1"]


def test_le_rattrapage_ne_remonte_pas_avant_le_premier_demarrage(url):
    """Le premier démarrage de ce code pose un repère : rien d'avant n'est rejoué (l'ancien code l'a déjà traité, et MEGGA a
    pu changer un statut depuis). Le client existe avant : sans le repère, la vieille recharge serait comptée (relecture)."""
    from atelier.evenements import CLE_REPERE

    faux = FauxStripe()
    avant = ouvrir(url, faux=faux)
    preparer_client(avant)
    with stockage.moteur(url).begin() as c:  # la base telle que l'ancien code l'a laissée : aucun repère
        c.execute(text(f"DELETE FROM {'ai.' if url.startswith('postgres') else ''}megga_reglages WHERE cle = '{CLE_REPERE}'"))
    faux.evenements = [recharge_payee("evt_vieux", "in_vieux", int(time.time()) - 10 * 86400)]
    with ouvrir(url, faux=faux) as t:
        assert evenement(t, "checkout.session.completed", PAYE).status_code == 200
        assert recharges(t) == []
        assert t.get("/atelier/stripe/rattrapage", headers=MEGGA).json()["lus"] == 0


def test_le_rattrapage_apres_une_restauration(atelier, tmp_path):
    """Une restauration (à un instant donné, ou depuis un export) ramène la base avant un événement que Stripe a déjà vu
    acquitté : il ne le relivrera jamais. Le rattrapage le retrouve dans sa liste et le traite. Avant : perdu."""
    t = atelier
    # Le premier événement : le premier rattrapage pose le repère (rien d'avant lui n'est relu).
    assert evenement(t, "checkout.session.completed", PAYE, ident="evt_lien").status_code == 200
    maintenant = int(time.time())
    lien = {"id": "evt_lien", "object": "event", "type": "checkout.session.completed", "created": maintenant, "data": {"object": PAYE}}
    avant = tmp_path / "avant.jsonl"
    stockage.exporter(t.url, avant)
    r2 = recharge_payee("evt_r2", "in_r2", maintenant + 1)
    assert evenement(t, "invoice.paid", r2["data"]["object"], ident="evt_r2", cree=r2["created"]).status_code == 200
    assert recharges(t) == ["in_r2"]
    t.stripe.evenements = [lien, r2]
    stockage.importer(avant, t.url)  # la base d'avant l'événement, comme après une restauration
    assert recharges(t) == []
    with relancer(t) as t2:
        assert evenement(t2, "customer.subscription.updated", {"id": "sub_1", "customer": "cus_1", "status": "active", "metadata": {}}).status_code == 200
        assert recharges(t2) == ["in_r2"]


def test_une_cle_sans_droit_sur_les_evenements_ne_ferme_pas_la_route(atelier):
    """Ma relecture : une clé restreinte sans la lecture des événements (403), ou refusée (401), ne se réparera pas seule.
    Le rattrapage est alors impossible : la route ouvre quand même (comme avant la phase 5), /sante le dit, sans rien de la
    clé. Avant : 503 à chaque événement, pour toujours (Stripe abandonne après trois jours)."""
    t = atelier
    for statut_http in (403, 401):
        t.stripe.lister = statut_http
        with relancer(t) as t2:
            assert evenement(t2, "checkout.session.completed", PAYE).status_code == 200, statut_http
            etat = t2.get("/sante").json()["stripe"]
            assert etat["rattrape"] is False and "droit" in etat["erreur"], etat
            assert "sk_" not in etat["erreur"]
    assert statut(t) == "actif"


def test_l_etat_du_rattrapage_se_lit_par_megga_seulement(atelier):
    """Le déroulé 12 vérifie le rattrapage après la bascule de l'atelier : /sante n'est pas joignable par l'opérateur."""
    from test_lot5 import jeton_client

    t = atelier
    t.stripe.evenements = [recharge_payee("evt_r9", "in_r9", int(time.time()) + 5)]
    with relancer(t) as t2:
        assert evenement(t2, "checkout.session.completed", PAYE).status_code == 200
        etat = t2.get("/atelier/stripe/rattrapage", headers=MEGGA).json()
        assert etat == {"ouvert": True, "rattrape": True, "erreur": None, "lus": 1, "traites": 1}, etat
        assert t2.get("/atelier/stripe/rattrapage", headers=jeton_client(t2)).status_code == 403
        assert t2.get("/atelier/stripe/rattrapage", headers={**MEGGA, "x-megga-client": "exemple"}).status_code == 403


def test_deux_rattrapages_ne_tournent_jamais_ensemble(atelier):
    """Ma relecture : la boucle du démarrage et la route menaient chacune un rattrapage, en même temps : un second
    abonnement annulé deux fois chez Stripe, et le registre qui finissait par dire « non annulé ». Un seul passage à la
    fois ; l'autre l'attend."""
    import asyncio

    from atelier import routes_stripe
    from atelier.evenements import Evenements

    t = atelier
    evenement(t, "checkout.session.completed", PAYE)
    t.stripe.evenements = [{"id": "evt_second", "object": "event", "type": "checkout.session.completed", "created": int(time.time()) + 5,
                            "data": {"object": {**PAYE, "subscription": "sub_2"}}}]
    vrai = t.stripe.liste

    def lente(r):  # Stripe répond lentement : les deux passages se chevauchent
        time.sleep(0.3)
        return vrai(r)

    t.stripe.liste = lente
    app = creer_atelier({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": t.url, "STRIPE_CLE": "sk_test_essai", "STRIPE_SIGNATURE": SECRET},
                        porte=t.porte, transport_stripe=httpx.MockTransport(t.stripe))

    async def deux_passages():
        await asyncio.gather(app.state.rattrapage.boucle(), app.state.rattrapage.boucle())

    asyncio.run(deux_passages())
    annulations = [p for m, p, _, _ in t.stripe.appels if m == "DELETE"]
    assert annulations == ["/v1/subscriptions/sub_2"], annulations
    assert Evenements(t.url).fait("evt_second") == routes_stripe.SECOND_ANNULE


def test_la_liste_des_evenements_par_pages_du_plus_ancien_au_plus_recent():
    """GET /v1/events rend les plus récents d'abord, par pages de 100 : le rattrapage les reprend toutes et les remet dans
    l'ordre de création ; à la même seconde, l'ordre de Stripe est gardé."""
    import asyncio

    from atelier.stripe import Stripe

    faux = FauxStripe()
    faux.evenements = [recharge_payee(f"evt_{i:03d}", f"in_{i:03d}", 1_000 + i // 3) for i in range(250)]
    liste = asyncio.run(Stripe("sk_test_essai", httpx.MockTransport(faux)).evenements(1_000, ("invoice.paid",)))
    assert [e["id"] for e in liste] == [f"evt_{i:03d}" for i in range(250)]
    pages = [c for m, p, c, _ in faux.appels if p == "/v1/events"]
    assert len(pages) == 3


def test_l_adresse_de_stripe_ne_sort_jamais_du_poste():
    """MEGGA_STRIPE_API (les essais de bout en bout) : seulement vers ce poste ; la clé part avec chaque appel."""
    from atelier.stripe import API, adresse_api

    assert adresse_api({}) == API
    assert adresse_api({"MEGGA_STRIPE_API": "http://127.0.0.1:9100/v1/"}) == "http://127.0.0.1:9100/v1"
    for autre in ("https://exemple.com/v1", "http://127.0.0.1.exemple.com:80/v1", "http://localhost:80/v1/../x", "http://10.0.0.1:80/v1"):
        assert adresse_api({"MEGGA_STRIPE_API": autre}) == API, autre


def test_la_route_de_stripe_attend_le_rattrapage(atelier):
    """Tant que le rattrapage n'a pas réussi (Stripe injoignable), la route répond 503 : Stripe relivrera."""
    t = atelier
    t.stripe.lister = 500
    with relancer(t) as t2:
        r = evenement(t2, "checkout.session.completed", PAYE)
        assert r.status_code == 503, r.text
        assert statut(t2) == "essai", "rien n'est traité avant le rattrapage"
        t2.stripe.lister = 200
        assert evenement(t2, "checkout.session.completed", PAYE).status_code == 200
        assert statut(t2) == "actif"


# La demande d'export de la porte.

def test_l_export_de_l_atelier_par_la_porte(url):
    """Avant : la route n'existait pas ; sur l'option B, les exports de l'atelier étaient refusés (phase-4.md, 5.7)."""
    t = ouvrir(url, INTERNE_TOKEN="interne")
    assert t.post("/interne/exporter", json={"genre": "quotidien"}).status_code == 401
    assert t.post("/interne/exporter", json={"genre": "quotidien"}, headers={"x-megga-interne": "faux"}).status_code == 401
    r = t.post("/interne/exporter", json={"genre": "quotidien"}, headers={"x-megga-interne": "interne"})
    assert r.status_code == 409 and "option B" in r.json()["erreur"]


# De bout en bout (Postgres local pour « Neon », le vrai Litestream, la vraie amorce, le vrai atelier, la vraie réserve) :
# l'atelier écrit sur « Neon » ; sa migration (la copie refusée tant que la base peut écrire, puis la copie, la vérification
# après une vraie restauration, la bascule) ; sur l'option B, le rattrapage au démarrage, un événement acquitté seulement
# après sa recopie (une panne brutale juste après ne le perd pas), les e-mails du parrainage après la recopie, l'export
# chiffré et la restauration de l'atelier depuis lui (le rattrapage rend ce qui l'a suivi) ; puis le retour arrière, et tout
# ce qui a été écrit sur l'option B est de nouveau sur « Neon ».

class FauxStripeHttp(__import__("http.server").server.BaseHTTPRequestHandler):
    """L'API de Stripe sur ce poste (MEGGA_STRIPE_API) : le FauxStripe des essais, derrière un vrai serveur HTTP."""

    faux: FauxStripe | None = None

    def _servir(self):
        corps = self.rfile.read(int(self.headers.get("content-length") or 0))
        r = self.faux(httpx.Request(self.command, f"http://stripe{self.path}", headers=dict(self.headers), content=corps))
        self.send_response(r.status_code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(r.content)))
        self.end_headers()
        self.wfile.write(r.content)

    do_GET = do_POST = do_DELETE = _servir

    def log_message(self, *_):
        pass


class FaussePorteHttp(__import__("http.server").server.BaseHTTPRequestHandler):
    """La porte, réduite à l'envoi d'un e-mail (POST /admin/courriel) : l'adresse et l'e-mail (résumé) notés."""

    courriels: list = []

    def do_POST(self):  # noqa: N802
        import json

        corps = json.loads(self.rfile.read(int(self.headers.get("content-length") or 0)) or b"{}")
        if self.path != "/admin/courriel":
            self.send_response(404)
            self.end_headers()
            return
        FaussePorteHttp.courriels.append((corps.get("a"), resume(corps["donnees"])))
        reponse = b'{"envoye": true}'
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(reponse)))
        self.end_headers()
        self.wfile.write(reponse)

    def log_message(self, *_):
        pass


def certificat_d_essai(dossier) -> tuple[str, str]:
    """Un certificat auto-signé pour 127.0.0.1 : la fausse porte parle https, comme la vraie (atelier/porte.py n'accepte
    que https : le jeton d'administration y passe). L'atelier lui fait confiance par SSL_CERT_FILE (httpx)."""
    import datetime
    import ipaddress

    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID

    cle = ec.generate_private_key(ec.SECP256R1())
    nom = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "127.0.0.1")])
    maintenant = datetime.datetime.now(datetime.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(nom).issuer_name(nom).public_key(cle.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(maintenant - datetime.timedelta(minutes=5))
            .not_valid_after(maintenant + datetime.timedelta(days=1))
            .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), critical=False)
            .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
            .add_extension(x509.KeyUsage(digital_signature=True, key_cert_sign=True, crl_sign=True, content_commitment=False, key_encipherment=False,
                                         data_encipherment=False, key_agreement=False, encipher_only=False, decipher_only=False), critical=True)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(cle.public_key()), critical=False)
            .sign(cle, hashes.SHA256()))
    chemin_cert, chemin_cle = dossier / "porte.pem", dossier / "porte.cle"
    chemin_cert.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    chemin_cle.write_bytes(cle.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    return str(chemin_cert), str(chemin_cle)


@pytest.fixture
def banc_atelier(tmp_path, monkeypatch):
    import shutil
    import threading
    from http.server import ThreadingHTTPServer

    from test_amorce import LITESTREAM
    from test_migration import BancMigration

    if not os.environ.get("TEST_POSTGRES_URL") or not LITESTREAM or not shutil.which("node"):
        pytest.skip("TEST_POSTGRES_URL, Litestream (MEGGA_LITESTREAM_ESSAI) ou Node absent")
    # La réserve du poste sert l'atelier : sa famille, son nom d'objet, son propriétaire.
    monkeypatch.setenv("RESERVE_FAMILLE", "atelier")
    monkeypatch.setenv("RESERVE_IDENTIFIANT", "megga")
    monkeypatch.setenv("RESERVE_PROPRIETAIRE", "megga")
    b = BancMigration(tmp_path)
    FauxStripeHttp.faux = b.stripe = FauxStripe()
    FaussePorteHttp.courriels = []
    import ssl

    serveurs = [ThreadingHTTPServer(("127.0.0.1", 0), FauxStripeHttp), ThreadingHTTPServer(("127.0.0.1", 0), FaussePorteHttp)]
    cert, cle = certificat_d_essai(tmp_path)
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(cert, cle)
    serveurs[1].socket = tls.wrap_socket(serveurs[1].socket, server_side=True)
    for s in serveurs:
        threading.Thread(target=s.serve_forever, daemon=True).start()
    b.env_atelier = {"MEGGA_SERVICE": "atelier", "ADMIN_TOKEN": ADMIN, "STRIPE_CLE": "sk_test_essai", "STRIPE_SIGNATURE": SECRET,
                     "MEGGA_STRIPE_API": f"http://127.0.0.1:{serveurs[0].server_address[1]}/v1",
                     "PORTE_URL": f"https://127.0.0.1:{serveurs[1].server_address[1]}", "SSL_CERT_FILE": cert, "INTERNE_TOKEN": "interne"}
    yield b
    b.fermer()
    for s in serveurs:
        s.shutdown()


def _atelier_neon(b, url: str):
    """L'atelier sur « Neon » : l'amorce sans MEGGA_RECOPIE lance le noyau tel quel, en service « atelier »."""
    import subprocess
    import sys

    from test_amorce import RACINE, port_libre

    b.port = port_libre()
    env = {**os.environ, **b.env_atelier, "DATABASE_URL": url, "PORT": str(b.port), "AGNO_TELEMETRY": "false"}
    for k in ("MEGGA_RECOPIE", "DATABASE_URL_NEON", "RESERVE_FAMILLE", "RESERVE_IDENTIFIANT", "RESERVE_PROPRIETAIRE"):
        env.pop(k, None)
    b.journal = open(b.dossier / f"atelier-neon-{b.port}.log", "w")
    p = subprocess.Popen([sys.executable, "-m", "noyau.amorce"], cwd=RACINE, env=env, stdout=b.journal, stderr=subprocess.STDOUT, start_new_session=True)
    b.processus.append(p)
    for _ in range(150):
        if b.sonder()[0] == 200:
            return p
        assert p.poll() is None, (b.dossier / f"atelier-neon-{b.port}.log").read_text()[-3000:]
        time.sleep(0.2)
    raise AssertionError("l'atelier sur Postgres ne répond pas")


def _appel(b, chemin: str, methode: str = "GET", corps=None, entetes=None, delai: float = 30.0):
    from test_amorce import lire

    return lire(f"http://127.0.0.1:{b.port}{chemin}", methode, corps, {**MEGGA, **(entetes or {})}, delai=delai)


def _stripe(b, genre: str, objet: dict, ident: str, cree: int | None = None, delai: float = 30.0):
    """Un événement signé, envoyé à l'atelier qui tourne ; rend le statut HTTP."""
    import json

    from test_amorce import lire
    from test_stripe import signer

    e = {"id": ident, "object": "event", "type": genre, "data": {"object": objet}, **({"created": cree} if cree else {})}
    return lire(f"http://127.0.0.1:{b.port}/stripe", "POST", e, {"stripe-signature": signer(json.dumps(e).encode())}, delai=delai)[0]


def _rattrapage(b) -> dict:
    """L'état du rattrapage des événements de Stripe (GET /atelier/stripe/rattrapage), une fois fini."""
    for _ in range(150):
        etat = _appel(b, "/atelier/stripe/rattrapage")[1]
        if etat.get("rattrape") or etat.get("erreur"):
            return etat
        time.sleep(0.2)
    raise AssertionError(f"le rattrapage ne finit pas : {etat}")


def _statut(b, ident: str = "exemple") -> str:
    return next(c for c in _appel(b, "/atelier/abonnements")[1]["clients"] if c["client"] == ident)["abonnement"]["statut"]


def _local(b, sql: str) -> list:
    import sqlite3

    with sqlite3.connect(f"file:{b.donnees}/base.db?mode=ro", uri=True) as c:
        return [tuple(x) for x in c.execute(sql)]


def _neon(url: str, sql: str) -> list:
    from sqlalchemy.pool import NullPool

    e = create_engine(_postgres(url), poolclass=NullPool)
    try:
        with e.connect() as c:
            return [tuple(x) for x in c.execute(text(sql))]
    finally:
        e.dispose()


def test_l_atelier_de_bout_en_bout(banc_atelier, neon, monkeypatch):
    import base64
    import io
    import json

    from noyau import sauvegarde
    from test_exercices import servir_restauration
    from test_migration import SORTIES_NEON
    from test_sauvegarde import paire

    b = banc_atelier
    mesures: dict = {}
    schema = stockage.SCHEMA

    def paye(ident, cus, sub, statut="paid", courriel=None):
        return {"mode": "subscription", "customer": cus, "subscription": sub, "payment_status": statut,
                "metadata": {"client": ident, "forfait": "essentiel"}, **({"customer_details": {"email": courriel}} if courriel else {})}

    def envoye(genre: str, objet: dict, ident: str) -> int:
        """Un événement livré à l'atelier et gardé chez Stripe, comme les vrais : GET /v1/events le rend ensuite, et chaque
        rattrapage le relit (déjà au registre, il n'est pas retraité)."""
        e = {"id": ident, "object": "event", "type": genre, "created": int(time.time()), "data": {"object": objet}}
        b.stripe.evenements.append(e)
        return _stripe(b, genre, objet, ident, cree=e["created"])

    # 1. Sur « Neon » : l'atelier écrit. Deux clients, un parrainage, des paiements, chacun traité une fois et noté.
    p = _atelier_neon(b, neon.url)
    assert _appel(b, "/atelier/clients", "POST", {"config": __import__("test_lot5").conf_exemple()})[0] == 201
    assert _appel(b, "/atelier/forfaits", "PUT", CATALOGUE)[0] == 200
    abonnement = {"forfait": "essentiel", "statut": "essai", "debut": AUJOURDHUI}
    assert _appel(b, "/atelier/clients/exemple/abonnement", "PUT", abonnement)[0] == 200
    assert envoye("checkout.session.completed", paye("exemple", "cus_p", "sub_p", courriel="parrain@exemple.ch"), "evt_parrain") == 200
    code = _appel(b, "/atelier/clients/exemple/parrainage", entetes={"x-megga-client": "exemple"})[1]["code"]
    filleul = {"gabarit": "generaliste", "nom_agent": "Max", "parrain": code,
               "client": {"id": "f1", "entreprise": "Entreprise f1", "zone": "europe", "numero_id": "100000000000011"}}
    assert _appel(b, "/atelier/clients", "POST", filleul)[1].get("parrainage") == "rattache"
    assert _appel(b, "/atelier/clients/f1/abonnement", "PUT", abonnement)[0] == 200
    assert envoye("checkout.session.completed", paye("f1", "cus_1", "sub_1", "unpaid", "filleul@f1.ch"), "evt_f1") == 200
    assert _statut(b) == "actif" and _statut(b, "f1") == "essai"
    assert stockage.proprietaire(neon.url) == "megga"
    assert {r[0] for r in _neon(neon.url, f'SELECT id FROM "{schema}".megga_stripe_evenements')} == {"evt_parrain", "evt_f1"}
    assert b.arreter(p)[0] in SORTIES_NEON
    FaussePorteHttp.courriels.clear()
    # 2. Pendant le gel, Stripe crée un événement que l'atelier ne reçoit pas (la porte répond 503) : une recharge payée.
    t0 = int(time.time())
    b.stripe.evenements.append(recharge_payee("evt_r1", "in_r1", t0 + 1))
    # 3. La migration : refusée tant que la base peut écrire ; puis la copie, la vérification après une vraie restauration.
    assert b.harnais("migrer?genre=aller")["lignee"] == 1
    neon.oublier()
    code, _ = b.service_migration(neon.url)
    assert code == 3
    assert "pas en lecture seule" in b.harnais("terminer_migration")["raison"]
    neon.droit_ecriture(False)
    t = time.monotonic()
    assert b.harnais("migrer?genre=aller")["lignee"] == 2
    code, copie_s = b.service_migration(neon.url)
    assert code == 0, (b.dossier / "amorce.log")
    assert b.harnais("terminer_migration") == {"suite": "verification"}
    code, verification_s = b.service_migration(neon.url)
    assert code == 0
    assert b.harnais("terminer_migration") == {"bascule": True, "lignee": 2}
    mesures["bascule_s"] = round(time.monotonic() - t, 2)
    migration = b.harnais("migration", "GET")
    copie, verification = migration["copie"], migration["verification"]
    assert copie["ecarts"] == [] and verification["ecarts"] == [] and verification["comparees"] > 0, migration
    # 4. Sur l'option B : le rattrapage au démarrage traite la recharge manquée, avant la route.
    t = time.monotonic()
    p = b.demarrer(**b.env_atelier)
    for _ in range(150):
        sante = _appel(b, "/sante")[1]
        if sante.get("stripe", {}).get("rattrape"):
            break
        time.sleep(0.2)
    mesures["demarrage_et_rattrapage_s"] = round(time.monotonic() - t, 2)
    assert sante["stripe"] == {"rattrape": True}, sante
    assert _local(b, "SELECT reference FROM megga_recharges WHERE source = 'stripe'") == [("in_r1",)]
    # Stripe rend les trois événements de la fenêtre ; seul celui du gel est traité (les deux autres sont au registre).
    assert _rattrapage(b) == {"ouvert": True, "rattrape": True, "erreur": None, "lus": 3, "traites": 1}
    # Un événement n'est acquitté qu'après sa recopie : R2 retenu au-delà du délai de la confirmation, 503 et aucun e-mail.
    paiement_f1 = {"id": "in_f1", "customer": "cus_1", "amount_paid": 29000, "subscription": "sub_1", "metadata": {}}
    b.harnais("retenir?ms=12000")
    assert _stripe(b, "invoice.paid", paiement_f1, "evt_paye_f1", delai=60) == 503
    assert FaussePorteHttp.courriels == [], "aucun e-mail du parrainage avant la recopie confirmée"
    b.harnais("retenir?ms=0")
    # Relivré par Stripe (ses relances, de plus en plus espacées) : 503 tant que Litestream rattrape l'envoi retenu, puis
    # acquitté, sans rien retraiter ; les e-mails partent après la recopie, une seule fois.
    t = time.monotonic()
    relivraisons = 1
    while _stripe(b, "invoice.paid", paiement_f1, "evt_paye_f1", delai=60) != 200:
        assert time.monotonic() - t < 120, "la recopie n'est pas revenue"
        assert FaussePorteHttp.courriels == []
        relivraisons += 1
        time.sleep(2)
    mesures["recopie_revenue_s"], mesures["relivraisons"] = round(time.monotonic() - t, 1), relivraisons
    assert sorted(FaussePorteHttp.courriels) == [("filleul@f1.ch", "e-filleul 100"),
                                                 ("parrain@exemple.ch", "e-parrain 100")]
    # Acquitté, puis une panne brutale tout de suite : rien de ce qui a été acquitté ne se perd (le RPO nul de 2.2).
    assert _stripe(b, "invoice.payment_failed", {"customer": "cus_p", "subscription": "sub_p", "metadata": {}}, "evt_echec", cree=t0 + 2) == 200
    b.tuer(p)
    p = b.demarrer(**b.env_atelier)
    assert _statut(b) == "retard"
    assert {r[0] for r in _local(b, "SELECT id FROM megga_stripe_evenements")} >= {"evt_r1", "evt_paye_f1", "evt_echec"}
    # L'export chiffré de l'atelier, par l'entrée des exports.
    privee, publique = paire()
    statut_export, export = _appel(b, "/interne/exporter", "POST", {"genre": "quotidien", "cle_publique": base64.b64encode(publique).decode()},
                                   {"x-megga-interne": "interne"}, delai=120)
    assert statut_export == 200 and export["cle"].startswith("quotidien/") and export["lignes"] > 0, export
    assert any(e["cle"].startswith("quotidien/atelier/megga/") for e in b.harnais("exports", "GET")), "rangé dans le dossier de l'atelier"
    # Après l'export, une recharge payée, acquittée. Puis la restauration de l'atelier depuis cet export, par le service des
    # clients : la base revient à l'export, et la recharge d'après revient par le rattrapage au démarrage (Stripe la rend),
    # sans aucun e-mail de nouveau.
    r2 = recharge_payee("evt_r2", "in_r2", int(time.time()))
    b.stripe.evenements.append(r2)
    assert _stripe(b, "invoice.paid", r2["data"]["object"], "evt_r2", cree=r2["created"]) == 200
    assert b.arreter(p)[0] == 0
    entete = base64.b64decode(b.harnais(f"entete?cle={export['cle']}", "GET")["entete"])
    donnees = sauvegarde.ouvrir_enveloppe(sauvegarde.lire_entete(io.BytesIO(entete))[0], privee).hex()
    t = time.monotonic()
    ouverte = b.harnais(f"restaurer?export={export['cle']}&cle_donnees={donnees}")
    assert ouverte["source"] is None, ouverte
    code, restauration_s = servir_restauration(b)
    assert code == 0, sorted(b.dossier.glob("amorce-*.log"))
    assert b.harnais("terminer")["bascule"] is True
    assert _local(b, "SELECT reference FROM megga_recharges WHERE source = 'stripe'") == [("in_r1",)], "l'état de l'export"
    FaussePorteHttp.courriels.clear()
    p = b.demarrer(**b.env_atelier)
    assert _rattrapage(b) == {"ouvert": True, "rattrape": True, "erreur": None, "lus": 4, "traites": 1}
    mesures["restauration_export_s"] = round(time.monotonic() - t, 2)
    assert sorted(_local(b, "SELECT reference FROM megga_recharges WHERE source = 'stripe'")) == [("in_r1",), ("in_r2",)]
    assert _statut(b) == "retard" and FaussePorteHttp.courriels == []
    assert b.arreter(p)[0] == 0
    # 5. Le retour arrière : refusé tant que la base est en lecture seule ; puis tout revient sur « Neon ».
    b.harnais("migrer?genre=retour")
    code, _ = b.service_migration(neon.url)
    assert code == 3
    assert "encore en lecture seule" in b.harnais("terminer_migration")["raison"]
    neon.droit_ecriture(True)
    # Le retour ramène la lignée en vigueur, celle que porte la base restaurée : elle est lue dans la réserve, jamais écrite
    # en dur. Un bail tiré pendant une écriture encore en cours ouvre légitimement une lignée neuve de plus
    # (porte/src/recopie.js, nouveauBail), et le numéro attendu glissait d'un (relecture du 08.12.2026). Que le scénario
    # entier ne brûle que trois lignées n'est plus dit ici : porte/test/recopie.test.js le tient (lignee_neuve est faux sans
    # écriture en cours), avec porte/test/migration.test.js et porte/test/restauration.test.js.
    courante = b.harnais("etat", "GET")["lignee"]
    # Au moins la lignée ouverte par la restauration : le retour ne repart jamais d'une lignée d'avant elle.
    assert courante >= ouverte["cible"], (courante, ouverte)
    ouvert =b.harnais("migrer?genre=retour")
    assert ouvert.get("lignee") == courante, ouvert  # ouvert sur la lignée en vigueur, jamais refusé en silence
    code, retour_s = b.service_migration(neon.url)
    assert code == 0
    assert b.harnais("terminer_migration") == {"retour": True, "lignee": courante}
    quitte = b.harnais("etat", "GET")
    assert quitte["active"] is False and courante in [a["lignee"] for a in quitte["abandonnees"]], quitte
    retour = b.harnais("migration", "GET")["retour"]
    assert retour["ecarts"] == [] and retour["comparees"] > 0, retour
    # 6. De nouveau sur « Neon » : la recharge rattrapée, la récompense, l'échec, le registre ; un événement relivré n'est
    # pas retraité.
    p = _atelier_neon(b, neon.url)
    assert _statut(b) == "retard"
    assert sorted(r[0] for r in _neon(neon.url, f'SELECT reference FROM "{schema}".megga_recharges')) == [
        "in_r1", "in_r2", "parrainage:f1:filleul", "parrainage:f1:parrain"]
    # Le registre est revenu avec le reste : les quatre événements de Stripe relus, aucun retraité.
    assert _rattrapage(b) == {"ouvert": True, "rattrape": True, "erreur": None, "lus": 4, "traites": 0}
    FaussePorteHttp.courriels.clear()
    assert _stripe(b, "invoice.paid", paiement_f1, "evt_paye_f1") == 200
    assert FaussePorteHttp.courriels == []
    assert b.arreter(p)[0] in SORTIES_NEON
    # Aucun journal ne cite l'adresse, le rôle ou le mot de passe de « Neon », ni la clé de Stripe.
    mot = make_url(neon.url).password
    for journal in b.dossier.glob("*.log"):
        contenu = journal.read_text(errors="replace")
        assert "postgresql" not in contenu and neon.role not in contenu and mot not in contenu and "sk_test_essai" not in contenu, journal.name
    mesures.update(copie_s=round(copie_s, 2), verification_s=round(verification_s, 2), retour_s=round(retour_s, 2),
                   service_restauration_s=round(restauration_s, 2), lignes=copie["lignes"],
                   tables=copie["tables"], comparees=[copie["comparees"], verification["comparees"], retour["comparees"]],
                   export_octets=export["octets"], ecarts=0)
    if os.environ.get("MEGGA_ATELIER_SORTIE"):
        with open(os.environ["MEGGA_ATELIER_SORTIE"], "w") as f:
            json.dump({"quand": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), **mesures}, f, ensure_ascii=False, indent=2)


def test_le_journal_de_pilotage_suit_aussi_l_atelier():
    """scripts/suivre_migration.py (déroulé 12) : « atelier » désigne l'atelier (un identifiant réservé, jamais celui d'un
    client) et se lit sur /admin/atelier/base. Avant : /admin/clients/atelier/base, un 404, l'outil aveugle."""
    import importlib.util
    import json
    import threading
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    from test_amorce import RACINE

    chemins = []

    class Porte(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            chemins.append(self.path)
            corps = json.dumps({"recopie": {"migration": None}}).encode()
            self.send_response(200)
            self.send_header("content-length", str(len(corps)))
            self.end_headers()
            self.wfile.write(corps)

        def log_message(self, *_):
            pass

    serveur = ThreadingHTTPServer(("127.0.0.1", 0), Porte)
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    try:
        spec = importlib.util.spec_from_file_location("suivre", os.path.join(RACINE, "scripts", "suivre_migration.py"))
        suivre = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(suivre)
        porte = f"http://127.0.0.1:{serveur.server_address[1]}"
        suivre.lire_base(porte, "atelier", "jeton-essai")
        suivre.lire_base(porte, "canari", "jeton-essai")
    finally:
        serveur.shutdown()
    assert chemins == ["/admin/atelier/base", "/admin/clients/canari/base"]


# Les relectures de la phase 5 : chaque constat avec son essai, rouge sur le code relu.

def test_un_evenement_que_l_atelier_ne_sait_pas_appliquer_ne_bloque_pas_le_rattrapage(atelier):
    """Relecture : un seul événement que traiter ne sait pas appliquer (une facture de recharge au nombre de conversations
    illisible) arrêtait le rattrapage à chaque passage, et la route restait fermée, tant que Stripe le listait (30 jours).
    Il est sauté (et retenté au rattrapage suivant), nommé dans l'état ; les autres passent."""
    t = atelier
    evenement(t, "checkout.session.completed", PAYE)
    maintenant = int(time.time())
    poison = recharge_payee("evt_poison", "in_poison", maintenant + 1)
    poison["data"]["object"]["metadata"]["conversations"] = "cent"
    t.stripe.evenements = [poison, recharge_payee("evt_r5", "in_r5", maintenant + 2)]
    with relancer(t) as t2:
        assert evenement(t2, "invoice.payment_failed", {"customer": "cus_1", "subscription": "sub_1", "metadata": {}}, cree=maintenant + 3).status_code == 200
        assert recharges(t2) == ["in_r5"]
        etat = t2.get("/atelier/stripe/rattrapage", headers=MEGGA).json()
        assert etat["ouvert"] is True and "evt_poison" in (etat["erreur"] or ""), etat


class PorteEnPanne(PorteAlertes):
    """La porte : en panne pour les e-mails tant que `panne`, ou lente (`delai` secondes par e-mail). `entres` note chaque
    envoi dès qu'il lui arrive, avant son délai et son issue : ce qu'une requête lui a confié avant de répondre (confies)."""

    def __init__(self, **k):
        super().__init__(**k)
        self.panne, self.delai = False, 0.0
        self.entres: list = []

    async def courriel_gabarit(self, a, donnees, theme="clair"):
        import asyncio

        self.entres.append((a, donnees))
        await asyncio.sleep(self.delai)
        if self.panne:
            raise RuntimeError("porte injoignable")
        return await super().courriel_gabarit(a, donnees, theme)


PREVENUS = [("filleul@f1.ch", "e-filleul 100"),
            ("parrain@exemple.ch", "e-parrain 100")]


def parrainage_avec(url, porte):
    t = ouvrir(url, porte=porte)
    nouveau_client(t)
    t.put("/atelier/forfaits", headers=MEGGA, json=CATALOGUE)
    abonner(t, "exemple")
    payer(t, "exemple", "cus_p", "sub_p", courriel="parrain@exemple.ch")
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    payer(t, "f1", "cus_1", "sub_1", statut="unpaid", courriel="filleul@f1.ch")
    porte.courriels.clear()
    getattr(porte, "entres", []).clear()
    return t


def confies(porte) -> list:
    """Ce qu'une requête a confié à la porte avant de répondre : (adresse, résumé), comme `sujets`, mais noté à l'entrée de
    la porte, avant son délai et son issue."""
    return [(a, resume(d)) for a, d in porte.entres]


def test_un_courriel_dont_l_envoi_echoue_reste_du(url, monkeypatch):
    """Relecture : les e-mails étaient retirés de la base avant leur envoi ; la porte en panne, ils étaient perdus (déjà vrai
    avant la phase 5). Un e-mail n'est retiré qu'une fois parti ; il repart à la confirmation suivante."""
    sans_espacement(monkeypatch)
    porte = PorteEnPanne()
    t = parrainage_avec(url, porte)
    porte.panne = True
    paye = {"id": "in_1", "customer": "cus_1", "amount_paid": 29000, "subscription": "sub_1", "metadata": {}}
    assert evenement(t, "invoice.paid", paye).status_code == 200, "l'e-mail ne fait jamais échouer l'événement"
    assert porte.courriels == []
    porte.panne = False
    evenement(t, "invoice.payment_failed", {"customer": "cus_p", "subscription": "sub_p", "metadata": {}})
    assert sujets(t) == PREVENUS
    evenement(t, "invoice.payment_failed", {"customer": "cus_p", "subscription": "sub_p", "metadata": {}})
    assert sujets(t) == PREVENUS, "une seule fois"


def test_un_rattrapage_coupe_pendant_l_envoi_ne_perd_pas_les_courriels(url, monkeypatch):
    """Relecture : la route mène le rattrapage dans un délai ; coupé pendant l'envoi des e-mails, il les perdait (retirés,
    jamais envoyés). Ils restent dus, et partent au passage suivant."""
    from atelier import routes_stripe
    from noyau import base_locale

    porte = PorteEnPanne()
    t = parrainage_avec(url, porte)
    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    paye = {"id": "in_1", "customer": "cus_1", "amount_paid": 29000, "subscription": "sub_1", "metadata": {}}
    assert evenement(t, "invoice.paid", paye, ident="evt_paye").status_code == 503
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)
    # Un autre atelier (un redémarrage), une seule boucle asyncio comme sous uvicorn : son premier rattrapage échoue
    # (Stripe 500) ; le suivant, mené par la route, est coupé par son délai pendant l'envoi (une porte lente).
    t.stripe.lister = 500
    with ouvrir(url, faux=t.stripe, porte=porte) as t2:
        time.sleep(0.3)
        t.stripe.lister = 200
        monkeypatch.setattr(routes_stripe, "ATTENTE_RATTRAPAGE_S", 0.5)
        porte.delai = 1.0
        assert evenement(t2, "invoice.paid", paye, ident="evt_paye").status_code == 503
        time.sleep(1.2)  # l'envoi en cours va au bout dans sa tâche
        porte.delai = 0.0
        monkeypatch.setattr(routes_stripe, "ATTENTE_RATTRAPAGE_S", 8.0)
        assert evenement(t2, "invoice.paid", paye, ident="evt_paye").status_code == 200
        assert sorted(sujets(t2)) == PREVENUS, sujets(t2)


def test_le_code_annonce_au_filleul_est_ecrit_avant_la_confirmation(parrainage, monkeypatch):
    """Relecture : l'e-mail du filleul annonce son code de parrainage ; ce code était créé après la confirmation, à l'envoi.
    Une panne juste après l'envoi l'effaçait : l'e-mail annonçait un code inconnu. Il est écrit avec la récompense."""
    from atelier.forfaits import Abonnements
    from atelier.parrainage import Parrainages
    from noyau import base_locale

    t = parrainage
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))  # le filleul n'a pas encore de code à lui
    payer(t, "f1", "cus_1", "sub_1", statut="unpaid", courriel="filleul@f1.ch")
    t.porte.courriels.clear()
    vus = []

    def regarder(*_a, **_k):
        e = stockage.moteur(t.url)
        with e.connect() as c:
            nom = "ai.megga_parrainage_codes" if t.url.startswith("postgres") else "megga_parrainage_codes"
            vus.append([r[0] for r in c.execute(text(f"SELECT code FROM {nom} WHERE client = 'f1'"))])

    monkeypatch.setattr(base_locale, "confirmer", regarder)
    assert Parrainages(t.url, stockage.Reglages(t.url), Abonnements(t.url)).dus() == []
    evenement(t, "invoice.paid", {"id": "in_1", "customer": "cus_1", "amount_paid": 29000, "subscription": "sub_1", "metadata": {}})
    assert vus and vus[-1], "le code existe déjà quand la confirmation part"
    assert t.porte.courriels[0][2]["code"] == vus[-1][0]


def test_les_courriels_annoncent_le_credit_donne(parrainage, monkeypatch):
    """Relecture : le texte prenait le réglage du moment de l'envoi ; changé entre le crédit et l'envoi (une recopie en
    retard), l'e-mail annonçait un autre nombre que le crédit. Il annonce le crédit donné."""
    from noyau import base_locale

    t = parrainage
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    payer(t, "f1", "cus_1", "sub_1", statut="unpaid", courriel="filleul@f1.ch")
    t.porte.courriels.clear()
    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    paye = {"id": "in_1", "customer": "cus_1", "amount_paid": 29000, "subscription": "sub_1", "metadata": {}}
    assert evenement(t, "invoice.paid", paye, ident="evt_paye").status_code == 503
    assert t.put("/atelier/parrainage", headers=MEGGA, json={"conversations_parrain": 50, "conversations_filleul": 50}).status_code == 200
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)
    assert evenement(t, "invoice.paid", paye, ident="evt_paye").status_code == 200
    assert sujets(t) == PREVENUS, sujets(t)


def test_un_second_abonnement_relivre_apres_la_resiliation_du_premier_est_relie(atelier):
    """Relecture : l'annulation rejouait une décision figée au registre. Le premier abonnement résilié entre-temps, la
    relivraison du second l'annulait quand même : le client restait sans abonnement. Elle est rejugée sur l'état du moment."""
    t = atelier
    evenement(t, "checkout.session.completed", PAYE)
    second = {**PAYE, "subscription": "sub_2"}
    t.stripe.annuler = 503
    assert evenement(t, "checkout.session.completed", second, ident="evt_second").status_code == 503
    t.stripe.annuler = 200
    evenement(t, "customer.subscription.deleted", {"id": "sub_1", "customer": "cus_1", "metadata": {"forfait": "essentiel"}})
    assert statut(t) == "parti"
    assert evenement(t, "checkout.session.completed", second, ident="evt_second").status_code == 200
    assert [p for m, p, _, _ in t.stripe.appels if m == "DELETE"] == ["/v1/subscriptions/sub_2"], "seulement la tentative ratée"
    assert statut(t) == "actif"


def test_le_registre_ne_remplace_pas_une_annulation_faite():
    """Relecture : deux livraisons du même événement au même instant l'annulent deux fois ; « non annulé » (la seconde, un
    refus de Stripe) remplaçait « annulé » au registre. Le résultat ne change que s'il est encore celui d'avant."""
    import tempfile

    from atelier import routes_stripe
    from atelier.evenements import Evenements

    with tempfile.TemporaryDirectory() as d:
        r = Evenements(f"sqlite:///{d}/r.db")
        r.noter("evt_x", "checkout.session.completed", 1, routes_stripe.SECOND_ABONNEMENT)
        assert r.changer("evt_x", routes_stripe.SECOND_ANNULE, si=routes_stripe.SECOND_ABONNEMENT) is True
        assert r.changer("evt_x", routes_stripe.SECOND_NON_ANNULE, si=routes_stripe.SECOND_ABONNEMENT) is False
        assert r.fait("evt_x") == routes_stripe.SECOND_ANNULE


def test_l_e_mail_d_inscription_attend_la_recopie_confirmee(parrainage, monkeypatch):
    """Relecture : « Quelqu'un a rejoint MEGGA grâce à vous » partait sans la recopie confirmée du rattachement ; une panne
    juste après l'effaçait. Sans confirmation, il ne part pas (il n'annonce rien d'acquis) ; il reste dû et part à la
    confirmation suivante, ici celle d'un autre rattachement (relecture de la ronde : il était perdu)."""
    from noyau import base_locale

    t = parrainage
    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    assert t.porte.courriels == []
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)
    creer_filleul(t, "f2", "100000000000012", parrain=code_de(t))
    assert [s for _, s, _ in t.porte.courriels] == ["e-inscrit"], "le sien seulement"
    assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200  # la confirmation suivante
    assert [s for _, s, _ in t.porte.courriels] == ["e-inscrit"] * 2
    assert dus(t) == []


def test_le_registre_garde_une_heure_de_creation_apres_2038(url):
    """Relecture : `cree` était un entier de 32 bits sous Postgres ; une heure de Stripe après le 19.01.2038 n'y tenait pas."""
    from atelier.evenements import Evenements

    r = Evenements(url)
    assert r.noter("evt_2040", "invoice.paid", 2_210_000_000, "mois payé") is True
    assert r.depuis() >= 2_210_000_000 - 4 * 86400


def test_les_recharges_attendent_le_rattrapage(atelier):
    """Relecture : la boucle des recharges n'attendait pas le rattrapage. Après une restauration de plus d'un jour, elle
    pouvait reprendre une clé d'idempotence expirée chez Stripe et prélever une seconde fois. Elle attend la route ouverte."""
    t = atelier
    t.post("/atelier/clients/exemple/stripe/lien", headers=MEGGA)
    evenement(t, "checkout.session.completed", PAYE)
    t.put("/atelier/clients/exemple/abonnement", headers=MEGGA, json={"forfait": "essentiel", "statut": "actif", "debut": AUJOURDHUI,
                                                                      "seuil_recharge": 250})
    t.stripe.lister = 500
    with relancer(t) as t2:
        r = t2.post("/atelier/recharges/evaluer", headers=MEGGA).json()
        assert r["recharges"] == [] and r.get("attente") == "rattrapage", r
        assert not [p for _, p, _, _ in t2.stripe.appels if p == "/v1/invoices"], "aucun prélèvement"


# L'import et la migration (relecture de la phase 5).

def test_une_ligne_refusee_par_la_base_cible_nomme_sa_table(tmp_path):
    """Relecture : un doublon de facture dans megga_recharges (une base d'avant l'index unique) faisait refuser l'import par
    « IntegrityError (IntegrityError) », sans dire où chercher. La raison nomme la table."""
    from atelier.forfaits import Abonnement, Abonnements

    source = f"sqlite:///{tmp_path}/source.db"
    remplir_atelier(source)
    with stockage.moteur(source).begin() as c:
        c.execute(text("DROP INDEX ux_megga_recharges_reference"))
    Abonnements(source).regler("autre", Abonnement(forfait="essentiel", debut=AUJOURDHUI))
    with stockage.moteur(source).begin() as c:
        c.execute(text("INSERT INTO megga_recharges (client, quand, conversations, prix, source, reference) VALUES ('exemple', 1, 100, 5.0, 'stripe', 'in_1')"))
    export = tmp_path / "doublon.jsonl"
    stockage.exporter(source, export)
    with pytest.raises(ValueError, match="megga_recharges"):
        stockage.importer(export, f"sqlite:///{tmp_path}/cible.db")


def test_l_export_de_l_atelier_ne_vide_pas_une_base_sans_proprietaire_qui_a_des_donnees(tmp_path):
    """Relecture : les tables de l'atelier naissaient aussi dans une base qui ne garde aucun propriétaire et qui a des
    données (une base de client d'avant la phase 4) ; l'export de l'atelier la vidait. Elles ne naissent que dans une base
    vide ou dans celle de l'atelier : ici, refusé comme avant, rien de vidé."""
    source, cible = f"sqlite:///{tmp_path}/atelier.db", f"sqlite:///{tmp_path}/client.db"
    remplir_atelier(source)
    export = tmp_path / "atelier.jsonl"
    stockage.exporter(source, export)
    stockage.preparer(cible)
    stockage.Fil(cible).noter("+41790000001", "recu", "texte", "un message", quand=1.0)
    with pytest.raises(ValueError, match="table absente"):
        stockage.importer(export, cible)
    assert stockage.empreintes(cible)["megga_fil"]["lignes"] == 1


def test_une_base_d_atelier_d_avant_la_phase_5_se_met_a_jour_au_demarrage(url):
    """Le premier démarrage de ce code sur la base Neon de l'atelier (R52) : la colonne a_prevenir ajoutée, à 0 pour les
    récompenses d'avant (aucun e-mail renvoyé), la table du registre créée, le propriétaire et le repère posés."""
    from atelier.evenements import CLE_REPERE
    from atelier.forfaits import Abonnements
    from atelier.parrainage import Parrainages

    t = ouvrir(url)
    nouveau_client(t)
    t.put("/atelier/forfaits", headers=MEGGA, json=CATALOGUE)
    abonner(t, "exemple")
    payer(t, "exemple", "cus_p", "sub_p", courriel="parrain@exemple.ch")
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    payer(t, "f1", "cus_1", "sub_1", courriel="filleul@f1.ch")  # une récompense faite et annoncée (l'ancien code aussi)
    pg = url.startswith("postgres")
    s = "ai." if pg else ""
    # La base telle que l'ancien code l'a laissée : ni colonne, ni registre, ni propriétaire, ni repère.
    with stockage.moteur(url).begin() as c:
        c.execute(text(f"ALTER TABLE {s}megga_parrainages DROP COLUMN a_prevenir"))
        c.execute(text(f"DROP TABLE {s}megga_stripe_evenements"))
        c.execute(text(f"DELETE FROM {s}megga_reglages WHERE cle IN ('{stockage.CLE_PROPRIETAIRE}', '{CLE_REPERE}')"))
    stockage._PRETES.difference_update({k for k in stockage._PRETES if k[1] in ("megga_parrainages", "megga_stripe_evenements")})
    ouvrir(url)  # le premier démarrage de la phase 5
    assert stockage.proprietaire(url) == "megga"
    p = Parrainages(url, stockage.Reglages(url), Abonnements(url))
    assert p.dus() == [], "aucune récompense d'avant n'est annoncée de nouveau"
    with stockage.moteur(url).connect() as c:
        assert c.execute(text(f"SELECT count(*) FROM {s}megga_stripe_evenements")).scalar() == 0


def test_une_facture_sous_la_version_basil_de_l_api_de_stripe(parrainage):
    """Depuis la version 2025-03-31.basil de l'API de Stripe, une facture ne porte plus `subscription` : son abonnement est
    dans `parent.subscription_details.subscription`. Le webhook suit la version de son point d'accès, GET /v1/events celle
    du compte à la création de l'événement : les deux formes peuvent arriver. Avant : sous la nouvelle forme, la facture
    d'un autre abonnement changeait le statut du client, et celle du premier abonnement payé ne récompensait jamais le
    parrainage (relecture de la phase 5 ; « Invoicing resources now specify how they were generated », lu le 29.11.2026)."""
    t = parrainage
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    payer(t, "f1", "cus_1", "sub_1", statut="unpaid", courriel="filleul@f1.ch")

    def facture(ident: str, sub: str) -> dict:
        return {"id": ident, "customer": "cus_1", "amount_paid": 29000, "metadata": {},
                "parent": {"type": "subscription_details", "subscription_details": {"subscription": sub, "metadata": {}}}}

    def statut() -> str:
        return next(c for c in t.get("/atelier/abonnements", headers=MEGGA).json()["clients"] if c["client"] == "f1")["abonnement"]["statut"]

    # La facture refusée d'un autre abonnement : le statut du client ne change pas.
    assert evenement(t, "invoice.payment_failed", facture("in_x", "sub_9")).status_code == 200
    assert statut() == "essai"
    # La facture payée de l'abonnement relié : actif, et le parrainage récompensé.
    assert evenement(t, "invoice.paid", facture("in_1", "sub_1")).status_code == 200
    assert statut() == "actif"
    assert offertes(t) == {"f1": ["parrainage:f1:filleul"], "exemple": ["parrainage:f1:parrain"]}


# La relecture de la ronde (d2ca255a) : un saut au rattrapage sur une erreur passagère, le second abonnement rejugé avec
# les heures de Stripe, les clés d'envoi retenues, l'envoi sans fin, l'e-mail d'inscription, un réglage illisible.

JOUR = 86400
PAYE_F1 = {"id": "in_1", "customer": "cus_1", "amount_paid": 29000, "subscription": "sub_1", "metadata": {}}
ECHEC_P = {"customer": "cus_p", "subscription": "sub_p", "metadata": {}}


def livrer(t, genre, objet, ident=None, cree=None, essais=6):
    """Comme Stripe : relivré après un 503 (au plus `essais` fois)."""
    for _ in range(essais):
        r = evenement(t, genre, objet, ident=ident, cree=cree)
        if r.status_code != 503:
            return r
        time.sleep(0.5)
    return r


def etat_rattrapage(t) -> dict:
    for _ in range(100):
        etat = t.get("/atelier/stripe/rattrapage", headers=MEGGA).json()
        if etat["rattrape"] or etat["erreur"]:
            return etat
        time.sleep(0.1)
    return etat


def dus(t) -> list:
    from atelier.forfaits import Abonnements
    from atelier.parrainage import Parrainages

    return Parrainages(t.url, stockage.Reglages(t.url), Abonnements(t.url)).dus()


def filleul_qui_attend(t) -> None:
    """f1, rattaché à « exemple », sa session de paiement « unpaid » : la facture payée le récompense."""
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    payer(t, "f1", "cus_1", "sub_1", statut="unpaid", courriel="filleul@f1.ch")
    t.porte.courriels.clear()


class PorteSansReponse(PorteAlertes):
    """La porte envoie l'e-mail, puis sa réponse se perd (un délai dépassé, la connexion coupée après l'envoi)."""

    async def courriel_gabarit(self, a, donnees, theme="clair"):
        from atelier.porte import PorteErreur

        await super().courriel_gabarit(a, donnees, theme)
        raise PorteErreur(0, "sans réponse (ReadTimeout)")


class PorteQuiRefuse(PorteAlertes):
    """La porte refuse l'adresse du filleul pour de bon (400) ; ou, `statut` donné, échoue ainsi pour lui."""

    def __init__(self, statut: int = 400, **k):
        super().__init__(**k)
        self.essais, self.statut = 0, statut

    async def courriel_gabarit(self, a, donnees, theme="clair"):
        from atelier.porte import PorteErreur

        if a == "filleul@f1.ch":
            self.essais += 1
            raise PorteErreur(self.statut, "refusé")
        return await super().courriel_gabarit(a, donnees, theme)


def test_une_erreur_passagere_au_rattrapage_ne_saute_pas_l_evenement(atelier, tmp_path, monkeypatch):
    """Une restauration ramène la base avant une recharge payée, que Stripe a vue acquittée : il ne la relivrera jamais.
    Au redémarrage, une erreur passagère de la base sur cet événement (« database is locked »). Avant : l'événement était
    sauté comme un événement illisible, la route ouverte ; puis la fenêtre de relecture passait au-delà de lui, et la
    recharge payée était perdue pour de bon. Une erreur de la base fait échouer le rattrapage, réessayé (relecture)."""
    from sqlalchemy.exc import OperationalError

    from atelier.evenements import CLE_REPERE
    from atelier.forfaits import Abonnements

    t = atelier
    maintenant = int(time.time())
    assert livrer(t, "checkout.session.completed", PAYE, ident="evt_lien", cree=maintenant - 5 * JOUR).status_code == 200
    stockage.Reglages(t.url).ecrire(CLE_REPERE, maintenant - 20 * JOUR)  # ce code tourne depuis 20 jours
    avant = tmp_path / "avant.jsonl"
    stockage.exporter(t.url, avant)  # l'export de la nuit
    r2 = recharge_payee("evt_r2", "in_r2", maintenant - 4 * JOUR)
    assert livrer(t, "invoice.paid", r2["data"]["object"], ident="evt_r2", cree=r2["created"]).status_code == 200
    assert recharges(t) == ["in_r2"]
    t.stripe.evenements = [r2]
    stockage.importer(avant, t.url)  # la restauration depuis l'export
    assert recharges(t) == []
    vrai, pannes = Abonnements.recharger, {"n": 1}

    def recharger(self, client, conversations, prix, source, quand=None, reference=None, avec=None, devise=None):
        if reference == "in_r2" and pannes["n"]:
            pannes["n"] -= 1
            raise OperationalError("INSERT INTO megga_recharges", {}, Exception("database is locked"))
        return vrai(self, client, conversations, prix, source, quand, reference, avec, devise)

    monkeypatch.setattr(Abonnements, "recharger", recharger)
    with relancer(t) as t2:
        echec = {"customer": "cus_1", "subscription": "sub_1", "metadata": {}}
        assert livrer(t2, "invoice.payment_failed", echec, cree=maintenant).status_code == 200
        assert recharges(t2) == ["in_r2"], etat_rattrapage(t2)
    with relancer(t) as t3:  # le redémarrage suivant
        maj = {"id": "sub_1", "customer": "cus_1", "status": "active", "metadata": {}}
        assert livrer(t3, "customer.subscription.updated", maj, cree=maintenant + 1).status_code == 200
        assert recharges(t3) == ["in_r2"]


def test_un_second_abonnement_rejuge_avec_les_heures_de_stripe_est_actif(atelier):
    """Comme test_un_second_abonnement_relivre_apres_la_resiliation_du_premier_est_relie, mais chaque événement porte son
    heure de création, comme chez Stripe. Avant : le second était relié au rejugement, mais « actif » était refusé par le
    garde des dates (la résiliation du premier est plus récente que la fin de session du second) : le client payait sub_2
    et restait « parti » (relecture)."""
    from atelier.forfaits import Abonnements

    t = atelier
    t0 = int(time.time()) - 3600
    assert evenement(t, "checkout.session.completed", PAYE, cree=t0).status_code == 200
    second = {**PAYE, "subscription": "sub_2"}
    t.stripe.annuler = 503
    assert evenement(t, "checkout.session.completed", second, ident="evt_second", cree=t0 + 10).status_code == 503
    t.stripe.annuler = 200
    fin = {"id": "sub_1", "customer": "cus_1", "metadata": {"forfait": "essentiel"}}
    assert evenement(t, "customer.subscription.deleted", fin, cree=t0 + 20).status_code == 200
    assert statut(t) == "parti"
    assert evenement(t, "checkout.session.completed", second, ident="evt_second", cree=t0 + 10).status_code == 200
    assert (Abonnements(t.url).stripe("exemple").get("abonnement"), statut(t)) == ("sub_2", "actif")


def test_une_erreur_au_milieu_de_la_preparation_ne_retient_aucun_courriel(parrainage, monkeypatch):
    """La préparation prend l'e-mail du filleul, puis une erreur de la base sur celui du parrain. Avant : seule la seconde
    clé était rendue ; la première restait prise dans le processus, et l'e-mail du filleul ne partait plus jusqu'au
    redémarrage (relecture)."""
    from sqlalchemy.exc import OperationalError

    from atelier.forfaits import Abonnements

    t = parrainage
    filleul_qui_attend(t)
    vrai, pannes = Abonnements.recharge, {"n": 1}

    def recharge(self, reference):
        if reference == "parrainage:f1:parrain" and pannes["n"]:
            pannes["n"] -= 1
            raise OperationalError("SELECT megga_recharges", {}, Exception("server closed the connection unexpectedly"))
        return vrai(self, reference)

    monkeypatch.setattr(Abonnements, "recharge", recharge)
    assert evenement(t, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 200  # les e-mails ne font rien échouer
    for _ in range(3):  # Stripe relivre ; d'autres événements passent
        assert evenement(t, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 200
    assert sorted(sujets(t)) == PREVENUS and dus(t) == []


def test_un_rattrapage_coupe_pendant_la_preparation_ne_retient_aucun_courriel(parrainage, monkeypatch):
    """Le rattrapage mené par la route, coupé par son délai pendant que la préparation tourne dans son fil : avant, le fil
    prenait les clés et rendait ses messages à personne ; les e-mails ne partaient plus jusqu'au redémarrage (relecture).
    Une seule boucle asyncio (le TestClient en contexte), comme sous uvicorn."""
    from atelier import routes_stripe
    from atelier.parrainage import Parrainages
    from noyau import base_locale

    t = parrainage
    filleul_qui_attend(t)
    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    assert evenement(t, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 503  # crédits écrits, recopie en retard
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)
    t.stripe.lister = 500  # le premier passage de la boucle du démarrage échoue : elle attend 5 s
    with ouvrir(t.url, faux=t.stripe, porte=t.porte) as t2:
        time.sleep(0.3)
        t.stripe.lister = 200
        vrai = Parrainages.a_envoyer

        def lent(self, dus_):
            time.sleep(1.0)  # la fin du délai de la route tombe pendant la préparation
            return vrai(self, dus_)

        monkeypatch.setattr(Parrainages, "a_envoyer", lent)
        monkeypatch.setattr(routes_stripe, "ATTENTE_RATTRAPAGE_S", 0.5)
        assert evenement(t2, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 503
        time.sleep(1.0)
        monkeypatch.setattr(Parrainages, "a_envoyer", vrai)
        monkeypatch.setattr(routes_stripe, "ATTENTE_RATTRAPAGE_S", 8.0)
        for _ in range(3):
            assert evenement(t2, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 200
        assert sorted(sujets(t2)) == PREVENUS


def test_un_rattrapage_coupe_pendant_le_retrait_ne_renvoie_pas_l_e_mail(parrainage, monkeypatch):
    """Le rattrapage mené par la route, coupé pendant que le retrait d'un e-mail parti tourne dans son fil. Avant : la clé
    était rendue tout de suite, le bit pas encore retiré ; l'événement suivant renvoyait l'e-mail, sans aucune panne
    (relecture). Une seule boucle asyncio, comme sous uvicorn."""
    from atelier import routes_stripe
    from atelier.parrainage import Parrainages
    from noyau import base_locale

    t = parrainage
    filleul_qui_attend(t)
    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    assert evenement(t, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 503
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)
    t.stripe.lister = 500
    with ouvrir(t.url, faux=t.stripe, porte=t.porte) as t2:
        time.sleep(0.3)
        t.stripe.lister = 200
        vrai = Parrainages._retirer

        def lent(self, filleul, bit):
            time.sleep(1.0)
            return vrai(self, filleul, bit)

        monkeypatch.setattr(Parrainages, "_retirer", lent)
        monkeypatch.setattr(routes_stripe, "ATTENTE_RATTRAPAGE_S", 0.5)
        assert evenement(t2, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 503
        monkeypatch.setattr(Parrainages, "_retirer", vrai)
        monkeypatch.setattr(routes_stripe, "ATTENTE_RATTRAPAGE_S", 8.0)
        assert evenement(t2, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 200
        time.sleep(2.2)
        assert evenement(t2, "invoice.payment_failed", ECHEC_P).status_code == 200
        assert sorted(sujets(t2)) == PREVENUS, "chaque e-mail une fois"


def test_le_rattrapage_coupe_pendant_l_envoi_n_envoie_chaque_e_mail_qu_une_fois(url, monkeypatch):
    from atelier import routes_stripe
    from noyau import base_locale

    class PorteLente(PorteAlertes):
        delai = 0.0

        async def courriel_gabarit(self, a, donnees, theme="clair"):
            import asyncio

            await asyncio.sleep(self.delai)
            return await super().courriel_gabarit(a, donnees, theme)

    porte = PorteLente()
    t = parrainage_avec(url, porte)
    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    assert evenement(t, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 503
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)
    t.stripe.lister = 500  # le premier passage de la boucle du démarrage échoue : la route mène le suivant
    with ouvrir(url, faux=t.stripe, porte=porte) as t2:  # une seule boucle asyncio, comme sous uvicorn
        time.sleep(0.3)
        t.stripe.lister = 200
        monkeypatch.setattr(routes_stripe, "ATTENTE_RATTRAPAGE_S", 0.5)
        porte.delai = 1.0
        assert evenement(t2, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 503
        time.sleep(1.2)
        porte.delai = 0.0
        monkeypatch.setattr(routes_stripe, "ATTENTE_RATTRAPAGE_S", 8.0)
        assert evenement(t2, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 200
        assert sorted(sujets(t2)) == PREVENUS


def test_une_reponse_perdue_compte_l_e_mail_comme_parti(url):
    """La porte a envoyé l'e-mail, sa réponse s'est perdue (on ne sait pas si elle a agi). Avant : l'e-mail restait dû et
    repartait à chaque événement de Stripe, sans borne (relecture). Désormais compté comme parti : au plus une fois."""
    t = parrainage_avec(url, PorteSansReponse())
    assert evenement(t, "invoice.paid", PAYE_F1).status_code == 200
    for _ in range(3):  # d'autres événements de Stripe, sans panne de l'atelier
        assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sorted(sujets(t)) == PREVENUS and dus(t) == []


def test_un_refus_definitif_de_la_porte_ne_se_retente_pas(url):
    """La porte refuse l'adresse pour de bon (400). Avant : retenté à chaque événement, pour toujours (relecture)."""
    porte = PorteQuiRefuse()
    t = parrainage_avec(url, porte)
    assert evenement(t, "invoice.paid", PAYE_F1).status_code == 200
    for _ in range(5):
        assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert porte.essais == 1 and dus(t) == []
    assert sujets(t) == [("parrain@exemple.ch", "e-parrain 100")]


def test_une_panne_passagere_de_la_porte_se_retente_trois_fois_au_plus(url, monkeypatch):
    """Le service d'e-mail refuse (502) pour le filleul : l'e-mail reste dû et repart à la confirmation suivante (les essais
    espacés), trois essais au plus dans ce processus, puis il est abandonné (journalisé). Avant : retenté à chaque
    événement, sans borne."""
    sans_espacement(monkeypatch)
    porte = PorteQuiRefuse(statut=502)
    t = parrainage_avec(url, porte)
    assert evenement(t, "invoice.paid", PAYE_F1).status_code == 200
    assert porte.essais == 1 and [b for _, b in dus(t)] == [1]
    for _ in range(5):
        assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert porte.essais == 3 and dus(t) == []


def test_la_porte_dit_si_un_appel_sans_reponse_a_pu_agir():
    """Statut 0 : la porte n'a pas répondu. Sans connexion établie, elle n'a rien fait (sans_effet : l'e-mail reste dû) ;
    une réponse perdue après l'envoi de la demande peut avoir agi (compté comme parti)."""
    import asyncio

    from atelier.porte import Porte, PorteErreur

    def appel(erreur):
        def transport(_):
            raise erreur

        p = Porte("https://porte.exemple", "jeton", transport=httpx.MockTransport(transport))
        try:
            asyncio.run(p.courriel_gabarit("a@exemple.ch", {"id": "e-plafond", "plafond": 10, "lien": "https://app.megga.ai"}))
        except PorteErreur as e:
            return e.statut, e.sans_effet
        return None

    requete = httpx.Request("POST", "https://porte.exemple/admin/courriel")
    assert appel(httpx.ConnectError("refusé", request=requete)) == (0, True)
    assert appel(httpx.ConnectTimeout("délai", request=requete)) == (0, True)
    assert appel(httpx.ReadTimeout("délai", request=requete)) == (0, False)
    assert appel(httpx.RemoteProtocolError("coupé", request=requete)) == (0, False)


def test_l_e_mail_d_inscription_part_a_la_confirmation_suivante(parrainage, monkeypatch):
    """R2 lent : la recopie du rattachement n'est pas confirmée en 10 s, sans panne. Avant : l'e-mail d'inscription était
    abandonné alors que le rattachement est gardé. Il est désormais dû dans la transaction du rattachement, et part à la
    confirmation suivante (relecture)."""
    from noyau import base_locale

    t = parrainage
    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    r = t.post("/atelier/clients", headers=MEGGA, json={
        "gabarit": "generaliste", "nom_agent": "Max", "parrain": code_de(t),
        "client": {"id": "f1", "entreprise": "Entreprise f1", "zone": "europe", "numero_id": "100000000000011"}})
    assert r.status_code == 201 and r.json().get("parrainage") == "rattache", r.text
    assert sujets(t) == []
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)  # la recopie a repris
    vue = t.get("/atelier/parrainages", headers=MEGGA).json()["parrainages"]
    assert [(p["filleul"], p["parrain"], p["etat"]) for p in vue] == [("f1", "exemple", "inscrit")]
    for _ in range(2):  # d'autres confirmations
        assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sujets(t) == [("parrain@exemple.ch", "e-inscrit 100")] and dus(t) == []


def test_un_reglage_du_parrainage_illisible_ne_ferme_pas_la_route_de_stripe(atelier):
    """Un réglage que ce code ne sait pas lire (écrit par une autre image, un champ de plus). Avant : la préparation des
    e-mails le lisait à chaque confirmation, même sans e-mail dû ; chaque événement de chaque client recevait 500, et le
    rattrapage échouait : la route restait fermée (relecture). Les e-mails ne font jamais échouer un événement."""
    t = atelier
    assert evenement(t, "checkout.session.completed", PAYE).status_code == 200  # route ouverte, aucun parrainage
    stockage.Reglages(t.url).ecrire("parrainage", {"actif": True, "conversations_parrain": 100, "conversations_filleul": 100,
                                                   "plafond_annuel": 10, "duree_jours": 30})
    echec = {"customer": "cus_1", "subscription": "sub_1", "metadata": {}}
    assert evenement(t, "invoice.payment_failed", echec).status_code == 200
    with relancer(t) as t2:
        paye = {"customer": "cus_1", "subscription": "sub_1", "amount_paid": 29000, "metadata": {}}
        assert livrer(t2, "invoice.paid", paye, essais=3).status_code == 200
        assert t2.get("/atelier/stripe/rattrapage", headers=MEGGA).json()["rattrape"] is True


@pytest.mark.parametrize("facture, attendu", [
    ({"subscription": "sub_1"}, "sub_1"),
    ({"subscription": {"id": "sub_1", "object": "subscription"}}, "sub_1"),
    ({"subscription": None, "parent": {"type": "subscription_details", "subscription_details": {"subscription": "sub_1"}}}, "sub_1"),
    ({"parent": {"type": "subscription_details", "subscription_details": {"subscription": {"id": "sub_1"}}}}, "sub_1"),
    ({"parent": {"type": "quote_details", "quote_details": {"quote": "qt_1"}, "subscription_details": None}}, None),
    ({"parent": None}, None),
    ({"subscription": ""}, None),
    ({}, None),
])
def test_l_abonnement_d_une_facture_sous_ses_deux_formes(facture, attendu):
    from atelier.routes_stripe import abonnement_de_la_facture

    assert abonnement_de_la_facture(facture) == attendu


def test_une_facture_basil_d_un_abonnement_resilie_est_ignoree(atelier):
    t = atelier
    t0 = int(time.time()) - 3600
    assert evenement(t, "checkout.session.completed", PAYE, cree=t0).status_code == 200
    fin = {"id": "sub_1", "customer": "cus_1", "metadata": {"forfait": "essentiel"}}
    assert evenement(t, "customer.subscription.deleted", fin, cree=t0 + 10).status_code == 200
    basil = {"id": "in_tard", "customer": "cus_1", "amount_paid": 29000, "metadata": {},
             "parent": {"type": "subscription_details", "subscription_details": {"subscription": "sub_1", "metadata": {}}}}
    assert evenement(t, "invoice.paid", basil, cree=t0 + 20).status_code == 200
    assert statut(t) == "parti", "la facture tardive d'un abonnement résilié ne remet pas « actif »"


def test_seul_un_e_mail_que_la_porte_refuse_lui_meme_est_abandonne():
    """Un 401 (le jeton de l'atelier refusé), un 404, un 502 (le service d'e-mail) ou un 503 (la porte sans réglage) ne
    disent rien de l'e-mail : il reste dû (trois essais au plus). Seul un refus de l'e-mail lui-même (400) l'abandonne."""
    from atelier.parrainage import issue_de
    from atelier.porte import PorteErreur

    assert issue_de(None) == "parti" and issue_de(PorteErreur(200, "réponse illisible")) == "parti"
    assert [issue_de(PorteErreur(s, "x")) for s in (400, 413, 422)] == ["refuse"] * 3
    # La porte injoignable ou mal réglée : l'e-mail n'y est pour rien, ses essais ne s'usent pas.
    assert [issue_de(PorteErreur(s, "x")) for s in (401, 403, 404, 429, 503)] == ["en_attente"] * 5
    assert [issue_de(PorteErreur(s, "x")) for s in (408, 500, 502, 504)] == ["a_reprendre"] * 4
    assert issue_de(PorteErreur(0, "sans réponse (ReadTimeout)")) == "parti"
    assert issue_de(PorteErreur(0, "sans réponse (ConnectError)", sans_effet=True)) == "en_attente"
    assert issue_de(RuntimeError("porte injoignable")) == "a_reprendre"


# La relecture de la seconde ronde (4e5c1a56) : un envoi coupé après le départ, les essais épuisés en une seconde, le
# rejugement sans abonnement vivant, un retrait en échec, l'e-mail d'inscription d'un parrainage refusé, une réponse 200
# illisible, la saisie d'un code qui attend les e-mails des autres.

INSCRIPTION = "e-inscrit"


def sans_espacement(monkeypatch) -> None:
    """Les essais d'un e-mail en échec, sans attente entre eux (les essais qui relivrent tout de suite)."""
    from atelier import parrainage as module

    monkeypatch.setattr(module, "ESPACEMENTS", (0, 0))


class PorteQuiEnvoiePuisTarde(PorteAlertes):
    """La porte envoie l'e-mail tout de suite, puis sa réponse tarde."""

    delai = 0.0

    async def courriel_gabarit(self, a, donnees, theme="clair"):
        import asyncio

        r = await super().courriel_gabarit(a, donnees, theme)
        await asyncio.sleep(self.delai)
        return r


def test_un_envoi_coupe_par_le_delai_de_la_route_apres_son_depart_n_est_pas_renvoye(url, monkeypatch):
    """La porte a envoyé, sa réponse tarde, et le délai de la route (8 s, ici 0,5 s) coupe le rattrapage qui l'attend.
    Avant : l'e-mail était rendu, et repartait au passage suivant (relecture de la seconde ronde). L'envoi va au bout dans
    sa propre tâche."""
    from atelier import routes_stripe
    from noyau import base_locale

    porte = PorteQuiEnvoiePuisTarde()
    t = parrainage_avec(url, porte)
    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    assert evenement(t, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 503
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)
    t.stripe.lister = 500
    with ouvrir(url, faux=t.stripe, porte=porte) as t2:  # une seule boucle asyncio, comme sous uvicorn
        time.sleep(0.3)
        t.stripe.lister = 200
        monkeypatch.setattr(routes_stripe, "ATTENTE_RATTRAPAGE_S", 0.5)
        porte.delai = 1.0
        assert evenement(t2, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 503
        time.sleep(1.2)
        porte.delai = 0.0
        monkeypatch.setattr(routes_stripe, "ATTENTE_RATTRAPAGE_S", 8.0)
        assert evenement(t2, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 200
        assert sorted(sujets(t2)) == PREVENUS, "chaque e-mail une fois"


def test_un_envoi_coupe_par_l_arret_du_serveur_apres_son_depart_n_est_pas_renvoye(url, monkeypatch):
    """Le même par l'arrêt ordinaire du serveur (le cycle de vie coupe la boucle du rattrapage) : l'arrêt attend l'envoi en
    cours (quelques secondes au plus). Avant : renvoyé au redémarrage (relecture de la seconde ronde)."""
    from noyau import base_locale

    porte = PorteQuiEnvoiePuisTarde()
    t = parrainage_avec(url, porte)
    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    assert evenement(t, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 503
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)
    porte.delai = 3.0
    with relancer(t):  # la boucle du démarrage : le rattrapage, puis les e-mails dus
        time.sleep(0.8)  # le premier e-mail est parti, sa réponse tarde : l'arrêt arrive
    porte.delai = 0.0
    with relancer(t) as t3:
        time.sleep(0.8)
        assert evenement(t3, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sorted(sujets(t3)) == PREVENUS, "chaque e-mail une fois"


def test_un_retrait_en_echec_apres_l_envoi_ne_renvoie_pas_l_e_mail(url, monkeypatch):
    """L'e-mail est parti, puis le retrait de son bit échoue (la base occupée). Avant : la clé rendue, le bit resté, l'e-mail
    renvoyé (relecture de la seconde ronde). Seul le retrait se reprend."""
    from sqlalchemy.exc import OperationalError

    from atelier.parrainage import Parrainages

    t = parrainage_avec(url, PorteAlertes())
    vrai, pannes = Parrainages._retirer, {"n": 1}

    def retirer(self, filleul, bit):
        if pannes["n"]:
            pannes["n"] -= 1
            raise OperationalError("UPDATE megga_parrainages", {}, Exception("database is locked"))
        return vrai(self, filleul, bit)

    monkeypatch.setattr(Parrainages, "_retirer", retirer)
    assert evenement(t, "invoice.paid", PAYE_F1).status_code == 200
    for _ in range(2):
        assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sorted(sujets(t)) == PREVENUS, "chaque e-mail une fois"


class PorteIndisponible(PorteAlertes):
    """La porte répond `statut` jusqu'à `jusqua`, puis envoie ; chaque essai noté."""

    def __init__(self, statut: int = 503, **k):
        super().__init__(**k)
        self.statut, self.jusqua, self.essais = statut, 0.0, []

    async def courriel_gabarit(self, a, donnees, theme="clair"):
        from atelier.porte import PorteErreur

        self.essais.append(time.monotonic())
        if time.monotonic() < self.jusqua:
            raise PorteErreur(self.statut, "indisponible")
        return await super().courriel_gabarit(a, donnees, theme)


@pytest.mark.parametrize("statut", [503, 502])
def test_une_porte_indisponible_une_seconde_ne_perd_pas_les_e_mails(url, monkeypatch, statut):
    """Les événements d'un même paiement arrivent dans la même seconde, et chacun retentait tous les e-mails dus. Avant :
    les trois essais s'épuisaient en une seconde, et les e-mails étaient perdus pour de bon (relecture de la seconde
    ronde). Les essais d'un même e-mail sont espacés ; une porte injoignable ou mal réglée (503) ne les use pas."""
    from atelier import parrainage as module

    monkeypatch.setattr(module, "ESPACEMENTS", (0.6, 0.6))
    porte = PorteIndisponible(statut)
    t = parrainage_avec(url, porte)
    porte.essais.clear()  # l'e-mail d'inscription de f1, parti à la mise en place
    porte.jusqua = time.monotonic() + 1.0
    assert evenement(t, "invoice.paid", PAYE_F1).status_code == 200
    maj = {"id": "sub_1", "customer": "cus_1", "status": "active", "metadata": {}}
    assert evenement(t, "customer.subscription.updated", maj).status_code == 200
    assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert len(porte.essais) == 2, "un essai par e-mail dans la même seconde, pas trois"
    time.sleep(max(0.0, porte.jusqua - time.monotonic()) + 0.1)  # la porte est revenue
    for _ in range(3):
        assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sorted(sujets(t)) == PREVENUS and dus(t) == []


def test_une_porte_mal_reglee_n_use_pas_les_essais_d_un_e_mail(url, monkeypatch):
    """Un 503 (la porte sans réglage d'e-mail) ou un 401 (son jeton refusé) ne disent rien de l'e-mail : il reste dû, sans
    limite d'essais (espacés), et part quand la porte est réglée."""
    sans_espacement(monkeypatch)
    porte = PorteIndisponible(503)
    t = parrainage_avec(url, porte)
    porte.jusqua = time.monotonic() + 3600
    for _ in range(6):
        assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert evenement(t, "invoice.paid", PAYE_F1).status_code == 200
    for _ in range(5):
        assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sujets(t) == [] and sorted(b for _, b in dus(t)) == [3]
    porte.jusqua = 0.0
    assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sorted(sujets(t)) == PREVENUS and dus(t) == []


def test_l_e_mail_d_inscription_ne_part_plus_apres_un_refus_par_megga(parrainage, monkeypatch):
    """L'e-mail d'inscription resté dû (la recopie en retard) partait après que MEGGA a refusé le parrainage, en promettant
    des conversations (relecture de la seconde ronde). Il ne part que pour un parrainage encore inscrit."""
    from noyau import base_locale

    t = parrainage
    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    assert sujets(t) == []
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)
    assert t.post("/atelier/parrainages/f1/refuser", headers=MEGGA).status_code == 200
    assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert t.porte.courriels == [] and dus(t) == []


def test_l_e_mail_d_inscription_ne_part_pas_au_refus_meme_client(parrainage, monkeypatch):
    """Le filleul paie avec le client Stripe de son parrain : le parrainage est refusé dans l'événement même dont la
    confirmation envoyait l'e-mail d'inscription (relecture de la seconde ronde)."""
    from noyau import base_locale

    t = parrainage
    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)
    payer(t, "f1", "cus_p", "sub_f1", courriel="filleul@f1.ch")
    vue = {p["filleul"]: p["etat"] for p in t.get("/atelier/parrainages", headers=MEGGA).json()["parrainages"]}
    assert vue == {"f1": "refuse"} and t.porte.courriels == []


def test_l_e_mail_d_inscription_d_un_parrainage_deja_recompense_ne_part_plus(parrainage, monkeypatch):
    """L'e-mail d'inscription en échec une fois (502), puis le premier paiement : le parrain reçoit l'e-mail de la
    récompense ; celui de l'inscription, dépassé (« quand elle s'abonnera »), ne part plus (relecture de la seconde ronde :
    il partait après la récompense)."""
    from atelier.porte import PorteErreur

    sans_espacement(monkeypatch)
    t = parrainage
    vrai, pannes = t.porte.courriel_gabarit, {"n": 1}

    async def courriel_gabarit(a, donnees, theme="clair"):
        if donnees["id"] == INSCRIPTION and pannes["n"]:
            pannes["n"] -= 1
            raise PorteErreur(502, "envoi refusé")
        return await vrai(a, donnees, theme)

    t.porte.courriel_gabarit = courriel_gabarit
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    assert t.porte.courriels == [] and dus(t) == [("f1", 8)]
    payer(t, "f1", "cus_1", "sub_1", courriel="filleul@f1.ch")
    assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sorted(sujets(t)) == PREVENUS and dus(t) == []


def test_une_base_d_avant_ne_renvoie_aucun_e_mail_d_inscription(url):
    """Un parrainage rattaché avant cette phase (a_prevenir à 0) ne reçoit pas d'e-mail d'inscription en retard ; un
    rattachement neuf, si."""
    from sqlalchemy import text

    from atelier.forfaits import Abonnements
    from atelier.parrainage import A_L_INSCRIPTION, Parrainages

    ouvrir(url)
    p = Parrainages(url, stockage.Reglages(url), Abonnements(url))
    nom = f"{stockage.SCHEMA}.megga_parrainages" if url.startswith("postgres") else "megga_parrainages"
    with stockage.moteur(url).begin() as c:
        c.execute(text(f"INSERT INTO {nom} (filleul, parrain, code, etat, cree_le, a_prevenir) "
                       "VALUES ('ancien', 'exemple', 'AAAAAAAA', 'inscrit', 1, 0)"))
    assert p.dus() == []
    p.rattacher("neuf", p.code("exemple")["code"])
    assert p.dus() == [("neuf", A_L_INSCRIPTION)]


def test_le_rejugement_ne_relie_pas_un_second_abonnement_deja_resilie(atelier):
    """Le client résilie le second abonnement (son annulation automatique avait échoué) pendant que le premier est relié,
    puis le premier. Avant : la résiliation du second, non relié, n'était pas notée ; Stripe relivrait sa fin de session,
    et le rejugement le reliait « actif », sans aucun abonnement vivant (relecture de la seconde ronde)."""
    from atelier.forfaits import Abonnements

    t = atelier
    t0 = int(time.time()) - 3600
    assert evenement(t, "checkout.session.completed", PAYE, cree=t0).status_code == 200
    second = {**PAYE, "subscription": "sub_2"}
    t.stripe.annuler = 503
    assert evenement(t, "checkout.session.completed", second, ident="evt_second", cree=t0 + 10).status_code == 503
    t.stripe.annuler = 200
    fin2 = {"id": "sub_2", "customer": "cus_1", "metadata": {"forfait": "essentiel"}}
    assert evenement(t, "customer.subscription.deleted", fin2, cree=t0 + 15).status_code == 200
    fin1 = {"id": "sub_1", "customer": "cus_1", "metadata": {"forfait": "essentiel"}}
    assert evenement(t, "customer.subscription.deleted", fin1, cree=t0 + 20).status_code == 200
    assert evenement(t, "checkout.session.completed", second, ident="evt_second", cree=t0 + 10).status_code == 200
    s = Abonnements(t.url).stripe("exemple")
    assert (s.get("abonnement"), statut(t)) == (None, "parti") and "sub_1" in s["resilies"] and "sub_2" in s["seconds_resilies"]


def test_le_rejugement_date_son_statut_et_une_resiliation_plus_tardive_passe(atelier):
    """La résiliation du second, créée avant celle du premier mais après sa fin de session, arrive après le rejugement.
    Avant : le rejugement n'avait pas daté son statut, le garde refusait « parti » ; le client restait « actif » sans
    abonnement (relecture de la seconde ronde)."""
    from atelier.forfaits import Abonnements

    t = atelier
    t0 = int(time.time()) - 3600
    assert evenement(t, "checkout.session.completed", PAYE, cree=t0).status_code == 200
    second = {**PAYE, "subscription": "sub_2"}
    t.stripe.annuler = 503
    assert evenement(t, "checkout.session.completed", second, ident="evt_second", cree=t0 + 10).status_code == 503
    t.stripe.annuler = 200
    fin1 = {"id": "sub_1", "customer": "cus_1", "metadata": {"forfait": "essentiel"}}
    assert evenement(t, "customer.subscription.deleted", fin1, cree=t0 + 20).status_code == 200
    assert evenement(t, "checkout.session.completed", second, ident="evt_second", cree=t0 + 10).status_code == 200
    assert statut(t) == "actif"
    fin2 = {"id": "sub_2", "customer": "cus_1", "metadata": {"forfait": "essentiel"}}
    assert evenement(t, "customer.subscription.deleted", fin2, cree=t0 + 15).status_code == 200
    s = Abonnements(t.url).stripe("exemple")
    assert (s.get("abonnement"), statut(t)) == (None, "parti")


def test_une_reponse_200_illisible_de_la_porte_compte_l_e_mail_comme_parti():
    """La porte a envoyé, sa réponse n'est pas du JSON (200). Avant : compté « à reprendre », renvoyé (relecture)."""
    import asyncio

    from atelier.parrainage import issue_de
    from atelier.porte import Porte, PorteErreur

    p = Porte("https://porte.exemple", "jeton", transport=httpx.MockTransport(lambda r: httpx.Response(200, text="envoyé")))
    with pytest.raises(PorteErreur) as e:
        asyncio.run(p.courriel_gabarit("a@exemple.ch", {"id": "e-plafond", "plafond": 10, "lien": "https://app.megga.ai"}))
    assert issue_de(e.value) == "parti"


def test_les_erreurs_de_la_base_que_le_rattrapage_tient_pour_passageres(url):
    """Une valeur fautive d'un événement (un doublon, une valeur trop longue, un objet, un entier géant) n'est jamais
    passagère : l'événement est sauté. Une base occupée, une connexion perdue, ou une base en lecture seule (une base Neon
    dont le droit d'écriture n'a pas été rendu, ADR-018) le sont : le rattrapage échoue et se réessaie (relecture)."""
    from sqlalchemy import Column, Integer, String, insert
    from sqlalchemy.exc import InternalError, OperationalError, SQLAlchemyError

    from atelier.routes_stripe import passagere

    e, t = stockage._table(url, "megga_essai_passagere", Column("id", Integer, primary_key=True), Column("ref", String(10)))
    vus = {}

    def essai(nom, f):
        try:
            f()
        except (SQLAlchemyError, OverflowError, TypeError) as err:
            vus[nom] = passagere(err)

    def inserer(**v):
        with e.begin() as c:
            c.execute(insert(t).values(**v))

    inserer(id=1, ref="a")
    essai("doublon", lambda: inserer(id=1, ref="b"))
    essai("trop_long", lambda: inserer(id=2, ref="x" * 11))
    essai("objet", lambda: inserer(id=3, ref={"objet": 1}))
    essai("entier_geant", lambda: inserer(id=10**30, ref="c"))
    assert vus and not any(vus.values()), vus
    with e.begin() as c:
        c.exec_driver_sql("DROP TABLE " + ("ai." if url.startswith("postgres") else "") + "megga_essai_passagere")
    stockage._PRETES.discard((e.url.render_as_string(hide_password=True), "megga_essai_passagere"))

    class LectureSeule(Exception):
        sqlstate = "25006"  # read_only_sql_transaction

    assert passagere(OperationalError("x", {}, Exception("database is locked")))
    assert passagere(InternalError("INSERT", {}, LectureSeule("cannot execute INSERT in a read-only transaction")))
    assert not passagere(InternalError("INSERT", {}, Exception("autre")))


def test_un_rattachement_n_attend_que_son_propre_e_mail(url):
    """Les e-mails de la récompense de f1 restent dus (la porte en panne à leur premier envoi). Un autre client saisit un
    code : avant, sa requête envoyait aussi ceux de f1, l'un après l'autre, et ne répondait qu'après (relecture)."""
    porte = PorteEnPanne()
    t = parrainage_avec(url, porte)
    porte.panne = True
    assert evenement(t, "invoice.paid", PAYE_F1).status_code == 200
    porte.panne, porte.delai = False, 1.0
    creer_filleul(t, "f2", "100000000000012")  # sans code : aucun rattachement
    porte.entres.clear()
    r = t.put("/atelier/clients/f2/parrain", headers=MEGGA, json={"code": code_de(t)})
    # L'effet, jamais la durée mesurée à l'horloge (un poste chargé la dépassait) : avant de répondre, la requête n'a confié
    # à la porte que son propre e-mail. Les deux de f1 y seraient si elle les envoyait, l'un après l'autre, avant de
    # répondre, et la porte les note dès qu'ils lui arrivent (relecture du 08.12.2026).
    assert r.status_code == 200 and confies(porte) == [("parrain@exemple.ch", f"{INSCRIPTION} 100")]
    assert sujets(t) == [("parrain@exemple.ch", f"{INSCRIPTION} 100")]


def test_une_erreur_en_relevant_les_e_mails_ne_fait_echouer_ni_l_evenement_ni_le_rattachement(parrainage, monkeypatch):
    """Le relevé des e-mails dus (avant la confirmation) en erreur : l'événement est acquitté, le rattachement fait ; les
    e-mails partent à la confirmation suivante."""
    from sqlalchemy.exc import OperationalError

    from atelier.parrainage import Parrainages

    t = parrainage
    vrai, pannes = Parrainages.dus, {"n": 2}

    def releve(self):
        if pannes["n"]:
            pannes["n"] -= 1
            raise OperationalError("SELECT megga_parrainages", {}, Exception("database is locked"))
        return vrai(self)

    monkeypatch.setattr(Parrainages, "dus", releve)
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert t.porte.courriels == []
    assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sujets(t) == [("parrain@exemple.ch", f"{INSCRIPTION} 100")]


def test_sans_e_mail_du_la_preparation_ne_lit_rien(url, monkeypatch):
    """Rien à préparer : le réglage du parrainage n'est pas lu (un réglage illisible ne coûte rien aux événements)."""
    from atelier.forfaits import Abonnements
    from atelier.parrainage import Parrainages

    ouvrir(url)
    p = Parrainages(url, stockage.Reglages(url), Abonnements(url))
    monkeypatch.setattr(Parrainages, "reglage", lambda self: (_ for _ in ()).throw(AssertionError("lu")))
    assert p.a_envoyer([]) == []


# La relecture de la troisième ronde (7f9435ba) : un second abonnement résilié avant sa fin de session, la résiliation
# notée sans garde, le statut forcé du rejugement, un retrait en échec avant un arrêt, une fermeture passagère du
# parrainage, l'arrêt de l'atelier sous Litestream ; et trois essais qui tuent des mutants que la suite laissait vivre.

FIN1 = {"id": "sub_1", "customer": "cus_1", "metadata": {"client": "exemple", "forfait": "essentiel"}}
FIN2 = {"id": "sub_2", "customer": "cus_1", "metadata": {"client": "exemple", "forfait": "essentiel"}}


def evt(ident: str, genre: str, objet: dict, cree: int) -> dict:
    return {"id": ident, "object": "event", "type": genre, "created": cree, "data": {"object": objet}}


def second_en_attente(t, t0: int) -> dict:
    """sub_1 relié (t0) ; sub_2 payé par une seconde session (t0 + 10), son annulation automatique en échec (503) : son
    événement reste SECOND_ABONNEMENT au registre, à rejuger."""
    assert evenement(t, "checkout.session.completed", PAYE, cree=t0).status_code == 200
    second = {**PAYE, "subscription": "sub_2"}
    t.stripe.annuler = 503
    assert evenement(t, "checkout.session.completed", second, ident="evt_second", cree=t0 + 10).status_code == 503
    t.stripe.annuler = 200
    return evt("evt_second", "checkout.session.completed", second, t0 + 10)


def test_un_second_abonnement_resilie_avant_sa_fin_de_session_reste_a_rembourser(atelier, caplog):
    """sub_1 relié ; le client paie sub_2 par une seconde session, puis le résilie, et Stripe livre la résiliation avant la
    fin de session. Avant : la fin de session devenait « abonnement résilié rejoué », sans un mot au journal ; un paiement
    en double que personne ne rembourse (relecture de la troisième ronde)."""
    import logging

    from atelier.forfaits import Abonnements

    t = atelier
    t0 = int(time.time()) - 3600
    assert evenement(t, "checkout.session.completed", PAYE, cree=t0).status_code == 200
    assert evenement(t, "customer.subscription.deleted", FIN2, cree=t0 + 15).status_code == 200
    caplog.clear()
    with caplog.at_level(logging.INFO, logger="megga.atelier"):
        assert evenement(t, "checkout.session.completed", {**PAYE, "subscription": "sub_2"}, cree=t0 + 10).status_code == 200
    journal = [r.getMessage() for r in caplog.records if r.name == "megga.atelier"]
    assert any("second abonnement" in m and "sub_2" in m and "à rembourser" in m for m in journal), journal
    assert (Abonnements(t.url).stripe("exemple").get("abonnement"), statut(t)) == ("sub_1", "actif")


def test_la_resiliation_notee_d_un_second_ne_touche_pas_un_abonnement_relie_entre_temps(atelier, monkeypatch):
    """Entre la lecture de l'état et l'écriture de la résiliation notée (un autre fil : sub_1 résilié, puis la fin de
    session de sub_2 rejugée, qui le relie), sub_2 devient l'abonnement relié. Avant : noté résilié quand même, le client
    restait « actif », relié à un abonnement mort (relecture de la troisième ronde)."""
    from atelier.evenements import Evenements
    from atelier.forfaits import Abonnements
    from atelier.routes_stripe import appliquer

    t = atelier
    t0 = int(time.time()) - 3600
    rejuge = second_en_attente(t, t0)
    a, registre = Abonnements(t.url), Evenements(t.url)
    vrai = Abonnements.fusionner_stripe
    arme = {"oui": True}

    def fusionner(self, client, champs, garde=None):
        if arme["oui"] and callable(champs) and "seconds_resilies" in champs({}):  # l'écriture de la résiliation notée
            arme["oui"] = False
            assert appliquer(evt("evt_fin1", "customer.subscription.deleted", FIN1, t0 + 20), a, None, registre) == "abonnement résilié"
            assert appliquer(rejuge, a, None, registre) == "abonnement relié"
        return vrai(self, client, champs, garde)

    monkeypatch.setattr(Abonnements, "fusionner_stripe", fusionner)
    appliquer(evt("evt_fin2", "customer.subscription.deleted", FIN2, t0 + 15), a, None, registre)
    assert not arme["oui"], "la course a eu lieu"
    s = a.stripe("exemple")
    assert s.get("abonnement") is None and statut(t) == "parti", s


def test_le_statut_force_du_rejugement_ne_passe_pas_sur_une_resiliation_ecrite_entre_temps(atelier, monkeypatch):
    """Le rejugement relie sub_2, puis pose « actif » forcé dans une autre transaction ; la résiliation de sub_2 traitée
    entre les deux (un autre fil). Avant : « actif » sans aucun abonnement (relecture de la troisième ronde)."""
    from atelier.evenements import Evenements
    from atelier.forfaits import Abonnements
    from atelier.routes_stripe import appliquer

    t = atelier
    t0 = int(time.time()) - 3600
    rejuge = second_en_attente(t, t0)
    assert evenement(t, "customer.subscription.deleted", FIN1, cree=t0 + 20).status_code == 200
    a, registre = Abonnements(t.url), Evenements(t.url)
    vrai = Abonnements.statut
    arme = {"oui": True}

    def statut_(self, client, s, quand=None, **k):
        if arme["oui"] and s == "actif" and quand == t0 + 10:  # le statut du rejugement, après son lien
            arme["oui"] = False
            assert appliquer(evt("evt_fin2", "customer.subscription.deleted", FIN2, t0 + 15), a, None, registre) == "abonnement résilié"
        return vrai(self, client, s, quand, **k)

    monkeypatch.setattr(Abonnements, "statut", statut_)
    assert appliquer(rejuge, a, None, registre) == "abonnement relié"
    assert a.stripe("exemple").get("abonnement") is None and statut(t) == "parti"


def test_un_retrait_en_echec_puis_un_arret_ordinaire_ne_renvoie_pas_l_e_mail(url, monkeypatch):
    """L'e-mail au filleul part, le retrait de son bit échoue une fois (base occupée), puis l'atelier s'arrête normalement
    avant la confirmation suivante. Avant : la reprise du retrait, en mémoire, était perdue ; l'e-mail repartait au
    démarrage (relecture de la troisième ronde)."""
    from sqlalchemy.exc import OperationalError

    from atelier.parrainage import Parrainages

    t = parrainage_avec(url, PorteAlertes())
    vrai, pannes = Parrainages._retirer, {"n": 1}

    def retirer(self, filleul, bit):
        if pannes["n"]:
            pannes["n"] -= 1
            raise OperationalError("UPDATE megga_parrainages", {}, Exception("database is locked"))
        return vrai(self, filleul, bit)

    monkeypatch.setattr(Parrainages, "_retirer", retirer)
    with relancer(t) as t1:
        time.sleep(0.3)
        assert evenement(t1, "invoice.paid", PAYE_F1).status_code == 200
    with relancer(t) as t2:
        time.sleep(0.8)
        assert evenement(t2, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sorted(sujets(t2)) == PREVENUS, "chaque e-mail une fois"


def test_la_conclusion_d_un_envoi_coupe_a_l_arret_reprend_son_retrait(url, monkeypatch, caplog):
    """La porte a envoyé, sa réponse tarde au-delà de l'attente de l'arrêt : la tâche est coupée, comptée partie ; son
    retrait échoue une fois (base occupée). Avant : l'exception jamais lue, la reprise perdue, l'e-mail renvoyé au
    démarrage (relecture de la troisième ronde)."""
    import logging

    from sqlalchemy.exc import OperationalError

    from atelier import app as module_app
    from atelier import parrainage as module
    from atelier.parrainage import Parrainages

    vrai_attendre = module.attendre_les_envois
    monkeypatch.setattr(module_app, "attendre_les_envois", lambda _delai: vrai_attendre(0.3))
    porte = PorteQuiEnvoiePuisTarde()
    t = parrainage_avec(url, porte)
    monkeypatch.setattr(base_locale_module(), "confirmer", en_retard)
    assert evenement(t, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 503
    monkeypatch.setattr(base_locale_module(), "confirmer", lambda *_a, **_k: None)
    vrai, pannes = Parrainages._retirer, {"n": 1}

    def retirer(self, filleul, bit):
        if pannes["n"]:
            pannes["n"] -= 1
            raise OperationalError("UPDATE megga_parrainages", {}, Exception("database is locked"))
        return vrai(self, filleul, bit)

    monkeypatch.setattr(Parrainages, "_retirer", retirer)
    porte.delai = 3.0
    with caplog.at_level(logging.WARNING):
        with relancer(t):
            time.sleep(0.5)  # le premier e-mail est parti, sa réponse tarde : l'arrêt arrive
        journal = [r.getMessage() for r in caplog.records]
    porte.delai = 0.0
    with relancer(t) as t3:
        time.sleep(0.8)
        assert evenement(t3, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sorted(sujets(t3)) == PREVENUS, ("chaque e-mail une fois", journal)
    assert not any("never retrieved" in m for m in journal), journal


def base_locale_module():
    from noyau import base_locale

    return base_locale


def test_l_e_mail_d_inscription_survit_a_une_fermeture_passagere(parrainage, monkeypatch):
    """L'e-mail d'inscription dû ; MEGGA ferme le parrainage un instant, puis le rouvre (le parrainage reste « inscrit » et
    sera récompensé). Avant : la première confirmation pendant la fermeture retirait le bit pour toujours (relecture)."""
    from noyau import base_locale

    t = parrainage
    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    creer_filleul(t, "f1", "100000000000011", parrain=code_de(t))
    assert t.porte.courriels == [] and dus(t) == [("f1", 8)]
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)
    assert t.put("/atelier/parrainage", headers=MEGGA, json={"actif": False}).status_code == 200
    assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200  # une confirmation pendant la fermeture
    assert t.porte.courriels == [] and dus(t) == [("f1", 8)], "dû encore"
    assert t.put("/atelier/parrainage", headers=MEGGA, json={"actif": True}).status_code == 200
    assert evenement(t, "invoice.payment_failed", ECHEC_P).status_code == 200  # rouvert
    assert [s for _, s, _ in t.porte.courriels] == [INSCRIPTION] and dus(t) == []


class PorteQuiTardePuisEnvoie(PorteAlertes):
    """La porte tarde, puis envoie."""

    delai = 0.0

    async def courriel_gabarit(self, a, donnees, theme="clair"):
        import asyncio

        await asyncio.sleep(self.delai)
        return await super().courriel_gabarit(a, donnees, theme)


def dus_puis_confirmes(t, monkeypatch) -> None:
    """La récompense de f1 écrite, sa recopie en retard (503) : ses deux e-mails dus, pas encore partis."""
    from noyau import base_locale

    monkeypatch.setattr(base_locale, "confirmer", en_retard)
    assert evenement(t, "invoice.paid", PAYE_F1, ident="evt_paye").status_code == 503
    monkeypatch.setattr(base_locale, "confirmer", lambda *_a, **_k: None)


def test_l_arret_attend_un_envoi_qui_n_est_pas_encore_parti(url, monkeypatch):
    """L'arrêt arrive pendant que la porte tarde, avant qu'elle n'envoie : l'envoi va au bout (l'attente de l'arrêt). Sans
    elle, la tâche coupée serait comptée partie, et l'e-mail jamais envoyé (un mutant que la suite laissait vivre)."""
    porte = PorteQuiTardePuisEnvoie()
    t = parrainage_avec(url, porte)
    dus_puis_confirmes(t, monkeypatch)
    porte.delai = 1.5
    with relancer(t):
        time.sleep(0.5)
    porte.delai = 0.0
    with relancer(t) as t3:
        time.sleep(0.8)
        assert evenement(t3, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sorted(sujets(t3)) == PREVENUS


def test_un_envoi_coupe_au_dela_de_l_attente_de_l_arret_n_est_pas_renvoye(url, monkeypatch):
    """La porte a envoyé, sa réponse tarde au-delà de l'attente de l'arrêt (5 s ; ici 0,3 s) : la tâche coupée compte comme
    partie. Sans cette branche, l'e-mail repartirait au démarrage (un mutant que la suite laissait vivre)."""
    from atelier import app as module_app
    from atelier import parrainage as module

    vrai = module.attendre_les_envois
    monkeypatch.setattr(module_app, "attendre_les_envois", lambda _delai: vrai(0.3))
    porte = PorteQuiEnvoiePuisTarde()
    t = parrainage_avec(url, porte)
    dus_puis_confirmes(t, monkeypatch)
    porte.delai = 3.0
    with relancer(t):
        time.sleep(0.5)
    porte.delai = 0.0
    with relancer(t) as t3:
        time.sleep(0.8)
        assert evenement(t3, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sorted(sujets(t3)) == PREVENUS


def test_un_rattachement_n_envoie_pas_les_e_mails_des_autres_meme_hors_delai(url, monkeypatch):
    """Sans le délai d'espacement : le filtre du rattachement seul garde les e-mails dus des autres hors de sa requête (un
    mutant que la suite laissait vivre)."""
    sans_espacement(monkeypatch)
    porte = PorteEnPanne()
    t = parrainage_avec(url, porte)
    porte.panne = True
    assert evenement(t, "invoice.paid", PAYE_F1).status_code == 200
    porte.panne, porte.delai = False, 1.0
    creer_filleul(t, "f2", "100000000000012")
    porte.entres.clear()
    r = t.put("/atelier/clients/f2/parrain", headers=MEGGA, json={"code": code_de(t)})
    assert r.status_code == 200 and confies(porte) == [("parrain@exemple.ch", f"{INSCRIPTION} 100")]
    assert sujets(t) == [("parrain@exemple.ch", f"{INSCRIPTION} 100")]


def test_l_arret_de_l_atelier_est_borne_sous_litestream(monkeypatch):
    """Sous Litestream, l'atelier, comme le noyau, ne retient pas son arrêt au-delà de 5 s pour une requête qui traîne (la
    dernière recopie attend). Avant : uvicorn sans limite ; une requête de Stripe qui envoyait ses e-mails un par un
    retenait l'arrêt au-delà du budget de l'amorce (relecture de la troisième ronde)."""
    import uvicorn

    from atelier import app as module_app

    vus = []
    monkeypatch.setattr(uvicorn, "run", lambda app, **k: vus.append(k))
    monkeypatch.setattr(module_app, "creer", lambda *a, **k: object())
    monkeypatch.setenv("MEGGA_RECOPIE", "1")
    module_app.principal()
    monkeypatch.delenv("MEGGA_RECOPIE")
    module_app.principal()
    assert vus[0].get("timeout_graceful_shutdown") == 5 and "timeout_graceful_shutdown" not in vus[1], vus


# La relecture de la quatrième ronde (36db41e4) : un événement en retard d'un second résilié, le lien d'un second noté
# résilié pendant sa lecture, le statut du rejugement face à un statut plus récent du même abonnement, une fin de session
# lue après la résiliation de son abonnement ; et deux essais qui tuent des mutants que la suite laissait vivre.

def facture_payee(sub: str, ident: str = "in_2") -> dict:
    return {"id": ident, "customer": "cus_1", "amount_paid": 29000, "subscription": sub, "metadata": {}}


def test_un_evenement_en_retard_d_un_second_resilie_ne_rend_pas_actif_un_client_sans_abonnement(atelier):
    """sub_1 relié ; sub_2 payé par l'autre session pendant que sub_1 paraît encore relié : second, annulé, sa résiliation
    notée à part. Puis arrivent en retard la résiliation de sub_1 et la facture payée de sub_2. Avant : la garde « un autre
    abonnement » ne lisait pas les seconds résiliés ; le client devenait « actif » sans abonnement (relecture de la
    quatrième ronde)."""
    from atelier.forfaits import Abonnements

    t = atelier
    t0 = int(time.time()) - 3600
    assert evenement(t, "checkout.session.completed", PAYE, cree=t0).status_code == 200
    assert evenement(t, "checkout.session.completed", {**PAYE, "subscription": "sub_2"}, ident="evt_second", cree=t0 + 10).status_code == 200
    assert evenement(t, "customer.subscription.deleted", FIN2, cree=t0 + 12).status_code == 200
    assert evenement(t, "customer.subscription.deleted", FIN1, cree=t0 + 5).status_code == 200
    assert statut(t) == "parti"
    assert evenement(t, "invoice.paid", facture_payee("sub_2"), cree=t0 + 10).status_code == 200
    assert evenement(t, "customer.subscription.updated", {**FIN2, "status": "active"}, cree=t0 + 11).status_code == 200
    assert (Abonnements(t.url).stripe("exemple").get("abonnement"), statut(t)) == (None, "parti")


def test_un_second_note_resilie_pendant_la_lecture_de_sa_fin_de_session_n_est_jamais_relie(atelier, monkeypatch):
    """La fin de session de sub_2 lit l'état, puis, avant son lien, deux autres fils traitent la résiliation de sub_2 (notée
    à part) et celle de sub_1. Avant : le lien passait, sub_2 résilié devenait l'abonnement relié (relecture)."""
    from atelier.evenements import Evenements
    from atelier.forfaits import Abonnements
    from atelier.routes_stripe import appliquer

    t = atelier
    t0 = int(time.time()) - 3600
    assert evenement(t, "checkout.session.completed", PAYE, cree=t0).status_code == 200
    a, registre = Abonnements(t.url), Evenements(t.url)
    vrai = Abonnements.fusionner_stripe
    arme = {"oui": True}

    def fusionner(self, client, champs, garde=None):
        lien = champs({}) if callable(champs) else champs
        if arme["oui"] and lien.get("abonnement") == "sub_2":
            arme["oui"] = False
            assert appliquer(evt("evt_fin2", "customer.subscription.deleted", FIN2, t0 + 15), a, None, registre) == "second abonnement résilié"
            assert appliquer(evt("evt_fin1", "customer.subscription.deleted", FIN1, t0 + 20), a, None, registre) == "abonnement résilié"
        return vrai(self, client, champs, garde)

    monkeypatch.setattr(Abonnements, "fusionner_stripe", fusionner)
    appliquer(evt("evt_second", "checkout.session.completed", {**PAYE, "subscription": "sub_2"}, t0 + 10), a, None, registre)
    assert not arme["oui"] and a.stripe("exemple").get("abonnement") != "sub_2"


def test_le_statut_du_rejugement_n_efface_pas_un_statut_plus_recent_du_meme_abonnement(atelier, monkeypatch):
    """Le rejugement relie sub_2 ; avant son statut (t0+10), un autre fil traite une mise à jour de sub_2 « past_due » créée
    à t0+30. Avant : le statut forcé reposait « actif » par-dessus (relecture de la quatrième ronde)."""
    from atelier.evenements import Evenements
    from atelier.forfaits import Abonnements
    from atelier.routes_stripe import appliquer

    t = atelier
    t0 = int(time.time()) - 3600
    rejuge = second_en_attente(t, t0)
    assert evenement(t, "customer.subscription.deleted", FIN1, cree=t0 + 20).status_code == 200
    a, registre = Abonnements(t.url), Evenements(t.url)
    vrai = Abonnements.statut
    arme = {"oui": True}

    def statut_(self, client, s, quand=None, **k):
        if arme["oui"] and s == "actif" and quand == t0 + 10:
            arme["oui"] = False
            maj = {**FIN2, "status": "past_due"}
            assert appliquer(evt("evt_maj2", "customer.subscription.updated", maj, t0 + 30), a, None, registre) == "abonnement past_due"
        return vrai(self, client, s, quand, **k)

    monkeypatch.setattr(Abonnements, "statut", statut_)
    assert appliquer(rejuge, a, None, registre) == "abonnement relié"
    assert not arme["oui"] and statut(t) == "retard"


def test_le_rejugement_relivre_n_efface_pas_un_statut_plus_recent(atelier, monkeypatch):
    """Le rejugement relie sub_2, puis la note du registre échoue (500 : Stripe relivrera) ; sub_2 passe « past_due »
    (t0+30). Avant : la relivraison rejugeait, et le statut forcé effaçait « retard » (relecture de la quatrième ronde)."""
    from sqlalchemy.exc import OperationalError

    from atelier.evenements import Evenements
    from atelier.forfaits import Abonnements
    from atelier.routes_stripe import appliquer

    t = atelier
    t0 = int(time.time()) - 3600
    rejuge = second_en_attente(t, t0)
    assert evenement(t, "customer.subscription.deleted", FIN1, cree=t0 + 20).status_code == 200
    a, registre = Abonnements(t.url), Evenements(t.url)
    vrai, pannes = Evenements.changer, {"n": 1}

    def changer(self, *args, **k):
        if pannes["n"]:
            pannes["n"] -= 1
            raise OperationalError("UPDATE megga_stripe_evenements", {}, Exception("database is locked"))
        return vrai(self, *args, **k)

    monkeypatch.setattr(Evenements, "changer", changer)
    with pytest.raises(OperationalError):
        appliquer(rejuge, a, None, registre)
    assert statut(t) == "actif"
    assert evenement(t, "customer.subscription.updated", {**FIN2, "status": "past_due"}, cree=t0 + 30).status_code == 200
    assert statut(t) == "retard"
    assert appliquer(rejuge, a, None, registre) == "abonnement relié"  # la relivraison
    assert statut(t) == "retard"


def test_une_fin_de_session_lue_apres_la_resiliation_de_son_abonnement_est_signalee(atelier, caplog):
    """sub_1 relié ; sub_2 payé par une seconde session, sa fin de session en retard chez Stripe ; le client résilie sub_1,
    puis sub_2 (traitée sans abonnement relié). La fin de session de sub_2 arrive enfin. Avant : « abonnement résilié
    rejoué », sans un mot ; le double paiement n'était signalé nulle part (relecture de la quatrième ronde)."""
    import logging

    t = atelier
    t0 = int(time.time()) - 3600
    assert evenement(t, "checkout.session.completed", PAYE, cree=t0).status_code == 200
    assert evenement(t, "customer.subscription.deleted", FIN1, cree=t0 + 20).status_code == 200
    assert evenement(t, "customer.subscription.deleted", FIN2, cree=t0 + 30).status_code == 200
    caplog.clear()
    with caplog.at_level(logging.INFO, logger="megga.atelier"):
        assert evenement(t, "checkout.session.completed", {**PAYE, "subscription": "sub_2"}, cree=t0 + 10).status_code == 200
    journal = [r.getMessage() for r in caplog.records if r.name == "megga.atelier"]
    assert any("sub_2" in m and "rembourser" in m for m in journal), journal


def test_un_retrait_en_echec_trois_fois_puis_un_arret_ordinaire_ne_renvoie_pas_l_e_mail(url, monkeypatch):
    """Le retrait de l'e-mail parti échoue trois fois (les essais de la conclusion épuisés) : la reprise à l'arrêt le fait.
    Sans elle, l'e-mail repartirait au démarrage (un mutant que la suite laissait vivre)."""
    from sqlalchemy.exc import OperationalError

    from atelier.parrainage import Parrainages

    t = parrainage_avec(url, PorteAlertes())
    vrai, pannes = Parrainages._retirer, {"n": 3}

    def retirer(self, filleul, bit):
        if pannes["n"]:
            pannes["n"] -= 1
            raise OperationalError("UPDATE megga_parrainages", {}, Exception("database is locked"))
        return vrai(self, filleul, bit)

    monkeypatch.setattr(Parrainages, "_retirer", retirer)
    with relancer(t) as t1:
        time.sleep(0.3)
        assert evenement(t1, "invoice.paid", PAYE_F1).status_code == 200
    with relancer(t) as t2:
        time.sleep(0.8)
        assert evenement(t2, "invoice.payment_failed", ECHEC_P).status_code == 200
    assert sorted(sujets(t2)) == PREVENUS, "chaque e-mail une fois"


def attendre_que(condition, raison: str, borne: float = 30.0) -> None:
    """Attend que `condition()` soit vraie, au plus `borne` secondes. Une condition, jamais un délai écrit en dur : sur un
    poste chargé, un délai fixe fait échouer un essai sain (relecture du 08.12.2026). `condition` rend vrai ou faux ; pour
    en rapporter une valeur, la garder dans une fermeture."""
    debut = time.monotonic()
    while not condition():
        assert time.monotonic() - debut < borne, raison
        time.sleep(0.05)


def test_l_aide_d_attente_attend_sa_condition_et_echoue_dans_sa_borne():
    """L'aide de l'essai d'en dessous, vérifiée : elle attend une condition qui tarde, et elle échoue dans sa borne au lieu
    d'attendre sans fin (sa borne est mesurée ici, car c'est elle que l'aide promet)."""
    regards = {"n": 0}

    def au_troisieme_regard() -> bool:
        regards["n"] += 1
        return regards["n"] >= 3

    attendre_que(au_troisieme_regard, "jamais vrai trois fois")
    assert regards["n"] == 3
    debut = time.monotonic()
    with pytest.raises(AssertionError, match="jamais vrai"):
        attendre_que(lambda: False, "jamais vrai", borne=0.2)
    assert time.monotonic() - debut < 10, "la borne passée est bien celle qui s'applique"


def test_la_conclusion_en_echec_d_un_envoi_coupe_est_lue_et_journalisee(url, monkeypatch, caplog):
    """La conclusion « parti » d'un envoi coupé à l'arrêt échoue (trois essais) : elle est lue et journalisée, jamais
    « Future exception was never retrieved » (un mutant que la suite laissait vivre)."""
    import gc
    import logging

    from sqlalchemy.exc import OperationalError

    from atelier import app as module_app
    from atelier import parrainage as module
    from atelier.parrainage import Parrainages

    vrai_attendre = module.attendre_les_envois
    monkeypatch.setattr(module_app, "attendre_les_envois", lambda _delai: vrai_attendre(0.3))
    porte = PorteQuiEnvoiePuisTarde()
    t = parrainage_avec(url, porte)
    dus_puis_confirmes(t, monkeypatch)
    vrai, pannes = Parrainages._retirer, {"n": 3}

    def retirer(self, filleul, bit):
        if pannes["n"]:
            pannes["n"] -= 1
            raise OperationalError("UPDATE megga_parrainages", {}, Exception("database is locked"))
        return vrai(self, filleul, bit)

    monkeypatch.setattr(Parrainages, "_retirer", retirer)
    porte.delai = 10.0  # bien au-delà de l'attente de l'arrêt (0,3 s) : l'envoi est coupé, sa conclusion est lue
    assert porte.courriels == [], "les deux e-mails de f1 sont dus, aucun n'est encore parti"
    caplog.clear()
    with caplog.at_level(logging.WARNING):
        # L'arrêt doit tomber pendant que la porte tarde : on attend que l'e-mail lui soit parvenu (la porte le note avant
        # de tarder), au lieu d'un délai fixe que le démarrage d'un poste chargé dépasse (relecture du 08.12.2026).
        # Aucune requête ici : la porte tarde plus longtemps que le délai de la route (8 s) et que l'attente de l'arrêt en
        # production (5 s), et seule l'attente raccourcie ci-dessus (0,3 s) rend l'essai bref.
        with relancer(t):
            attendre_que(lambda: porte.courriels, "la porte n'a reçu aucun e-mail du parrainage")
        gc.collect()
        tout = [r.getMessage() for r in caplog.records]
    # `_fini` journalise la même phrase pour un envoi abouti : l'essai nomme le chemin de l'envoi coupé (`_lire`), sinon il
    # passerait sans l'éprouver le jour où l'arrêt tomberait après la réponse de la porte.
    lues = [r for r in caplog.records if "conclusion en échec (OperationalError)" in r.getMessage()]
    assert [r.funcName for r in lues] == ["_lire"], (tout, [r.funcName for r in lues])
    assert not any("never retrieved" in m for m in tout), tout


# La relecture de la cinquième ronde (5d20013c) : le signal d'une fin de session lue après la résiliation de son
# abonnement mentait au rejugement et pour un abonnement seul ; la course corrigée perdait le « à rembourser » explicite.

def etat_abonnement(t) -> tuple:
    from atelier.forfaits import Abonnements

    return Abonnements(t.url).stripe("exemple").get("abonnement"), statut(t)


def journal_de_l_atelier(caplog) -> list[str]:
    return [r.getMessage() for r in caplog.records if r.name == "megga.atelier"]


def test_une_relivraison_d_un_rejugement_deja_relie_ne_signale_pas_un_paiement_a_rembourser(atelier, monkeypatch, caplog):
    """Le rejugement relie sub_2, la note du registre échoue (Stripe relivrera) ; le client résilie sub_2. Avant : la
    relivraison disait sub_2 « résilié avant que sa fin de session soit lue », un second paiement à rembourser ; faux, elle
    avait été lue et reliée (relecture de la cinquième ronde)."""
    import logging

    from sqlalchemy.exc import OperationalError

    from atelier.evenements import Evenements
    from atelier.forfaits import Abonnements
    from atelier.routes_stripe import appliquer

    t = atelier
    t0 = int(time.time()) - 3600
    rejuge = second_en_attente(t, t0)
    assert evenement(t, "customer.subscription.deleted", FIN1, cree=t0 + 20).status_code == 200
    a, registre = Abonnements(t.url), Evenements(t.url)
    vrai, pannes = Evenements.changer, {"n": 1}

    def changer(self, *args, **k):
        if pannes["n"]:
            pannes["n"] -= 1
            raise OperationalError("UPDATE megga_stripe_evenements", {}, Exception("database is locked"))
        return vrai(self, *args, **k)

    monkeypatch.setattr(Evenements, "changer", changer)
    with pytest.raises(OperationalError):
        appliquer(rejuge, a, None, registre)
    assert etat_abonnement(t) == ("sub_2", "actif")
    assert evenement(t, "customer.subscription.deleted", FIN2, cree=t0 + 30).status_code == 200
    caplog.clear()
    with caplog.at_level(logging.INFO, logger="megga.atelier"):
        appliquer(rejuge, a, None, registre)
    assert not any("sub_2" in m and "rembourser" in m for m in journal_de_l_atelier(caplog)), journal_de_l_atelier(caplog)


def test_un_abonnement_seul_lu_apres_sa_resiliation_n_evoque_pas_un_second_paiement(atelier, caplog):
    """Un seul abonnement, payé puis résilié, la résiliation livrée d'abord : le journal le signale (à vérifier), sans
    évoquer un second paiement qui n'existe pas (relecture de la cinquième ronde)."""
    import logging

    t = atelier
    t0 = int(time.time()) - 3600
    assert evenement(t, "customer.subscription.deleted", FIN1, cree=t0 + 20).status_code == 200
    caplog.clear()
    with caplog.at_level(logging.INFO, logger="megga.atelier"):
        assert evenement(t, "checkout.session.completed", PAYE, cree=t0).status_code == 200
    journal = journal_de_l_atelier(caplog)
    assert etat_abonnement(t) == (None, "parti")
    assert any("sub_1" in m and "à vérifier" in m for m in journal) and not any("second paiement" in m for m in journal), journal


def test_un_second_note_resilie_pendant_la_lecture_reste_signale_a_rembourser_sans_annulation_inutile(atelier, monkeypatch, caplog):
    """La garde du lien refuse un second noté résilié pendant la lecture de sa fin de session. Avant : traité comme un second
    vivant (SECOND_ABONNEMENT), une annulation inutile envoyée à Stripe, et pas de « à rembourser » au journal (relecture
    de la cinquième ronde). Rejugé sur l'état relu : « déjà résilié : à rembourser »."""
    import logging

    from atelier.forfaits import Abonnements
    from atelier.routes_stripe import appliquer
    from atelier.evenements import Evenements

    t = atelier
    t0 = int(time.time()) - 3600
    assert evenement(t, "checkout.session.completed", PAYE, cree=t0).status_code == 200
    a, registre = Abonnements(t.url), Evenements(t.url)
    vrai = Abonnements.fusionner_stripe
    arme = {"oui": True}

    def fusionner(self, client, champs, garde=None):
        lien = champs({}) if callable(champs) else champs
        if arme["oui"] and lien.get("abonnement") == "sub_2":
            arme["oui"] = False
            assert appliquer(evt("evt_fin2", "customer.subscription.deleted", FIN2, t0 + 15), a, None, registre) == "second abonnement résilié"
            assert appliquer(evt("evt_fin1", "customer.subscription.deleted", FIN1, t0 + 20), a, None, registre) == "abonnement résilié"
        return vrai(self, client, champs, garde)

    monkeypatch.setattr(Abonnements, "fusionner_stripe", fusionner)
    caplog.clear()
    with caplog.at_level(logging.INFO):
        r = evenement(t, "checkout.session.completed", {**PAYE, "subscription": "sub_2"}, ident="evt_second", cree=t0 + 10)
    assert r.status_code == 200 and not arme["oui"]
    assert etat_abonnement(t) == (None, "parti")
    assert [p for m, p, _, _ in t.stripe.appels if m == "DELETE"] == [], "aucune annulation inutile"
    assert any("sub_2" in m and "à rembourser" in m for m in journal_de_l_atelier(caplog)), journal_de_l_atelier(caplog)


# La relecture de la sixième ronde (a31387f2) : le signal « à rembourser » ne sort que pour un abonnement résilié sans avoir
# jamais été relié (resilies_sans_lien) ; au rejugement d'un tel abonnement, il le dit à rembourser.

SECOND_SUB = {**PAYE, "subscription": "sub_2"}


def test_le_rejugement_d_un_second_jamais_relie_puis_resilie_reste_signale_a_rembourser(atelier, caplog):
    """sub_1 relié ; sub_2 jugé second, son annulation en échec (Stripe indisponible). Le client résilie sub_1, puis sub_2
    (aucun relié : sub_2 va parmi les résiliés). Stripe relivre la fin de session de sub_2 : rejugée. Avant : « abonnement
    résilié rejoué », sans un mot ; un vrai second paiement jamais signalé (relecture de la sixième ronde)."""
    import logging

    t = atelier
    t0 = int(time.time()) - 3600
    caplog.set_level(logging.INFO, logger="megga.atelier")
    second_en_attente(t, t0)
    assert evenement(t, "customer.subscription.deleted", FIN1, cree=t0 + 20).status_code == 200
    assert evenement(t, "customer.subscription.deleted", FIN2, cree=t0 + 30).status_code == 200
    assert evenement(t, "checkout.session.completed", SECOND_SUB, ident="evt_second", cree=t0 + 10).status_code == 200
    assert etat_abonnement(t) == (None, "parti")
    assert any("sub_2" in m and "à rembourser" in m for m in journal_de_l_atelier(caplog)), journal_de_l_atelier(caplog)


def test_la_course_rejugee_d_un_second_resilie_reste_signalee_a_rembourser(atelier, monkeypatch, caplog):
    """Le rejugement lit l'état (sub_1 résilié, rien de relié) ; avant son lien, la résiliation de sub_2 est traitée. La
    garde refuse, traiter est rappelé. Avant : « abonnement résilié rejoué », sans un mot (relecture)."""
    import logging

    from atelier.evenements import Evenements
    from atelier.forfaits import Abonnements
    from atelier.routes_stripe import appliquer

    t = atelier
    t0 = int(time.time()) - 3600
    caplog.set_level(logging.INFO, logger="megga.atelier")
    second_en_attente(t, t0)
    assert evenement(t, "customer.subscription.deleted", FIN1, cree=t0 + 20).status_code == 200
    a, registre = Abonnements(t.url), Evenements(t.url)
    vrai = Abonnements.fusionner_stripe
    arme = {"oui": True}

    def fusionner(self, client, champs, garde=None):
        lien = champs({}) if callable(champs) else champs
        if arme["oui"] and lien.get("abonnement") == "sub_2":
            arme["oui"] = False
            assert appliquer(evt("evt_fin2", "customer.subscription.deleted", FIN2, t0 + 30), a, None, registre) == "abonnement résilié"
        return vrai(self, client, champs, garde)

    monkeypatch.setattr(Abonnements, "fusionner_stripe", fusionner)
    assert evenement(t, "checkout.session.completed", SECOND_SUB, ident="evt_second", cree=t0 + 10).status_code == 200
    assert not arme["oui"] and etat_abonnement(t) == (None, "parti")
    assert any("sub_2" in m and "à rembourser" in m for m in journal_de_l_atelier(caplog)), journal_de_l_atelier(caplog)


def test_une_relivraison_apres_une_note_du_registre_en_echec_ne_dit_pas_la_fin_de_session_non_lue(atelier, monkeypatch, caplog):
    """La fin de session de sub_1 lue et reliée, puis la note du registre en échec (500, Stripe relivre) ; le client résilie
    sub_1. Avant : la relivraison disait « résilié avant que sa fin de session soit lue » (relecture de la sixième ronde)."""
    import logging

    from sqlalchemy.exc import OperationalError

    from atelier.evenements import Evenements
    from atelier.forfaits import Abonnements
    from atelier.routes_stripe import appliquer

    t = atelier
    t0 = int(time.time()) - 3600
    a, registre = Abonnements(t.url), Evenements(t.url)
    vrai, pannes = Evenements.noter, {"n": 1}

    def noter(self, *args, **k):
        if pannes["n"]:
            pannes["n"] -= 1
            raise OperationalError("INSERT INTO megga_stripe_evenements", {}, Exception("database is locked"))
        return vrai(self, *args, **k)

    monkeypatch.setattr(Evenements, "noter", noter)
    paye = evt("evt_paye", "checkout.session.completed", PAYE, t0)
    with pytest.raises(OperationalError):
        appliquer(paye, a, None, registre)
    assert etat_abonnement(t) == ("sub_1", "actif")
    assert evenement(t, "customer.subscription.deleted", FIN1, cree=t0 + 20).status_code == 200
    caplog.clear()
    with caplog.at_level(logging.INFO, logger="megga.atelier"):
        appliquer(paye, a, None, registre)
    assert not any("avant que sa fin de session soit lue" in m for m in journal_de_l_atelier(caplog)), journal_de_l_atelier(caplog)
