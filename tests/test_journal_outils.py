"""Ce que le journal du conteneur garde des lignes d'Agno (noyau/journal.py) : leur texte écrit en dur, le nom de
l'outil, le modèle, les essais et la classe de l'erreur. Ce que l'outil rend au modèle ne change pas."""

import ast
import asyncio
import contextlib
import gc
import io
import json
import logging
import os
import pathlib
import runpy
import subprocess
import sys
import traceback
import warnings
import weakref
from types import SimpleNamespace

import agno
import pytest
from agno.agent import Agent, _default_tools, _storage
from agno.exceptions import ModelProviderError
from agno.models.fallback import FallbackConfig
from agno.models.message import Message
from agno.tools.function import Function, FunctionCall
from agno.utils import log as journal_agno
from agno.utils.functions import get_function_call
from rich.console import Console

import atelier.app  # noqa: F401  (principal, remplacé par la fixture)
import noyau.app  # noqa: F401
from noyau import journal
from test_accueil import ModeleScenario

# Des valeurs inventées, reconnaissables dans une sortie.
ADRESSE = "17 allée des Essais"
REFUS = "réponse inventée 4071"
ERREUR = f"{REFUS} pour {ADRESSE}"
NOMS = {"agno": "agent", "agno-team": "team", "agno-workflow": "workflow"}


def chercher_bien(adresse: str) -> str:
    """Cherche un bien."""
    raise ValueError(f"{REFUS} pour {adresse}")


async def chercher_bien_async(adresse: str) -> str:
    """Cherche un bien."""
    raise ValueError(f"{REFUS} pour {adresse}")


def lire_biens(adresse: str):
    """Lit des biens."""
    yield "un bien"
    raise ValueError(f"{REFUS} pour {adresse}")


def lire_fiche(adresse: str) -> str:
    """Lit une fiche."""
    return json.loads("{" + adresse)


async def lire_biens_async(adresse: str):
    """Lit des biens."""
    yield "un bien"
    raise ValueError(f"{REFUS} pour {adresse}")


def appel(outil, **reglages):
    f = Function.from_callable(outil)
    f.process_entrypoint()
    for nom, valeur in reglages.items():
        setattr(f, nom, valeur)
    return FunctionCall(function=f, arguments={"adresse": ADRESSE})


def executer(outil, **reglages):
    c = appel(outil, **reglages)
    return c, asyncio.run(c.aexecute()) if asyncio.iscoroutinefunction(outil) else c.execute()


def refaire_loggers(flux):
    """Les loggers d'Agno refaits par Agno (build_logger), leur sortie standard dans `flux`."""
    with contextlib.redirect_stdout(flux):
        for nom, genre in NOMS.items():
            lg = logging.getLogger(nom)
            lg.handlers = []
            lg.setLevel(logging.NOTSET)
            journal_agno.build_logger(nom, source_type=genre)


@pytest.fixture
def sortie(monkeypatch):
    """Ce qui sort des loggers d'Agno, relu. La règle n'est pas posée ; tout est rendu à la fin."""
    fabrique = logging.getLogRecordFactory()
    gardes = {nom: (logging.getLogger(nom).handlers, logging.getLogger(nom).level) for nom in (*NOMS, "httpx", "httpx2")}
    logging.setLogRecordFactory(logging.LogRecord)
    monkeypatch.setattr(journal, "_precedente", None)
    monkeypatch.setattr(traceback, "print_exc", journal._print_exc)
    monkeypatch.setattr(warnings, "formatwarning", warnings.formatwarning)
    monkeypatch.delenv("FORCE_COLOR", raising=False)
    flux = io.StringIO()
    for nom in ("logger", "agent_logger", "team_logger", "workflow_logger", "log_tracebacks"):
        monkeypatch.setattr(journal_agno, nom, getattr(journal_agno, nom))
    journal_agno.use_agent_logger()
    refaire_loggers(flux)
    yield flux
    logging.setLogRecordFactory(fabrique)
    for nom, (sorties, niveau) in gardes.items():
        logging.getLogger(nom).handlers = sorties
        logging.getLogger(nom).setLevel(niveau)


@pytest.fixture
def lance(monkeypatch, sortie):
    """Le noyau lancé par son entrée (python -m noyau), sans service au bout."""
    monkeypatch.setattr("noyau.app.principal", lambda: None)
    monkeypatch.setenv("MEGGA_SERVICE", "")
    sys.modules.pop("noyau.__main__", None)
    runpy.run_module("noyau", run_name="__main__")
    return sortie


def origine(outil, rang):
    """L'endroit d'une ligne de `outil`, comme le journal l'écrit."""
    return f"tests/test_journal_outils.py:{outil.__code__.co_firstlineno + rang}"


def sans_valeurs(texte):
    return not any(v in texte for v in (ADRESSE, "Essais", REFUS, "4071", "Traceback", "raise "))


def lignes(flux):
    """Les lignes sorties, sans leur niveau ; aucune ne porte une valeur."""
    texte = flux.getvalue()
    assert sans_valeurs(texte), texte
    return [ligne.partition(" ")[2].strip() for ligne in texte.splitlines()]


# Un outil en échec


@pytest.mark.parametrize("outil", [chercher_bien, chercher_bien_async])
@pytest.mark.parametrize("choisir", ["use_agent_logger", "use_team_logger", "use_workflow_logger"])
def test_un_outil_en_echec(lance, outil, choisir):
    getattr(journal_agno, choisir)()
    c, r = executer(outil)
    assert (r.status, r.error, c.error) == ("failure", ERREUR, ERREUR)
    premiere, seconde = lignes(lance)
    assert premiere == f"Could not run function {outil.__name__}: ValueError"
    assert seconde.endswith(f"{origine(outil, 2)} ValueError")  # l'endroit d'où vient l'erreur


@pytest.mark.parametrize("outil", [chercher_bien, chercher_bien_async])
def test_un_tour_d_agent(lance, outil):
    modele = ModeleScenario(etapes=[[(outil.__name__, {"adresse": ADRESSE})], "Je regarde autrement."])
    agent = Agent(model=modele, tools=[outil], telemetry=False)
    r = asyncio.run(agent.arun("Bonjour")) if asyncio.iscoroutinefunction(outil) else agent.run("Bonjour")
    assert r.content == "Je regarde autrement."
    assert [m.content for m in modele.vus[-1] if m.role == "tool"] == [ERREUR]
    assert lignes(lance)[0] == f"Could not run function {outil.__name__}: ValueError"


@pytest.mark.parametrize("outil", [chercher_bien, chercher_bien_async])
def test_le_texte_rendu_au_modele_est_le_meme(sortie, outil):
    avant_appel, avant = executer(outil)  # le même appel, avant la pose
    journal.poser()
    apres_appel, apres = executer(outil)
    assert apres == avant and apres_appel.error == avant_appel.error == ERREUR


def test_une_erreur_venue_d_une_bibliotheque(lance):
    """L'endroit est celui de notre code, là où il appelle la bibliothèque."""
    executer(lire_fiche)
    premiere, seconde = lignes(lance)
    assert premiere == "Could not run function lire_fiche: JSONDecodeError"
    assert seconde.endswith(f"{origine(lire_fiche, 2)} JSONDecodeError")


def test_les_variables_d_un_outil_partent_avec_lui(lance):
    """La lecture d'une ligne ne garde rien : ce que tenait l'outil est libéré dès la fin de l'appel."""
    class Photo(bytearray):
        pass

    photos = []

    def lire_photo(adresse: str) -> str:
        photo = Photo(1000)
        photos.append(weakref.ref(photo))
        raise ValueError(ERREUR)

    gc.disable()
    try:
        for _ in range(3):
            executer(lire_photo)
        assert [p() for p in photos] == [None] * 3
    finally:
        gc.enable()


@pytest.mark.parametrize("service,module", [("", "noyau.app"), ("atelier", "atelier.app"), ("pilote", "pilote.service")])
def test_la_vraie_sortie_du_processus(service, module):
    """python -m noyau, dans son propre processus, pour les trois services : seul le service au bout est remplacé."""
    code = f"""
import importlib, logging, runpy
def principal():
    logging.basicConfig(level=logging.INFO)
    from agno.tools.function import Function, FunctionCall
    def chercher_bien(adresse: str) -> str:
        raise ValueError({REFUS!r} + adresse)
    f = Function.from_callable(chercher_bien)
    f.process_entrypoint()
    assert FunctionCall(function=f, arguments={{"adresse": {ADRESSE!r}}}).execute().error == {REFUS + ADRESSE!r}
    logging.getLogger("megga").warning("le service a tourné")
importlib.import_module({module!r}).principal = principal
runpy.run_module("noyau", run_name="__main__")
"""
    racine = str(pathlib.Path(__file__).resolve().parent.parent)
    env = {k: v for k, v in os.environ.items() if k != "FORCE_COLOR"} | {"MEGGA_SERVICE": service, "PYTHONPATH": racine, "PYTHONUTF8": "1"}
    p = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, encoding="utf-8", cwd=racine, env=env, timeout=120)
    assert p.returncode == 0, p.stderr
    assert "WARNING Could not run function chercher_bien: ValueError\n" in p.stdout
    assert sans_valeurs(p.stdout + p.stderr), p.stdout + p.stderr
    assert "WARNING:megga:le service a tourné" in p.stderr


# Les loggers et les sorties qu'Agno refait ou remplace


def test_des_loggers_refaits(lance):
    refaire_loggers(lance)
    executer(chercher_bien)
    assert lignes(lance)[0] == "Could not run function chercher_bien: ValueError"


def test_une_autre_sortie(lance):
    """La sortie des terminaux (Rich), posée après coup."""
    sortie_rich = journal_agno.ColoredRichHandler(console=Console(file=lance, width=200), show_time=False, source_type="agent")
    logging.getLogger("agno").handlers = [sortie_rich]
    executer(chercher_bien)
    assert sans_valeurs(lance.getvalue()) and "chercher_bien: ValueError" in lance.getvalue()


def test_un_logger_choisi_par_configure(lance):
    """Le logger donné à Agno porte un autre nom : la ligne vient quand même d'Agno."""
    choisi = logging.Logger("megga.choisi")
    choisi.addHandler(logging.StreamHandler(lance))
    journal_agno.configure_agno_logging(custom_default_logger=choisi, enable_log_tracebacks=True)
    executer(chercher_bien)
    assert sans_valeurs(lance.getvalue()), lance.getvalue()
    assert lance.getvalue().splitlines()[0] == "Could not run function chercher_bien: ValueError"


def test_avec_les_traces_demandees(lance):
    journal_agno.set_log_tracebacks(True)
    executer(chercher_bien)
    assert lignes(lance)[0] == "Could not run function chercher_bien: ValueError"


def test_un_enfant_des_loggers_d_agno(lance):
    try:
        chercher_bien(ADRESSE)
    except ValueError as e:
        logging.getLogger("agno.enfant").error(f"lecture impossible : {e}")
        logging.getLogger("agno.enfant").exception("lecture de %s", ADRESSE, stack_info=True)
    assert lignes(lance) == ["lecture impossible : ValueError", "lecture de %s (ValueError)"]


# Les autres lignes d'Agno


@pytest.mark.parametrize("arguments,ligne", [
    (f'{{"adresse": "{ADRESSE}"', "Unable to decode function arguments: … Error: SyntaxError"),
    (f'["{ADRESSE}"]', "Function arguments are not a valid JSON object: …"),  # hors de tout except
])
def test_des_arguments_illisibles(lance, arguments, ligne):
    c = get_function_call("chercher_bien", arguments, functions={"chercher_bien": Function.from_callable(chercher_bien)})
    assert c.error
    assert lignes(lance) == [ligne]


def test_un_outil_inconnu(lance):
    """Le nom vient du modèle : il n'est pas gardé."""
    assert get_function_call(ADRESSE, "{}", functions={}) is None
    assert lignes(lance) == ["Function … not found"]


@pytest.mark.parametrize("crochet", ["pre_hook", "post_hook"])
@pytest.mark.parametrize("asynchrone", [False, True])
def test_un_crochet_en_echec(lance, crochet, asynchrone):
    def crocheter():
        raise ValueError(ERREUR)

    async def crocheter_async():
        raise ValueError(ERREUR)

    async def outil(adresse: str) -> str:
        return "fait"

    def outil_direct(adresse: str) -> str:
        return "fait"

    _, r = executer(outil if asynchrone else outil_direct, **{crochet: crocheter_async if asynchrone else crocheter})
    assert r.status == "success"
    assert lignes(lance)[0] == f"Error in {crochet.replace('_', '-')} callback: ValueError"


@pytest.mark.parametrize("outil", [lire_biens, lire_biens_async])
def test_un_outil_qui_rend_au_fil_de_l_eau(lance, outil):
    modele = ModeleScenario(etapes=[[(outil.__name__, {"adresse": ADRESSE})], "Je regarde autrement."])
    agent = Agent(model=modele, tools=[outil], telemetry=False)
    r = asyncio.run(agent.arun("Bonjour")) if outil is lire_biens_async else agent.run("Bonjour")
    assert r.content == "Je regarde autrement."
    assert any(ligne.endswith(f"for {outil.__name__}: ValueError") for ligne in lignes(lance))


class ModeleEnPanne(ModeleScenario):
    def _repondre(self, messages):
        raise ModelProviderError(ERREUR, status_code=self.statut, model_id=self.id)


def en_panne(nom, statut, **reglages):
    m = ModeleEnPanne(id=nom, **reglages)
    m.statut = statut
    return m


def test_un_modele_en_panne(lance):
    """Le modèle, l'essai et le statut restent ; le texte du fournisseur, non."""
    agent = Agent(model=en_panne("modele-a", 503, retries=1, delay_between_retries=0), telemetry=False,
                  fallback_config=FallbackConfig(on_error=[en_panne("modele-b", 400)]))
    r = asyncio.run(agent.arun("Bonjour"))
    assert ERREUR in str(r.content)
    vues = lignes(lance)
    for attendue in ("Model provider error (attempt 1/2): ModelProviderError 503. Retrying in 0s...: ModelProviderError 503",
                     "Model provider error after 2 attempts: ModelProviderError 503",
                     "Primary model 'modele-a' failed. Trying fallback models...: ModelProviderError 503",
                     "Trying fallback model 1/1: modele-b",  # sans erreur à elle, la ligne n'en nomme pas
                     "Non-retryable model provider error: ModelProviderError 400"):
        assert attendue in vues, vues


def test_une_ligne_du_modele_de_secours(lance):
    """Le secours tourne pendant qu'Agno traite l'erreur du premier modèle : ses lignes ne la reprennent pas."""
    secours = ModeleScenario(etapes=[[("outil_inconnu", {})], "Je regarde autrement."])
    agent = Agent(model=en_panne("modele-a", 503), tools=[chercher_bien], telemetry=False,
                  fallback_config=FallbackConfig(on_error=[secours]))
    assert asyncio.run(agent.arun("Bonjour")).content == "Je regarde autrement."
    assert "Function … not found" in lignes(lance)


@pytest.mark.parametrize("traces", [False, True])
def test_une_ligne_ecrite_pendant_l_erreur_d_un_appelant(lance, traces):
    """Elle ne nomme pas cette erreur, traces demandées ou non."""
    journal_agno.set_log_tracebacks(traces)

    def aide():
        journal_agno.log_warning("une ligne")

    try:
        raise ValueError(ERREUR)
    except ValueError:
        aide()
    assert lignes(lance) == ["une ligne"]


def test_le_statut_d_un_fournisseur_de_modeles(lance):
    try:
        raise ModelProviderError(ERREUR, status_code=503)
    except ModelProviderError as e:
        journal_agno.log_error(f"API error (status {e.status_code}): {e}")
    assert lignes(lance) == ["API error (status 503): ModelProviderError 503"]


def test_le_nom_porte_par_un_message(lance):
    """self.name n'est gardé que pour un outil."""
    Message(role="user", name=ADRESSE, content=ERREUR).log(level="info")
    assert "Name: …" in lignes(lance)


def test_une_ligne_ecrite_au_niveau_d_un_module(lance, tmp_path):
    """Les variables du module sont les siennes : la lecture de la ligne les laisse en place."""
    module = tmp_path / "module.py"
    module.write_text("from agno.utils.log import log_warning\navant = 1\nlog_warning('une ligne')\napres = avant\n")
    assert runpy.run_path(str(module))["apres"] == 1
    assert lignes(lance) == ["une ligne"]


def test_un_document_ajoute_au_savoir(lance):
    pytest.importorskip("agno.knowledge.reader.text_reader")
    agent = SimpleNamespace(knowledge=SimpleNamespace(insert=lambda **k: None))
    _default_tools.add_to_knowledge(agent, query=ADRESSE, result=REFUS)
    assert lignes(lance) == ["Adding document to Knowledge: …: …"]


def test_une_trace_imprimee_par_agno(lance):
    """traceback.print_exc, appelé par Agno, suit la même règle : ici, une session que la base refuse."""
    def refuser(session):
        raise ValueError(ERREUR)

    with contextlib.redirect_stderr(lance):
        assert _storage.upsert_session(SimpleNamespace(db=SimpleNamespace(upsert_session=refuser)), None) is None
    texte = lance.getvalue()
    assert sans_valeurs(texte), texte
    imprimee, ecrite = texte.splitlines()
    assert imprimee.endswith(f"{origine(refuser, 1)} (ValueError)")
    assert ecrite == "WARNING Error upserting session into db: ValueError"


def test_une_trace_imprimee_ailleurs_ne_change_pas(lance):
    try:
        chercher_bien(ADRESSE)
    except ValueError:
        with contextlib.redirect_stderr(lance):
            traceback.print_exc()
    assert "Traceback" in lance.getvalue() and ERREUR in lance.getvalue()


def test_les_valeurs_gardees_sont_celles_d_agno():
    """Une version d'Agno qui écrit autrement une valeur gardée se voit ici, pas dans un journal devenu muet."""
    dossier = pathlib.Path(agno.__file__).parent
    ECRIVENT = ("log_info", "log_warning", "log_error", "log_exception")
    inserees = set()
    for chemin in [*(dossier / "agent").glob("*.py"), *(dossier / "tools").glob("*.py"), *(dossier / "models").glob("*.py"),
                   dossier / "models/anthropic/claude.py"]:
        for n in ast.walk(ast.parse(chemin.read_text(encoding="utf-8"))):
            if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id in ECRIVENT and n.args:
                inserees |= {expression for _, expression in journal._decouper(n.args[0])}
    assert set(journal.GARDEES) <= inserees


# Ce qui ne change pas, et les pannes


def test_poser_deux_fois_ne_change_rien(lance):
    fabrique, imprimer = logging.getLogRecordFactory(), traceback.print_exc
    journal.poser()
    assert logging.getLogRecordFactory() is fabrique and traceback.print_exc is imprimer
    executer(chercher_bien)
    assert len(lignes(lance)) == 2


def test_la_fabrique_deja_en_place_reste(sortie):
    """Elle fait toujours les enregistrements, et reçoit la ligne déjà faite."""
    vus = []

    def deja_la(name, level, fn, lno, msg, args, exc_info, func=None, sinfo=None, **kw):
        vus.append((name, msg, args, exc_info))
        r = logging.LogRecord(name, level, fn, lno, msg, args, exc_info, func, sinfo, **kw)
        r.marque = "gardée"
        return r

    logging.setLogRecordFactory(deja_la)
    journal.poser()
    executer(chercher_bien)
    assert vus[0] == ("agno", "Could not run function chercher_bien: ValueError", (), None)
    assert logging.getLogger("megga").makeRecord("megga", 20, "x.py", 1, "bonjour", (), None).marque == "gardée"


@pytest.mark.parametrize("nom", ["megga", "megga.stockage", "uvicorn.error"])
def test_les_autres_loggers(lance, nom):
    """Le même message, l'erreur à la fin au lieu de sa trace (test_journal_erreurs.py)."""
    try:
        chercher_bien(ADRESSE)
    except ValueError:
        exc = sys.exc_info()
    r = logging.getLogger(nom).makeRecord(nom, logging.ERROR, __file__, 12, "échec pour %s", (ADRESSE,), exc, "fonction")
    assert (r.name, r.args, r.exc_info, r.lineno, r.funcName) == (nom, (ADRESSE,), None, 12, "fonction")
    assert r.getMessage().startswith(f"échec pour {ADRESSE} : ValueError (") and r.getMessage().endswith(f"{origine(chercher_bien, 2)})")


def test_un_enregistrement_sans_nom(lance):
    assert logging.makeLogRecord({"msg": "repris"}).getMessage() == "repris"


@pytest.mark.parametrize("piece", ["_lire", "_morceaux", "_valeur"])
def test_une_panne_de_la_regle_n_arrete_rien(lance, monkeypatch, piece):
    """Le tour va au bout, le modèle lit la même erreur, et la ligne ne garde que la classe."""
    def casser(*a):
        raise RuntimeError(f"panne en lisant {ADRESSE}")

    monkeypatch.setattr(journal, piece, casser)
    modele = ModeleScenario(etapes=[[("chercher_bien", {"adresse": ADRESSE})], "Je regarde autrement."])
    assert Agent(model=modele, tools=[chercher_bien], telemetry=False).run("Bonjour").content == "Je regarde autrement."
    assert [m.content for m in modele.vus[-1] if m.role == "tool"] == [ERREUR]
    assert set(lignes(lance)) == {"ligne d'Agno non lue ValueError"}


def test_sans_le_source_d_agno(lance, monkeypatch):
    """Sans le source, le texte en dur manque : l'endroit d'où vient l'erreur et sa classe restent."""
    journal._morceaux.cache_clear()
    monkeypatch.setattr(journal.linecache, "getlines", lambda *a: [])
    executer(chercher_bien)
    journal._morceaux.cache_clear()
    for ligne in lignes(lance):
        assert ligne.endswith(f"{origine(chercher_bien, 2)} (ValueError)")
