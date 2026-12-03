"""La migration d'une cellule de Neon vers l'option B, et son retour arrière (docs/base-cloudflare/README.md, 6.2 ; phase 4).

Deux familles d'essais, sur un Postgres local (TEST_POSTGRES_URL, jamais Neon) qui joue Neon :
- noyau/migration.py seul : la copie refusée tant que le rôle peut écrire, la version des tables, un autre propriétaire ;
  la vérification qui voit Neon changé ou une copie retouchée (par les empreintes, et par les lignes tirées au hasard) ;
  le retour arrière refusé sans le droit d'écriture, puis fait, séquences comprises ; aucune adresse dans une raison ;
- de bout en bout, avec le vrai Litestream (MEGGA_LITESTREAM_ESSAI), la vraie amorce, le vrai noyau et la vraie réserve
  (porte/test/outils/serveur-reserve.js, R2 simulé) : une cellule sur « Neon », écrite par le vrai noyau ; le droit
  d'écriture retiré ; la copie, la vérification après une vraie restauration, la bascule ; la conversation continue sur
  SQLite ; puis le retour arrière, et la conversation continue sur Postgres avec tout ce qui a été écrit sur SQLite.

Chaque base Postgres de ces essais est neuve, à un rôle neuf qui n'est pas superutilisateur (un superutilisateur passe
outre les droits) ; elle est effacée à la fin. MEGGA_MIGRATION_SORTIE=<fichier.json> garde les durées du bout en bout.
"""

from __future__ import annotations

import contextlib
import json
import os
import secrets
import signal
import sqlite3
import subprocess
import sys
import time

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool

from noyau import effacement, migration, stockage

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(RACINE, "scripts"))
import droits_neon  # noqa: E402
ADMIN = os.environ.get("TEST_POSTGRES_URL")
SORTIE = os.environ.get("MEGGA_MIGRATION_SORTIE")
# Une mesure à une taille de client (phase-4.md, 2) : MEGGA_MIGRATION_VOLUME tours de plus avant la migration, de 4 000
# caractères chacun (la limite de l'API), 15 par personne (la limite de noyau/garde.py est de 20 en 10 minutes).
VOLUME = int(os.environ.get("MEGGA_MIGRATION_VOLUME", "0"))
pytestmark = pytest.mark.skipif(not ADMIN, reason="TEST_POSTGRES_URL absent (un Postgres local, jamais Neon)")


def _admin_url(base: str | None = None) -> str:
    u = make_url(migration._postgres(ADMIN))
    return u.set(database=base or u.database).render_as_string(hide_password=False)


class BaseNeon:
    """Une base neuve et un rôle neuf qui la possède, comme une base de client chez Neon (son rôle crée ses tables)."""

    def __init__(self):
        jeton = secrets.token_hex(4)
        self.role, self.base, mot = f"essai_migr_{jeton}", f"essai_migr_{jeton}", secrets.token_hex(12)
        self.admin = create_engine(_admin_url(), isolation_level="AUTOCOMMIT")
        with self.admin.connect() as c:
            c.execute(text(f'CREATE ROLE "{self.role}" LOGIN PASSWORD \'{mot}\''))
            c.execute(text(f'CREATE DATABASE "{self.base}" OWNER "{self.role}"'))
        self.url = make_url(_admin_url()).set(username=self.role, password=mot, database=self.base).render_as_string(hide_password=False)

    def droit_ecriture(self, rendre: bool) -> None:
        """Retire ou rend le droit d'écriture sur la base, par son propriétaire, comme le fera Julien chez Neon
        (scripts/droits_neon.py ; ADR-018) ; les connexions que cet essai garde sont fermées (le retrait les ferme aussi)."""
        droits_neon.changer(self.url, self.base, retirer=not rendre)
        self.oublier()

    def oublier(self):
        for k in [k for k in stockage._MOTEURS if self.base in k]:
            stockage._MOTEURS.pop(k).dispose()

    def fermer(self):
        self.oublier()
        with self.admin.connect() as c:
            c.execute(text(f'DROP DATABASE IF EXISTS "{self.base}" WITH (FORCE)'))
            c.execute(text(f'DROP ROLE IF EXISTS "{self.role}"'))
        self.admin.dispose()


@pytest.fixture
def neon(monkeypatch):
    b = BaseNeon()
    monkeypatch.setenv("DATABASE_URL_NEON", b.url)
    yield b
    b.fermer()


def remplir(url: str, proprietaire: str = "essai-recopie") -> None:
    """Une base de client, sans le noyau : ses tables, quelques lignes dans plusieurs tables (une clé auto-incrémentée
    dont la dernière ligne est effacée : la séquence est au-dessus du maximum), une session d'Agno."""
    stockage.preparer(url)
    stockage.migrer(url)
    stockage.poser_proprietaire(url, proprietaire)
    regles = stockage.Regles(url)
    for i in range(3):
        regles.apprendre("+41790000001", f"règle {i}", "personne")
    regles.oublier("+41790000001", regles.de("+41790000001")[-1]["id"])
    stockage.Contacts(url).noter("+41790000002", time.time(), "Jeanne")
    fil = stockage.Fil(url)
    for i, p in enumerate(["+41790000002", "+41790000002", "+41790000003"]):
        fil.noter(p, "recu", "texte", f"message {i} « accentué » ✓", quand=time.time() + i / 10)


def _executer(url: str, *ordres: str) -> None:
    """Des ordres SQL dans une transaction, par une connexion fermée ensuite (aucune session ne reste ouverte)."""
    e = create_engine(url, poolclass=NullPool)
    try:
        with e.begin() as c:
            for o in ordres:
                c.execute(text(o))
    finally:
        e.dispose()


def _lignes(url: str) -> int:
    return sum(x["lignes"] for x in stockage.empreintes(url).values())


# noyau/migration.py seul.

def test_la_copie_refusee_tant_que_le_role_peut_ecrire_puis_faite(neon, tmp_path):
    remplir(neon.url)
    neon.oublier()
    local = f"sqlite:///{tmp_path}/base.db"
    with pytest.raises(migration.Refus, match="pas en lecture seule"):
        migration.copier(local, "essai-recopie", {})
    assert not (tmp_path / "base.db").exists(), "rien n'est copié avant la vérification des droits"
    neon.droit_ecriture(False)
    r = migration.copier(local, "essai-recopie", {})
    assert r["ecarts"] == [] and r["touchees"] == [] and r["neon"] == r["attendu"]
    assert stockage.comparer(stockage.empreintes(neon.url), stockage.empreintes(local)) == []
    # La session de lecture refuse toute écriture, même si le rôle en avait le droit.
    neon.droit_ecriture(True)
    with stockage.moteur(migration.en_lecture_seule(neon.url)).connect() as c, pytest.raises(Exception, match="read-only"):
        c.execute(text(f'DELETE FROM "{stockage.SCHEMA}".megga_regles'))



def test_la_copie_refuse_une_table_pleine_qu_elle_laisserait_chez_neon(neon, tmp_path):
    """Relecture de la phase 4 (I2) : la copie et sa vérification ne portent que sur les tables portables (megga_*, agno_*
    du schéma d'Agno). Une autre table pleine, dans ce schéma ou dans un autre, restait chez Neon « sans aucun écart » et
    partait au retrait de Neon. Elle fait refuser la copie, nommée ; une table vide est seulement nommée au résumé."""
    remplir(neon.url)
    _executer(neon.url, f'CREATE TABLE "{stockage.SCHEMA}".notes_du_client (id integer PRIMARY KEY, texte text)',
              f"INSERT INTO \"{stockage.SCHEMA}\".notes_du_client VALUES (1, 'une'), (2, 'deux')",
              "CREATE TABLE public.factures (id integer PRIMARY KEY)", "INSERT INTO public.factures VALUES (1)",
              "CREATE TABLE public.vide (id integer PRIMARY KEY)")
    neon.droit_ecriture(False)
    local = f"sqlite:///{tmp_path}/base.db"
    with pytest.raises(migration.Refus, match=r"2 table\(s\) .* hors de la copie ont des lignes.*ai\.notes_du_client, public\.factures"):
        migration.copier(local, "essai-recopie", {})
    assert not (tmp_path / "base.db").exists(), "rien n'est copié"
    neon.droit_ecriture(True)
    _executer(neon.url, f'DELETE FROM "{stockage.SCHEMA}".notes_du_client', "DELETE FROM public.factures")
    neon.droit_ecriture(False)
    r = migration.copier(local, "essai-recopie", {})
    assert r["ecarts"] == [] and r["laissees"] == ["ai.notes_du_client", "public.factures", "public.vide"], r

def test_une_autre_session_ouverte_refuse_la_copie_et_un_role_qui_ecrit_partout_est_tenu_quand_meme(neon, tmp_path):
    """Chez Neon, le rôle des clients est membre de neon_superuser, qui tient pg_write_all_data (mesuré le 28.11.2026) : un
    REVOKE sur les tables n'y retirerait rien (seconde relecture). La lecture seule de la base le tient quand même."""
    remplir(neon.url)
    with neon.admin.connect() as c:
        c.execute(text(f'GRANT pg_write_all_data TO "{neon.role}"'))
    neon.droit_ecriture(False)
    # Une session ouverte avant (un conteneur qui tournerait encore) : la copie la refuse.
    gardee = create_engine(migration._postgres(neon.url), poolclass=__import__("sqlalchemy.pool", fromlist=["NullPool"]).NullPool)
    with gardee.connect():
        with pytest.raises(migration.Refus, match="autre"):
            migration.copier(f"sqlite:///{tmp_path}/a.db", "essai-recopie", {})
    gardee.dispose()
    # Une session neuve du rôle ne peut pas écrire, malgré pg_write_all_data.
    with pytest.raises(Exception, match="read-only"):
        stockage.Regles(neon.url).apprendre("+41790000007", "une écriture pendant la copie", "personne")
    neon.oublier()
    r = migration.copier(f"sqlite:///{tmp_path}/b.db", "essai-recopie", {})
    assert r["ecarts"] == []


def test_la_copie_refuse_une_autre_version_des_tables_ou_un_autre_proprietaire(neon, tmp_path):
    remplir(neon.url, proprietaire="un-autre-client")
    e = stockage.moteur(neon.url)
    with e.begin() as c:
        c.execute(text(f'UPDATE "{stockage.SCHEMA}".megga_schema SET version = version - 1'))
    neon.droit_ecriture(False)
    with pytest.raises(migration.Refus, match="version"):
        migration.copier(f"sqlite:///{tmp_path}/a.db", "essai-recopie", {})
    neon.droit_ecriture(True)
    with e.begin() as c:
        c.execute(text(f'UPDATE "{stockage.SCHEMA}".megga_schema SET version = version + 1'))
    neon.droit_ecriture(False)
    # Refusée avant la moindre ligne copiée (la phase 5 : la copie lit le propriétaire gardé, comme le retour).
    with pytest.raises(migration.Refus, match="garde un autre propriétaire"):
        migration.copier(f"sqlite:///{tmp_path}/b.db", "essai-recopie", {})
    assert not (tmp_path / "b.db").exists()


def test_la_copie_refuse_une_base_neon_sans_proprietaire(neon, tmp_path):
    """Une base Neon sans propriétaire gardé (avant son premier démarrage sur l'image de la phase 4 ou 5) : la copie
    passait, puis le retour arrière était refusé (« ne garde aucun propriétaire »). Elle est refusée d'emblée (relecture de
    la phase 5)."""
    stockage.preparer(neon.url)
    stockage.migrer(neon.url)
    stockage.Contacts(neon.url).noter("+41790000002", time.time(), "Jeanne")
    neon.droit_ecriture(False)
    with pytest.raises(migration.Refus, match="ne garde aucun propriétaire"):
        migration.copier(f"sqlite:///{tmp_path}/a.db", "essai-recopie", {})
    assert not (tmp_path / "a.db").exists()


def test_le_registre_rejoue_sur_la_copie_avant_la_recopie(neon, tmp_path):
    remplir(neon.url)
    effacement_au_registre = {"cle": "c" * 64, "entrees": [{"e": effacement.empreinte("c" * 64, "+41790000001"), "quand": int(time.time() * 1000)}]}
    neon.droit_ecriture(False)
    local = f"sqlite:///{tmp_path}/base.db"
    r = migration.copier(local, "essai-recopie", effacement_au_registre)
    assert "megga_regles" in r["touchees"] and r["effacees"] == 1
    assert r["neon"] != r["attendu"]
    with sqlite3.connect(tmp_path / "base.db") as c:
        assert c.execute("SELECT count(*) FROM megga_regles").fetchone()[0] == 0, "la personne effacée n'entre pas dans la copie"
    # La vérification compare les tables touchées par leurs empreintes seules, et toutes les autres ligne à ligne.
    v = migration.verifier(local, r["neon"], r["attendu"], r["touchees"])
    assert v["ecarts"] == [], v


def test_le_rejeu_sur_la_copie_ne_depend_pas_de_l_heure(neon, tmp_path):
    """Les identifiants de messages (megga_vus) : ceux d'une personne effacée sont voilés par le rejeu, une table touchée
    de plus. Un identifiant qui a passé son délai de garde, lui, reste : le rejeu ne dépend pas de l'heure, et les
    empreintes attendues sont celles de la base copiée, même quand plus personne du registre n'y est (la vérification et
    le retour arrière comparent deux bases)."""
    from test_effacement import wamid

    remplir(neon.url)
    vus = stockage.Vus(neon.url)
    assert vus.nouveau(wamid("+41790000005", "A1" * 10), time.time() - 600)
    assert vus.nouveau(wamid("+41790000006", "B2" * 10), time.time() - stockage.Vus.GARDE - 600)
    neon.droit_ecriture(False)
    cle = "c" * 64
    # Une personne du registre absente de la base, puis une que ses identifiants de messages désignent.
    for personne, touchees in (("+41790000009", []), ("+41790000005", ["megga_vus"])):
        registre = {"cle": cle, "entrees": [{"e": effacement.empreinte(cle, personne), "quand": int(time.time() * 1000)}]}
        local = f"sqlite:///{tmp_path}/{len(touchees)}.db"
        r = migration.copier(local, "essai-recopie", registre)
        assert r["touchees"] == touchees and r["effacees"] == len(touchees), r
        assert stockage.comparer(r["attendu"], stockage.empreintes(local)) == []
        assert migration.verifier(local, r["neon"], r["attendu"], r["touchees"])["ecarts"] == []


def test_la_verification_voit_neon_change_et_une_copie_retouchee(neon, tmp_path):
    remplir(neon.url)
    neon.droit_ecriture(False)
    local = f"sqlite:///{tmp_path}/base.db"
    r = migration.copier(local, "essai-recopie", {})
    assert migration.verifier(local, r["neon"], r["attendu"], [])["ecarts"] == []
    # Une ligne retouchée dans la copie : vue par les empreintes, et par les lignes tirées au hasard.
    with sqlite3.connect(tmp_path / "base.db") as c:
        c.execute("UPDATE megga_regles SET texte = 'retouchée' WHERE id = (SELECT min(id) FROM megga_regles)")
    v = migration.verifier(local, r["neon"], r["attendu"], [])
    assert v["ecarts_recopie"] == ["megga_regles"] and v["ecarts_hasard"] == ["megga_regles"], v
    # Le champ « ecarts », le seul que l'objet lit pour basculer (relecture de la phase 4, I4).
    assert v["ecarts"] == ["megga_regles"], v
    # Le droit d'écriture rendu pendant la migration : rien ne bascule.
    neon.droit_ecriture(True)
    with pytest.raises(migration.Refus, match="rendu pendant la migration"):
        migration.verifier(local, r["neon"], r["attendu"], [])
    # Neon changé après la copie : vu.
    stockage.Regles(neon.url).apprendre("+41790000009", "écrite après la copie", "personne")
    neon.droit_ecriture(False)
    v = migration.verifier(local, r["neon"], r["attendu"], [])
    assert v["ecarts_neon"] == ["megga_regles"] and v["ecarts"] == ["megga_regles"], v


def test_les_lignes_au_hasard_voient_ce_que_l_empreinte_normalise(neon, tmp_path):
    """Un autre chemin que l'empreinte : deux lignes égales pour Python le sont aussi pour elle ; une valeur JSON changée
    de type (un texte « 5 » au lieu du nombre 5) diffère pour les deux."""
    assert migration.egales({"a": 1, "b": None, "c": {"x": 5}}, {"a": True, "c": {"x": 5.0}})
    assert not migration.egales({"c": {"x": 5}}, {"c": {"x": "5"}})
    assert not migration.egales({"c": stockage.JSON_NUL}, {"c": {}})
    assert migration.egales({"c": stockage.JSON_NUL}, {"c": stockage.JSON_NUL})
    import decimal

    assert migration.egales({"p": decimal.Decimal("0.1")}, {"p": 0.1})


def test_le_retour_arriere_refuse_sans_le_droit_d_ecriture_puis_ramene_tout(neon, tmp_path):
    remplir(neon.url)
    neon.droit_ecriture(False)
    local = f"sqlite:///{tmp_path}/base.db"
    migration.copier(local, "essai-recopie", {})
    # Sur l'option B, la cellule écrit : une règle de plus, une de moins.
    regles = stockage.Regles(local)
    regles.apprendre("+41790000001", "écrite sur Cloudflare", "personne")
    with pytest.raises(migration.Refus, match="encore en lecture seule"):
        migration.revenir(local, "essai-recopie", {})
    neon.droit_ecriture(True)
    r = migration.revenir(local, "essai-recopie", {})
    assert r["ecarts"] == [] and r["comparees"] > 0, r
    assert stockage.comparer(stockage.empreintes(local), stockage.empreintes(neon.url)) == []
    # La séquence remise au-dessus de tout ce qui a été donné, des deux côtés.
    plus_grande = max(x["id"] for x in stockage.Regles(neon.url).de("+41790000001"))
    nouvelle = stockage.Regles(neon.url).apprendre("+41790000001", "écrite sur Neon après le retour", "personne")["id"]
    assert nouvelle > plus_grande


def test_la_copie_refusee_quand_elle_differe_de_neon(neon, tmp_path, monkeypatch):
    """Relecture de la phase 4 (I4) : la copie égale à Neon, par les empreintes puis par les lignes tirées au hasard (un
    autre chemin), est le seul contrôle déterministe de la copie ; il n'avait aucun cas rouge. Une ligne retouchée dans
    la base copiée : refusée par les empreintes ; et, les empreintes aveuglées, par les lignes au hasard."""
    remplir(neon.url)
    neon.droit_ecriture(False)
    vraie = migration.copier_au_fil

    def retouchee(source, cible, proprietaire, assainies=None):
        n = vraie(source, cible, proprietaire, assainies)
        with sqlite3.connect(cible.removeprefix("sqlite:///")) as c:
            c.execute("UPDATE megga_regles SET texte = 'retouchée' WHERE id = (SELECT min(id) FROM megga_regles)")
        return n

    monkeypatch.setattr(migration, "copier_au_fil", retouchee)
    with pytest.raises(migration.Refus, match="la copie diffère de Neon dans 1 table.*megga_regles"):
        migration.copier(f"sqlite:///{tmp_path}/a.db", "essai-recopie", {})
    vraies = stockage.empreintes
    neon_vu: dict = {}

    def aveugles(url):
        e = vraies(url)
        if url.startswith("sqlite"):
            return dict(neon_vu)  # la copie a les empreintes de Neon : seules les lignes au hasard peuvent voir l'écart
        neon_vu.update(e)
        return e

    monkeypatch.setattr(stockage, "empreintes", aveugles)
    with pytest.raises(migration.Refus, match="des lignes de la copie diffèrent de Neon dans 1 table.*megga_regles"):
        migration.copier(f"sqlite:///{tmp_path}/b.db", "essai-recopie", {})


def test_le_retour_arriere_rend_ses_ecarts(neon, tmp_path, monkeypatch):
    """Relecture de la phase 4 (I4) : le retour sans écart abandonne la lignée de l'option B ; avec écart, la cellule doit
    y rester. Aucun essai ne faisait rendre un écart au retour : Neon retouché juste après l'import."""
    remplir(neon.url)
    neon.droit_ecriture(False)
    local = f"sqlite:///{tmp_path}/base.db"
    migration.copier(local, "essai-recopie", {})
    neon.droit_ecriture(True)
    vraie = migration.copier_au_fil

    def puis_retouche(source, cible, proprietaire, assainies=None):
        n = vraie(source, cible, proprietaire, assainies)
        _executer(neon.url, f'UPDATE "{stockage.SCHEMA}".megga_regles SET texte = \'retouchée\' WHERE id = (SELECT min(id) FROM "{stockage.SCHEMA}".megga_regles)')
        return n

    monkeypatch.setattr(migration, "copier_au_fil", puis_retouche)
    r = migration.revenir(local, "essai-recopie", {})
    assert r["ecarts"] == ["megga_regles"] and r["ecarts_empreintes"] == ["megga_regles"], r


def test_le_retour_arriere_ramene_ce_que_postgres_refuse_et_suit_ses_cles_etrangeres(neon, tmp_path):
    """Relecture des phases 1 à 3 (I7, I8) : sur l'option B, la cellule a écrit ce que SQLite garde et que Postgres refuse
    (un substitut seul, un caractère NUL, des réels non finis) et un composant d'Agno avec sa configuration. Le retour
    passe : les valeurs assainies sont comptées, les empreintes et les lignes au hasard ne montrent aucun écart."""
    from atelier.versions import Versions
    from noyau.config import Config
    from test_lot5 import conf_exemple
    from test_portabilite import ASSAINIE, lire_ce_qui_etait_refuse, semer_ce_que_postgres_refuse

    remplir(neon.url)
    neon.droit_ecriture(False)
    local = f"sqlite:///{tmp_path}/base.db"
    assert migration.copier(local, "essai-recopie", {})["assainies"] == {}
    semer_ce_que_postgres_refuse(local)
    Versions(stockage.base_agno(local)).creer(Config.model_validate(conf_exemple(id="exemple")), "megga")
    neon.droit_ecriture(True)
    r = migration.revenir(local, "essai-recopie", {})
    assert r["ecarts"] == [] and r["assainies"] == {"agno_sessions": 1, "megga_fil": 1}, r
    assert lire_ce_qui_etait_refuse(neon.url) == (ASSAINIE, "bonjourfin")
    assert len(Versions(stockage.base_agno(neon.url)).historique("exemple")) == 1


def test_une_raison_ne_cite_jamais_l_adresse(monkeypatch, tmp_path):
    secret = "motdepasse-qui-ne-doit-pas-sortir"
    monkeypatch.setenv("DATABASE_URL_NEON", f"postgresql://role:{secret}@127.0.0.1:1/base_inconnue")
    p = subprocess.run([sys.executable, "-m", "noyau.migration", "copier", f"sqlite:///{tmp_path}/b.db", "essai"], input="{}", capture_output=True,
                       text=True, cwd=RACINE, env={**os.environ}, timeout=60)
    assert p.returncode == 1
    assert secret not in p.stderr + p.stdout and "127.0.0.1" not in p.stderr + p.stdout
    assert json.loads(p.stderr.strip().splitlines()[-1])["raison"].startswith("OperationalError")


def test_une_adresse_mal_encodee_ne_sort_jamais_dans_une_raison(monkeypatch, tmp_path):
    """Relecture de la phase 4 : un « @ » puis un « : » non encodés dans le mot de passe font lever à SQLAlchemy une erreur
    dont le texte cite la fin du mot de passe et l'hôte ; elle sortait telle quelle dans la raison (le journal, l'historique
    de la cellule, le fichier des mesures), et dans la sortie de droits_neon.py."""
    adresse = "postgresql://role:debut@FIN-DU-SECRET:suite@hote-fictif.example.invalid/base"
    monkeypatch.setenv("DATABASE_URL_NEON", adresse)
    p = subprocess.run([sys.executable, "-m", "noyau.migration", "copier", f"sqlite:///{tmp_path}/b.db", "essai"], input="{}", capture_output=True,
                       text=True, cwd=RACINE, env={**os.environ}, timeout=60)
    assert p.returncode == 1
    sortie = p.stderr + p.stdout
    assert "FIN-DU-SECRET" not in sortie and "hote-fictif" not in sortie and "suite" not in sortie, sortie
    assert "adresse illisible" in json.loads(p.stderr.strip().splitlines()[-1])["raison"]
    fichier = tmp_path / ".env"
    fichier.write_text(f"DATABASE_URL={adresse}\n")
    p = subprocess.run([sys.executable, "-I", "scripts/droits_neon.py", str(fichier), "base", "essai-recopie", "lire"], capture_output=True, text=True,
                       cwd=RACINE, timeout=60)
    assert p.returncode != 0
    sortie = p.stderr + p.stdout
    assert "FIN-DU-SECRET" not in sortie and "hote-fictif" not in sortie and "adresse illisible" in sortie, sortie


def test_le_retour_refuse_une_base_neon_qui_ne_garde_pas_ce_client(neon, tmp_path, monkeypatch):
    """Relecture de la phase 4 (R40) : le retour vide les tables de la cible. Une base qui ne garde aucun propriétaire (une
    base de client avant son premier démarrage sur l'image de la phase 4, que désignerait une adresse reposée à la main)
    était écrasée sans refus, « sans écart » : elle est refusée, comme une base d'un autre client, et rien n'y change."""
    remplir(neon.url)
    neon.droit_ecriture(False)
    local = f"sqlite:///{tmp_path}/base.db"
    migration.copier(local, "essai-recopie", {})
    neon.droit_ecriture(True)
    _executer(neon.url, f"DELETE FROM \"{stockage.SCHEMA}\".megga_reglages WHERE cle = '{stockage.CLE_PROPRIETAIRE}'")
    neon.oublier()
    avant = stockage.empreintes(neon.url)
    with pytest.raises(migration.Refus, match="ne garde aucun propriétaire"):
        migration.revenir(local, "essai-recopie", {})
    _executer(neon.url, f"INSERT INTO \"{stockage.SCHEMA}\".megga_reglages (cle, valeur) VALUES ('{stockage.CLE_PROPRIETAIRE}', '\"autre-client\"')")
    neon.oublier()
    with pytest.raises(migration.Refus, match="garde un autre propriétaire"):
        migration.revenir(local, "essai-recopie", {})
    neon.oublier()
    assert stockage.comparer(stockage.empreintes(neon.url), avant) == ["megga_reglages"], "seul le propriétaire posé par l'essai a changé"


# L'atelier (phase 5 ; plan, 6.4) : les mêmes outils.

def test_la_copie_d_un_atelier_cree_ses_tables(neon, tmp_path):
    """Les tables de l'atelier (abonnements, recharges, parrainages, alertes) n'existent que par son code : la copie les crée
    avant l'import. Avant : refusée (« table absente de la base cible : megga_abonnements »)."""
    from test_atelier_base import remplir_atelier

    remplir_atelier(neon.url)
    neon.droit_ecriture(False)
    local = f"sqlite:///{tmp_path}/base.db"
    r = migration.copier(local, "megga", {})
    assert r["ecarts"] == [] and r["neon"]["megga_abonnements"]["lignes"] == 1 and r["neon"]["megga_parrainages"]["lignes"] == 1, r
    assert stockage.comparer(r["neon"], stockage.empreintes(local)) == []


def test_le_retour_d_un_atelier_cree_dans_neon_ses_tables_qui_y_manquent(neon, tmp_path):
    """La base Neon de l'atelier n'a pas encore une table que l'option B a (une table venue avec une image plus récente) :
    le retour la crée avant d'importer. Avant : refusé (« table absente de la base cible »)."""
    from atelier.forfaits import Abonnement, Abonnements
    from test_atelier_base import remplir_atelier

    local = f"sqlite:///{tmp_path}/base.db"
    remplir_atelier(local)
    stockage.migrer(neon.url)
    stockage.poser_proprietaire(neon.url, "megga")
    Abonnements(neon.url).regler("ancien", Abonnement(forfait="essentiel", debut="2026-11-01"))
    neon.oublier()
    r = migration.revenir(local, "megga", {})
    assert r["ecarts"] == [], r
    apres = stockage.empreintes(neon.url)
    assert apres["megga_parrainages"]["lignes"] == 1 and apres["megga_abonnements"]["lignes"] == 1


def test_l_adresse_de_lecture_garde_l_option_de_neon():
    u = migration.en_lecture_seule("postgresql://r:p@h/b?sslmode=require&options=endpoint%3Dep-x")
    q = make_url(u).query
    assert q["sslmode"] == "require" and q["options"] == "endpoint=ep-x -c default_transaction_read_only=on"
    # Une adresse groupée de Neon : le point d'accès direct de la même base ; une autre adresse ne change pas d'hôte.
    assert make_url(migration.en_lecture_seule("postgresql://r:p@ep-a-b-123-pooler.eu-central-1.aws.neon.tech/b")).host == "ep-a-b-123.eu-central-1.aws.neon.tech"
    assert make_url(migration.en_lecture_seule("postgresql://r:p@base-pooler.exemple.ch/b")).host == "base-pooler.exemple.ch"


# De bout en bout, avec le vrai Litestream.

from test_amorce import Banc, LITESTREAM, lire  # noqa: E402


# Le noyau sur Postgres, sans amorce ni Litestream, sort sous SIGTERM avec le code du signal.
SORTIES_NEON = (0, -signal.SIGTERM)


class BancMigration(Banc):
    """Le harnais de test_amorce.py, plus un noyau sur Postgres (une cellule sur « Neon »)."""

    def demarrer_neon(self, url: str):
        self.port = __import__("test_amorce").port_libre()
        env = {**os.environ, "DATABASE_URL": url, "PORT": str(self.port), "CLIENT_CONFIG": self.conf, "ANTHROPIC_API_KEY": "essai",
               "ANTHROPIC_BASE_URL": f"http://127.0.0.1:{self.claude.server_address[1]}", "AGNO_TELEMETRY": "false", "INTERNE_TOKEN": "interne"}
        env.pop("MEGGA_RECOPIE", None)
        env.pop("DATABASE_URL_NEON", None)
        self.journal = open(self.dossier / f"neon-{self.port}.log", "w")
        p = subprocess.Popen([sys.executable, "-m", "noyau.amorce"], cwd=RACINE, env=env, stdout=self.journal, stderr=subprocess.STDOUT, start_new_session=True)
        self.processus.append(p)
        for _ in range(150):
            if self.sonder()[0] == 200:
                return p
            assert p.poll() is None, (self.dossier / f"neon-{self.port}.log").read_text()[-3000:]
            time.sleep(0.2)
        raise AssertionError("le noyau sur Postgres ne répond pas")

    def service_migration(self, neon_url: str, delai: float = 180.0) -> tuple[int, float]:
        t0 = time.monotonic()
        p = self.demarrer(attendre_sante=False, service="migration", DATABASE_URL_NEON=neon_url)
        code = p.wait(timeout=delai)
        return code, time.monotonic() - t0


@pytest.fixture
def banc_migration(tmp_path):
    import shutil

    if not LITESTREAM or not shutil.which("node"):
        pytest.skip("Litestream (MEGGA_LITESTREAM_ESSAI) ou Node absent")
    b = BancMigration(tmp_path)
    yield b
    b.fermer()


def journal_du_service(banc) -> str:
    """Le journal de l'amorce du dernier démarrage."""
    banc.journal.flush()
    return (banc.dossier / os.path.basename(banc.journal.name)).read_text()


def personnes_sqlite(banc) -> set[str]:
    with sqlite3.connect(f"file:{banc.donnees}/base.db?mode=ro", uri=True) as c:
        return {r[0] for r in c.execute("SELECT DISTINCT personne FROM megga_fil")}


def test_migration_de_bout_en_bout_puis_retour_arriere(banc_migration, neon, monkeypatch):
    b = banc_migration
    mesures: dict = {}
    if VOLUME:
        b.par_minute = 600  # le débit de la clé d'essai, pour écrire le volume vite
    # 1. La cellule sur « Neon » : le vrai noyau écrit (une clé d'API, deux conversations, la mémoire d'Agno).
    p = b.demarrer_neon(neon.url)
    assert b.message("Bonjour, je m'appelle Jeanne.") == (200, {"reponse": "Reçu 1 message(s) de vous."})
    assert b.message("Vous vous souvenez de moi ?")[0] == 200
    assert b.message("Bonjour", personne="patient-efface")[0] == 200
    assert b.message("Bonjour, je partirai", personne="patient-3")[0] == 200
    stockage.Regles(neon.url).apprendre("api:essai:patient-1", "toujours vouvoyer", "personne")
    t_volume = time.monotonic()
    for i in range(VOLUME):
        time.sleep(max(0.0, i / 9 - (time.monotonic() - t_volume)))  # sous le débit de la clé d'essai (600 par minute)
        assert b.message(f"{i} " + ("Un long message du client, avec des détails. " * 90)[:3990], personne=f"volume-{i // 15}")[0] == 200
    if VOLUME:
        mesures["volume"] = {"tours": VOLUME, "ecriture_s": round(time.monotonic() - t_volume, 1)}
        with stockage.moteur(neon.url).connect() as c:
            mesures["volume"]["octets_postgres"] = c.execute(text("SELECT pg_database_size(current_database())")).scalar()
            mesures["volume"]["octets_agno_runs"] = c.execute(text(f"SELECT pg_total_relation_size('\"{stockage.SCHEMA}\".agno_runs')")).scalar()
    assert b.arreter(p)[0] in SORTIES_NEON
    # Une personne effacée pendant le gel (au registre, pas encore dans Neon) : la copie l'efface avant la recopie.
    b.harnais("effacer?personne=api:essai:patient-efface")
    avant = stockage.empreintes(neon.url)
    # 2. Le gel posé (rien ne tourne), puis le droit d'écriture du rôle retiré. Sans lui, la copie est refusée.
    ouverte = b.harnais("migrer?genre=aller")
    assert ouverte["lignee"] == 1, ouverte
    neon.oublier()
    code, _ = b.service_migration(neon.url)
    assert code == 3, "la base n'est pas en lecture seule : refus"
    fin = b.harnais("terminer_migration")
    assert "pas en lecture seule" in fin["raison"], fin
    neon.droit_ecriture(False)
    # 3. La copie, sur une lignée neuve (jamais celle d'une copie ratée).
    t0 = time.monotonic()
    ouverte = b.harnais("migrer?genre=aller")
    assert ouverte["lignee"] == 2, ouverte
    code, copie_s = b.service_migration(neon.url)
    # Le journal de l'amorce ne garde que des comptes, des durées et la raison d'un refus (amorce.py) : sa fin dit pourquoi.
    assert code == 0, (b.dossier / "amorce.log").read_text(encoding="utf-8")[-3000:]
    assert b.harnais("terminer_migration") == {"suite": "verification"}
    copie = b.harnais("migration", "GET")["copie"]
    assert copie["effacees"] == 1 and copie["touchees"] and copie["ecarts"] == [], copie
    # 4. La vérification, après une vraie restauration depuis R2 ; puis la bascule. La base que la copie a laissée dans le
    # dossier du conteneur est retouchée : la vérification doit lire la restauration, pas elle (relecture de la phase 4, I4).
    with sqlite3.connect(b.donnees / "base.db") as c:
        c.execute("DELETE FROM megga_fil")
    code, verification_s = b.service_migration(neon.url)
    assert code == 0
    assert '"evt": "amorce_migration_restauration"' in journal_du_service(b)
    fin = b.harnais("terminer_migration")
    assert fin == {"bascule": True, "lignee": 2}, fin
    bascule_s = time.monotonic() - t0
    mesures["octets_sqlite"] = (b.donnees / "base.db").stat().st_size
    verification = b.harnais("migration", "GET")["verification"]
    assert verification["ecarts"] == [] and verification["comparees"] > 0, verification
    assert stockage.empreintes(neon.url) == avant, "Neon n'a pas changé"
    # 5. Le service normal sur SQLite : la conversation continue (la mémoire d'Agno est venue), la personne effacée n'y est pas.
    p = b.demarrer()
    assert b.message("Et maintenant, sur Cloudflare ?") == (200, {"reponse": "Reçu 3 message(s) de vous."})
    assert "api:essai:patient-efface" not in personnes_sqlite(b)
    assert b.message("Encore un", personne="patient-2")[0] == 200
    # Une suppression faite sur l'option B (l'effacement d'une personne venue de Neon) : le retour ne doit pas la défaire.
    b.harnais("effacer?personne=api:essai:patient-3")
    statut, effacement_b = lire(f"http://127.0.0.1:{b.port}/interne/effacer", "POST", {"personne": "api:essai:patient-3"}, {"x-megga-interne": "interne"})
    assert statut == 200 and effacement_b["confirme"] is True, effacement_b
    assert "api:essai:patient-3" not in personnes_sqlite(b)
    assert b.arreter(p)[0] == 0
    # 6. Le retour arrière : refusé tant que le droit d'écriture n'est pas rendu ; la cellule reste sur l'option B.
    b.harnais("migrer?genre=retour")
    code, _ = b.service_migration(neon.url)
    assert code == 3
    fin = b.harnais("terminer_migration")
    assert "encore en lecture seule" in fin["raison"], fin
    assert b.harnais("etat", "GET")["active"] is True
    neon.droit_ecriture(True)
    t0 = time.monotonic()
    b.harnais("migrer?genre=retour")
    code, retour_s = b.service_migration(neon.url)
    assert code == 0
    assert '"evt": "amorce_migration_restauration"' in journal_du_service(b), "le retour restaure la lignée depuis R2"
    fin = b.harnais("terminer_migration")
    assert fin == {"retour": True, "lignee": 2}, fin
    retour = b.harnais("migration", "GET")["retour"]
    assert retour["ecarts"] == [] and retour["comparees"] > 0, retour
    etat = b.harnais("etat", "GET")
    assert etat["active"] is False and 2 in [a["lignee"] for a in etat["abandonnees"]]
    # 7. La cellule sur Neon de nouveau : tout ce qui a été écrit sur Cloudflare y est.
    p = b.demarrer_neon(neon.url)
    assert b.message("Et de retour sur Neon ?") == (200, {"reponse": "Reçu 4 message(s) de vous."})
    assert b.message("Encore moi", personne="patient-2")[0] == 200
    assert b.arreter(p)[0] in SORTIES_NEON
    with stockage.moteur(neon.url).connect() as c:
        personnes = {r[0] for r in c.execute(text(f'SELECT DISTINCT personne FROM "{stockage.SCHEMA}".megga_fil'))}
    assert "api:essai:patient-2" in personnes and "api:essai:patient-efface" not in personnes
    assert "api:essai:patient-3" not in personnes, "les suppressions faites sur l'option B sont gardées par le retour"
    with stockage.moteur(neon.url).connect() as c:
        sessions = {r[0] for r in c.execute(text(f'SELECT DISTINCT user_id FROM "{stockage.SCHEMA}".agno_sessions'))}
    assert "api:essai:patient-3" not in sessions and "api:essai:patient-1" in sessions
    nouvelle = stockage.Regles(neon.url).apprendre("api:essai:patient-1", "une règle après le retour", "personne")
    assert nouvelle["id"] > 0
    # Aucun journal de l'amorce, de Litestream ou du noyau ne cite l'adresse, le rôle ou le mot de passe de « Neon ».
    mot = make_url(neon.url).password
    for journal in b.dossier.glob("*.log"):
        texte = journal.read_text(errors="replace")
        assert "postgresql" not in texte and neon.role not in texte and mot not in texte, journal.name
    mesures.update(copie_s=round(copie_s, 2), verification_s=round(verification_s, 2), bascule_s=round(bascule_s, 2), retour_s=round(retour_s, 2),
                   lignes=copie["lignes"], tables=copie["tables"], effacees_a_la_copie=copie["effacees"], tables_touchees=len(copie["touchees"]),
                   comparees_copie=copie["comparees"], comparees_verification=verification["comparees"], comparees_retour=retour["comparees"],
                   ecarts=0)
    if SORTIE:
        with open(SORTIE, "w") as f:
            json.dump({"quand": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), **mesures}, f, ensure_ascii=False, indent=2)


# Les outils de Julien : scripts/droits_neon.py et scripts/suivre_migration.py.

def test_l_outil_des_droits_retire_et_rend_le_droit_d_ecriture(neon, tmp_path):
    remplir(neon.url)
    fichier = tmp_path / "env"
    # Le fichier porte l'adresse d'une autre base : l'outil la remplace par celle qu'on lui nomme.
    fichier.write_text(f"DATABASE_URL={make_url(neon.url).set(database='postgres').render_as_string(hide_password=False)}\n")
    fichier.chmod(0o600)

    def outil(action, base=neon.base, client="essai-recopie"):
        p = subprocess.run([sys.executable, "-I", "scripts/droits_neon.py", str(fichier), base, client, action], capture_output=True, text=True, cwd=RACINE, timeout=60)
        assert neon.url.split("@")[0].split(":")[-1] not in p.stdout + p.stderr, "jamais le mot de passe"
        return p.returncode, json.loads(p.stdout)

    neon.oublier()
    code, r = outil("lire")
    assert code == 0 and r["lecture_seule"] is False and r["proprietaire_conforme"]
    assert "recharges_en_double" not in r  # une base de client n'a pas de recharges
    code, r = outil("retirer")
    assert code == 0 and r["lecture_seule"] is True and r["autres_sessions"] == 0 and r["fait"]
    migration.copier(f"sqlite:///{tmp_path}/b.db", "essai-recopie", {})  # la copie l'accepte
    code, r = outil("rendre")
    assert code == 0 and r["lecture_seule"] is False and r["fait"]
    # Une faute de frappe sur le client, ou la base d'un autre client : rien n'est changé (seconde relecture).
    code, r = outil("retirer", client="un-autre-client")
    assert code == 1 and r["proprietaire_conforme"] is False and "sessions_fermees" not in r
    assert migration.lecture_seule_par_defaut(neon.url) is False


def test_l_outil_des_droits_compte_les_recharges_en_double_de_l_atelier(neon, tmp_path):
    """Phase 2, constat 12 : la base Neon de l'atelier, créée avant l'index unique des références de recharge, peut garder
    une facture comptée deux fois. La base de l'option B a cet index : l'import la refuserait pendant le gel. La lecture de
    l'outil le dit avant le gel (déroulé 12), en session de lecture seule, sans rien changer (phase 5)."""
    from atelier.forfaits import Abonnements

    stockage.migrer(neon.url)
    stockage.poser_proprietaire(neon.url, "megga")
    Abonnements(neon.url)
    s = stockage.SCHEMA
    _executer(neon.url, f'DROP INDEX "{s}".ux_megga_recharges_reference',
              *(f'INSERT INTO "{s}".megga_recharges (client, quand, conversations, prix, source, reference) '
                f"VALUES ('exemple', {i}, 100, 5, 'stripe', 'in_1')" for i in (1, 2, 3)),
              f'INSERT INTO "{s}".megga_recharges (client, quand, conversations, prix, source, reference) '
              "VALUES ('exemple', 4, 100, 0, 'parrainage', NULL), ('exemple', 5, 100, 0, 'parrainage', NULL)")
    fichier = tmp_path / "env"
    fichier.write_text(f"DATABASE_URL={make_url(neon.url).set(database='postgres').render_as_string(hide_password=False)}\n")
    fichier.chmod(0o600)
    neon.oublier()
    p = subprocess.run([sys.executable, "-I", "scripts/droits_neon.py", str(fichier), neon.base, "megga", "lire"], capture_output=True,
                       text=True, cwd=RACINE, timeout=60)
    r = json.loads(p.stdout)
    assert p.returncode == 0 and r["proprietaire_conforme"] and r["recharges_en_double"] == 1, r
    assert migration.lecture_seule_par_defaut(neon.url) is False


def test_le_journal_de_pilotage_suit_la_migration_et_ecrit_le_compte_rendu(tmp_path, monkeypatch):
    import threading
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    etats = [
        # La migration précédente, déjà basculée et historisée : le journal ne la prend pas pour celle qu'il suit.
        {"id": "ancienne", "etape": "basculee", "lance": 1, "rapport": None, "historise": True},
        {"etape": "copie", "lance": None, "rapport": None, "historise": False},
        {"etape": "copie", "lance": 1, "rapport": None, "historise": False},
        {"etape": "verification", "lance": None, "rapport": None, "historise": False, "copie": {"lignes": 19, "ecarts": []}},
        {"etape": "basculee", "lance": 2, "rapport": None, "historise": True, "copie": {"lignes": 19, "ecarts": []}, "verification": {"ecarts": [], "comparees": 6}},
    ]
    vus, agents = [], []

    class Porte(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            vus.append(self.headers.get("authorization"))
            agents.append(self.headers.get("user-agent"))
            m = {"id": "x", **etats[min(len(vus) - 1, len(etats) - 1)]}
            corps = json.dumps({"recopie": {"migration": m}, "gel": {"depuis": 1}, "conteneur": False,
                                "migrations": [{"id": "ancienne", "ok": True}, {"id": "x", "ok": m["etape"] == "basculee"}]}).encode()
            self.send_response(200)
            self.send_header("content-length", str(len(corps)))
            self.end_headers()
            self.wfile.write(corps)

        def log_message(self, *_):
            pass

    serveur = ThreadingHTTPServer(("127.0.0.1", 0), Porte)
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    try:
        sortie = tmp_path / "cr.json"
        import importlib.util

        spec = importlib.util.spec_from_file_location("suivre", os.path.join(RACINE, "scripts", "suivre_migration.py"))
        suivre = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(suivre)
        monkeypatch.setattr(suivre.time, "sleep", lambda s: None)
        monkeypatch.setattr(sys, "stdin", __import__("io").StringIO("jeton-essai\n"))
        code = suivre.principal(["x", f"http://127.0.0.1:{serveur.server_address[1]}", "canari", "x", str(sortie), "60"])
    finally:
        serveur.shutdown()
    assert code == 0
    cr = json.loads(sortie.read_text())
    assert [j["etape"] for j in cr["journal"]] == [None, "copie", "copie", "verification", "basculee"]
    assert cr["verification"]["comparees"] == 6 and cr["historique"] == {"id": "x", "ok": True}
    assert set(vus) == {"Bearer jeton-essai"} and "jeton-essai" not in sortie.read_text()
    # Un user-agent nommé : Cloudflare refuse celui de urllib par défaut (erreur 1010, vu sur le banc le 29.11.2026).
    assert set(agents) == {"megga-suivre-migration"}


def test_le_tirage_au_hasard_ne_garde_que_ce_qu_il_tire():
    """Le réservoir : n clés distinctes, toutes de la table, chacune avec la même chance (en moyenne), en un passage."""
    import random

    tirees = migration.tirage(((i,) for i in range(10_000)), 100, random.Random(4))
    assert len(tirees) == 100 and len(set(tirees)) == 100 and all(0 <= k[0] < 10_000 for k in tirees)
    assert migration.tirage(((i,) for i in range(7)), 100, random.Random(4)) == [(i,) for i in range(7)]
    comptes = [0] * 10
    for graine in range(2000):
        for (k,) in migration.tirage(((i,) for i in range(10)), 3, random.Random(graine)):
            comptes[k] += 1
    assert all(500 < c < 700 for c in comptes), comptes  # 600 attendus chacune


def test_le_journal_de_pilotage_sort_quand_l_identifiant_n_apparait_pas(tmp_path, monkeypatch):
    import importlib.util
    import threading
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    class Porte(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            corps = json.dumps({"recopie": {"migration": {"id": "une-autre", "etape": "copie", "historise": False}}}).encode()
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
        monkeypatch.setattr(suivre.time, "sleep", lambda s: None)
        monkeypatch.setattr(suivre, "INCONNU_S", 0.0)
        monkeypatch.setattr(sys, "stdin", __import__("io").StringIO("jeton-essai\n"))
        code = suivre.principal(["x", f"http://127.0.0.1:{serveur.server_address[1]}", "canari", "mal-tape", str(tmp_path / "cr.json"), "3600"])
    finally:
        serveur.shutdown()
    assert code == 2


def test_le_scenario_du_banc_refuse_la_production_et_son_mot_de_passe(tmp_path):
    import importlib.util

    sys.path.insert(0, os.path.join(RACINE, "banc"))
    spec = importlib.util.spec_from_file_location("scenario4", os.path.join(RACINE, "banc", "scenario_phase4.py"))
    scenario = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(scenario)
    prod = tmp_path / "prod"
    prod.write_text("DATABASE_URL=postgresql://role:secret-prod@ep-prod-1.eu-central-1.aws.neon.tech/neondb\n")
    for contenu, raison in [("postgresql://role:secret-prod@ep-branche-2.eu-central-1.aws.neon.tech/x", "mot de passe"),
                            ("postgresql://role:autre@ep-prod-1-pooler.eu-central-1.aws.neon.tech/x", "production")]:
        f = tmp_path / "branche"
        f.write_text(f"DATABASE_URL={contenu}\n")
        with pytest.raises(SystemExit, match=raison):
            scenario.branche_sure(str(prod), str(f), "megga_estates")
    f.write_text("DATABASE_URL=postgresql://role:propre-a-la-branche@ep-branche-2.eu-central-1.aws.neon.tech/x\n")
    assert make_url(scenario.branche_sure(str(prod), str(f), "megga_estates")).database == "megga_estates"
