#!/usr/bin/env bash
# La boucle du plan de Thomas : une session de Claude par tâche, jusqu'à « PLAN TERMINÉ ».
# Chaque session part d'une fenêtre de contexte neuve et reprend à partir du fichier d'état.
#
#   MODE=bypassPermissions SECURITE=~/megga-securite docs/plan-thomas/boucle.sh
#
# MODE      obligatoire : le mode de permission des sessions (voir LISEZ-MOI.md). Rien n'est choisi d'office.
# SECURITE  le dossier de megga-securite, ajouté aux sessions (blocs S).
# ETAT      le fichier d'état (défaut : ~/.megga-plan-thomas/ETAT.md), hors du dépôt.
# MODELE    facultatif : le modèle des sessions.
# Arrêt : créer le fichier « ARRET » à côté du fichier d'état, ou Ctrl-C.
set -u

DEPOT="$(cd "$(dirname "$0")/../.." && pwd)"
ETAT="${ETAT:-$HOME/.megga-plan-thomas/ETAT.md}"
DOSSIER="$(dirname "$ETAT")"
JOURNAL="$DOSSIER/journal"
MAX="${MAX:-80}"

if [ -z "${MODE:-}" ]; then
  echo "MODE manque. Lis docs/plan-thomas/LISEZ-MOI.md et choisis le mode de permission." >&2
  exit 2
fi
command -v claude >/dev/null || { echo "La commande claude est introuvable." >&2; exit 2; }

mkdir -p "$JOURNAL"
[ -f "$ETAT" ] || cp "$DEPOT/docs/plan-thomas/ETAT.modele.md" "$ETAT"

courtes=0
for n in $(seq 1 "$MAX"); do
  [ -f "$DOSSIER/ARRET" ] && { echo "Arrêt demandé."; exit 0; }
  head -1 "$ETAT" | grep -q "PLAN TERMINÉ" && { echo "Plan terminé."; exit 0; }

  git -C "$DEPOT" fetch -q origin main || true
  consigne="$(git -C "$DEPOT" show origin/main:docs/plan-thomas/CONSIGNE.md 2>/dev/null || cat "$DEPOT/docs/plan-thomas/CONSIGNE.md")"
  args=(-p "$consigne

Fichier d'état : $ETAT" --permission-mode "$MODE" --add-dir "$DOSSIER")
  [ -n "${SECURITE:-}" ] && args+=(--add-dir "$SECURITE")
  [ -n "${MODELE:-}" ] && args+=(--model "$MODELE")

  sortie="$JOURNAL/session-$(date +%Y%m%d-%H%M%S).log"
  echo "Session $n, journal : $sortie"
  debut=$(date +%s)
  (cd "$DEPOT" && claude "${args[@]}") >"$sortie" 2>&1
  code=$?
  duree=$(( $(date +%s) - debut ))

  # Une session qui échoue ou qui rend la main en moins de deux minutes n'a rien fait : le crédit est sans doute
  # épuisé. On attend, de plus en plus longtemps, et on reprend seul au renouvellement.
  if [ "$code" -ne 0 ] || [ "$duree" -lt 120 ]; then
    courtes=$((courtes + 1))
    attente=$(( courtes < 6 ? courtes * 600 : 3600 ))
    echo "Session courte (code $code, ${duree}s). Nouvel essai dans $((attente / 60)) min."
    sleep "$attente"
  else
    courtes=0
    sleep 30
  fi
done
echo "Borne de $MAX sessions atteinte. Relancer la boucle pour continuer."
