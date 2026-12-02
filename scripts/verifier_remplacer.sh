#!/usr/bin/env bash
# Après un « remplacer » de la porte : chaque client actif doit rendre, dans son relevé, la révision de ce déploiement.
# La révision du relevé est celle que l'objet a remise au conteneur à son démarrage (MEGGA_REVISION) : elle dit que le
# conteneur a repris avec l'environnement neuf, pas avec celui d'un objet encore ancien (docs/base-cloudflare/
# code-des-objets.md). Un relevé se prend au plus tous les quarts d'heure : l'attente va jusqu'à 30 minutes.
# Lecture seule : GET /admin/releves (l'annuaire, aucun conteneur réveillé). Ne dit rien de l'atelier, qui n'a pas de relevé.
#   scripts/verifier_remplacer.sh <étiquette du déploiement> [adresse de la porte]
# L'étiquette : les 12 premiers caractères du commit déployé (le flux « déployer » l'écrit à la fin).
# Sortie 0 : tous à jour ; 1 : un client pas à jour au bout de l'attente ; 2 : mauvais usage ou porte illisible.
set -euo pipefail
etiquette="${1:-}"
[[ "$etiquette" =~ ^[0-9a-f]{7,40}$ ]] || { echo "usage : scripts/verifier_remplacer.sh <étiquette du déploiement, le début du commit> [adresse de la porte]"; exit 2; }
porte="${2:-https://megga-agents.api-963.workers.dev}"
attente_min="${MEGGA_ATTENTE_MIN:-30}"
pause_s="${MEGGA_PAUSE_S:-60}"
admin=$(security find-generic-password -a megga-agents -s megga-agents-admin -w)
# L'en-tête par un fichier de configuration de curl (printf est interne au shell) : jamais dans ps.
lire() { curl -sS --fail-with-body -m 30 -K <(printf 'header = "authorization: Bearer %s"\n' "$admin") "$1"; }

# Toutes les pages des relevés du jour : une ligne par client actif, « id révision âge_en_minutes ».
etat() {
  local apres="" page suivant
  while :; do
    page=$(lire "$porte/admin/releves?jours=1${apres:+&apres=$apres}") || return 2
    printf '%s' "$page" | node -e '
      let d = ""; process.stdin.on("data", (c) => (d += c)).on("end", () => {
        const r = JSON.parse(d);
        for (const c of r.clients) {
          if (!c.actif) continue;
          const rev = c.etat?.image?.revision ?? "aucune";
          const age = c.releve_le ? Math.round((Date.now() - c.releve_le) / 60000) : "jamais";
          console.log(`${c.id} ${rev} ${age}`);
        }
      });'
    suivant=$(printf '%s' "$page" | node -e 'let d="";process.stdin.on("data",(c)=>(d+=c)).on("end",()=>{process.stdout.write(JSON.parse(d).suivant??"")})')
    [ -n "$suivant" ] || break
    apres="$suivant"
  done
}

fin=$(( $(date +%s) + attente_min * 60 ))
while :; do
  if ! lignes=$(etat); then unset admin; echo "la porte ne rend pas les relevés"; exit 2; fi
  if [ -z "$lignes" ]; then unset admin; echo "aucun client actif"; exit 0; fi
  # Une révision est à jour si elle commence par l'étiquette (ou l'inverse : une étiquette plus longue que la révision).
  retard=$(printf '%s\n' "$lignes" | awk -v e="$etiquette" '{ r = $2; if (!(index(r, e) == 1 || index(e, r) == 1) || r == "aucune") print }')
  if [ -z "$retard" ]; then
    unset admin
    echo "Tous les clients actifs rendent la révision $etiquette :"
    printf '%s\n' "$lignes" | awk '{ printf "  %s, relevé il y a %s min\n", $1, $3 }'
    exit 0
  fi
  if [ "$(date +%s)" -ge "$fin" ]; then
    unset admin
    echo "Au bout de $attente_min minutes, ces clients ne rendent pas la révision $etiquette (client, révision du relevé, âge du relevé en minutes) :"
    printf '%s\n' "$retard" | sed 's/^/  /'
    echo "Un relevé ancien : le conteneur ne relève plus (lire GET /admin/clients/<id>/base). Une autre révision : le conteneur a démarré avec l'environnement d'avant ; geler puis dégeler ce client seul (POST /admin/clients/<id>/base/geler, puis …/base/degeler ; docs/base-cloudflare/deroules.md) l'arrête en douceur et le relance avec l'environnement neuf, aux heures creuses."
    exit 1
  fi
  echo "$(date -u +%H:%M:%S) en attente : $(printf '%s\n' "$retard" | awk '{ printf "%s (%s, il y a %s min) ", $1, $2, $3 }')"
  sleep "$pause_s"
done
