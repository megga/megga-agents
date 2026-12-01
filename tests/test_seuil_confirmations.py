"""Le seuil du recours de l'ADR-004 pour la console (scripts/seuil_confirmations.py) : le 95e centile du champ `ms` des lignes
`recopie_confirmee`, lu dans les formes d'un export des journaux."""

from __future__ import annotations

import json
import sys
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE / "scripts"))

import seuil_confirmations as s  # noqa: E402


def ligne(ms, **plus):
    return {"evt": "recopie_confirmee", "txid": 7, "ms": ms, **plus}


def test_une_ligne_par_evenement_et_les_autres_ignorees():
    texte = "\n".join([json.dumps(ligne(30)), json.dumps({"evt": "console_vider", "ms": 9000}), "pas du JSON", json.dumps(ligne(40))])
    assert s.mesures(texte) == [30.0, 40.0]


def test_dans_un_export_du_tableau_de_bord():
    export = [{"$metadata": {"message": json.dumps(ligne(120))}}, {"source": ligne(80)}, {"logs": [{"message": [json.dumps(ligne(95))]}]}]
    assert sorted(s.mesures(json.dumps(export))) == [80.0, 95.0, 120.0]


def test_le_95e_centile_au_rang_le_plus_proche():
    xs = [float(i) for i in range(1, 21)]
    assert s.centile(xs, 0.95) == 19.0
    assert s.centile(xs, 0.5) == 10.0
    assert s.centile([5.0], 0.95) == 5.0


def test_le_verdict(tmp_path, capsys):
    f = tmp_path / "j.jsonl"
    f.write_text("\n".join(json.dumps(ligne(v)) for v in [300] * 19 + [5000]), encoding="utf-8")
    assert s.principal(["x", str(f)]) == 0
    assert json.loads(capsys.readouterr().out)["p95"] == 300.0
    f.write_text("\n".join(json.dumps(ligne(v)) for v in [300] * 18 + [1200, 1300]), encoding="utf-8")
    assert s.principal(["x", str(f)]) == 1
    f.write_text("", encoding="utf-8")
    assert s.principal(["x", str(f)]) == 2


def test_rien_d_autre_ne_sort(tmp_path, capsys):
    f = tmp_path / "j.jsonl"
    f.write_text(json.dumps(ligne(12, txid=987654321, quand="2026-12-02T03:00:00Z")), encoding="utf-8")
    s.principal(["x", str(f)])
    sortie = capsys.readouterr().out
    assert "987654321" not in sortie and "2026-12-02" not in sortie


def test_une_valeur_invalide_n_est_pas_une_mesure():
    assert s.mesures("\n".join(json.dumps(ligne(v)) for v in [True, -1, "12", None, 8])) == [8.0]
