"""Un échec d'isolement du processus à part ne fait pas échouer toute la fiche (relecture du 10.12.2026), et ne laisse ni
le verrou pris ni une photo non traitée passer pour traitée. Ces essais jouent aussi hors de Linux : l'isolement y est
simulé, la logique de l'agent et du processus à part est la vraie."""

import asyncio
import ctypes
import io
import json
import logging
import struct
import sys
import warnings

import plaquettes
import pytest
from test_lot7_2 import run

from packs.immobilier import annonces as module_annonces
from packs.immobilier import isolement, photos_pdf
from packs.immobilier.redaction import Choisisseuse

LANDLOCK = ["landlock-4", "seccomp"]


def _principal(monkeypatch, capsys, demande: dict, isoler) -> list[dict]:
    """Le processus à part joué dans celui de l'essai : `isolement.isoler` remplacé, ce qu'il dit en sortie rendu."""
    monkeypatch.setattr(photos_pdf, "_limiter", lambda: None)
    monkeypatch.setattr(photos_pdf, "_STATUT", None)
    monkeypatch.setattr(isolement, "isoler", isoler)
    monkeypatch.setattr(sys, "stdin", io.StringIO(json.dumps(demande) + "\n"))
    with warnings.catch_warnings():
        photos_pdf._principal()
    return [json.loads(ligne) for ligne in capsys.readouterr().out.splitlines()]


def _panne(erreur):
    def isoler(dossier):
        raise erreur

    return isoler


@pytest.mark.parametrize("erreur", [struct.error("mauvais format"), ctypes.ArgumentError("argument"),
                                    ValueError("x"), KeyError("x"), isolement.Impossible("x"), OSError("x")])
def test_toute_panne_de_l_isolement_donne_non_isole(monkeypatch, capsys, tmp_path, erreur):
    """Pas seulement Impossible, OSError et AttributeError : une exception de ctypes ou de struct pendant l'isolement dit
    aussi « pas traité en sécurité », pas « ce PDF est abîmé »."""
    demande = {"tache": "inventaire", "dossier": str(tmp_path), "photos_max": 5}
    assert _principal(monkeypatch, capsys, demande, _panne(erreur)) == [{"erreur": photos_pdf.NON_ISOLE}]


def test_landlock_exige_refuse_un_processus_sans_landlock(monkeypatch, capsys, tmp_path):
    demande = {"tache": "inventaire", "dossier": str(tmp_path), "photos_max": 5, "landlock_exige": True}
    assert _principal(monkeypatch, capsys, demande, lambda d: ["seccomp"]) == [{"erreur": photos_pdf.NON_ISOLE}]
    # Avec Landlock, le processus travaille (ici sans PDF : sa propre erreur, jamais NON_ISOLE).
    sortie = _principal(monkeypatch, capsys, demande, lambda d: LANDLOCK)
    assert sortie and sortie[0].get("erreur") != photos_pdf.NON_ISOLE
    # Sans l'exigence, seccomp seul suffit.
    sans = {k: v for k, v in demande.items() if k != "landlock_exige"}
    sortie = _principal(monkeypatch, capsys, sans, lambda d: ["seccomp"])
    assert sortie and sortie[0].get("erreur") != photos_pdf.NON_ISOLE


def test_le_verrou_est_rendu_si_la_protection_de_l_agent_echoue(monkeypatch):
    """_proteger_agent est dans le try : sans cela, le verrou pris restait pris et tous les PDF suivants attendaient
    ATTENTE_MAX."""

    def casse():
        raise RuntimeError("prctl refusé")

    monkeypatch.setattr(photos_pdf, "_proteger_agent", casse)

    async def jouer():
        with pytest.raises(RuntimeError):
            await photos_pdf._passage({"tache": "inventaire"}, 5.0, False)
        return photos_pdf._verrou().locked()

    assert asyncio.run(jouer()) is False


def _linux(monkeypatch):
    monkeypatch.setattr(sys, "platform", "linux")


def test_isole_dit_les_couches_a_chaque_passage_et_exige_landlock_sur_demande(monkeypatch, caplog):
    _linux(monkeypatch)
    monkeypatch.setattr(photos_pdf, "_SANS_LANDLOCK_DIT", False)
    monkeypatch.delenv("MEGGA_PDF_LANDLOCK_EXIGE", raising=False)
    with caplog.at_level(logging.INFO, logger="megga"):
        assert photos_pdf._isole(LANDLOCK) and photos_pdf._isole(["seccomp"]) and photos_pdf._isole(["seccomp"])
        dites = [r.getMessage() for r in caplog.records if "isolé par" in r.getMessage()]
        avertissements = [r for r in caplog.records if r.levelno == logging.WARNING]
        assert len(dites) == 3 and "landlock-4, seccomp" in dites[0] and dites[1].endswith("seccomp")  # à chaque passage
        assert len(avertissements) == 1  # l'absence de Landlock, une seule fois
        assert not photos_pdf._isole([]) and not photos_pdf._isole(["landlock-4"])  # sans seccomp, jamais
        monkeypatch.setenv("MEGGA_PDF_LANDLOCK_EXIGE", "1")
        assert photos_pdf._isole(LANDLOCK)
        assert not photos_pdf._isole(["seccomp"])
        monkeypatch.setenv("MEGGA_PDF_LANDLOCK_EXIGE", "0")
        assert photos_pdf._isole(["seccomp"])


def test_hors_de_linux_l_exigence_de_landlock_ne_bloque_rien(monkeypatch):
    monkeypatch.setattr(sys, "platform", "darwin")
    monkeypatch.setenv("MEGGA_PDF_LANDLOCK_EXIGE", "1")
    assert photos_pdf._isole([]) is True and photos_pdf._landlock_exige() is False


class _Modele:
    def __init__(self):
        self.messages, self.vues = self, []

    async def create(self, **k):
        images = [c for c in k["messages"][0]["content"] if c["type"] == "image"]
        self.vues.append(len(images))
        return type("R", (), {"content": [type("B", (), {"text": '{"ordre": %s}' % list(range(1, len(images) + 1))})()]})()


def test_sans_vignette_faute_d_isolement_la_photo_n_est_pas_montree_au_modele(monkeypatch, caplog):
    """Le processus à part ne s'isole pas : les photos lourdes, sans vignette, ne sont pas envoyées au modèle comme si
    elles l'étaient ; l'ordre garde pourtant toutes les photos."""
    lourde = [plaquettes.jpeg(plaquettes.photo(i, 2400, 1800, 0.5), 95) for i in range(2)]
    legere = [plaquettes.jpeg(plaquettes.photo(10 + i, 400, 300)) for i in range(2)]
    assert min(map(len, lourde)) > 200_000 > max(map(len, legere))

    async def non_isole(photos):
        raise ValueError(photos_pdf.NON_ISOLE)

    monkeypatch.setattr(photos_pdf, "vignettes_recues", non_isole)
    modele = _Modele()
    choisisseuse = Choisisseuse("cle", None, client=modele)
    with caplog.at_level(logging.WARNING, logger="megga"):
        ordre = run(choisisseuse.ordre([lourde[0], legere[0], lourde[1], legere[1]]))
    assert modele.vues == [2]  # seules les deux légères
    assert sorted(ordre) == [0, 1, 2, 3] and ordre[:2] == [1, 3]
    assert any("vignettes non faites" in r.getMessage() for r in caplog.records)


def test_une_fiche_part_sans_les_photos_que_le_processus_n_a_pas_pu_reduire(monkeypatch, caplog):
    """reduire_posees échoue (non isolé) : les photos à réduire comptent comme illisibles, les autres partent, aucune
    n'est envoyée sans réduction."""
    lourde = plaquettes.jpeg(plaquettes.photo(3, 1600, 1200, 0.5), 95)
    legere = plaquettes.jpeg(plaquettes.photo(4, 400, 300))
    monkeypatch.setattr(module_annonces, "POIDS_FICHE", 200_000)
    monkeypatch.setattr(module_annonces, "PART_PHOTO_MIN", 50_000)
    assert len(lourde) > 100_000 > len(legere)

    async def non_isole(*a, **k):
        raise ValueError(photos_pdf.NON_ISOLE)

    monkeypatch.setattr(photos_pdf, "reduire_posees", non_isole)

    async def lire(x):
        return x

    with caplog.at_level(logging.WARNING, logger="megga"):
        photos, illisibles, lourdes = run(module_annonces.lire_photos(lire, [lourde, legere, lourde]))
    assert photos == [legere] and illisibles == 2 and lourdes == 0
    assert any("non réduites" in r.getMessage() for r in caplog.records)
