#!/usr/bin/env bash
# Range l'adresse de la base Neon de la console dans son objet (décision D9 de la phase 6 ;
# docs/base-cloudflare/phase-6.md), par la route d'administration du Worker megga-console. Rien ne s'affiche.
#   scripts/secrets_console.sh            sous DATABASE_URL : la console sur Neon (avant la migration)
#   scripts/secrets_console.sh --retour   sous DATABASE_URL_NEON : l'adresse gardée pour le retour arrière (un mot de passe
#                                         changé depuis la bascule)
# L'adresse se tape en masqué : l'adresse directe de Neon, jamais celle du regroupement (un hôte en « -pooler »), que la
# route refuse (la lecture seule de la migration n'y tient pas, R38). Le jeton d'administration de la console (ADMIN_TOKEN
# du Worker megga-console, pas celui de la porte) vient du trousseau :
#   security add-generic-password -a megga-console -s megga-console-admin -w
# CONSOLE_ADMIN_URL change l'adresse de la console (https://console.megga.ai par défaut).
set -euo pipefail
set +x # jamais de trace : elle afficherait les valeurs

nom=DATABASE_URL
case "${1-}" in
  "") ;;
  --retour) nom=DATABASE_URL_NEON ;;
  *) echo "usage : scripts/secrets_console.sh [--retour]" >&2; exit 2 ;;
esac
console="${CONSOLE_ADMIN_URL:-https://console.megga.ai}"
admin=$(security find-generic-password -a megga-console -s megga-console-admin -w)
read -r -s -p "Adresse directe de la base Neon de la console (postgresql://…) : " base
echo >&2
[ -n "$base" ] || { echo "aucune adresse : rien n'est rangé" >&2; exit 1; }
case "$base" in
  *-pooler.*) echo "adresse du regroupement de Neon (« -pooler ») : donner l'adresse directe" >&2; unset base admin; exit 1 ;;
esac
# Le corps JSON se fait par l'entrée standard : l'adresse ne passe jamais en argument d'une commande (lisible dans ps).
corps=$(python3 -c 'import json,sys;print(json.dumps({sys.argv[1]:sys.stdin.read().strip()}))' "$nom" <<<"$base")
curl -sS --fail-with-body -X PUT "$console/admin/console/secrets" \
  -K <(printf 'header = "authorization: Bearer %s"\n' "$admin") -H "content-type: application/json" --data-binary @- <<<"$corps"
echo
unset admin base corps
