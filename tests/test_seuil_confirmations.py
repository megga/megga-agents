"""Le seuil du recours de l'ADR-004 pour la console (scripts/seuil_confirmations.py) : le 95e centile du champ `ms` des lignes
`recopie_confirmee`, lu dans les formes d'un export des journaux ; les confirmations ratées comptées à part."""

from __future__ import annotations

import json
import sys
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE / "scripts"))

import seuil_confirmations as s  # noqa: E402


def ligne(ms, **plus):
    return {"evt": "recopie_confirmee", "txid": 7, "ms": ms, **plus}


def ratee():
    return {"evt": "recopie_non_confirmee", "raison": "recopie en retard"}


def ecrire(tmp_path, evenements):
    f = tmp_path / "j.jsonl"
    f.write_text("\n".join(json.dumps(e) for e in evenements), encoding="utf-8")
    return str(f)


def test_une_ligne_par_evenement_et_les_autres_ignorees():
    texte = "\n".join([json.dumps(ligne(30)), json.dumps({"evt": "console_vider", "ms": 9000}), "pas du JSON", json.dumps(ligne(40))])
    assert s.mesures(texte) == [30.0, 40.0]


def test_dans_un_export_du_tableau_de_bord():
    export = [{"$metadata": {"message": json.dumps(ligne(120))}}, {"source": ligne(80)}, {"logs": [{"message": [json.dumps(ligne(95))]}]}]
    assert sorted(s.mesures(json.dumps(export))) == [80.0, 95.0, 120.0]


def test_un_evenement_repete_dans_un_enregistrement_compte_une_fois():
    # La relecture du lot 8 : le même événement dans `$metadata.message` et dans `source` comptait deux fois.
    double = {"$metadata": {"message": json.dumps(ligne(120, txid=9))}, "source": ligne(120, txid=9)}
    assert s.mesures(json.dumps([double])) == [120.0]
    # Deux enregistrements différents, deux mesures, même identiques.
    assert s.mesures(json.dumps([double, double])) == [120.0, 120.0]


def test_la_reponse_de_l_api():
    api = {"success": True, "result": {"events": {"count": 2, "events": [{"source": ligne(10)}, {"source": ligne(20)}]}}}
    assert sorted(s.mesures(json.dumps(api))) == [10.0, 20.0]


def test_le_95e_centile_au_rang_le_plus_proche():
    xs = [float(i) for i in range(1, 21)]
    assert s.centile(xs, 0.95) == 19.0
    assert s.centile(xs, 0.5) == 10.0
    assert s.centile([5.0], 0.95) == 5.0


def test_le_verdict(tmp_path, capsys):
    assert s.principal(["x", ecrire(tmp_path, [ligne(300)] * 19 + [ligne(5000)])]) == 0
    assert json.loads(capsys.readouterr().out)["p95"] == 300.0
    assert s.principal(["x", ecrire(tmp_path, [ligne(300)] * 18 + [ligne(1200), ligne(1300)])]) == 1
    capsys.readouterr()
    # Le seuil lui-même : une seconde pile est sous le seuil.
    assert s.principal(["x", ecrire(tmp_path, [ligne(1000)] * 20)]) == 0
    capsys.readouterr()


def test_sans_conclusion(tmp_path, capsys):
    assert s.principal(["x", ecrire(tmp_path, [])]) == 2
    # Moins de 20 mesures : pas de conclusion, les chiffres quand même.
    assert s.principal(["x", ecrire(tmp_path, [ligne(300)] * 19)]) == 2
    sortie = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    assert sortie["n"] == 19 and sortie["p95"] == 300.0
    # Un fichier absent ou qui n'est pas en UTF-8 n'est pas « au-dessus du seuil ».
    assert s.principal(["x", str(tmp_path / "absent.json")]) == 2
    f = tmp_path / "latin1.json"
    f.write_bytes("é".encode("latin-1"))
    assert s.principal(["x", str(f)]) == 2


def test_les_confirmations_ratees_comptees_a_part(tmp_path, capsys):
    # Sous le seuil, mais 5 gestes ont reçu 503 : elles ne disparaissent plus (relecture du lot 8).
    assert s.principal(["x", ecrire(tmp_path, [ligne(300)] * 19 + [ratee()] * 5 + [ligne(300)])]) == 3
    sortie = json.loads(capsys.readouterr().out)
    assert sortie["ratees"] == 5 and sortie["n"] == 20 and sortie["p95"] == 300.0
    # Une ligne sans `ms` lisible se compte, au lieu de disparaître.
    assert s.releve("\n".join(json.dumps(e) for e in [ligne(10), ligne("12"), ligne(None)]))["illisibles"] == 2


def test_rien_d_autre_ne_sort(tmp_path, capsys):
    s.principal(["x", ecrire(tmp_path, [ligne(12, txid=987654321, quand="2026-12-02T03:00:00Z")] * 20)])
    sortie = capsys.readouterr().out
    assert "987654321" not in sortie and "2026-12-02" not in sortie


def test_une_valeur_invalide_n_est_pas_une_mesure():
    assert s.mesures("\n".join(json.dumps(ligne(v)) for v in [True, -1, "12", None, 8])) == [8.0]


def etat(n, p95, maxi, ratees=0):
    """L'état de la console (GET /admin/console/base), réduit à ce que l'outil lit : le cumul du relevé des confirmations."""
    cumul = {"depuis": "2026-12-02", "n": n, "p95_ms": p95, "max_ms": maxi, "ratees": ratees}
    return {"gel": None, "sli": {"jour": "2026-12-03", "confirmations": {"jours": [{"jour": "2026-12-02", **cumul}], "cumul": cumul}}}


def test_l_etat_de_la_console(tmp_path, capsys):
    f = tmp_path / "etat.json"
    # Le cumul que la veille de l'objet tient : le 95e centile à la borne de son seau, une seconde pile sous le seuil.
    for donnees, code in [(etat(40, 1000, 4800), 0), (etat(40, 1250, 1300), 1), (etat(40, 300, 300, ratees=2), 3), (etat(19, 300, 300), 2), (etat(0, None, None), 2)]:
        f.write_text(json.dumps(donnees), encoding="utf-8")
        assert s.principal(["x", str(f)]) == code, donnees
        sortie = json.loads(capsys.readouterr().out)
        assert sortie["source"] == "etat" and sortie["n"] == donnees["sli"]["confirmations"]["cumul"]["n"]
    # Un état sans relevé (une console d'avant lui) ou au relevé mal formé : pas de conclusion, et dit comme un état.
    for donnees in [{"gel": None, "sli": None}, {"sli": {"confirmations": None}}, etat(40, "1000", 1000), etat(True, 10, 10), etat(40, None, None)]:
        f.write_text(json.dumps(donnees), encoding="utf-8")
        assert s.principal(["x", str(f)]) == 2
        sortie = json.loads(capsys.readouterr().out)
        assert sortie["source"] == "etat" and sortie["n"] == 0 and "sans relevé" in sortie["verdict"]
    # `depuis` n'est recopié que s'il a la forme d'un jour : la sortie de l'outil peut entrer dans docs/.
    donnees = etat(40, 1000, 4800)
    donnees["sli"]["confirmations"]["cumul"]["depuis"] = "<script>"
    f.write_text(json.dumps(donnees), encoding="utf-8")
    assert s.principal(["x", str(f)]) == 0
    assert json.loads(capsys.readouterr().out)["depuis"] is None


def test_des_ratees_sans_aucune_reussie(tmp_path, capsys):
    # Des gestes qui ont tous reçu 503 : un signal à lire, jamais « pas de conclusion » comme un relevé vide.
    f = tmp_path / "etat.json"
    f.write_text(json.dumps(etat(0, None, None, 3)), encoding="utf-8")
    assert s.principal(["x", str(f)]) == 4
    sortie = json.loads(capsys.readouterr().out)
    assert sortie["source"] == "etat" and sortie["n"] == 0 and sortie["ratees"] == 3 and "aucune réussie" in sortie["verdict"]
    # De même dans un export du journal.
    assert s.principal(["x", ecrire(tmp_path, [ratee()] * 2)]) == 4
    sortie = json.loads(capsys.readouterr().out)
    assert sortie["n"] == 0 and sortie["ratees"] == 2 and "aucune réussie" in sortie["verdict"]
    # Ni ratée ni réussie : toujours pas de conclusion.
    f.write_text(json.dumps(etat(0, None, None)), encoding="utf-8")
    assert s.principal(["x", str(f)]) == 2
    assert "aucune confirmation" in json.loads(capsys.readouterr().out)["verdict"]
