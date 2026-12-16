"""Le vocal de Greg du 22.11.2026 : effacer, archiver, retirer ou remplacer une plaquette, le verrou des fiches d'un site et
le mot de passe propre d'un bien, les photos de deux annonces créées à la suite, et une demande transmise à Julien."""

import asyncio
import json
import re

import httpx
import pytest

from noyau import stockage
from noyau.roles import Personnes, lire_gestionnaires
from packs.immobilier.annonces import Services, contexte_annonces, outils
from packs.immobilier.gestion import Gestion
from test_lot7_2 import CONF, GREG, FausseRedactrice, FauxExp, FauxSite, Tour, run

JULIEN = "+41790000009"


class Site(FauxSite):
    """La fausse gestion, avec les routes du 22.11.2026."""

    def __init__(self):
        super().__init__()
        self.annonces["cologny-villa-lac"]["documents"] = [["p1.pdf", "Plaquette"], ["p2.pdf", "Plans"]]
        self.verrous = {}
        self.cles = {}

    def __call__(self, r: httpx.Request) -> httpx.Response:
        chemin = r.url.path.removeprefix("/api/gestion")
        corps = json.loads(r.content) if r.content and r.headers.get("content-type", "").startswith("application/json") else None
        m = re.fullmatch(r"/annonces/([a-z0-9-]+)/(documents|visibilite|cle|acces)", chemin)
        a = self.annonces.get(m.group(1)) if m else None
        if m and a is not None and m.group(2) == "documents" and r.method == "DELETE":
            self.appels.append((r.method, chemin, corps))
            a["documents"].pop(corps["numero"] - 1)
            return httpx.Response(200, json={"annonce": a})
        if m and a is not None and m.group(2) == "visibilite" and corps and "archivee" in corps:
            self.appels.append((r.method, chemin, corps))
            a["archivee"] = corps["archivee"]
            return httpx.Response(200, json={"annonce": a, "archivee": corps["archivee"]})
        if m and a is not None and m.group(2) == "cle":
            self.cles[m.group(1)] = corps["motDePasse"]
            return httpx.Response(200, json={"ok": True, "motDePasse": corps["motDePasse"]})
        if m and a is not None and m.group(2) == "acces" and r.method == "GET" and not self.acces.get(m.group(1)):
            actif = self.verrous.get("geneve", False)
            return httpx.Response(200, json={"prive": False, "motDePasse": None,
                                             "verrou": {"actif": actif, "motDePasse": self.cles.get(m.group(1)) if actif else None}})
        v = re.fullmatch(r"/acces/verrou/([a-z]+)", chemin)
        if v and r.method == "PUT":
            self.verrous[v.group(1)] = corps["actif"]
            if corps["actif"]:
                self.cles.setdefault("cologny-villa-lac", "Leman-Rive-1234")
            return httpx.Response(200, json={"ok": True, "site": v.group(1), "actif": corps["actif"], "biens": 1})
        return super().__call__(r)


class FaussesConversations:
    """Ce que transmettre_demande demande aux conversations : les contacts (nom WhatsApp) et l'envoi de soi-même."""

    def __init__(self, contacts, etat="libre"):
        self.contacts = contacts
        self.envois = []
        self.etat = etat

    async def envoyer_de_soi_meme(self, personne, messages, usage, variables=None, langue="", garder=True):
        self.envois.append((personne, messages, usage))
        self.variables = variables
        return self.etat


@pytest.fixture
def monde(tmp_path):
    url = f"sqlite:///{tmp_path}/fsp.db"
    site, exp = Site(), FauxExp()
    personnes = Personnes(CONF, lire_gestionnaires(json.dumps({GREG: "greg@agence.ch", JULIEN: "julien@agence.ch"})))
    medias, etats = stockage.Medias(url), stockage.Etats(url)
    contacts = stockage.Contacts(url)
    services = Services(Gestion(CONF.gestion, "cle-gestion", transport=httpx.MockTransport(site)), personnes, medias, etats, exp,
                        FausseRedactrice(), CONF.gestion.noms_interdits, "1234567")
    services.conversations = FaussesConversations(contacts)
    return {f.__name__: f for f in outils(services)}, site, exp, services, contacts


def test_retirer_puis_remplacer_une_plaquette(monde):
    o, site, *_ = monde
    assert "1. Plaquette, 2. Plans" in run(o["voir_annonce"]("cologny-villa-lac", Tour(GREG, "t1")))
    with pytest.raises(ValueError, match="pas de document 3"):
        run(o["retirer_document"]("cologny-villa-lac", 3, Tour(GREG, "t1")))
    r = run(o["retirer_document"]("cologny-villa-lac", 1, Tour(GREG, "t1")))
    assert r.startswith("À confirmer (retirer un document) : « Plaquette »")
    assert ("DELETE", "/annonces/cologny-villa-lac/documents", {"numero": 1}) not in site.appels
    fait = run(o["confirmer_action"]("cologny-villa-lac", Tour(GREG, "t2")))
    assert "Plaquette" in fait and "il en reste 1" in fait
    assert ("DELETE", "/annonces/cologny-villa-lac/documents", {"numero": 1}) in site.appels
    assert site.annonces["cologny-villa-lac"]["documents"] == [["p2.pdf", "Plans"]]


def test_archiver_et_supprimer(monde):
    o, site, *_ = monde
    assert run(o["archiver_annonce"]("cologny-villa-lac", True, Tour(GREG, "t1"))).startswith("À confirmer (archiver)")
    assert "archivée" in run(o["confirmer_action"]("cologny-villa-lac", Tour(GREG, "t2")))
    assert ("PUT", "/annonces/cologny-villa-lac/visibilite", {"archivee": True}) in site.appels
    assert "Archivée : oui" in run(o["voir_annonce"]("cologny-villa-lac", Tour(GREG, "t3")))
    assert "déjà archivée" in run(o["archiver_annonce"]("cologny-villa-lac", True, Tour(GREG, "t3")))
    # Effacer l'annonce elle-même, sur sa demande : toujours après un oui
    run(o["supprimer_annonce"]("cologny-villa-lac", Tour(GREG, "t4")))
    assert "supprimée" in run(o["confirmer_action"]("cologny-villa-lac", Tour(GREG, "t5")))
    assert "cologny-villa-lac" not in site.annonces


def test_le_verrou_d_un_site_et_le_mot_de_passe_d_un_bien(monde):
    o, site, exp, *_ = monde
    assert "son lien suffit" in run(o["envoyer_mot_de_passe"]("cologny-villa-lac", Tour(GREG, "t0")))
    with pytest.raises(ValueError, match="site"):
        run(o["verrou_site"]("lausanne", True, Tour(GREG, "t1")))
    r = run(o["verrou_site"]("geneve", True, Tour(GREG, "t1")))
    assert r.startswith("À confirmer (verrouiller les fiches de geneve) : fspgeneva.com") and site.verrous == {}
    fait = run(o["confirmer_action"]("geneve", Tour(GREG, "t2")))
    assert site.verrous == {"geneve": True} and "verrouillées" in fait
    # Le mot de passe du bien part seul, jamais par le modèle
    dit = run(o["envoyer_mot_de_passe"]("cologny-villa-lac", Tour(GREG, "t3")))
    assert exp.envois[-1] == ("texte", GREG, "Leman-Rive-1234") and "Leman-Rive-1234" not in dit
    # Le changer : PUT …/cle, et le nouveau envoyé
    assert "sous le verrou de son site" in run(o["acces_annonce"]("cologny-villa-lac", "changer", Tour(GREG, "t4")))
    fait = run(o["confirmer_action"]("cologny-villa-lac", Tour(GREG, "t5")))
    nouveau = site.cles["cologny-villa-lac"]
    assert nouveau != "Leman-Rive-1234" and exp.envois[-1] == ("texte", GREG, nouveau) and nouveau not in fait
    # Libérer
    run(o["verrou_site"]("geneve", False, Tour(GREG, "t6")))
    assert "sans mot de passe" in run(o["confirmer_action"]("geneve", Tour(GREG, "t7"))) and site.verrous == {"geneve": False}


def test_deux_annonces_en_cours_les_photos_a_celle_qu_on_nomme(monde):
    o, site, exp, services, _ = monde
    services.etats.ecrire(GREG, "annonces_recentes", [
        {"slug": "champel-nouvelle", "titre": "Appartement familial à Champel", "localite": "Champel", "quand": __import__("time").time()},
        {"slug": "champel-nouvelle-2", "titre": "Attique avec terrasse à Champel", "localite": "Champel", "quand": __import__("time").time()},
    ])
    c = run(contexte_annonces(services, GREG))
    assert "champel-nouvelle (« Appartement familial à Champel », Champel) ; champel-nouvelle-2" in c
    assert "demande à laquelle avant de les ranger" in c and "Dernière annonce créée" not in c
    # La réponse d'ajouter_photos nomme l'annonce, pour que Greg voie où elles vont
    n = services.medias.noter(GREG, "image", "IMG1", "image/jpeg", "")
    assert "« Villa contemporaine avec vue sur le lac », Cologny" in run(o["ajouter_photos"]("cologny-villa-lac", [n], Tour(GREG, "t1")))


def test_une_demande_transmise_a_julien(monde):
    o, _, _, services, contacts = monde
    contacts.noter(JULIEN, 100.0, "Julien A.")
    contacts.noter(GREG, 100.0, "Greg")
    assert "Demande transmise à Julien" in run(o["transmettre_demande"]("Ajouter un champ « vue » aux annonces", Tour(GREG, "t1")))
    (vers, messages, usage), = services.conversations.envois
    assert vers == JULIEN and usage == "demande" and "Ajouter un champ « vue » aux annonces" in messages[0]["texte"]
    assert len(services.conversations.variables) == 3 and services.conversations.variables[2] == f"{GREG} par WhatsApp"
    # Hors des 24 heures : gardée, et dite comme telle
    services.conversations.etat = "attente"
    assert "prochain message" in run(o["transmettre_demande"]("Autre chose", Tour(GREG, "t2")))
    # Numéro introuvable : rien ne part, et Alix ne promet rien
    contacts.noter(JULIEN, 200.0, "J.")
    services.conversations.envois.clear()
    r = run(o["transmettre_demande"]("Encore", Tour(GREG, "t3")))
    assert "rien n'est parti" in r and services.conversations.envois == []


def test_sans_relais_pas_d_outil_de_transmission(monde):
    _, _, _, services, _ = monde
    services.gestion.reglage = services.gestion.reglage.model_copy(update={"relais": None})
    assert "transmettre_demande" not in {f.__name__ for f in outils(services)}
    assert "transmettre_demande" in {f.__name__ for f in outils(Services(**{**services.__dict__,
                                                                             "gestion": Gestion(CONF.gestion, "c")}))}
    assert CONF.gestion.relais == "Julien"


def test_une_note_lue_dans_le_message_retient_la_demande_jusqu_au_oui(monde):
    """La barrière des notes (annonces.retenir_envoi) : une note lue dans ce tour, la demande attend le oui au message suivant."""
    from packs.immobilier.annonces import marquer_notes_lues

    o, _, _, services, contacts = monde
    contacts.noter(JULIEN, 100.0, "Julien A.")
    contacts.noter(GREG, 100.0, "Greg")
    marquer_notes_lues(services, GREG, Tour(GREG, "t1"))
    r = run(o["transmettre_demande"]("Ajouter un champ « vue »", Tour(GREG, "t1")))
    assert r.startswith("À confirmer (transmettre une demande) : à Julien, la demande « Ajouter un champ « vue » »")
    assert "confirmer_action (slug « envoi-relais »)" in r and services.conversations.envois == []
    with pytest.raises(ValueError, match="pas encore répondu"):
        run(o["confirmer_action"]("envoi-relais", Tour(GREG, "t1")))
    assert "Demande transmise à Julien" in run(o["confirmer_action"]("envoi-relais", Tour(GREG, "t2")))
    (vers, messages, _), = services.conversations.envois
    assert vers == JULIEN and "Ajouter un champ « vue »" in messages[0]["texte"]
    # Sans note lue dans le tour, elle part tout de suite, comme avant
    assert "Demande transmise à Julien" in run(o["transmettre_demande"]("Autre chose", Tour(GREG, "t3")))
