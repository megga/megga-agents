"""Ce que le journal du conteneur garde d'une erreur hors des lignes d'Agno (noyau/journal.py) : sa classe, son statut, sa
cause et l'endroit. Les textes rendus aux personnes, au modèle et à la console ne changent pas."""

import ast
import asyncio
import errno
import io
import json
import logging
import os
import pathlib
import re
import socket
import ssl
import subprocess
import sys
import traceback
import urllib.error
import warnings
from types import SimpleNamespace

import httpx
import pytest
from fastapi import APIRouter, FastAPI, HTTPException
from sqlalchemy.exc import IntegrityError, OperationalError

from atelier import accueil, routes_stripe, suivi_stripe
from atelier.porte import PorteErreur
from atelier.stripe import StripeErreur
from noyau import journal, sauvegarde, stockage
from noyau.agent import contexte_du_tour
from noyau.base_locale import RecopieNonConfirmee
from noyau.config import Voix
from noyau.dictee import JetonRefuse, jeton
from noyau.voix import Voie
from noyau.whatsapp import Expediteur, PanneMeta, depart_incertain
from packs.immobilier import annonces
from packs.immobilier.acces import Acces
from packs.immobilier.catalogue import Catalogue
from packs.immobilier.gestion import GestionErreur
from packs.immobilier.marche import Marche, Portails
from pilote import image as images
from pilote.service import RAISONS, Installation, Pilote, PiloteErreur
from test_journal_outils import ADRESSE, ERREUR, REFUS, lance, sans_valeurs, sortie  # noqa: F401
from test_lot6_pilote import CLE_INSTALLATION

RACINE = pathlib.Path(__file__).resolve().parent.parent
ICI = "/".join(pathlib.Path(__file__).resolve().parts[-3:])  # ce fichier, comme le journal l'écrit


def levee(e, cause=None):
    """`e`, levée puis attrapée : elle a une trace."""
    try:
        raise e from cause
    except BaseException as x:
        return x


def ou(e):
    """L'endroit où `e` a été levée dans ce fichier."""
    return f"{ICI}:{e.__traceback__.tb_lineno}"


def reponse(statut):
    return httpx.Response(statut, json={"erreur": ERREUR}, request=httpx.Request("GET", f"https://service.exemple/biens?adresse={ADRESSE}"))


@pytest.fixture
def ecrit(lance):  # noqa: F811
    """Ce qu'écrivent tous les loggers du processus, la règle posée, au format du conteneur."""
    racine, sortie_ = logging.getLogger(), logging.StreamHandler(lance)
    sortie_.setFormatter(logging.Formatter(logging.BASIC_FORMAT))
    niveau = racine.level
    racine.addHandler(sortie_)
    racine.setLevel(logging.INFO)
    yield lance
    racine.removeHandler(sortie_)
    racine.setLevel(niveau)


# La description d'une erreur


class DeuxTextes(Exception):
    statut = "503"
    status_code = True


@pytest.mark.parametrize("e,description", [
    (ValueError(ERREUR), "ValueError"),
    (GestionErreur(404, ERREUR), "GestionErreur 404"),
    (StripeErreur(402, ERREUR), "StripeErreur 402"),
    (PorteErreur(0, ERREUR), "PorteErreur 0"),  # sans réponse
    (httpx.HTTPStatusError(ERREUR, request=reponse(503).request, response=reponse(503)), "HTTPStatusError 503"),
    (httpx.ConnectTimeout(ERREUR), "ConnectTimeout"),  # ni réponse, ni requête
    (HTTPException(400, ERREUR), "HTTPException 400"),
    (DeuxTextes(ERREUR), "DeuxTextes"),  # ni un texte, ni un booléen n'est un statut
    (OSError(errno.ENOSPC, ERREUR), "OSError ENOSPC"),
    (FileNotFoundError(errno.ENOENT, ERREUR, ADRESSE), "FileNotFoundError ENOENT"),
    (OSError(ERREUR), "OSError"),
    (socket.gaierror(8, ERREUR), "gaierror"),  # ses numéros ne sont pas ceux du système
    (ssl.SSLError(1, ERREUR), "SSLError"),
], ids=lambda x: x if isinstance(x, str) else "")
def test_la_classe_et_le_statut(e, description):
    assert journal.decrire(e) == description


def test_l_endroit_et_la_cause():
    e = levee(ValueError(ERREUR))
    assert journal.decrire(e) == f"ValueError ({ou(e)})"
    e = levee(GestionErreur(0, ERREUR), httpx.ReadTimeout(ERREUR))
    assert journal.decrire(e) == f"GestionErreur 0 (ReadTimeout, {ou(e)})"


def test_l_endroit_est_celui_de_notre_code():
    """Le dernier appel dans notre code, même si l'erreur naît plus loin, dans une bibliothèque."""
    with pytest.raises(FileNotFoundError) as x:
        Catalogue("demo:absente")
    assert re.fullmatch(r"FileNotFoundError ENOENT \(packs/immobilier/catalogue\.py:\d+\)", journal.decrire(x.value))
    try:
        json.loads("{" + ADRESSE)
    except json.JSONDecodeError as x:
        assert journal.decrire(x) == f"JSONDecodeError ({ou(x)})"
        x.__traceback__ = x.__traceback__.tb_next  # attrapée dans la bibliothèque, sans passer par notre code
        assert re.fullmatch(r"JSONDecodeError \(python3\.\d+/json/decoder\.py:\d+\)", journal.decrire(x))


def test_une_erreur_de_la_base():
    class UniqueViolation(Exception):
        diag = SimpleNamespace(constraint_name="megga_contacts_pkey", message_detail=ERREUR)

    e = IntegrityError(f"INSERT {ADRESSE}", {"personne": ADRESSE}, UniqueViolation(ERREUR))
    assert journal.decrire(e) == stockage.message(e) == stockage.genre(e) == "IntegrityError (UniqueViolation, megga_contacts_pkey)"
    e = levee(e, e.orig)
    assert stockage.message(e) == f"IntegrityError (UniqueViolation, megga_contacts_pkey, {ou(e)})"


def test_la_description_ne_leve_jamais():
    class Illisible(Exception):
        def __getattribute__(self, nom):
            raise RuntimeError(ERREUR)

    assert journal.decrire(Illisible()) == "Illisible"


# Les lignes de tous les loggers


@pytest.mark.parametrize("nom", ["megga", "uvicorn.error", "sqlalchemy.pool"])
def test_une_erreur_donnee_a_une_ligne(ecrit, nom):
    e, log = levee(StripeErreur(402, ERREUR)), logging.getLogger(nom)
    dit = f"StripeErreur 402 ({ou(e)})"
    log.error("échec de %s : %s", "exemple", e)
    log.error("échec : %r", e)
    log.error("échec : %(erreur)s", {"erreur": e})
    log.error("échecs : %s", [e])
    log.error(e)
    log.error("échec à 100 %", exc_info=e, stack_info=True)
    log.error("échec de %s à 100 %%", "exemple", exc_info=e)
    log.error("échec : %s", e, exc_info=e)
    try:
        raise ValueError(ERREUR)
    except ValueError as x:
        suivante = f"ValueError ({ou(x)})"
        log.exception("échec\n")
    sorties = ecrit.getvalue()
    assert sans_valeurs(sorties), sorties
    assert sorties.splitlines() == [f"ERROR:{nom}:{x}" for x in (
        f"échec de exemple : {dit}", f"échec : '{dit}'", f"échec : {dit}", f"échecs : ['{dit}']", dit, f"échec à 100 % : {dit}",
        f"échec de exemple à 100 % : {dit}", f"échec : {dit}", f"échec : {suivante}")]


def test_une_trace_deja_mise_en_texte(ecrit):
    """uvicorn écrit celle que Starlette lui donne en traitant l'erreur : la description de cette erreur la remplace."""
    try:
        raise ValueError(ERREUR) from KeyError(ADRESSE)  # une cause jamais levée : son texte vient avant la trace
    except ValueError as x:
        dit = f"ValueError (KeyError, {ou(x)})"
        logging.getLogger("uvicorn.error").error(traceback.format_exc())
        logging.getLogger("megga").error("suite : %s", traceback.format_exc())
        logging.getLogger("megga").error("suite : %s", "".join(traceback.format_exception(levee(KeyError(ADRESSE)))))  # celle d'une autre
    assert ecrit.getvalue().splitlines() == [f"ERROR:uvicorn.error:{dit}", f"ERROR:megga:suite : {dit}", "ERROR:megga:suite : …"]


@pytest.mark.parametrize("nom", ["megga", "megga.stockage", "uvicorn.error", "asyncio"])
@pytest.mark.parametrize("message,args", [
    ("échec pour %s, %d essais", (ADRESSE, 2)), ("sans valeur", ()), ("sur %(n)d", ({"n": 2},)), (12, ()), ("socket.send() raised exception.", ())])
def test_une_ligne_sans_erreur_ne_change_pas(ecrit, nom, message, args):
    """Ni ce qu'elle dit, ni l'endroit ; une erreur qu'un appelant traite pendant ce temps n'y entre pas."""
    nu = logging.LogRecord(nom, logging.WARNING, __file__, 12, message, args, None, "fonction")
    try:
        raise ValueError(ERREUR)
    except ValueError:
        r = logging.getLogger(nom).makeRecord(nom, logging.WARNING, __file__, 12, message, args, None, "fonction")
    assert (r.msg, r.args, r.getMessage(), r.lineno, r.funcName) == (nu.msg, nu.args, nu.getMessage(), 12, "fonction")
    assert type(r.msg) is type(message) and r.exc_info is None


@pytest.mark.parametrize("module", ["httpx", "httpx2"])
def test_l_adresse_d_une_requete(ecrit, module):
    client = pytest.importorskip(module)
    with client.Client(transport=client.MockTransport(lambda r: client.Response(200, json={}))) as c:
        assert c.get("https://service.exemple/biens", params={"adresse": ADRESSE}).status_code == 200
    logging.getLogger(module).warning("autre ligne")
    assert ecrit.getvalue().splitlines() == [f"WARNING:{module}:autre ligne"]


def test_une_tache_dont_le_groupe_est_fini(ecrit):
    """Le message d'asyncio nomme la tâche par son repr, qui porte l'erreur."""
    async def chercher_bien():
        raise ValueError(ERREUR)

    async def essai():
        t = asyncio.create_task(chercher_bien())
        await asyncio.wait([t])
        asyncio.get_running_loop().call_exception_handler(
            {"message": f"Task {t!r} has errored out but its parent task is already completed", "exception": t.exception(), "task": t})
        return t.exception()

    lieu = traceback.extract_tb(asyncio.run(essai()).__traceback__)[-1].lineno
    nom = "test_une_tache_dont_le_groupe_est_fini.<locals>.chercher_bien"
    assert ecrit.getvalue() == f"ERROR:asyncio:Task ({nom}) : ValueError ({ICI}:{lieu})\n"


@pytest.mark.parametrize("capture", [False, True])
def test_un_avertissement(ecrit, capture):
    """La catégorie et l'endroit, sur la sortie d'erreur comme par logging.captureWarnings."""
    logging.captureWarnings(capture)
    try:
        ligne = warnings.formatwarning(UserWarning(ERREUR), UserWarning, f"/app/{ICI}", 12, f"lire({ADRESSE!r})")
        if capture:
            warnings.showwarning(UserWarning(ERREUR), UserWarning, f"/app/{ICI}", 12)
            assert ecrit.getvalue().strip() == f"WARNING:py.warnings:{ligne}".strip()
    finally:
        logging.captureWarnings(False)
    assert ligne == f"UserWarning ({ICI}:12)\n"


def test_une_panne_de_la_regle(ecrit, monkeypatch):
    """La ligne dit d'où elle vient, sans aucune valeur, et l'appel va au bout."""
    def casser(*a):
        raise RuntimeError(f"panne en lisant {ADRESSE}")

    monkeypatch.setattr(journal, "decrire", casser)
    logging.getLogger("megga").error("échec de %s : %s", ADRESSE, ValueError(ERREUR))
    logging.getLogger("megga").error("échec", exc_info=ValueError(ERREUR))
    sorties = ecrit.getvalue()
    assert sans_valeurs(sorties), sorties
    assert all(re.fullmatch(rf"ERROR:megga:ligne non lue \({ICI}:\d+\)", x) for x in sorties.splitlines()) and sorties.count("\n") == 2


# Le processus entier : uvicorn, asyncio et les avertissements

SERVICE = f"""
import importlib, runpy
ADRESSE, REFUS = {ADRESSE!r}, {REFUS!r}


def principal():
    import asyncio, contextlib, gc, logging, socket
    import httpx, pydantic, uvicorn
    from fastapi import FastAPI

    logging.basicConfig(level=logging.INFO)

    def chercher_bien(adresse: str):
        raise ValueError(REFUS + adresse)

    async def chercher_plus_tard(adresse):
        chercher_bien(adresse)

    async def attendre(adresse):
        await asyncio.Event().wait()

    @contextlib.asynccontextmanager
    async def en_echec_au_demarrage(app):
        chercher_bien(ADRESSE)
        yield

    @contextlib.asynccontextmanager
    async def en_echec_a_l_arret(app):
        yield
        chercher_bien(ADRESSE)

    def serveur(port=0, vie=None):
        app = FastAPI(lifespan=vie)
        app.get("/biens")(chercher_bien)
        return uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, access_log=False))

    async def servir():
        s = serveur(vie=en_echec_a_l_arret)
        tache = asyncio.create_task(s.serve())
        while not s.started:
            await asyncio.sleep(0.01)
        async with httpx.AsyncClient() as c:
            port = s.servers[0].sockets[0].getsockname()[1]
            r = await c.get(f"http://127.0.0.1:{{port}}/biens", params={{"adresse": ADRESSE}})
        assert (r.status_code, r.text) == (500, "Internal Server Error")
        s.should_exit = True
        await tache
        with socket.socket() as pris:
            pris.bind(("127.0.0.1", 0))
            pris.listen()
            for s in (serveur(vie=en_echec_au_demarrage), serveur(pris.getsockname()[1])):
                with contextlib.suppress(SystemExit):
                    await s.serve()
        for f in (chercher_plus_tard, attendre):
            asyncio.create_task(f(ADRESSE))
            await asyncio.sleep(0.05)
            gc.collect()
        asyncio.get_running_loop().call_soon(chercher_bien, ADRESSE)
        await asyncio.sleep(0.05)

    asyncio.run(servir())

    class Bien(pydantic.BaseModel):
        surface: int

    assert ADRESSE in Bien.model_construct(surface=ADRESSE).model_dump_json()
    logging.getLogger("megga").warning("le service a tourné")


importlib.import_module(MODULE).principal = principal
runpy.run_module("noyau", run_name="__main__")
"""


@pytest.mark.parametrize("service,module", [("", "noyau.app"), ("atelier", "atelier.app"), ("pilote", "pilote.service")])
def test_la_sortie_du_processus(service, module):
    """python -m noyau pour les trois services : seul le service au bout est remplacé."""
    env = {k: v for k, v in os.environ.items() if k != "FORCE_COLOR"} | {"MEGGA_SERVICE": service, "PYTHONPATH": str(RACINE), "PYTHONUTF8": "1"}
    p = subprocess.run([sys.executable, "-c", f"MODULE = {module!r}\n{SERVICE}"], capture_output=True, text=True, encoding="utf-8",
                       cwd=RACINE, env=env, timeout=120)
    assert p.returncode == 0, p.stderr
    assert sans_valeurs(p.stdout + p.stderr) and "biens" not in p.stderr, p.stdout + p.stderr
    dit = re.escape("ValueError (<string>:") + r"\d+\)"
    place = r"principal\.<locals>\."
    for attendue in (rf"ERROR: +Exception in ASGI application : {dit}",  # la route
                     rf"ERROR: +{dit}\nERROR: +Application shutdown failed\. Exiting\.",
                     rf"ERROR: +{dit}\nERROR: +Application startup failed\. Exiting\.",
                     r"ERROR: +OSError EADDRINUSE \(python3\.\d+/asyncio/base_events\.py:\d+\)",  # le port déjà pris
                     rf"ERROR:asyncio:Task exception was never retrieved \({place}chercher_plus_tard\) : {dit}",
                     rf"ERROR:asyncio:Task was destroyed but it is pending! \({place}attendre\)",
                     rf"ERROR:asyncio:Exception in callback : {dit}",
                     r"UserWarning \(site-packages/pydantic/main\.py:\d+\)",  # Pydantic, une valeur d'un autre type que son champ
                     "WARNING:megga:le service a tourné"):
        assert re.search(rf"^{attendue}$", p.stderr, re.M), (attendue, p.stderr)


# Le statut des services, hors du texte de l'erreur


def client(statut):
    return httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(statut, text=ERREUR)))


@pytest.mark.parametrize("statut,classe", [(400, RuntimeError), (502, PanneMeta)])
def test_le_statut_de_meta(statut, classe, tmp_path):
    exp = Expediteur("jeton", "123", "v24.0", client=client(statut))
    for appel, texte, attendue in ((exp.texte("+41790000001", "Bonjour"), f"Meta {statut} {ERREUR}", classe),
                                   (exp.vocal("+41790000001", b"son", True), f"Meta dépôt {statut} {ERREUR}", RuntimeError),
                                   (exp.televerser(b"photo", "image/jpeg", "a.jpg"), f"Meta dépôt {statut} {ERREUR}", RuntimeError),
                                   (exp.telecharger("m1"), f"Meta média {statut}", RuntimeError),
                                   (exp.telecharger_vers("m1", tmp_path / "m1"), f"Meta média {statut}", RuntimeError)):
        with pytest.raises(RuntimeError) as x:
            asyncio.run(appel)
        assert (type(x.value), str(x.value), getattr(x.value, "statut", None)) == (attendue, texte, statut)
        assert depart_incertain(x.value) is (attendue is PanneMeta)
        assert re.fullmatch(rf"{attendue.__name__} {statut} \([^/]+/noyau/whatsapp\.py:\d+\)", journal.decrire(x.value))


def test_le_fichier_d_un_media_refuse(tmp_path):
    def servir(r):
        return httpx.Response(410) if r.url.host == "media.exemple" else httpx.Response(200, json={"url": "https://media.exemple/f"})

    exp = Expediteur("jeton", "123", "v24.0", client=httpx.AsyncClient(transport=httpx.MockTransport(servir)))
    for appel in (exp.telecharger("m1"), exp.telecharger_vers("m1", tmp_path / "m1")):
        with pytest.raises(RuntimeError) as x:
            asyncio.run(appel)
        assert (str(x.value), getattr(x.value, "statut", None)) == ("Meta fichier 410", 410)


def test_le_statut_de_la_voix():
    voie = Voie("cle", Voix(voix="VoixInventee01"), client=client(503))
    for appel, texte in ((voie.transcrire(b"son"), f" transcription 503 {ERREUR}"), (voie.dire("Bonjour à vous."), f" voix 503 {ERREUR}")):
        with pytest.raises(RuntimeError) as x:
            asyncio.run(appel)
        assert type(x.value) is RuntimeError and str(x.value).endswith(texte) and x.value.statut == 503
    with pytest.raises(JetonRefuse) as x:
        asyncio.run(jeton(voie, 60))
    assert str(x.value).endswith(" 503") and x.value.statut == 503


def test_le_statut_du_releve_refuse():
    p = Pilote.__new__(Pilote)
    p.base, p.cle, p.url = SimpleNamespace(id="exemple"), CLE_INSTALLATION, "http://megga"
    p.transport = httpx.MockTransport(lambda r: httpx.Response(401, text=ERREUR))
    with pytest.raises(PiloteErreur) as x:
        asyncio.run(p.appeler("/pilotage/releve", {}))
    assert (str(x.value), getattr(x.value, "statut", None)) == (f"MEGGA a refusé le relevé (401) : {ERREUR}", 401)


@pytest.mark.parametrize("statuts,texte", [
    ((503,), "registre : signature illisible (503)"),
    ((401, 403), "registre : jeton refusé (403) ; REGISTRE_JETON est-il juste ?")])
def test_le_statut_du_registre(statuts, texte):
    rendus = iter(statuts)
    registre = images.Registre("registre.exemple/megga", transport=httpx.MockTransport(
        lambda r: httpx.Response(next(rendus), headers={"www-authenticate": 'Bearer realm="https://registre.exemple/jeton"'})))
    with pytest.raises(images.RegistreInjoignable) as x:
        registre.signatures("sha256:" + "0" * 64)
    assert (str(x.value), x.value.statut) == (texte, statuts[-1])


def test_le_statut_de_kubernetes():
    kube = images.Kubernetes({"POD_NAMESPACE": "megga"}, httpx.MockTransport(lambda r: httpx.Response(403, text=ERREUR)))
    for appel, texte in ((lambda: kube.image("agent", "agent"), "Kubernetes : lecture de agent refusée (403)"),
                         (lambda: kube.poser("agent", "agent", "image"), "Kubernetes : changement de agent refusé (403)")):
        with pytest.raises(RuntimeError) as x:
            appel()
        assert (str(x.value), x.value.statut) == (texte, 403)


def test_le_statut_des_exports(monkeypatch):
    def refuser(requete, **k):
        raise urllib.error.HTTPError(requete.full_url, 507, ERREUR, {}, io.BytesIO(json.dumps({"erreur": "plein"}).encode()))

    monkeypatch.setattr(sauvegarde.urllib.request, "urlopen", refuser)
    with pytest.raises(sauvegarde.ErreurSauvegarde) as x:
        sauvegarde._requete("PUT", "/x")
    assert (str(x.value), x.value.statut) == ("entrée des exports : 507 plein", 507)


def test_le_statut_de_la_recherche_des_portails():
    reglage = SimpleNamespace(regions={"ch": SimpleNamespace(simple=["portail.exemple"], autres=[])}, defaut="ch")
    marche = Marche(SimpleNamespace(carnet=1, veilles=1, reglage_marche=reglage, portails=Portails("cle", httpx.MockTransport(lambda r: httpx.Response(429)))))
    with pytest.raises(ValueError) as x:
        asyncio.run(marche.rechercher("villa Cologny"))
    assert str(x.value) == "la recherche répond 429"
    assert re.fullmatch(r"ValueError \(ValueError 429, packs/immobilier/marche\.py:\d+\)", journal.decrire(x.value))


# Nos lignes : la description, et à côté le texte rendu, inchangé


def une_ligne(caplog, debut):
    """La seule ligne qui commence ainsi, sans ce début ; aucune ne porte une valeur."""
    assert sans_valeurs(caplog.text), caplog.text
    [ligne] = [r.getMessage() for r in caplog.records if r.getMessage().startswith(debut)]
    return ligne.removeprefix(debut)


def qui_leve(e):
    async def f(*a, **k):
        raise e
    return f


def test_le_noyau_et_les_packs(caplog, monkeypatch):
    texte = asyncio.run(contexte_du_tour(None, qui_leve(PanneMeta(ERREUR)))(SimpleNamespace(user_id="p1")))
    assert texte.startswith("The current time is") and "\n" not in texte
    assert une_ligne(caplog, "contexte illisible : ").startswith("PanneMeta (")

    monkeypatch.setattr(annonces, "_contexte_annonces", qui_leve(GestionErreur(503, ERREUR)))
    s = SimpleNamespace(personnes=SimpleNamespace(compte=lambda p: "c"), gestion=SimpleNamespace(reglage=None, appel=qui_leve(GestionErreur(502, ERREUR))))
    assert asyncio.run(annonces.contexte_annonces(s, "p1")) == ""
    assert une_ligne(caplog, "contexte des annonces illisible : ").startswith("GestionErreur 503 (")
    assert asyncio.run(Acces(s, None).personne("c", "a1")) is None
    assert une_ligne(caplog, "accès a1 : nom illisible dans la gestion ").startswith("(GestionErreur 502 (")

    flux = Catalogue("https://flux.exemple/biens", client=httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500, text=ERREUR))))
    assert flux.biens() == []
    assert re.fullmatch(r"HTTPStatusError 500 \(packs/immobilier/catalogue\.py:\d+\)", une_ligne(caplog, "catalogue illisible : "))


def test_un_outil_de_l_accueil(caplog):
    @accueil.sans_fuite
    def noter(texte):
        raise PorteErreur(502, ERREUR)

    assert json.loads(noter(ADRESSE)) == {"erreur": "un souci technique : réessayez dans un instant"}
    assert une_ligne(caplog, "accueil : l'outil noter a échoué : ").startswith("PorteErreur 502 (")


async def bd(f, *a):
    return f(*a)


def test_les_factures_d_un_client(caplog):
    abonnements = SimpleNamespace(tous_stripe=lambda: {"exemple": {"a_emettre": ["in_1"]}}, stripe=lambda i: {"a_emettre": ["in_1"]},
                                  tous=lambda: {"exemple": SimpleNamespace(statut="actif", forfait="solo")}, fusionner_stripe=lambda *a, **k: {})
    refus = qui_leve(StripeErreur(402, ERREUR))
    stripe = SimpleNamespace(lire_facture=refus, finaliser=refus, envoyer=refus)
    asyncio.run(suivi_stripe.envoyer_ou_retenir(stripe, abonnements, bd, "exemple", "in_2"))
    assert asyncio.run(suivi_stripe.suivre_tous(stripe, abonnements, bd, {})) is True
    assert une_ligne(caplog, "facture in_1 de exemple à reprendre : ").startswith("StripeErreur 402 (")
    assert une_ligne(caplog, "facture in_2 de exemple non envoyée, à reprendre : ").startswith("StripeErreur 402 (")


@pytest.mark.parametrize("e,rendu,dit", [
    (StripeErreur(500, ERREUR), f"Stripe : {ERREUR}", "StripeErreur 500"), (RecopieNonConfirmee(ERREUR), ERREUR, "RecopieNonConfirmee"),
    (KeyError(ERREUR), "KeyError", "KeyError"),
    (OperationalError("SELECT 1", {}, TimeoutError(ERREUR)), "OperationalError (TimeoutError)", "OperationalError (TimeoutError,")],
    ids=["stripe", "recopie", "autre", "base"])
def test_le_rattrapage_de_stripe(caplog, monkeypatch, e, rendu, dit):
    """L'état que MEGGA lit garde son texte ; la ligne, la description de l'erreur."""
    async def essai():
        await asyncio.wait_for(r.boucle(), 0.2)

    r = routes_stripe.monter(FastAPI(), APIRouter(), identite=lambda: None, megga=None, bd=bd, reglages=None, abonnements=None, client_de=None,
                             rassembler_tout=None, stripe=SimpleNamespace(evenements=qui_leve(e)), secret="s",
                             registre=SimpleNamespace(depuis=lambda: 0))
    with pytest.raises(asyncio.TimeoutError):
        asyncio.run(essai())
    assert r.etat["erreur"] == rendu
    assert une_ligne(caplog, "rattrapage des événements de Stripe en échec : ").startswith(dit)


def test_le_releve_du_pilote(caplog):
    async def essai():
        arret, p = asyncio.Event(), Pilote.__new__(Pilote)
        p.mode, p.url, p.accord, p.maj, p.intervalle = "suivi", "http://megga", True, SimpleNamespace(kube=None, actif=False), 0.01

        async def tour():
            arret.set()
            raise PiloteErreur(ERREUR)

        p.tour = tour
        await p.tourner(arret)

    asyncio.run(essai())
    assert une_ligne(caplog, "relevé en échec : ").startswith("PiloteErreur (")


@pytest.mark.parametrize("reponse,dit", [
    *(({"json": {"erreur": raison}}, f" : {raison}") for raison in RAISONS),
    ({"json": {"erreur": ERREUR}}, ""), ({"json": {"erreur": f"{RAISONS[0]} {ERREUR}"}}, ""), ({"json": {"erreur": [ERREUR]}}, ""),
    ({"json": [ERREUR]}, ""), ({"text": ERREUR}, ""),
])
def test_la_raison_d_un_releve_refuse(caplog, reponse, dit):
    """Le journal du pilote dit la raison que MEGGA donne, quand c'est une de ses phrases ; sinon, le statut seul."""
    async def essai():
        arret, p = asyncio.Event(), Pilote.__new__(Pilote)
        p.mode, p.accord, p.maj, p.intervalle = "suivi", True, SimpleNamespace(kube=None, actif=False), 0.01
        p.base, p.cle, p.url = SimpleNamespace(id="exemple"), CLE_INSTALLATION, "http://megga"
        p.transport = httpx.MockTransport(lambda r: httpx.Response(401, **reponse))

        async def tour():
            arret.set()
            await p.appeler("/pilotage/releve", {})

        p.tour = tour
        await p.tourner(arret)

    asyncio.run(essai())
    assert re.fullmatch(r"PiloteErreur 401 \([\w./-]+:\d+\)" + re.escape(dit), une_ligne(caplog, "relevé en échec : "))


def test_les_raisons_sont_celles_de_megga():
    """Chaque phrase que l'atelier dit au pilote (POST /pilotage/releve) est connue du pilote, mot pour mot."""
    dites = {"installation non reconnue"}
    for fichier in ("atelier/app.py", "atelier/pilotage.py", "noyau/pilotage.py"):
        for n in ast.walk(ast.parse((RACINE / fichier).read_text(encoding="utf-8"))):
            if (isinstance(n, ast.Call) and ast.unparse(n.func).endswith("PilotageRefuse") and isinstance(n.args[0], ast.Constant)
                    and n.args[0].value.startswith(("heure", "requête rejouée", "relevé"))):
                dites.add(n.args[0].value)
    assert set(RAISONS) == dites


def test_le_journal_d_un_ordre(caplog):
    """La base garde le détail, que MEGGA et le client lisent ; le journal du conteneur, l'ordre et l'étape."""
    gardes = []
    inst = Installation.__new__(Installation)
    inst.client, inst._journal = "exemple", SimpleNamespace(noter=lambda *a: gardes.append(a))
    with caplog.at_level("INFO", logger="megga.pilote"):
        inst.noter("echec", 7, ERREUR)
        inst.noter("pilote", None, "le pilote prend l'image de l'agent")
    assert gardes == [("exemple", "echec", 7, ERREUR), ("exemple", "pilote", None, "le pilote prend l'image de l'agent")]
    assert [r.getMessage() for r in caplog.records] == ["pilotage, ordre 7 : echec", "pilotage, ordre ? : pilote"]


# La règle dans le code : un appel de journal reçoit la description d'une erreur, ou l'erreur elle-même, jamais son texte

NIVEAUX = {"debug", "info", "warning", "error", "critical", "exception", "log"}
JOURNAUX = re.compile(r"log|journal|logging\.getLogger\(.*\)")
TEXTES = {"str", "repr", "sans_donnees"}
A_PART = {"noyau/composio.py", "atelier/routes_accueil.py", "atelier/routes_composio.py", "atelier/routes_propositions.py"}


def appels_de_journal(n):
    """Chaque appel de journal sous `n`, et tout ce qu'il reçoit."""
    for c in ast.walk(n):
        if isinstance(c, ast.Call) and isinstance(c.func, ast.Attribute) and c.func.attr in NIVEAUX and JOURNAUX.fullmatch(ast.unparse(c.func.value)):
            yield c, [x for a in (*c.args, *c.keywords) for x in ast.walk(a)]


def textes_au_journal(source: str) -> list[str]:
    """Les appels de journal qui reçoivent le texte d'une erreur, ou sa trace."""
    arbre, trouves = ast.parse(source), {}
    for c, recus in appels_de_journal(arbre):
        appelees = [x.func for x in recus if isinstance(x, ast.Call)]  # message(e) décrit l'erreur, e.message est son texte
        if (c.func.attr == "exception" or any(getattr(x, "attr", None) == "format_exc" or getattr(x, "value", None) == "message"
                                              or getattr(x, "attr", None) == "message" and x not in appelees for x in recus)):
            trouves[c.lineno] = ast.unparse(c)
    for h in (h for h in ast.walk(arbre) if isinstance(h, ast.ExceptHandler) and h.name):
        def nomme(n, nom=h.name):
            return any(isinstance(x, ast.Name) and x.id == nom for x in ast.walk(n))

        for c, recus in appels_de_journal(h):
            if any(isinstance(x, ast.Call) and ast.unparse(x.func).split(".")[-1] in TEXTES and nomme(x)
                   or isinstance(x, ast.FormattedValue) and isinstance(x.value, ast.Name) and nomme(x)
                   or isinstance(x, ast.Attribute) and x.attr in ("args", "texte") and nomme(x) for x in recus):
                trouves[c.lineno] = ast.unparse(c)
    return [f"{n}: {ligne}" for n, ligne in sorted(trouves.items())]


@pytest.mark.parametrize("appel,refuse", [
    ("log.error('x : %s', str(e)[:200])", True), ("log.error('x : %s', repr(e))", True), ("log.error(f'x : {e}')", True),
    ("log.error('x : %s', e.message)", True), ("log.error('x : %s', getattr(e, 'message', ''))", True), ("log.exception('x')", True),
    ("log.error('x : %s', pilotage.sans_donnees(e))", True), ("logging.getLogger('megga').error('x : %s', str(e.__cause__))", True),
    ("log.error('x : %s', e.args[0])", True), ("log.error(traceback.format_exc())", True),
    ("log.error('x : %s', _message(e))", False), ("log.error('x : %s', stockage.message(e))", False), ("log.error('x : %s', e)", False),
    ("log.error('x : %s', type(e).__name__)", False), ("log.error('x (%s)', e.statut)", False), ("log.error('x : %s', str(n))", False),
    ("noter(str(e))", False),
])
def test_la_lecture_du_code(appel, refuse):
    assert bool(textes_au_journal(f"try:\n    f()\nexcept Exception as e:\n    {appel}\n")) is refuse


def test_aucun_appel_de_journal_ne_recoit_un_texte_d_erreur():
    fichiers = [p for d in ("noyau", "packs", "atelier", "pilote") for p in sorted((RACINE / d).rglob("*.py"))]
    assert len(fichiers) > 100
    trouves = {nom: t for p in fichiers if (nom := p.relative_to(RACINE).as_posix()) not in A_PART and (t := textes_au_journal(p.read_text(encoding="utf-8")))}
    assert trouves == {}
