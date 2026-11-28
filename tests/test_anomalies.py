"""Les anomalies de concurrence (plan de la base chez Cloudflare, 5.7), sur SQLite et sur Postgres : pour chaque opération
critique, deux écritures au même instant, et la garantie qui empêche l'anomalie.

  mise à jour perdue d'un abonnement    Postgres : la ligne verrouillée (FOR UPDATE) ; SQLite : BEGIN IMMEDIATE (ecriture)
  double recharge d'une même facture    Postgres : un verrou consultatif sur la référence ; SQLite : BEGIN IMMEDIATE
  deux tours d'une session              Postgres : le verrou consultatif d'Agno ; SQLite : le numéro calculé dans l'INSERT
  double prise d'un différé             les deux : DELETE ... RETURNING, une seule instruction
  double réservation d'une proposition  les deux : un UPDATE conditionnel (choix IS NULL)
  double envoi d'un rappel              les deux : l'état relu sous le verrou de la personne, marqué avant de le rendre

Les durées d'attente des verrous sont relevées par banc/mesure_verrous.py (docs/base-cloudflare/phase-2.md)."""

import asyncio
import threading
import time
import uuid

import pytest
from agno.run.agent import RunOutput
from agno.run.base import RunStatus
from agno.session import AgentSession

from atelier.forfaits import Abonnement, Abonnements
from noyau import stockage
from noyau.tour import Conversations
from test_lot2 import Agent, Exp, FauxContacts, conf
from test_portabilite import MOTEURS, P1, P2, nouvelle  # noqa: F401 (fixture)

TOURS = 20


def ensemble(*fonctions):
    """Les fonctions lancées chacune dans son fil, au même instant ; rend leurs résultats."""
    barriere = threading.Barrier(len(fonctions))
    resultats, erreurs = [None] * len(fonctions), []

    def lancer(i, f):
        try:
            barriere.wait(5)
            resultats[i] = f()
        except Exception as e:  # remontée au fil principal
            erreurs.append(e)

    fils = [threading.Thread(target=lancer, args=(i, f)) for i, f in enumerate(fonctions)]
    for f in fils:
        f.start()
    for f in fils:
        f.join(30)
    if erreurs:
        raise erreurs[0]
    return resultats


@pytest.mark.parametrize("genre", MOTEURS)
def test_aucune_mise_a_jour_perdue_sur_un_abonnement(nouvelle, genre):
    """Le webhook de Stripe et un lien de paiement changent au même instant deux champs du même abonnement : les deux
    restent. La seconde écriture attend la première (le verrou de la ligne sous Postgres, celui de la base sous SQLite)."""
    a = Abonnements(nouvelle(genre))
    a.regler("exemple", Abonnement(forfait="essentiel", debut="2026-11-01"))
    a.ecrire_stripe("exemple", {"client": "cus_1"})
    dedans = threading.Event()

    def lent(actuel):
        dedans.set()
        time.sleep(0.3)  # la première écriture tient sa transaction ouverte
        return {"abonnement": "sub_1"}

    premier = threading.Thread(target=a.fusionner_stripe, args=("exemple", lent))
    premier.start()
    assert dedans.wait(5)
    debut = time.perf_counter()
    a.fusionner_stripe("exemple", {"recharge_en_cours": True})
    attente = time.perf_counter() - debut
    premier.join()
    assert a.stripe("exemple") == {"client": "cus_1", "abonnement": "sub_1", "recharge_en_cours": True}
    assert attente >= 0.15  # elle a attendu, au lieu de lire l'état d'avant


@pytest.mark.parametrize("genre", MOTEURS)
def test_une_facture_livree_deux_fois_au_meme_instant_ne_recharge_qu_une_fois(nouvelle, genre):
    """Stripe livre deux fois le même événement (un nouvel essai pendant que le premier est en route) : une seule recharge."""
    a = Abonnements(nouvelle(genre))
    a.regler("exemple", Abonnement(forfait="essentiel", debut="2026-11-01"))
    for tour in range(TOURS):
        faites = ensemble(*(lambda: a.recharger("exemple", 100, 19.5, "stripe", reference=f"in_{tour}") for _ in range(3)))
        assert sum(r is not None for r in faites) == 1
    assert len(a.recharges(0)) == TOURS


@pytest.mark.parametrize("genre", MOTEURS)
def test_deux_tours_d_une_session_au_meme_instant_ont_chacun_leur_rang(nouvelle, genre):
    """Huit tours de la même session écrits au même instant (un conteneur périmé et son successeur, par exemple) : chacun
    son rang dans la session (run_index), aucun perdu."""
    db = stockage.base_agno(nouvelle(genre))
    db.upsert_session(AgentSession(session_id="s", agent_id="agent", user_id=P1, created_at=1700000000))

    def tours(k):
        def f():
            for i in range(5):
                db.upsert_run(RunOutput(run_id=f"r{k}-{i}", session_id="s", agent_id="agent", user_id=P1, content="ok",
                                        status=RunStatus.completed), session_id="s", user_id=P1)
        return f

    ensemble(*(tours(k) for k in range(8)))
    runs = db.get_runs(session_id="s")
    assert len(runs) == 40
    with stockage.moteur(db.db_engine.url.render_as_string(hide_password=False)).connect() as c:
        t = stockage._tables(c.engine).tables[f"{stockage.SCHEMA}.agno_runs" if genre == "postgres" else "agno_runs"]
        rangs = sorted(r[0] for r in c.execute(t.select().with_only_columns(t.c.run_index)))
    assert rangs == list(range(40))


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_message_differe_n_est_pris_qu_une_fois(nouvelle, genre):
    """Deux prises au même instant des messages gardés d'une personne : chacun part une fois, aucun ne se perd."""
    d = stockage.Differes(nouvelle(genre))
    for tour in range(TOURS):
        attendus = [f"{tour}-{i}" for i in range(3)]
        for t in attendus:
            d.garder(P1, [{"texte": t}])
        pris = ensemble(lambda: d.prendre(P1), lambda: d.prendre(P1))
        assert sorted(m["texte"] for p in pris for m in p) == attendus


@pytest.mark.parametrize("genre", MOTEURS)
def test_une_proposition_n_est_reservee_qu_une_fois(nouvelle, genre):
    """Deux gestionnaires choisissent le même bien au même instant : un seul l'obtient, l'autre apprend qui."""
    r = stockage.Reseau(nouvelle(genre))
    ident = r.creer(P2, "Marc", P1, "villa", [{"reference": "G8LR2DW8"}])
    for _ in range(TOURS):
        reponses = ensemble(lambda: r.reserver(ident, 0, "visite"), lambda: r.reserver(ident, 0, "offre"))
        assert sorted(x["ok"] for x in reponses) == [False, True]
        perdant = next(x for x in reponses if not x["ok"])
        assert perdant["choix"] in ("visite", "offre") and perdant["inconnue"] is False
        r.terminer(ident, 0, "liberer")


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_rappel_echu_ne_part_qu_une_fois(nouvelle, genre):
    """Deux passages au même instant (l'alarme de la porte et la veille, ou une alarme rejouée) : le rappel part une fois.
    Avant la phase 2, chacun lisait les échus, puis l'envoyait : deux messages."""
    url = nouvelle(genre)
    rappels = stockage.Rappels(url)
    exp = Exp()
    c = Conversations(conf(whatsapp={"numero_id": "100000000000001"}), Agent(), exp, contacts=FauxContacts(time.time() - 60),
                      rappels=rappels, etats=stockage.Etats(url))
    ident = rappels.ajouter(P1, time.time() - 5, f"appeler M. Martin {uuid.uuid4().hex[:4]}")

    async def deux():
        return await asyncio.gather(c.envoyer_rappels_echus(time.time()), c.envoyer_rappels_echus(time.time()))

    bilans = asyncio.run(deux())
    assert sum(b["libre"] for b in bilans) == 1
    assert sum("appeler M. Martin" in str(j) for j in exp.journal) == 1
    assert rappels.etat(ident) == "envoye"
