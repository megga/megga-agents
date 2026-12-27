"""L'essai sur quelques comptes (Config.gestion.essai_comptes) : recherches_nouvelles allumé pour les comptes de la liste,
éteint pour tout autre gestionnaire, dans les outils, les consignes, le Contexte et les messages ; panneau et envois, que la
gestion ouvre compte par compte, valent pour tous. Greg est hors de la liste, Julien dedans. Numéros et noms d'essai seulement."""

import asyncio
import inspect
import json
import time

import httpx
import pytest
from test_lot7_4 import CONF_WA, GREG, JULIEN, VISITEUR, FauxExp, Tour
from test_outils_panneau import CLIENT, Inscriptions
from test_rappels_notes import Monde as MondeNotes
from test_recherches_nouvelles_21_12 import SiteAvecRecherches, messages_a, monde_de, nouvelle, tetes
from test_relances_envois import (AUJOURDHUI, E1, FERME, UNE, MondeSite, etats, finir, inscrits, poser, repond, textes)

from noyau import config as configuration
from noyau.app import creer
from noyau.panneau import dans_le_tour
from packs.immobilier import relances
from packs.immobilier.gestion import Gestion
from packs.immobilier.rappels_notes import CLE_REPRISES
from packs.immobilier.relations import Relations

COMPTE_GREG, COMPTE_JULIEN = "greg@agence.ch", "julien@agence.ch"
TROIS = {"panneau": True, "recherches_nouvelles": True, "envois": True}
EN_ESSAI = ("recherches_nouvelles",)  # `panneau` et `envois` n'en sont pas : la gestion les ouvre compte par compte
OUVERTS = {"panneau": True, "envois": True}
HORS = (True, False, True)
LISTE = {"essai_comptes": [COMPTE_JULIEN]}
SECRET_GESTIONNAIRES = json.dumps({GREG: COMPTE_GREG, JULIEN: COMPTE_JULIEN})


def run(coro):
    return asyncio.run(coro)


def conf_de(**gestion):
    d = CONF_WA.model_dump(mode="json")
    return configuration.Config.model_validate({**d, "gestion": {**d["gestion"], **gestion}})


# La décision


def test_la_decision():
    g = conf_de(**TROIS, **LISTE).gestion
    lus = lambda x: (x.panneau, x.recherches_nouvelles, x.envois)  # noqa: E731
    assert lus(g.pour(COMPTE_JULIEN)) == lus(g.pour(" Julien@Agence.ch")) == (True,) * 3
    assert lus(g.pour(COMPTE_GREG)) == lus(g.pour(None)) == lus(g.pour("")) == HORS
    # Sans liste : tous, comme avant ; éteint : personne, même un compte de la liste
    tous = conf_de(**TROIS).gestion
    assert all(tous.pour(c) is tous for c in (COMPTE_GREG, COMPTE_JULIEN, None))
    un = conf_de(**OUVERTS, **LISTE).gestion
    assert lus(un.pour(COMPTE_JULIEN)) == lus(un.pour(COMPTE_GREG)) == HORS
    # Rien d'autre ne change
    assert g.pour(COMPTE_GREG) == g.model_copy(update=dict.fromkeys(EN_ESSAI, False))
    assert CONF_WA.gestion.essai_comptes is None and configuration.lire("clients/four-seasons-properties.yaml").gestion.essai_comptes is None
    # Une liste vidée ferme l'essai à tous, jamais l'inverse
    vide = conf_de(**TROIS, essai_comptes=[]).gestion
    assert all(lus(vide.pour(c)) == HORS for c in (COMPTE_GREG, COMPTE_JULIEN, None))
    with pytest.raises(ValueError, match="essai_comptes"):
        conf_de(essai_comptes=[" "])


# L'agent de chacun, tel que l'application le construit


def application(tmp_path, nom, conf):
    env = {"CLIENT_CONFIG": json.dumps(conf.model_dump(mode="json")), "DATABASE_URL": f"sqlite:///{tmp_path}/{nom}.db",
           "GESTIONNAIRES": SECRET_GESTIONNAIRES, "GESTION_CLE": "cle", "ANTHROPIC_API_KEY": "essai", "META_APP_SECRET": "s",
           "TRACES": "non"}
    return creer(env, expediteur=FauxExp()).state.conversations


def vu(agent):
    """Tout ce que le modèle voit d'un agent : son nom, ses consignes, ses outils (nom, signature, description), dans l'ordre."""
    return (agent.id, agent.instructions,
            [(getattr(t, "__name__", None) or t.name, str(inspect.signature(getattr(t, "entrypoint", None) or t)),
              t.__doc__ if inspect.isfunction(t) else t.description) for t in agent.tools])


def noms(agent):
    return {n for n, _, _ in vu(agent)[2]}


def test_les_outils_et_les_consignes_de_chacun(tmp_path):
    essai = application(tmp_path, "essai", conf_de(**TROIS, **LISTE))
    eteint = application(tmp_path, "eteint", conf_de(**OUVERTS))
    allume = application(tmp_path, "allume", conf_de(**TROIS))
    greg, julien = (essai.agent_du_role("gestionnaire", p) for p in (GREG, JULIEN))
    # Hors de la liste : à l'octet près l'agent d'un client où l'essai est éteint ; dedans, celui où tout est allumé pour tous
    assert vu(greg) == vu(eteint.agent_du_role("gestionnaire", GREG)) and vu(julien) == vu(allume.agent_du_role("gestionnaire", JULIEN))
    assert noms(julien) - noms(greg) == {"proposer_bien_au_client"} and noms(greg) <= noms(julien)
    signature = {q: {n: s for n, s, _ in vu(a)[2]}["recherche_client"] for q, a in (("greg", greg), ("julien", julien))}
    assert "dernier_contact" in signature["julien"] and signature["greg"] == signature["julien"]  # le suivi du panneau, aux deux
    assert relances.CONSIGNES in julien.instructions and relances.CONSIGNES in greg.instructions and "noter_reponse_envoi" in noms(greg)
    # Les autres rôles sont ceux d'un client où tout est éteint
    for role in ("partenaire", "visiteur"):
        assert vu(essai.agent_du_role(role, VISITEUR)) == vu(eteint.agent_du_role(role, VISITEUR))


def test_sans_liste_ou_sans_reglage_allume_rien_ne_change(tmp_path):
    for i, (avec, sans) in enumerate(((conf_de(**TROIS, essai_comptes=None), conf_de(**TROIS)), (conf_de(**LISTE), conf_de()))):
        a, b = application(tmp_path, f"a{i}", avec), application(tmp_path, f"b{i}", sans)
        assert set(a.agents) == set(b.agents) == {"gestionnaire", "partenaire", "visiteur"}
        assert all(vu(a.agent_du_role("gestionnaire", p)) == vu(b.agent_du_role("gestionnaire", p)) for p in (GREG, JULIEN))


def test_une_liste_videe_ferme_a_tous_et_un_compte_inconnu_se_dit(tmp_path, caplog):
    vide, eteint = application(tmp_path, "vide", conf_de(**TROIS, essai_comptes=[])), application(tmp_path, "rien", conf_de(**OUVERTS))
    assert all(vu(vide.agent_du_role("gestionnaire", p)) == vu(eteint.agent_du_role("gestionnaire", p)) for p in (GREG, JULIEN))
    assert "essai_comptes" not in caplog.text
    application(tmp_path, "bon", conf_de(**TROIS, **LISTE))
    assert "essai_comptes" not in caplog.text
    application(tmp_path, "faute", conf_de(**TROIS, essai_comptes=["jullien@agence.ch"]))
    assert "1 compte(s) sur 1 absents" in caplog.text and "jullien" not in caplog.text


def test_un_tour_prend_l_agent_de_la_personne(tmp_path):
    c = application(tmp_path, "tour", conf_de(**TROIS, **LISTE))
    appels = []

    class Agent:
        def __init__(self, nom):
            self.nom = nom

        async def arun(self, texte, user_id="", **_):
            appels.append((self.nom, user_id))
            return type("R", (), {"content": "Oui.", "status": "COMPLETED"})()

    c.agents = {nom: Agent(nom) for nom in c.agents}
    c.fil_tenu = None

    async def tours():
        for p in (GREG, JULIEN, GREG):
            assert await c._executer(p, "Bonjour", "gestionnaire") == ("Oui.", False)
        await finir(c.taches)

    run(tours())
    assert appels == [("gestionnaire", GREG), ("gestionnaire, essai", JULIEN), ("gestionnaire", GREG)]


def test_les_reglages_du_courtier_refont_les_deux_agents(tmp_path):
    c = application(tmp_path, "refait", conf_de(**TROIS, **LISTE))
    avant = {p: c.agent_du_role("gestionnaire", p) for p in (GREG, JULIEN)}
    lecteur = c.avant_le_tour.__self__
    lecteur.gestion = Gestion(lecteur.base.gestion, "cle", transport=httpx.MockTransport(
        lambda r: httpx.Response(200, json={"reglages": {"modele": "claude-opus-5-5"}})))
    run(c.avant_le_tour())
    for p, a in avant.items():
        neuf = c.agent_du_role("gestionnaire", p)
        assert neuf is not a and neuf.model.id == "claude-opus-5-5" and vu(neuf) == vu(a)


# L'inscription d'un envoi (panneau)


def monde_des_envois(tmp_path, **gestion):
    conf = conf_de(**{**TROIS, **LISTE, **gestion})
    m = MondeSite(f"sqlite:///{tmp_path}/v.db", conf=conf, modeles_meta=FERME)
    site = Inscriptions(m, [{"id": "r00000000a1", "courtier": "greg", "client": {"nom": "Paul Essai", "telephone": CLIENT}, "biens": [],
                             "envois": []}])
    m.relations = Relations(m.s)
    m.par = {p: {f.__name__: f for f in m.relations.outils(("visiteurs",), conf.gestion.pour(m.personnes.compte(p)))}
             for p in (GREG, JULIEN)}
    c = m.conversations()
    c.differe_parti = m.relations.differe_parti
    m.ecrit(GREG, JULIEN)
    return m, c, site


async def envoyer(m, qui, tour):
    await m.par[qui]["envoyer_a_un_contact"](CLIENT, Tour(qui, tour), nom="Paul Essai", slug="cologny-villa-lac")
    return await m.par[qui]["confirmer_envoi"](Tour(qui, tour + "-oui"))


INSCRIT = [("/clients/recherches/r00000000a1/envois", {"slug": "cologny-villa-lac", "date": AUJOURDHUI})]


@pytest.mark.parametrize("ouverte", [True, False])
@pytest.mark.parametrize("panneau", [True, False])
def test_un_envoi_s_inscrit_aussi_hors_de_la_liste_panneau_allume(tmp_path, ouverte, panneau):
    m, c, site = monde_des_envois(tmp_path, panneau=panneau)

    async def essai():
        if ouverte:
            m.ecrit(CLIENT)
        await envoyer(m, GREG, "g1")
        await repond(m, c)
        assert m.exp.pour(CLIENT, "texte") and inscrits(site) == (INSCRIT if panneau else [])

    run(essai())


@pytest.mark.parametrize("quand", ["prepare", "garde", "a_inscrire"])
def test_le_panneau_eteint_n_inscrit_plus(tmp_path, quand):
    """Préparé, gardé hors des 24 heures ou en attente d'inscription, puis le panneau s'éteint."""
    m, c, site = monde_des_envois(tmp_path)

    def eteindre():
        object.__setattr__(m.s.gestion.reglage, "panneau", False)

    async def essai():
        outils = m.par[JULIEN]
        await outils["envoyer_a_un_contact"](CLIENT, Tour(JULIEN, "j1"), nom="Paul Essai", slug="cologny-villa-lac")
        if quand == "prepare":
            m.ecrit(CLIENT)
            eteindre()
            assert "inscrire" not in (await m.relations.visiteurs.envoi_et_issue(JULIEN))[0]
        await outils["confirmer_envoi"](Tour(JULIEN, "j2"))
        if quand == "garde":
            eteindre()
        if quand == "a_inscrire":
            site.statut_envoi = 500
        await repond(m, c)
        deja = len(inscrits(site))
        eteindre()
        site.statut_envoi = 201
        await m.relations.visiteurs.inscrire_les_partis(time.time() + 1000)
        assert m.exp.pour(CLIENT, "texte") and len(inscrits(site)) == deja == (1 if quand == "a_inscrire" else 0)

    run(essai())


@pytest.mark.parametrize("qui", [GREG, JULIEN])
def test_le_geste_de_la_gestion_inscrit_pour_tous(tmp_path, qui):
    """« Envoyer » du panneau (POST /site/envoi) : gardé, le bien s'inscrit à son départ, compte de la liste ou non."""
    m, c, site = monde_des_envois(tmp_path)

    async def essai():
        await m.par[qui]["envoyer_a_un_contact"](CLIENT, Tour(qui, "t"), nom="Paul Essai", slug="cologny-villa-lac")
        assert (await m.relations.visiteurs.geste(qui, "envoyer"))["etat"] == "ouverture"
        await repond(m, c)
        assert inscrits(site) == INSCRIT

    run(essai())


# Les recherches nouvelles


@pytest.fixture
def recherches(tmp_path):
    m = monde_de(tmp_path, conf=conf_de(**TROIS, **LISTE))
    m.ecrit(GREG, JULIEN)
    m.conversations()
    return m


def test_une_recherche_nouvelle_ne_s_annonce_qu_aux_comptes_de_la_liste(recherches):
    m, suivi = recherches, recherches.relations.recherches
    run(suivi.signal())
    nouvelle(m, "r00000000f9", 10, biens=["cologny-villa-lac"])
    run(suivi.signal())
    assert [t.split("\n")[0] for t in messages_a(m, JULIEN)] == ["*Nouvelle recherche : Marc Dupont*"] and messages_a(m, GREG) == []
    # Rien n'est noté pour Greg : le jour où il l'aura, il commencera comme au premier jour
    assert m.etats.lire(f"compte:{COMPTE_GREG}", "recherches_annoncees") is None
    assert "Marc Dupont" in run(suivi.contexte(JULIEN)) and run(suivi.contexte(GREG)) == ""


def test_le_filet_du_matin_suit_le_compte(recherches):
    m, suivi = recherches, recherches.relations.recherches
    run(suivi.signal())
    nouvelle(m, "r00000000f9", 10, biens=["cologny-villa-lac"])
    for p in (GREG, JULIEN):
        m.etats.ecrire(p, "recherches_passage", time.time() - 1)
    run(suivi.echeance(time.time()))
    assert tetes(m) == [] and any("Nouvelle recherche" in t for t in messages_a(m, JULIEN))


def test_le_contexte_hors_de_la_liste_est_celui_du_reglage_eteint(tmp_path):
    rendus = []
    for nom, gestion in (("essai", {**TROIS, **LISTE}), ("eteint", OUVERTS)):
        (tmp_path / nom).mkdir()
        m = monde_de(tmp_path / nom, conf=conf_de(**gestion))
        m.ecrit(GREG, JULIEN)
        m.conversations()
        run(m.relations.recherches.signal())
        nouvelle(m, "r00000000f9", 10, biens=["cologny-villa-lac"])
        run(m.relations.recherches.signal())
        f = m.relations.contexte(m.conf.les_roles()["gestionnaire"].outils)
        rendus.append([run(f(p)) for p in (GREG, JULIEN)])
    (greg, julien), (greg_eteint, julien_eteint) = rendus
    assert greg == greg_eteint and julien != julien_eteint and "<recherches>" in julien


@pytest.mark.parametrize("dans_le_panneau", [True, False])
def test_une_recherche_dictee(tmp_path, dans_le_panneau):
    from packs.immobilier.annonces import outils as outils_annonces

    def dicter(nom, gestion, qui):
        (tmp_path / nom).mkdir()
        conf = conf_de(**gestion)
        m = monde_de(tmp_path / nom, conf=conf)
        assert isinstance(m.site, SiteAvecRecherches)
        m.ecrit(qui)
        c = m.conversations()
        compte = m.personnes.compte(qui)
        f = {x.__name__: x for x in outils_annonces(m.s, conf.gestion.pour(compte))}["recherche_client"]

        async def tour():
            await m.relations.recherches.signal()
            if dans_le_panneau:
                with dans_le_tour("0" * 32, qui, compte):
                    dit = await f(Tour(qui, "t"), client={"nom": "Dupont"})
            else:
                dit = await f(Tour(qui, "t"), client={"nom": "Dupont"})
            await finir(c.taches)
            return dit

        return run(tour()), messages_a(m, qui), m.etats.lire(f"compte:{compte}", "recherches_annoncees")

    greg = dicter("greg", {**TROIS, **LISTE}, GREG)
    assert greg == dicter("eteint", OUVERTS, GREG) and greg[1:] == ([], None)
    julien = dicter("julien", {**TROIS, **LISTE}, JULIEN)
    assert "r00000000d1" in julien[2]["ids"]
    assert bool(julien[1]) != dans_le_panneau


# Les relances des biens envoyés


@pytest.fixture
def notes(tmp_path):
    m = MondeNotes(f"sqlite:///{tmp_path}/r.db")
    m.liste = lambda *comptes, envois=False: setattr(m.s, "gestion", Gestion(
        conf_de(**{**TROIS, "envois": envois}, essai_comptes=list(comptes) or None).gestion, "cle-gestion", transport=httpx.MockTransport(m.gestion)))
    return m


def puts(m):
    return [a for a in m.gestion.appels if a[0] == "PUT"]


def test_envois_allume_un_compte_hors_de_l_essai_recoit_ses_relances(notes):
    notes.fenetre()
    notes.liste(COMPTE_JULIEN, envois=True)
    poser(notes.gestion, E1)
    run(notes.r.echeance(time.time()))
    assert textes(notes) == [UNE] and etats(notes.gestion, E1) == ["envoye"]


def test_hors_de_l_essai_une_relance_attend_intacte_et_les_rappels_partent(notes):
    notes.fenetre()
    notes.liste(COMPTE_JULIEN)
    poser(notes.gestion, E1)
    t = time.time()
    run(notes.r.echeance(t))
    run(notes.r.echeance(t + 2 * 86400))  # ni question, ni échec après un jour
    assert textes(notes) == [] and puts(notes) == [] and etats(notes.gestion, E1) == ["programme"]
    notes.rappel()  # un rappel d'une de ses notes, lui, part
    notes.r.signaler()
    run(notes.r.echeance(t))
    assert len(textes(notes)) == 1 and "Marc Dupont" not in textes(notes)[0]
    # Le compte entre dans l'essai : la relance qui attendait part
    notes.liste(COMPTE_GREG)
    run(notes.r.echeance(t + 1))
    assert textes(notes)[-1] == UNE and etats(notes.gestion, E1) == ["envoye"]


def test_une_reprise_en_cours_attend_aussi(notes):
    notes.fenetre()
    notes.liste(COMPTE_GREG)
    poser(notes.gestion, E1)
    notes.exp.panne = True
    t = time.time()
    run(notes.r.echeance(t))
    notes.exp.panne = False
    notes.liste(COMPTE_JULIEN)
    run(notes.r.echeance(t + 1000))
    assert textes(notes) == [] and set(notes.etats.lire(GREG, CLE_REPRISES)) == {E1}
    notes.liste()  # ouvert à tous
    run(notes.r.echeance(t + 2000))
    assert textes(notes) == [UNE] and etats(notes.gestion, E1) == ["envoye"]


def test_une_question_gardee_ne_part_plus_si_le_compte_sort_de_l_essai(notes):
    notes.liste(COMPTE_GREG)
    notes.exp.refuses = {"fsp_agent_greg_rappel"}
    poser(notes.gestion, E1)
    t = time.time()
    run(notes.r.echeance(t))
    assert etats(notes.gestion, E1) == ["en_attente"] and notes.differes.a_envoyer(GREG)
    notes.liste(COMPTE_JULIEN)
    run(notes.r.echeance(t + 60))
    assert notes.differes.a_envoyer(GREG) == [] and etats(notes.gestion, E1) == ["en_echec"]
    notes.fenetre()
    run(notes.c._rappels_differes(GREG))
    assert textes(notes) == [] and "<relances>" not in run(notes.r.contexte(GREG))


def test_la_question_part_comme_avant_sans_liste(notes):
    notes.fenetre()
    notes.liste()
    poser(notes.gestion, E1)
    run(notes.r.echeance(time.time()))
    assert textes(notes) == [UNE]
