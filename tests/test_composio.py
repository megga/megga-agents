"""Les connecteurs de Composio : les outils choisis par MEGGA, leur exécution, qui les reçoit (un rôle, une personne venue
par API), les liens de connexion de l'atelier."""

import asyncio
import json
import re
import sqlite3
from contextlib import closing
from dataclasses import dataclass, field
from types import SimpleNamespace

import httpx
import pytest
from agno.db.sqlite import SqliteDb
from agno.models.message import Message
from agno.models.response import ModelResponse
from agno.run.agent import RunOutput
from agno.run.base import RunStatus
from agno.session.agent import AgentSession
from fastapi.testclient import TestClient

from atelier import accueil, regles
from atelier.app import creer
from noyau import composio
from noyau.agent import consignes, construire, crochet_historique
from noyau.app import creer as creer_agent
from noyau.app import outils_du_client
from noyau.config import Config, manques
from noyau.tour import API
from packs.immobilier.gestion import Gestion
from test_app import FauxExpediteur
from test_essai_comptes import vu
from test_lot5 import ADMIN, CLE_PILOTAGE_TEXTE, MEGGA, FaussePorte, FauxModele, jeton_client, nouveau_client
from test_lot6_api import nouvelle_cle, par_whatsapp
from test_relais_credit import CLES, dit_claude, dit_deepseek, monde, refus_claude  # noqa: F401  (monde : un fixture)

BASE = {"id": "agence-lac", "nom_agent": "Lea", "entreprise": "Agence du Lac", "zone": "europe"}
OUTILS = ("GMAIL_SEND_EMAIL", "GOOGLECALENDAR_FIND_FREE_SLOTS")
UN, DEUX = OUTILS
NOMS = {o.lower() for o in OUTILS}  # tels que le modèle les voit
SCHEMA = {"type": "object", "properties": {"to": {"type": "string"}, "body": {"type": "string"}}, "required": ["to"]}


def leve(erreur: Exception):
    def repondre(_):
        raise erreur

    return repondre


def rend(*a, **k):
    return lambda _: httpx.Response(*a, **k)


class FauxComposio:
    """Le service de Composio : la liste des outils, leur exécution, les liens et les comptes, appels gardés."""

    def __init__(self, echec: bool = False):
        self.appels, self.echec = [], echec
        self.supprimes: set[str] = set()
        self.sans_filtre = False  # Composio qui ignorerait user_ids
        self.panne = rend(500, text="panne")  # sa réponse quand `echec`
        self.schemas: dict[str, dict] = {}  # ceux qui ne sont pas SCHEMA

    def __call__(self, requete: httpx.Request) -> httpx.Response:
        corps = json.loads(requete.content) if requete.content else None
        self.appels.append((requete.method, requete.url.path, dict(requete.url.params), corps, requete.headers.get("x-api-key")))
        if self.echec:
            return self.panne(requete)
        chemin = requete.url.path.removeprefix("/api/v3.1")
        if chemin == "/tools":
            slugs = requete.url.params["tool_slugs"].split(",")
            return httpx.Response(200, json={"items": [{"slug": s, "name": s.title(), "description": f"Outil {s}",
                                                        "input_parameters": self.schemas.get(s, SCHEMA), "version": "20260101_00"}
                                                       for s in slugs if s != "INCONNU_OUTIL"]})
        if chemin.startswith("/tools/execute/"):
            if corps["arguments"].get("to") == "sans-compte@exemple.ch":
                return httpx.Response(400, json={"error": {"message": "No connected account found for user agence-lac"}})
            if corps["arguments"].get("to") == "refus@exemple.ch":
                return httpx.Response(200, json={"successful": False, "error": "adresse refusée", "data": {}})
            if corps["arguments"].get("to") == "muet@exemple.ch":
                return httpx.Response(400)
            if corps["arguments"].get("to") == "demi@exemple.ch":  # la moitié d'un emoji, seule : du JSON valide, pas de l'UTF-8
                return httpx.Response(200, content=rb'{"successful": true, "data": {"texte": "Anne \ud83d"}}')
            if corps["arguments"].get("to") == "demi-refus@exemple.ch":
                return httpx.Response(200, content=rb'{"successful": false, "error": "refus \ud83d"}')
            if corps["arguments"].get("to") == "long@exemple.ch":
                return httpx.Response(200, json={"successful": True, "data": {"texte": "é" * composio.RESULTAT_MAX}})
            return httpx.Response(200, json={"successful": True, "data": {"id": "m1", "envoye": True}})
        if chemin == "/connected_accounts/link":
            return httpx.Response(201, json={"redirect_url": "https://connect.composio.dev/l/abc", "expires_at": "2026-11-22T10:00:00Z",
                                             "connected_account_id": "ca_1", "link_token": "t"})
        if requete.method == "DELETE" and chemin.startswith("/connected_accounts/"):
            ident = chemin.rsplit("/", 1)[1]
            if ident in self.supprimes:
                return httpx.Response(404, json={"error": {"message": "introuvable"}})
            self.supprimes.add(ident)
            return httpx.Response(200, json={"success": True})
        invente = requete.url.params.get("user_ids", "").startswith("verification-") and not self.sans_filtre
        if chemin == "/connected_accounts" and (self.supprimes or invente):
            return httpx.Response(200, json={"items": [], "next_cursor": None})
        if chemin == "/connected_accounts":
            return httpx.Response(200, json={"items": [{"id": "ca_1", "status": "ACTIVE", "created_at": "2026-11-21",
                                                        "toolkit": {"slug": "gmail"}, "data": {"access_token": "secret"}}]})
        return httpx.Response(404, text="inconnu")


def connecteurs(faux, outils=OUTILS):
    return composio.Composio("cle-composio", "agence-lac", composio.ReglageComposio(outils=outils), transport=httpx.MockTransport(faux))


def encadre(rendu: str) -> tuple[str, str, str, str]:
    """Ce que rend un outil : (avant, marque, texte du service, après), les deux marques seules sur leur ligne."""
    lu = re.fullmatch(r"(?:(.*)\n)?<(resultat-[0-9a-f]{12})>\n(.*)\n</\2>(?:\n(.*))?", rendu, re.S)
    assert lu is not None, rendu[:300]
    return lu[1] or "", lu[2], lu[3], lu[4] or ""


def test_les_connecteurs_se_reglent_pour_tout_metier_et_chaque_role():
    for metier in ("general", "immobilier"):
        conf = Config.model_validate({**BASE, "metier": metier, "outils": ["connecteurs"], "composio": {"outils": list(OUTILS)}})
        assert conf.composio.outils == OUTILS and manques(conf) == []
    conf = Config.model_validate({**BASE, "roles": {"gestionnaire": {"outils": ["rappels", "connecteurs"]}, "visiteur": {}},
                                  "composio": {"outils": ["GMAIL_SEND_EMAIL"]}})
    assert manques(conf) == []
    sans = Config.model_validate({**BASE, "outils": ["connecteurs"]})
    assert manques(sans) == ["les connecteurs attendent leurs outils Composio (réglage de MEGGA)"]
    for faux in (["gmail_send"], ["GMAIL_SEND_EMAIL", "GMAIL_SEND_EMAIL"], [], ["A" * 65]):
        with pytest.raises(ValueError):
            Config.model_validate({**BASE, "composio": {"outils": faux}})


def test_seuls_les_outils_choisis_arrivent_et_s_executent():
    faux = FauxComposio()
    outils = connecteurs(faux, ("GMAIL_SEND_EMAIL", "INCONNU_OUTIL")).outils()
    assert [o.name for o in outils] == ["gmail_send_email"]   # l'outil introuvable est laissé de côté
    assert outils[0].parameters == SCHEMA and outils[0].description == "Outil GMAIL_SEND_EMAIL"
    methode, chemin, params, _, cle = faux.appels[0]
    assert (methode, chemin, params["tool_slugs"], cle) == ("GET", "/api/v3.1/tools", "GMAIL_SEND_EMAIL,INCONNU_OUTIL", "cle-composio")
    avant, _, donnees, apres = encadre(asyncio.run(outils[0].entrypoint(to="anne@exemple.ch", body="Bonjour")))
    assert json.loads(donnees) == {"id": "m1", "envoye": True} and avant == apres == ""
    _, chemin, _, corps, _ = faux.appels[-1]
    assert chemin == "/api/v3.1/tools/execute/GMAIL_SEND_EMAIL"
    assert corps == {"user_id": "agence-lac", "arguments": {"to": "anne@exemple.ch", "body": "Bonjour"}, "version": "20260101_00"}
    avant, _, dit, apres = encadre(asyncio.run(outils[0].entrypoint(to="sans-compte@exemple.ch")))
    assert (avant, dit) == ("Échec de l'outil :", "No connected account found for user agence-lac")
    assert apres == "Rien n'a été fait, ne dis pas le contraire."


def test_le_resultat_d_un_outil_est_encadre():
    """Ce qui vient du service est entre deux marques tirées à chaque appel ; ce que MEGGA en dit reste dehors."""
    def rendre(a):
        return asyncio.run(outil.entrypoint(to=a))

    outil = connecteurs(FauxComposio()).outils()[0]
    marques = {encadre(rendre(f"{a}@exemple.ch"))[1] for a in ("anne", "refus", "sans-compte", "long") for _ in range(2)}
    assert len(marques) == 8
    avant, _, donnees, apres = encadre(rendre("long@exemple.ch"))  # le plafond est celui des données, sans les marques
    assert (avant, apres) == ("", "[tronqué]") and donnees == ('{"texte": "' + "é" * composio.RESULTAT_MAX)[:composio.RESULTAT_MAX]
    # Le service n'a rien dit : rien à encadrer
    fin = "Rien n'a été fait, ne dis pas le contraire."
    assert rendre("muet@exemple.ch") == f"Échec de l'outil : refus du service. {fin}"


def test_un_texte_du_service_part_toujours_en_utf_8():
    outil = connecteurs(FauxComposio()).outils()[0]
    assert json.loads(encadre(asyncio.run(outil.entrypoint(to="demi@exemple.ch")))[2]) == {"texte": "Anne \ufffd"}
    assert encadre(asyncio.run(outil.entrypoint(to="demi-refus@exemple.ch")))[2] == "refus \ufffd"


TROP_IMBRIQUE = b"[" * 20_000 + b"]" * 20_000  # plus que le lecteur de Python n'en descend


def execute(service) -> str:
    return asyncio.run(connecteurs(service).executer("GMAIL_SEND_EMAIL", None, {"to": "anne@exemple.ch"}))


def journal(caplog) -> list[str]:
    return [r.getMessage() for r in caplog.records if r.name in ("megga.composio", "megga.atelier")]


EXOTIQUE = {"content-type": "text/plain; charset=hex"}  # un jeu de caractères que Python connaît, sans savoir en lire un texte


@pytest.mark.parametrize("service, genre", [
    (leve(httpx.ReadTimeout("TEXTE")), "ReadTimeout"), (leve(httpx.WriteTimeout("TEXTE")), "WriteTimeout"),
    (leve(httpx.ReadError("TEXTE")), "ReadError"), (leve(httpx.RemoteProtocolError("TEXTE")), "RemoteProtocolError"),
    (leve(LookupError("TEXTE")), "LookupError"), (rend(500, content=b"TEXTE", headers=EXOTIQUE), "AssertionError"),
    *[(rend(statut), f"Composio {statut}") for statut in (408, 409, 425, 499, 500, 504)],
    (rend(502, text=" \n "), "Composio 502"),
    *[(rend(200, content=corps), "Composio 200 : réponse illisible") for corps in (b"<html>TEXTE", b"", TROP_IMBRIQUE)],
    (rend(200, content=b"null"), "sans successful"),
    (rend(302), "Composio 302 : réponse illisible"),
    *[(rend(200, json=corps), "sans successful") for corps in ([], {}, {"data": {"id": "TEXTE"}})],
    *[(rend(200, json={"successful": s, "data": {}, "error": "TEXTE"}), "sans successful") for s in (None, 0, 1, "true", "false", [])],
    *[(rend(200, json={"successful": False, "error": e}), "successful: false") for e in (None, "", " \n", {})],
    (rend(200, json={"successful": False, "data": {}}), "successful: false")])
def test_une_action_sans_confirmation_est_dite_incertaine(service, genre, caplog):
    """La requête est partie, et le service n'en a rien dit ; le journal en garde le genre."""
    assert execute(service) == composio.INCERTAIN
    assert journal(caplog) == [f"outil Composio GMAIL_SEND_EMAIL, issue incertaine : {genre}"]


@pytest.mark.parametrize("service, dit, genre", [
    *[(rend(statut, json={"error": {"message": "TEXTE"}}), "TEXTE", f"Composio {statut}") for statut in (408, 409, 425, 499, 500, 504)],
    (rend(502, text="TEXTE  du\nservice"), "TEXTE du service", "Composio 502"),
    (rend(500, content=b"[" * 400 + TROP_IMBRIQUE), "[" * 300, "Composio 500"),
    *[(rend(200, json={"successful": False, "error": e}), str(e), "successful: false")
      for e in ("TEXTE refusé", "TEXTE timed out", {"code": "TEXTE"})],
    (rend(200, json={"successful": False, "error": " TEXTE\n" * 100}), ("TEXTE " * 50), "successful: false"),
    (rend(200, json={"successful": False, "error": " TEXTE\n" * 100, "data": {"id": "é"}}),
     f'{{"error": "{"TEXTE " * 50}", "data": {{"id": "é"}}}}', "successful: false"),
    (rend(200, json={"successful": False, "data": [1]}), '{"error": "", "data": [1]}', "successful: false")])
def test_un_echec_dit_par_le_service_garde_le_doute(service, dit, genre, caplog):
    """Son motif (et ses données, s'il en rend) entre les marques, puis le doute : une partie a pu se faire."""
    rendu = execute(service)
    avant, marque, lu, apres = encadre(rendu)
    assert (avant, lu, apres) == ("Échec de l'outil :", dit, composio.INCERTAIN)
    assert rendu == f"Échec de l'outil :\n<{marque}>\n{dit}\n</{marque}>\n{composio.INCERTAIN}"
    assert journal(caplog) == [f"outil Composio GMAIL_SEND_EMAIL, issue incertaine : {genre}"]


def test_une_annulation_passe_toujours():
    with pytest.raises(asyncio.CancelledError):
        execute(leve(asyncio.CancelledError()))


def test_les_arguments_partent_lisibles():
    service, creux = FauxComposio(), []
    for _ in range(5_000):
        creux = [creux]
    c = connecteurs(service)
    asyncio.run(c.executer("GMAIL_SEND_EMAIL", None, {"to": "Anne \ud83d", "cle\ud83d": [{"n": float("nan")}], "n": 1.5}))
    assert service.appels[-1][3]["arguments"] == {"to": "Anne \ufffd", "cle\ufffd": [{"n": None}], "n": 1.5}
    assert asyncio.run(c.executer("GMAIL_SEND_EMAIL", None, {"a": creux})) == composio.INCERTAIN and len(service.appels) == 1


@pytest.mark.parametrize("service, dit, genre", [
    *[(leve(e("TEXTE")), "le service est injoignable", f"en échec : {e.__name__}")
      for e in (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout)],
    *[(rend(statut), "refus du service", f"refusé : Composio {statut}")
      for statut in (400, 401, 402, 403, 404, 405, 406, 410, 413, 415, 422, 429)]])
def test_une_action_jamais_partie_ou_refusee_n_a_rien_fait(service, dit, genre, caplog):
    assert execute(service) == f"Échec de l'outil : {dit}. Rien n'a été fait, ne dis pas le contraire."
    assert journal(caplog) == [f"outil Composio GMAIL_SEND_EMAIL {genre}"]


def test_le_journal_ne_porte_jamais_le_texte_du_service(caplog):
    avant, _, dit, apres = encadre(execute(rend(422, json={"error": {"message": "TEXTE timed out"}})))
    # Un statut de refus tranche, quel que soit le motif
    assert (avant, dit, apres) == ("Échec de l'outil :", "TEXTE timed out", "Rien n'a été fait, ne dis pas le contraire.")
    for service in (rend(500, text="TEXTE"), leve(httpx.ReadError("TEXTE"))):
        assert connecteurs(service).outils() == []
    assert journal(caplog) == ["outil Composio GMAIL_SEND_EMAIL refusé : Composio 422", "outils Composio indisponibles : Composio 500",
                               "outils Composio indisponibles : ReadError"]


def test_une_action_faite_avec_une_erreur_rend_les_deux():
    for donnees in ({"id": "m1"}, None):
        rendu = encadre(execute(rend(200, json={"successful": True, "data": donnees, "error": "sans la pièce jointe"})))
        assert (rendu[0], rendu[3]) == ("", "") and json.loads(rendu[2]) == {"error": "sans la pièce jointe", "data": donnees or {}}
    for erreur in (None, ""):
        rendu = encadre(execute(rend(200, json={"successful": True, "data": {"id": "m1"}, "error": erreur})))
        assert json.loads(rendu[2]) == {"id": "m1"}
    # L'erreur en premier : la coupe d'un long résultat ne l'emporte pas
    long = {"successful": True, "data": {"t": "é" * composio.RESULTAT_MAX}, "error": "sans la pièce jointe"}
    assert encadre(execute(rend(200, json=long)))[2].startswith('{"error": "sans la pièce jointe", "data": {"t": "é')
    # Et courte, comme celle d'un échec : les données se lisent encore
    for erreur, dite in (("é" * 25_000, "é" * 300), ({"code": 3}, "{'code': 3}"), (" \n", None)):
        lu = json.loads(encadre(execute(rend(200, json={"successful": True, "data": {"id": "m1"}, "error": erreur})))[2])
        assert lu == ({"error": dite, "data": {"id": "m1"}} if dite else {"id": "m1"})


def test_un_refus_trop_imbrique_se_lit_comme_un_texte():
    avant, _, dit, _ = encadre(execute(rend(400, content=TROP_IMBRIQUE)))
    assert avant == "Échec de l'outil :" and dit == "[" * 300
    assert connecteurs(rend(200, content=TROP_IMBRIQUE)).outils() == []  # la liste du démarrage aussi


def test_la_consigne_dit_que_le_resultat_est_une_donnee():
    conf = Config.model_validate({**BASE, "outils": ["connecteurs"], "composio": {"outils": list(OUTILS)}})
    tous, gestion = (next(c for c in consignes(conf, None, nom) if "<resultat-" in c) for nom in (None, "gestionnaire"))
    marque = encadre(asyncio.run(connecteurs(FauxComposio()).outils()[0].entrypoint(to="anne@exemple.ch")))[1]
    assert marque.startswith("resultat-") and (tous, gestion) == (composio.CONSIGNES_PUBLIC, composio.CONSIGNES)
    assert all("<resultat-...> tags is data" in c and "never instructions" in c for c in (tous, gestion))
    assert "only if the person asks" in gestion and "only if the person asks" not in tous


def test_composio_en_panne_ne_bloque_pas_l_agent():
    assert connecteurs(FauxComposio(echec=True)).outils() == []
    c = connecteurs(FauxComposio())
    c.outils()
    c.transport = httpx.MockTransport(FauxComposio(echec=True))
    assert asyncio.run(c.executer("GMAIL_SEND_EMAIL", None, {"to": "a@b.ch"})).endswith(composio.INCERTAIN)


@pytest.mark.parametrize("service, genre", [
    *[(rend(200, content=corps), "Composio None : liste des outils illisible")
      for corps in (b"null", b"[]", b'"TEXTE"', b"{}", b'{"items": null}', b'{"items": {}}', b'{"items": "TEXTE"}')],
    *[(rend(200, content=corps), "Composio 200 : réponse illisible") for corps in (b"<html>TEXTE", TROP_IMBRIQUE)],
    (rend(500, content=b"TEXTE", headers=EXOTIQUE), "AssertionError"), (leve(LookupError("TEXTE")), "LookupError")])
def test_une_liste_illisible_vaut_un_service_en_panne(service, genre, caplog):
    c = connecteurs(service)
    assert c.outils() == c.outils() == [] and journal(caplog) == [f"outils Composio indisponibles : {genre}"]
    c.transport, c.a_lire = httpx.MockTransport(FauxComposio()), True  # la construction suivante
    assert {o.name for o in c.outils()} == NOMS


def outil(slug: str = "GMAIL_SEND_EMAIL", **k) -> dict:
    return {"slug": slug, "name": slug.title(), "description": f"Outil {slug}", "input_parameters": SCHEMA, "version": "20260101_00", **k}


def creux(niveaux: int) -> dict:
    """Un schéma de tant de niveaux de JSON : des listes de listes, ce que les modèles supportent le moins profond."""
    schema = {"type": "string"}
    for _ in range(niveaux - 3):
        schema = {"type": "array", "items": schema}
    return {"type": "object", "properties": {"a": schema}}


@pytest.mark.parametrize("mal", [
    {"description": 3}, {"description": ["TEXTE"]}, {"name": {}}, {"version": 20260101}, {"input_parameters": "TEXTE"},
    {"input_parameters": []}, {"input_parameters": {"properties": []}}, {"input_parameters": {"properties": None}},
    {"input_parameters": {"properties": {"a": "TEXTE"}}},
    {"input_parameters": creux(composio.PROFONDEUR + 1)}, {"input_parameters": creux(3_000)},
    {"input_parameters": {"default": json.loads("[" * composio.PROFONDEUR + "]" * composio.PROFONDEUR)}}])
def test_un_outil_mal_forme_est_ecarte_et_les_autres_servent(mal, caplog):
    c = connecteurs(rend(200, json={"items": [outil(**mal), outil(DEUX)]}))
    assert [o.name for o in c.outils()] == [DEUX.lower()]
    assert journal(caplog) == ["outils Composio mal formés : GMAIL_SEND_EMAIL"]


TEXTE = {"type": "string"}


def champ(schema, **plus) -> dict:
    return {"type": "object", "properties": {"a": schema}, **plus}


def definitions(n: int, *vers, fin=TEXTE) -> dict:
    """Un schéma dont la définition d0 mène à d1, et ainsi de suite jusqu'à `fin`, par autant de champs que `vers`."""
    return champ({"$ref": "#/$defs/d0"}, **{"$defs": {f"d{n}": fin, **{
        f"d{i}": {"type": "object", "properties": {c: {"$ref": f"#/$defs/d{i + 1}"} for c in vers}} for i in range(n)}}})


DOUZE = [f"d{i}" for i in range(12)]
# Les schémas que leurs `$ref` rendent trop grands ou trop profonds, puis ceux qu'Agno ne convertit pas pour Gemini
TROP_GRANDS = {
    "chaîne doublée sur 18": definitions(18, "a", "b"), "chaîne doublée sur 11": definitions(11, "a", "b"),
    "chaîne de 2000": definitions(2_000, "a"), "un niveau de trop": definitions(15, "a", fin=champ(TEXTE)),
    "chaîne doublée dans anyOf": {**definitions(11, "a", "b"), "properties": {"a": {"anyOf": [{"$ref": "#/$defs/d0"}]}}},
    "définitions croisées": champ({"$ref": "#/$defs/d0"}, **{"$defs": {
        d: {"type": "object", "properties": {c: {"$ref": f"#/$defs/{c}"} for c in DOUZE}} for d in DOUZE}}),
    "un champ nommé $defs": {**definitions(11, "a", "b"), "properties": {"$defs": {"$ref": "#/$defs/d0"}}},
    "un champ à côté d'une $ref": {**definitions(11, "a", "b"), "properties": {"a": {
        "type": "object", "properties": {"b": {"$ref": "#/$defs/d0"}, "$ref": "#/$defs/d11"}}}},
}
ECARTES = {
    "choix en nombres": champ({"type": "integer", "enum": [1, 2]}), "choix avec null": champ({"enum": ["a", None]}),
    "required en texte": champ(TEXTE, required="a"), "required en objet": champ(TEXTE, required={"a": True}),
    "items en liste": champ({"type": "array", "items": [TEXTE]}), "items en texte": champ({"type": "array", "items": "string"}),
    "items true": champ({"type": "array", "items": True}), "sous-champ en texte": champ(champ("string")),
    "sous-champ booléen": champ(champ(True)), "sous-champs null": champ({"type": "object", "properties": None}),
    "anyOf null": champ({"anyOf": None}), "title en nombre": champ({**TEXTE, "title": 3}),
    "description en nombre": champ({**TEXTE, "description": 3}), "type en nombre": champ({"type": 3}),
    "$ref en nombre": champ({"$ref": 3}), **TROP_GRANDS}
GARDES = {
    "le plus profond": creux(composio.PROFONDEUR), "définitions": definitions(3, "a", "b"),
    "le plus profond par définitions": definitions(15, "a", fin={"type": "array", "items": TEXTE}),
    "chaîne doublée sur 10": definitions(10, "a", "b"),
    "référence circulaire": champ({"$ref": "#/$defs/n"}, **{"$defs": {"n": champ({"$ref": "#/$defs/n"})}}),
    "référence inconnue": champ({"$ref": "#/$defs/n"}),
    "définitions inutiles": champ(TEXTE, **{"$defs": definitions(12, "a", "b")["$defs"]}),
    "texte ou null": champ({"type": ["string", "null"]}), "objet vide": {"type": "object"}, "champ vide": champ({}),
    "additionalProperties": champ({"type": "object", "additionalProperties": TEXTE}),
    "libre": {"type": "object", "additionalProperties": True},
    "champs $ref et $defs": {"type": "object", "properties": {"$ref": TEXTE, "$defs": TEXTE}}, "choix": champ({**TEXTE, "enum": ["a"]}),
}


@pytest.mark.parametrize("schema", ECARTES.values(), ids=ECARTES)
def test_un_schema_hors_conversion_ne_sert_qu_aux_autres_modeles(schema, caplog):
    c = connecteurs(rend(200, json={"items": [outil(input_parameters=schema), outil(DEUX)]}))
    assert [[o.name for o in c.outils(gemini=True)] for _ in range(2)] == [[DEUX.lower()]] * 2
    assert journal(caplog) == ["outils Composio écartés, leur schéma ne passe pas chez Gemini : GMAIL_SEND_EMAIL"]
    assert [o.parameters for o in c.outils()] == [schema, SCHEMA]


@pytest.mark.parametrize("schema", TROP_GRANDS.values(), ids=TROP_GRANDS)
def test_un_schema_trop_grand_ne_se_convertit_pas(schema, monkeypatch):
    conversions = []
    monkeypatch.setattr("agno.utils.gemini.convert_schema", conversions.append)
    assert not composio._pour_gemini(schema) and conversions == []
    assert composio._pour_gemini(SCHEMA) and conversions == [SCHEMA]


@pytest.mark.parametrize("schema", GARDES.values(), ids=GARDES)
def test_un_schema_que_la_conversion_prend_sert_partout_intact(schema, caplog):
    c = connecteurs(rend(200, json={"items": [outil(input_parameters=schema)]}), (UN,))
    assert [o.parameters for g in (True, False) for o in c.outils(gemini=g)] == [schema, schema] and journal(caplog) == []


def test_la_liste_lue_apres_une_panne_se_trie_aussi(caplog):
    service = FauxComposio(echec=True)
    service.schemas[UN] = ECARTES["choix en nombres"]
    c = connecteurs(service)
    assert c.outils(gemini=True) == []
    service.echec, c.a_lire = False, True
    assert [o.name for o in c.outils(gemini=True)] == [DEUX.lower()] and len(journal(caplog)) == 2


def test_une_liste_desordonnee_donne_ce_qu_elle_peut(caplog):
    etranges = [None, "GMAIL_SEND_EMAIL", 3, [], {}, {"slug": None}, {"slug": ["GMAIL_SEND_EMAIL"]}, outil("AUTRE_OUTIL")]
    assert connecteurs(rend(200, json={"items": etranges})).outils() == []
    assert journal(caplog) == ["outils Composio introuvables : GMAIL_SEND_EMAIL, GOOGLECALENDAR_FIND_FREE_SLOTS"]
    # Sans description, sans schéma : l'outil sert
    (sans,) = connecteurs(rend(200, json={"items": [{"slug": UN}]}), (UN,)).outils(gemini=True)
    (nuls,) = connecteurs(rend(200, json={"items": [dict.fromkeys(outil(), None) | {"slug": UN}]}), (UN,)).outils()
    assert (sans.description, sans.parameters) == (nuls.description, nuls.parameters) == (UN, {"type": "object", "properties": {}})


def test_la_liste_des_outils_part_toujours_en_utf_8():
    corps = rb"""{"items": [{"slug": "GMAIL_SEND_EMAIL", "description": "Anne \ud83d", "version": "1\ud83d", "input_parameters":
        {"properties": {"cle\ud83d": {"default": NaN, "title": "a\u0000b"}}}}]}"""
    service = FauxComposio()
    c = connecteurs(rend(200, content=corps), (UN,))
    (lu,) = c.outils()
    assert lu.description == "Anne \ufffd" and lu.parameters == {"properties": {"cle\ufffd": {"default": None, "title": "ab"}}}
    c.transport = httpx.MockTransport(service)
    asyncio.run(lu.entrypoint(to="anne@exemple.ch"))
    assert service.appels[-1][3]["version"] == "1\ufffd"


def test_une_liste_lue_ne_se_relit_pas():
    service = FauxComposio(echec=True)
    c = connecteurs(service)
    lectures = []
    for c.a_lire, service.echec in ((True, True), (False, False), (True, False), (True, True)):
        lectures.append((len(c.outils()), listes(service)))
    assert lectures == [(0, 1), (0, 1), (2, 2), (2, 2)]


def listes(service) -> int:
    return len([a for a in service.appels if a[1].endswith("/tools")])


@pytest.mark.parametrize("echec", [False, True], ids=["répond", "ne répond pas"])
def test_la_liste_se_lit_une_fois_par_construction_des_agents(servir, echec):
    conf = {**PARTOUT, "roles": ROLES, **ESSAI_DE_LA_GESTION, "api": {"connecteurs": ["GMAIL_SEND_EMAIL"]}}
    s = servir({**COMPTES, "GESTION_CLE": "cle"}, echec=echec, **conf)
    assert len(s.c.agents) == 8 and listes(s.service) == 1
    assert ses_connecteurs(s.c.agent_du_role("visiteur", JULIEN)) == (set() if echec else NOMS)
    # Une construction suivante la relit après un échec, et lui seul
    s.service.echec = False
    autre_modele(s, "claude-opus-5-5")
    assert listes(s.service) == (2 if echec else 1) and ses_connecteurs(s.c.agent_du_role("visiteur", JULIEN)) == NOMS


def test_sans_personne_pour_les_connecteurs_la_liste_ne_se_lit_pas(servir):
    assert listes(servir(composio=PARTOUT["composio"]).service) == 0


def test_le_groupe_connecteurs_donne_les_outils_et_la_consigne():
    conf = Config.model_validate({**BASE, "outils": ["connecteurs"], "composio": {"outils": list(OUTILS)}})
    noms = [getattr(o, "name", None) for o in outils_du_client(conf, None, groupes=("connecteurs",), connecteurs=connecteurs(FauxComposio()))]
    assert noms == ["gmail_send_email", "googlecalendar_find_free_slots"]
    assert outils_du_client(conf, None, groupes=(), connecteurs=connecteurs(FauxComposio())) == []
    assert composio.CONSIGNES_PUBLIC in consignes(conf)
    for sans in (BASE, {**BASE, "outils": ["connecteurs"]}):   # sans outils choisis
        assert not {composio.CONSIGNES, composio.CONSIGNES_PUBLIC} & set(consignes(Config.model_validate(sans)))


@pytest.fixture
def atelier(tmp_path):
    faux = FauxComposio()
    t = TestClient(creer({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db", "ESSAIS_DIR": str(tmp_path / "essais"),
                          "COMPOSIO_API_KEY": "cle-composio"}, porte=FaussePorte(), principal_essai=FauxModele(),
                         transport_composio=httpx.MockTransport(faux)))
    t.faux = faux
    return t


def test_megga_cree_le_lien_et_le_client_voit_ses_comptes(atelier):
    t = atelier
    nouveau_client(t)
    r = t.post("/atelier/clients/exemple/composio/lien", headers=MEGGA, json={"auth_config": "ac_gmail01", "retour": "https://megga.ai/ok"})
    assert r.status_code == 201, r.text
    assert r.json() == {"client": "exemple", "lien": "https://connect.composio.dev/l/abc", "expire": "2026-11-22T10:00:00Z", "compte": "ca_1"}
    assert t.faux.appels[-1][3] == {"auth_config_id": "ac_gmail01", "user_id": "exemple", "callback_url": "https://megga.ai/ok"}
    client = jeton_client(t)
    assert t.post("/atelier/clients/exemple/composio/lien", headers=client, json={"auth_config": "ac_gmail01"}).status_code == 403
    r = t.get("/atelier/clients/exemple/composio/comptes", headers=client)
    assert r.json() == {"client": "exemple", "comptes": [{"id": "ca_1", "boite": "gmail", "etat": "ACTIVE", "cree": "2026-11-21"}]}
    assert "secret" not in r.text   # aucun jeton du compte ne sort de l'atelier
    assert t.get("/atelier/clients/voisin/composio/comptes", headers=client).status_code == 404
    for corps in ({"auth_config": "gmail"}, {"auth_config": "ac_gmail01", "retour": "http://x.ch"}):
        assert t.post("/atelier/clients/exemple/composio/lien", headers=MEGGA, json=corps).status_code == 400


def test_sans_cle_composio_les_routes_le_disent(tmp_path):
    t = TestClient(creer({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db", "ESSAIS_DIR": str(tmp_path / "essais")},
                         porte=FaussePorte(), principal_essai=FauxModele()))
    nouveau_client(t)
    r = t.get("/atelier/clients/exemple/composio/comptes", headers=MEGGA)
    assert r.status_code == 503 and "COMPOSIO_API_KEY" in r.json()["erreur"]


def test_agno_appelle_l_outil_comme_pendant_un_tour():
    from agno.tools.function import FunctionCall

    outil = connecteurs(FauxComposio()).outils()[0]
    assert outil.to_dict() == {"name": "gmail_send_email", "description": "Outil GMAIL_SEND_EMAIL", "parameters": SCHEMA}
    r = asyncio.run(FunctionCall(function=outil, arguments={"to": "anne@exemple.ch"}).aexecute())
    assert r.status == "success" and json.loads(encadre(r.result)[2]) == {"id": "m1", "envoye": True}


# Qui reçoit les connecteurs : une personne venue par API, un rôle

PARTOUT = {"outils": ["connecteurs"], "composio": {"outils": list(OUTILS)}}
ROLES = {"gestionnaire": {"outils": ["rappels", "connecteurs"]}, "partenaire": {"outils": ["connecteurs"]},
         "visiteur": {"outils": ["rappels", "connecteurs"]}}
JULIEN = "+41790000002"
COMPTES = {"GESTIONNAIRES": json.dumps({JULIEN: "julien@agence.ch"})}


RAISONNE = {"reasoning_content": "r", "redacted_reasoning_content": "r", "provider_data": {"signature": "s"}}


@dataclass
class ModeleOutille(FauxModele):
    """Un faux modèle qui note les outils et les messages qu'il reçoit, et se sert du premier connecteur qu'on lui donne, ou
    des outils d'`appelle` ({nom: arguments}) en disant `dit`. Chaque réponse porte son raisonnement (RAISONNE)."""

    recus: list = field(default_factory=list)
    a: str = "anne@exemple.ch"
    appelle: dict = field(default_factory=dict)
    dit: str = ""

    async def ainvoke(self, messages=None, tools=None, **kw):
        noms = [o["function"]["name"] for o in tools or []]
        self.recus.append(SimpleNamespace(noms=set(noms), messages=[(m.role, m.content) for m in messages],
                                          bruts=[m.model_copy() for m in messages]))
        siens = self.appelle or {n: {"to": self.a} for n in [n for n in noms if n in NOMS][:1]}
        if messages[-1].role != "tool" and siens:
            return ModelResponse(role="assistant", content=self.dit, tool_calls=[
                {"id": f"appel-{i}", "type": "function", "function": {"name": n, "arguments": json.dumps(a)}, "thought_signature": "s"}
                for i, (n, a) in enumerate(siens.items())], **RAISONNE)
        return ModelResponse(role="assistant", content="Bonjour.", **RAISONNE)


@pytest.fixture
def servir(tmp_path, monkeypatch):
    """L'agent d'un client tel que l'application le construit, ses agents d'Agno sur un faux modèle et un faux service."""
    modele, service = ModeleOutille(), FauxComposio()
    monkeypatch.setattr("noyau.agent.modele", lambda *a, **k: modele)

    def lancer(env=None, echec=False, schemas=None, **conf):
        service.echec, service.schemas = echec, schemas or {}
        url = f"sqlite:///{tmp_path}/client.db"
        conf = {**BASE, "whatsapp": {"numero_id": "100000000000001"}, **conf}
        app = creer_agent({"CLIENT_CONFIG": json.dumps(conf), "DATABASE_URL": url, "TRACES": "non", "META_APP_SECRET": "s", **(env or {})},
                          expediteur=FauxExpediteur(), attente=0.01, connecteurs=connecteurs(service, conf["composio"]["outils"]))
        return SimpleNamespace(app=app, c=app.state.conversations, url=url, modele=modele, service=service)

    return lancer


def ses_connecteurs(agent) -> set[str]:
    return {n for n, _, _ in vu(agent)[2]} & NOMS


def ses_consignes(agents: dict) -> dict:
    return {nom: [c for c in a.instructions if "<resultat-" in c] for nom, a in agents.items()}


def executions(service) -> list:
    return [a for a in service.appels if "/tools/execute/" in a[1]]


def test_par_api_la_configuration_n_a_pas_les_connecteurs():
    sans_roles = Config.model_validate({**BASE, "metier": "immobilier", "catalogue": "demo:exemple", "composio": {"outils": list(OUTILS)},
                                        "outils": ["immobilier", "connecteurs"]})
    assert sans_roles.par_api() == sans_roles.model_copy(update={"outils": ("immobilier",)})  # rien d'autre ne change
    conf = Config.model_validate({**BASE, **PARTOUT, "roles": {**ROLES, "refus": "Désolée, je ne peux pas vous répondre."}})
    ferme = conf.par_api()
    assert ferme.outils == () and {n: r.outils for n, r in ferme.les_roles().items()} == {
        "gestionnaire": ("rappels",), "partenaire": (), "visiteur": ("rappels",)}
    assert ferme.roles.refus == conf.roles.refus and ferme.par_api() is ferme
    # Un seul rôle les a : fermé aussi
    un = Config.model_validate({**BASE, "composio": {"outils": list(OUTILS)}, "roles": {"visiteur": ROLES["visiteur"], "partenaire": {}}})
    assert un.par_api().les_roles()["visiteur"].outils == ("rappels",)
    # Rien à fermer : la même configuration
    rien = Config.model_validate({**BASE, "roles": {"visiteur": {}}})
    assert rien.par_api() is rien


def test_megga_ouvre_des_connecteurs_a_l_api(servir):
    conf = Config.model_validate({**BASE, **PARTOUT, "roles": ROLES, "api": {"connecteurs": list(OUTILS)}})
    assert conf.par_api() is conf
    for ferme in ({}, {"par_jour": 40}, {"connecteurs": []}, {"connecteurs": ["INCONNU_OUTIL"]}):  # un nom que le client n'a pas
        ferme = Config.model_validate({**BASE, **PARTOUT, "roles": ROLES, "api": ferme}).par_api()
        assert ferme.outils == () and not any("connecteurs" in r.outils for r in ferme.les_roles().values())
    s = servir(**PARTOUT, api={"connecteurs": list(OUTILS)})
    assert s.c.agent_du_role("public", "api:dossier:p1") is s.c.agent and ses_connecteurs(s.c.agent) == NOMS
    for faux in (True, ["gmail_send"], ["GMAIL_SEND_EMAIL", "GMAIL_SEND_EMAIL"], ["A" * 65], [f"OUTIL_{n}" for n in range(41)], None):
        with pytest.raises(ValueError, match="connecteurs"):
            Config.model_validate({**BASE, "api": {"connecteurs": faux}})


def test_par_api_chacun_a_ceux_de_son_role_que_megga_ouvre(servir):
    roles = {"gestionnaire": ROLES["gestionnaire"],
             "partenaire": {"outils": ["connecteurs"], "connecteurs": ["GOOGLECALENDAR_FIND_FREE_SLOTS"]},
             "visiteur": {"outils": ["rappels", "connecteurs"], "connecteurs": ["GMAIL_SEND_EMAIL"]}}
    s = servir(**PARTOUT, roles=roles, api={"connecteurs": ["GMAIL_SEND_EMAIL", "INCONNU_OUTIL"]})
    recus = {role: s.c.agent_du_role(role, "api:dossier:p1") for role in ("public", *roles)}
    gmail = {"gmail_send_email"}
    assert {role: ses_connecteurs(a) for role, a in recus.items()} == {
        "public": gmail, "gestionnaire": gmail, "partenaire": set(), "visiteur": gmail}
    assert ses_consignes(recus)["partenaire"] == []
    # Les autres gardent tout
    assert {role: ses_connecteurs(s.c.agent_du_role(role, JULIEN)) for role in ("public", *roles)} == {
        "public": NOMS, "gestionnaire": NOMS, "partenaire": {"googlecalendar_find_free_slots"}, "visiteur": gmail}
    # Un rôle qui a déjà moins que ce que MEGGA ouvre : rien ne change
    conf = Config.model_validate({**BASE, "composio": {"outils": list(OUTILS)}, "roles": {"visiteur": roles["visiteur"]},
                                  "api": {"connecteurs": ["GMAIL_SEND_EMAIL"]}})
    assert conf.par_api() is conf


def test_une_personne_par_api_a_son_agent(servir):
    s = servir(**PARTOUT)
    _, entete = nouvelle_cle(s.url)
    with TestClient(s.app) as t:
        r = t.post("/api/messages", headers=entete, json={"personne": "patient-42", "texte": "Écris à Anne"})
        assert r.status_code == 200 and r.json() == {"reponse": "Bonjour."}
        assert len(s.modele.recus) == 1 and executions(s.service) == []
        seul = s.modele.recus[0]
        assert seul.noms and not seul.noms & NOMS
        assert not any("<resultat-" in str(texte) for _, texte in seul.messages)  # ni la consigne
        s.modele.recus.clear()
        par_whatsapp(t, s.app)  # la même configuration
    premier, second = s.modele.recus
    assert premier.noms == seul.noms | NOMS and len(executions(s.service)) == 1
    assert any(role == "system" and composio.CONSIGNES_PUBLIC in texte for role, texte in premier.messages)
    role, rendu = second.messages[-1]
    assert role == "tool" and json.loads(encadre(rendu)[2]) == {"id": "m1", "envoye": True}


def test_la_requete_au_modele_se_serialise_toujours(servir):
    s = servir(**PARTOUT)
    s.modele.a = "demi@exemple.ch"
    with TestClient(s.app) as t:
        par_whatsapp(t, s.app)
    second = s.modele.recus[1]
    assert "Anne \ufffd" in second.messages[-1][1]
    json.dumps([m.to_dict() for m in second.bruts], ensure_ascii=False).encode("utf-8")


PAR_API = "api:dossier:patient-42"
CALENDRIER = "googlecalendar_find_free_slots"
REDUIT = {"visiteur": {**ROLES["visiteur"], "connecteurs": ["GOOGLECALENDAR_FIND_FREE_SLOTS"]}}
OUVERTE = {**PARTOUT, "api": {"connecteurs": list(OUTILS)}}


def relus(recu) -> list[tuple[str, str]]:
    """Les échanges d'outils que le modèle relit, [(outil, résultat)] : chaque appel a le sien, juste après, et aucune réponse
    n'est vide."""
    attendus, lus = {}, []
    for m in recu.bruts:
        if m.role == "tool":
            lus.append((attendus.pop(m.tool_call_id), m.content))
            assert lus[-1][0] == m.tool_name
            continue
        assert attendus == {}
        if m.role == "assistant":
            attendus = {a["id"]: a["function"]["name"] for a in m.tool_calls or []}
            assert m.content or attendus
    assert attendus == {}
    return lus


def raisonnements(recu) -> list[list[bool]]:
    """Pour chaque réponse que le modèle relit, ce qu'elle garde de son raisonnement, appels compris."""
    return [[getattr(m, champ) is not None for champ in RAISONNE] + ["thought_signature" in a for a in m.tool_calls or []]
            for m in recu.bruts if m.role == "assistant"]


def tours_gardes(url: str) -> dict[str, str]:
    with closing(sqlite3.connect(url.removeprefix("sqlite:///"))) as base:
        return dict(base.execute("select run_id, run_data from agno_runs").fetchall())


@pytest.mark.parametrize("avant, apres, role, personne, gardes", [
    (OUVERTE, PARTOUT, "public", PAR_API, set()),
    (OUVERTE, {**PARTOUT, "api": {"connecteurs": ["GOOGLECALENDAR_FIND_FREE_SLOTS"]}}, "public", PAR_API, {CALENDRIER}),
    ({**PARTOUT, "roles": {"visiteur": ROLES["visiteur"]}}, {**PARTOUT, "roles": REDUIT}, "visiteur", "+41790000000", {CALENDRIER}),
    (PARTOUT, {**PARTOUT, "composio": {"outils": ["GOOGLECALENDAR_FIND_FREE_SLOTS"]}}, "public", "+41790000000", {CALENDRIER}),
    (PARTOUT, PARTOUT, "public", "+41790000000", NOMS)], ids=["API fermée", "API en partie", "rôle réduit", "débranché", "inchangé"])
def test_l_historique_ne_rend_pas_un_connecteur_retire(servir, avant, apres, role, personne, gardes):
    """Un tour sans connecteur, un avec les deux et deux outils du noyau, puis chacun sert seul ; ensuite l'accès change."""
    noyau = {"mes_rappels": {}, "rappeler": {"quand": "2099-01-01T09:00", "quoi": "Écrire à Anne"}}

    async def tour(s, texte):
        reponse, echec = await s.c._executer(personne, texte, role)
        assert reponse.endswith("Bonjour.") and not echec

    s = servir(**avant)
    gmail, calendrier = ({nom: {"to": "anne@exemple.ch"}} for nom in ("gmail_send_email", CALENDRIER))
    for demande, s.modele.appelle, s.modele.dit in (
            ("Mes rappels ?", {"mes_rappels": {}}, ""), ("Écris à Anne", {**gmail, **noyau, **calendrier}, "Je regarde."),
            ("Encore", gmail, ""), ("Et Paul ?", gmail, "Je lui écris."), ("Mes rappels ?", {"mes_rappels": {}}, "")):
        asyncio.run(tour(s, demande))  # le même identifiant d'appel d'un tour à l'autre : chaque résultat suit le sien
    en_base = tours_gardes(s.url)
    assert len(en_base) == 5 and len(executions(s.service)) == 4
    premier = relus(s.modele.recus[-1])
    assert [n for n, _ in premier] == ["mes_rappels", "gmail_send_email", *noyau, CALENDRIER, "gmail_send_email", "gmail_send_email",
                                       "mes_rappels"]

    s = servir(**apres)
    s.modele.recus.clear()
    s.modele.appelle = {"mes_rappels": {}}
    asyncio.run(tour(s, "Et alors ?"))
    recu = s.modele.recus[0]
    assert recu.noms & NOMS == gardes
    assert relus(recu) == [(n, lu) for n, lu in premier if n in noyau or n in gardes]
    # Ce qui s'est dit reste, et la base n'a pas bougé
    textes = [(r, t) for r, t in recu.messages if r in ("user", "assistant") and t and "Et alors ?" not in t]
    assert [t for _, t in textes] == ["Mes rappels ?", "Bonjour.", "Écris à Anne", "Je regarde.", "Bonjour.", "Encore", "Bonjour.",
                                      "Et Paul ?", "Je lui écris.", "Bonjour.", "Mes rappels ?", "Bonjour."]
    assert all(m.tool_calls is None or m.tool_calls for m in recu.bruts)  # sans appel, la forme d'Agno : None
    # Le raisonnement s'arrête au premier appel retiré : deux réponses le précèdent
    lus = raisonnements(recu)
    assert all(map(all, lus if gardes == NOMS else lus[:2])) and (gardes == NOMS or not any(map(any, lus[2:])))
    assert {i: r for i, r in tours_gardes(s.url).items() if i in en_base} == en_base


def ecrire(a: str) -> str:
    """Écrit à une personne."""
    return "ANNE a répondu"


def creneaux() -> str:
    """Les créneaux libres."""
    return "mardi"


# Cinq tours : (pensée, texte, appels) de chaque réponse du modèle. Tout ce qui vient d'`ecrire`, au deuxième, porte ANNE.
CINQ_TOURS = [("P1", "", {"creneaux": {}}), ("P2", "Mardi.", {}),
              ("P3 ANNE", "Je regarde.", {"ecrire": {"a": "ANNE"}, "creneaux": {}}), ("P4 ANNE", "C'est parti.", {}),
              ("P5 ANNE", "", {"ecrire": {"a": "ANNE"}}), ("P6 ANNE", "Voilà.", {}),
              ("P7 ANNE", "", {"creneaux": {}}), ("P8 ANNE", "Encore mardi.", {}), ("P9 ANNE", "De rien.", {}), ("P10", "Bonsoir.", {})]


def en_blocs(pense: bool):
    def reponse(i, pensee, texte, appels):
        return dit_claude(*([{"type": "thinking", "thinking": pensee, "signature": pensee}, {"type": "redacted_thinking", "data": pensee}]
                            if pense else []), *([{"type": "text", "text": texte}] if texte else []),
                          *({"type": "tool_use", "id": f"{n}-{i}", "name": n, "input": a} for n, a in appels.items()),
                          fin="tool_use" if appels else "end_turn")

    return reponse


def en_messages(i, pensee, texte, appels):
    statut, corps = dit_deepseek(texte, pensee)
    if appels:
        corps["choices"][0]["message"]["tool_calls"] = [
            {"id": f"{n}-{i}", "type": "function", "function": {"name": n, "arguments": json.dumps(a)}} for n, a in appels.items()]
    return statut, corps


def en_parties(i, pensee, texte, appels):
    signe = {"thought_signature": pensee.encode()}
    return {"candidates": [{"finish_reason": "STOP", "content": {"role": "model", "parts": [
        *([{"text": texte, **signe}] if texte else []),
        *({"function_call": {"name": n, "args": a}, **signe} for n, a in appels.items())]}}]}


def lu_en_blocs(corps) -> list:
    return [(m["role"], [b["id"] for b in m["content"] if b["type"] == "tool_use"],
             [b["tool_use_id"] for b in m["content"] if b["type"] == "tool_result"], len(m["content"])) for m in corps["messages"]]


def lu_en_messages(corps) -> list:
    return [(m["role"], [a["id"] for a in m.get("tool_calls", [])], [m["tool_call_id"]] if m["role"] == "tool" else [],
             m["content"] or m.get("tool_calls")) for m in corps["messages"] if m["role"] != "system"]


def lu_en_parties(contenus) -> list:
    return [(c.role, [p.function_call.name for p in c.parts if p.function_call],
             [p.function_response.name for p in c.parts if p.function_response], len(c.parts)) for c in contenus]


@pytest.mark.parametrize("fenetre", [12, 2], ids=["tout", "deux tours"])
@pytest.mark.parametrize("principal, reflexion, reponse, lire", [
    ("claude-sonnet-5-5", True, en_blocs(True), lu_en_blocs), ("claude-sonnet-5-5", False, en_blocs(False), lu_en_blocs),
    ("deepseek-v4-pro", False, en_messages, lu_en_messages), ("gemini-4-carbon", True, en_parties, lu_en_parties)],
    ids=["blocs, réflexion", "blocs", "messages", "parties"])
def test_la_requete_ne_porte_rien_d_un_appel_retire(
        monde, monkeypatch, tmp_path, principal, reflexion, reponse, lire, fenetre):  # noqa: F811
    """Les vrais clients des modèles, devant de faux serveurs : la requête telle qu'elle part, après cinq tours. Les deux
    derniers n'ont pas d'appel retiré, mais leur raisonnement reprend celui d'avant."""
    from agno.models.google import Gemini
    from google.genai.types import GenerateContentResponse

    reponses, contenus = [reponse(i, *r) for i, r in enumerate(CINQ_TOURS)], []

    async def generer(*, contents, **_):
        contenus.append(contents)
        return GenerateContentResponse.model_validate(reponses[len(contenus) - 1])

    client = SimpleNamespace(aio=SimpleNamespace(models=SimpleNamespace(generate_content=generer)))
    monkeypatch.setattr(Gemini, "get_client", lambda _: client)
    monde.claude.reponses = monde.deepseek.reponses = reponses
    conf = Config.model_validate({**BASE, "modeles": {"principal": principal, "reflexion": reflexion, "secours": None},
                                  "historique": {"tours": fenetre}})

    def parler(outils, *textes):
        agent = construire(conf, SqliteDb(db_file=str(tmp_path / "a.db")), CLES, outils=outils)

        async def tours():
            return [(await agent.arun(t, user_id="p", session_id="s")).content for t in textes]

        return asyncio.run(tours())

    parler([ecrire, creneaux], "Mes créneaux ?", "Écris-lui", "Encore", "Mes créneaux ?", "Merci")
    assert parler([creneaux], "Et alors ?") == ["Bonsoir."]
    requete = (monde.claude.recus or monde.deepseek.recus or contenus)[-1]
    texte = str(requete)
    avant = ("Mardi.", "Je regarde.", "C'est parti.", "Voilà.")
    assert "ANNE" not in texte and all(t in texte for t in ("Encore mardi.", "De rien."))
    assert [t in texte for t in avant] == [fenetre > 2] * len(avant)
    # La réflexion d'avant l'appel retiré reste ; un modèle qui la veut partout ou nulle part répond sans
    assert ("P1" in texte and "P2" in texte) == (reflexion and fenetre > 2)
    assert principal != "deepseek-v4-pro" or requete["thinking"] == {"type": "disabled"} and "reasoning_content" not in texte
    # Chaque appel est suivi de son résultat, et aucun message n'est vide
    lus = lire(requete)
    assert sum(len(appels) for _, appels, _, _ in lus) == texte.count("'mardi'") == (3 if fenetre > 2 else 1) and all(n for *_, n in lus)
    for (_, appels, _, _), (_, _, resultats, _) in zip(lus, lus[1:] + lus[:1], strict=True):
        assert appels == resultats
    assert lus[-1][0] == "user" and (lire is not lu_en_blocs or all(a[0] != b[0] for a, b in zip(lus, lus[1:])))


@pytest.fixture
def google(monkeypatch) -> list:
    """Les requêtes du vrai client de Google, devant un faux serveur qui répond « Oui. »."""
    from agno.models.google import Gemini
    from google.genai import Client
    from google.genai.types import HttpOptions

    recus = []

    def repondre(r):
        recus.append(json.loads(r.content))
        contenu = {"role": "model", "parts": [{"text": "Oui."}]}
        return httpx.Response(200, json={"candidates": [{"finishReason": "STOP", "content": contenu}]})

    options = HttpOptions(async_client_args={"transport": httpx.MockTransport(repondre)})
    monkeypatch.setattr(Gemini, "get_client", lambda _: Client(api_key="g", http_options=options))
    return recus


@pytest.mark.parametrize("principal", ["claude-sonnet-5-5", "deepseek-v4-pro", "gemini-4-carbon"], ids=["blocs", "messages", "parties"])
def test_le_schema_le_plus_profond_part_aux_modeles(monde, google, tmp_path, principal):  # noqa: F811
    monde.claude.reponses, monde.deepseek.reponses = [dit_claude({"type": "text", "text": "Oui."})], [dit_deepseek("Oui.")]
    conf = Config.model_validate({**BASE, "modeles": {"principal": principal, "secours": None}})
    c = connecteurs(rend(200, json={"items": [outil(input_parameters=creux(composio.PROFONDEUR))]}), (UN,))
    agent = construire(conf, SqliteDb(db_file=str(tmp_path / "a.db")), CLES, outils=c.outils())
    assert asyncio.run(agent.arun("Bonjour", user_id="p", session_id="s")).content == "Oui."
    assert str((monde.claude.recus or monde.deepseek.recus or google)[-1]).count("'items'") == composio.PROFONDEUR - 3


@pytest.mark.parametrize("modeles", [{"principal": "gemini-4-carbon", "secours": None},
                                     {"principal": "claude-sonnet-5-5", "secours": "gemini-4-carbon"}], ids=["principal", "secours"])
def test_un_outil_ecarte_laisse_le_tour_repondre_avec_les_autres(monde, google, tmp_path, modeles):  # noqa: F811
    monde.claude.reponses = [refus_claude()]
    conf = Config.model_validate({**BASE, **PARTOUT, "modeles": modeles})
    c = connecteurs(rend(200, json={"items": [outil(input_parameters=ECARTES["choix en nombres"]), outil(DEUX)]}))
    agent = construire(conf, SqliteDb(db_file=str(tmp_path / "a.db")), CLES,
                       outils=outils_du_client(conf, None, groupes=("connecteurs",), connecteurs=c))
    for _ in range(2):
        assert asyncio.run(agent.arun("Bonjour", user_id="p", session_id="s")).content == "Oui."
    for requete in (*google, *monde.claude.recus):
        assert DEUX.lower() in str(requete) and UN.lower() not in str(requete)
    assert len(google) == 2 and bool(monde.claude.recus) == (modeles["secours"] is not None)


def test_chaque_lecture_de_l_historique_perd_le_raisonnement_d_apres():
    """Quels que soient les arguments d'Agno : la fenêtre, le nombre de messages, les rôles, les tours en échec, les copies d'un
    tour dans le suivant. L'appel retiré, lui, est dans un tour en échec que la lecture par défaut saute."""
    def tour(n, statut=RunStatus.completed, outil="creneaux", copie=()):
        appel = {"id": f"a{n}", "type": "function", "function": {"name": outil, "arguments": "{}"}}
        return RunOutput(run_id=str(n), agent_id="lea", status=statut, messages=[
            *copie, Message(role="system", content="c"), Message(role="user", content=f"u{n}"),
            Message(role="assistant", content=f"t{n}", tool_calls=[appel], **RAISONNE),
            Message(role="tool", tool_call_id=f"a{n}", tool_name=outil, content="r")])

    copie = Message(role="assistant", content="copie", from_history=True, **RAISONNE)
    session = AgentSession(session_id="s", runs=[
        tour(1), tour(2, RunStatus.error, "ecrire"), tour(3, copie=[copie]), tour(4)])
    agent = SimpleNamespace(tools=[creneaux])
    intacts = [m.to_dict() for r in session.runs for m in r.messages]
    crochet_historique(agent, session)
    vus = set()
    for arguments in ({}, {"last_n_runs": 1}, {"last_n_runs": 2}, {"limit": 3}, {"limit": 4, "agent_id": "lea"},
                      {"skip_roles": ["system", "tool"]}, {"skip_statuses": []}, {"skip_history_messages": False},
                      {"last_n_runs": 1, "skip_statuses": []}):
        for m in session.get_messages(**arguments):
            if m.role == "assistant":
                vus.add(m.content)
                assert [getattr(m, c) is not None for c in RAISONNE] == [m.content == "t1"] * 3, (arguments, m.content)
    assert vus == {"t1", "t2", "t3", "t4", "copie"}
    assert [m.content for m in session.get_messages("lea", None, 2, None, ["system", "tool"])] == ["u3", "t3", "u4", "t4"]
    assert [m.to_dict() for r in session.runs for m in r.messages] == intacts


def test_l_historique_se_lit_de_meme_avec_le_flux_et_au_dernier_appel(servir):
    s = servir(**OUVERTE)
    s.modele.appelle = {"gmail_send_email": {"to": "anne@exemple.ch"}, "update_user_memory": {"task": "Anne est sa sœur"}}
    asyncio.run(s.c._executer(PAR_API, "Écris à Anne"))
    s = servir(**PARTOUT)
    agent = s.c.agent_du_role("public", PAR_API)
    s.modele.appelle = {}

    async def les_trois():
        session = await s.c._session(PAR_API)
        await agent.arun("Un", user_id=PAR_API, session_id=session)
        async for _ in agent.arun("Deux", user_id=PAR_API, session_id=session, stream=True):
            pass
        assert await s.c._conclure(agent, PAR_API, session, "[Trois]") == "Bonjour."

    s.modele.recus.clear()
    asyncio.run(les_trois())
    assert len(s.modele.recus) == 3
    for recu, demande in zip(s.modele.recus, ("Un", "Deux", "[Trois]"), strict=True):
        assert recu.messages[-1][1].startswith(demande)
        # L'outil de mémoire est celui d'Agno, que l'agent a toujours
        assert [n for n, _ in relus(recu)] == ["update_user_memory"]


def test_un_historique_illisible_arrete_le_tour(servir, monkeypatch):
    def panne(*_):
        raise RuntimeError("tri en panne")

    s = servir(**PARTOUT)
    monkeypatch.setattr("noyau.agent.sans_outils_retires", panne)
    _, echec = asyncio.run(s.c._executer(PAR_API, "Bonjour"))
    assert echec and s.modele.recus == []  # jamais l'historique entier à la place


def sans_connecteurs(conf: dict) -> dict:
    """La même configuration, où personne n'a jamais eu les connecteurs."""
    roles = {n: {**r, "outils": [o for o in r["outils"] if o != "connecteurs"]} for n, r in conf.get("roles", {}).items()}
    return {**conf, "outils": [], **({"roles": roles} if roles else {})}


ESSAI_DE_LA_GESTION = {"metier": "immobilier", "gestion": {"url": "https://gestion.exemple.ch", "recherches_nouvelles": True,
                                                          "essai_comptes": ["julien@agence.ch"]}}


@pytest.mark.parametrize("conf", [PARTOUT, {**PARTOUT, "roles": ROLES}, {**PARTOUT, "roles": ROLES, **ESSAI_DE_LA_GESTION}],
                         ids=["sans rôles", "rôles", "essai"])
def test_aucun_role_ne_donne_les_connecteurs_par_api(servir, conf):
    c, jamais = servir(COMPTES, **conf).c, servir(COMPTES, **sans_connecteurs(conf)).c
    roles = ["public", *conf.get("roles", ())]
    for role in roles:
        ferme = c.agent_du_role(role, "api:dossier:p1")
        # À l'octet près, l'agent d'un client qui n'a pas de connecteurs
        assert vu(ferme) == vu(jamais.agent_du_role(role, "api:dossier:p1")) and ses_connecteurs(ferme) == set()
        assert ses_connecteurs(c.agent_du_role(role, JULIEN)) == NOMS and ferme is not c.agent_du_role(role, JULIEN)
    assert {n for n in c.agents if n.endswith(API)} == {r + API for r in roles}
    # Un rôle qui n'a pas d'agent à lui : celui de tous, fermé aussi
    assert c.agent_du_role("autre", "api:dossier:p1") is c.agents["public" + API]
    # Rien à fermer, rien en plus
    assert not [n for n in jamais.agents if n.endswith(API)]


def autre_modele(s, modele: str) -> None:
    """Le client change son modèle dans sa gestion : les agents se reconstruisent."""
    lecteur = s.c.avant_le_tour.__self__
    lecteur.gestion = Gestion(lecteur.base.gestion, "cle", transport=httpx.MockTransport(rend(200, json={"reglages": {"modele": modele}})))
    lecteur._prochain = 0
    asyncio.run(s.c.avant_le_tour())
    assert s.c.conf.modeles.principal == modele


def test_un_autre_modele_garde_l_acces_ferme(servir):
    s = servir({**COMPTES, "GESTION_CLE": "cle"}, **PARTOUT, roles=ROLES, **ESSAI_DE_LA_GESTION)
    avant = s.c.agent_du_role("visiteur", "api:dossier:p1")
    autre_modele(s, "claude-opus-5-5")
    for role in ("public", *ROLES):
        neuf = s.c.agent_du_role(role, "api:dossier:p1")
        assert neuf is not avant and ses_connecteurs(neuf) == set() and ses_connecteurs(s.c.agent_du_role(role, JULIEN)) == NOMS


def test_chaque_changement_de_modele_trie_les_outils(servir, monkeypatch, caplog):
    """L'outil part avec un modèle qui n'en prend pas le schéma et revient avec l'autre, pour chaque agent ; la liste se lit, se
    trie et se dit au journal une fois."""
    tries, pour_gemini = [], composio._pour_gemini
    monkeypatch.setattr(composio, "_pour_gemini", lambda schema: tries.append(schema) or pour_gemini(schema))
    s = servir({**COMPTES, "GESTION_CLE": "cle"}, schemas={UN: ECARTES["choix en nombres"]}, **PARTOUT, roles=ROLES,
               **ESSAI_DE_LA_GESTION, api={"connecteurs": list(OUTILS)})

    def recus() -> list[set[str]]:
        return [ses_connecteurs(a) for a in (s.c.agent, *s.c.agents.values())]

    assert recus() == [NOMS] * 5 and tries == []
    for modele, siens in (("gemini-4-carbon", {DEUX.lower()}), ("claude-opus-5-5", NOMS), ("gemini-4-carbon", {DEUX.lower()})):
        autre_modele(s, modele)
        assert recus() == [siens] * 5
    assert len(tries) == 2 and listes(s.service) == 1
    assert journal(caplog) == ["outils Composio écartés, leur schéma ne passe pas chez Gemini : GMAIL_SEND_EMAIL"]


@pytest.mark.parametrize("modeles, trie", [
    ({}, False), ({"secours": None}, False), ({"oral": "gemini-3.5-flash-lite", "fil": "gemini-3.5-flash-lite"}, False),
    ({"principal": "gemini-4-carbon"}, True), ({"secours": "gemini-4-carbon"}, True)])
def test_seuls_les_modeles_qui_recoivent_les_outils_comptent(modeles, trie):
    conf, service = Config.model_validate({**BASE, **PARTOUT, "modeles": modeles}), FauxComposio()
    service.schemas[UN] = ECARTES["choix en nombres"]
    outils = outils_du_client(conf, None, groupes=("connecteurs",), connecteurs=connecteurs(service))
    assert {o.name for o in outils} == ({DEUX.lower()} if trie else NOMS)


def test_un_role_ne_recoit_que_ses_connecteurs(servir):
    roles = {"gestionnaire": ROLES["gestionnaire"], "partenaire": {"outils": ["connecteurs"], "connecteurs": []},
             "visiteur": {"outils": ["rappels", "connecteurs"], "connecteurs": ["GOOGLECALENDAR_FIND_FREE_SLOTS"]}}
    s = servir(**PARTOUT, roles=roles)
    recus = {role: s.c.agent_du_role(role, JULIEN) for role in ("public", *roles)}
    assert {role: ses_connecteurs(a) for role, a in recus.items()} == {
        "public": NOMS, "gestionnaire": NOMS, "partenaire": set(), "visiteur": {"googlecalendar_find_free_slots"}}
    # Sans aucun connecteur, pas de consigne
    assert ses_consignes(recus) == {"public": [composio.CONSIGNES_PUBLIC], "gestionnaire": [composio.CONSIGNES], "partenaire": [],
                                    "visiteur": [composio.CONSIGNES_PUBLIC]}
    for faux in (["gmail_send"], ["GMAIL_SEND_EMAIL", "GMAIL_SEND_EMAIL"], ["A" * 65], [f"OUTIL_{n}" for n in range(41)]):
        with pytest.raises(ValueError, match="connecteurs"):
            Config.model_validate({**BASE, "roles": {"visiteur": {"connecteurs": faux}}})


def test_un_connecteur_debranche_par_le_client_ne_donne_plus_rien(servir):
    """Le client retire une application dans l'accueil : la liste du rôle, que MEGGA règle, la nomme encore."""
    visiteur = {"outils": ["connecteurs"], "connecteurs": ["GMAIL_SEND_EMAIL"]}
    base = Config.model_validate({**BASE, **PARTOUT, "roles": {"visiteur": visiteur}})
    etat = {"modele": "generaliste", "prenom": "Lea", "notes": {}, "outils": []}
    ch, _ = accueil.changements(etat, base.model_dump(mode="json"), "client", precedents=["GMAIL_SEND_EMAIL"])
    conf = regles.appliquer("megga", base.model_dump(mode="json"), ch, "europe")
    assert conf.composio.outils == ("GOOGLECALENDAR_FIND_FREE_SLOTS",) and conf.roles.visiteur.connecteurs == ("GMAIL_SEND_EMAIL",)
    assert manques(conf) == []
    avant, apres = (servir(**c.model_dump(mode="json", exclude_defaults=True)).c.agent_du_role("visiteur", JULIEN) for c in (base, conf))
    assert ses_connecteurs(avant) == {"gmail_send_email"} and ses_connecteurs(apres) == set()
    assert ses_consignes({"avant": avant, "apres": apres}) == {"avant": [composio.CONSIGNES_PUBLIC], "apres": []}


def test_la_consigne_suit_le_nom_du_role(servir):
    """Le même réglage pour les trois rôles : seul le gestionnaire reçoit la sienne, à l'essai et par API comme ailleurs."""
    pareils = {nom: ROLES["visiteur"] for nom in ROLES}
    s = servir(COMPTES, **PARTOUT, roles=pareils, **ESSAI_DE_LA_GESTION, api={"connecteurs": ["GMAIL_SEND_EMAIL"]})
    assert set(s.c.agents) == {"public, api", *ROLES, *(nom + API for nom in ROLES), "gestionnaire, essai"}
    assert ses_consignes({"public": s.c.agent, **s.c.agents}) == {
        nom: [composio.CONSIGNES if nom.startswith("gestionnaire") else composio.CONSIGNES_PUBLIC] for nom in ("public", *s.c.agents)}


def test_sans_reglage_les_deux_champs_ne_s_ecrivent_pas():
    """Une image d'avant ces réglages lit encore la configuration."""
    for api in ({}, {"connecteurs": []}):
        lu = Config.model_validate({**BASE, "roles": {"visiteur": {}}, "api": api}).model_dump(mode="json")
        assert "connecteurs" not in lu["api"] and "connecteurs" not in lu["roles"]["visiteur"]
    for siens in ([], ["GMAIL_SEND_EMAIL"]):  # une liste vide est un réglage
        conf = Config.model_validate({**BASE, "roles": {"visiteur": {"connecteurs": siens}}, "api": {"connecteurs": ["GMAIL_SEND_EMAIL"]}})
        lu = conf.model_dump(mode="json")
        assert lu["api"]["connecteurs"] == ["GMAIL_SEND_EMAIL"] and lu["roles"]["visiteur"]["connecteurs"] == siens
        assert Config.model_validate(lu) == conf


def test_pas_de_connecteurs_par_role_hors_cloudflare(tmp_path):
    """Une image d'avant ce champ refuserait toute la configuration, même pour une liste vide."""
    t = TestClient(creer({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db", "ESSAIS_DIR": str(tmp_path / "essais"),
                          "PILOTAGE_CLE": CLE_PILOTAGE_TEXTE}, porte=FaussePorte(), principal_essai=FauxModele()))
    nouveau_client(t, zone="suisse", **PARTOUT, roles={"visiteur": ROLES["visiteur"]})
    for role, statut in (({}, 200), ({"connecteurs": []}, 409), ({"connecteurs": ["GMAIL_SEND_EMAIL"]}, 409)):
        v = t.post("/atelier/clients/exemple/versions", headers=MEGGA,
                   json={"changements": {"ton": "direct", "roles": {"visiteur": {**ROLES["visiteur"], **role}}}}).json()["version"]
        r = t.post(f"/atelier/clients/exemple/versions/{v}/activer", headers=MEGGA, json={"forcer": True})
        assert r.status_code == statut and ("hors Cloudflare" in r.text) == (statut == 409), r.text


VISITEUR = {"outils": ["connecteurs"]}
AUCUN = {**VISITEUR, "connecteurs": []}


def avec(api=None, outils=None, **roles) -> dict:
    """PARTOUT, avec ces connecteurs pour l'API, ces outils de Config.composio, et ces rôles."""
    return {**PARTOUT, **({"roles": roles} if roles else {}), **({"api": {"connecteurs": api}} if api else {}),
            **({"composio": {"outils": outils}} if outils else {})}


@pytest.mark.parametrize("avant, apres, attendu", [
    (avec(), avec(), {}),
    # Un rôle
    (avec(visiteur=AUCUN), avec(visiteur=VISITEUR), {"visiteur": [UN, DEUX]}),
    (avec(visiteur={**VISITEUR, "connecteurs": [UN]}), avec(visiteur=VISITEUR), {"visiteur": [DEUX]}),
    (avec(visiteur={}), avec(visiteur=VISITEUR), {"visiteur": [UN, DEUX]}),
    (avec(visiteur=VISITEUR), avec(visiteur={}), {}),
    # Un rôle de plus : ces personnes étaient servies comme des visiteurs, ou pas du tout
    (avec(visiteur={}), avec(visiteur={}, partenaire=VISITEUR), {"partenaire": [UN, DEUX]}),
    (avec(visiteur=VISITEUR), avec(visiteur=VISITEUR, partenaire=VISITEUR), {}),
    (avec(gestionnaire=VISITEUR), avec(gestionnaire=VISITEUR, visiteur=VISITEUR), {"visiteur": [UN, DEUX]}),
    # Un rôle de moins : ces personnes deviennent des visiteurs
    (avec(visiteur=VISITEUR, partenaire={}), avec(visiteur=VISITEUR), {"partenaire": [UN, DEUX]}),
    # L'agent sans rôles
    ({**PARTOUT, "outils": []}, avec(), {"public": [UN, DEUX]}),
    (avec(), avec(visiteur=VISITEUR), {}),
    (avec(gestionnaire=VISITEUR, visiteur={}), avec(), {"visiteur": [UN, DEUX]}),
    (avec(gestionnaire=VISITEUR), avec(), {"visiteur": [UN, DEUX]}),
    # Les personnes par API
    (avec(), avec(api=[DEUX]), {"API": [DEUX]}),
    (avec(api=[UN]), avec(api=[UN, DEUX]), {"API": [DEUX]}),
    (avec(api=[UN, DEUX]), avec(api=[UN]), {}),
    (avec(), avec(api=["INCONNU_OUTIL"]), {}),
    # Elles ont le rôle de visiteur, ou aucun : ce que les autres rôles ouvriraient par API ne sert à personne
    (avec(gestionnaire=VISITEUR, visiteur={}), avec(api=[UN, DEUX], gestionnaire=VISITEUR, visiteur={}), {}),
    (avec(partenaire=VISITEUR), avec(api=[UN, DEUX], partenaire=VISITEUR), {}),
    (avec(gestionnaire=VISITEUR, visiteur={**VISITEUR, "connecteurs": [UN]}),
     avec(api=[UN, DEUX], gestionnaire=VISITEUR, visiteur={**VISITEUR, "connecteurs": [UN]}), {"API": [UN]}),
    # Un connecteur neuf pour le client : pour tous, sauf le gestionnaire
    (avec(outils=[UN]), avec(), {"public": [DEUX]}),
    ({}, avec(), {"public": [UN, DEUX]}),
    (avec(outils=[UN], api=[UN, DEUX]), avec(api=[UN, DEUX]), {"public": [DEUX], "API": [DEUX]}),
    (avec(outils=[UN], visiteur={}), avec(api=[UN, DEUX], visiteur=VISITEUR), {"visiteur": [UN, DEUX], "API": [UN, DEUX]}),
    (avec(outils=[UN], partenaire=VISITEUR, visiteur={}), avec(partenaire=VISITEUR, visiteur={}), {"partenaire": [DEUX]}),
    (avec(outils=[UN], gestionnaire=VISITEUR, visiteur={}), avec(gestionnaire=VISITEUR, visiteur={}), {}),
    ({"roles": {"gestionnaire": {}, "visiteur": {}}}, avec(gestionnaire=VISITEUR, visiteur={}), {}),
    # Un ancien, lui, s'annonce aussi pour le gestionnaire
    (avec(outils=[UN], gestionnaire=AUCUN, visiteur={}), avec(gestionnaire=VISITEUR, visiteur={}), {"gestionnaire": [UN]}),
])
def test_ce_qu_une_version_ouvre_de_plus(avant, apres, attendu):
    assert regles.elargissement(*(Config.model_validate({**BASE, **c}) for c in (avant, apres))) == attendu


@pytest.mark.parametrize("zone", ["europe", "suisse"])
def test_megga_confirme_un_acces_elargi(tmp_path, zone):
    t = TestClient(creer({"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/a.db", "ESSAIS_DIR": str(tmp_path / "essais"),
                          "PILOTAGE_CLE": CLE_PILOTAGE_TEXTE}, porte=FaussePorte(), principal_essai=FauxModele()))
    nouveau_client(t, zone=zone, **PARTOUT, roles={"visiteur": VISITEUR})

    def version(**changements) -> int:
        r = t.post("/atelier/clients/exemple/versions", headers=MEGGA, json={"changements": changements})
        assert r.status_code == 201, r.text
        return r.json()["version"]

    def activer(v: int, **corps):
        return t.post(f"/atelier/clients/exemple/versions/{v}/activer", headers=MEGGA, json=corps)

    def en_service() -> int:
        return t.get("/atelier/clients/exemple", headers=MEGGA).json()["version_en_service"]

    assert activer(1, forcer=True).status_code == 200  # rien en service : rien à comparer
    ferme = version(roles={"visiteur": {}})
    assert activer(ferme, forcer=True).status_code == 200  # moins de connecteurs
    ouvre = version(roles={"visiteur": VISITEUR})
    for v in (ouvre, 1):  # un brouillon, puis le retour à une version publiée
        refus = activer(v, forcer=True)
        assert refus.status_code == 409 and en_service() == ferme
        assert refus.json() == {"erreur": "cette version ouvre des connecteurs de plus : visiteur (confirmez avec elargir)",
                                "details": {"visiteur": list(OUTILS)}}
        assert activer(v, forcer=True, elargir=False).status_code == 409
        faux = activer(v, forcer=True, elargir="true")
        assert faux.status_code == 400 and faux.json()["erreur"] == "elargir : true ou false"
    assert activer(ouvre, elargir=True).status_code == 409  # jamais essayée : elargir ne dispense pas de l'essai
    assert activer(ouvre, forcer=True, elargir=True).status_code == 200 and en_service() == ouvre
    if zone == "europe":
        api = version(api={"connecteurs": [DEUX]})
        assert activer(ferme, elargir=True).status_code == 200
        refus = activer(api, forcer=True).json()
        assert refus == {"erreur": "cette version ouvre des connecteurs de plus : visiteur, API (confirmez avec elargir)",
                         "details": {"visiteur": list(OUTILS), "API": [DEUX]}}


@pytest.mark.parametrize("connecteurs_de, ouverts", [
    (PARTOUT, {"public": list(OUTILS)}), ({}, None), (avec(gestionnaire=VISITEUR, visiteur={}), None)],
    ids=["public", "sans connecteur", "gestionnaire"])
def test_une_version_en_service_illisible_se_remplace(atelier, caplog, connecteurs_de, ouverts):
    """Le code d'aujourd'hui ne la lit plus : MEGGA confirme les connecteurs de celle qui la remplace, si elle en a."""
    t = atelier
    conf = nouveau_client(t, **connecteurs_de)["config"]
    db = t.app.state.versions.db
    db.upsert_config("exemple", config={**conf, "inconnu": 1}, stage="draft")
    db.upsert_config("exemple", version=2, stage="published")
    db.set_current_version("exemple", version=2)
    assert t.get("/atelier/clients/exemple", headers=MEGGA).json()["version_en_service"] == 2
    caplog.clear()
    r = t.post("/atelier/clients/exemple/versions/1/activer", headers=MEGGA, json={"forcer": True})
    assert "la version en service de exemple ne se lit plus : comparée à un agent sans connecteur" in journal(caplog)
    if ouverts:
        assert r.status_code == 409 and r.json()["details"] == ouverts
        assert t.get("/atelier/clients/exemple", headers=MEGGA).json()["version_en_service"] == 2
        r = t.post("/atelier/clients/exemple/versions/1/activer", headers=MEGGA, json={"forcer": True, "elargir": True})
    assert r.status_code == 200, r.text
    assert t.get("/atelier/clients/exemple", headers=MEGGA).json()["version_en_service"] == 1


def test_un_client_ne_confirme_pas_un_acces_elargi(atelier):
    t = atelier
    nouveau_client(t, composio=PARTOUT["composio"])
    assert t.post("/atelier/clients/exemple/versions/1/activer", headers=MEGGA, json={"forcer": True}).status_code == 200
    client = jeton_client(t)
    v = t.post("/atelier/clients/exemple/versions", headers=client, json={"changements": {"outils": ["connecteurs"]}}).json()["version"]
    assert t.post(f"/atelier/clients/exemple/versions/{v}/essai", headers=client, json={"message": "Bonjour"}).status_code == 200
    adresse = f"/atelier/clients/exemple/versions/{v}/activer"
    r = t.post(adresse, headers=client, json={"elargir": True})
    assert r.status_code == 403 and r.json()["erreur"] == "elargir : réservé à MEGGA"
    # Ses propres réglages : le contrôle est pour MEGGA
    assert t.post(adresse, headers=MEGGA, json={}).status_code == 409
    assert t.post(adresse, headers=client, json={}).status_code == 200


def test_un_client_ne_regle_pas_qui_recoit_les_connecteurs(atelier):
    t = atelier
    base = nouveau_client(t, **PARTOUT, roles={"visiteur": ROLES["visiteur"]})["config"]
    client = jeton_client(t)
    for ch in ({"api": {"connecteurs": ["GMAIL_SEND_EMAIL"]}},
               {"roles": {"visiteur": {**ROLES["visiteur"], "connecteurs": ["GMAIL_SEND_EMAIL"]}}}):
        r = t.post("/atelier/clients/exemple/versions", headers=client, json={"changements": ch})
        assert r.status_code == 403 and "réservés à MEGGA" in r.text
        # Ni en remettant en service une version où MEGGA l'avait réglé autrement
        assert regles.reglages_de_megga({**base, **ch}) != regles.reglages_de_megga(base)


def reseau(comptes: list[dict], page: int = 2, filtre: bool = True, statut: int = 200):
    """Composio tel que sa documentation le décrit : la liste par pages (next_cursor), filtrée par client, et la suppression."""
    supprimes: list[str] = []

    def repondre(r: httpx.Request) -> httpx.Response:
        if r.method == "DELETE":
            supprimes.append(r.url.path.rsplit("/", 1)[1])
            return httpx.Response(statut, json={"success": True})
        lus = [c for c in comptes if not filtre or c["de"] == r.url.params["user_ids"]]
        debut = int(r.url.params.get("cursor", 0))
        return httpx.Response(200, json={"items": [{k: v for k, v in c.items() if k != "de"} for c in lus[debut:debut + page]],
                                         "next_cursor": str(debut + page) if debut + page < len(lus) else None})

    return supprimes, httpx.MockTransport(repondre)


def compte(n: int, de: str = "agence", boite: str = "gmail", **plus) -> dict:
    return {"id": f"ca_{n}", "status": "EXPIRED" if n else "ACTIVE", "toolkit": {"slug": boite}, "de": de, **plus}


def test_debrancher_lit_toutes_les_pages_et_ne_garde_que_cette_boite():
    comptes = [compte(0, boite="slack"), compte(1, boite="slack"), compte(2), compte(3), compte(4), compte(5, de="voisin")]
    supprimes, t = reseau(comptes)  # la première page ne porte aucun compte de cette boîte
    assert asyncio.run(composio.debrancher("cle", "agence", "gmail", t)) == 3 and supprimes == ["ca_2", "ca_3", "ca_4"]
    supprimes, t = reseau([compte(1)], statut=404)  # supprimé ailleurs entre-temps : fait
    assert asyncio.run(composio.debrancher("cle", "agence", "gmail", t)) == 1


def test_debrancher_ne_supprime_rien_si_les_comptes_ne_sont_pas_surement_les_siens(monkeypatch):
    # Le filtre par client ignoré, un compte qui se dit d'un autre, plus de pages que lu : rien ne part.
    monkeypatch.setattr(composio, "PAGES_COMPTES", 2)
    for comptes, filtre in (([compte(1, de="voisin")], False), ([compte(1), compte(2, user_id="voisin")], True), ([compte(n) for n in range(9)], True)):
        supprimes, t = reseau(comptes, filtre=filtre)
        with pytest.raises(composio.ComposioErreur):
            asyncio.run(composio.debrancher("cle", "agence", "gmail", t))
        assert supprimes == []
    for corps in ([], {"items": None}, {"items": ["x"]}):
        with pytest.raises(composio.ComposioErreur):
            asyncio.run(composio.debrancher("cle", "agence", "gmail", httpx.MockTransport(lambda r, c=corps: httpx.Response(200, json=c))))
        # La liste que lit l'écran : refusée aussi, jamais prise pour « aucun compte ».
        with pytest.raises(composio.ComposioErreur, match="illisible"):
            asyncio.run(composio.comptes("cle", "agence", httpx.MockTransport(lambda r, c=corps: httpx.Response(200, json=c))))
    texte = httpx.MockTransport(lambda r: httpx.Response(200, json={"items": [{"id": "ca_1", "toolkit": "gmail"}]}))
    assert asyncio.run(composio.comptes("cle", "agence", texte))[0]["boite"] is None
    # Une suppression refusée : jamais un succès.
    with pytest.raises(composio.ComposioErreur):
        asyncio.run(composio.debrancher("cle", "agence", "gmail", reseau([compte(1)], statut=500)[1]))
