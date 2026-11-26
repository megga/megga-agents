#!/usr/bin/env bash
# Pose les secrets du clone (docs/clone-agent/15-deploiement.md). Aucune valeur ne s'affiche ni ne s'écrit sur le disque.
#  - La porte (megga-clone) : CLE_SESSION, CLE_ANNUAIRE, CLE_ZONE_EUROPE, CLE_ADMIN et CLE_CONSOLE, tirées au hasard
#    (32 octets) quand elles manquent, gardées sinon. CLE_ANNUAIRE et CLE_ZONE_EUROPE ne sont jamais remplacées : les
#    changer rendrait illisibles l'annuaire et les données chiffrées des titulaires.
#  - La console (megga-console) reçoit, par le même tube et au même moment, les deux clés qu'elle partage avec la porte :
#    CLONE_JETON (= CLE_CONSOLE) et CLONE_ADMIN_JETON (= CLE_ADMIN). wrangler ne rend jamais une valeur : la paire ne se
#    pose qu'ensemble. --nouvelles-cles-console la remplace des deux côtés (après une fuite, par exemple).
#  - Le relais (megga-clone-relais) : MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET (lot C4.5), COMPOSIO_API_KEY (lot C4.6c)
#  - La passerelle (megga-clone-passerelle) : ANTHROPIC_API_KEY, reprise de l'environnement (confirmée o/N sur un terminal)
#    ou demandée en saisie masquée ; vide, elle passe son tour. Workers AI passe par la liaison AI, sans jeton.
#  - Le relais (megga-clone-relais, lot C2.2) : GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET, le client OAuth de MEGGA chez
#    Google, demandés en saisie masquée ; vides, ils passent leur tour.
#  - La porte : STRIPE_SIGNATURE, le secret du point d'arrivée des événements de Stripe (docs/clone-agent/22), saisi en
#    masqué ; vide, il passe son tour (sans lui, /stripe n'existe pas).
# --beta : les mêmes secrets pour la beta (docs/clone-agent/22) : megga-clone-beta, sa passerelle, son relais (--env beta)
# et la console beta (megga-console-beta). Des clés à elle, jamais celles de la production ; Stripe en mode test.
# --sans-console : tout sauf la paire de la console (CLE_CONSOLE et CLE_ADMIN), quand la console n'est pas encore déployée. La
# paire se pose plus tard, des deux côtés ensemble, en relançant le script sans cette option.
# Les Workers doivent exister (un premier déploiement) et wrangler être connecté au compte de MEGGA Inc.
set -euo pipefail
set +x # jamais de trace : elle afficherait les valeurs

nouvelles=0
beta=0
sans_console=0
for a in "$@"; do
  case "$a" in
    --nouvelles-cles-console) nouvelles=1 ;;
    --beta) beta=1 ;;
    --sans-console) sans_console=1 ;;
    *) echo "usage : secrets.sh [--beta] [--sans-console] [--nouvelles-cles-console]" >&2; exit 2 ;;
  esac
done

cd "$(dirname "$0")"
# La production est l'environnement du haut des fichiers de wrangler (--env ""), la beta leur environnement « beta ».
if [ "$beta" = 1 ]; then CIBLE=(--env beta); CONSOLE=(--name megga-console-beta); echo "→ la beta"
else CIBLE=(--env ""); CONSOLE=(--name megga-console); fi
PORTE=(-c wrangler.jsonc "${CIBLE[@]}")
PASSERELLE=(-c passerelle/wrangler.jsonc "${CIBLE[@]}")

# Les noms des secrets déjà posés sur un Worker (jamais leurs valeurs).
lister() {
  local l
  if ! l=$(npx wrangler secret list --format json "$@" </dev/null 2>/dev/null); then
    echo "Impossible de lire les secrets ($*) : déployez d'abord le Worker, et vérifiez npx wrangler whoami." >&2
    exit 1
  fi
  printf '%s' "$l"
}
RELAIS=(-c relais/wrangler.jsonc "${CIBLE[@]}")
porte=$(lister "${PORTE[@]}")
passerelle=$(lister "${PASSERELLE[@]}")
if [ "$sans_console" = 1 ]; then
  [ "$nouvelles" = 1 ] && { echo "--sans-console et --nouvelles-cles-console ne vont pas ensemble." >&2; exit 2; }
  console=""
else
  console=$(lister "${CONSOLE[@]}")
fi
relais=$(lister "${RELAIS[@]}")
pose() { grep -Eq "\"name\": *\"$2\"" <<<"$1"; }

# Une valeur remise à wrangler par l'entrée standard, jamais en argument (lisible un instant dans ps).
poser() { local nom=$1; shift; npx wrangler secret put "$nom" "$@" >/dev/null; }
hasard() { openssl rand -base64 32 | tr -d '\n'; }
hasard_url() { openssl rand -base64 32 | tr -d '\n=' | tr '+/' '-_'; }

for nom in CLE_SESSION CLE_ANNUAIRE; do
  if pose "$porte" "$nom"; then echo "→ $nom déjà posé : gardé"
  else hasard | poser "$nom" "${PORTE[@]}"; echo "→ $nom tiré au hasard et posé"; fi
done
if pose "$porte" CLE_ZONE_EUROPE; then echo "→ CLE_ZONE_EUROPE déjà posé : gardé"
else hasard_url | poser CLE_ZONE_EUROPE "${PORTE[@]}"; echo "→ CLE_ZONE_EUROPE tiré au hasard et posé"; fi

# La paire de la console : tirée et posée des deux côtés ensemble, ou gardée si elle est entière.
paire() {
  local porte_nom=$1 console_nom=$2 valeur
  if [ "$nouvelles" = 0 ] && pose "$porte" "$porte_nom" && pose "$console" "$console_nom"; then
    echo "→ $porte_nom et $console_nom déjà posés : gardés"
    return
  fi
  valeur=$(hasard)
  printf '%s' "$valeur" | poser "$porte_nom" "${PORTE[@]}"
  # La porte a la nouvelle clé : si la console ne la reçoit pas, la paire est désaccordée (401 partout) et une relance
  # simple la croirait entière. On le dit, et on arrête.
  if ! printf '%s' "$valeur" | poser "$console_nom" "${CONSOLE[@]}"; then
    unset valeur
    echo "$porte_nom est posé sur la porte, mais $console_nom n'a pas pu l'être sur la console : relancez secrets.sh --nouvelles-cles-console." >&2
    exit 1
  fi
  unset valeur
  echo "→ $porte_nom (porte) et $console_nom (console) tirés ensemble et posés"
}
if [ "$sans_console" = 1 ]; then
  echo "→ CLE_CONSOLE et CLE_ADMIN : pas posées (--sans-console). Une fois la console déployée, relancez sans cette option."
else
  paire CLE_CONSOLE CLONE_JETON
  paire CLE_ADMIN CLONE_ADMIN_JETON
fi

# La clé de Claude : de l'environnement ou saisie masquée ; vide, elle passe son tour.
valeur=${ANTHROPIC_API_KEY-}
origine=saisie
if [ -n "$valeur" ]; then
  origine=environnement
  if [ -t 0 ]; then
    read -rp "ANTHROPIC_API_KEY est dans l'environnement de ce terminal : la poser sur la passerelle ? [o/N] " reponse || true
    case "${reponse-}" in o | O | oui | OUI) ;; *) valeur="" ;; esac
  fi
elif pose "$passerelle" ANTHROPIC_API_KEY; then
  read -rsp "ANTHROPIC_API_KEY (déjà posée : vide pour la garder) : " valeur || true
  [ -t 0 ] && echo >&2
else
  read -rsp "ANTHROPIC_API_KEY (la clé de Claude pour la passerelle, vide pour passer) : " valeur || true
  [ -t 0 ] && echo >&2
fi
if [ -z "$valeur" ]; then
  echo "→ ANTHROPIC_API_KEY : rien posé, passé"
else
  printf '%s' "$valeur" | poser ANTHROPIC_API_KEY "${PASSERELLE[@]}"
  if [ "$origine" = environnement ]; then echo "→ ANTHROPIC_API_KEY repris de l'environnement et posé"; else echo "→ ANTHROPIC_API_KEY posé"; fi
fi
unset valeur ANTHROPIC_API_KEY

# Le client OAuth de MEGGA chez Google, pour le relais : saisi, jamais tiré au hasard ; vide, il passe son tour.
for nom in GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET; do
  if pose "$relais" "$nom"; then invite="$nom (déjà posé : vide pour le garder) : "
  else invite="$nom (le client OAuth de MEGGA chez Google, vide pour passer) : "; fi
  valeur=""
  read -rsp "$invite" valeur || true
  [ -t 0 ] && echo >&2
  if [ -z "$valeur" ]; then echo "→ $nom : rien posé, passé"
  else printf '%s' "$valeur" | poser "$nom" "${RELAIS[@]}"; echo "→ $nom posé"; fi
done

# L'application de MEGGA chez Microsoft (Entra, lot C4.5), pour le relais : saisie, jamais tirée au hasard ; vide, elle passe son tour.
for nom in MICROSOFT_CLIENT_ID MICROSOFT_CLIENT_SECRET; do
  if pose "$relais" "$nom"; then invite="$nom (déjà posé : vide pour le garder) : "
  else invite="$nom (l'application de MEGGA chez Microsoft, vide pour passer) : "; fi
  valeur=""
  read -rsp "$invite" valeur || true
  [ -t 0 ] && echo >&2
  if [ -z "$valeur" ]; then echo "→ $nom : rien posé, passé"
  else printf '%s' "$valeur" | poser "$nom" "${RELAIS[@]}"; echo "→ $nom posé"; fi
done

# La clé du projet Composio de MEGGA (lot C4.6c), pour le relais : saisie, jamais tirée au hasard ; vide, elle passe son tour
# (sans elle, Composio reste fermé).
nom=COMPOSIO_API_KEY
if pose "$relais" "$nom"; then invite="$nom (déjà posée : vide pour la garder) : "
else invite="$nom (la clé du projet Composio de MEGGA, vide pour passer) : "; fi
valeur=""
read -rsp "$invite" valeur || true
[ -t 0 ] && echo >&2
if [ -z "$valeur" ]; then echo "→ $nom : rien posé, passé"
else printf '%s' "$valeur" | poser "$nom" "${RELAIS[@]}"; echo "→ $nom posé"; fi

# Le secret du point d'arrivée des événements de Stripe, pour la porte : saisi, jamais tiré au hasard ; vide, il passe son
# tour. Stripe le montre une fois créé le point d'arrivée (https://clone.megga.ai/stripe, ou clone-beta.megga.ai en mode test).
nom=STRIPE_SIGNATURE
if pose "$porte" "$nom"; then invite="$nom (déjà posé : vide pour le garder) : "
else invite="$nom (le secret du point d'arrivée de Stripe, vide pour passer) : "; fi
valeur=""
read -rsp "$invite" valeur || true
[ -t 0 ] && echo >&2
if [ -z "$valeur" ]; then echo "→ $nom : rien posé, passé"
else printf '%s' "$valeur" | poser "$nom" "${PORTE[@]}"; echo "→ $nom posé"; fi
unset valeur porte passerelle console relais
