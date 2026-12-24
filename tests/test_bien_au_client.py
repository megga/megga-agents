"""Un bien envoyé au client depuis Match (24.12.2026, packs/immobilier/bien_au_client.py) : POST /site/match, les accusés de
Meta, les deux boutons et l'état poussé à la gestion. L'expéditeur et la gestion sont simulés, rien ne sort. Numéros et noms
d'essai seulement."""

import asyncio
import hashlib
import hmac
import json
import re
import threading
import time
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from test_app import FauxAgent, attendre
from test_effacement import valeurs
from test_essai_comptes import noms, vu
from test_lot7_4 import CLE_SITE, CONF_WA, GREG, JULIEN, MARC, SECRET, FauxExp, FauxSite, Monde, _fiche_composee
from test_site_conversation import CLE_PANNEAU, CLIENT, appeler, signe

from noyau import config as configuration
from noyau import effacement, stockage
from noyau.app import creer
from noyau.typographie import Remplaceur
from noyau.whatsapp import Expediteur, PanneMeta, lire_accuses
from packs.immobilier import bien_au_client as module
from packs.immobilier.bien_au_client import EN_COURS_MAX, GARDE, MEDIA_GARDE, PREFIXE_ETAT
from packs.immobilier.gestion import CHEMIN
from packs.immobilier.visiteurs import ENVOIS_PAR_JOUR, jour

CLE = "0123456789abcdef0123456789abcdef"
CLE_B = "fedcba9876543210fedcba9876543210"
AUTRE = "+41790000077"
NUMERO_ID = "100000000000042"
ROUTE = "/clients/correspondances/envoi/etat"
MODELES = {"bien": {"nom": "fsp_agent_bien", "langue": "fr"}, "bien_en": {"nom": "fsp_agent_bien", "langue": "en"},
           "message": {"nom": "fsp_agent_attente", "langue": "fr"}}
VARIABLES = ["Paul", "Villa contemporaine, Cologny, 9 500 000 CHF"]
TEXTE = ("Bonjour Paul, un bien correspond à la recherche que vous avez confiée à Four Seasons Properties : Villa contemporaine, "
         "Cologny, 9 500 000 CHF. Touchez le bouton pour recevoir la fiche.")


def corps(cle=CLE, **autres):
    return {"cle": cle, "slug": "cologny-villa-lac", "numero": CLIENT, "langue": "fr",
            "variables": VARIABLES, "texte": TEXTE, **autres}


class Exp(FauxExp):
    """L'expéditeur simulé, avec les charges et le repère ; `pannes` : {méthode: [erreurs à lever, dans l'ordre]}."""

    def __init__(self):
        super().__init__()
        self.pannes, self.depots, self.pendant = {}, 0, None

    async def _peut_etre(self, quoi):
        if self.pannes.get(quoi):
            raise self.pannes[quoi].pop(0)

    async def modele(self, vers, nom, langue, variables, charge="", charges=None, repere=""):
        if self.pendant is not None:
            await self.pendant()
        await self._peut_etre("modele")
        self.envois.append(("modele", vers, nom, langue, variables, charges, repere))

    async def boutons(self, vers, corps, boutons, repere=""):
        await self._peut_etre("boutons")
        self.envois.append(("boutons", vers, corps, [(b["id"], b["titre"]) for b in boutons], repere))

    async def document(self, vers, nom, media_id="", lien="", legende=""):
        await self._peut_etre("document")
        await super().document(vers, nom, media_id, lien, legende)

    async def televerser(self, octets, type_, nom):
        await self._peut_etre("televerser")
        self.depots += 1
        return f"MEDIA{self.depots}"


class Site(FauxSite):
    """La gestion simulée, qui prend les états ; `statut` : ce qu'elle répond (0 : elle ne répond pas). `connu` : de même, quand le
    socle demande si elle a encore l'envoi (« en_route »), à part des états poussés. `masquee` : le bien l'est."""

    def __init__(self):
        super().__init__()
        self.pousses, self.statut, self.annonces, self.erreur = [], 200, 200, "Envoi introuvable."
        self.connu, self.masquee = 200, False

    def __call__(self, r):
        chemin = r.url.path.removeprefix("/api/gestion")
        if chemin == ROUTE:
            question = json.loads(r.content)["etat"] == "en_route"
            if (self.connu if question else self.statut) == 0:
                raise httpx.ConnectError("coupée")
            if question:
                return httpx.Response(self.connu, json={} if self.connu < 400 else {"erreur": self.erreur})
            self.pousses.append((r.headers["x-gestion-compte"], json.loads(r.content)))
            return httpx.Response(self.statut, json={} if self.statut < 400 else {"erreur": self.erreur})
        if chemin.startswith("/annonces/") and self.annonces != 200:
            return httpx.Response(self.annonces, json={"erreur": "panne"})
        rep = super().__call__(r)
        if self.masquee and re.fullmatch(r"/annonces/[a-z0-9-]+", chemin):
            d = json.loads(rep.content)
            return httpx.Response(200, json={**d, "annonce": {**d["annonce"], "masquee": True}})
        return rep

    def etats(self):
        return [(c["etat"], c["motif"], c["reponse"]) for _, c in self.pousses]


def conf_de(modeles=None, **gestion):
    d = CONF_WA.model_dump(mode="json")
    return configuration.Config.model_validate({**d, "modeles_meta": MODELES if modeles is None else modeles,
                                                "gestion": {**d["gestion"], "envoi_match": True, **gestion}})


class Decor:
    def __init__(self, tmp_path, monkeypatch, conf=None):
        conf = conf or conf_de()
        self.url = f"sqlite:///{tmp_path}/match.db"
        self.m = Monde(self.url, conf)
        self.exp, self.site = Exp(), Site()
        self.m.s.exp = self.m.exp = self.exp
        self.m.s.gestion._transport = httpx.MockTransport(self.site)
        self.composees = _fiche_composee(self.m, monkeypatch)
        env = {"CLIENT_CONFIG": json.dumps(conf.model_dump(mode="json")), "DATABASE_URL": self.url, "META_APP_SECRET": SECRET,
               "INTERNE_TOKEN": "interne", "GESTIONNAIRES": json.dumps({GREG: "greg@agence.ch", JULIEN: "julien@agence.ch"}),
               "SITE_CLE": CLE_SITE, "SITE_PANNEAU_CLE": CLE_PANNEAU, "TRACES": "non",
               "SITE_COMPTES": json.dumps({"greg-essai": GREG, "julien-essai": JULIEN, "client-essai": CLIENT})}
        self.agents = {n: FauxAgent("Réponse.") for n in ("gestionnaire", "partenaire", "visiteur")}
        self.app = creer(env, agent=FauxAgent("public"), agents=self.agents, expediteur=self.exp, attente=0.01,
                         relations=self.m.relations)
        self.b = self.m.relations.bien_au_client
        self.etats = self.m.etats
        self.n = 0

    def envoyer(self, t, c=None, compte="greg-essai"):
        return appeler(t, "POST", "/site/match", corps() if c is None else c, compte=compte)

    def fini(self, t):
        t.portal.call(attendre(self.app))

    def envoye(self, t, **autres):
        r = self.envoyer(t, corps(**autres))
        assert (r.status_code, r.json()) == (200, {"etat": "en_route", "motif": None}), r.text
        self.fini(t)

    def meta(self, t, valeur):
        """Un webhook de Meta, signé, puis ce qu'il lance."""
        c = json.dumps({"object": "whatsapp_business_account", "entry": [{"changes": [{"field": "messages", "value": {
            "metadata": {"phone_number_id": NUMERO_ID}, **valeur}}]}]}).encode()
        r = t.post("/whatsapp", content=c, headers={"x-hub-signature-256": "sha256=" + hmac.new(SECRET.encode(), c, hashlib.sha256).hexdigest()})
        assert r.status_code == 200, r.text
        self.fini(t)

    def accuse(self, t, statut, cle=CLE, code=None, **autres):
        # Le destinataire manque : Meta n'en donne pas toujours un, l'envoi se retrouve par sa clé.
        self.meta(t, {"statuses": [{"status": statut, "biz_opaque_callback_data": f"bien:{cle}",
                                    **({"errors": [{"code": code, "title": "Undeliverable"}]} if code else {}), **autres}]})

    def touche(self, t, charge, de=CLIENT):
        self.n += 1
        self.meta(t, {"messages": [{"id": f"wamid.t{self.n}", "from": de[1:], "timestamp": str(int(time.time())), "type": "button",
                                    "button": {"payload": charge, "text": "Recevoir la fiche"}}]})

    def ligne(self, cle=CLE):
        trouve = self.etats.trouver(PREFIXE_ETAT + cle)
        return trouve and trouve[1]

    def vieillir(self, cle=CLE, **champs):
        personne, ligne = self.etats.trouver(PREFIXE_ETAT + cle)
        self.etats.ecrire(personne, PREFIXE_ETAT + cle, {**ligne, **champs})

    def compteur(self, qui=GREG):
        return (self.etats.lire(qui, "envois") or {}).get("n", 0)


@pytest.fixture
def d(tmp_path, monkeypatch):
    return Decor(tmp_path, monkeypatch)


# Ce qui part


def test_hors_fenetre_le_modele_part_avec_deux_charges(d):
    with TestClient(d.app) as t:
        r = d.envoyer(t)
        assert r.status_code == 200 and r.json() == {"etat": "en_route", "motif": None} and r.headers["cache-control"] == "no-store"
        d.fini(t)
    assert d.exp.envois == [("modele", CLIENT, "fsp_agent_bien", "fr", VARIABLES, [f"bien:oui:{CLE}", f"bien:non:{CLE}"], f"bien:{CLE}")]
    # La fiche anonyme, la commune à la place de l'adresse, déposée avant le message.
    fiche, version, sans_prix = d.composees[0]
    assert (version, sans_prix, fiche["adresse"], d.exp.depots) == ("anonyme", False, "Cologny", 1)
    assert d.site.pousses == [("greg@agence.ch", {"cle": CLE, "etat": "envoye", "motif": None, "reponse": None})]
    assert d.compteur() == 1
    # L'agent du client sait ce qui lui a été écrit ; le fil aussi.
    assert d.etats.lire(CLIENT, "visiteur")["messages"][-1]["texte"] == TEXTE
    assert [(x["sens"], x["genre"], x["texte"]) for x in stockage.Fil(d.url).messages(CLIENT)] == [("envoye", "modele", TEXTE)]


def test_dans_la_fenetre_le_texte_part_avec_deux_boutons(d):
    d.m.ecrit(CLIENT)
    with TestClient(d.app) as t:
        d.envoye(t)
    assert d.exp.envois == [("boutons", CLIENT, TEXTE, [(f"bien:oui:{CLE}", "Recevoir la fiche"), (f"bien:non:{CLE}", "Pas pour moi")],
                             f"bien:{CLE}")]


def test_en_anglais_le_modele_et_les_boutons_anglais(d):
    with TestClient(d.app) as t:
        d.envoye(t, langue="en")
        d.m.ecrit(CLIENT)
        d.envoye(t, langue="en", cle=CLE_B)
    assert d.exp.envois[0][2:4] == ("fsp_agent_bien", "en")
    assert [titre for _, titre in d.exp.envois[1][3]] == ["Receive the brochure", "Not for me"]


@pytest.mark.parametrize("numero", [CLIENT, CLIENT[1:], "0790000090", "+41 79 000 00 90"])
def test_le_numero_devient_international(d, numero):
    with TestClient(d.app) as t:
        d.envoye(t, numero=numero)
    assert d.exp.envois[0][1] == CLIENT


def test_la_meme_cle_ne_part_qu_une_fois(d):
    with TestClient(d.app) as t:
        # Deux clics au même instant.
        depart, rendus = threading.Barrier(2), []

        def un():
            depart.wait()
            rendus.append(d.envoyer(t).json())

        fils = [threading.Thread(target=un) for _ in range(2)]
        [f.start() for f in fils]
        [f.join(10) for f in fils]
        d.fini(t)
        assert [r["etat"] in ("en_route", "envoye") for r in rendus] == [True, True]
        # Une réponse perdue, redemandée plus tard : l'état connu.
        assert d.envoyer(t).json() == {"etat": "envoye", "motif": None}
        d.fini(t)
        # La même clé pour un autre numéro ne part pas non plus ; un autre compte n'en apprend rien.
        assert d.envoyer(t, corps(numero=AUTRE)).json()["etat"] == "envoye"
        assert d.envoyer(t, compte="julien-essai").status_code == 409
        d.fini(t)
    assert len(d.exp.envois) == 1 and d.compteur() == 1 and d.compteur(JULIEN) == 0


# Les verrous


def test_reglage_eteint_404(tmp_path, monkeypatch):
    d = Decor(tmp_path, monkeypatch, conf_de(envoi_match=False))
    with TestClient(d.app) as t:
        assert d.envoyer(t).status_code == 404
        # Une ligne d'avant l'extinction : ni accusé, ni toucher, ni échéance n'y touchent, et la gestion n'est pas appelée.
        ligne = {"compte": "greg@agence.ch", "slug": "cologny-villa-lac", "langue": "fr", "etat": "en_route", "motif": None,
                 "reponse": None, "media": None, "fiche": None, "cree": time.time() - 9999, "a_dire": {"depuis": time.time(), "apres": 0}}
        d.etats.ecrire(CLIENT, PREFIXE_ETAT + CLE, ligne)
        d.accuse(t, "delivered")
        d.touche(t, f"bien:oui:{CLE}")
        assert t.portal.call(d.b.echeance, time.time()) is None
        assert d.ligne() == ligne
    assert d.exp.envois == [] and d.site.appels == [] and d.site.pousses == []


def test_l_essai_des_autres_reglages_ne_le_limite_pas(tmp_path, monkeypatch):
    """Un compte hors de l'essai envoie quand même : la gestion a déjà choisi qui a le bouton."""
    d = Decor(tmp_path, monkeypatch, conf_de(essai_comptes=["julien@agence.ch"]))
    with TestClient(d.app) as t:
        assert d.envoyer(t).json()["etat"] == "en_route"
        d.fini(t)
    assert len(d.exp.envois) == 1 and d.site.pousses[0][0] == "greg@agence.ch"


def test_le_reglage_est_eteint_par_defaut_et_hors_de_l_essai():
    assert "envoi_match" not in configuration.REGLAGES_EN_ESSAI and CONF_WA.gestion.envoi_match is False
    g = conf_de(essai_comptes=["julien@agence.ch"], recherches_nouvelles=True).gestion
    assert g.pour("greg@agence.ch").envoi_match and not g.pour("greg@agence.ch").recherches_nouvelles


def test_les_agents_ne_changent_pas(tmp_path):
    """Allumé ou éteint, ce que le modèle voit (consignes, outils) est le même à l'octet."""
    def agents(nom, conf):
        env = {"CLIENT_CONFIG": json.dumps(conf.model_dump(mode="json")), "DATABASE_URL": f"sqlite:///{tmp_path}/{nom}.db",
               "GESTIONNAIRES": json.dumps({GREG: "greg@agence.ch"}), "GESTION_CLE": "cle", "ANTHROPIC_API_KEY": "essai",
               "META_APP_SECRET": "s", "TRACES": "non"}
        return creer(env, expediteur=Exp()).state.conversations
    a, b = agents("allume", conf_de()), agents("eteint", conf_de(envoi_match=False))
    for role, personne in (("gestionnaire", GREG), ("partenaire", MARC), ("visiteur", CLIENT)):
        assert vu(a.agent_du_role(role, personne)) == vu(b.agent_du_role(role, personne)) and noms(a.agent_du_role(role, personne))


def test_la_route_est_signee_et_son_corps_controle(d):
    with TestClient(d.app) as t:
        assert t.post("/site/match", content=b"{}").status_code == 401
        brut = json.dumps(corps(), ensure_ascii=False)
        ailleurs = signe("greg-essai", "POST", brut, chemin="/site/envoi")
        assert appeler(t, "POST", "/site/match", brut, entetes=ailleurs).status_code == 403
        assert d.envoyer(t, compte="client-essai").status_code == 403
        mauvais = [{"cle": "A" * 32}, {"cle": CLE[:31]}, {"slug": "Villa#"}, {"slug": ""}, {"langue": "de"}, {"variables": VARIABLES[:1]},
                   {"variables": [*VARIABLES[:1], " "]}, {"variables": [*VARIABLES[:1], 4]}, {"variables": "Paul"}, {"texte": ""},
                   {"texte": "a" * 1025}, {"texte": None}, {"numero": 41790000090}, {"nom": "Paul"}, {"de_trop": 1}]
        for m in mauvais:
            assert d.envoyer(t, corps(**m)).status_code == 400, m
        c = corps()
        del c["texte"]
        assert d.envoyer(t, c).status_code == 400
        d.fini(t)
    assert d.exp.envois == [] and d.ligne() is None


# Les refus


def test_refus_avant_tout_envoi(d):
    d.m.partenaires.inscrire(MARC, "Marc Essai", GREG)
    d.m.bloques.bloquer(AUTRE, GREG)
    rue = "Une villa au chemin du Lac, à Cologny."
    with TestClient(d.app) as t:
        def refus(**autres):
            r = d.envoyer(t, corps(**autres))
            assert r.status_code == 200 and r.json()["etat"] == "echec"
            return r.json()["motif"]

        assert (refus(numero=JULIEN), refus(numero=MARC), refus(numero="079")) == ("equipe", "partenaire", "numero")
        assert refus(numero=AUTRE) == "bloque"
        assert refus(slug="inconnu") == refus(texte=rue) == refus(variables=["Paul", "Villa, chemin du Lac, Cologny, 1"]) == "bien"
        aujourdhui = jour(time.time(), d.m.conf.fuseau)
        d.etats.ecrire(GREG, "envois", {"jour": aujourdhui, "n": ENVOIS_PAR_JOUR})
        assert refus() == "plafond"
        # Rien de rangé : la même clé, une fois la cause levée, part.
        assert d.ligne() is None and d.site.pousses == [] and d.exp.envois == [] and d.composees == []
        d.etats.ecrire(GREG, "envois", {"jour": aujourdhui, "n": ENVOIS_PAR_JOUR - 1})
        d.envoye(t)
        assert refus(cle=CLE_B) == "plafond"
    assert d.compteur() == ENVOIS_PAR_JOUR and len(d.exp.envois) == 1


def test_la_gestion_injoignable_n_est_pas_un_refus_du_bien(d):
    d.site.annonces = 503
    with TestClient(d.app) as t:
        assert d.envoyer(t).status_code == 502 and d.ligne() is None
        d.site.annonces = 200
        d.envoye(t)
    assert len(d.exp.envois) == 1


@pytest.mark.parametrize("ou", ["composition", "depot"])
def test_la_fiche_en_echec(d, monkeypatch, ou):
    if ou == "depot":
        d.exp.pannes["televerser"] = [RuntimeError("Meta dépôt 400")]
    else:
        d.m.s.modele_fiche = None
    with TestClient(d.app) as t:
        d.envoye(t)
        assert d.envoyer(t).json() == {"etat": "echec", "motif": "fiche"}
    # Rien n'est parti : l'envoi est rendu au jour.
    assert d.exp.envois == [] and d.site.etats() == [("echec", "fiche", None)] and d.compteur() == 0


def test_sans_modele_regle_rien_ne_part(tmp_path, monkeypatch):
    """Hors des 24 heures, sans « bien » réglé : aucun repli par le modèle « message »."""
    d = Decor(tmp_path, monkeypatch, conf_de({k: MODELES[k] for k in ("message", "bien")}))
    with TestClient(d.app) as t:
        assert d.envoyer(t, corps(langue="en")).json() == {"etat": "echec", "motif": "modele"}
        d.fini(t)
        assert d.exp.envois == [] and d.composees == [] and d.compteur() == 0
        d.m.ecrit(CLIENT)
        d.envoye(t, langue="en")  # dans les 24 heures, pas besoin de modèle
    assert [e[0] for e in d.exp.envois] == ["boutons"]


def test_la_fenetre_se_ferme_pendant_la_fiche(tmp_path, monkeypatch):
    d = Decor(tmp_path, monkeypatch, conf_de({"message": MODELES["message"]}))
    d.m.ecrit(CLIENT)
    ouvertes = iter([True, False])
    monkeypatch.setattr(module, "fenetre_ouverte", lambda *_: next(ouvertes))
    with TestClient(d.app) as t:
        d.envoye(t)
    assert d.exp.envois == [] and d.site.etats() == [("echec", "modele", None)]


def test_le_numero_bloque_pendant_la_fiche(d):
    televerser = d.exp.televerser

    async def bloquer(*a):
        d.m.bloques.bloquer(CLIENT, GREG)
        return await televerser(*a)

    d.exp.televerser = bloquer
    with TestClient(d.app) as t:
        d.envoye(t)
    assert d.exp.envois == [] and d.site.etats() == [("echec", "bloque", None)] and d.compteur() == 0


def test_meta_refuse_ou_ne_dit_rien(d, caplog):
    d.exp.pannes["modele"] = [RuntimeError(f"Meta 400 {CLIENT}"), PanneMeta("Meta 503"), httpx.ReadTimeout("x"), httpx.ConnectError("x")]
    attendus = [("echec", "meta"), ("incertain", None), ("incertain", None), ("echec", "meta")]
    with TestClient(d.app) as t:
        for i, (etat, motif) in enumerate(attendus):
            d.envoye(t, cle=f"{i:032x}")
            assert d.envoyer(t, corps(f"{i:032x}")).json() == {"etat": etat, "motif": motif}
    assert [(e, m) for e, m, _ in d.site.etats()] == attendus
    # Ce que Meta n'a pas pris est rendu au jour ; un départ incertain compte.
    assert d.compteur() == 2 and CLIENT[1:] not in caplog.text and "Paul" not in caplog.text


# Les accusés


def test_lire_accuses():
    def lu(*statuts, numero=NUMERO_ID, objet="whatsapp_business_account", champ="messages"):
        return lire_accuses({"object": objet, "entry": [{"changes": [{"field": champ, "value": {
            "metadata": {"phone_number_id": numero}, "statuses": list(statuts)}}]}]}, NUMERO_ID)
    r = {"biz_opaque_callback_data": f"bien:{CLE}"}
    assert lu({"status": "delivered", **r}, {"status": "read", **r}) == [(CLE, "remis", "")] * 2
    assert lu({"status": "failed", **r, "errors": [{"code": 131026, "title": "Undeliverable"}]}) == [(CLE, "refuse", "131026")]
    assert lu({"status": "failed", **r}) == lu({"status": "failed", **r, "errors": [{"code": f"x {CLIENT}"}]}) == [(CLE, "refuse", "")]
    assert lu({"status": "sent", **r}, {"status": "delivered"}, {"status": "read", "biz_opaque_callback_data": 3}, "x",
              {"status": "read", "biz_opaque_callback_data": f"bien:{CLE}0"}) == []
    assert lu({"status": "read", **r}, numero="1") == lu({"status": "read", **r}, objet="page") == lu({"status": "read", **r}, champ="x") == []
    assert lire_accuses([], NUMERO_ID) == lire_accuses({}, NUMERO_ID) == []


def test_remis_avant_la_fin_de_l_envoi(d):
    async def accuse():
        await d.b.accuse(CLE, "remis", "")

    d.exp.pendant = accuse
    with TestClient(d.app) as t:
        d.envoye(t)
        assert d.envoyer(t).json() == {"etat": "remis", "motif": None}
    assert d.site.etats()[-1] == ("remis", None, None) and "envoye" not in [e for e, _, _ in d.site.etats()]


@pytest.mark.parametrize("statut", ["read", "delivered"])
def test_lu_vaut_remis(d, statut):
    with TestClient(d.app) as t:
        d.envoye(t)
        d.accuse(t, statut)
    assert d.site.etats() == [("envoye", None, None), ("remis", None, None)]


def test_un_etat_ne_recule_pas(d):
    with TestClient(d.app) as t:
        d.envoye(t)
        d.accuse(t, "delivered")
        for statut in ("read", "delivered", "sent"):
            d.accuse(t, statut)
        d.accuse(t, "failed", code=131026)
        assert d.envoyer(t).json() == {"etat": "remis", "motif": None}
        d.accuse(t, "delivered", cle=CLE_B)  # une clé inconnue
    assert d.site.etats() == [("envoye", None, None), ("remis", None, None)]


@pytest.mark.parametrize("code, motif", [(131026, "numero"), (131049, "meta"), (None, "meta")])
def test_refuse_par_meta_dit_pourquoi(d, code, motif):
    """La gestion lit un motif ; le code de Meta reste au journal, une fois, sans numéro ni nom."""
    with TestClient(d.app) as t:
        d.envoye(t)
        d.accuse(t, "failed", code=code, recipient_id=CLIENT[1:])
        assert d.envoyer(t).json() == {"etat": "refuse", "motif": motif}
        d.fini(t)
    assert d.site.etats() == [("envoye", None, None), ("refuse", motif, None)]
    journal = [x["detail"] for x in stockage.Journal(d.url).evenements("envoi_refuse", 0)]
    assert journal == ([f"{code} Undeliverable"] if code else ["?"])


def test_apres_un_refus_une_nouvelle_cle_repart(d):
    """La gestion tire une nouvelle clé après « refuse » ou « echec » : le bien repart, l'envoi d'avant garde son état."""
    with TestClient(d.app) as t:
        d.envoye(t)
        d.accuse(t, "failed", code=131026)
        d.envoye(t, cle=CLE_B)
        d.accuse(t, "delivered", cle=CLE_B)
        assert d.envoyer(t).json() == {"etat": "refuse", "motif": "numero"}
        assert d.envoyer(t, corps(CLE_B)).json() == {"etat": "remis", "motif": None}
    assert [e[-1] for e in d.exp.envois] == [f"bien:{CLE}", f"bien:{CLE_B}"]


@pytest.mark.parametrize("panne", [PanneMeta("Meta 503"), httpx.ReadTimeout("x")])
def test_la_meme_cle_apres_incertain_ne_double_rien(d, panne):
    """Meta a pu prendre le message : la gestion garde la clé, et ni un nouvel « Envoyer », ni l'échéance ne le renvoient."""
    essais, modele = [], d.exp.modele

    async def compter(*a, **k):
        essais.append(a[0])
        return await modele(*a, **k)

    d.exp.modele, d.exp.pannes["modele"] = compter, [panne]
    with TestClient(d.app) as t:
        d.envoye(t)
        for _ in range(2):
            assert d.envoyer(t).json() == {"etat": "incertain", "motif": None}
            d.fini(t)
        t.portal.call(d.b.echeance, time.time() + EN_COURS_MAX + 1)
        d.fini(t)
        assert essais == [CLIENT] and d.exp.depots == 1 and d.compteur() == 1
        d.accuse(t, "delivered")
        assert d.envoyer(t).json() == {"etat": "remis", "motif": None}
        d.fini(t)
    assert essais == [CLIENT] and d.site.etats() == [("incertain", None, None), ("remis", None, None)]


# Les deux boutons


def test_recevoir_la_fiche_une_seule_fois(d):
    with TestClient(d.app) as t:
        d.envoye(t)
        d.touche(t, f"bien:oui:{CLE}")
        d.touche(t, f"bien:oui:{CLE}")
        d.vieillir(fiche={"prise": time.time() - 86_400, "partie": True})  # le lendemain, encore
        d.touche(t, f"bien:oui:{CLE}")
    # Le fichier déjà déposé, sans recomposer ; le client a répondu, donc le message lui est bien parvenu.
    assert d.exp.pour(CLIENT, "document") == [("document", CLIENT, "villa-contemporaine-avec-vue-sur-le-lac.pdf", "MEDIA1")]
    assert len(d.exp.envois) == 2 and len(d.composees) == 1
    assert d.site.etats()[-1] == ("remis", None, "fiche") and [r for _, _, r in d.site.etats()].count("fiche") == 1
    assert d.agents["visiteur"].appels == []


def test_pas_pour_moi_n_envoie_rien(d):
    with TestClient(d.app) as t:
        d.envoye(t)
        d.touche(t, f"bien:non:{CLE}")
        d.touche(t, f"bien:non:{CLE}")
    assert len(d.exp.envois) == 1 and d.site.etats() == [("envoye", None, None), ("remis", None, "non")]


def test_la_charge_d_un_autre_numero_ne_fait_rien(d):
    with TestClient(d.app) as t:
        d.envoye(t)
        avant = d.ligne()
        for charge in (f"bien:oui:{CLE}", f"bien:non:{CLE}"):
            d.touche(t, charge, de=AUTRE)
        for charge in (f"bien:oui:{CLE_B}", "bien:oui:", f"bien:peut:{CLE}", f"bien:{CLE}"):
            d.touche(t, charge)
        assert d.ligne() == avant
    assert len(d.exp.envois) == 1 and d.site.etats() == [("envoye", None, None)]


@pytest.mark.parametrize("cause", ["expire", "refuse"])
def test_le_fichier_expire_ou_refuse_se_recompose(d, cause):
    with TestClient(d.app) as t:
        d.envoye(t)
        if cause == "expire":
            d.vieillir(media={**d.ligne()["media"], "quand": time.time() - MEDIA_GARDE - 1})
        else:
            d.exp.pannes["document"] = [RuntimeError("Meta 400")]
        d.touche(t, f"bien:oui:{CLE}")
    assert [e[3] for e in d.exp.pour(CLIENT, "document")] == ["MEDIA2"] and len(d.composees) == 2
    assert d.site.etats()[-1] == ("remis", None, "fiche")


def test_la_fiche_en_echec_se_redemande(d, caplog):
    with TestClient(d.app) as t:
        d.envoye(t)
        d.exp.pannes["document"] = [RuntimeError(f"Meta 400 {CLIENT}"), RuntimeError(f"Meta 400 {CLIENT}")]
        d.touche(t, f"bien:oui:{CLE}")
        # Rien n'est dit parti ; le client reçoit l'excuse du noyau, comme pour tout tour en échec.
        assert d.exp.pour(CLIENT, "document") == [] and len(d.exp.pour(CLIENT, "texte")) == 1
        assert d.site.etats()[-1] == ("remis", None, None)
        d.touche(t, f"bien:oui:{CLE}")
    assert len(d.exp.pour(CLIENT, "document")) == 1 and d.site.etats()[-1] == ("remis", None, "fiche")
    assert CLIENT[1:] not in caplog.text


# La reprise


def test_la_gestion_en_panne_est_relancee(d):
    d.site.statut = 0
    with TestClient(d.app) as t:
        t0 = time.time()
        d.envoye(t)
        assert d.site.pousses == [] and d.ligne()["etat"] == "envoye"
        suivante = t.portal.call(d.b.echeance, t0 + 1)
        assert t0 + 60 <= suivante <= t0 + 1200
        d.site.statut = 503
        assert t.portal.call(d.b.echeance, suivante + 1) > suivante
        d.site.statut = 200
        assert t.portal.call(d.b.echeance, suivante + 3600) is None
        assert d.site.etats()[-1] == ("envoye", None, None)
        n = len(d.site.pousses)
        assert t.portal.call(d.b.echeance, suivante + 7200) is None and len(d.site.pousses) == n
        # Un jour au plus.
        d.site.statut = 0
        d.accuse(t, "read")
        assert t.portal.call(d.b.echeance, time.time() + 86_400) is None and d.ligne().get("a_dire") is None


def test_un_envoi_que_la_gestion_ne_connait_plus_s_efface(d):
    d.site.statut = 404
    with TestClient(d.app) as t:
        d.envoye(t)
        assert len(d.site.pousses) == 1 and t.portal.call(d.b.echeance, time.time() + 3600) is None
        assert d.ligne() is None
    assert len(d.site.pousses) == 1


def test_un_client_efface_dans_la_gestion_ne_recoit_plus_rien(d):
    """Effacé pendant la composition de la fiche, puis après l'envoi : ni message, ni fiche, ni excuse, et l'envoi s'efface."""
    with TestClient(d.app) as t:
        d.site.connu = 404
        d.envoye(t)
        assert d.exp.envois == [] and d.ligne() is None
        d.site.connu = 200
        d.envoye(t, cle=CLE_B)
        d.site.connu = d.site.statut = 404
        d.touche(t, f"bien:oui:{CLE_B}")
        assert d.ligne(CLE_B) is None
    assert [e[0] for e in d.exp.envois] == ["modele"]


def test_la_gestion_coupee_avant_le_message(d):
    """Sans savoir si le client y est encore, rien ne part : l'envoi se dit en échec et se rend au jour."""
    d.site.connu = 0
    with TestClient(d.app) as t:
        d.envoye(t)
    assert d.exp.envois == [] and d.site.etats() == [("echec", "fiche", None)] and d.compteur() == 0


@pytest.mark.parametrize("cause", ["masque", "retire"])
def test_un_bien_retire_ne_donne_plus_sa_fiche(d, cause):
    with TestClient(d.app) as t:
        d.envoye(t)
        d.site.masquee, d.site.annonces = cause == "masque", 404 if cause == "retire" else 200
        d.touche(t, f"bien:oui:{CLE}")
        assert d.exp.pour(CLIENT, "document") == [] and d.site.etats()[-1] == ("remis", None, None)
        d.site.masquee, d.site.annonces = False, 200
        d.touche(t, f"bien:oui:{CLE}")
    assert len(d.exp.pour(CLIENT, "document")) == 1


def test_un_bien_masque_ne_part_pas(d):
    d.site.masquee = True
    with TestClient(d.app) as t:
        assert d.envoyer(t).json() == {"etat": "echec", "motif": "bien"}
    assert d.exp.envois == []


def test_un_autre_404_se_retente(d):
    """La liste des comptes de la gestion illisible un instant : elle répond « Introuvable. », l'état se repousse."""
    d.site.statut, d.site.erreur = 404, "Introuvable."
    with TestClient(d.app) as t:
        d.envoye(t)
        d.site.statut = 200
        assert t.portal.call(d.b.echeance, time.time() + 1800) is None
    assert d.site.etats()[-1] == ("envoye", None, None) and len(d.site.pousses) == 2


def test_un_etat_en_retard_dit_le_dernier(d):
    """La gestion en panne pendant deux états : à son retour, un seul appel, le dernier état."""
    d.site.statut = 0
    with TestClient(d.app) as t:
        d.envoye(t)
        d.accuse(t, "delivered")
        d.site.statut = 200
        t.portal.call(d.b.echeance, time.time() + 1800)
    assert d.site.etats() == [("remis", None, None)]


def test_un_envoi_coupe_devient_incertain(d):
    """Le conteneur arrêté en plein envoi : l'échéance le dit incertain, et la même clé ne le renvoie pas."""
    with TestClient(d.app) as t:
        d.envoye(t)
        d.exp.envois.clear(), d.site.pousses.clear()
        cree = time.time()
        d.vieillir(etat="en_route", cree=cree, a_dire=None)
        assert t.portal.call(d.b.echeance, cree + 10) == pytest.approx(cree + EN_COURS_MAX)
        assert t.portal.call(d.b.echeance, cree + EN_COURS_MAX + 1) is None
        assert d.site.etats() == [("incertain", None, None)]
        assert d.envoyer(t).json() == {"etat": "incertain", "motif": None}
        d.accuse(t, "delivered")
    assert d.exp.envois == [] and d.site.etats()[-1] == ("remis", None, None)


def test_un_envoi_coupe_avant_meta_se_refait(d):
    """Le conteneur arrêté pendant la fiche : rien n'est parti, l'échéance le dit en échec et le rend au jour. La fiche qui
    finirait après ne fait plus rien partir."""
    with TestClient(d.app) as t:
        d.envoye(t)
        d.exp.envois.clear(), d.site.pousses.clear()
        cree = time.time()
        d.vieillir(etat="en_route", tente=False, cree=cree, a_dire=None)
        assert d.compteur() == 1
        t.portal.call(d.b.echeance, cree + EN_COURS_MAX + 1)
        assert d.site.etats() == [("echec", "fiche", None)] and d.compteur() == 0
        assert d.b._tenter(CLE) is False
        d.envoye(t, cle=CLE_B)
    assert [e[0] for e in d.exp.envois] == ["modele"]


@pytest.mark.parametrize(("choix", "reponse"), [("oui", "fiche"), ("non", "non")])
def test_un_bouton_touche_quand_un_message_attendait(d, choix, reponse):
    """Un texte d'Alix gardé hors des 24 heures part au premier signe du client ; son bouton garde sa suite."""
    with TestClient(d.app) as t:
        d.envoye(t)
        d.app.state.conversations.differes.garder(CLIENT, [{"texte": "Le texte gardé."}])
        d.touche(t, f"bien:{choix}:{CLE}")
        assert d.ligne()["reponse"] == reponse and d.site.etats()[-1] == ("remis", None, reponse)
        assert ("document" in [e[0] for e in d.exp.envois]) is (choix == "oui")
        assert "Le texte gardé." in str(d.exp.envois)


def test_les_lignes_de_35_jours_s_effacent(d):
    with TestClient(d.app) as t:
        d.envoye(t)
        t.portal.call(d.b.echeance, time.time() + 60)
        assert d.ligne() is not None
        t.portal.call(d.b.echeance, time.time() + GARDE + 3700)
        assert d.ligne() is None


# L'effacement d'une personne


def test_l_effacement_emporte_l_envoi(d):
    assert len(PREFIXE_ETAT + CLE) <= 40
    with TestClient(d.app) as t:
        d.envoye(t)
        assert CLIENT in effacement.personnes(d.url)
        # Le numéro du courtier n'est pas dans la ligne du client.
        assert GREG not in json.dumps(d.ligne())
        effacement.effacer(d.url, CLIENT)
        assert d.ligne() is None and not any(CLIENT in v or "cologny-villa" in v for v in valeurs(d.url))
        d.accuse(t, "delivered")
        assert d.ligne() is None


def test_efface_pendant_la_fiche_rien_ne_part(d):
    televerser = d.exp.televerser

    async def effacer(*a):
        effacement.effacer(d.url, CLIENT)
        return await televerser(*a)

    d.exp.televerser = effacer
    with TestClient(d.app) as t:
        d.envoye(t)
    assert d.exp.envois == [] and d.ligne() is None and d.etats.lire(CLIENT, "visiteur") is None and d.site.pousses == []


def test_efface_pendant_que_l_envoi_attend_le_tour_du_client(d):
    c = d.app.state.conversations
    entre_les_tours = c.entre_les_tours

    def attendre_puis_effacer(personne):
        effacement.effacer(d.url, CLIENT)
        return entre_les_tours(personne)

    c.entre_les_tours = attendre_puis_effacer
    with TestClient(d.app) as t:
        d.envoye(t)
    assert d.exp.envois == [] and d.ligne() is None


# Ce que Meta et la gestion reçoivent vraiment


def test_le_corps_envoye_a_meta():
    recus = []

    def meta(r):
        recus.append(json.loads(r.content))
        return httpx.Response(200, json={"messages": [{"id": "wamid.x"}]})

    async def essai():
        async with httpx.AsyncClient(transport=httpx.MockTransport(meta)) as c:
            e = Expediteur("jeton", NUMERO_ID, "v23.0", c)
            await e.modele(CLIENT, "fsp_agent_bien", "fr", VARIABLES, charges=[f"bien:oui:{CLE}", f"bien:non:{CLE}"], repere=f"bien:{CLE}")
            await e.boutons(CLIENT, TEXTE, [{"id": "a", "titre": "Recevoir la fiche"}], repere=f"bien:{CLE}")
            await e.modele(CLIENT, "x", "fr", ["a"], charge="c")
            await e.modele(CLIENT, "x", "fr", ["a"])
            await e.boutons(CLIENT, "b", [{"id": "a", "titre": "t"}])

    asyncio.run(essai())
    assert recus[0]["biz_opaque_callback_data"] == recus[1]["biz_opaque_callback_data"] == f"bien:{CLE}"
    assert [(c["index"], c["sub_type"], c["parameters"][0]["payload"]) for c in recus[0]["template"]["components"][1:]] == [
        ("0", "quick_reply", f"bien:oui:{CLE}"), ("1", "quick_reply", f"bien:non:{CLE}")]
    assert [c["type"] for c in recus[2]["template"]["components"]] == ["body", "button"]
    assert recus[2]["template"]["components"][1]["parameters"] == [{"type": "payload", "payload": "c"}]
    assert [c["type"] for c in recus[3]["template"]["components"]] == ["body"]
    assert not any("biz_opaque_callback_data" in r for r in recus[2:])


def test_le_repere_et_les_charges_passent_les_remplacements():
    r = Remplaceur([SimpleNamespace(motif=r"\d+|bien", par="x")])
    boutons = {"action": {"buttons": [{"type": "reply", "reply": {"id": f"bien:oui:{CLE}", "title": "t"}}]}}
    message = {"to": CLIENT[1:], "biz_opaque_callback_data": f"bien:{CLE}", "interactive": boutons}
    assert r.profond(message) == message


def test_le_chemin_de_la_gestion_est_ouvert():
    assert CHEMIN.fullmatch(ROUTE)
    for faux in ("/clients/correspondances", "/clients/correspondances/envoi", ROUTE + "/x"):
        assert not CHEMIN.fullmatch(faux)
