"""Gemini dans le noyau (décisions du 03.12.2026) : Claude reste par défaut, un client passe chez Google par sa
configuration ; la réflexion suit une échelle commune (bas, moyen, haut), output_config.effort chez Claude et
thinking_level chez Gemini. Sans réseau : les clients de Google sont remplacés."""

import json

import pytest
from google.genai.errors import ServerError
from google.genai.types import GenerateContentResponse, ThinkingLevel
from pydantic import ValidationError

from atelier import regles
from noyau import config as configuration
from noyau.config import EFFORTS
from noyau.agent import construire, modele
from noyau.suivi import sortie_payee
from test_lot2 import conf

CLE = {"GOOGLE_API_KEY": "g", "ANTHROPIC_API_KEY": "a", "DEEPSEEK_API_KEY": "d"}
PERMIS = ("gemini-3.5-flash-lite", "gemini-4-hydrogen", "gemini-4-carbon")


@pytest.mark.parametrize("nom", PERMIS)
def test_les_modeles_de_google_se_construisent(nom):
    m = modele(nom, CLE, 8000, effort="medium")
    assert type(m).__name__ == "Gemini" and m.id == nom and m.api_key == "g" and m.max_output_tokens == 8000
    reglage = m.get_request_params()["config"].thinking_config
    assert reglage.thinking_level == ThinkingLevel.MEDIUM and not reglage.include_thoughts  # jamais la pensée renvoyée
    assert nom in regles.MODELES and nom in regles.catalogue()["modeles"]


def test_l_echelle_de_reflexion_est_commune():
    for francais, anglais in (("bas", "low"), ("moyen", "medium"), ("haut", "high")):
        m = conf(modeles={"principal": "gemini-4-carbon", "effort": EFFORTS[francais]}).modeles
        assert m.effort == anglais
        assert modele(m.principal, CLE, m.jetons, m.reflexion, m.effort).thinking_level == anglais
        c = conf(modeles={"effort": EFFORTS[francais]}).modeles  # le même réglage, chez Claude
        assert modele(c.principal, CLE, c.jetons, c.reflexion, c.effort).output_config == {"effort": anglais}
    # La configuration garde la forme du schéma partagé avec le clone : rien d'autre n'entre, le français non plus.
    for refuse in ("extreme", "moyen"):
        with pytest.raises(ValidationError):
            conf(modeles={"effort": refuse})
    # Four Seasons garde sa réflexion telle quelle.
    fsp = configuration.lire("clients/four-seasons-properties.yaml").modeles
    assert fsp.reflexion is True and fsp.effort == "medium" and fsp.principal.startswith("claude-")


def test_la_reflexion_de_gemini_sans_effort_regle():
    # Gemini réfléchit toujours : sans effort, au plus bas quand la réflexion est fermée, à son niveau par défaut sinon.
    assert modele("gemini-4-carbon", CLE).thinking_level == "low"
    assert modele("gemini-4-carbon", CLE, reflexion=True).thinking_level is None
    assert modele("gemini-4-carbon", CLE, reflexion=True, effort="high").thinking_level == "high"


def test_la_temperature_suit_la_regle_de_claude():
    assert modele("gemini-3.5-flash-lite", CLE, temperature=0.3).temperature == 0.3
    assert modele("gemini-4-carbon", CLE, reflexion=True, temperature=0.3).temperature is None
    assert modele("gemini-3.5-flash-lite", CLE).temperature is None


def test_le_petit_modele_et_le_juge_restent_chez_google():
    m = configuration.Modeles(principal="gemini-4-hydrogen")
    assert m.petit() == m.du_fil() == m.juge() == "gemini-3.5-flash-lite"
    assert configuration.Modeles(principal="gemini-4-hydrogen", oral="deepseek-flash").petit() == "deepseek-flash"
    # Claude et DeepSeek ne changent pas.
    assert configuration.Modeles().juge() == "claude-haiku-5-5"
    assert configuration.Modeles(principal="deepseek-v4-pro", secours=None).juge() == "deepseek-v4-pro"


def test_le_schema_partage_ne_change_pas():
    # L'échelle française est lue avant la validation : le schéma commun avec le clone garde low, medium, high.
    prop = configuration.Config.model_json_schema()["$defs"]["Modeles"]["properties"]["effort"]
    assert prop["anyOf"][0]["enum"] == ["low", "medium", "high"]


class _Modeles:
    def __init__(self, reponse=None, erreur=None):
        self.reponse, self.erreur, self.appels = reponse, erreur, 0

    def generate_content(self, **kwargs):
        self.appels += 1
        if self.erreur:
            raise self.erreur
        return self.reponse


class _Client:
    def __init__(self, modeles):
        self.models = modeles


def _reponse(texte):
    return GenerateContentResponse.model_validate({
        "candidates": [{"content": {"role": "model", "parts": [{"text": texte}]}, "finish_reason": "STOP"}],
        "usage_metadata": {"prompt_token_count": 100, "candidates_token_count": 5, "thoughts_token_count": 40,
                           "cached_content_token_count": 60},
    })


def test_un_principal_gemini_garde_son_secours():
    agent = construire(conf(modeles={"principal": "gemini-4-carbon"}), None, CLE)
    assert agent.model.id == "gemini-4-carbon" and agent.model.thinking_level == "low"
    assert agent.fallback_config.on_error[0].id == "deepseek-v4-pro"


def _sans_reseau(monkeypatch, clients: dict):
    """Chaque Gemini reçoit le faux client de son modèle. Agno copie le secours (FallbackConfig.resolve_models) et
    perd un client posé sur l'instance : le remplacement se fait sur la classe, et tout appel inattendu échoue."""
    from agno.models.google import Gemini

    def client(self):
        if self.id not in clients:
            raise AssertionError(f"appel réseau inattendu : {self.id}")
        return _Client(clients[self.id])

    monkeypatch.setattr(Gemini, "get_client", client)


def test_le_secours_reprend_quand_gemini_tombe(monkeypatch):
    """Une panne de Google (503) passe au secours, comme pour Claude ; ici le secours est un second Gemini, pour rester
    sans réseau (DeepSeek parle par le client d'OpenAI)."""
    panne = _Modeles(erreur=ServerError(503, {"error": {"code": 503, "message": "indisponible", "status": "UNAVAILABLE"}}))
    relais = _Modeles(reponse=_reponse("Bien reçu."))
    _sans_reseau(monkeypatch, {"gemini-4-carbon": panne, "gemini-3.5-flash-lite": relais})
    agent = construire(conf(modeles={"principal": "gemini-4-carbon"}), None, CLE,
                       secours=modele("gemini-3.5-flash-lite", CLE))
    sortie = agent.run("Bonjour")
    assert panne.appels >= 1 and relais.appels == 1 and sortie.content == "Bien reçu."


def test_une_erreur_de_reglage_ne_passe_pas_au_secours(monkeypatch):
    # Un refus de la requête (400) se voit : le secours ne le masque pas (règle d'Agno, la même que pour Claude).
    from google.genai.errors import ClientError

    refus = _Modeles(erreur=ClientError(400, {"error": {"code": 400, "message": "niveau refusé", "status": "INVALID_ARGUMENT"}}))
    relais = _Modeles(reponse=_reponse("jamais"))
    _sans_reseau(monkeypatch, {"gemini-4-carbon": refus, "gemini-3.5-flash-lite": relais})
    agent = construire(conf(modeles={"principal": "gemini-4-carbon"}), None, CLE,
                       secours=modele("gemini-3.5-flash-lite", CLE))
    sortie = agent.run("Bonjour")
    assert refus.appels >= 1 and relais.appels == 0
    assert str(getattr(sortie.status, "value", sortie.status)).upper() == "ERROR"


def test_la_reflexion_de_gemini_est_comptee_en_sortie():
    m = {"id": "gemini-4-carbon", "provider": "Google", "output_tokens": 5, "reasoning_tokens": 40}
    assert sortie_payee(m) == 45
    # Chez Claude et DeepSeek, la sortie comprend déjà la réflexion.
    assert sortie_payee({**m, "id": "claude-sonnet-5-5", "provider": "Anthropic"}) == 5
    assert sortie_payee({**m, "id": "deepseek-v4-pro", "provider": "DeepSeek"}) == 5


def test_les_cles_de_google_arrivent_par_l_environnement():
    from noyau.app import CLES

    assert "GOOGLE_API_KEY" in CLES
    assert json.dumps(regles.catalogue())  # le catalogue reste sérialisable
