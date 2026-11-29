"""L'état de la base locale sous Litestream, pour /sante (option B ; plan de la base chez Cloudflare,
docs/base-cloudflare/README.md, section 5.5) : sa taille, l'heure du dernier commit et l'écart de recopie.

Sans rien de privé : des tailles, des heures, des TXID. Litestream répond par sa socket de contrôle (HTTP sur une
socket Unix, MEGGA_LITESTREAM_SOCKET, posée par l'amorce).
"""

from __future__ import annotations

import datetime as dt
import http.client
import json
import os
import shutil
import socket


class _ConnexionUnix(http.client.HTTPConnection):
    def __init__(self, chemin: str, delai: float):
        super().__init__("litestream", timeout=delai)
        self.chemin = chemin

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.chemin)


def litestream(socket_chemin: str, methode: str, route: str, corps: dict | None = None, delai: float = 3.0) -> dict:
    c = _ConnexionUnix(socket_chemin, delai)
    try:
        c.request(methode, route, body=json.dumps(corps) if corps is not None else None, headers={"content-type": "application/json"})
        r = c.getresponse()
        d = json.loads(r.read() or b"{}")
        if r.status >= 400:
            raise RuntimeError(f"litestream {r.status}")
        return d
    finally:
        c.close()


def etat(url: str, socket_chemin: str | None) -> dict:
    """La taille de la base (fichier et WAL), l'heure du dernier commit, et les TXID local et recopié."""
    chemin = url[len("sqlite:///"):]
    tailles, heures = 0, []
    for f in (chemin, chemin + "-wal"):
        try:
            s = os.stat(f)
        except FileNotFoundError:
            continue
        tailles += s.st_size
        heures.append(s.st_mtime)
    # La place libre du disque du conteneur (éphémère : 4 Go en « basic ») : la base ne doit jamais le remplir.
    d: dict = {"octets": tailles, "disque_libre_octets": shutil.disk_usage(os.path.dirname(chemin) or ".").free}
    if heures:
        d["dernier_commit"] = dt.datetime.fromtimestamp(max(heures), dt.timezone.utc).isoformat(timespec="seconds")
    if socket_chemin:
        # Une recopie demandée sans attendre : Litestream rend son TXID local et le dernier recopié.
        r = litestream(socket_chemin, "POST", "/sync", {"path": chemin, "wait": False, "timeout": 2})
        d["txid"] = int(r.get("txid") or 0)
        d["txid_recopie"] = int(r.get("replicated_txid") or 0)
        d["ecart_txid"] = max(0, d["txid"] - d["txid_recopie"])
    return d
