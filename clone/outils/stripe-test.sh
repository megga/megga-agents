#!/usr/bin/env bash
# La mise en route du paiement du clone en mode test de Stripe (docs/clone-agent/26-paiement.md, « La mise en route »).
# Deux saisies masquées, rien ne s'affiche ni ne s'écrit sur le disque :
#   1. la clé restreinte « Clone MEGGA » (rk_test_…), posée dans la porte (STRIPE_CLE) ;
#   2. la clé secrète de test (sk_test_…), qui ne sert qu'au catalogue (produits, prix, portail, point d'arrivée) et pose
#      STRIPE_SIGNATURE. Elle n'est gardée nulle part.
# À lancer depuis n'importe où : bash clone/outils/stripe-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."

lire() { local invite=$1 motif=$2 v; IFS= read -rs -p "$invite" v </dev/tty; echo >&2; [[ $v =~ $motif ]] || { echo "Ce n'est pas la bonne clé (attendu : ${motif#^}…)." >&2; exit 1; }; printf '%s' "$v"; }

[ -d node_modules ] || npm ci --silent

cle=$(lire "Clé restreinte « Clone MEGGA » (rk_test_…) : " '^rk_test_')
printf '%s' "$cle" | npx wrangler secret put STRIPE_CLE -c wrangler.jsonc >/dev/null
unset cle
echo "STRIPE_CLE posé dans la porte."

secrete=$(lire "Clé secrète de test (sk_test_…) : " '^sk_test_')
STRIPE_CLE_CATALOGUE=$secrete node outils/catalogue-stripe.mjs --poser-secret
unset secrete
echo "Fini."
