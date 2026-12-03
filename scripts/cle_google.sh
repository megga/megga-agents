#!/usr/bin/env bash
# La clé de l'API de Google (Gemini), demandée une fois en saisie masquée et posée aux deux endroits qui s'en servent :
#  - la passerelle du clone (megga-clone-passerelle) : la route extérieure de Google (clone/passerelle/src/google.ts) ;
#  - la porte (Worker megga-agents) : qui la transmet aux conteneurs des clients du noyau et à l'atelier (porte/src/agent.js).
# La clé doit venir d'un projet Google où la facturation est active : sur le palier gratuit, Google peut se servir des
# requêtes pour ses produits. Elle ne s'affiche jamais et passe à wrangler par l'entrée standard, jamais en argument.
# Poser un secret publie une nouvelle version de chaque Worker, avec le code déjà en ligne : rien d'autre ne change tant
# que la passerelle et la porte ne sont pas redéployées depuis main.
# Usage : scripts/cle_google.sh (wrangler connecté au compte de MEGGA Inc. : npx wrangler whoami).
set -euo pipefail
racine="$(cd "$(dirname "$0")/.." && pwd)"

read -rsp "Clé de l'API de Google : " cle
echo
cle="${cle//[[:space:]]/}"
if [[ -z "$cle" ]]; then
  echo "Aucune clé : rien n'est posé." >&2
  exit 1
fi
# Une clé d'API de Google : l'ancienne forme (AIza…, 39 caractères) ou celle d'AI Studio en décembre 2026 (AQ.…, 53).
if [[ ! "$cle" =~ ^AIza[0-9A-Za-z_-]{35}$ && ! "$cle" =~ ^AQ\.[0-9A-Za-z_.-]{40,80}$ ]]; then
  read -rp "Cette valeur n'a pas la forme d'une clé de Google (AIza… ou AQ.…). La poser quand même ? [o/N] " ok
  [[ "$ok" == "o" || "$ok" == "O" ]] || { echo "Rien n'est posé." >&2; exit 1; }
fi

echo "→ passerelle du clone"
printf '%s' "$cle" | (cd "$racine/clone" && npx wrangler secret put GOOGLE_API_KEY -c passerelle/wrangler.jsonc >/dev/null)
echo "→ porte"
printf '%s' "$cle" | (cd "$racine/porte" && npx wrangler secret put GOOGLE_API_KEY >/dev/null)
unset cle
echo "GOOGLE_API_KEY posée sur la passerelle et sur la porte."
