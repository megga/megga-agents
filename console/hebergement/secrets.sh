#!/usr/bin/env bash
# Pose les secrets du Worker megga-console (docs/console-en-ligne.md). Aucune valeur ne s'affiche ni ne s'écrit sur le disque.
#  - BETTER_AUTH_SECRET : tiré au hasard (openssl rand -base64 32) et remis à wrangler par un tube. Si le Worker en a déjà
#    un, il est gardé : le remplacer déconnecte tout le monde. Pour le remplacer quand même : secrets.sh --nouveau-secret ;
#  - ADMIN_TOKEN (le jeton d'administration de la console, le sien, pas celui de la porte : les routes /admin/console/… et
#    le jeton interne du conteneur) et ATELIER_JETON (le jeton MEGGA de l'atelier) : repris de l'environnement s'ils y sont déjà, sinon demandés en saisie
#    masquée (ou lus sur l'entrée, une ligne chacun, dans cet ordre). Un champ vide passe son tour : le secret déjà posé reste.
# CONSOLE_BASE_URL, l'adresse de la base Neon, n'est plus demandée : Neon est retiré depuis le 14.12.2026, la console tourne
# sur sa base locale (option B). Un ancien secret CONSOLE_BASE_URL se supprime : npx wrangler secret delete CONSOLE_BASE_URL.
# Le Worker doit exister (un premier « npx wrangler deploy ») et wrangler être connecté au compte de MEGGA Inc.
set -euo pipefail
set +x # jamais de trace : elle afficherait les valeurs

nouveau=0
for a in "$@"; do
  case "$a" in
    --nouveau-secret) nouveau=1 ;;
    *) echo "usage : secrets.sh [--nouveau-secret]" >&2; exit 2 ;;
  esac
done

cd "$(dirname "$0")"

# Les noms des secrets déjà posés (wrangler ne rend jamais leurs valeurs).
if ! existants=$(npx wrangler secret list --format json </dev/null 2>/dev/null); then
  echo "Impossible de lire les secrets du Worker megga-console : déployez-le d'abord (npx wrangler deploy)," >&2
  echo "et vérifiez que wrangler est connecté au compte de MEGGA Inc. (npx wrangler whoami)." >&2
  exit 1
fi
deja_pose() { grep -Eq "\"name\": *\"$1\"" <<<"$existants"; }

# Une valeur remise à wrangler par l'entrée standard, jamais en argument (lisible un instant dans ps).
poser() { npx wrangler secret put "$1" >/dev/null; }

if deja_pose BETTER_AUTH_SECRET && [ "$nouveau" = 0 ]; then
  echo "→ BETTER_AUTH_SECRET déjà posé : gardé (--nouveau-secret pour le remplacer, ce qui déconnecte tout le monde)"
else
  openssl rand -base64 32 | tr -d '\n' | poser BETTER_AUTH_SECRET
  echo "→ BETTER_AUTH_SECRET tiré au hasard et posé"
fi

# Repris de l'environnement s'il y est (confirmé o/N sur un terminal), sinon demandé en masqué ; vide, il passe son tour.
demander() {
  local nom=$1 explication=$2 valeur origine=saisi reponse=
  valeur=${!nom-}
  if [ -n "$valeur" ]; then
    origine=environnement
    if [ -t 0 ]; then
      read -rp "$nom est dans l'environnement de ce terminal : le poser sur le Worker ? [o/N] " reponse || true
      case "$reponse" in o | O | oui | OUI) ;; *) valeur="" ;; esac
    fi
  else
    read -rsp "$nom ($explication, vide pour passer) : " valeur || true
    [ -t 0 ] && echo >&2
  fi
  if [ -z "$valeur" ]; then
    echo "→ $nom : rien posé, passé"
  else
    printf '%s' "$valeur" | poser "$nom"
    if [ "$origine" = environnement ]; then echo "→ $nom repris de l'environnement et posé"; else echo "→ $nom posé"; fi
  fi
  unset valeur
}

demander ADMIN_TOKEN "le jeton d'administration de la console, gardé dans le trousseau"
demander ATELIER_JETON "le jeton MEGGA de l'atelier"
# Google, Microsoft et Apple (connexion des clients) : chacun s'allume avec ses réglages. La clé d'Apple (.p8, plusieurs
# lignes) se donne par l'environnement : APPLE_PRIVATE_KEY="$(cat AuthKey_XXXXXXXXXX.p8)" ./secrets.sh
demander GOOGLE_CLIENT_ID "l'identifiant du client Google de la connexion"
demander GOOGLE_CLIENT_SECRET "le secret du client Google de la connexion"
demander MICROSOFT_CLIENT_ID "l'identifiant de l'application Microsoft de la connexion"
demander MICROSOFT_CLIENT_SECRET "le secret de l'application Microsoft de la connexion"
demander APPLE_CLIENT_ID "le Services ID d'Apple"
demander APPLE_TEAM_ID "le Team ID d'Apple"
demander APPLE_KEY_ID "le Key ID de la clé d'Apple"
demander APPLE_PRIVATE_KEY "la clé privée d'Apple, par l'environnement de préférence"
demander APPLE_APP_ID "l'App ID principal d'Apple"
# Le support en ligne des clones : d'abord « Avant de poser INTERCOM_CLE_IDENTITE » (docs/console-en-ligne.md).
demander INTERCOM_CLE_IDENTITE "la clé de vérification d'identité du Messenger d'Intercom, pour le support en ligne"
unset ADMIN_TOKEN ATELIER_JETON INTERCOM_CLE_IDENTITE GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET MICROSOFT_CLIENT_ID MICROSOFT_CLIENT_SECRET APPLE_CLIENT_ID APPLE_TEAM_ID APPLE_KEY_ID APPLE_PRIVATE_KEY APPLE_APP_ID existants
echo "Le conteneur les reçoit à son prochain démarrage (docs/console-en-ligne.md, « Les secrets »)."
