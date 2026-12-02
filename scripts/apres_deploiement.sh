#!/usr/bin/env bash
# Après un « wrangler deploy » : attend que les applications de conteneurs soient prêtes, puis fait
# redémarrer en douceur les conteneurs encore allumés. Chaque conteneur finit d'abord ses tours en cours.
# Depuis R45 (docs/base-cloudflare/README.md) : un déploiement qui change l'image remplace déjà les
# conteneurs en marche, sans l'arrêt doux, et ce script peut passer avant ou après ce remplacement ; après un
# déploiement du Worker seul, ne pas le lancer : il couperait chaque cellule sans raison (question 20).
# Un objet actif garde son ancien code jusqu'à 300 s après un déploiement sans --durable-objects-code-update-mode
# immediate : lancé pendant ce temps, le redémarrage est fait par l'objet ancien, avec l'environnement d'avant
# (docs/base-cloudflare/code-des-objets.md, 2.3).
#   scripts/apres_deploiement.sh https://megga-agents.<sous-domaine>.workers.dev
set -euo pipefail
porte="${1:?adresse de la porte}"
racine=$(cd "$(dirname "$0")/.." && pwd)
for i in $(seq 1 60); do
  etats=$(cd "$racine/porte" && npx wrangler containers list 2> /dev/null | grep "megga-agents-" | awk -F'│' '{gsub(/ /,"",$4); print $4}' | sort -u)
  # Prête : « ready » (aucun conteneur allumé) ou « active » (des conteneurs allumés) ; Cloudflare
  # affiche « active » depuis novembre 2026, et l'attente ne finissait plus (22.11.2026).
  if [ -n "$etats" ] && [ -z "$(echo "$etats" | grep -vxE 'ready|active')" ]; then break; fi
  [ "$i" = 60 ] && { echo "applications toujours pas prêtes : $etats"; exit 1; }
  echo "applications : $(echo "$etats" | tr '\n' ' ')… on attend"
  sleep 20
done
admin=$(security find-generic-password -a megga-agents -s megga-agents-admin -w)
# L'en-tête par un fichier de configuration de curl (printf est interne au shell) : jamais dans ps.
curl -sS --fail-with-body -X POST "$porte/admin/redemarrer" -K <(printf 'header = "authorization: Bearer %s"\n' "$admin")
echo
unset admin
