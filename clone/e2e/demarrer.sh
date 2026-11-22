#!/usr/bin/env bash
# Démarre le clone en local pour le parcours de bout en bout de la console (lot C2.5) : le faux fournisseur sur 8788, puis la
# porte, la passerelle et le relais sur 8787, chacun sur un état neuf. Arrêter : Ctrl-C (ou la fin du parcours Playwright).
set -euo pipefail
cd "$(dirname "$0")/.."
ETAT=e2e/.etat
rm -rf "$ETAT"
npx wrangler d1 migrations apply megga-clone-annuaire-e2e --local -c e2e/porte.jsonc --persist-to "$ETAT" >/dev/null
npx wrangler dev -c e2e/faux.jsonc --port 8788 --ip 127.0.0.1 --inspector-port 9330 --persist-to "$ETAT" --log-level warn &
faux=$!
trap 'kill $faux 2>/dev/null || true' EXIT
exec_porte() { npx wrangler dev -c e2e/porte.jsonc -c e2e/passerelle.jsonc -c e2e/relais.jsonc --port 8787 --ip 127.0.0.1 --inspector-port 9331 --persist-to "$ETAT" --log-level warn; }
exec_porte
