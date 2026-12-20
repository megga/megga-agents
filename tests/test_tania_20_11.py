"""La conversation d'une visiteuse du 20.11.2026 (une maison à Genève, budget 3 millions, avec travaux), relue après le vocal
de Greg du 22.11 : l'accueil reposait sa question, quatre maisons de 11 à 48 millions arrivaient sans le dire, des communes
plus chères passaient pour un élargissement, la réponse partait deux fois après un vocal, les travaux restaient « je ne sais
pas », et rien n'était proposé pour la suite."""

import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

import test_lot7_4 as l74
from noyau import accueil
from noyau.voix import a_copier
from packs.immobilier import visiteurs
from test_app import attendre
from test_lot2 import Agent, Exp, FausseVoie, conf, entrant, tourner
from noyau.tour import Conversations
from test_lot7_4 import CONF, VISITEUR, Monde, Tour, message, poster, run, serveur

REF = r"\b(?=[0-9A-Z]*\d)(?=[0-9A-Z]*[A-Z])[0-9A-Z]{4}-[0-9A-Z]{4}\b"


@pytest.fixture
def monde(tmp_path, monkeypatch):
    # Les vraies annonces du résumé portent leur montant et leur devise (chiffresPrix de la gestion)
    annonces = [dict(a) for a in l74.ANNONCES]
    annonces[0].update(montant=9_500_000, devise="CHF", description=["Belle villa à rénover, grand terrain."])
    annonces[1].update(montant=4_200_000, devise="EUR", description=["Villa refaite à neuf."])
    monkeypatch.setattr(l74, "ANNONCES", annonces)
    m = Monde(f"sqlite:///{tmp_path}/fsp.db")
    recherches = []

    def site(r: httpx.Request) -> httpx.Response:
        if r.url.path == "/api/gestion/clients/recherches" and r.method == "POST":
            recherches.append(json.loads(r.content))
            return httpx.Response(200, json={"recherche": {"id": "r9", "client": recherches[-1]["client"], "biens": []}})
        reponse = m.site(r)
        budget = int(r.url.params.get("budget") or 0)
        if r.url.path == "/api/gestion/vitrine" and budget:
            # Avec un budget, la gestion ne compte que les biens de 70 à 110 % du budget, dans sa devise, et ceux sans prix
            # (vitrine.mjs, ecartBien) : le total le dit, même si ce faux site rend encore les biens au-dessus.
            prix = {a["reference"]: (a.get("montant"), a.get("devise") or "CHF") for a in annonces}
            devise = r.url.params.get("devise") or "CHF"

            def ecart(ref):
                montant, sa_devise = prix.get(ref, (None, "CHF"))
                return montant is None or (sa_devise == devise and budget * 0.7 <= montant <= budget * 1.1)

            corps = reponse.json()
            corps["total"] = sum(1 for b in corps["biens"] if ecart(b["reference"]))
            return httpx.Response(200, json=corps)
        return reponse

    m.s.gestion._transport = httpx.MockTransport(site)
    m.recherches = recherches
    return m


def test_l_accueil_se_reduit_quand_la_demande_est_deja_la(tmp_path):
    fr = CONF.les_roles()["visiteur"].accueil["fr"]
    assert accueil.presentation(accueil.texte_accueil({"fr": fr}, "fr", "Tania")) == "Bonjour Tania, je suis Alix, l'assistante de Greg."
    app, agents, exp = serveur(tmp_path)
    with TestClient(app) as t:
        poster(t, message(VISITEUR, "Bonjour, je cherche une maison à Genève avec un budget de 3 millions", "w1"))
        t.portal.call(attendre(app))
    envois = [e[2] for e in exp.envois]
    assert envois[0] == "Bonjour Anna, je suis Alix, l'assistante de Greg." and "acheter, louer ou vendre" not in " ".join(envois)
    assert agents["visiteur"].appels[0][0].endswith(accueil.APRES_ACCUEIL)
    # Une simple salutation garde l'accueil entier
    (tmp_path / "b").mkdir()
    app, agents, exp = serveur(tmp_path / "b")
    with TestClient(app) as t:
        poster(t, message(VISITEUR, "Bonjour !", "w1"))
        t.portal.call(attendre(app))
    assert "acheter, louer ou vendre" in exp.envois[0][2]


def test_le_budget_reste_et_se_dit(monde):
    f = monde.accueil["chercher_biens"]
    r = run(f(Tour(VISITEUR, "v1"), type="maison", budget=3_000_000))
    assert r.startswith("Aucun bien à son budget en ce moment : tous ceux-ci sont nettement au-dessus. Dis-le d'abord")
    assert r.count("| nettement au-dessus de son budget") == 2  # les deux biens
    # Le prix d'un bien d'un site sous mot de passe se dit (18.12.2026) ; jamais son adresse
    assert "| CHF 9’500’000" in r and "Chemin du Lac" not in r
    # « Dis-moi ce que t'as en stock » : sans budget redit, le sien juge encore chaque bien
    assert run(f(Tour(VISITEUR, "v2"), type="maison")).startswith("Aucun bien à son budget")
    # À son budget : rien n'est marqué
    r = run(f(Tour(VISITEUR, "v3"), type="maison", budget=10_000_000))
    # La vitrine ne compte que la villa de Cologny : celle de Marbella est en euros, hors d'un budget en francs (ecartBien)
    assert "nettement au-dessus" not in r and r.startswith("1 bien(s)")


def test_pas_de_communes_plus_cheres_pour_elargir():
    c = visiteurs.CONSIGNES_ACCUEIL
    assert "jamais proposer des communes plus chères que celle qu'elle demande" in c
    assert "passe-le à chaque recherche, même quand elle demande « tout ce que tu as »" in c


def test_une_seule_reponse_apres_un_vocal():
    reponse = ("Voici ce que j'ai sur la rive gauche.\n\n*G8LR-2DW8*\nMaison individuelle, Cologny\n\n"
               "*58WZ-6NB8*\nVilla, Vandœuvres\n\nVoulez-vous que je vous mette en relation avec Greg ?")
    assert a_copier(reponse, REF) == "*G8LR-2DW8*\nMaison individuelle, Cologny\n\n*58WZ-6NB8*\nVilla, Vandœuvres"
    assert a_copier("Voici le lien\n\nhttps://", REF) == "Voici le lien\n\nhttps://"  # rien d'isolable : tout
    base = conf()
    c = Conversations(conf(oral={**base.oral.model_dump(), "references": REF}), Agent(reponse), Exp(),
                      FausseVoie(transcription="Qu'est-ce que tu as en stock ?"), attente=0.01, seuil_regard=30)
    asyncio.run(tourner(c, entrant("w1", "", vocal="m1")))
    envois = [e for e in c.exp.journal if e[0] != "lu"]
    assert [e[0] for e in envois] == ["vocal", "texte"]
    ecrit = envois[1][1]
    assert "G8LR-2DW8" in ecrit and "rive gauche" not in ecrit and "mette en relation" not in ecrit
    # Sans rien à copier, le vocal seul
    c = Conversations(conf(), Agent("Je regarde et je reviens vers vous."), Exp(), FausseVoie(transcription="Tu as quoi ?"),
                      attente=0.01, seuil_regard=30)
    asyncio.run(tourner(c, entrant("w1", "", vocal="m1")))
    assert [e[0] for e in c.exp.journal if e[0] != "lu"] == ["vocal"]


def test_les_travaux_se_lisent_dans_la_description(monde):
    r = run(monde.accueil["chercher_biens"](Tour(VISITEUR, "v1"), type="maison", budget=10_000_000))
    cologny = next(l for l in r.splitlines() if l.startswith("G8LR-2DW8"))
    marbella = next(l for l in r.splitlines() if l.startswith("MBOL-1E00"))
    assert "travaux à prévoir (d'après sa description)" in cologny and "travaux" not in marbella
    assert "ne dis pas « je ne sais pas »" in visiteurs.CONSIGNES_ACCUEIL


def test_la_suite_proposee_et_la_recherche_notee(monde):
    a = monde.accueil
    vide = run(a["chercher_biens"](Tour(VISITEUR, "v0"), reference="ZZZZ9999"))
    assert "noter sa recherche pour que le courtier la prévienne" in vide

    async def essai():
        monde.conversations()
        monde.ecrit(l74.GREG, VISITEUR)
        await a["chercher_biens"](Tour(VISITEUR, "v1"), type="maison", communes=["Genève"], budget=3_000_000, transaction="vente")
        return await a["transmettre_contact"](True, "acheteur", "Tania Rossi", "Maison à Genève, budget CHF 3 M, avec travaux.",
                                              Tour(VISITEUR, "v2"))

    r = run(essai())
    assert "Sa recherche est notée" in r
    (corps,) = monde.recherches
    assert corps["client"] == {"nom": "Tania Rossi", "telephone": VISITEUR}
    assert corps["criteres"]["budgetMax"] == 3_000_000 and corps["criteres"]["types"] == ["maison"]
    assert corps["notes"] == "Maison à Genève, budget CHF 3 M, avec travaux."
    # La gestion range ces mots comme une note écrite d'après un visiteur, jamais comme une note du courtier
    assert corps["notes_de"] == "visiteur"
    # Une seule fois
    run(a["transmettre_contact"](True, "acheteur", "Tania Rossi", "Et un garage.", Tour(VISITEUR, "v3")))
    assert len(monde.recherches) == 1
