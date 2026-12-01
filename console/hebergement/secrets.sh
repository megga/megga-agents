#!/usr/bin/env bash
# Pose les secrets du Worker megga-console (docs/console-en-ligne.md). Aucune valeur ne s'affiche ni ne s'écrit sur le disque.
#  - BETTER_AUTH_SECRET : tiré au hasard (openssl rand -base64 32) et remis à wrangler par un tube. Si le Worker en a déjà
#    un, il est gardé : le remplacer déconnecte tout le monde. Pour le remplacer quand même : secrets.sh --nouveau-secret ;
#  - CONSOLE_BASE_URL (l'adresse de la base Neon d'avant la décision D9 : sur Neon, l'objet de la console lit d'abord celle
#    qu'on range en lui, scripts/secrets_console.sh ; jamais sous l'option B), ADMIN_TOKEN (le jeton d'administration de
#    la console, le sien, pas celui de la porte : les routes /admin/console/… et le jeton interne du conteneur) et
#    ATELIER_JETON (le jeton MEGGA de l'atelier) : repris de l'environnement s'ils y sont déjà, sinon demandés en saisie
#    masquée (ou lus sur l'entrée, une ligne chacun, dans cet ordre). Un champ vide passe son tour : le secret déjà posé reste.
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

demander CONSOLE_BASE_URL "l'adresse de la base Neon, sans regroupeur"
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
unset CONSOLE_BASE_URL ADMIN_TOKEN ATELIER_JETON GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET MICROSOFT_CLIENT_ID MICROSOFT_CLIENT_SECRET APPLE_CLIENT_ID APPLE_TEAM_ID APPLE_KEY_ID APPLE_PRIVATE_KEY APPLE_APP_ID existants
echo "Le conteneur les reçoit à son prochain démarrage (docs/console-en-ligne.md, « Les secrets »)."
