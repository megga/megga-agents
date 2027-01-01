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
#    ou demandée en saisie masquée ; vide, elle passe son tour. GOOGLE_API_KEY, demandée en saisie masquée à la fin.
#    Workers AI passe par la liaison AI, sans jeton.
#  - Le relais (megga-clone-relais, lot C2.2) : GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET, le client OAuth de MEGGA chez
#    Google, demandés en saisie masquée ; vides, ils passent leur tour.
#  - La porte (megga-clone), à part : DICTEE_CLE, la clé de la transcription en direct pour la dictée de l'onboarding
#    (src/porte/dictee.ts). Ce script ne la pose pas : Julien la pose lui-même (npx wrangler secret put DICTEE_CLE, depuis
#    clone/). Absente, POST /dictee/jeton répond 503 et rien n'est réservé.
#  - Les entreprises (megga-clone-entreprises), à part : --entreprises pose les secrets de ce Worker et de lui seul, sans lire
#    ni toucher aucun des autres. CLE_ANNUAIRE_ENTREPRISES, CLE_EMPREINTES_ENTREPRISES et CLE_ZONE_ENTREPRISES_EUROPE, tirées
#    au hasard quand elles manquent, gardées sinon : changer la première perdrait l'adresse de chaque instance, changer la
#    dernière rendrait leurs données illisibles. CLES_ADMIN_ENTREPRISES, la liste des opérateurs, se saisit ; vide, elle passe
#    son tour.
#  - Le relais (megga-clone-relais), à part : --liste-relais pose ENTREPRISES_RELAIS, la liste fermée des entreprises
#    (relais/src/liste.ts), et rien d'autre. Elle se lit sur l'entrée standard (< <fichier>) et passe d'abord le contrôle
#    d'outils/liste-relais.mjs : en faute, rien n'est posé. Elle remplace celle d'avant.
# Les Workers doivent exister (un premier déploiement) et wrangler être connecté au compte de MEGGA Inc.
set -euo pipefail
set +x # jamais de trace : elle afficherait les valeurs

nouvelles=0
entreprises=0
liste=0
for a in "$@"; do
  case "$a" in
    --nouvelles-cles-console) nouvelles=1 ;;
    --entreprises) entreprises=1 ;;
    --liste-relais) liste=1 ;;
    *) echo "usage : secrets.sh [--nouvelles-cles-console | --entreprises | --liste-relais]" >&2; exit 2 ;;
  esac
done
if [ $((nouvelles + entreprises + liste)) -gt 1 ]; then echo "--nouvelles-cles-console, --entreprises et --liste-relais se lancent à part." >&2; exit 2; fi

cd "$(dirname "$0")"
PORTE=(-c wrangler.jsonc)
PASSERELLE=(-c passerelle/wrangler.jsonc)
CONSOLE=(--name megga-console)

# Les noms des secrets déjà posés sur un Worker (jamais leurs valeurs).
lister() {
  local l
  if ! l=$(npx wrangler secret list --format json "$@" </dev/null 2>/dev/null); then
    echo "Impossible de lire les secrets ($*) : déployez d'abord le Worker, et vérifiez npx wrangler whoami." >&2
    exit 1
  fi
  printf '%s' "$l"
}
pose() { grep -Eq "\"name\": *\"$2\"" <<<"$1"; }

# Une valeur remise à wrangler par l'entrée standard, jamais en argument (lisible un instant dans ps).
poser() { local nom=$1; shift; npx wrangler secret put "$nom" "$@" >/dev/null; }
hasard() { openssl rand -base64 32 | tr -d '\n'; }
hasard_url() { openssl rand -base64 32 | tr -d '\n=' | tr '+/' '-_'; }

# Les secrets du Worker des entreprises, et rien d'autre.
if [ "$entreprises" = 1 ]; then
  ENTREPRISES=(-c entreprises/wrangler.jsonc)
  poses=$(lister "${ENTREPRISES[@]}")
  for nom in CLE_ANNUAIRE_ENTREPRISES CLE_EMPREINTES_ENTREPRISES; do
    if pose "$poses" "$nom"; then echo "→ $nom déjà posé : gardé"
    else hasard | poser "$nom" "${ENTREPRISES[@]}"; echo "→ $nom tiré au hasard et posé"; fi
  done
  nom=CLE_ZONE_ENTREPRISES_EUROPE
  if pose "$poses" "$nom"; then echo "→ $nom déjà posé : gardé"
  else hasard_url | poser "$nom" "${ENTREPRISES[@]}"; echo "→ $nom tiré au hasard et posé"; fi

  # La liste remplace celle d'avant : tous les opérateurs, chacun une fois, chacun avec sa clé.
  nom=CLES_ADMIN_ENTREPRISES
  if pose "$poses" "$nom"; then invite="$nom (déjà posée : vide pour la garder, sinon la liste entière) : "
  else invite="$nom (op-1:<empreinte>,op-2:<empreinte>, vide pour passer) : "; fi
  valeur=""
  read -rsp "$invite" valeur || true
  [ -t 0 ] && echo >&2
  if [ -z "$valeur" ]; then echo "→ $nom : rien posé, passé"; exit 0; fi
  operateur='[A-Za-z0-9_-]{1,64}:[0-9a-f]{64}'
  doubles=$(printf '%s' "$valeur" | tr ',:' '\n\n' | sort | uniq -d)
  if ! [[ "$valeur" =~ ^$operateur(,$operateur)*$ ]] || [ -n "$doubles" ]; then
    echo "$nom : rien posé. La forme attendue : <identifiant>:<empreinte SHA-256>, séparés par des virgules, sans espace ni doublon." >&2
    exit 1
  fi
  printf '%s' "$valeur" | poser "$nom" "${ENTREPRISES[@]}"
  echo "→ $nom posé"
  exit 0
fi

RELAIS=(-c relais/wrangler.jsonc)

# La liste fermée des entreprises, sur le relais, et rien d'autre.
if [ "$liste" = 1 ]; then
  nom=ENTREPRISES_RELAIS
  # Un terminal coupe une ligne longue : la liste vient toujours d'un fichier ou d'un tube.
  if [ -t 0 ]; then echo "$nom se lit sur l'entrée standard : secrets.sh --liste-relais < <fichier>" >&2; exit 2; fi
  valeur=$(cat)
  if ! printf '%s' "$valeur" | node outils/liste-relais.mjs; then echo "$nom : rien posé." >&2; exit 1; fi
  poses=$(lister "${RELAIS[@]}")
  printf '%s' "$valeur" | poser "$nom" "${RELAIS[@]}"
  if pose "$poses" "$nom"; then echo "→ $nom posé, à la place de la liste d'avant"; else echo "→ $nom posé"; fi
  exit 0
fi

porte=$(lister "${PORTE[@]}")
passerelle=$(lister "${PASSERELLE[@]}")
console=$(lister "${CONSOLE[@]}")
relais=$(lister "${RELAIS[@]}")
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
paire CLE_CONSOLE CLONE_JETON
paire CLE_ADMIN CLONE_ADMIN_JETON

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

# La clé de Google pour la passerelle (second fournisseur extérieur, 03.12.2026) : saisie, jamais tirée au hasard ; vide,
# elle passe son tour. Les titulaires passés chez Google se règlent à part, dans le secret MOTEURS_TITULAIRES
# (passerelle/src/moteurs.ts), posé à la main : npx wrangler secret put MOTEURS_TITULAIRES -c passerelle/wrangler.jsonc
nom=GOOGLE_API_KEY
if pose "$passerelle" "$nom"; then invite="$nom (déjà posée : vide pour la garder) : "
else invite="$nom (la clé de Google pour la passerelle, vide pour passer) : "; fi
valeur=""
read -rsp "$invite" valeur || true
[ -t 0 ] && echo >&2
if [ -z "$valeur" ]; then echo "→ $nom : rien posé, passé"
else printf '%s' "$valeur" | poser "$nom" "${PASSERELLE[@]}"; echo "→ $nom posé"; fi
unset valeur porte passerelle console relais
