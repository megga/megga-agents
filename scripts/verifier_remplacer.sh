#!/usr/bin/env bash
# Après un « remplacer » de la porte : chaque client actif, et l'atelier, doivent rendre, dans un relevé pris après le
# lancement de ce script, la révision de ce déploiement. La révision du relevé est celle que l'objet a remise au conteneur
# à son démarrage (MEGGA_REVISION) : elle dit que le conteneur a repris avec l'environnement neuf, pas avec celui d'un objet
# encore ancien (docs/base-cloudflare/code-des-objets.md). Elle ne dit rien de l'image. Un relevé se prend au plus tous
# les quarts d'heure : l'attente va jusqu'à 30 minutes. Lancer le script juste après le flux « déployer ».
# L'atelier : son objet range sa révision (lue sur /sante) au déclencheur de la porte, toutes les 5 minutes, au plus tous
# les quarts d'heure (porte/src/releves.js, releverAtelierSiDu) ; il est nommé « (atelier) », qu'aucun client ne peut porter.
# Lecture seule : GET /admin/releves (l'annuaire, aucun conteneur réveillé).
#   scripts/verifier_remplacer.sh <étiquette du déploiement> [adresse de la porte]
# L'étiquette : les 12 premiers caractères du commit déployé (le flux « déployer » l'écrit à la fin).
# Sortie 0 : tous à jour ; 1 : un client ou l'atelier pas à jour au bout de l'attente ; 2 : mauvais usage ou porte illisible.
set +x
set -euo pipefail
etiquette="${1:-}"
[[ "$etiquette" =~ ^[0-9a-f]{7,40}$ ]] || { echo "usage : scripts/verifier_remplacer.sh <étiquette du déploiement, le début du commit> [adresse de la porte]"; exit 2; }
porte="${2:-https://megga-agents.api-963.workers.dev}"
[[ "$porte" =~ ^https:// || "$porte" =~ ^http://(127\.0\.0\.1|localhost)(:[0-9]+)?$ ]] || { echo "l'adresse de la porte doit commencer par https://"; exit 2; }
attente_min="${MEGGA_ATTENTE_MIN:-30}"
pause_s="${MEGGA_PAUSE_S:-60}"
[[ "$attente_min" =~ ^(0|[1-9][0-9]*)$ && "$pause_s" =~ ^[1-9][0-9]*$ ]] || { echo "MEGGA_ATTENTE_MIN : un nombre entier ; MEGGA_PAUSE_S : un nombre entier d'au moins 1"; exit 2; }
admin=$(security find-generic-password -a megga-agents -s megga-agents-admin -w 2>/dev/null) || { echo "jeton d'administration introuvable dans le trousseau"; exit 2; }
# L'en-tête par un fichier de configuration de curl (printf est interne au shell) : jamais dans ps.
lire() { curl -sS --fail-with-body -m 30 -K <(printf 'header = "authorization: Bearer %s"\n' "$admin") "$1"; }
# Les relevés pris avant ce lancement ne comptent pas (un « garder » du même commit porte la même étiquette). L'heure
# vient de la porte (en-tête Date, sans jeton), pas du Mac : releve_le est écrit à l'horloge de Cloudflare. La seconde
# suivante, pour qu'aucun relevé pris avant le lancement ne compte.
depuis_ms=$(curl -sS -o /dev/null -D - -m 30 "$porte/" | node -e '
  let d = ""; process.stdin.on("data", (c) => (d += c)).on("end", () => {
    const m = /^date:\s*(.+?)\s*$/im.exec(d); const t = m ? Date.parse(m[1]) : NaN;
    if (!Number.isFinite(t)) process.exit(3);
    process.stdout.write(String(t + 1000));
  });') || { unset admin; echo "la porte ne rend pas son heure (en-tête Date)"; exit 2; }

# Toutes les pages des relevés du jour : une ligne par client actif, « id révision âge_en_minutes ancien|neuf », et celle
# de l'atelier, lue sur la première page (une porte qui ne rend pas le champ « atelier » le laisse sans relevé).
# Une page illisible fait échouer etat (2) : jamais une liste partielle.
etat() {
  local apres="" page sortie suivant
  while :; do
    page=$(lire "$porte/admin/releves?jours=1${apres:+&apres=$apres}") || return 2
    sortie=$(printf '%s' "$page" | DEPUIS="$depuis_ms" PREMIERE="$([ -n "$apres" ] || echo 1)" node -e '
      let d = ""; process.stdin.on("data", (c) => (d += c)).on("end", () => {
        let r;
        try { r = JSON.parse(d); } catch { process.exit(3); }
        if (!r || !Array.isArray(r.clients)) process.exit(3);
        const depuis = Number(process.env.DEPUIS);
        const lignes = [];
        const ligne = (id, c) => {
          const rev = c?.etat?.image?.revision || "aucune";
          const age = c?.releve_le ? Math.round((Date.now() - c.releve_le) / 60000) : "jamais";
          lignes.push(`${id} ${rev} ${age} ${c?.releve_le && c.releve_le >= depuis ? "neuf" : "ancien"}`);
        };
        if (process.env.PREMIERE === "1") ligne("(atelier)", r.atelier);
        for (const c of r.clients) if (c.actif) ligne(c.id, c);
        lignes.push(`=suivant ${r.suivant ?? ""}`); // « = » : jamais dans un identifiant de client
        process.stdout.write(lignes.join("\n") + "\n");
      });') || return 2
    suivant=$(printf '%s\n' "$sortie" | sed -n 's/^=suivant //p')
    printf '%s\n' "$sortie" | grep -v '^=suivant ' || true
    [ -n "$suivant" ] || break
    apres="$suivant"
  done
}

fin=$(( $(date +%s) + attente_min * 60 ))
while :; do
  lignes=$(etat) || { unset admin; echo "la porte ne rend pas les relevés"; exit 2; }
  # À jour : un relevé neuf dont la révision commence par l'étiquette (ou l'inverse : une étiquette plus longue).
  retard=$(printf '%s\n' "$lignes" | awk -v e="$etiquette" '{ r = $2; if (r == "aucune" || $4 != "neuf" || !(index(r, e) == 1 || index(e, r) == 1)) print }')
  if [ -z "$retard" ]; then
    unset admin
    echo "Tous les clients actifs et l'atelier rendent la révision $etiquette dans un relevé neuf :"
    printf '%s\n' "$lignes" | awk '{ printf "  %s, relevé il y a %s min\n", $1, $3 }'
    exit 0
  fi
  if [ "$(date +%s)" -ge "$fin" ]; then
    unset admin
    echo "Au bout de $attente_min minutes, ceux-ci ne sont pas à jour :"
    printf '%s\n' "$retard" | awk '{ if ($4 != "neuf" && $3 == "jamais") printf "  %s : aucun relevé depuis le lancement (jamais relevé)\n", $1; else if ($4 != "neuf") printf "  %s : aucun relevé depuis le lancement (dernier il y a %s min)\n", $1, $3; else printf "  %s : révision %s\n", $1, $2 }'
    if printf '%s\n' "$retard" | grep -v '^(atelier) ' >/dev/null; then
      echo "Aucun relevé neuf : le conteneur ne relève pas, ce qui est normal pour un client gelé, en restauration ou en migration ; lire GET /admin/clients/<id>/base avant d'agir. Une autre révision : le conteneur a démarré avec l'environnement d'avant ; geler puis dégeler ce client seul (POST /admin/clients/<id>/base/geler, puis …/base/degeler ; docs/base-cloudflare/deroules.md) l'arrête en douceur et le relance avec l'environnement neuf, aux heures creuses."
    fi
    if printf '%s\n' "$retard" | grep '^(atelier) ' >/dev/null; then
      echo "L'atelier : lire GET /admin/atelier/base ; sans relevé neuf, son conteneur est arrêté, gelé, en restauration ou en migration, ou le déclencheur ne passe plus ; avec une autre révision, POST /admin/atelier/base/geler puis …/base/degeler l'arrête en douceur, et le déclencheur suivant le relance avec l'environnement neuf. Le temps du gel, Stripe, les alertes et le pilotage sont coupés : aux heures creuses."
    fi
    exit 1
  fi
  echo "$(date -u +%H:%M:%S) en attente : $(printf '%s\n' "$retard" | awk '{ printf "%s (%s, il y a %s min) ", $1, $2, $3 }')"
  sleep "$pause_s"
done
