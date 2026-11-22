"""Le métier clone dans la configuration (C1) : le schéma partagé avec le moteur TypeScript (clone/) est à jour, les
cas de parité tiennent côté Python, et rien ne change pour les agents d'entreprise."""

import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from noyau import config
from noyau.config_clone import DOMAINES, GENRES, Clone, schema

RACINE = Path(__file__).resolve().parent.parent
SCHEMA = RACINE / "clone" / "commun" / "config.schema.json"
CAS = json.loads((RACINE / "clone" / "commun" / "config.cas.json").read_text(encoding="utf-8"))


def test_le_schema_partage_est_a_jour():
    # S'il échoue : python -m noyau.config_clone > clone/commun/config.schema.json
    assert json.loads(SCHEMA.read_text(encoding="utf-8")) == json.loads(json.dumps(schema()))


def test_le_schema_ne_porte_aucun_caractere_interdit():
    texte = SCHEMA.read_text(encoding="utf-8")
    assert not any(c in texte for c in "\u2014\u2013\u00b7")


@pytest.mark.parametrize("cas", CAS, ids=[c["nom"] for c in CAS])
def test_les_cas_de_parite(cas):
    if cas["valide"]:
        config.Config.model_validate(cas["config"])
    else:
        with pytest.raises(ValidationError):
            config.Config.model_validate(cas["config"])


def test_le_depart_prudent():
    c = Clone()
    assert (c.point_du_jour, c.niveau) == ("07:30", "standard")
    for d in DOMAINES:
        dom = getattr(c.autonomie, d)
        assert {g: getattr(dom, g) for g in GENRES} == {"lire": "agir", "preparer": "agir", "agir": "agir", "envoyer": "proposer", "engager": "proposer"}


def test_une_configuration_de_clone_se_relit_telle_quelle():
    conf = config.Config.model_validate(CAS[1]["config"])
    relue = config.Config.model_validate(conf.model_dump())
    assert relue == conf and conf.model_dump()["version"] == 2 and "entreprise" not in conf.model_dump()


def test_rien_ne_change_pour_les_entreprises():
    exemple = config.lire(RACINE / "clients" / "exemple.yaml")
    d = exemple.model_dump()
    # Une image d'avant le clone relit cette configuration : ni section clone, ni version 2.
    assert "clone" not in d and d["version"] == 1 and d["entreprise"]
    with pytest.raises(ValidationError, match="entreprise"):
        config.Config.model_validate({k: v for k, v in d.items() if k != "entreprise"})
    with pytest.raises(ValidationError, match="version 2"):
        config.Config.model_validate({**d, "version": 2})
    with pytest.raises(ValidationError, match="métier clone"):
        config.Config.model_validate({**d, "clone": {}})


def test_l_atelier_ne_propose_pas_le_clone_aux_entreprises():
    from atelier.regles import catalogue

    assert "clone" not in catalogue()["metiers"]
