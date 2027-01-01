"""Pendant un tour du panneau de la gestion, rien ne part à un visiteur ni à un partenaire avant « Envoyer » (décision de
Julien, 23.12.2026) : repondre_visiteur et repondre_partenaire préparent un envoi, le même que celui d'envoyer_a_un_contact
(GET et POST /site/envoi, confirmer_envoi au message suivant). Et le texte d'un PDF ou d'une page lus dans un tour n'y fait
partir aucun envoi, sur WhatsApp aussi. Numéros et noms d'essai seulement."""

import asyncio
import threading
import time
from dataclasses import dataclass, field

import pytest
from fastapi.testclient import TestClient
from test_app import FauxAgent, attendre
from test_lot7_4 import GREG, MARC, VISITEUR, Monde, Tour, _fiche_composee, _partenaire_cherche, run
from test_notes_alix import slug_de
from test_site_conversation import appeler, ecrire, geste, serveur

from noyau import panneau, stockage
from packs.immobilier.annonces import marquer_notes_lues, marquer_source_lue
from packs.immobilier.annonces import outils as outils_annonces
from packs.immobilier.visiteurs import ENVOIS_PAR_JOUR, jour

TOUR_P = "0123456789abcdef0123456789abcdef"
PAUL = "+41790000077"
AILLEURS = "un PDF ou une page d'un autre site a été lu dans ce message"
CHAMPS = {"nom", "numero", "sujet", "document", "quand", "slug", "titre", "mot_de_passe", "texte", "depart"}
RIEN = {"etat": "aucun", "nom": None, "numero": None, "slug": None}


async def au_panneau(outil, *a, **k):
    """L'outil, dans un tour ouvert du panneau de Greg."""
    with panneau.dans_le_tour(TOUR_P, GREG, "greg@agence.ch"):
        return await outil(*a, **k)


@pytest.fixture
def monde(tmp_path):
    m = Monde(f"sqlite:///{tmp_path}/envois.db")
    m.a = {f.__name__: f for f in outils_annonces(m.s)}
    return m


def poser(m, qui=VISITEUR, nom="Anna Essai", langue="fr"):
    return m.s.questions.poser(qui, GREG, "La villa est-elle libre ?", "la villa", langue, time.time() + 3600, nom)


def prepare(m):
    return m.etats.lire(GREG, "envoi_a_confirmer")


class Panneau:
    """Le serveur, ses routes signées, et les outils du gestionnaire appelés dans un tour du panneau."""

    def __init__(self, tmp_path):
        self.app, _, self.exp, self.url = serveur(tmp_path)
        self.m = self.app.state.monde
        self.contacts = stockage.Contacts(self.url)
        self.contacts.noter(VISITEUR, time.time() - 60)
        self.contacts.noter(MARC, time.time() - 60)

    def outil(self, t, nom, *a, panneau_ouvert=True, **k):
        f = self.m.o[nom]
        return t.portal.call(lambda: au_panneau(f, *a, **k) if panneau_ouvert else f(*a, **k))

    def repondre(self, t, message="Oui, samedi à 10 h.", tour="g1", **k):
        k = k or {"visiteur": "Anna"}
        return self.outil(t, "repondre_visiteur", Tour(GREG, tour), message=message, **k)

    def demande(self, reference="G8LR2DW8", **k):
        self.m.partenaires.inscrire(MARC, "Marc Essai", GREG)
        return self.m.s.reseau.creer(MARC, "Marc Essai", GREG, "une maison à vendre", [{"reference": reference, "type": "Villa"}], **k)

    def au_partenaire(self, t, choix="lignes", tour="g1", reference="G8LR2DW8"):
        return self.outil(t, "repondre_partenaire", reference, choix, Tour(GREG, tour))

    def lu(self, t):
        return appeler(t, "GET", "/site/envoi").json()["envoi"]

    def recus(self, qui):
        return [e for e in self.exp.envois if e[1] == qui]


@pytest.fixture
def p(tmp_path):
    return Panneau(tmp_path)


# Une réponse à un visiteur


def test_la_reponse_a_un_visiteur_attend_envoyer(p):
    ident = poser(p.m)
    with TestClient(p.app) as t:
        r = p.repondre(t, question=ident, visiteur="Anna Essai", message="Oui, **samedi** à 10 h.")
        assert r.startswith("À confirmer (réponse à Anna Essai, +41790000002) : voici le message exact qui partira.")
        assert "confirmer_envoi" in r and "Transmis" not in r
        assert p.exp.envois == [] and not p.m.s.questions.lire(ident)["reponse"]
        envoi = p.lu(t)
        assert set(envoi) == CHAMPS
        # Le texte exact qui partira : à la mise en forme de WhatsApp.
        assert envoi == {"nom": "Anna Essai", "numero": VISITEUR, "sujet": "une réponse", "document": None, "quand": envoi["quand"],
                         "slug": None, "titre": None, "mot_de_passe": False, "texte": "Oui, *samedi* à 10 h.", "depart": None}
        r = geste(t, {"geste": "envoyer", "quand": envoi["quand"]})
        assert r.json() == {"etat": "envoye", "nom": "Anna Essai", "numero": VISITEUR, "slug": None, "document": False}
        # Un second clic : son issue, et rien ne repart.
        second = geste(t, {"geste": "envoyer", "quand": envoi["quand"]}).json()
        assert (second["etat"], second["deja"]) == ("envoye", True)
        t.portal.call(attendre(p.app))
    assert p.recus(VISITEUR) == [("texte", VISITEUR, envoi["texte"])]
    q = p.m.s.questions.lire(ident)
    assert q["reponse"] == "Oui, **samedi** à 10 h." and q["prevenir"] is None
    assert [x["remis"] for x in p.m.etats.lire(VISITEUR, "visiteur")["messages"]] == [True]


def test_le_nom_du_visiteur_dans_la_gestion_et_dans_l_outil(p):
    """La gestion, lue par une personne, montre le nom avec ses chevrons simples ; ce que l'outil rend au modèle le cite sans."""
    poser(p.m, nom="Anna ❤\ufe0f ‹Essai›")
    with TestClient(p.app) as t:
        r = p.repondre(t)
        assert r.startswith("À confirmer (réponse à Anna ❤\ufe0f Essai, +41790000002)")
        assert p.lu(t)["nom"] == "Anna ❤\ufe0f ‹Essai›"
        dit = p.outil(t, "confirmer_envoi", Tour(GREG, "g2"))
        assert dit.startswith("Transmis à Anna ❤\ufe0f Essai, +41790000002.")


def test_deux_clics_au_meme_instant(p):
    poser(p.m)
    with TestClient(p.app) as t:
        p.repondre(t)
        q, texte, depart, etats = p.lu(t)["quand"], p.exp.texte, threading.Barrier(2), []

        async def lent(*a, **k):
            await asyncio.sleep(0.2)
            await texte(*a, **k)

        p.exp.texte = lent

        def un():
            depart.wait()
            etats.append(geste(t, {"geste": "envoyer", "quand": q}).json()["etat"])

        fils = [threading.Thread(target=un) for _ in range(2)]
        [f.start() for f in fils]
        [f.join(10) for f in fils]
        t.portal.call(attendre(p.app))
    assert sorted(etats) == ["en_cours", "envoye"] and len(p.recus(VISITEUR)) == 1


def test_annuler_garde_la_question_ouverte(p):
    ident = poser(p.m)
    with TestClient(p.app) as t:
        p.repondre(t)
        assert geste(t, {"geste": "annuler", "quand": p.lu(t)["quand"]}).json()["etat"] == "annule"
        assert p.lu(t) is None and geste(t, {"geste": "envoyer"}).json() == RIEN
    assert p.exp.envois == [] and not p.m.s.questions.lire(ident)["reponse"]


def test_quinze_minutes(p):
    """Préparé dans le panneau, il se montre encore ; un geste qui ne le nomme pas garde ses quinze minutes."""
    poser(p.m)
    with TestClient(p.app) as t:
        p.repondre(t)
        p.m.etats.ecrire(GREG, "envoi_a_confirmer", {**prepare(p.m), "quand": time.time() - 901})
        assert p.lu(t)["nom"] == "Anna Essai"
        assert geste(t, {"geste": "envoyer"}).json() == RIEN
        assert prepare(p.m) is None
    assert p.exp.envois == []


def test_une_panne_puis_un_nouvel_essai(p):
    ident = poser(p.m)
    with TestClient(p.app) as t:
        p.repondre(t)
        avant, texte = prepare(p.m), p.exp.texte

        async def casse(*a, **k):
            raise RuntimeError("meta en panne")

        p.exp.texte = casse
        assert geste(t, {"geste": "envoyer", "quand": avant["quand"]}).json()["etat"] == "echec"
        assert prepare(p.m) == avant and not p.m.s.questions.lire(ident)["reponse"]
        # Par l'outil aussi : la panne garde l'envoi préparé.
        with pytest.raises(RuntimeError, match="meta en panne"):
            p.outil(t, "confirmer_envoi", Tour(GREG, "g2"))
        garde = prepare(p.m)
        assert garde == {**avant, "tour": "g2", "essaye": garde["essaye"]}  # un nouveau oui, au message suivant
        p.exp.texte = texte
        assert geste(t, {"geste": "envoyer", "quand": avant["quand"]}).json()["etat"] == "envoye"
        t.portal.call(attendre(p.app))
    assert len(p.recus(VISITEUR)) == 1 and p.m.s.questions.lire(ident)["reponse"]


def test_parti_mais_mal_range_ne_repart_pas(p):
    """Meta a pris le message, puis la base lève : l'état est « envoye », et rien n'est remis à envoyer."""
    poser(p.m)
    with TestClient(p.app) as t:
        p.repondre(t)

        def casse(*a, **k):
            raise RuntimeError("base en panne")

        p.m.s.questions.repondre = casse
        assert geste(t, {"geste": "envoyer"}).json()["etat"] == "envoye"
        assert prepare(p.m) is None
        t.portal.call(attendre(p.app))
    assert len(p.recus(VISITEUR)) == 1


@pytest.mark.parametrize("entre", ["repondue", "prise"])
def test_la_question_reglee_entre_temps(p, entre):
    ident = poser(p.m)
    with TestClient(p.app) as t:
        p.repondre(t)
        p.m.s.questions.repondre(ident, None if entre == "prise" else "Déjà dit.", entre == "prise")
        assert geste(t, {"geste": "envoyer"}).json() == RIEN
        assert prepare(p.m) is None
        # Par l'outil : la raison est dite.
        ident = poser(p.m)
        p.repondre(t, question=ident, visiteur="Anna")
        p.m.s.questions.repondre(ident, None if entre == "prise" else "Déjà dit.", entre == "prise")
        with pytest.raises(ValueError, match="réglée entre-temps : rien n'est parti"):
            p.outil(t, "confirmer_envoi", Tour(GREG, "g2"))
    assert p.exp.envois == []


def test_un_complement_part_encore(p):
    ident = poser(p.m)
    p.m.s.questions.repondre(ident, "Oui.")
    with TestClient(p.app) as t:
        p.repondre(t, question=ident, visiteur="Anna", message="Samedi à 10 h.")
        assert p.exp.envois == []
        assert geste(t, {"geste": "envoyer"}).json()["etat"] == "envoye"
        t.portal.call(attendre(p.app))
    assert p.m.s.questions.lire(ident)["reponse"] == "Oui.\nSamedi à 10 h."


def test_le_plafond_des_contacts_ne_bloque_ni_ne_compte(p):
    poser(p.m)
    p.demande()
    plein = {"jour": jour(time.time(), p.m.s.fuseau), "n": ENVOIS_PAR_JOUR}
    p.m.etats.ecrire(GREG, "envois", plein)
    with TestClient(p.app) as t:
        p.repondre(t)
        assert geste(t, {"geste": "envoyer"}).json()["etat"] == "envoye"
        p.au_partenaire(t)
        assert geste(t, {"geste": "envoyer"}).json()["etat"] == "envoye"
        t.portal.call(attendre(p.app))
    assert p.m.etats.lire(GREG, "envois") == plein


def test_hors_des_24_heures_le_message_attend_sa_reponse(p):
    ident = poser(p.m, PAUL, "Paul Essai")  # il n'a pas écrit depuis 24 heures
    with TestClient(p.app) as t:
        p.repondre(t, visiteur="Paul")
        assert geste(t, {"geste": "envoyer"}).json()["etat"] == "ouverture"
        assert prepare(p.m) is None
        t.portal.call(attendre(p.app))
    assert p.recus(PAUL) == [] and p.m.s.questions.lire(ident)["reponse"]


def test_le_modele_et_la_langue_de_la_reponse(tmp_path):
    from noyau import config as configuration
    from test_lot7_4 import CONF_WA

    modeles = {"reponse_visiteur": {"nom": "r_fr", "langue": "fr"}, "reponse_visiteur_en": {"nom": "r_en", "langue": "en"}}
    m = Monde(f"sqlite:///{tmp_path}/m.db", conf=configuration.Config.model_validate(CONF_WA.model_dump(mode="json")), modeles_meta=modeles)

    async def essai():
        m.conversations()
        m.ecrit(VISITEUR, il_y_a=2 * 86400)
        poser(m, langue="en")
        await au_panneau(m.o["repondre_visiteur"], Tour(GREG, "g1"), visiteur="Anna", message="Yes, on Saturday.")
        return await m.o["confirmer_envoi"](Tour(GREG, "g2"))

    assert "part dès son prochain message" in run(essai())
    assert m.exp.envois == [("modele", VISITEUR, "r_en", ["Yes, on Saturday."])]


def test_un_visiteur_du_site_sans_identifiant(p):
    ident = poser(p.m, "api:site-abc", "")
    with TestClient(p.app) as t:
        r = p.repondre(t, question=ident, visiteur="un visiteur du site")
        envoi = p.lu(t)
        assert envoi["numero"] is None and envoi["nom"] == "un visiteur du site"
        rendu = geste(t, {"geste": "envoyer"}).json()
        assert rendu == {"etat": "ouverture", "nom": "un visiteur du site", "numero": None, "slug": None, "document": False}
    assert "api:" not in r and p.exp.envois == []
    assert p.m.etats.lire("api:site-abc", "visiteur")["messages"][0]["remis"] is False


def test_clore_ne_prepare_rien(p):
    ident = poser(p.m)
    with TestClient(p.app) as t:
        r = p.repondre(t, question=ident, visiteur="Anna", clore=True)
    assert r.startswith("Entendu : rien ne part") and prepare(p.m) is None and p.m.s.questions.lire(ident)["prise"]


# Le oui, au message suivant


def test_le_oui_au_message_suivant(p):
    poser(p.m)
    with TestClient(p.app) as t:
        p.repondre(t)
        with pytest.raises(ValueError, match="pas encore répondu"):
            p.outil(t, "confirmer_envoi", Tour(GREG, "g1"))
        assert p.exp.envois == []
        assert p.outil(t, "confirmer_envoi", Tour(GREG, "g2")).startswith("Transmis à Anna Essai, +41790000002.")
        with pytest.raises(ValueError, match="aucun envoi préparé"):
            p.outil(t, "confirmer_envoi", Tour(GREG, "g3"))
        t.portal.call(attendre(p.app))
    assert len(p.recus(VISITEUR)) == 1


# Un oui écrit avant l'aperçu : la gestion dit, dans `vu`, le dernier message que la personne avait à l'écran


@dataclass
class TourNoyau(Tour):
    metadata: dict = field(default_factory=dict)


class AgentAuxOutils(FauxAgent):
    """Chaque message est le nom d'un outil de `gestes`, appelé avec les métadonnées du tour ; sa réponse, ou son refus."""

    def __init__(self, gestes):
        super().__init__()
        self.gestes = gestes

    async def arun(self, texte, user_id=None, session_id=None, metadata=None):
        try:
            self.reponse = await self.gestes[texte](TourNoyau(user_id, "run", metadata)) if texte in self.gestes else "Bonjour."
        except ValueError as e:
            self.reponse = f"Refus : {e}."  # sans son point, le noyau la croirait coupée et la redemanderait
        return await super().arun(texte, user_id, session_id, metadata)


GESTES = {
    "envoi": (lambda p: lambda rc: p.m.o["envoyer_a_un_contact"](VISITEUR, rc, nom="Anna Essai", texte="Bonjour Anna."),
              lambda p: lambda rc: p.m.o["confirmer_envoi"](rc), lambda p: p.recus(VISITEUR)),
    "action": (lambda p: lambda rc: outils_de(p.m)["masquer_annonce"]("cologny-villa-lac", True, rc),
               lambda p: lambda rc: outils_de(p.m)["confirmer_action"]("cologny-villa-lac", rc),
               lambda p: [a for a in p.m.site.appels if a[0] == "PUT"]),
}


def outils_de(m):
    return {f.__name__: f for f in outils_annonces(m.s)}


@pytest.fixture
def parler(p):
    """`parler(t, message, **corps)` : un message du panneau, et sa réponse {reponse, quand…}. L'agent joue GESTES."""
    def poser_les_gestes(quoi):
        prepare_, confirme, fait = GESTES[quoi]
        agent = AgentAuxOutils({"Prépare": prepare_(p), "Oui": confirme(p)})
        p.app.state.conversations.agents["gestionnaire"] = agent

        def dire(t, message, **corps):
            r = ecrire(t, {"texte": message, **corps})
            assert r.status_code == 200, r.text
            return r.json()

        return dire, lambda: fait(p)

    return poser_les_gestes


@pytest.mark.parametrize("quoi", list(GESTES))
@pytest.mark.parametrize("tour", [None, "a" * 32], ids=["sans tour", "avec tour"])
def test_un_oui_ecrit_avant_l_apercu_ne_confirme_rien(parler, p, quoi, tour):
    dire, fait = parler(quoi)
    tour = {"tour": tour} if tour else {}
    with TestClient(p.app) as t:
        avant = dire(t, "Bonjour")["quand"]
        montre = dire(t, "Prépare")
        assert montre["reponse"].startswith("À confirmer"), montre
        # Écrit pendant que l'agent préparait : sous un autre tour, mais sans avoir vu l'aperçu ; ou sans aucun message à l'écran.
        for vu in (avant, 0):
            r = dire(t, "Oui", vu=vu, **tour)
            assert r["reponse"].startswith("Refus : la personne n'a pas encore répondu") and fait() == []
            tour = {"tour": "b" * 32} if tour else {}
        # L'aperçu à l'écran, son `quand` arrondi à la milliseconde comme le fait la gestion : ce oui confirme.
        r = dire(t, "Oui", vu=round(montre["quand"], 3), **({"tour": "c" * 32} if tour else {}))
        assert not r["reponse"].startswith("Refus"), r
        t.portal.call(attendre(p.app))
    assert len(fait()) == 1


def test_le_oui_a_la_milliseconde_pres(p):
    """La gestion arrondit à la milliseconde : un aperçu préparé dans la même milliseconde a été vu."""
    with TestClient(p.app) as t:
        p.outil(t, "envoyer_a_un_contact", VISITEUR, Tour(GREG, "g1"), texte="Bonjour Anna.")
        p.m.etats.ecrire(GREG, "envoi_a_confirmer", {**prepare(p.m), "quand": 1766480000.1234})
        for vu, refuse in ((1766480000.122, True), (1766480000.123, False)):
            with pytest.raises(ValueError, match="pas encore répondu" if refuse else "plus de 15 minutes"):
                p.outil(t, "confirmer_envoi", TourNoyau(GREG, "g2", {"tour": "g2", "vu": vu}))
    assert p.exp.envois == []


# Un second envoi préparé remplace le premier, et le dit


def test_un_second_envoi_remplace_le_premier_et_le_dit(p):
    poser(p.m)
    poser(p.m, PAUL, "Paul Essai")
    dit = "L'envoi préparé avant pour {} est remplacé : il n'est pas parti."
    with TestClient(p.app) as t:
        assert "remplacé" not in p.repondre(t)
        assert "remplacé" not in p.repondre(t, message="Oui, dimanche.")  # la même réponse, retouchée
        r = p.repondre(t, visiteur="Paul", message="Non.")
        assert dit.format("Anna Essai, +41790000002") in r
        assert p.lu(t)["nom"] == "Paul Essai"
        r = p.outil(t, "envoyer_a_un_contact", "+41790000020", Tour(GREG, "g2"), texte="Bonjour.")
        assert dit.format("Paul Essai, +41790000077") in r and p.lu(t)["numero"] == "+41790000020"
        r = p.repondre(t, visiteur="Paul", message="Non.")
        assert dit.format("+41790000020") in r
    assert p.exp.envois == []


# Un partenaire


def test_quelques_lignes_a_un_partenaire(p):
    ident = p.demande()
    with TestClient(p.app) as t:
        r = p.au_partenaire(t)
        assert r.startswith("À confirmer (envoi à Marc Essai, +41790000003, quelques lignes pour la référence G8LR2DW8)")
        assert p.exp.envois == [] and p.m.s.reseau.lire(ident)["propositions"][0]["choix"] is None
        envoi = p.lu(t)
        assert set(envoi) == CHAMPS and envoi["nom"] == "Marc Essai" and envoi["numero"] == MARC
        assert envoi["slug"] is None and envoi["document"] is None and envoi["titre"] == "Référence G8LR2DW8"
        assert "quelques lignes sur la référence G8LR2DW8" in envoi["texte"] and "Vue sur le lac" in envoi["texte"]
        assert geste(t, {"geste": "envoyer", "quand": envoi["quand"]}).json() == {
            "etat": "envoye", "nom": "Marc Essai", "numero": MARC, "slug": None, "document": False}
        assert geste(t, {"geste": "envoyer"}).json() == RIEN
        t.portal.call(attendre(p.app))
    assert p.recus(MARC) == [("texte", MARC, envoi["texte"])]
    x = p.m.s.reseau.lire(ident)["propositions"][0]
    assert (x["choix"], x["etat"]) == ("lignes", "livree")


@pytest.mark.parametrize("choix, version, sans_prix", [("partenaire", "anonyme", True), ("normale", "marque", False)])
def test_la_fiche_montree_est_celle_qui_part(p, monkeypatch, choix, version, sans_prix):
    composees = _fiche_composee(p.m, monkeypatch)
    ident = p.demande()
    with TestClient(p.app) as t:
        r = p.au_partenaire(t, choix)
        assert [(c[1], c[2]) for c in composees] == [(version, sans_prix)] and "confirmer_envoi" in r
        assert p.recus(MARC) == []
        envoi = p.lu(t)
        assert envoi["document"].endswith(".pdf") and envoi["texte"].endswith("la fiche de la référence G8LR2DW8.")
        assert geste(t, {"geste": "envoyer"}).json()["etat"] == "envoye"
        t.portal.call(attendre(p.app))
    # Composée une fois, à la préparation : « Envoyer » n'attend pas la composition.
    assert len(composees) == 1
    assert [e[0] for e in p.recus(MARC)] == ["texte", "document"]
    assert p.m.s.reseau.lire(ident)["propositions"][0]["choix"] == choix


def test_la_fiche_arrive_dans_la_conversation_du_panneau(tmp_path, monkeypatch):
    m = Monde(f"sqlite:///{tmp_path}/f.db")
    m.exp = m.s.exp = panneau.Aiguillage(m.exp)
    _fiche_composee(m, monkeypatch)
    m.partenaires.inscrire(MARC, "Marc Essai", GREG)
    m.s.reseau.creer(MARC, "Marc Essai", GREG, "une maison", [{"reference": "G8LR2DW8"}])

    async def essai():
        with panneau.dans_le_tour(TOUR_P, GREG, "greg@agence.ch"):
            await m.o["repondre_partenaire"]("G8LR2DW8", "partenaire", Tour(GREG, "g1"))
            return panneau.TOUR.get()["pieces"]

    pieces = run(essai())
    assert len(pieces) == 1 and pieces[0]["nom"].endswith(".pdf")


def test_une_demande_reglee_entre_temps(p):
    ident = p.demande()
    with TestClient(p.app) as t:
        p.au_partenaire(t)
        assert p.m.s.reseau.reserver(ident, 0, "rien")["ok"]
        p.m.s.reseau.terminer(ident, 0, "rien")
        assert geste(t, {"geste": "envoyer"}).json() == RIEN
        assert prepare(p.m) is None
    assert p.recus(MARC) == [] and p.m.s.reseau.lire(ident)["propositions"][0]["choix"] == "rien"


@pytest.mark.parametrize("entre", ["retire", "hors_ligne", "change"])
def test_le_partenaire_ou_le_bien_a_change(p, entre):
    ident = p.demande()
    with TestClient(p.app) as t:
        p.au_partenaire(t)
        if entre == "retire":
            p.m.partenaires.retirer(MARC)
        elif entre == "hors_ligne":
            p.m.site.biens.pop("G8LR2DW8")
        else:
            p.m.site.biens["G8LR2DW8"] = {**p.m.site.biens["G8LR2DW8"], "chambres": 6}
        assert geste(t, {"geste": "envoyer"}).json() == RIEN
        assert prepare(p.m) is None
    assert p.recus(MARC) == []
    # Le bien a changé : la demande attend toujours un choix, à préparer de nouveau.
    assert (p.m.s.reseau.lire(ident)["propositions"][0]["choix"] is None) == (entre == "change")


def test_l_annonce_change_apres_la_fiche_montree(p, monkeypatch):
    from test_lot7_4 import ANNONCES

    _fiche_composee(p.m, monkeypatch)
    ident = p.demande()
    with TestClient(p.app) as t:
        p.au_partenaire(t, "normale")
        monkeypatch.setitem(ANNONCES[0], "prix", "CHF 8’000’000")
        assert geste(t, {"geste": "envoyer"}).json() == RIEN
    assert p.recus(MARC) == [] and p.m.s.reseau.lire(ident)["propositions"][0]["choix"] is None


def test_panne_entre_le_texte_et_la_fiche_du_partenaire(p, monkeypatch):
    _fiche_composee(p.m, monkeypatch)
    ident = p.demande()
    document, pannes = p.exp.document, [RuntimeError("meta en panne")]

    async def fiche(vers, *a, **k):
        if vers == MARC and pannes:
            raise pannes.pop()
        await document(vers, *a, **k)

    p.exp.document = fiche
    with TestClient(p.app) as t:
        p.au_partenaire(t, "partenaire")
        q = p.lu(t)["quand"]
        assert geste(t, {"geste": "envoyer", "quand": q}).json()["etat"] == "echec"
        assert p.m.s.reseau.lire(ident)["propositions"][0]["choix"] is None
        # Le texte est parti : il ne repartira pas, et n'est plus annoncé comme à partir.
        assert p.lu(t)["texte"] is None and p.lu(t)["quand"] == q
        assert geste(t, {"geste": "envoyer", "quand": q}).json()["etat"] == "envoye"
        t.portal.call(attendre(p.app))
    assert [e[0] for e in p.recus(MARC)] == ["texte", "document"]


def test_rien_a_un_partenaire_ne_prepare_rien(p):
    p.demande()
    with TestClient(p.app) as t:
        assert p.au_partenaire(t, "rien").startswith("Entendu, je n'envoie rien à Marc Essai")
    assert prepare(p.m) is None and p.recus(MARC) == []


def test_une_fiche_refusee_ne_prepare_rien(p, monkeypatch):
    from packs.immobilier import fiche as fiches
    from packs.immobilier import reseau

    async def refusee(*a, **k):
        raise fiches.FicheRefusee("la fiche n'est pas envoyée", "le contrôle du PDF a échoué")

    monkeypatch.setattr(reseau, "fiche_du_site", refusee)
    ident = p.demande()
    with TestClient(p.app) as t:
        assert "n'a pas pu être préparé (le contrôle du PDF a échoué) : rien ne part" in p.au_partenaire(t, "normale")
    assert prepare(p.m) is None and p.m.s.reseau.lire(ident)["propositions"][0]["choix"] is None


def test_un_bien_hors_ligne_ne_prepare_rien(p):
    p.demande()
    p.m.site.biens.pop("G8LR2DW8")
    with TestClient(p.app) as t:
        assert "n'est plus en ligne" in p.au_partenaire(t)
    assert prepare(p.m) is None and p.recus(MARC) == []


# La règle d'un partenaire


def test_une_regle_attend_le_oui_dans_le_panneau_seulement(monde):
    monde.partenaires.inscrire(MARC, "Marc Essai", GREG)
    regle = monde.o["regle_partenaire"]
    r = run(au_panneau(regle, "Marc", "lignes", Tour(GREG, "g1")))
    assert r.startswith("À confirmer (régler les envois à un partenaire) : pour Marc Essai, la règle « toujours quelques lignes »")
    assert "note" not in r and "PDF" not in r and not monde.partenaires.lire(MARC)["regle"]
    assert run(au_panneau(monde.a["confirmer_action"], slug_de(r), Tour(GREG, "g2"))).startswith("Règle pour Marc Essai")
    assert monde.partenaires.lire(MARC)["regle"] == "lignes"
    # « demander » et « rien » n'installent aucun envoi ; sur WhatsApp, rien ne change.
    assert run(au_panneau(regle, "Marc", "demander", Tour(GREG, "g3"))).startswith("Plus de règle")
    assert run(au_panneau(regle, "Marc", "rien", Tour(GREG, "g4"))).startswith("Règle pour Marc Essai")
    assert run(regle("Marc", "normale", Tour(GREG, "g5"))).startswith("Règle pour Marc Essai")


# WhatsApp : comme avant


def test_whatsapp_inchange(monde):
    ident = poser(monde)
    monde.partenaires.inscrire(MARC, "Marc Essai", GREG)

    async def essai():
        monde.conversations()
        monde.ecrit(GREG, VISITEUR, MARC)
        monde.s.reseau.creer(MARC, "Marc Essai", GREG, "une maison", [{"reference": "G8LR2DW8"}])
        a = await monde.o["repondre_visiteur"](Tour(GREG, "g1"), question=ident, visiteur="Anna", message="Oui.")
        b = await monde.o["repondre_partenaire"]("G8LR2DW8", "lignes", Tour(GREG, "g1"))
        c = await monde.o["envoyer_a_un_contact"]("+41790000020", Tour(GREG, "g1"), texte="Bonjour.")
        d = await monde.o["envoyer_a_un_contact"]("+41790000021", Tour(GREG, "g1"), texte="Bonjour.")
        return a, b, c, d

    a, b, c, d = run(essai())
    assert a == "Transmis à Anna Essai, +41790000002. Dis-le en une phrase."
    assert b == "Envoyé à Marc Essai : quelques lignes, pour la référence G8LR2DW8."
    assert len(monde.exp.pour(VISITEUR)) == 1 and len(monde.exp.pour(MARC)) == 1
    assert d == c.replace("+41790000020", "+41790000021")  # rien de neuf dans le texte de l'outil


def test_un_tour_du_panneau_deja_ferme_ne_fait_rien_partir(monde):
    """Une tâche lancée pendant le tour et qui finit après lui ne retrouve pas l'envoi direct de WhatsApp."""
    poser(monde)

    async def essai():
        monde.conversations()
        monde.ecrit(VISITEUR)
        libre = asyncio.Event()

        async def plus_tard():
            await libre.wait()
            return await monde.o["repondre_visiteur"](Tour(GREG, "g1"), visiteur="Anna", message="Oui.")

        with panneau.dans_le_tour(TOUR_P, GREG, "greg@agence.ch"):
            tache = asyncio.create_task(plus_tard())
        libre.set()
        return await tache

    assert run(essai()).startswith("À confirmer") and monde.exp.envois == []


# Un PDF ou une page lus dans le tour


def test_un_pdf_lu_retient_les_envois_sur_whatsapp(monde):
    poser(monde)
    monde.partenaires.inscrire(MARC, "Marc Essai", GREG)

    async def essai():
        monde.conversations()
        monde.ecrit(GREG, VISITEUR, MARC)
        monde.s.reseau.creer(MARC, "Marc Essai", GREG, "une maison", [{"reference": "G8LR2DW8"}])
        rs = []
        for i, (outil, a, k) in enumerate([("repondre_visiteur", (), {"visiteur": "Anna", "message": "Oui."}),
                                           ("repondre_partenaire", ("G8LR2DW8", "lignes"), {}),
                                           ("regle_partenaire", ("Marc", "lignes"), {})]):
            tour = Tour(GREG, f"g{i}")
            marquer_source_lue(monde.s, GREG, tour)
            r = await (monde.o[outil](tour, **k) if not a else monde.o[outil](*a, tour, **k))
            assert monde.exp.pour(VISITEUR) + monde.exp.pour(MARC) == [], outil
            with pytest.raises(ValueError, match="pas encore répondu"):
                await monde.a["confirmer_action"](slug_de(r), tour)
            rs.append(r)
        # Le dernier préparé seul attend. Un PDF relu avant le oui : il attend encore.
        relu = Tour(GREG, "h1")
        marquer_source_lue(monde.s, GREG, relu)
        with pytest.raises(ValueError) as e:
            await monde.a["confirmer_action"](slug_de(rs[-1]), relu)
        await monde.a["confirmer_action"](slug_de(rs[-1]), Tour(GREG, "h2"))
        return rs, str(e.value)

    rs, refus = run(essai())
    assert all(AILLEURS in r and "sans relire de PDF ni de page avant" in r and "note" not in r for r in rs)
    assert refus == (f"{AILLEURS} : l'envoi attend toujours, rien n'est parti. Redemande son oui, et confirme au message suivant, "
                     "sans relire de PDF ni de page avant")
    assert monde.partenaires.lire(MARC)["regle"] == "lignes"


def test_une_note_et_un_pdf_lus_sont_nommes_tous_les_deux(monde):
    poser(monde)
    marquer_source_lue(monde.s, GREG, Tour(GREG, "g1"))
    marquer_notes_lues(monde.s, GREG, Tour(GREG, "g1"))
    r = run(monde.o["repondre_visiteur"](Tour(GREG, "g1"), visiteur="Anna", message="Oui."))
    assert "une note et un PDF ou une page d'un autre site ont été lus dans ce message" in r
    assert "sans relire de note, de PDF ni de page avant" in r


def test_un_pdf_lu_dans_le_tour_du_oui_retient_l_envoi_au_panneau(p):
    poser(p.m)
    with TestClient(p.app) as t:
        marquer_source_lue(p.m.s, GREG, Tour(GREG, "g1"))
        # Dans le panneau, l'envoi préparé (visible dans « À traiter »), pas l'action de confirmer_action.
        p.repondre(t)
        assert p.lu(t)["nom"] == "Anna Essai" and p.m.etats.lire(GREG, "a_confirmer") is None
        with pytest.raises(ValueError, match="pas encore répondu"):
            p.outil(t, "confirmer_envoi", Tour(GREG, "g1"))
        marquer_source_lue(p.m.s, GREG, Tour(GREG, "g2"))
        with pytest.raises(ValueError, match=AILLEURS):
            p.outil(t, "confirmer_envoi", Tour(GREG, "g2"))
        assert p.exp.envois == [] and p.lu(t) is not None
        # Le geste « Envoyer » vient du courtier : il part.
        assert geste(t, {"geste": "envoyer"}).json()["etat"] == "envoye"
        t.portal.call(attendre(p.app))


def test_un_pdf_puis_la_fiche_a_un_contact_puis_oui(monde, monkeypatch):
    """Le parcours courant, sur WhatsApp : le PDF lu et l'envoi préparé dans un message, le oui au suivant."""
    composees = _fiche_composee(monde, monkeypatch)

    async def essai():
        monde.conversations()
        monde.ecrit(GREG, PAUL)
        marquer_source_lue(monde.s, GREG, Tour(GREG, "g1"))
        pret = await monde.o["envoyer_a_un_contact"](PAUL, Tour(GREG, "g1"), nom="Paul Essai", slug="cologny-villa-lac", fiche=True)
        return pret, await monde.o["confirmer_envoi"](Tour(GREG, "g2"))

    pret, fait = run(essai())
    assert pret.startswith("À confirmer (envoi à Paul Essai") and fait.startswith("Message envoyé à Paul Essai")
    assert len(composees) == 1 and [e[0] for e in monde.exp.pour(PAUL)] == ["document"]


def test_un_pdf_lu_ne_gene_pas_ce_qui_ne_part_a_personne(monde):
    ident = poser(monde)
    marquer_source_lue(monde.s, GREG, Tour(GREG, "g1"))
    assert run(monde.o["repondre_visiteur"](Tour(GREG, "g1"), question=ident, visiteur="Anna", clore=True)).startswith("Entendu")
    # Une action préparée qui n'écrit à personne se confirme, un PDF lu ou non.
    assert run(monde.a["masquer_annonce"]("cologny-villa-lac", True, Tour(GREG, "g1"))).startswith("À confirmer")
    marquer_source_lue(monde.s, GREG, Tour(GREG, "g2"))
    try:
        run(monde.a["confirmer_action"]("cologny-villa-lac", Tour(GREG, "g2")))
    except ValueError as e:
        assert "PDF" not in str(e)
    assert monde.etats.lire(GREG, "a_confirmer") is None  # prise, donc pas retenue


def test_la_liste_touchee_sur_whatsapp_part_toujours(monde):
    """Le choix touché par le courtier est son geste : un PDF lu avant ne le retient pas."""
    monde.partenaires.inscrire(MARC, "Marc Essai", GREG)
    run(_partenaire_cherche(monde, reference="G8LR2DW8"))
    ids = monde.exp.pour(GREG, "liste")[-1][3]
    marquer_source_lue(monde.s, GREG, Tour(GREG, "g1"))
    avant = len(monde.exp.pour(MARC))
    assert run(monde.relations.reseau.choisir(GREG, "gestionnaire", next(i for i in ids if i.endswith(":lignes")))).startswith("Envoyé à Marc Essai")
    assert len(monde.exp.pour(MARC)) == avant + 1
