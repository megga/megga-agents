"""Un fournisseur sans crédit passe la main au secours, comme en panne (25.12.2026). Sans réseau : les vrais clients des
fournisseurs parlent à de faux serveurs, qui gardent chaque requête reçue."""

import asyncio
import json
import time
from types import SimpleNamespace

import httpx
import httpx2
import pytest
from agno.db.sqlite import SqliteDb
from fastapi.testclient import TestClient

from noyau import app as noyau_app
from noyau import credit, stockage
from noyau.agent import construire, modele
from noyau.app import creer
from noyau.config import lire
from packs.immobilier.redaction import Assistante, Choisisseuse, Indisponible, Redactrice
from test_app import CONF, FauxExpediteur
from test_lot3 import conf
from test_suivi import ecrire

CLES = {"ANTHROPIC_API_KEY": "cle-a", "DEEPSEEK_API_KEY": "cle-d", "GOOGLE_API_KEY": "cle-g"}
CREDIT = "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."
SANS_RETOUR = {"x-should-retry": "false"}  # le client d'un fournisseur ne réessaie pas : l'essai reste court
JPEG = b"\xff\xd8\xff\xe0" + b"0" * 64


def run(c):
    return asyncio.run(c)


def refus_claude(message=CREDIT, statut=400, genre="invalid_request_error"):
    return statut, {"type": "error", "error": {"type": genre, "message": message}}


def refus_deepseek(message="Insufficient Balance", statut=402):
    return statut, {"error": {"message": message, "type": "unknown_error", "code": "invalid_request_error"}}


def dit_claude(*blocs, fin="end_turn"):
    return 200, {"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-sonnet-5-5", "stop_reason": fin,
                 "content": list(blocs), "usage": {"input_tokens": 10, "output_tokens": 2}}


def dit_deepseek(texte="Bien reçu.", reflexion="Je réfléchis."):
    return 200, {"id": "x", "object": "chat.completion", "created": 1, "model": "deepseek-v4-pro",
                 "choices": [{"index": 0, "finish_reason": "stop",
                              "message": {"role": "assistant", "content": texte, "reasoning_content": reflexion}}],
                 "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}}


class Fournisseur:
    """Un faux serveur : ses réponses dans l'ordre, la dernière répétée ; `recus` garde le corps de chaque requête."""

    def __init__(self, bibliotheque):
        self.recus, self.reponses, self._b = [], [], bibliotheque

    def repondre(self, requete):
        self.recus.append(json.loads(requete.content))
        assert self.reponses, "appel inattendu"
        statut, corps = self.reponses.pop(0) if len(self.reponses) > 1 else self.reponses[0]
        if isinstance(corps, str):
            return self._b.Response(statut, text=corps, headers={"content-type": "text/event-stream"})
        return self._b.Response(statut, json=corps, headers=SANS_RETOUR)

    def client(self):
        return self._b.AsyncClient(transport=self._b.MockTransport(self.repondre))


@pytest.fixture
def monde(monkeypatch):
    from agno.models.anthropic import Claude
    from agno.models.deepseek import DeepSeek

    m = SimpleNamespace(claude=Fournisseur(httpx2), deepseek=Fournisseur(httpx))
    for classe, f in ((Claude, m.claude), (DeepSeek, m.deepseek)):
        d_origine = classe._get_client_params
        monkeypatch.setattr(classe, "_get_client_params", lambda self, d=d_origine, f=f: {**d(self), "http_client": f.client()})
    credit.brancher(None)
    yield m
    credit.brancher(None)


@pytest.fixture
def journal(monde, tmp_path):
    j = stockage.Journal(f"sqlite:///{tmp_path}/journal.db")
    credit.brancher(j)
    return j


def notes(journal, combien):
    """Les alertes de crédit du journal ; l'écriture se fait dans un fil à part, d'où une courte attente."""
    fin = time.time() + 3
    while len(journal.evenements("credit_epuise", 0)) < combien and time.time() < fin:
        time.sleep(0.01)
    time.sleep(0.05)  # une note de trop aurait le temps d'arriver
    return sorted(e["detail"] for e in journal.evenements("credit_epuise", 0))


def en_erreur(sortie):
    return str(getattr(sortie.status, "value", sortie.status)).upper() == "ERROR"


def meteo(ville: str) -> str:
    """La météo d'une ville."""
    return "beau"


# Reconnaître le crédit épuisé, et rien d'autre


@pytest.mark.parametrize("statut,message", [
    (402, "peu importe"),
    (400, CREDIT),
    (400, "You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC."),
    (400, "You have reached your specified workspace API usage limits."),
    (429, "You have reached your API usage limits: monthly spend limit."),
    (402, "Insufficient Balance"),
    (429, "Your project has exceeded its monthly spending cap."),
])
def test_un_credit_epuise_se_reconnait(statut, message):
    assert credit.epuise(statut, message)


@pytest.mark.parametrize("statut,message", [
    (400, "max_tokens: must be greater than 0"), (400, "niveau refusé"), (401, "invalid x-api-key"), (401, CREDIT),
    (403, "Your API key does not have permission"), (404, "model not found"), (429, "Number of requests has exceeded your rate limit"),
    (500, "credit"), (None, ""), (400, None),
])
def test_le_reste_n_est_pas_un_credit_epuise(statut, message):
    assert not credit.epuise(statut, message)


# Le tour d'Alix


def test_claude_sans_credit_passe_au_secours(monde):
    monde.claude.reponses, monde.deepseek.reponses = [refus_claude()], [dit_deepseek()]
    sortie = run(construire(conf(), None, CLES).arun("Bonjour"))
    assert sortie.content == "Bien reçu." and not en_erreur(sortie)
    assert len(monde.claude.recus) == 1 and len(monde.deepseek.recus) == 1


def test_gemini_sans_credit_passe_au_secours(monde, monkeypatch, journal):
    from agno.models.google import Gemini
    from google.genai.errors import ClientError

    async def refuser(**k):
        raise ClientError(402, {"error": {"code": 402, "message": "Prepaid credits exhausted", "status": "PAYMENT_REQUIRED"}})

    monkeypatch.setattr(Gemini, "get_client", lambda self: SimpleNamespace(aio=SimpleNamespace(models=SimpleNamespace(generate_content=refuser))))
    monde.deepseek.reponses = [dit_deepseek()]
    sortie = run(construire(conf(modeles={"principal": "gemini-4-carbon"}), None, CLES).arun("Bonjour"))
    assert sortie.content == "Bien reçu." and notes(journal, 1) == ["Google"]


def test_deepseek_sans_credit_passe_au_secours(monde, journal):
    monde.deepseek.reponses, monde.claude.reponses = [refus_deepseek()], [dit_claude({"type": "text", "text": "Bonjour."})]
    c = conf(modeles={"principal": "deepseek-v4-pro", "secours": "claude-sonnet-5-5"})
    assert run(construire(c, None, CLES).arun("Bonjour")).content == "Bonjour." and notes(journal, 1) == ["DeepSeek"]


@pytest.mark.parametrize("refus", [refus_claude("temperature: must be at most 1"),
                                   refus_claude("invalid x-api-key", 401, "authentication_error")])
def test_un_reglage_ou_une_cle_refuses_se_voient(monde, journal, refus):
    monde.claude.reponses, monde.deepseek.reponses = [refus], [dit_deepseek()]
    assert en_erreur(run(construire(conf(), None, CLES).arun("Bonjour")))
    assert monde.deepseek.recus == [] and notes(journal, 0) == []


def test_un_secours_sans_credit_non_plus_ne_boucle_pas(monde, journal):
    monde.claude.reponses, monde.deepseek.reponses = [refus_claude()], [refus_deepseek()]
    assert en_erreur(run(construire(conf(), None, CLES).arun("Bonjour")))  # le tour en échec : l'excuse, comme aujourd'hui
    assert (len(monde.claude.recus), len(monde.deepseek.recus)) == (1, 1)
    assert notes(journal, 2) == ["Anthropic", "DeepSeek"]


def test_en_flux_aussi(monde):
    def bout(delta, fin=None):
        return "data: " + json.dumps({"id": "x", "object": "chat.completion.chunk", "created": 1, "model": "deepseek-v4-pro",
                                      "choices": [{"index": 0, "delta": delta, "finish_reason": fin}]}) + "\n\n"

    monde.claude.reponses = [refus_claude()]
    monde.deepseek.reponses = [(200, bout({"role": "assistant", "content": "Bien "}) + bout({"content": "reçu."}) + bout({}, "stop") + "data: [DONE]\n\n")]

    async def lire():
        return [e async for e in construire(conf(), None, CLES).arun("Bonjour", stream=True)]

    assert "".join(e.content for e in run(lire()) if type(e).__name__ == "RunContentEvent") == "Bien reçu."
    assert monde.claude.recus[0]["stream"] is True and monde.deepseek.recus[0]["stream"] is True


def test_au_milieu_d_un_tour_qui_a_deja_appele_un_outil(monde, tmp_path):
    """L'historique de Claude n'a pas toujours sa réflexion, et DeepSeek en réflexion refuse une requête à outils où il en
    manque une : le secours répond alors sans réflexion. Au tour suivant, Claude relit ce que le secours a écrit."""
    outil = {"type": "tool_use", "id": "toolu_01", "name": "meteo", "input": {"ville": "Genève"}}
    monde.claude.reponses = [
        dit_claude({"type": "thinking", "thinking": "", "signature": "S1"}, {"type": "text", "text": "Bonjour."}),
        dit_claude({"type": "thinking", "thinking": "Je regarde.", "signature": "S2"}, outil, fin="tool_use"),
        refus_claude(), dit_claude({"type": "text", "text": "De rien."})]
    monde.deepseek.reponses = [dit_deepseek("Il fait beau.")]
    agent = construire(conf(), SqliteDb(db_file=str(tmp_path / "a.db")), CLES, outils=[meteo])

    async def tours():
        return [(await agent.arun(t, user_id="41790000000", session_id="s")).content for t in ("Bonjour", "La météo ?", "Merci")]

    assert run(tours()) == ["Bonjour.", "Il fait beau.", "De rien."]
    envoye = monde.deepseek.recus[0]
    assert envoye["thinking"] == {"type": "disabled"} and envoye["tools"]
    assert "reasoning_content" not in json.dumps(envoye) and "signature" not in json.dumps(envoye)
    assert [m["role"] for m in envoye["messages"]] == ["system", "user", "assistant", "user", "assistant", "tool"]
    appel, resultat = envoye["messages"][-2:]
    assert appel["tool_calls"][0]["id"] == resultat["tool_call_id"] and resultat["content"] == "beau"
    assert not envoye["messages"][2].get("tool_calls")
    # Le retour chez Claude : l'appel d'outil et son résultat y sont, la réflexion de l'autre fournisseur n'y est pas.
    relu = json.dumps(monde.claude.recus[3]["messages"], ensure_ascii=False)
    assert "Il fait beau." in relu and "tool_result" in relu and "Je réfléchis." not in relu


def test_deepseek_garde_sa_reflexion_quand_l_historique_l_a(monde, tmp_path):
    monde.deepseek.reponses = [dit_deepseek()]
    agent = construire(conf(modeles={"principal": "deepseek-v4-pro", "secours": None}), SqliteDb(db_file=str(tmp_path / "a.db")), CLES, outils=[meteo])

    async def tours():
        for t in ("Bonjour", "Merci"):
            await agent.arun(t, user_id="41790000000", session_id="s")

    run(tours())
    assert monde.deepseek.recus[1]["thinking"] == {"type": "enabled"}
    assert [m.get("reasoning_content") for m in monde.deepseek.recus[1]["messages"] if m["role"] == "assistant"] == ["Je réfléchis."]


# Les agents secondaires de noyau/app.py


def secondaires(c):
    return {"oral": lambda: noyau_app._reecriture(c, CLES)("Bonjour"),
            "fil": lambda: noyau_app._resumeur(c, CLES)("Résume.", "Bonjour"),
            "juge": lambda: noyau_app._juge(c, CLES)("Bonjour", "sobre"),
            "dictee": lambda: noyau_app._redactrice(c, CLES).arun("Bonjour")}


@pytest.mark.parametrize("nom", ["oral", "fil", "juge", "dictee"])
@pytest.mark.parametrize("refus", [refus_claude(), refus_claude("panne", 500, "api_error")])
def test_un_agent_secondaire_a_le_meme_secours(monde, nom, refus):
    monde.claude.reponses, monde.deepseek.reponses = [refus], [dit_deepseek()]
    run(secondaires(conf())[nom]())
    assert monde.claude.recus[0]["model"].startswith("claude-")  # jamais le secours d'office
    assert [r["model"] for r in monde.deepseek.recus] == ["deepseek-v4-pro"]


@pytest.mark.parametrize("nom", ["oral", "fil"])
def test_sans_secours_pas_de_relais(monde, nom):
    monde.claude.reponses, monde.deepseek.reponses = [refus_claude()], [dit_deepseek()]
    with pytest.raises(RuntimeError):
        run(secondaires(conf(modeles={"secours": None}))[nom]())
    assert monde.deepseek.recus == []


def test_le_petit_modele_deja_celui_du_secours_ne_s_appelle_qu_une_fois(monde):
    monde.deepseek.reponses = [refus_deepseek()]
    with pytest.raises(RuntimeError):
        run(secondaires(conf(modeles={"oral": "deepseek-v4-pro"}))["oral"]())
    assert len(monde.deepseek.recus) == 1


@pytest.mark.parametrize("secours", ["deepseek-v4-pro", "deepseek-flash"])
def test_la_description_des_photos_va_a_deepseek_flash(monde, secours):
    from agno.media import Image

    monde.claude.reponses, monde.deepseek.reponses = [refus_claude()], [dit_deepseek('{"photos": ["Un salon"]}')]
    lignes = run(noyau_app._descripteur(conf(modeles={"secours": secours}), CLES)([Image(content=JPEG, mime_type="image/jpeg")]))
    assert lignes == ["Un salon"] and [r["model"] for r in monde.deepseek.recus] == ["deepseek-flash"]


def test_un_tour_avec_une_photo_passe_au_modele_qui_la_voit(monde, tmp_path):
    """DeepSeek Pro ne lit pas les images. L'historique ne garde pas la photo : le tour suivant revient à DeepSeek Pro."""
    from agno.media import Image

    monde.claude.reponses, monde.deepseek.reponses = [refus_claude()], [dit_deepseek("Un salon.")]
    agent = construire(conf(), SqliteDb(db_file=str(tmp_path / "a.db")), CLES, outils=[meteo])

    async def tours():
        a = await agent.arun("Bonjour", user_id="41790000000", session_id="s")
        b = await agent.arun("Et ça ?", images=[Image(content=JPEG, mime_type="image/jpeg")], user_id="41790000000", session_id="s")
        c = await agent.arun("Merci", user_id="41790000000", session_id="s")
        return a, b, c

    assert [s.content for s in run(tours())] == ["Un salon."] * 3
    recus = monde.deepseek.recus
    assert [r["model"] for r in recus[:2]] == ["deepseek-v4-pro", "deepseek-flash"]
    assert "data:image/jpeg;base64," in json.dumps(recus[1]) and recus[1]["tools"]
    assert recus[2]["model"] == "deepseek-v4-pro" and "image_url" not in json.dumps(recus[2])


# La rédaction du pack immobilier, qui parle à Claude hors d'Agno


TEXTES = {k: "x" for k in ("titre", "titre_en", "accroche", "accroche_en", "description", "description_en")}


def redacteur(monde, classe=Redactrice, secours="deepseek-v4-pro"):
    from anthropic import AsyncAnthropic

    return classe("cle", "Agence", client=AsyncAnthropic(api_key="cle", http_client=monde.claude.client()),
                  relais=noyau_app._relais_texte(conf(modeles={"secours": secours}), CLES))


@pytest.mark.parametrize("refus", [refus_claude(), refus_claude("panne", 500, "api_error")])
def test_la_relecture_et_la_traduction_passent_au_relais(monde, refus):
    from packs.immobilier.redaction import CONSIGNE_RELECTURE

    monde.claude.reponses = [refus]
    monde.deepseek.reponses = [dit_deepseek('{"ecarts": []}'), dit_deepseek('{"description": "A villa.", "libelles": []}')]
    r = redacteur(monde)
    assert run(r.relire({"titre": "Villa"}, "sources")) == []
    assert run(r.traduire("Une villa.", "en"))["description"] == "A villa."
    systeme, demande = monde.deepseek.recus[0]["messages"]
    assert systeme["content"] == CONSIGNE_RELECTURE  # la consigne, mot pour mot
    assert demande["content"] == monde.claude.recus[0]["messages"][0]["content"]


def test_l_assistante_passe_au_relais(monde):
    monde.claude.reponses, monde.deepseek.reponses = [refus_claude()], [dit_deepseek('{"garder": [1]}')]
    assert run(redacteur(monde, Assistante).trier_nouveautes("Villa", [{"titre": "Villa"}])) == [1]


def test_les_controles_de_sortie_restent_au_relais(monde):
    monde.claude.reponses, monde.deepseek.reponses = [refus_claude()], [dit_deepseek("pas du json")]
    with pytest.raises(ValueError, match="relecture illisible"):
        run(redacteur(monde).relire({"titre": "Villa"}, "sources"))


def test_rediger_sans_les_photos_ne_dit_rien_avoir_vu(monde):
    monde.claude.reponses = [refus_claude()]
    monde.deepseek.reponses = [dit_deepseek(json.dumps({**TEXTES, "vu_sur_photos": ["piscine"]}))]
    r = run(redacteur(monde).rediger({"commune": "Genève"}, "Lumineux", [JPEG]))
    assert r["titre"] == "x" and r["vu_sur_photos"] == []
    assert "Photos jointes : 1." in monde.claude.recus[0]["messages"][0]["content"][-1]["text"]
    demande = monde.deepseek.recus[0]["messages"][-1]["content"]
    assert isinstance(demande, str) and demande.endswith("Photos jointes : 0.") and "Lumineux" in demande


def test_un_pdf_et_le_choix_des_photos_n_ont_pas_de_relais(monde, journal):
    monde.claude.reponses, monde.deepseek.reponses = [refus_claude()], [dit_deepseek()]
    with pytest.raises(Indisponible):
        run(redacteur(monde).lire_pdf(b"%PDF-1.7"))
    assert run(redacteur(monde, Choisisseuse).ordre([JPEG, JPEG])) == [0, 1]
    assert monde.deepseek.recus == [] and notes(journal, 1) == ["Anthropic"]  # MEGGA le sait quand même


@pytest.mark.parametrize("refus,secours", [(refus_claude("max_tokens: refusé"), "deepseek-v4-pro"), (refus_claude("cle", 401), "deepseek-v4-pro"),
                                           (refus_claude(), None), (refus_claude(), "claude-haiku-5-5")])
def test_une_erreur_sans_relais_ne_dit_rien_du_fournisseur(monde, refus, secours, caplog):
    """L'agent lit cette erreur et peut la répéter au courtier ; le journal du serveur garde le statut du refus."""
    monde.claude.reponses, monde.deepseek.reponses = [refus], [dit_deepseek()]
    with pytest.raises(Indisponible) as e:
        run(redacteur(monde, secours=secours).relire({"titre": "Villa"}, "sources"))
    assert str(e.value) == "le service de rédaction ne répond pas pour le moment"
    assert f"Error {refus[0]} (packs/immobilier/redaction.py:" in caplog.text and refus[1]["error"]["message"] not in caplog.text
    assert monde.deepseek.recus == []


def test_un_relais_en_echec_ne_dit_rien_non_plus(monde):
    monde.claude.reponses, monde.deepseek.reponses = [refus_claude()], [refus_deepseek()]
    with pytest.raises(Indisponible):
        run(redacteur(monde).relire({"titre": "Villa"}, "sources"))
    assert len(monde.deepseek.recus) == 1


# L'alerte de MEGGA


def test_une_alerte_par_jour_et_par_fournisseur(monde, journal):
    for _ in range(3):
        credit.signaler("Anthropic")
    credit.signaler("DeepSeek")
    assert notes(journal, 2) == ["Anthropic", "DeepSeek"]
    credit.brancher(journal)  # un redémarrage : la mémoire est vide, le journal se souvient
    credit.signaler("Anthropic")
    assert notes(journal, 2) == ["Anthropic", "DeepSeek"]


def test_le_lendemain_l_alerte_se_redit(monde, journal):
    journal.noter("credit_epuise", 1, "Anthropic", quand=time.time() - 86400)
    credit.signaler("Anthropic")
    assert notes(journal, 2) == ["Anthropic", "Anthropic"]


def test_un_journal_en_panne_n_arrete_rien(monde):
    class Casse:
        def evenements(self, *a):
            raise RuntimeError("base fermée")

    credit.brancher(Casse())
    monde.claude.reponses, monde.deepseek.reponses = [refus_claude()], [dit_deepseek()]
    assert run(construire(conf(), None, CLES).arun("Bonjour")).content == "Bien reçu."


def test_de_whatsapp_au_journal_sans_rien_dire_a_la_personne(monde, tmp_path, caplog):
    url = f"sqlite:///{tmp_path}/client.db"
    monde.claude.reponses, monde.deepseek.reponses = [refus_claude()], [dit_deepseek()]
    exp = FauxExpediteur()
    app = creer({"CLIENT_CONFIG": CONF, "META_APP_SECRET": "secret-essai", "INTERNE_TOKEN": "jeton", "DATABASE_URL": url}, agent=construire(conf(), stockage.base_agno(url), CLES), expediteur=exp,
                attente=0.01, seuil_regard=30)
    with TestClient(app) as t:
        ecrire(t, app, "Bonjour", "w1")
        ecrire(t, app, "Encore", "w2")
    j = stockage.Journal(url)
    assert notes(j, 1) == ["Anthropic"]
    assert "tour_echec" not in j.totaux(0)
    assert [t for _, t in exp.envois] == ["Bien reçu.", "Bien reçu."]
    # Un signal compté au relevé pour MEGGA, jamais une alerte lue par le client dans son espace.
    assert "credit_epuise" not in stockage.Journal.ALERTES
    lignes = [r.getMessage() for r in caplog.records if "crédit" in r.getMessage()]
    assert lignes == ["crédit épuisé chez Anthropic"]


def test_l_alerte_est_une_regle_de_l_atelier():
    from atelier.alertes import JOURNAL, MESURES, PROPOSEES, mesurer

    assert MESURES["credit_epuise"][1] == "nombre" and JOURNAL["credit_epuise"] == ("credit_epuise",)
    assert any(r["mesure"] == "credit_epuise" for r in PROPOSEES)
    maintenant = time.time()
    c = {"releve_le": maintenant, "jours": {time.strftime("%Y-%m-%d", time.gmtime(maintenant)): {"journal": {"credit_epuise": {"nombre": 1}}}}}
    assert mesurer(c, "credit_epuise", 1, maintenant) == 1


def test_alix_ne_nomme_ni_modele_ni_fournisseur():
    from noyau.agent import consignes

    regle = [c for c in consignes(conf()) if "name no model or provider" in c]
    assert len(regle) == 1 and "MEGGA" in regle[0]


def test_modele_garde_ses_classes():
    from agno.models.anthropic import Claude

    assert isinstance(modele("claude-haiku-5-5", CLES), Claude)
    assert [type(modele(n, CLES)).__name__ for n in ("claude-haiku-5-5", "gemini-4-carbon", "deepseek-flash")] == ["Claude", "Gemini", "DeepSeek"]


def test_l_agent_en_service_branche_le_relais_de_la_redaction(monde, tmp_path, monkeypatch):
    from packs.immobilier import annonces

    poses = []
    services = annonces.Services
    monkeypatch.setattr(annonces, "Services", lambda *a, **k: poses.append(services(*a, **k)) or poses[-1])
    fsp = {**lire("clients/four-seasons-properties.yaml").model_dump(mode="json"), "whatsapp": {"numero_id": "100000000000042"}}
    creer({"CLIENT_CONFIG": json.dumps(fsp), "DATABASE_URL": f"sqlite:///{tmp_path}/a.db", "GESTION_CLE": "cle", "META_APP_SECRET": "s",
           "GESTIONNAIRES": json.dumps({"41790000000": "courtier@agence.ch"}), **CLES})
    assert poses[0].redactrice._relais is not None and poses[0].assistante._relais is not None
