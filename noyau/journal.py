"""Ce que le journal du conteneur garde des lignes d'Agno.

Une ligne d'Agno mêle un texte écrit en dur et des valeurs. Le journal garde le texte, les valeurs de GARDEES (le nom de
l'outil, le modèle, les essais) et la classe de l'erreur ; toute autre valeur devient « … », et la trace n'y est pas. Pour
un outil en échec : « Could not run function chercher_bien: ValueError ».

Le texte en dur se lit dans le code d'Agno, à l'endroit de l'appel : une ligne qu'une version suivante ajoute suit la même
règle. La ligne est faite à la création de l'enregistrement (logging.setLogRecordFactory), avant tout logger et toute
sortie : elle vaut pour ceux qu'Agno refait ou remplace plus tard. Les autres loggers ne changent pas, et ce qu'un outil
rend au modèle ne passe pas par ici.
"""

from __future__ import annotations

import ast
import functools
import itertools
import linecache
import logging
import re
import sys
import traceback

CACHEE = "…"

# Les valeurs gardées, telles que le code d'Agno les écrit, et ce qu'on en lit : des noms donnés par le code et des
# nombres, jamais ce qui vient d'une personne ou du modèle.
GARDEES = {"self.get_call_str()": "self.function.name"}  # l'appel d'un outil : son nom, sans ses arguments
GARDEES.update((e, e) for e in (
    "self.function.name", "function_call.function.name", "func.__name__", "self.name", "function_name", "tool_name",
    "get_hook_name(hook)", "i + 1",
    "model.id", "fallback.id", "len(fallback_models)",
    "attempt + 1", "num_attempts", "self.retries + 1", "delay"))

# e, str(e), repr(e), derived.error : ce qui peut être une erreur.
_ERREUR = re.compile(r"(?:str|repr)\(([\w.]+)\)|([\w.]+)")
# Entre l'appel d'Agno et nous.
_PASSAGE = ("logging", "agno.utils.log", __name__)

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


def _nom(erreur: BaseException) -> str:
    """La classe d'une erreur, et le statut HTTP de celle d'un fournisseur de modèles (ModelProviderError d'Agno)."""
    statut = getattr(erreur, "status_code", None) if hasattr(erreur, "model_id") else None
    return f"{type(erreur).__name__} {statut}" if isinstance(statut, int) else type(erreur).__name__


def _valeur(expression: str, cadre) -> str:
    """Une valeur de GARDEES, la classe d'une erreur, ou « … ». N'évalue qu'une expression d'Agno : un nom, ou la liste."""
    lue = GARDEES.get(expression)
    if lue:
        return str(eval(lue, cadre.f_globals, cadre.f_locals))
    m = _ERREUR.fullmatch(expression)
    v = eval(m[1] or m[2], cadre.f_globals, cadre.f_locals) if m else None
    return _nom(v) if isinstance(v, BaseException) else CACHEE


def _lire(cadre, classe: str) -> str:
    while cadre.f_globals.get("__name__") in _PASSAGE:
        cadre = cadre.f_back
    code = cadre.f_code
    place = next(itertools.islice(code.co_positions(), cadre.f_lasti // 2, None))
    morceaux = _morceaux(code.co_filename, *place)
    texte = " ".join("".join(dur or _valeur(e, cadre) for dur, e in morceaux).split())
    if not any(c.isalpha() for dur, _ in morceaux for c in dur):  # rien en dur : l'endroit le dit
        texte = f"{'/'.join(code.co_filename.split('/')[-3:])}:{cadre.f_lineno} {texte}".strip()
    return texte if classe in texte else f"{texte} ({classe})"


def _ligne(exc_info) -> str:
    """La ligne gardée. Une panne ici n'arrête rien et ne laisse passer aucune valeur."""
    classe = ""
    try:
        erreur = (exc_info or sys.exc_info())[0]
        classe = erreur.__name__ if erreur else ""
        return _lire(sys._getframe(1), classe)
    except Exception:
        return f"ligne d'Agno non lue {classe}".strip()


def _d_agno(nom, fichier) -> bool:
    return str(nom).startswith("agno") or "/agno/" in str(fichier)


def _fabrique(name, level, fn, lno, msg, args, exc_info, func=None, sinfo=None, **kwargs):
    if _d_agno(name, fn):
        msg, args, exc_info, sinfo = _ligne(exc_info), (), None, None
    return _precedente(name, level, fn, lno, msg, args, exc_info, func, sinfo, **kwargs)


def _imprimer_trace(*args, **kwargs):
    """traceback.print_exc ; appelé par Agno, une ligne suivant la même règle à la place de la trace."""
    if _d_agno("", sys._getframe(1).f_code.co_filename):
        print(_ligne(None), file=sys.stderr)
    else:
        _print_exc(*args, **kwargs)


def poser() -> None:
    """Pose la règle sur le processus, une fois ; la fabrique déjà en place fait toujours l'enregistrement."""
    global _precedente
    if _precedente is None:
        _precedente = logging.getLogRecordFactory()
        logging.setLogRecordFactory(_fabrique)
        traceback.print_exc = _imprimer_trace
