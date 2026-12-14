"""La boucle et le verrou dans le relevé de la base (R24) : la minute du démarrage n'est pas jugée, et l'heure de la
dernière lenteur part avec le relevé pour que la porte lève l'alerte sans attendre minuit UTC (01.12.2026)."""

from __future__ import annotations

import time

from noyau import base_locale, stockage


def test_la_minute_du_demarrage_n_est_pas_jugee():
    r = base_locale.Releve()
    r.noter_boucle(1966.1, depuis_depart_s=2.0)
    r.noter_boucle(1500.0, depuis_depart_s=base_locale.GRACE_DEMARRAGE_S - 0.1)
    c = r.carte()["boucle"]
    assert c == {"max_ms": 0.0, "lentes": 0, "derniere_lente": None}


def test_une_lenteur_apres_le_demarrage_est_comptee_avec_son_heure():
    r = base_locale.Releve()
    avant = time.time()
    r.noter_boucle(40.0, depuis_depart_s=120.0)
    assert r.carte()["boucle"]["derniere_lente"] is None, "un retard ordinaire ne date rien"
    r.noter_boucle(1966.1, depuis_depart_s=120.0)
    c = r.carte()["boucle"]
    assert c["max_ms"] == 1966.1 and c["lentes"] == 1
    assert round(avant) - 1 <= c["derniere_lente"] <= round(time.time()) + 1


def test_sans_heure_de_depart_tout_retard_compte():
    r = base_locale.Releve()
    r.noter_boucle(1200.0)
    assert r.carte()["boucle"]["lentes"] == 1


def test_le_verrou_date_sa_derniere_attente_lente(monkeypatch):
    monkeypatch.setattr(stockage, "VERROU", {"jour": "", "n": 0, "max_s": 0.0, "lentes": 0, "derniere": None})
    stockage._noter_attente(0.01)
    assert stockage.VERROU["derniere"] is None
    stockage._noter_attente(stockage.ATTENTE_LENTE + 0.2)
    r = base_locale.Releve()
    v = r.carte()["verrou"]
    assert v["lentes"] == 1 and v["max_ms"] == 1200.0
    assert abs(v["derniere_lente"] - time.time()) <= 2
