"""Les plans des requêtes d'un tour sous SQLite (plan de la base chez Cloudflare, 5.8) : aucune ne parcourt une table
entière ; et les index de 5.8 posés dans une base d'avant par la migration de la version 3, sur les deux moteurs."""

import threading

import pytest
from sqlalchemy import inspect, text

from noyau import stockage
from plans_du_tour import COMME_FSP, jouer, parcours, plans
from test_portabilite import MOTEURS, PG, nouvelle  # noqa: F401 (fixture)


def test_aucune_requete_d_un_tour_ne_parcourt_une_table(tmp_path, monkeypatch):
    """Des tours de bout en bout (webhook, Agno, nos tables, le fil relu, la mémoire), puis un passage des rappels : chaque
    instruction passe par EXPLAIN QUERY PLAN ; seules les recherches par index sont admises. Le catalogue de SQLite
    (sqlite_master, qu'Agno lit pour savoir si une table existe) n'est pas une table du client."""
    url = f"sqlite:///{tmp_path}/tour.db"
    resultat = plans(url, jouer(url, tours=3, monkeypatch=monkeypatch, reglages=COMME_FSP))
    assert len(resultat) >= 25  # le relevé a bien vu les tours
    fautes = [(p["sql"][:120], p["plan"]) for p in resultat if [l for l in parcours(p) if "sqlite_master" not in l]]
    assert fautes == []
    plan_de = {p["sql"]: " ".join(p["plan"]) for p in resultat}
    assert any("FROM megga_fil WHERE megga_fil.personne" in s and "ix_megga_fil_personne_quand" in p for s, p in plan_de.items())
    assert any("megga_rappels.quand <=" in s and "ix_megga_rappels_attente" in p for s, p in plan_de.items())


@pytest.mark.parametrize("genre", MOTEURS)
def test_la_version_3_remplace_les_index_d_une_base_d_avant(nouvelle, genre):
    url = nouvelle(genre)
    stockage.migrer(url)
    for classe in (stockage.Fil, stockage.Rappels, stockage.Journal):
        classe(url)
    e = stockage.moteur(url)
    schema = stockage.SCHEMA if genre == "postgres" else None
    prefixe = f'"{schema}".' if schema else ""
    ancien = (lambda t, c: f"ix_{schema}_{t}_{c}") if schema else (lambda t, c: f"ix_{t}_{c}")
    # La base telle que la laissait la version 2 : les index d'une colonne, sans ceux de 5.8.
    with e.begin() as c:
        for nom in ("ix_megga_fil_personne_quand", "ix_megga_rappels_attente", "ix_megga_journal_quand_genre"):
            c.execute(text(f'DROP INDEX {prefixe}"{nom}"'))
        for t, col in (("megga_fil", "personne"), ("megga_fil", "quand"), ("megga_rappels", "quand"), ("megga_journal", "quand")):
            c.execute(text(f'CREATE INDEX "{ancien(t, col)}" ON {prefixe}"{t}" ({col})'))
        c.execute(text(f"UPDATE {prefixe}megga_schema SET version = 2"))
    assert stockage.migrer(url) == stockage.SCHEMA_VERSION
    noms = {t: {i["name"] for i in inspect(e).get_indexes(t, schema=schema)} for t in ("megga_fil", "megga_rappels", "megga_journal")}
    assert noms == {"megga_fil": {"ix_megga_fil_personne_quand"},
                    "megga_rappels": {"ix_megga_rappels_attente", ancien("megga_rappels", "personne")},
                    "megga_journal": {"ix_megga_journal_quand_genre"}}
    assert stockage.migrer(url) == stockage.SCHEMA_VERSION  # rejouée sans effet
    # Les classes s'en servent comme avant.
    stockage.Fil(url).noter("+41790000000", "recu", "texte", "bonjour")
    assert stockage.Fil(url).messages("+41790000000")[0]["texte"] == "bonjour"


@PG
def test_la_migration_n_attend_pas_sans_fin_derriere_une_lecture_longue(nouvelle, monkeypatch):
    """Sous Postgres, la version 3 retire des index (DROP INDEX : un verrou exclusif sur la table). Derrière une lecture
    longue elle attendait sans limite, et toutes les requêtes de la table derrière elle. Passé le délai, elle échoue en
    entier : rien n'est changé, le démarrage échoue, et elle se rejoue au démarrage suivant."""
    url = nouvelle("postgres")
    stockage.migrer(url)
    stockage.Fil(url)
    e = stockage.moteur(url)
    with e.begin() as c:  # la base telle que la laissait la version 2 : l'index d'une colonne, que la version 3 retire
        c.execute(text('CREATE INDEX "ix_ai_megga_fil_personne" ON "ai"."megga_fil" (personne)'))
        c.execute(text('UPDATE "ai".megga_schema SET version = 2'))

    def etat():
        with e.connect() as c:
            version = c.execute(text('SELECT version FROM "ai".megga_schema')).scalar()
            return version, {i["name"] for i in inspect(c).get_indexes("megga_fil", schema="ai")}

    avant = etat()
    assert avant[0] == 2 and "ix_ai_megga_fil_personne" in avant[1]
    monkeypatch.setattr(stockage, "VERROU_MIGRATION", "300ms", raising=False)
    issue: dict = {}

    def migrer():
        try:
            issue["version"] = stockage.migrer(url)
        except Exception as err:  # remontée au fil principal
            issue["erreur"] = err

    fil = threading.Thread(target=migrer)
    lecteur = e.connect()
    lecteur.execute(text('SELECT count(*) FROM "ai"."megga_fil"'))  # une lecture longue : sa transaction garde la table
    fil.start()
    try:
        fil.join(10)
        attend = fil.is_alive()
        if not attend:
            assert etat() == avant, "rien n'est changé : ni la version, ni un index"
    finally:
        lecteur.close()
        fil.join(30)
    assert not attend, "la migration attend derrière la lecture longue, sans délai"
    assert isinstance(issue.get("erreur"), RuntimeError) and "verrou" in str(issue["erreur"]), issue
    # Au démarrage suivant, la lecture finie : la migration se rejoue en entier.
    assert stockage.migrer(url) == stockage.SCHEMA_VERSION and etat() == (stockage.SCHEMA_VERSION, {"ix_megga_fil_personne_quand"})
