"""Les instructions SQL des tours d'un client et leur plan sous SQLite (plan de la base chez Cloudflare, 5.8).

Des tours joués de bout en bout par l'application (le webhook de WhatsApp, Agno, nos tables), avec un faux modèle (aucun
appel à Claude) ; chaque instruction relevée est passée à EXPLAIN QUERY PLAN avec ses paramètres. Employé par
tests/test_plans.py, et seul pour le compte rendu :

    PYTHONPATH=tests .venv/bin/python tests/plans_du_tour.py [base.db]
"""

from __future__ import annotations

import json
import re
import sys
import time

import httpx2
from fastapi.testclient import TestClient
from sqlalchemy import event

from noyau import agent as agents
from noyau import app as application
from noyau import stockage
from noyau import config as configuration
from test_app import SECRET, FauxExpediteur, attendre, signe

REPONSE = {"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-sonnet-5-5", "stop_reason": "end_turn",
           "content": [{"type": "text", "text": "Bonjour, je regarde cela."}], "usage": {"input_tokens": 10, "output_tokens": 5}}
PERSONNES = ("41790000000", "41790000001")


def _corps(texte: str, ident: str, numero: str, numero_id: str) -> bytes:
    return json.dumps({
        "object": "whatsapp_business_account",
        "entry": [{"changes": [{"field": "messages", "value": {
            "metadata": {"phone_number_id": numero_id},
            "messages": [{"from": numero, "id": ident, "type": "text", "timestamp": str(int(time.time())), "text": {"body": texte}}],
        }}]}],
    }).encode()


# Le client d'exemple réglé comme Four Seasons Properties pour ce qui touche la base à chaque tour : le fil relu, un long
# historique qui repart après 12 heures, la mémoire par les outils (sans son pack immobilier, qui demande son site).
COMME_FSP = {"fil": True, "historique": {"tours": 40, "inactivite": 12}, "memoire": {"outils": True}}


def jouer(url: str, tours: int = 3, monkeypatch=None, fichier: str = "clients/exemple.yaml", reglages: dict | None = None
          ) -> list[tuple[str, tuple]]:
    """Joue `tours` tours pour deux personnes avec la configuration `fichier` (changée par `reglages`), puis un passage des
    rappels ; rend les instructions SQL des tours (après le démarrage), dans l'ordre, avec leurs paramètres."""
    vrai = agents.modele

    def modele(*a, **k):
        m = vrai(*a, **k)
        m.http_client = httpx2.AsyncClient(transport=httpx2.MockTransport(lambda r: httpx2.Response(200, json=REPONSE)))
        return m

    # La fabrique des modèles, partout où elle est nommée : aucun appel ne sort de ce poste.
    for module in (application, agents):
        if monkeypatch is not None:
            monkeypatch.setattr(module, "modele", modele)
        else:
            setattr(module, "modele", modele)
    conf = configuration.lire(fichier)
    if reglages:
        conf = type(conf).model_validate({**conf.model_dump(), **reglages})
    env = {"CLIENT_CONFIG": json.dumps(conf.model_dump()), "META_APP_SECRET": SECRET, "DATABASE_URL": url, "ANTHROPIC_API_KEY": "cle-d-essai",
           "INTERNE_TOKEN": "jeton"}
    exp = FauxExpediteur()
    app = application.creer(env, expediteur=exp, attente=0.01, seuil_regard=30)
    vues: list[tuple[str, tuple]] = []
    e = stockage.moteur(url)

    def relever(conn, curseur, instruction, parametres, contexte, plusieurs):
        if not plusieurs:
            vues.append((instruction, tuple(parametres) if isinstance(parametres, (list, tuple)) else parametres))

    with TestClient(app) as t:
        stockage.Rappels(url).ajouter("+" + PERSONNES[0], time.time() + 3600, "appeler M. Martin")
        event.listen(e, "before_cursor_execute", relever)
        try:
            for i in range(tours):
                for p in PERSONNES:
                    c = _corps(f"Message {i} de {p}", f"wamid.{p}.{i}", p, conf.whatsapp.numero_id)
                    assert t.post("/whatsapp", content=c, headers=signe(c)).status_code == 200
                    t.portal.call(attendre(app))
            stockage.Rappels(url).ajouter("+" + PERSONNES[1], time.time() - 1, "rappeler l'agence")
            assert t.post("/interne/rappels", headers={"x-megga-interne": "jeton"}).status_code == 200
        finally:
            event.remove(e, "before_cursor_execute", relever)
    assert len([x for _, x in exp.envois if "je regarde" in x]) >= tours * len(PERSONNES)
    return vues


LECTURES = re.compile(r"^\s*(SELECT|UPDATE|DELETE|INSERT|WITH)\b", re.I)


def plans(url: str, vues: list[tuple[str, tuple]]) -> list[dict]:
    """Chaque instruction distincte (avec un exemple de paramètres) et les lignes de son plan."""
    distinctes: dict[str, tuple] = {}
    for instruction, parametres in vues:
        if LECTURES.match(instruction) and instruction not in distinctes:
            distinctes[instruction] = parametres
    sortie = []
    brute = stockage.moteur(url).raw_connection()
    try:
        for instruction, parametres in distinctes.items():
            lignes = brute.driver_connection.execute("EXPLAIN QUERY PLAN " + instruction, parametres or ()).fetchall()
            sortie.append({"sql": " ".join(instruction.split()), "plan": [l[3] for l in lignes]})
    finally:
        brute.close()
    return sortie


# Un parcours entier d'une table : « SCAN <table> » sans index. Un index parcouru en entier (« SCAN t USING INDEX ») l'est
# aussi : seules les recherches (SEARCH) bornent ce qu'une instruction lit.
PARCOURS = re.compile(r"^SCAN (\w+)")


def parcours(p: dict) -> list[str]:
    return [l for l in p["plan"] if PARCOURS.match(l) and "CONSTANT ROW" not in l]


if __name__ == "__main__":
    import tempfile
    from pathlib import Path

    chemin = sys.argv[1] if len(sys.argv) > 1 else str(Path(tempfile.mkdtemp()) / "plans.db")
    u = f"sqlite:///{chemin}"
    resultat = plans(u, jouer(u, reglages=COMME_FSP))
    print(json.dumps({"instructions": len(resultat), "parcours": [{"sql": p["sql"][:200], "plan": p["plan"]} for p in resultat if parcours(p)],
                      "toutes": resultat}, ensure_ascii=False, indent=1))
