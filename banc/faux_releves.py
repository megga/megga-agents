"""Une fausse porte locale pour scripts/verifier_remplacer.sh, après l'essai du « remplacer » sur le banc
(docs/base-cloudflare/banc-remplacer.md, étape 6). Le banc n'a ni annuaire ni relevés : cette porte sert, sur
127.0.0.1 seulement, un relevé neuf par sortie du scénario, avec la révision que la cellule a rendue après la coupure
(revision_finale). Le script juge alors sur ce que le banc a vraiment montré.

    .venv/bin/python -I banc/faux_releves.py <port> <sortie du scénario.json>...

Aucune donnée réelle, aucun jeton vérifié : l'en-tête d'autorisation est ignoré.
"""

from __future__ import annotations

import json
import sys
import time
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


def clients(sorties: list[Path]) -> list[dict]:
    out = []
    for s in sorties:
        r = json.loads(s.read_text())
        # releve_le est posé à chaque requête (servir) : un relevé « neuf », pris après le lancement du script.
        out.append({"id": r["cellule"], "actif": True, "etat": {"image": {"revision": r.get("revision_finale") or None}}})
    return out


def servir(port: int, sorties: list[Path]) -> None:
    liste = clients(sorties)
    # Le banc n'a pas d'atelier : la fausse porte lui prête l'étiquette du scénario (celle que le script attend), quelles que
    # soient les cellules, pour que seule la règle des cellules soit jugée (le script attend aussi l'atelier depuis le
    # 03.12.2026). Sans scénario, aucune étiquette à prêter : l'atelier reste sans relevé et le script sort en 1 (avant
    # l'atelier, « aucun client actif » sortait en 0 ; ce cas sert désormais à essayer le remède de l'atelier seul).
    etiquette = json.loads(sorties[0].read_text()).get("etiquette") if sorties else None

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            u = urlsplit(self.path)
            if u.path == "/":
                corps, code = b"ok", 200
            elif u.path == "/admin/releves":
                # 2 s après la requête : après l'heure de lancement du script (son en-tête Date plus une seconde), comme le
                # premier relevé d'un vrai conteneur après le « remplacer ».
                maintenant = int(time.time() * 1000)
                atelier = {"etat": {"image": {"revision": etiquette}}, "releve_le": maintenant + 2000} if etiquette else None
                corps = json.dumps({"clients": [{**c, "releve_le": maintenant + 2000} for c in liste], "suivant": None, "atelier": atelier}).encode()
                code = 200
            else:
                corps, code = b"inconnu", 404
            self.send_response(code)
            self.send_header("date", formatdate(usegmt=True))
            self.send_header("content-length", str(len(corps)))
            self.end_headers()
            self.wfile.write(corps)

    ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()


if __name__ == "__main__":
    servir(int(sys.argv[1]), [Path(p) for p in sys.argv[2:]])
