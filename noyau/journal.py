"""Ce que le journal du conteneur garde d'une ligne.

D'une erreur, il garde la classe, le statut, la cause et l'endroit dans notre code (decrire), jamais le texte ni la trace.
Une ligne qui porte une erreur la montre ainsi ; une ligne qui n'en porte pas sort telle que son code l'écrit.

Une ligne d'Agno mêle un texte écrit en dur et des valeurs. Le journal garde le texte, les valeurs de GARDEES (le nom de
l'outil, le modèle, les essais) et la classe de l'erreur ; toute autre valeur devient « … » (un « %s » reste tel quel), et
la trace n'y est pas : seul l'endroit d'où vient l'erreur, un fichier et une ligne, tient lieu de texte quand l'appel n'en a
pas. Pour un outil en échec : « Could not run function chercher_bien: ValueError », puis « packs/…/biens.py:41 ValueError ».

Le texte en dur se lit dans le code d'Agno, à l'endroit de l'appel : une ligne qu'une version suivante ajoute suit la même
règle. La ligne est faite à la création de l'enregistrement (logging.setLogRecordFactory), avant tout logger et toute
sortie : elle vaut pour ceux qu'Agno refait ou remplace plus tard. Ce qu'un outil rend au modèle ne passe pas par ici.
"""

from __future__ import annotations

import ast
import contextlib
import errno
import functools
import inspect
import itertools
import linecache
import logging
import operator
import re
import socket
import ssl
import sys
import traceback
import warnings

CACHEE = "…"

# Les valeurs gardées, telles que le code d'Agno les écrit, et ce qu'on en lit : des noms donnés par le code et des
# nombres, jamais ce qui vient d'une personne ou du modèle.
GARDEES = {"self.get_call_str()": "self.function.name",  # l'appel d'un outil : son nom, sans ses arguments
           "self.name": "self.name if hasattr(self, 'entrypoint') else '…'"}  # celui d'un outil (Function) seulement
GARDEES.update((e, e) for e in (
    "self.function.name", "function_call.function.name", "func.__name__", "function_name", "tool_name",
    "get_hook_name(hook)", "i + 1",
    "model.id", "fallback.id", "len(fallback_models)",
    "attempt + 1", "num_attempts", "self.retries + 1", "delay", "e.status_code"))

# e, str(e), repr(e), derived.error : ce qui peut être une erreur.
_ERREUR = re.compile(r"(?:str|repr)\(([\w.]+)\)|([\w.]+)")
# Le code qui n'est pas le nôtre : Python, ses bibliothèques, et ce qui n'a pas de fichier (« <frozen … »).
_BIBLIOTHEQUE = re.compile(r"<|.*/lib/python3")
# Entre l'appel d'Agno et nous.
_PASSAGE = ("logging", "agno.utils.log", __name__)

# Une trace mise en texte par traceback.
_TRACE = "Traceback (most recent call last)"
# D'asyncio : le texte en dur, au début du message, et la fonction de la tâche qu'il montre ensuite.
_ASYNCIO = re.compile(r"Exception in callback|[^<\n]*")
_TACHE = re.compile(r"^(?:task|future): <[^\n]*? coro=<([\w.<>]+)\(\)", re.M)

_precedente = None
_print_exc = traceback.print_exc


def _decouper(n: ast.expr) -> list[tuple[str, str]]:
    """Le message d'un appel en morceaux : (texte en dur, "") ou ("", l'expression insérée)."""
    if isinstance(n, ast.JoinedStr):
        return [m for v in n.values for m in _decouper(v)]
    if isinstance(n, ast.BinOp) and isinstance(n.op, ast.Add):
        return _decouper(n.left) + _decouper(n.right)
    if isinstance(n, ast.Constant):
        return [(str(n.value), "")]
    return [("", ast.unparse(n.value if isinstance(n, ast.FormattedValue) else n))]


@functools.lru_cache(maxsize=512)
def _morceaux(fichier: str, debut: int, fin: int, colonne: int, colonne_fin: int) -> list[tuple[str, str]]:
    """Le message de l'appel écrit à cet endroit, découpé ; rien sans le source, ou sans message."""
    lignes = [ligne.encode() for ligne in linecache.getlines(fichier)[debut - 1:fin]]
    if not lignes:
        return []
    lignes[-1] = lignes[-1][:colonne_fin]
    lignes[0] = lignes[0][colonne:]
    message = ast.parse(b"".join(lignes), mode="eval").body.args[:1]
    return _decouper(message[0]) if message else []


def _statut(erreur: BaseException) -> str:
    """Le statut HTTP d'une erreur (0 : sans réponse), ou le nom que le système donne à la sienne (ENOSPC)."""
    for champ in ("statut", "status_code", "response.status_code"):
        with contextlib.suppress(Exception):  # une réponse absente se lit en levant
            statut = operator.attrgetter(champ)(erreur)
            if isinstance(statut, int) and not isinstance(statut, bool):
                return str(int(statut))
    if isinstance(erreur, OSError) and not isinstance(erreur, (socket.gaierror, socket.herror, ssl.SSLError)):  # leurs numéros à elles
        return errno.errorcode.get(erreur.errno, "")
    return ""


def _nom(erreur: BaseException) -> str:
    """La classe d'une erreur et son statut."""
    return f"{type(erreur).__name__} {_statut(erreur)}".rstrip()


def _valeur(expression: str, globales: dict, variables: dict) -> str:
    """Une valeur de GARDEES, la classe d'une erreur, ou « … ». N'évalue qu'une expression d'Agno : un nom, ou la liste."""
    lue = GARDEES.get(expression)
    if lue:
        return str(eval(lue, globales, variables))
    m = _ERREUR.fullmatch(expression)
    v = eval(m[1] or m[2], globales, variables) if m else None
    return _nom(v) if isinstance(v, BaseException) else CACHEE


def _court(fichier: str, ligne: int) -> str:
    return f"{'/'.join(str(fichier).split('/')[-3:])}:{ligne}"


def _endroit(trace, cadre) -> str:
    """Le fichier et la ligne d'où vient l'erreur, dans notre code quand elle y passe ; sans erreur, ceux de la ligne."""
    pas = [(c.f_code.co_filename, ligne) for c, ligne in traceback.walk_tb(trace)]
    notres = [p for p in pas if not _BIBLIOTHEQUE.match(p[0])]
    fichier, ligne = (notres or pas or [(cadre.f_code.co_filename, cadre.f_lineno)])[-1]
    return _court(fichier, ligne)


def decrire(erreur: BaseException) -> str:
    """Une erreur pour le journal : « Classe statut (Cause, contrainte, fichier:ligne) », sans les parties absentes. Ne lève pas."""
    try:
        cause = next((x for x in (getattr(erreur, "orig", None), erreur.__cause__) if isinstance(x, BaseException)), None)  # orig : la base
        contrainte = getattr(getattr(cause, "diag", None), "constraint_name", None)
        trace = erreur.__traceback__  # absente d'une erreur jamais levée
        detail = ", ".join(x for x in (_nom(cause) if cause else "", contrainte, _endroit(trace, None) if trace else "") if x)
        return f"{_nom(erreur)} ({detail})" if detail else _nom(erreur)
    except Exception:
        return type(erreur).__name__


def avec_statut(erreur, statut: int):
    """`erreur`, avec le statut HTTP de la réponse qui l'a causée : decrire l'y lit."""
    erreur.statut = statut
    return erreur


def _lire(cadre) -> str:
    while cadre.f_globals.get("__name__") in _PASSAGE:
        cadre = cadre.f_back
    classe, _, trace = sys.exc_info()
    if trace and trace.tb_frame is not cadre:  # celle qu'un appelant traite : la ligne n'en dit rien
        classe = trace = None
    code = cadre.f_code
    place = next(itertools.islice(code.co_positions(), cadre.f_lasti // 2, None))
    morceaux = _morceaux(code.co_filename, *place)
    variables = cadre.f_locals
    try:
        texte = " ".join("".join(dur or _valeur(e, cadre.f_globals, variables) for dur, e in morceaux).split())
    finally:
        # Lues, les variables d'une fonction restent copiées dans son cadre, l'erreur et sa trace avec : rien n'en est gardé.
        if code.co_flags & inspect.CO_OPTIMIZED and isinstance(variables, dict):
            variables.clear()
    if not any(c.isalpha() for dur, _ in morceaux for c in dur):  # rien en dur : l'endroit le dit
        texte = f"{_endroit(trace, cadre)} {texte}".strip()
    return texte if classe is None or classe.__name__ in texte else f"{texte} ({classe.__name__})"


def _ligne() -> str:
    """La ligne gardée. Une panne ici n'arrête rien et ne laisse passer aucune valeur."""
    classe = sys.exc_info()[0]
    try:
        return _lire(sys._getframe(1))
    except Exception:
        return f"ligne d'Agno non lue {classe.__name__ if classe else ''}".strip()


def _d_agno(nom, fichier) -> bool:
    return str(nom).startswith("agno") or "/agno/" in str(fichier)


def _propre(v):
    """Ce que reçoit une ligne, une erreur ou une trace mise en texte remplacée par la description de l'erreur."""
    if isinstance(v, BaseException):
        return decrire(v)
    if isinstance(v, str) and _TRACE in v:
        erreur = sys.exc_info()[1]
        return decrire(erreur) if erreur and type(erreur).__name__ in v else CACHEE
    if type(v) in (list, tuple):
        return type(v)(_propre(x) for x in v)
    return {k: _propre(x) for k, x in v.items()} if type(v) is dict else v


def _autre_ligne(nom, msg, args, exc_info) -> tuple:
    """Le message et les arguments d'une ligne qui ne vient pas d'Agno ; l'erreur d'exc_info à la fin, si rien d'autre ne la dit."""
    if nom == "asyncio" and isinstance(msg, str) and not args:  # un texte en dur, puis le contenu de la tâche, du rappel ou du transport
        tache = _TACHE.search(msg)
        msg = _ASYNCIO.match(msg)[0].rstrip() + (f" ({tache[1]})" if tache else "")
    msg, args = _propre(msg), _propre(args)
    erreur = exc_info[1] if exc_info else None
    if erreur is not None and (dit := decrire(erreur)) not in (msg, *args):
        msg = f"{str(msg).rstrip()} : {dit.replace('%', '%%') if args else dit}"
    return msg, args


def _fabrique(name, level, fn, lno, msg, args, exc_info, func=None, sinfo=None, **kwargs):
    if _d_agno(name, fn):
        msg, args = _ligne(), ()
    else:
        try:
            msg, args = _autre_ligne(name, msg, args, exc_info)
        except Exception:
            msg, args = f"ligne non lue ({_court(fn, lno)})", ()
    return _precedente(name, level, fn, lno, msg, args, None, func, None, **kwargs)


def _imprimer_trace(*args, **kwargs):
    """traceback.print_exc ; appelé par Agno, une ligne suivant la même règle à la place de la trace."""
    if _d_agno("", sys._getframe(1).f_code.co_filename):
        print(_ligne(), file=sys.stderr)
    else:
        _print_exc(*args, **kwargs)


def _avertissement(message, category, filename, lineno, line=None) -> str:
    """warnings.formatwarning : la catégorie et l'endroit."""
    return f"{category.__name__} ({_court(filename, lineno)})\n"


def poser() -> None:
    """Pose la règle sur le processus, une fois ; la fabrique déjà en place fait toujours l'enregistrement."""
    global _precedente
    if _precedente is None:
        _precedente = logging.getLogRecordFactory()
        logging.setLogRecordFactory(_fabrique)
        traceback.print_exc = _imprimer_trace
        warnings.formatwarning = _avertissement
        for nom in ("httpx", "httpx2"):  # sans la ligne de chaque requête
            logging.getLogger(nom).setLevel(logging.WARNING)
