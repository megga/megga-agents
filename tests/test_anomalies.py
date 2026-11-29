"""Les anomalies de concurrence (plan de la base chez Cloudflare, 5.7), sur SQLite et sur Postgres : pour chaque opération
critique, deux écritures au même instant, et la garantie qui empêche l'anomalie.

  mise à jour perdue d'un abonnement    Postgres : la ligne verrouillée (FOR UPDATE) ; SQLite : BEGIN IMMEDIATE (ecriture) ;
                                        l'état Stripe (fusionner_stripe) comme le statut (statut, contre regler)
  double recharge d'une même facture    Postgres : un verrou consultatif sur la référence ; SQLite : BEGIN IMMEDIATE
  deux tours d'une session              Postgres : le verrou consultatif d'Agno ; SQLite : le numéro calculé dans l'INSERT
  double prise d'un différé             les deux : DELETE ... RETURNING, une seule instruction
  double réservation d'une proposition  les deux : un UPDATE conditionnel (choix IS NULL)
  double envoi d'un rappel              les deux : réservé dans la base avant l'envoi (attente vers envoi, conditionnel),
                                        d'un processus à l'autre
  complément de réponse perdu           Postgres : la ligne verrouillée (FOR UPDATE) ; SQLite : BEGIN IMMEDIATE (ecriture)
  doublon pendant un effacement         les deux : l'identifiant du message inséré, puis son voile cherché, dans la même
                                        transaction (l'insertion attend l'effacement en cours)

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
def test_un_forfait_change_pendant_un_statut_de_stripe_reste(nouvelle, genre, monkeypatch):
    """Julien change le forfait pendant que le webhook de Stripe change le statut : le nouveau forfait reste. Avant, le
    statut relisait l'abonnement sur une autre connexion, puis le réécrivait entier : l'ancien forfait revenait."""
    from atelier import forfaits

    a = Abonnements(nouvelle(genre))
    a.regler("exemple", Abonnement(forfait="essentiel", statut="actif", debut="2026-11-01"))
    dedans, vraie = threading.Event(), forfaits.Abonnement.model_copy

    def lente(self, *k, **kw):
        dedans.set()
        time.sleep(0.3)  # le statut tient sa transaction ouverte entre sa lecture et son écriture
        return vraie(self, *k, **kw)

    monkeypatch.setattr(forfaits.Abonnement, "model_copy", lente)
    webhook = threading.Thread(target=a.statut, args=("exemple", "retard"))
    webhook.start()
    assert dedans.wait(5)
    monkeypatch.setattr(forfaits.Abonnement, "model_copy", vraie)
    a.regler("exemple", Abonnement(forfait="pro", statut="retard", debut="2026-11-01"))
    webhook.join()
    assert a.tous()["exemple"].forfait == "pro"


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


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_rappel_ne_part_qu_une_fois_d_un_processus_a_l_autre(nouvelle, genre):
    """Deux conteneurs qui se chevauchent (deux objets Conversations, chacun son verrou par personne) sur la même base :
    le rappel est réservé dans la base avant l'envoi, il part une fois."""
    url = nouvelle(genre)
    rappels = stockage.Rappels(url)
    exps = [Exp(), Exp()]
    cs = [Conversations(conf(whatsapp={"numero_id": "100000000000001"}), Agent(), x, contacts=FauxContacts(time.time() - 60),
                        rappels=stockage.Rappels(url), etats=stockage.Etats(url)) for x in exps]
    ident = rappels.ajouter(P1, time.time() - 5, "appeler l'agence")

    async def deux():
        return await asyncio.gather(*(c.envoyer_rappels_echus(time.time()) for c in cs))

    asyncio.run(deux())
    assert sum("appeler l'agence" in str(j) for x in exps for j in x.journal) == 1
    assert rappels.etat(ident) == "envoye"


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_rappel_reserve_n_est_repris_par_personne_tant_que_dure_son_bail(nouvelle, genre):
    """Le conteneur A réserve un rappel et l'envoie ; B démarre et passe à son tour : il ne le reprend pas (seconde
    relecture : un démarrage relâchait la réservation de A, et le rappel partait deux fois). La réservation garde l'état
    (attente) : l'image précédente le voit toujours."""
    url = nouvelle(genre)
    rappels = stockage.Rappels(url)
    ident = rappels.ajouter(P1, time.time() - 5, "rappeler le notaire")
    marque = rappels.reserver(ident, "attente")  # A, en route vers Meta
    assert marque is not None and rappels.reserver(ident, "attente") is None
    assert rappels.etat(ident) == "attente" and rappels.lister(P1)[0]["id"] == ident
    exp = Exp()
    b = Conversations(conf(whatsapp={"numero_id": "100000000000001"}), Agent(), exp, contacts=FauxContacts(time.time() - 60),
                      rappels=stockage.Rappels(url), etats=stockage.Etats(url))
    asyncio.run(b.envoyer_rappels_echus(time.time()))
    assert exp.journal == [] and rappels.echus(time.time()) == []
    assert rappels.marquer(ident, "envoye", ("attente",))  # A finit son envoi
    assert rappels.etat(ident) == "envoye"


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_rappel_reserve_par_un_conteneur_arrete_repart_a_la_fin_du_bail(nouvelle, genre):
    """Un conteneur arrêté entre la réservation et l'envoi (ou une tâche annulée) : passé BAIL_RAPPEL, le rappel repart ;
    un rappel différé reste différé (il attend le prochain message de la personne)."""
    url = nouvelle(genre)
    rappels = stockage.Rappels(url)
    ident = rappels.ajouter(P1, time.time() - 5, "rappeler le notaire")
    ancienne = time.time() - stockage.Rappels.BAIL_RAPPEL - 1
    assert rappels.reserver(ident, "attente", ancienne) is not None
    assert [r["id"] for r in rappels.echus(time.time())] == [ident]
    exp = Exp()
    c = Conversations(conf(whatsapp={"numero_id": "100000000000001"}), Agent(), exp, contacts=FauxContacts(time.time() - 60),
                      rappels=rappels, etats=stockage.Etats(url))
    asyncio.run(c.envoyer_rappels_echus(time.time()))
    assert sum("rappeler le notaire" in str(j) for j in exp.journal) == 1 and rappels.etat(ident) == "envoye"
    differe = rappels.ajouter(P1, time.time() - 5, "relancer la banque")
    assert rappels.marquer(differe, "differe", ("attente",))
    assert rappels.reserver(differe, "differe", ancienne) is not None
    assert rappels.etat(differe) == "differe" and [r["id"] for r in rappels.differes(P1)] == [differe]
    assert rappels.echus(time.time()) == []  # jamais repris comme un échu


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_envoi_en_echec_rend_sa_reservation(nouvelle, genre):
    url = nouvelle(genre)
    rappels = stockage.Rappels(url)
    ident = rappels.ajouter(P1, time.time() - 5, "appeler le syndic")

    class Panne(Exp):
        async def texte(self, *a, **k):
            raise RuntimeError("Meta ne répond pas")

    c = Conversations(conf(whatsapp={"numero_id": "100000000000001"}), Agent(), Panne(), contacts=FauxContacts(time.time() - 60),
                      rappels=rappels, etats=stockage.Etats(url))
    asyncio.run(c.envoyer_rappels_echus(time.time()))
    assert rappels.etat(ident) == "attente" and [r["id"] for r in rappels.echus(time.time())] == [ident]


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_complement_de_reponse_n_efface_pas_celui_qui_s_ecrit(nouvelle, genre):
    """Le gestionnaire complète sa réponse à une question en deux messages qui se suivent de près. Chaque complément lisait
    la réponse d'avant hors de sa transaction, puis l'écrivait : le second effaçait le premier. Le premier est joué ici par
    une transaction qui a écrit et n'a pas encore validé ; le second l'attend, puis complète ce qu'elle a écrit."""
    url = nouvelle(genre)
    q = stockage.Questions(url)
    ident = q.poser(P2, P1, "Est-elle libre ?", "la villa", "fr", None)
    q.repondre(ident, "Oui.")
    ecrit, t = threading.Event(), q._t

    def premier():
        with stockage.ecriture(stockage.moteur(url)) as c:
            c.execute(t.update().where(t.c.id == ident).values(reponse="Oui.\nVisite samedi."))
            ecrit.set()
            time.sleep(0.3)  # le premier complément tient sa transaction ouverte

    fil = threading.Thread(target=premier)
    fil.start()
    assert ecrit.wait(5)
    debut = time.perf_counter()
    q.repondre(ident, "À 10 heures.")
    attente = time.perf_counter() - debut
    fil.join()
    assert q.lire(ident)["reponse"] == "Oui.\nVisite samedi.\nÀ 10 heures."
    assert attente >= 0.15  # il a attendu, au lieu de lire la réponse d'avant
    # Et de vrais compléments au même instant : tous restent.
    for tour in range(TOURS):
        ensemble(lambda: q.repondre(ident, f"a{tour}"), lambda: q.repondre(ident, f"b{tour}"))
    assert sorted(q.lire(ident)["reponse"].split("\n")[3:]) == sorted(f"{x}{tour}" for tour in range(TOURS) for x in "ab")


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_webhook_renvoye_pendant_l_effacement_de_son_expediteur_reste_un_doublon(nouvelle, genre, monkeypatch):
    """L'effacement voile les identifiants de messages de la personne (megga_vus). Le webhook de son dernier message,
    renvoyé par Meta au même instant, attend la fin de l'effacement, puis est reconnu : il n'a pas de seconde réponse,
    qui ferait revenir la personne dans la base."""
    from noyau import effacement
    from test_effacement import wamid

    url = nouvelle(genre)
    vus = stockage.Vus(url)
    ident = wamid(P1, "A1" * 10)
    assert vus.nouveau(ident)
    voile, vraie = threading.Event(), effacement._voiler_vus

    def lent(*a, **k):
        n = vraie(*a, **k)
        voile.set()
        time.sleep(0.3)  # l'effacement a voilé l'identifiant et n'a pas encore validé
        return n

    monkeypatch.setattr(effacement, "_voiler_vus", lent)
    fil = threading.Thread(target=effacement.effacer, args=(url, P1))
    fil.start()
    assert voile.wait(5)
    assert not vus.nouveau(ident)
    fil.join()
    assert not vus.nouveau(ident) and not [i for (i,) in _vus(url) if i == ident]


def _vus(url: str) -> list:
    v = stockage.Vus(url)
    with v._e.connect() as c:
        return c.execute(v._t.select().with_only_columns(v._t.c.id)).all()
