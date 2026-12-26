"""Les soldes des fournisseurs (atelier/soldes.py) : GET /atelier/fournisseurs/soldes, pour le bloc « Soldes » de la page
Santé de la console. Aucun essai ne sort sur le réseau : Telnyx et ElevenLabs sont des transports d'essai qui notent leurs appels."""

import asyncio
import logging
import time
from datetime import datetime, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

from atelier import soldes
from atelier.app import creer
from test_lot5 import ADMIN, MEGGA, FaussePorte, jeton_client

CLE_TELNYX, CLE_ELEVENLABS = "cle-telnyx-0123", "cle-voix-4567"
IDENTITE = {"id": "boulangerie-du-lac", "entreprise": "Boulangerie du Lac", "zone": "europe", "numero_id": "100000000000077"}
RELEVE = 1_797_000_000  # l'heure de l'essai : 2026-12-11T14:40:00Z
IDS = ["telnyx", "elevenlabs"]


def jour(unix: int) -> str:
    return datetime.fromtimestamp(unix, timezone.utc).date().isoformat()


def reponse_telnyx(disponible="400.00", devise="USD", **plus) -> dict:
    """La réponse de GET /v2/balance, telle que la doc de Telnyx la décrit (montants en chaînes, dans « data »)."""
    return {"data": {"record_type": "balance", "balance": "300.00", "credit_limit": "100.00", "available_credit": disponible,
                     "pending": "12.50", "currency": devise, **plus}}


def reponse_elevenlabs(compte=1_200, limite=100_000, remise=1_798_761_600, **plus) -> dict:
    """La réponse de GET /v1/user/subscription, réduite aux champs lus."""
    return {"tier": "creator", "character_count": compte, "character_limit": limite, "next_character_count_reset_unix": remise, **plus}


class Faux:
    """Un fournisseur d'essai : rend ce qu'on lui pose (ou tombe en panne, ou traîne) et note chaque appel."""

    en_vol = 0
    pic = 0  # combien d'appels attendaient en même temps, tous fournisseurs confondus

    def __init__(self, corps=None, statut=200, brut=None, panne=None, lent=0.0, entetes=None):
        self.corps, self.statut, self.brut, self.panne, self.lent, self.entetes = corps, statut, brut, panne, lent, entetes or {}
        self.appels = []

    async def __call__(self, requete: httpx.Request) -> httpx.Response:
        self.appels.append({"url": str(requete.url), "autorisation": requete.headers.get("authorization"),
                            "xi": requete.headers.get("xi-api-key")})
        Faux.en_vol += 1
        Faux.pic = max(Faux.pic, Faux.en_vol)
        try:
            if self.lent:
                await asyncio.sleep(self.lent)
            if self.panne:
                raise self.panne
            if self.brut is not None:
                return httpx.Response(self.statut, content=self.brut, headers=self.entetes)
            return httpx.Response(self.statut, json=self.corps, headers=self.entetes)
        finally:
            Faux.en_vol -= 1


class Horloge:
    def __init__(self):
        self.t = 1_000.0  # l'horloge du cache, en secondes
        self.unix = RELEVE


@pytest.fixture(autouse=True)
def horloge(monkeypatch):
    h = Horloge()
    monkeypatch.setattr(soldes, "monotone", lambda: h.t)
    monkeypatch.setattr(soldes, "epoque", lambda: h.unix)
    Faux.en_vol = Faux.pic = 0
    return h


def monter(tmp_path, telnyx=None, eleven=None, nom="a", cles=(CLE_TELNYX, CLE_ELEVENLABS)):
    """Un atelier d'essai avec ses deux fournisseurs d'essai ; une clé à None manque."""
    telnyx = telnyx if telnyx is not None else Faux(reponse_telnyx())
    eleven = eleven if eleven is not None else Faux(reponse_elevenlabs())
    env = {"ADMIN_TOKEN": ADMIN, "DATABASE_URL": f"sqlite:///{tmp_path}/{nom}.db", "ESSAIS_DIR": str(tmp_path / "e")}
    if cles[0]:
        env["TELNYX_API_KEY"] = cles[0]
    if cles[1]:
        env["ELEVENLABS_API_KEY"] = cles[1]
    t = TestClient(creer(env, porte=FaussePorte(), transport_telnyx=httpx.MockTransport(telnyx),
                         transport_elevenlabs=httpx.MockTransport(eleven)))
    t.telnyx, t.eleven = telnyx, eleven
    return t


@pytest.fixture
def atelier(tmp_path):
    return monter(tmp_path)


def lire(t, **entetes):
    return t.get("/atelier/fournisseurs/soldes", headers=entetes or MEGGA)


def par_id(r) -> dict:
    assert r.status_code == 200, r.text
    corps = r.json()
    assert list(corps) == ["fournisseurs"]
    assert [f["id"] for f in corps["fournisseurs"]] == IDS, "toujours les deux, Telnyx puis ElevenLabs"
    assert all(set(f) == {"id", "unite", "restant", "reference", "remise_a_zero", "releve_le"} for f in corps["fournisseurs"])
    return {f["id"]: f for f in corps["fournisseurs"]}


def indisponible(f: dict, unite: str) -> bool:
    return f == {"id": f["id"], "unite": unite, "restant": None, "reference": None, "remise_a_zero": None, "releve_le": None}


# Le calcul de chaque fournisseur


def test_le_calcul_de_chaque_fournisseur(atelier):
    t = atelier
    f = par_id(lire(t))
    # Telnyx : le crédit disponible (balance + limite de crédit), pas la balance ; la première lecture fait la référence.
    assert f["telnyx"] == {"id": "telnyx", "unite": "USD", "restant": 400.0, "reference": 400.0, "remise_a_zero": None,
                           "releve_le": "2026-12-11T14:40:00Z"}
    # ElevenLabs : limite - consommé ; la limite en référence ; le jour UTC de la remise à zéro.
    assert f["elevenlabs"] == {"id": "elevenlabs", "unite": "caracteres", "restant": 98_800, "reference": 100_000,
                               "remise_a_zero": "2027-01-01", "releve_le": "2026-12-11T14:40:00Z"}
    assert t.telnyx.appels == [{"url": "https://api.telnyx.com/v2/balance", "autorisation": f"Bearer {CLE_TELNYX}", "xi": None}]
    assert t.eleven.appels == [{"url": "https://api.elevenlabs.io/v1/user/subscription", "autorisation": None, "xi": CLE_ELEVENLABS}]


def test_le_solde_de_telnyx_ne_deduit_pas_le_montant_en_attente(tmp_path):
    t = monter(tmp_path, telnyx=Faux(reponse_telnyx(disponible="87.25", balance="-12.75", credit_limit="100.00", pending="40.00")))
    assert par_id(lire(t))["telnyx"]["restant"] == 87.25


def test_elevenlabs_plancher_a_zero_et_remise_facultative(tmp_path):
    t = monter(tmp_path, eleven=Faux(reponse_elevenlabs(compte=100_250, limite=100_000, remise=None)))
    e = par_id(lire(t))["elevenlabs"]
    assert (e["restant"], e["reference"], e["remise_a_zero"]) == (0, 100_000, None)
    assert e["releve_le"] == "2026-12-11T14:40:00Z"


@pytest.mark.parametrize("remise,attendu", [
    (1_798_761_600, "2027-01-01"),  # minuit UTC pile
    (1_798_761_599, "2026-12-31"),  # une seconde avant : le jour UTC, jamais celui du fuseau de la machine
    (0, None), (-5, None), ("1798761600", None), (True, None), (1e30, None), (1_798_761_600.5, None),
])
def test_la_remise_a_zero_illisible_ne_rend_pas_le_solde_indisponible(tmp_path, remise, attendu):
    t = monter(tmp_path, eleven=Faux(reponse_elevenlabs(remise=remise)))
    e = par_id(lire(t))["elevenlabs"]
    assert e["remise_a_zero"] == attendu and e["restant"] == 98_800


# Ce qui rend un solde indisponible : null, jamais un nombre inventé, jamais un 5xx


@pytest.mark.parametrize("faux", [
    Faux({"errors": [{"code": "10010", "title": "Insufficient permissions"}]}, statut=403),
    Faux({"errors": []}, statut=401),
    Faux({"errors": []}, statut=500),
    Faux(brut=b"", statut=204),
    Faux(statut=302, brut=b"", entetes={"location": "https://ailleurs.example/v2/balance"}),
    Faux(brut=b"<html>maintenance</html>"),
    Faux(brut=b"\xff\xfe"),
    Faux([reponse_telnyx()]),
    Faux({"data": []}),
    Faux({"data": None}),
    Faux({}),
    Faux(reponse_telnyx(devise="EUR")),
    Faux(reponse_telnyx(devise=None)),
    Faux(reponse_telnyx(devise=5)),
    Faux({"data": {"available_credit": "400.00"}}),
    Faux(reponse_telnyx(disponible=None)),
    Faux(reponse_telnyx(disponible="")),
    Faux(reponse_telnyx(disponible="quatre cents")),
    Faux(reponse_telnyx(disponible="nan")),
    Faux(reponse_telnyx(disponible="Infinity")),
    Faux(reponse_telnyx(disponible="1_000")),
    Faux(reponse_telnyx(disponible="1e3")),
    Faux(reponse_telnyx(disponible=True)),
    Faux(reponse_telnyx(disponible=[400])),
], ids=lambda f: f"{f.statut}-{str(f.corps if f.brut is None else f.brut)[:40]}")
def test_un_telnyx_qui_refuse_ou_illisible_est_indisponible(tmp_path, faux):
    t = monter(tmp_path, telnyx=faux)
    f = par_id(lire(t))
    assert indisponible(f["telnyx"], "USD")
    assert f["elevenlabs"]["restant"] == 98_800, "l'autre fournisseur n'en souffre pas"
    assert len(faux.appels) == 1, "une redirection n'est pas suivie"


@pytest.mark.parametrize("faux", [
    Faux({"detail": {"status": "invalid_api_key"}}, statut=401),
    Faux({"detail": "x"}, statut=429),
    Faux({"detail": "x"}, statut=503),
    Faux(brut=b"pas du json"),
    Faux([1, 2]),
    Faux({}),
    Faux({"character_limit": 100_000}),
    Faux({"character_count": 5}),
    Faux(reponse_elevenlabs(compte=None)),
    Faux(reponse_elevenlabs(compte="1200")),
    Faux(reponse_elevenlabs(compte=-1)),
    Faux(reponse_elevenlabs(limite=True)),
    Faux(reponse_elevenlabs(limite=12.5)),
    Faux(brut=b'{"character_count": 5, "character_limit": Infinity}'),
    Faux(reponse_elevenlabs(limite=[100_000])),
], ids=lambda f: f"{f.statut}-{str(f.corps if f.brut is None else f.brut)[:40]}")
def test_un_elevenlabs_qui_refuse_ou_illisible_est_indisponible(tmp_path, faux):
    t = monter(tmp_path, eleven=faux)
    f = par_id(lire(t))
    assert indisponible(f["elevenlabs"], "caracteres")
    assert f["telnyx"]["restant"] == 400.0, "l'autre fournisseur n'en souffre pas"


def test_une_cle_absente_ne_fait_aucun_appel(tmp_path):
    t = monter(tmp_path, cles=(None, None))
    f = par_id(lire(t))
    assert indisponible(f["telnyx"], "USD") and indisponible(f["elevenlabs"], "caracteres")
    assert t.telnyx.appels == [] and t.eleven.appels == []
    # Une seule clé absente : l'autre fournisseur se lit.
    seul = monter(tmp_path, cles=(CLE_TELNYX, None), nom="b")
    f = par_id(lire(seul))
    assert f["telnyx"]["restant"] == 400.0 and indisponible(f["elevenlabs"], "caracteres") and seul.eleven.appels == []
    seul = monter(tmp_path, cles=(None, CLE_ELEVENLABS), nom="c")
    f = par_id(lire(seul))
    assert indisponible(f["telnyx"], "USD") and f["elevenlabs"]["restant"] == 98_800 and seul.telnyx.appels == []


@pytest.mark.parametrize("panne", [httpx.ConnectError("refusé"), httpx.ReadTimeout("trop long"), httpx.RemoteProtocolError("coupé"),
                                   RuntimeError("une panne qui n'est pas celle de httpx")])
def test_un_fournisseur_muet_n_empeche_pas_l_autre(tmp_path, panne):
    t = monter(tmp_path, telnyx=Faux(panne=panne))
    f = par_id(lire(t))
    assert indisponible(f["telnyx"], "USD") and f["elevenlabs"]["restant"] == 98_800
    t = monter(tmp_path, eleven=Faux(panne=panne), nom="b")
    f = par_id(lire(t))
    assert indisponible(f["elevenlabs"], "caracteres") and f["telnyx"]["restant"] == 400.0


def test_le_delai_est_de_quatre_secondes_par_fournisseur_et_les_appels_sont_simultanes(tmp_path, monkeypatch):
    assert soldes.DELAI == 4.0
    monkeypatch.setattr(soldes, "DELAI", 0.2)
    # Les deux traînent bien au-delà du délai : l'attente est coupée, les deux sont indisponibles, en un seul délai.
    t = monter(tmp_path, telnyx=Faux(reponse_telnyx(), lent=30), eleven=Faux(reponse_elevenlabs(), lent=30))
    debut = time.perf_counter()
    f = par_id(lire(t))
    assert time.perf_counter() - debut < 5
    assert indisponible(f["telnyx"], "USD") and indisponible(f["elevenlabs"], "caracteres")
    assert Faux.pic == 2, "les deux appels attendaient en même temps"
    # L'un traîne, l'autre répond : celui qui répond est lu.
    t = monter(tmp_path, telnyx=Faux(reponse_telnyx(), lent=30), nom="b")
    f = par_id(lire(t))
    assert indisponible(f["telnyx"], "USD") and f["elevenlabs"]["restant"] == 98_800


# Le cache : 5 minutes par fournisseur, 30 secondes pour un échec


def test_une_lecture_reste_cinq_minutes_en_memoire(atelier, horloge):
    t = atelier
    premier = par_id(lire(t))
    horloge.t += 299
    horloge.unix += 299
    assert par_id(lire(t)) == premier, "gardée : même réponse, même heure de relevé"
    assert len(t.telnyx.appels) == len(t.eleven.appels) == 1
    horloge.t += 2  # 301 secondes
    horloge.unix += 2
    t.telnyx.corps = reponse_telnyx("390.00")
    t.eleven.corps = reponse_elevenlabs(compte=1_300)
    f = par_id(lire(t))
    assert len(t.telnyx.appels) == len(t.eleven.appels) == 2
    assert (f["telnyx"]["restant"], f["elevenlabs"]["restant"]) == (390.0, 98_700)
    assert f["telnyx"]["releve_le"] == "2026-12-11T14:45:01Z", "l'heure de la nouvelle lecture"


def test_chaque_fournisseur_a_son_propre_cache(tmp_path, horloge):
    t = monter(tmp_path, eleven=Faux({}, statut=503))
    f = par_id(lire(t))
    assert f["telnyx"]["restant"] == 400.0 and indisponible(f["elevenlabs"], "caracteres")
    horloge.t += 31  # l'échec d'ElevenLabs a expiré ; la lecture de Telnyx, bonne 5 minutes, non
    t.eleven.statut, t.eleven.corps = 200, reponse_elevenlabs()
    f = par_id(lire(t))
    assert f["elevenlabs"]["restant"] == 98_800 and f["telnyx"]["restant"] == 400.0
    assert (len(t.telnyx.appels), len(t.eleven.appels)) == (1, 2)


def test_un_echec_ne_reste_pas_en_memoire_plus_de_trente_secondes(tmp_path, horloge):
    t = monter(tmp_path, telnyx=Faux({"errors": []}, statut=403))
    assert indisponible(par_id(lire(t))["telnyx"], "USD")
    horloge.t += 29
    assert indisponible(par_id(lire(t))["telnyx"], "USD")
    assert len(t.telnyx.appels) == 1, "dans les 30 secondes, l'échec est rejoué sans rappeler le fournisseur"
    horloge.t += 2  # 31 secondes : le fournisseur revient
    t.telnyx.statut, t.telnyx.corps = 200, reponse_telnyx("250.00")
    assert par_id(lire(t))["telnyx"]["restant"] == 250.0
    assert len(t.telnyx.appels) == 2
    # Une lecture réussie reste 5 minutes ; après, un fournisseur muet rend null, pas la dernière valeur.
    horloge.t += 301
    t.telnyx.panne = httpx.ConnectError("muet")
    assert indisponible(par_id(lire(t))["telnyx"], "USD")


def test_des_requetes_en_meme_temps_n_appellent_le_fournisseur_qu_une_fois():
    appels = []

    async def telnyx(requete):
        appels.append(1)
        await asyncio.sleep(0.05)
        return httpx.Response(200, json=reponse_telnyx())

    class Reglages:
        def __init__(self):
            self.v = {}

        def lire(self, cle):
            return self.v.get(cle)

        def ecrire(self, cle, valeur):
            self.v[cle] = valeur

    async def bd(f, *a):
        return f(*a)

    async def scenario():
        s = soldes.Soldes(Reglages(), bd, CLE_TELNYX, None, httpx.MockTransport(telnyx), None)
        return await asyncio.gather(*(s.tous() for _ in range(6)))

    lus = asyncio.run(scenario())
    assert len(appels) == 1 and all(x == lus[0] for x in lus) and lus[0][0]["restant"] == 400.0


# La référence de Telnyx : le solde juste après la dernière hausse


def test_la_reference_de_telnyx_sur_plusieurs_lectures(atelier, horloge):
    t = atelier

    def lecture(disponible):
        horloge.t += 301  # chaque lecture se fait après l'expiration de la précédente
        t.telnyx.corps = reponse_telnyx(disponible)
        f = par_id(lire(t))["telnyx"]
        return f["restant"], f["reference"]

    assert lecture("100.00") == (100.0, 100.0), "première lecture : la référence est le solde lu"
    assert lecture("400.00") == (400.0, 400.0), "il monte : une recharge, nouvelle référence"
    assert lecture("350.00") == (350.0, 400.0), "il baisse : la référence ne bouge pas"
    assert lecture("350.00") == (350.0, 400.0), "inchangé : la référence ne bouge pas"
    assert lecture("360.00") == (360.0, 360.0), "il remonte : une hausse, le solde lu devient la référence"
    assert lecture("0.00") == (0.0, 360.0)
    assert lecture("-5.50") == (-5.5, 360.0), "un crédit dépassé se dit tel quel"


def test_une_petite_hausse_de_telnyx_n_est_pas_une_recharge(atelier, horloge):
    t = atelier

    def lecture(disponible):
        horloge.t += 301
        t.telnyx.corps = reponse_telnyx(disponible)
        f = par_id(lire(t))["telnyx"]
        return f["restant"], f["reference"]

    assert lecture("400.00") == (400.0, 400.0)
    assert lecture("120.00") == (120.0, 400.0)
    assert lecture("120.10") == (120.1, 400.0), "dix centimes de remboursement : la référence ne bouge pas"
    assert lecture("120.90") == (120.9, 400.0), "chaque hausse se compare à la lecture d'avant, pas à la référence"
    assert lecture("121.90") == (121.9, 121.9), "un dollar de plus que la lecture d'avant : une recharge"


def test_la_reference_de_telnyx_survit_au_redemarrage_et_aux_echecs(tmp_path, horloge):
    t = monter(tmp_path, telnyx=Faux(reponse_telnyx("400.00")))
    assert par_id(lire(t))["telnyx"]["reference"] == 400.0
    horloge.t += 301
    t.telnyx.panne = httpx.ConnectError("muet")
    assert indisponible(par_id(lire(t))["telnyx"], "USD"), "un échec ne touche pas à la référence gardée"
    # L'atelier redémarre (même base, mémoire vide) : la référence est relue, pas refaite.
    horloge.t += 301
    apres = monter(tmp_path, telnyx=Faux(reponse_telnyx("250.00")))
    assert par_id(lire(apres))["telnyx"] == {"id": "telnyx", "unite": "USD", "restant": 250.0, "reference": 400.0,
                                              "remise_a_zero": None, "releve_le": "2026-12-11T14:40:00Z"}


def test_une_base_muette_laisse_le_solde_et_rend_la_reference_inconnue(tmp_path, monkeypatch, horloge):
    from noyau import stockage

    t = monter(tmp_path)
    ancienne = stockage.Reglages.lire

    def lire_en_panne(self, cle):
        if cle == soldes.CLE_TELNYX:
            raise RuntimeError("base muette")
        return ancienne(self, cle)

    monkeypatch.setattr(stockage.Reglages, "lire", lire_en_panne)
    f = par_id(lire(t))
    assert f["telnyx"]["restant"] == 400.0 and f["telnyx"]["reference"] is None and f["elevenlabs"]["restant"] == 98_800
    # Une écriture qui échoue : la lecture est bonne, la référence vaut pour cette fois.
    monkeypatch.setattr(stockage.Reglages, "lire", ancienne)
    monkeypatch.setattr(stockage.Reglages, "ecrire", lambda self, cle, valeur: (_ for _ in ()).throw(RuntimeError("base muette")))
    horloge.t += 301
    f = par_id(lire(t))
    assert f["telnyx"]["restant"] == 400.0 and f["telnyx"]["reference"] == 400.0


# MEGGA seulement


def test_le_client_et_l_inconnu_n_ont_pas_acces(atelier):
    t = atelier
    assert t.post("/atelier/clients", headers=MEGGA, json={"gabarit": "generaliste", "client": IDENTITE, "nom_agent": "Lea"}).status_code == 201
    client = jeton_client(t, IDENTITE["id"])
    assert lire(t).status_code == 200
    assert t.get("/atelier/fournisseurs/soldes").status_code == 401
    assert lire(t, authorization="Bearer faux").status_code == 401
    r = lire(t, **client)
    assert r.status_code == 403 and r.json() == {"erreur": "réservé à MEGGA"}
    # La console de MEGGA au nom d'un client agit avec les droits de ce client : pas ceux de MEGGA.
    assert lire(t, **MEGGA, **{"x-megga-client": IDENTITE["id"]}).status_code == 403
    assert len(t.telnyx.appels) == len(t.eleven.appels) == 1, "seul l'appel de MEGGA a lu les fournisseurs"


# La clé ne sort jamais


def test_la_cle_ne_sort_ni_dans_la_reponse_ni_dans_le_journal(tmp_path, caplog):
    echo = {"errors": [{"detail": f"clé refusée : {CLE_TELNYX}"}], "detail": CLE_ELEVENLABS}
    sorties = [
        (Faux(echo, statut=403), Faux(echo, statut=401)),
        (Faux(panne=httpx.ConnectError(f"connexion avec {CLE_TELNYX}")), Faux(panne=RuntimeError(f"échec avec {CLE_ELEVENLABS}"))),
        (Faux(brut=CLE_TELNYX.encode()), Faux(brut=CLE_ELEVENLABS.encode())),
        (Faux(reponse_telnyx()), Faux(reponse_elevenlabs())),
    ]
    caplog.set_level(logging.DEBUG)
    for n, (telnyx, eleven) in enumerate(sorties):
        t = monter(tmp_path, telnyx=telnyx, eleven=eleven, nom=f"c{n}")
        r = lire(t)
        assert r.status_code == 200
        for cle in (CLE_TELNYX, CLE_ELEVENLABS):
            assert cle not in r.text and cle not in str(r.headers)
    assert caplog.records, "les échecs sont notés"
    journal = caplog.text + "".join(str(r.args) for r in caplog.records)
    assert CLE_TELNYX not in journal and CLE_ELEVENLABS not in journal
    assert "clé refusée" not in journal, "le texte d'un fournisseur reste hors du journal"


# Les petites pièces


@pytest.mark.parametrize("valeur,attendu", [
    ("400.00", 400.0), (" 12.5 ", 12.5), ("-3", -3.0), (0, 0.0), (7.25, 7.25),
    ("1_000", None), ("1e3", None), ("+4", None), (".5", None), ("5.", None), ("nan", None), ("inf", None), ("", None),
    (True, None), (None, None), (float("nan"), None), (float("inf"), None), ([4], None), ({"a": 1}, None),
])
def test_un_montant_de_telnyx(valeur, attendu):
    assert soldes._montant(valeur) == attendu


@pytest.mark.parametrize("valeur,attendu", [(0, 0), (12, 12), (12.0, 12), (-1, None), (12.5, None), (True, None), ("12", None),
                                            (None, None), (float("nan"), None), (float("inf"), None)])
def test_un_entier_d_elevenlabs(valeur, attendu):
    assert soldes._entier(valeur) == attendu
