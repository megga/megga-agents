"""L'effacement d'une personne et le rejeu du registre (phase 3 de la base chez Cloudflare, docs/base-cloudflare/README.md,
5.9), sur SQLite et sur Postgres."""

import json
import subprocess
import sys

import pytest
from agno.run.agent import RunOutput
from agno.run.base import RunStatus
from agno.session import AgentSession
from sqlalchemy import func, select

from noyau import effacement, stockage
from test_portabilite import LONGUE, MOTEURS, P1, P2, nouvelle, remplir  # noqa: F401 (fixture)

CLE = "ab" * 32


def compter(url: str) -> dict[str, int]:
    e = stockage.moteur(url)
    with e.connect() as c:
        return {t.name: c.execute(select(func.count()).select_from(t)).scalar() for t in stockage._tables(e, c).sorted_tables}


def valeurs(url: str) -> set:
    """Toutes les valeurs texte de toutes les tables : une personne effacée ne doit plus y paraître comme valeur entière."""
    e = stockage.moteur(url)
    vues = set()
    with e.connect() as c:
        for t in stockage._tables(e, c).sorted_tables:
            for ligne in c.execute(select(t)):
                vues.update(v for v in ligne if isinstance(v, str))
    return vues


@pytest.mark.parametrize("genre", MOTEURS)
def test_une_personne_effacee_de_toutes_les_tables(nouvelle, genre):
    url = nouvelle(genre)
    remplir(url, atelier=False)
    db = stockage.base_agno(url)
    # Une seconde session d'Agno, « <personne>:<heure> », comme après « oublier » (noyau/autour.py).
    db.upsert_session(AgentSession(session_id=f"{P1}:1700000100", agent_id="agent", user_id=P1, created_at=1700000100))
    db.upsert_run(RunOutput(run_id="run-x", session_id=f"{P1}:1700000100", agent_id="agent", user_id=P1, content="ok",
                            status=RunStatus.completed), session_id=f"{P1}:1700000100", user_id=P1)
    avant = compter(url)
    assert P1 in effacement.personnes(url) and P2 in effacement.personnes(url)
    comptes = effacement.effacer(url, P1)
    apres = compter(url)
    # P1 ne paraît plus nulle part comme valeur ; P2 (qui a ses propres lignes) reste.
    assert P1 not in valeurs(url)
    assert P1 not in effacement.personnes(url) and P2 in effacement.personnes(url)
    for table in ("megga_contacts", "megga_rappels", "megga_etats", "megga_medias", "megga_regles", "megga_veilles", "megga_differes",
                  "agno_sessions", "agno_runs", "agno_memories"):
        assert comptes.get(table), table
    assert apres["agno_sessions"] == avant["agno_sessions"] - 2 and apres["agno_runs"] == 0 and apres["agno_memories"] == 0
    # Son numéro dans les lignes d'un autre est vidé, la ligne reste : le blocage, la demande et la question de P2.
    assert apres["megga_bloques"] == avant["megga_bloques"] and apres["megga_demandes"] == avant["megga_demandes"]
    assert apres["megga_fil"] == 2  # les deux messages de P2
    # Rien ne cite de valeur : des noms de tables et des comptes.
    assert all(isinstance(k, str) and isinstance(v, int) for k, v in comptes.items())
    # Effacer une seconde fois ne change rien.
    assert effacement.effacer(url, P1) == {}


@pytest.mark.parametrize("genre", MOTEURS)
def test_un_partenaire_efface_avec_ses_demandes_et_leurs_propositions(nouvelle, genre):
    url = nouvelle(genre)
    remplir(url, atelier=False)
    comptes = effacement.effacer(url, P2)
    assert comptes["megga_demandes"] and comptes["megga_propositions"] and comptes["megga_recherches"] and comptes["megga_questions"]
    apres = compter(url)
    assert apres["megga_demandes"] == apres["megga_propositions"] == apres["megga_recherches"] == apres["megga_questions"] == 0
    assert P2 not in valeurs(url)


def test_un_identifiant_d_api_n_efface_jamais_un_voisin(tmp_path):
    """« _ » et « % » ne sont pas des jokers : l'identifiant est comparé tel quel (substr, jamais LIKE)."""
    url = f"sqlite:///{tmp_path}/b.db"
    stockage.preparer(url)
    db = stockage.base_agno(url)
    for s in ("api:crm:a_b", "api:crm:aXb", "api:crm:a_b:1700000000", "api:crm:aXb:1700000000"):
        db.upsert_session(AgentSession(session_id=s, agent_id="agent", user_id=s.rsplit(":", 1)[0] if s.count(":") == 3 else s,
                                       created_at=1700000000))
    effacement.effacer(url, "api:crm:a_b")
    e = stockage.moteur(url)
    with e.connect() as c:
        t = stockage._tables(e, c).tables["agno_sessions"]
        restantes = {l.session_id for l in c.execute(select(t.c.session_id))}
    assert restantes == {"api:crm:aXb", "api:crm:aXb:1700000000"}


@pytest.mark.parametrize("genre", MOTEURS)
def test_le_registre_rejoue_efface_les_personnes_qui_y_sont_et_elles_seules(nouvelle, genre):
    url = nouvelle(genre)
    remplir(url, atelier=False)
    registre = [effacement.empreinte(CLE, P1), effacement.empreinte(CLE, "+41790009999"), "pas une empreinte"]
    resume = effacement.rejouer(url, CLE, registre)
    assert resume["effacees"] == 1 and resume["lignes"] > 0
    assert P1 not in valeurs(url) and P2 in valeurs(url) and LONGUE in valeurs(url)
    # Rejoué une seconde fois : plus rien à effacer.
    assert effacement.rejouer(url, CLE, registre)["effacees"] == 0
    # Un registre vide ne lit même pas la base.
    assert effacement.rejouer(url, CLE, []) == {"personnes": 0, "effacees": 0, "lignes": 0}


def test_l_empreinte_depend_de_la_cle_et_refuse_une_cle_invalide():
    assert effacement.empreinte(CLE, P1) != effacement.empreinte("cd" * 32, P1)
    assert effacement.empreinte(CLE, P1) == effacement.empreinte(CLE, P1)
    for mauvaise in ("", "ab", "zz" * 32):
        with pytest.raises(ValueError):
            effacement.empreinte(mauvaise, P1)
    with pytest.raises(ValueError):
        effacement.effacer("sqlite:///x.db", "")


def test_le_rejeu_par_la_ligne_de_commande_lit_le_registre_sur_l_entree_standard(tmp_path):
    url = f"sqlite:///{tmp_path}/b.db"
    remplir(url, atelier=False)
    r = subprocess.run([sys.executable, "-m", "noyau.effacement", "rejouer", url], input=json.dumps({"cle": CLE, "empreintes": [effacement.empreinte(CLE, P1)]}),
                       capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stderr
    sortie = json.loads(r.stdout.strip().splitlines()[-1])
    assert sortie["evt"] == "effacements_rejoues" and sortie["effacees"] == 1
    assert P1 not in r.stdout and P1 not in valeurs(url)


@pytest.mark.parametrize("genre", MOTEURS)
def test_le_rejeu_date_garde_ce_qu_une_personne_effacee_ecrit_en_revenant(nouvelle, genre):
    """Relecture de la phase 3 : le rejeu n'efface que les lignes d'avant la demande (plus 5 minutes) ; une personne effacée
    qui revient plus tard garde ce qu'elle a écrit depuis, même après un redémarrage (le registre se rejoue à chacun)."""
    import time

    demande = time.time()  # l'effacement : toutes les lignes que remplit remplir() sont d'avant
    entree = {"e": effacement.empreinte(CLE, P1), "quand": int(demande * 1000)}
    revient = demande + 3600  # P1 revient une heure plus tard (au-delà de la marge de 5 minutes)

    def revenir(url):
        stockage.Fil(url).noter(P1, "recu", "texte", "je reviens", quand=revient)
        stockage.base_agno(url).upsert_session(AgentSession(session_id=f"{P1}:{int(revient)}", agent_id="agent", user_id=P1, created_at=int(revient)))

    url = nouvelle(genre)
    remplir(url, atelier=False)
    effacement.effacer(url, P1)
    revenir(url)
    # Un redémarrage : le registre rejoué ne touche pas ce qu'elle a écrit en revenant.
    assert effacement.rejouer(url, CLE, [entree])["lignes"] == 0
    assert [m["texte"] for m in stockage.Fil(url).messages(P1)] == ["je reviens"] and compter(url)["agno_sessions"] == 1
    # Une base restaurée d'un instant d'avant l'effacement (ses anciennes lignes revenues) : le rejeu daté efface
    # celles-là, et elles seules.
    url2 = nouvelle(genre)
    remplir(url2, atelier=False)
    revenir(url2)
    r = effacement.rejouer(url2, CLE, [entree])
    assert r["effacees"] == 1 and r["lignes"] > 0
    assert [m["texte"] for m in stockage.Fil(url2).messages(P1)] == ["je reviens"]
    e = stockage.moteur(url2)
    with e.connect() as c:
        t = {tb.name: tb for tb in stockage._tables(e, c).sorted_tables}
        assert {l.session_id for l in c.execute(select(t["agno_sessions"].c.session_id).where(t["agno_sessions"].c.user_id == P1))} == {f"{P1}:{int(revient)}"}
        assert c.execute(select(func.count()).select_from(t["agno_memories"]).where(t["agno_memories"].c.user_id == P1)).scalar() == 0


def test_l_heure_d_une_nouvelle_demande_et_les_colonnes_d_heure(tmp_path):
    """Seconde relecture de la phase 3 : le rejeu suit l'heure de la dernière demande (ce qu'une personne a écrit entre deux
    demandes part) ; le carnet se date par « note » (l'heure du relevé), pas par la date de l'annonce ; une heure qui n'est
    pas un nombre (agno_traces) ne se compare pas : la ligne est effacée."""
    import sqlite3
    import time

    url = f"sqlite:///{tmp_path}/b.db"
    stockage.preparer(url)
    t0 = time.time()
    stockage.Fil(url).noter(P1, "recu", "texte", "entre deux demandes", quand=t0 + 3600)
    premiere, seconde = {"e": effacement.empreinte(CLE, P1), "quand": int(t0 * 1000)}, {"e": effacement.empreinte(CLE, P1), "quand": int((t0 + 7200) * 1000)}
    assert effacement.rejouer(url, CLE, [premiere])["lignes"] == 0
    assert effacement.rejouer(url, CLE, [seconde])["lignes"] == 1
    # Le carnet : noté avant la demande, une annonce datée d'après ; noté après, une annonce ancienne.
    carnet = stockage.Carnet(url)
    commun = {"nature": "annonce", "lieu": "Genève", "famille": "villa", "devise": "CHF", "prix_m2": 1.0}
    carnet.noter({**commun, "lien": "https://x/1", "date": t0 + 86400, "note": t0 - 60}, par=P2)
    carnet.noter({**commun, "lien": "https://x/2", "date": t0 - 86400 * 30, "note": t0 + 3600}, par=P2)
    effacement.effacer(url, P2, avant=t0 + effacement.MARGE_S)
    with sqlite3.connect(f"{tmp_path}/b.db") as c:
        assert dict(c.execute("SELECT lien, par FROM megga_releves")) == {"https://x/1": "", "https://x/2": P2}
        # Une table d'Agno dont l'heure est un texte : effacée sans limite.
        c.execute("CREATE TABLE agno_traces (trace_id TEXT PRIMARY KEY, user_id TEXT, created_at TEXT)")
        c.execute("INSERT INTO agno_traces VALUES ('t1', ?, '2099-01-01T00:00:00Z')", (P1,))
    assert effacement.effacer(url, P1, avant=t0).get("agno_traces") == 1


@pytest.mark.parametrize("genre", MOTEURS)
def test_une_regle_qui_nomme_la_personne_part_avec_elle(nouvelle, genre):
    """Troisième relecture de la phase 3 : une règle « pour une personne » la nomme (packs/immobilier/travail.py), jamais
    par son numéro ; elle part quand ce nom est l'un des siens (casse et espaces ignorés), une règle pour un autre reste,
    et le rejeu daté garde une règle apprise après la demande."""
    import time

    url = nouvelle(genre)
    stockage.Contacts(url).noter(P1, 1700000000.0, "Jean Dupont")
    regles = stockage.Regles(url)
    regles.apprendre(P2, "Ne jamais lui proposer plus de deux millions", "personne", "jean  DUPONT")
    regles.apprendre(P2, "Toujours la vouvoyer", "personne", "Marie Curie")
    regles.apprendre(P2, "Écrire court", "partout")
    assert effacement.effacer(url, P1).get("megga_regles") == 1
    restes = valeurs(url)
    assert "Jean Dupont" not in restes and "jean  DUPONT" not in restes and "Ne jamais lui proposer plus de deux millions" not in restes
    assert "Marie Curie" in restes and "Écrire court" in restes
    # Le rejeu daté : une règle apprise après la demande (la personne revenue) reste.
    url2 = nouvelle(genre)
    stockage.Contacts(url2).noter(P1, time.time(), "Jean Dupont")
    stockage.Regles(url2).apprendre(P2, "Lui parler de la villa", "personne", "Jean Dupont")
    assert effacement.effacer(url2, P1, avant=time.time() - 3600).get("megga_regles") is None
    assert "Lui parler de la villa" in valeurs(url2)
