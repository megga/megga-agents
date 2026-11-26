#!/usr/bin/env bash
# Démarre le clone en local (lot C2.5) : le faux fournisseur sur 8788, puis la porte, la passerelle et le relais sur 8787,
# chacun sur un état neuf. Arrêter : Ctrl-C (ou la fin du parcours Playwright).
#   demarrer.sh        le faux Claude et les faux modèles maison : le parcours de bout en bout de la console
#   demarrer.sh reel   la vraie Claude (ANTHROPIC_API_KEY, de l'environnement) et Workers AI à distance (wrangler connecté,
#                      ou CLOUDFLARE_API_TOKEN) : les entretiens simulés réels (entretiens/). La clé passe par
#                      e2e/reel/.dev.vars, que seule la passerelle lit, effacé à l'arrêt, jamais par la ligne de commande.
set -euo pipefail
cd "$(dirname "$0")/.."
ETAT=e2e/.etat
PASSERELLE=e2e/passerelle.jsonc
faux=""
# Posé avant toute écriture de la clé : quoi qu'il arrive ensuite, elle ne reste pas sur le disque.
trap '[ -n "$faux" ] && kill "$faux" 2>/dev/null; rm -f e2e/reel/.dev.vars' EXIT
rm -rf "$ETAT" e2e/reel/.dev.vars
if [ "${1-}" = reel ]; then
  [ -n "${ANTHROPIC_API_KEY-}" ] || { echo "ANTHROPIC_API_KEY manque dans l'environnement." >&2; exit 2; }
  PASSERELLE=e2e/reel/passerelle.jsonc
  (umask 077 && printf 'ANTHROPIC_API_KEY=%s\n' "$ANTHROPIC_API_KEY" > e2e/reel/.dev.vars)
fi
npx wrangler d1 migrations apply megga-clone-annuaire-e2e --local -c e2e/porte.jsonc --persist-to "$ETAT" >/dev/null
npx wrangler dev -c e2e/faux.jsonc --port 8788 --ip 127.0.0.1 --inspector-port 9330 --persist-to "$ETAT" --log-level warn &
faux=$!
# Le faux fournisseur prêt avant la porte (le code d'inscription, Google, les modèles passent par lui).
for _ in $(seq 1 60); do curl -s -o /dev/null http://127.0.0.1:8788/__journal && break; sleep 1; done
npx wrangler dev -c e2e/porte.jsonc -c "$PASSERELLE" -c e2e/relais.jsonc --port 8787 --ip 127.0.0.1 --inspector-port 9331 --persist-to "$ETAT" --log-level warn
