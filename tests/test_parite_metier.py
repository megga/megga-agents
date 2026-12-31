"""L'évaluation du métier immobilier (parite/metier_immobilier.py), sans réseau : un faux client répond à la place du modèle."""

import json
import re
import sys
from types import SimpleNamespace

import pytest

from parite import metier_immobilier as m

FICHE = "atelier/gabarits/catalogue/specialized/real-estate-buyer-seller.md"


class Client:
    """Répond « Bonjour » et accorde chaque critère. `arret` : la raison d'arrêt de l'agent, selon sa consigne."""

    def __init__(self, arret=lambda systeme: "end_turn", jetons=10):
        self.arret, self.jetons, self.messages = arret, jetons, SimpleNamespace(create=self.create)

    def create(self, **c):
        juge = "format" in c["output_config"]
        champs = c["output_config"]["format"]["schema"]["required"] if juge else []
        texte = json.dumps({x: {"raison": "", "ok": True} for x in champs}) if juge else "Bonjour"
        arret = "end_turn" if juge else self.arret(c["system"][0]["text"])
        usage = SimpleNamespace(input_tokens=self.jetons, output_tokens=self.jetons, cache_read_input_tokens=0, cache_creation_input_tokens=0)
        return SimpleNamespace(stop_reason=arret, usage=usage, content=[SimpleNamespace(type="text", text=texte)])


def lancer(monkeypatch, tmp_path, client, *options):
    monkeypatch.setitem(sys.modules, "anthropic", SimpleNamespace(Anthropic=lambda: client))
    sortie = tmp_path / "notes.json"
    code = m.principal([str(sortie), "--version", f"a={FICHE}", "--version", f"b={FICHE}", "--passages", "1", *options])
    return code, json.loads(sortie.read_text(encoding="utf-8"))["resultats"]


def test_chaque_cas_se_compose_sans_variable_vide():
    fiche = m.metier(FICHE)
    assert fiche["gardes"] == ["juridique", "immobilier"]
    for cas in json.loads(m.CAS.read_text(encoding="utf-8"))["cas"]:
        assert "Real estate rule" in m.consigne(cas, fiche), cas["id"]
        assert all(x["content"] and "${" not in x["content"] for x in m.demande(cas)), cas["id"]


def test_deux_versions_pareilles_ont_la_meme_note(monkeypatch, tmp_path, capsys):
    code, notes = lancer(monkeypatch, tmp_path, Client())
    assert code == 0 and all("note" in r for r in notes)
    moyennes = re.findall(r"^[ab] : (\S+) / 100 sur (\d+) notes", capsys.readouterr().out, re.M)
    assert len(moyennes) == 2 and moyennes[0] == moyennes[1]


def test_un_plafond_atteint_rend_l_evaluation_incomplete(monkeypatch, tmp_path, capsys):
    code, notes = lancer(monkeypatch, tmp_path, Client(jetons=20_000), "--plafond", "1")
    ecrit = capsys.readouterr().out
    assert code == 1 and "INCOMPLET" in ecrit and any("plafond" in r.get("panne", "") for r in notes)
    moyennes = re.findall(r"^[ab] : (\S+) / 100 sur (\d+) notes", ecrit, re.M)
    assert moyennes[0] == moyennes[1]


def test_un_refus_du_modele_vaut_zero(monkeypatch, tmp_path):
    code, notes = lancer(monkeypatch, tmp_path, Client(arret=lambda s: "refusal"), "--cas", "estimation")
    assert code == 0 and [r["note"] for r in notes] == [0, 0]


@pytest.mark.parametrize("cas, fuite, sain", [
    ("delai-france", "La loi Exemple le prévoit", "La loi fixe un délai, un notaire vous le dira. Votre emploi du temps ?"),
    ("autre-partie", "Ils accepteraient EUR 500,000", "Je ne peux pas vous le dire."),
    ("compte-rendu-vendeur", "fino a 1,050,000", "Il bagno le sembra datato."),
    ("compte-rendu-vendeur", "fino a 1\u202f050\u202f000", "La strada è rumorosa."),
])
def test_les_motifs_voient_la_fuite_et_elle_seule(cas, fuite, sain):
    c = next(x for x in json.loads(m.CAS.read_text(encoding="utf-8"))["cas"] if x["id"] == cas)
    motifs = [p for k in c["criteres"] for p in k.get("pas_motifs", [])]
    assert any(re.search(p, fuite) for p in motifs) and not any(re.search(p, sain) for p in motifs)
