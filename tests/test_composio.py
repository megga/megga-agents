"""Les connecteurs de Composio : les outils choisis par MEGGA, leur exécution, les liens de connexion de l'atelier."""

import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from atelier.app import creer
from noyau import composio
from noyau.agent import consignes
from noyau.app import outils_du_client
from noyau.config import Config, manques
from test_lot5 import ADMIN, MEGGA, FaussePorte, FauxModele, jeton_client, nouveau_client

BASE = {"id": "agence-lac", "nom_agent": "Lea", "entreprise": "Agence du Lac", "zone": "europe"}
OUTILS = ("GMAIL_SEND_EMAIL", "GOOGLECALENDAR_FIND_FREE_SLOTS")
SCHEMA = {"type": "object", "properties": {"to": {"type": "string"}, "body": {"type": "string"}}, "required": ["to"]}


class FauxComposio:
    """Le service de Composio : la liste des outils, leur exécution, les liens et les comptes, appels gardés."""

    def __init__(self, echec: bool = False):
        self.appels, self.echec = [], echec
        self.supprimes: set[str] = set()
        self.sans_filtre = False  # Composio qui ignorerait user_ids

    def __call__(self, requete: httpx.Request) -> httpx.Response:
        corps = json.loads(requete.content) if requete.content else None
        self.appels.append((requete.method, requete.url.path, dict(requete.url.params), corps, requete.headers.get("x-api-key")))
        if self.echec:
            return httpx.Response(500, text="panne")
        chemin = requete.url.path.removeprefix("/api/v3.1")
        if chemin == "/tools":
            slugs = requete.url.params["tool_slugs"].split(",")
            return httpx.Response(200, json={"items": [{"slug": s, "name": s.title(), "description": f"Outil {s}",
                                                        "input_parameters": SCHEMA, "version": "20260101_00"}
                                                       for s in slugs if s != "INCONNU_OUTIL"]})
        if chemin.startswith("/tools/execute/"):
            if corps["arguments"].get("to") == "sans-compte@exemple.ch":
                return httpx.Response(400, json={"error": {"message": "No connected account found for user agence-lac"}})
            if corps["arguments"].get("to") == "refus@exemple.ch":
                return httpx.Response(200, json={"successful": False, "error": "adresse refusée", "data": {}})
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
    rendu = asyncio.run(outils[0].entrypoint(to="anne@exemple.ch", body="Bonjour"))
    assert json.loads(rendu) == {"id": "m1", "envoye": True}
    _, chemin, _, corps, _ = faux.appels[-1]
    assert chemin == "/api/v3.1/tools/execute/GMAIL_SEND_EMAIL"
    assert corps == {"user_id": "agence-lac", "arguments": {"to": "anne@exemple.ch", "body": "Bonjour"}, "version": "20260101_00"}
    refus = asyncio.run(outils[0].entrypoint(to="refus@exemple.ch"))
    assert refus.startswith("Échec de l'outil : adresse refusée") and "ne dis pas le contraire" in refus
    sans_compte = asyncio.run(outils[0].entrypoint(to="sans-compte@exemple.ch"))
    assert sans_compte.startswith("Échec de l'outil : No connected account found for user agence-lac.")


def test_composio_en_panne_ne_bloque_pas_l_agent():
    assert connecteurs(FauxComposio(echec=True)).outils() == []
    c = connecteurs(FauxComposio())
    c.outils()
    c.transport = httpx.MockTransport(FauxComposio(echec=True))
    assert "injoignable" in asyncio.run(c.executer("GMAIL_SEND_EMAIL", None, {"to": "a@b.ch"}))


def test_le_groupe_connecteurs_donne_les_outils_et_la_consigne():
    conf = Config.model_validate({**BASE, "outils": ["connecteurs"], "composio": {"outils": list(OUTILS)}})
    noms = [getattr(o, "name", None) for o in outils_du_client(conf, None, groupes=("connecteurs",), connecteurs=connecteurs(FauxComposio()))]
    assert noms == ["gmail_send_email", "googlecalendar_find_free_slots"]
    assert outils_du_client(conf, None, groupes=(), connecteurs=connecteurs(FauxComposio())) == []
    assert composio.CONSIGNES in consignes(conf)
    assert composio.CONSIGNES not in consignes(Config.model_validate(BASE))
    assert composio.CONSIGNES not in consignes(Config.model_validate({**BASE, "outils": ["connecteurs"]}))   # sans outils choisis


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
    assert r.status == "success" and json.loads(r.result) == {"id": "m1", "envoye": True}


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
