"""Les traces d'Agno : un tour, ses appels de modèle et d'outil, en spans sous un même trace_id, dans la base de l'agent.

Rien n'en sort de la base (telemetry=False reste : aucun envoi à Agno). Seule la structure est gardée : noms des spans,
durées, statuts, modèle, noms d'outils, nombres de jetons. Le contenu (messages, arguments et résultats d'outils) est coupé
deux fois : par les réglages d'OpenInference, posés avant l'instrumentation, puis par BaseMasquee, qui ne laisse passer
que les attributs de structure. La personne n'est pas gardée dans agno_traces (ni user_id ni session_id) : le run_id
y mène, par agno_runs, et l'effacement d'une personne emporte ses traces (noyau/effacement.py). Les traces de plus de
TRACES_JOURS jours (30 par défaut) sont purgées.
"""

from __future__ import annotations

import json
import logging
import os
import re
import time
from collections import OrderedDict
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, or_, select

from .garde import masquer_secrets

log = logging.getLogger(__name__)

JOURS = 30
DERNIERE_PURGE: float | None = None  # l'heure (time.time) de la dernière purge réussie

# Ce qu'OpenInference sait taire (openinference/instrumentation/config.py) : les entrées et sorties, les messages,
# leurs textes et images, les paramètres d'appel et la définition des outils.
CACHER = ("OPENINFERENCE_HIDE_INPUTS", "OPENINFERENCE_HIDE_OUTPUTS", "OPENINFERENCE_HIDE_INPUT_MESSAGES",
          "OPENINFERENCE_HIDE_OUTPUT_MESSAGES", "OPENINFERENCE_HIDE_INPUT_TEXT", "OPENINFERENCE_HIDE_OUTPUT_TEXT",
          "OPENINFERENCE_HIDE_INPUT_IMAGES", "OPENINFERENCE_HIDE_LLM_INVOCATION_PARAMETERS", "OPENINFERENCE_HIDE_LLM_TOOLS",
          "OPENINFERENCE_HIDE_PROMPTS", "OPENINFERENCE_HIDE_CHOICES", "OPENINFERENCE_HIDE_EMBEDDINGS_TEXT",
          "OPENINFERENCE_HIDE_RETRIEVAL_DOCUMENTS")

# Les seuls attributs gardés : la structure, jamais un contenu ni une personne.
_GARDES = re.compile(r"^(openinference\.span\.kind|llm\.model_name|llm\.provider|llm\.system|llm\.token_count\..+"
                     r"|tool\.name|agno\.agent\.id|agno\.team\.id|agno\.workflow\.id|agno\.run\.id|agno\.tools|graph\.node\.id)$")


def masquer(valeur):
    """Masque les secrets dans une valeur, à toute profondeur ; une chaîne qui est du JSON est décodée, masquée, réencodée."""
    if isinstance(valeur, str):
        if valeur[:1] in "{[":
            try:
                return json.dumps(masquer(json.loads(valeur)), ensure_ascii=False)
            except ValueError:
                pass
        return masquer_secrets(valeur)
    if isinstance(valeur, dict):
        return {k: masquer(v) for k, v in valeur.items()}
    if isinstance(valeur, (list, tuple)):
        return type(valeur)(masquer(v) for v in valeur)
    return valeur


def structure(attributs: dict) -> dict:
    """Les attributs de structure d'un span, masqués en filet ; tout le reste part."""
    return {k: masquer(v) for k, v in (attributs or {}).items() if _GARDES.match(k)}


try:
    from opentelemetry.sdk.trace import SpanProcessor as _Processeur
except ImportError:  # sans OpenTelemetry, pas de traces : la classe reste un simple objet
    _Processeur = object


class TriDesTraces(_Processeur):
    """Un processeur de spans qui note, au départ de chaque racine, les traces d'un tour d'une personne (un user_id).
    Les agents annexes (réécriture orale, fil, juge d'humeur, photos : noyau/app.py) tournent sans personne ni base :
    leurs traces ne seraient reliées à rien et échapperaient à l'effacement ; BaseMasquee les écarte. (suppress_tracing
    d'OpenInference 1.2.5 ne convient pas : sous lui, l'appel asynchrone du modèle rend une coroutine jamais attendue.)"""

    GARDE = 10_000  # les traces récentes retenues, pour une mémoire bornée

    def __init__(self):
        self.gardees: OrderedDict[str, None] = OrderedDict()

    def on_start(self, span, parent_context=None) -> None:
        if span.parent is None and (span.attributes or {}).get("user.id"):
            self.gardees[format(span.context.trace_id, "032x")] = None
            while len(self.gardees) > self.GARDE:
                self.gardees.popitem(last=False)



_TRI = TriDesTraces()


class BaseMasquee:
    """La base d'Agno vue par l'exportateur des traces. Une seule par processus (le fournisseur d'OpenTelemetry est
    global) : `cible` suit la base activée.

    Une trace s'écrit d'un seul coup, à l'arrivée de sa racine, ou pas du tout : les spans enfants exportés avant elle
    (un lot part toutes les 5 s, un tour peut durer plus) attendent en mémoire, bornée. À l'arrivée de la racine, la
    trace et tous ses spans sont écrits si la racine porte un run_id (OpenInference ne le pose qu'après un tour réussi) ;
    sinon (un tour coupé par le délai, en échec), rien. Une trace sortie du tri en cours de tour (débordement), ou dont
    l'attente déborde, n'écrit rien non plus : aucune trace partielle, aucun span orphelin, rien sans run_id."""

    EN_ATTENTE = 1_000  # traces dont on attend la racine
    PAR_TRACE = 5_000  # spans retenus par trace ; au-delà, la trace n'est pas écrite

    def __init__(self):
        self.cible = None
        self.attente: OrderedDict[str, list] = OrderedDict()
        self.trop: set[str] = set()

    def upsert_trace(self, trace):
        return None  # la trace est écrite avec ses spans, à l'arrivée de la racine (create_spans)

    def create_spans(self, spans):
        from agno.tracing.schemas import create_trace_from_spans

        for tid in {s.trace_id for s in spans}:
            if tid not in _TRI.gardees:  # un agent annexe, ou sorti du tri en cours de tour
                self.attente.pop(tid, None)
                continue
            retenus = self.attente.pop(tid, [])
            retenus += [s for s in spans if s.trace_id == tid]
            racine = next((s for s in retenus if not s.parent_span_id), None)
            if racine is None:
                if len(retenus) <= self.PAR_TRACE and tid not in self.trop:
                    self.attente[tid] = retenus
                    while len(self.attente) > self.EN_ATTENTE:
                        self.attente.popitem(last=False)
                else:
                    self.trop.add(tid)  # trop long : la trace ne sera pas écrite
                continue
            if tid in self.trop or not (racine.attributes or {}).get("agno.run.id"):
                self.trop.discard(tid)
                continue
            self.ecrire(create_trace_from_spans(retenus), retenus)
        return None

    def ecrire(self, trace, spans) -> None:
        for s in spans:
            s.name = nom_generique(s)
            # Le texte d'une erreur (celui d'une exception d'outil, d'une validation) porte ce qu'on a écrit : il part ;
            # status_code et le statut de la trace gardent l'échec.
            s.status_message = None
            s.attributes = structure(s.attributes)
        trace.name = next(s.name for s in spans if not s.parent_span_id)
        # La personne ne reste pas : le run_id mène à agno_runs, qui la porte et qu'efface l'effacement.
        trace.user_id = None
        trace.session_id = None
        self.cible.upsert_trace(trace)
        self.cible.create_spans(spans)

    def __getattr__(self, nom):
        return getattr(self.cible, nom)


def nom_generique(span) -> str:
    """Le nom d'un span sans celui que le client donne à son agent : « Alix.arun » devient « agent.arun ». Les noms de
    fonctions d'outils et de classes de modèles restent (ils viennent du code et de la configuration)."""
    genre = (span.attributes or {}).get("openinference.span.kind")
    if genre in ("AGENT", "CHAIN"):
        return f"{'equipe' if 'agno.team.id' in (span.attributes or {}) else 'agent'}.{span.name.rsplit('.', 1)[-1]}"
    return masquer_secrets(span.name)


_MASQUEE = BaseMasquee()


def _adresse(db) -> str:
    moteur = getattr(db, "db_engine", None)
    return str(moteur.url) if moteur is not None else repr(db)


def activer(db) -> bool:
    """Branche les traces sur `db`. Faux si OpenTelemetry manque : l'agent sert quand même, sans traces. Une seule base
    par processus (le fournisseur d'OpenTelemetry est global) : une autre base lève une erreur, sauf après
    remettre_a_zero (les essais)."""
    try:
        from agno.tracing import setup_tracing
    except ImportError:
        return False
    # Avant l'instrumentation : OpenInference lit ses réglages en se branchant.
    for nom in CACHER:
        os.environ[nom] = "true"
    if _MASQUEE.cible is not None and _adresse(_MASQUEE.cible) != _adresse(db):
        raise RuntimeError("traces : une autre base est déjà active dans ce processus")
    _MASQUEE.cible = db
    try:
        # En lot, sur un fil à part : l'écriture des spans ne bloque pas la boucle des tours.
        setup_tracing(db=_MASQUEE, batch_processing=True)
    except ImportError:
        log.warning("traces : OpenTelemetry absent, le noyau tourne sans traces")
        return False
    from opentelemetry import trace

    fournisseur = trace.get_tracer_provider()
    processeurs = getattr(getattr(fournisseur, "_active_span_processor", None), "_span_processors", ())
    if _TRI not in processeurs and hasattr(fournisseur, "add_span_processor"):
        fournisseur.add_span_processor(_TRI)
    return True


def remettre_a_zero() -> None:
    """Pour les essais : les spans en attente sont écrits, puis plus aucune base n'est active ; la suivante peut l'être."""
    vider()
    _MASQUEE.cible = None
    _MASQUEE.attente.clear()
    _MASQUEE.trop.clear()
    _TRI.gardees.clear()


def actives() -> bool:
    try:
        from agno.tracing.setup import is_agno_tracing_active
    except ImportError:
        return False
    return is_agno_tracing_active()


def vider() -> None:
    """Écrit tout de suite les spans en attente (essais, arrêt)."""
    try:
        from opentelemetry import trace
    except ImportError:
        return
    fournisseur = trace.get_tracer_provider()
    if hasattr(fournisseur, "force_flush"):
        fournisseur.force_flush()


def jours(valeur) -> int:
    """TRACES_JOURS : un entier de 1 à 365, sinon 30 (avec un avertissement)."""
    if valeur in (None, ""):
        return JOURS
    try:
        n = int(valeur)
    except (TypeError, ValueError):
        n = 0
    if not 1 <= n <= 365:
        log.warning("traces : TRACES_JOURS invalide, %d jours retenus", JOURS)
        return JOURS
    return n


def tables_presentes(db, nom: str = "trace_table_name") -> bool:
    """La table des traces (ou celle que `nom` désigne) existe-t-elle : des traces d'avant TRACES=non, encore à purger ?"""
    from sqlalchemy import inspect

    try:
        return inspect(db.db_engine).has_table(getattr(db, nom), schema=getattr(db, "db_schema", None))
    except Exception:
        return False


def purger(db, jours: int = JOURS) -> int:
    """Efface les traces de plus de `jours` jours et tous leurs spans (même récents) ; rend le nombre de traces effacées."""
    global DERNIERE_PURGE
    limite = (datetime.now(timezone.utc) - timedelta(days=jours)).isoformat()
    # TRACES=non sur une base neuve : rien à purger, aucune table créée (lire celle des spans crée celle des traces).
    if not (tables_presentes(db) and tables_presentes(db, "span_table_name")):
        DERNIERE_PURGE = time.time()
        return 0
    traces = db._get_table(table_type="traces", create_table_if_not_found=False)
    spans = db._get_table(table_type="spans", create_table_if_not_found=False)
    vieilles = select(traces.c.trace_id).where(traces.c.created_at < limite)
    with db.Session() as s, s.begin():
        # Les spans des vieilles traces, même récents ; ceux qui sont vieux eux-mêmes ; ceux qu'aucune trace ne porte.
        s.execute(delete(spans).where(or_(spans.c.trace_id.in_(vieilles), spans.c.created_at < limite,
                                          spans.c.trace_id.not_in(select(traces.c.trace_id)))))
        n = s.execute(delete(traces).where(traces.c.created_at < limite)).rowcount or 0
    DERNIERE_PURGE = time.time()
    return n
