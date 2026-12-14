"""Le journal de pilotage d'une migration (scripts/suivre_migration.py) : la route d'état de chaque genre de cellule, et le
suivi d'une migration de la console jusqu'à la bascule, contre un faux Worker local (aucun réseau, aucun jeton réel)."""

from __future__ import annotations

import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE / "scripts"))

import suivre_migration  # noqa: E402


def test_les_routes_d_etat():
    assert suivre_migration.chemin_de_base("console") == "/admin/console/base"
    assert suivre_migration.chemin_de_base("atelier") == "/admin/atelier/base"
    assert suivre_migration.chemin_de_base("megga-estates") == "/admin/clients/megga-estates/base"


def test_suit_la_console_jusqu_a_la_bascule(tmp_path, monkeypatch):
    vus: list[tuple[str, str | None]] = []
    etats = iter([
        {"etape": "copie", "lance": True},
        {"etape": "verification", "lance": True, "rapport": False},
        {"etape": "basculee", "historise": True, "copie": {"lignes": 54, "tables": 26, "ecarts": []}},
    ])
    dernier: dict = {}

    class Faux(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802 (le nom imposé par http.server)
            nonlocal dernier
            vus.append((self.path, self.headers.get("authorization")))
            dernier = next(etats, dernier)
            corps = json.dumps({"gel": {"par": "personne"}, "conteneur": False, "versions": {"porte": "v"},
                                "recopie": {"migration": {"id": "m1", **dernier}}, "migrations": [{"id": "m1", "duree_s": 66}]}).encode()
            self.send_response(200)
            self.send_header("content-type", "application/json")
            self.end_headers()
            self.wfile.write(corps)

        def log_message(self, *a):  # silencieux
            pass

    serveur = HTTPServer(("127.0.0.1", 0), Faux)
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    monkeypatch.setattr(suivre_migration.time, "sleep", lambda s: None)
    monkeypatch.setattr(sys, "stdin", type("E", (), {"readline": staticmethod(lambda: "jeton-d-essai\n")})())
    sortie = tmp_path / "migration-console.json"
    try:
        code = suivre_migration.principal(["x", f"http://127.0.0.1:{serveur.server_port}", "console", "m1", str(sortie)])
    finally:
        serveur.shutdown()
    assert code == 0
    assert {p for p, _ in vus} == {"/admin/console/base"}
    assert all(a == "Bearer jeton-d-essai" for _, a in vus)
    rendu = json.loads(sortie.read_text(encoding="utf-8"))
    assert rendu["client"] == "console" and rendu["etape"] == "basculee"
    assert [e["etape"] for e in rendu["journal"]] == ["copie", "verification", "basculee"]
    assert "jeton-d-essai" not in sortie.read_text(encoding="utf-8")


def _faux_worker(reponse):
    """Un faux Worker local : `reponse()` rend (statut, corps) à chaque lecture."""
    vus: list[str] = []

    class Faux(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            vus.append(self.path)
            statut, corps = reponse()
            self.send_response(statut)
            self.send_header("content-type", "application/json")
            self.end_headers()
            self.wfile.write(corps)

        def log_message(self, *a):
            pass

    serveur = HTTPServer(("127.0.0.1", 0), Faux)
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    return serveur, vus


def test_un_mauvais_jeton_arrete_tout_de_suite(tmp_path, monkeypatch, capsys):
    # La relecture du lot 8 : sur un 401, l'outil réessayait 5 heures sans rien dire.
    serveur, vus = _faux_worker(lambda: (401, b"refus\\u00e9"))
    attentes: list[float] = []
    monkeypatch.setattr(suivre_migration.time, "sleep", lambda s: attentes.append(s))
    monkeypatch.setattr(sys, "stdin", type("E", (), {"readline": staticmethod(lambda: "mauvais-jeton\n")})())
    sortie = tmp_path / "m.json"
    try:
        code = suivre_migration.principal(["x", f"http://127.0.0.1:{serveur.server_port}", "console", "m1", str(sortie)])
    finally:
        serveur.shutdown()
    assert code == 2
    assert len(vus) == 1 and not attentes
    ecrit = capsys.readouterr()
    assert "HTTP 401" in ecrit.out and "jeton" in ecrit.err
    assert "mauvais-jeton" not in sortie.read_text(encoding="utf-8")


def test_une_reponse_qui_n_est_pas_du_json_se_reessaie(tmp_path, monkeypatch, capsys):
    etats = iter([(200, b"<html>une page de Cloudflare</html>"),
                  (200, json.dumps({"recopie": {"migration": {"id": "m1", "etape": "basculee", "historise": True}}}).encode())])
    serveur, vus = _faux_worker(lambda: next(etats))
    monkeypatch.setattr(suivre_migration.time, "sleep", lambda s: None)
    monkeypatch.setattr(sys, "stdin", type("E", (), {"readline": staticmethod(lambda: "jeton\n")})())
    sortie = tmp_path / "m.json"
    try:
        code = suivre_migration.principal(["x", f"http://127.0.0.1:{serveur.server_port}", "console", "m1", str(sortie)])
    finally:
        serveur.shutdown()
    assert code == 0 and len(vus) == 2
    assert "JSONDecodeError" in capsys.readouterr().out
