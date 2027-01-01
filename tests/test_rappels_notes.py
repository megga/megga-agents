"""Les rappels des notes de Greg jusqu'à WhatsApp (étape 4 de l'espace Notes, 14.12.2026) : la relecture et l'échéance,
le signal, la réservation (acceptée, périmée, disputée par deux conteneurs), le texte libre dans les 24 heures, le modèle
« rappel » au-delà, le repli quand Meta le refuse, l'échec d'envoi, une réservation restée sans état, les trois réponses
de Greg, les outils et le fuseau, et qui reçoit les rappels. Contre la fausse gestion de test_notes_alix, qui suit
gestion/notes.mjs et le contrat de l'étape 4."""

import asyncio
import datetime as dt
import json
import time
from zoneinfo import ZoneInfo

import httpx
import pytest
from test_app import FauxAgent
from test_lot7_4 import CONF_WA, FauxExp
from test_notes_alix import GREG, N1, N2, FausseGestion, contexte

from noyau import config as configuration
from noyau import stockage
from noyau.roles import Personnes, lire_gestionnaires
from noyau.tour import Conversations
from noyau.typographie import nettoyer
from packs.immobilier import notes as notes_mod
from packs.immobilier.annonces import Services
from packs.immobilier.gestion import Gestion
from packs.immobilier.rappels_notes import CLE, RappelsNotes, quoi
from packs.immobilier.relations import Relations

JULIEN = "+41790000009"
CONF = configuration.Config.model_validate({**CONF_WA.model_dump(mode="json"), "modeles_meta": {
    "rappel": {"nom": "fsp_agent_greg_rappel"}, "message": {"nom": "fsp_agent_attente"}}})
LIBRE = nettoyer("Rappel, comme tu me l'avais demandé : Le notaire veut l'acte avant le 20.")
VARIABLE = nettoyer("Le notaire veut l'acte avant le 20")


def run(coro):
    return asyncio.run(coro)


def utc(t: float) -> str:
    return dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")


def iso(t: float) -> str:
    return dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


class Exp(FauxExp):
    """L'expéditeur : un modèle Meta refusé, ou un texte qui ne part pas, sur demande."""

    def __init__(self):
        super().__init__()
        self.refuses, self.panne = set(), False

    async def texte(self, vers, texte):
        if self.panne:
            raise RuntimeError("Meta 500")
        await super().texte(vers, texte)

    async def modele(self, vers, nom, langue, variables):
        if nom in self.refuses:
            raise RuntimeError("Meta 400 modèle suspendu")
        await super().modele(vers, nom, langue, variables)


class Monde:
    """Un conteneur : ses services, ses conversations (fenêtre, messages gardés, états dans sa base) et ses rappels de
    notes. Deux mondes sur la même gestion et la même base sont deux conteneurs qui se chevauchent."""

    def __init__(self, url, gestion=None, gestionnaires=None, exp=None):
        self.gestion, self.exp = gestion or FausseGestion(), exp or Exp()
        personnes = Personnes(CONF, lire_gestionnaires(json.dumps(gestionnaires or {GREG: "greg@agence.ch"})))
        self.etats = stockage.Etats(url)
        self.s = Services(Gestion(CONF.gestion, "cle-gestion", transport=httpx.MockTransport(self.gestion)), personnes,
                          stockage.Medias(url), self.etats, self.exp, fuseau="Europe/Zurich")
        self.contacts, self.differes = stockage.Contacts(url), stockage.Differes(url)
        self.c = Conversations(CONF, FauxAgent(), self.exp, contacts=self.contacts, differes=self.differes, etats=self.etats)
        self.s.conversations = self.c
        self.r = RappelsNotes(self.s)
        self.s.rappels_notes = self.r
        self.o = {f.__name__: f for f in notes_mod.outils(self.s)}

    def fenetre(self, ouverte=True):
        if ouverte:
            self.contacts.noter(GREG, time.time() - 60)

    def rappel(self, note=N1, avance=-60, **autres):
        """Un rappel posé dans la gestion, `avance` secondes après maintenant (venu s'il est négatif)."""
        le = utc(time.time() + avance)
        self.gestion.regler(note, le, **autres)
        return le

    def lus(self, chemin="/notes"):
        return [a for a in self.gestion.appels if a[0] == "GET" and a[1] == chemin]

    def puts(self, note=N1):
        return [a[2] for a in self.gestion.appels if a[0] == "PUT" and a[1] == f"/notes/{note}/rappel"]


@pytest.fixture
def monde(tmp_path):
    return Monde(f"sqlite:///{tmp_path}/r.db")


# La relecture et l'échéance


def test_un_conteneur_neuf_relit_tout_et_rend_l_heure_du_prochain_rappel(monde):
    le = monde.rappel(avance=600)
    monde.rappel(N2, avance=300)
    monde.gestion.notes[N2]["supprimee_le"] = "2026-12-14T11:00:00.000Z"  # à la corbeille : ne compte pas
    t = time.time()
    prochain = run(monde.r.echeance(t))
    assert [a[3] for a in monde.lus()] == [{"depuis": "0"}]  # sans signal, dès le premier passage
    assert prochain == pytest.approx(dt.datetime.fromisoformat(le.replace("Z", "+00:00")).timestamp())
    assert monde.exp.envois == []


def test_sans_signal_pas_de_relecture_avant_15_minutes_puis_depuis_la_rev(monde):
    t = time.time()
    assert run(monde.r.echeance(t)) is None  # aucun rappel : la veille de la porte (4 minutes) ramène ici
    rev = monde.gestion.seq
    monde.rappel(avance=7200)  # posé sans signal (perdu)
    run(monde.r.echeance(t + 600))
    assert len(monde.lus()) == 1
    run(monde.r.echeance(t + 901))
    assert monde.lus()[-1][3] == {"depuis": str(rev)} and N1 in monde.r._notes["greg@agence.ch"]


def test_un_signal_fait_relire_au_passage_suivant(monde):
    t = time.time()
    run(monde.r.echeance(t))
    le = monde.rappel(avance=600)
    monde.r.signaler()  # ce que fait la route /site/notes du noyau : rien d'autre, sans réseau
    assert len(monde.lus()) == 1
    prochain = run(monde.r.echeance(t + 5))
    assert len(monde.lus()) == 2 and prochain == pytest.approx(dt.datetime.fromisoformat(le.replace("Z", "+00:00")).timestamp())


def test_une_note_effacee_pour_de_bon_fait_tout_relire(monde):
    monde.rappel(N2, avance=3600)
    t = time.time()
    run(monde.r.echeance(t))
    monde.gestion.effacer(N2)  # la purge : la rev avance, aucune note ne revient
    monde.r.signaler()
    assert run(monde.r.echeance(t + 5)) is None  # son rappel est oublié
    assert [a[3]["depuis"] for a in monde.lus()][-1] == "0"


def test_un_groupe_change_seul_ne_fait_pas_tout_relire(monde):
    monde.gestion.grouper("Affaires", [N1, N2], gid="g0000000000b1")
    t = time.time()
    run(monde.r.echeance(t))
    # Renommé ou plié dans la gestion : la séquence avance avec la seule ligne du groupe, aucune note ne revient.
    monde.gestion.seq += 1
    monde.gestion.groupes["g0000000000b1"].update(nom="Affaires 2027", rev=monde.gestion.seq)
    monde.r.signaler()
    run(monde.r.echeance(t + 5))
    assert [a[3]["depuis"] for a in monde.lus()] == ["0", str(monde.gestion.seq - 1)]
    assert monde.r._rev["greg@agence.ch"] == monde.gestion.seq
    # Défait avec sa dernière note sortie : la note et le groupe reviennent à la même rev, rien ne se relit non plus.
    monde.gestion.notes[N1]["groupe"] = monde.gestion.notes[N2]["groupe"] = None
    monde.gestion.avancer(N1)
    monde.gestion.notes[N2]["rev"] = monde.gestion.seq
    monde.gestion.vider({"g0000000000b1"})
    monde.r.signaler()
    run(monde.r.echeance(t + 10))
    assert "0" not in [a[3]["depuis"] for a in monde.lus()][1:]


def test_la_gestion_en_panne_ou_sans_notes_ne_bloque_rien(monde):
    monde.gestion.force[("GET", "/notes")] = (0, "")
    monde.rappel()
    monde.r.signaler()
    t = time.time()
    assert run(monde.r.echeance(t)) is None and monde.r._signal  # le signal tient jusqu'à une relecture réussie
    monde.gestion.force[("GET", "/notes")] = (404, "Introuvable.")  # une gestion sans notes : relue dans 15 minutes
    assert run(monde.r.echeance(t + 1)) is None
    run(monde.r.echeance(t + 60))
    assert len(monde.lus()) == 2 and monde.exp.envois == []


# L'envoi


def test_dans_les_24_heures_le_rappel_part_en_texte_libre_puis_l_etat(monde):
    monde.fenetre()
    le = monde.rappel()
    run(monde.r.echeance(time.time()))
    assert monde.exp.envois == [("texte", GREG, LIBRE)]
    assert monde.puts() == [{"reserver": True, "si": le}, {"etat": "envoye", "si": le}]
    assert monde.gestion.notes[N1]["rappel"]["etat"] == "envoye" and monde.gestion.notes[N1]["rappel"]["fait_le"]
    # Il ne repart pas au passage suivant, et le Contexte le donne avec sa note.
    run(monde.r.echeance(time.time() + 1))
    assert len(monde.exp.envois) == 1
    assert f"note {N1} : « Le notaire veut l'acte avant le 20 »" in run(monde.r.contexte(GREG))


def test_hors_des_24_heures_le_modele_rappel_porte_le_texte_de_la_note(monde):
    monde.rappel()
    run(monde.r.echeance(time.time()))
    assert monde.exp.envois == [("modele", GREG, "fsp_agent_greg_rappel", [VARIABLE])]
    assert monde.gestion.notes[N1]["rappel"]["etat"] == "envoye"


def test_la_variable_du_modele_tient_sur_une_ligne_et_reste_courte():
    long = {"texte_lu": "Appeler @[bien:villa]le notaire.\n\nIl veut " + "l'acte signé " * 30}
    v = quoi(long)
    assert "\n" not in v and len(v) <= 160 and v.endswith("…") and "@[" not in v
    assert quoi({"texte_lu": "Relancer Marie.  "}) == "Relancer Marie"


def test_un_rappel_change_dans_la_gestion_entre_la_relecture_et_l_heure_ne_part_pas(monde):
    monde.fenetre()
    le = monde.rappel(avance=120)
    t = time.time()
    run(monde.r.echeance(t))
    monde.gestion.regler(N1, utc(t + 86400))  # Greg le déplace à demain, sans signal reçu
    run(monde.r.echeance(t + 200))
    assert monde.exp.envois == [] and {"reserver": True, "si": le} not in monde.puts()


def test_une_reservation_refusee_rien_ne_part(monde):
    monde.fenetre()
    monde.rappel()
    monde.gestion.force[("PUT", f"/notes/{N1}/rappel")] = (409, "Ce rappel a changé.")
    run(monde.r.echeance(time.time()))
    assert monde.exp.envois == []


def test_deux_conteneurs_qui_se_chevauchent_n_envoient_qu_une_fois(tmp_path):
    gestion = FausseGestion()
    exp = Exp()
    a = Monde(f"sqlite:///{tmp_path}/a.db", gestion, exp=exp)
    b = Monde(f"sqlite:///{tmp_path}/b.db", gestion, exp=exp)
    a.fenetre()
    b.fenetre()
    a.rappel()

    async def ensemble():
        await asyncio.gather(a.r.echeance(time.time()), b.r.echeance(time.time()))

    run(ensemble())
    assert exp.envois == [("texte", GREG, LIBRE)] and gestion.notes[N1]["rappel"]["etat"] == "envoye"


def test_une_panne_d_envoi_rend_la_reservation_et_retente_dans_5_minutes(monde):
    monde.fenetre()
    le = monde.rappel()
    monde.exp.panne = True
    t = time.time()
    assert run(monde.r.echeance(t)) == pytest.approx(t + 300)
    assert monde.puts() == [{"reserver": True, "si": le}, {"quand": le, "si": le}]
    assert monde.gestion.notes[N1]["rappel"] == {"le": le, "fait_le": None, "etat": "programme"}
    monde.exp.panne = False
    monde.r.signaler()  # la gestion signale la réservation rendue : relu, mais pas renvoyé avant 5 minutes
    run(monde.r.echeance(t + 60))
    assert monde.exp.envois == [] and len(monde.puts()) == 2
    run(monde.r.echeance(t + 301))
    assert monde.exp.envois == [("texte", GREG, LIBRE)] and monde.gestion.notes[N1]["rappel"]["etat"] == "envoye"


def test_un_jour_d_echecs_d_envoi_le_rappel_passe_en_echec(monde):
    monde.fenetre()
    le = monde.rappel()
    monde.exp.panne = True
    t = time.time()
    run(monde.r.echeance(t))
    run(monde.r.echeance(t + 86_400))
    assert monde.puts()[-2:] == [{"reserver": True, "si": le}, {"etat": "en_echec", "si": le}]
    monde.exp.panne = False
    run(monde.r.echeance(t + 86_401 + 300))
    assert monde.exp.envois == [] and monde.gestion.notes[N1]["rappel"]["etat"] == "en_echec"


def test_une_reservation_qui_ne_se_rend_pas_passe_en_echec_apres_10_minutes(monde):
    monde.fenetre()
    le = monde.rappel()
    monde.exp.panne = True
    monde.gestion.muette = lambda methode, chemin, corps: methode == "PUT" and "quand" in (corps or {})
    t = time.time()
    run(monde.r.echeance(t))
    assert monde.gestion.notes[N1]["rappel"]["fait_le"]  # réservé, sans état
    monde.gestion.muette, monde.exp.panne = None, False
    run(monde.r.echeance(t + 301))  # relue : la réservation restée sans état n'est pas renvoyée
    run(monde.r.echeance(t + 601))
    assert monde.exp.envois == [] and monde.puts()[-1] == {"etat": "en_echec", "si": le}


def test_une_panne_en_gardant_ou_en_retenant_n_arrete_pas_le_passage(monde):
    def panne(*a, **k):
        raise RuntimeError("base")

    monde.exp.refuses.add("fsp_agent_greg_rappel")
    le = monde.rappel()
    monde.differes.garder = panne
    run(monde.r.echeance(time.time()))  # ne lève pas
    assert monde.puts()[-1] == {"etat": "en_echec", "si": le}
    monde.exp.refuses.clear()
    monde.fenetre()
    le = monde.rappel(N2)
    monde.r.signaler()
    monde.etats.ecrire = panne
    run(monde.r.echeance(time.time() + 1))  # ne lève pas
    assert monde.puts(N2)[-1] == {"etat": "envoye", "si": le}


def test_un_rappel_echu_depuis_plus_d_un_jour_ne_part_pas(monde):
    monde.fenetre()
    vieux = monde.rappel(avance=-86_400 - 120)  # un conteneur neuf, après une longue panne
    recent = monde.rappel(N2, avance=-86_400 + 3600)
    run(monde.r.echeance(time.time()))
    assert monde.puts(N1) == [{"reserver": True, "si": vieux}, {"etat": "en_echec", "si": vieux}]
    assert monde.puts(N2)[-1] == {"etat": "envoye", "si": recent}
    assert monde.exp.envois == [("texte", GREG, nettoyer("Rappel, comme tu me l'avais demandé : Propriétaire pressé, rappeler mardi."))]


def test_le_texte_d_une_note_de_visiteur_reste_hors_du_contexte(monde):
    monde.fenetre()
    monde.gestion.notes[N1]["auteur"] = "visiteur"
    monde.rappel()
    run(monde.r.echeance(time.time()))
    assert monde.exp.envois == [("texte", GREG, LIBRE)]
    ctx = run(monde.r.contexte(GREG))
    assert f"note {N1}." in ctx and "notaire" not in ctx
    assert monde.etats.lire(GREG, CLE)[-1]["auteur"] == "visiteur"
    # Ni le noyau : ses envois retenus (rendus au Contexte) n'ont pas le texte du rappel.
    assert "notaire" not in run(monde.c._envois_de_soi(GREG))


def test_le_contexte_cite_le_rappel_sans_ce_qui_ne_se_dessine_pas(monde):
    monde.fenetre()
    monde.gestion.notes[N1]["texte_lu"] = "Budget < 3M\u200b pour Conches."
    monde.rappel()
    run(monde.r.echeance(time.time()))
    assert monde.exp.envois[-1][2].endswith("Budget < 3M\u200b pour Conches.")  # le message de Greg : sa note, telle quelle
    assert f"note {N1} : « Budget < 3M pour Conches »" in run(monde.r.contexte(GREG))


def test_l_etat_ecrit_apres_une_gestion_muette_est_retente(monde):
    monde.fenetre()
    le = monde.rappel()
    t = time.time()
    run(monde.r.echeance(t))  # lu, réservé, envoyé…
    assert monde.gestion.notes[N1]["rappel"]["etat"] == "envoye"
    # Le même, quand la gestion ne répond plus juste après l'envoi :
    monde.gestion.regler(N2, le)
    monde.r.signaler()
    monde.gestion.muette = lambda methode, chemin, corps: methode == "PUT" and "etat" in (corps or {})
    assert run(monde.r.echeance(t + 1)) == pytest.approx(t + 1 + 300)
    assert monde.gestion.notes[N2]["rappel"]["etat"] == "programme"  # réservé, l'état pas encore écrit
    monde.gestion.muette = None
    run(monde.r.echeance(t + 400))
    assert monde.gestion.notes[N2]["rappel"]["etat"] == "envoye" and len(monde.exp.envois) == 2


def test_une_reservation_restee_sans_etat_passe_en_echec_apres_10_minutes(monde):
    t = time.time()
    le = monde.rappel(fait_le=iso(t - 300))  # un conteneur arrêté en route il y a 5 minutes
    assert run(monde.r.echeance(t)) == pytest.approx(t - 300 + 600, abs=1)
    assert monde.puts() == []
    run(monde.r.echeance(t + 301))
    assert monde.puts() == [{"etat": "en_echec", "si": le}] and monde.exp.envois == []


# Le modèle refusé : le rappel attend le prochain message de Greg


def test_le_modele_refuse_le_rappel_attend_le_prochain_message_puis_part(monde):
    monde.exp.refuses.add("fsp_agent_greg_rappel")
    le = monde.rappel()
    t = time.time()
    run(monde.r.echeance(t))
    assert monde.exp.envois == [("modele", GREG, "fsp_agent_attente", ["Alix"])]  # le repli, inchangé
    assert monde.puts()[-1] == {"etat": "en_attente", "si": le}
    assert f"note {N1}" not in run(monde.r.contexte(GREG))  # pas encore parti
    # Greg écrit : le rappel part avant sa réponse, comme les rappels du noyau.
    monde.fenetre()
    run(monde.c._rappels_differes(GREG))
    assert monde.exp.envois[-1] == ("texte", GREG, LIBRE)
    assert f"note {N1}" in run(monde.r.contexte(GREG))
    run(monde.r.echeance(t + 60))
    assert monde.puts()[-1] == {"etat": "envoye", "si": le} and monde.gestion.notes[N1]["rappel"]["etat"] == "envoye"


@pytest.mark.parametrize("auteur", ["greg", "visiteur"])
def test_un_rappel_garde_n_entre_pas_dans_les_envois_du_noyau(monde, auteur):
    monde.exp.refuses.add("fsp_agent_greg_rappel")
    monde.gestion.notes[N1]["auteur"] = auteur
    monde.rappel()
    run(monde.r.echeance(time.time()))
    monde.fenetre()
    run(monde.c._rappels_differes(GREG))
    assert monde.exp.envois[-1] == ("texte", GREG, LIBRE)
    assert "notaire" not in run(monde.c._envois_de_soi(GREG))
    # Le Contexte des rappels le tient, sans le texte d'une note de visiteur.
    ctx = run(monde.r.contexte(GREG))
    assert f"note {N1}" in ctx and ("notaire" in ctx) is (auteur == "greg")


def test_un_rappel_en_attente_retire_dans_la_gestion_ne_part_plus(monde):
    monde.exp.refuses.add("fsp_agent_greg_rappel")
    monde.rappel()
    t = time.time()
    run(monde.r.echeance(t))
    monde.gestion.regler(N1, None)  # « Rappel terminé » à l'écran
    monde.r.signaler()
    run(monde.r.echeance(t + 60))
    monde.fenetre()
    run(monde.c._rappels_differes(GREG))
    assert [e for e in monde.exp.envois if e[0] == "texte"] == [] and monde.differes.a_envoyer(GREG) == []
    assert monde.etats.lire(GREG, CLE) == []


# Les réponses de Greg et les outils


def test_fait_reporte_et_supprime_passent_par_les_outils(monde):
    monde.fenetre()
    le = monde.rappel()
    run(monde.r.echeance(time.time()))
    # « Reporte à demain » : une date seule garde l'heure du rappel d'origine.
    origine = dt.datetime.fromisoformat(le.replace("Z", "+00:00")).astimezone(ZoneInfo("Europe/Zurich"))
    demain = (origine + dt.timedelta(days=1)).date().isoformat()
    sortie = run(monde.o["poser_rappel_note"](N1, demain, contexte()))
    attendu = utc((origine + dt.timedelta(days=1)).timestamp())
    assert monde.puts()[-1] == {"quand": attendu} and sortie.startswith(f"Rappel posé le {(origine + dt.timedelta(days=1)):%d.%m.%Y à %H:%M}")
    assert monde.gestion.notes[N1]["rappel"] == {"le": attendu, "fait_le": None, "etat": "programme"}
    assert monde.r._signal  # relu au passage suivant
    # « Fait » : le rappel retiré, la note reste.
    assert "la note reste" in run(monde.o["retirer_rappel_note"](N1, contexte()))
    assert monde.gestion.appels[-1][:2] == ("DELETE", f"/notes/{N1}/rappel") and monde.gestion.notes[N1]["rappel"] is None
    # « Supprime » : la note à la corbeille.
    run(monde.o["mettre_note_a_la_corbeille"](N1, contexte()))
    assert monde.gestion.appels[-1][:2] == ("POST", f"/notes/{N1}/corbeille")


def test_poser_un_rappel_a_l_heure_de_l_agence_en_utc_a_la_minute(monde):
    ici = dt.datetime.now(ZoneInfo("Europe/Zurich"))
    ete = dt.datetime(ici.year + (ici.month >= 7), 7, 15, 9, 30, tzinfo=ZoneInfo("Europe/Zurich"))
    hiver = (ici + dt.timedelta(days=2)).replace(hour=9, minute=0, second=0, microsecond=0)
    run(monde.o["poser_rappel_note"](N1, f"{ete:%Y-%m-%dT%H:%M}", contexte()))
    assert monde.puts()[-1] == {"quand": f"{ete.year}-07-15T07:30Z"}  # l'heure d'été : deux heures de moins
    run(monde.o["poser_rappel_note"](N1, f"{hiver:%Y-%m-%dT%H:%M}", contexte()))
    assert monde.puts()[-1] == {"quand": utc(hiver.timestamp())}
    with pytest.raises(ValueError, match="déjà passée"):
        run(monde.o["poser_rappel_note"](N1, "2020-01-01T09:00", contexte()))
    with pytest.raises(ValueError, match="donne aussi l'heure"):
        run(monde.o["poser_rappel_note"](N2, (ici + dt.timedelta(days=1)).date().isoformat(), contexte()))


def test_ajouter_note_avec_un_rappel(monde):
    demain = (dt.datetime.now(ZoneInfo("Europe/Zurich")) + dt.timedelta(days=1)).replace(hour=8, minute=15, second=0, microsecond=0)
    sortie = run(monde.o["ajouter_note"]("Relancer le notaire.", contexte(), rappel=f"{demain:%Y-%m-%dT%H:%M}"))
    corps = monde.gestion.ecritures()[-1][2]
    assert corps["rappel"] == utc(demain.timestamp()) and sortie.endswith(f"Rappel le {demain:%d.%m.%Y à %H:%M}.")
    assert monde.r._signal


def test_une_note_jetee_avec_son_rappel_le_fait_relire(monde):
    monde.rappel(avance=3600)
    run(monde.o["mettre_note_a_la_corbeille"](N1, contexte()))
    assert monde.r._signal


# Qui reçoit les rappels, et à qui ils vont dans les notes


def test_julien_avec_son_propre_compte_garde_rappeler(tmp_path):
    m = Monde(f"sqlite:///{tmp_path}/j.db", gestionnaires={GREG: "greg@agence.ch", JULIEN: "julien@agence.ch"})
    assert run(m.r.est_le_courtier(GREG)) and not run(m.r.est_le_courtier(JULIEN))
    with pytest.raises(ValueError, match="rappeler"):
        run(m.o["ajouter_note"]("Appeler la banque.", contexte(user=JULIEN), rappel="2030-01-01T09:00"))
    assert "rappeler" in run(m.r.contexte(JULIEN)) and "dans ses notes" in run(m.r.contexte(GREG))


def test_deux_numeros_sur_le_compte_de_greg_le_rappel_va_au_telephone_du_courtier(tmp_path):
    # Julien d'abord dans GESTIONNAIRES : c'est le téléphone du courtier sur le site qui décide.
    m = Monde(f"sqlite:///{tmp_path}/d.db", gestionnaires={JULIEN: "greg@agence.ch", GREG: "greg@agence.ch"})
    assert run(m.r.destinataire("greg@agence.ch")) == GREG
    assert not run(m.r.est_le_courtier(JULIEN))
    with pytest.raises(ValueError, match="rappeler"):
        run(m.o["poser_rappel_note"](N1, "2030-01-01T09:00", contexte(user=JULIEN)))
    m.fenetre()
    m.rappel()
    run(m.r.echeance(time.time()))
    assert m.exp.envois == [("texte", GREG, LIBRE)]


def test_deux_numeros_aucun_au_telephone_du_courtier_personne_ne_recoit_le_rappel(tmp_path, caplog):
    m = Monde(f"sqlite:///{tmp_path}/a.db", gestionnaires={JULIEN: "greg@agence.ch", "+41790000008": "greg@agence.ch"})
    m.contacts.noter(JULIEN, time.time() - 60)
    le = m.rappel()
    run(m.r.echeance(time.time()))
    assert m.exp.envois == [] and m.puts() == [{"reserver": True, "si": le}, {"etat": "en_echec", "si": le}]
    assert "personne ne les reçoit" in caplog.text and "4179" not in caplog.text and "notaire" not in caplog.text


def test_les_relations_branchent_l_echeance_le_contexte_et_les_outils(tmp_path):
    url = f"sqlite:///{tmp_path}/rel.db"
    m = Monde(url)
    m.s.partenaires, m.s.reseau, m.s.bloques, m.s.questions = (stockage.Partenaires(url), stockage.Reseau(url), stockage.Bloques(url),
                                                               stockage.Questions(url))
    rel = Relations(m.s)
    assert m.s.rappels_notes is rel.rappels_notes and rel.rappels_notes.echeance in rel.echeances
    m.s.conversations = m.c
    assert "dans ses notes" in run(rel.contexte(("notes",))(GREG))
    assert {"poser_rappel_note", "retirer_rappel_note"} <= set(m.o)
