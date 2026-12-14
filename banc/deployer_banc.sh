#!/usr/bin/env bash
# Le déploiement du banc de la porte (megga-agents-banc) avec les options du flux « déployer » de la production
# (.github/workflows/deployer.yml, l'étape « La porte, et l'image des agents si on la remplace »), pour l'essai du
# « remplacer » (docs/base-cloudflare/banc-remplacer.md). Rien ne se lance sans l'accord écrit de Julien.
#
#   banc/deployer_banc.sh <mode> <étiquette> <journal>
#
# Les modes :
#   remplacer          les options du flux : --containers-rollout=immediate --durable-objects-code-update-mode immediate
#   remplacer-differe  --containers-rollout=immediate seul : les objets gardent le report de 300 s (la comparaison)
#   garder             --containers-rollout=none : le Worker seul, aucune image construite
# L'étiquette : 12 caractères hexadécimaux, comme ${GITHUB_SHA::12} dans le flux ; elle devient MEGGA_REVISION dans tout
# conteneur démarré par un objet de cette version (porte/src/agent.js, demarrer). En « remplacer » et
# « remplacer-differe », elle entre aussi dans l'image de la cellule (une étiquette LABEL ajoutée à une copie de
# socle/Dockerfile) : l'image change à chaque passage, comme dans le flux, sans qu'aucun fichier suivi ne change.
# Le journal : le texte complet de wrangler, hors de tout dépôt git (il porte l'adresse du banc et l'identifiant du compte).
#
# Comme le flux : l'erreur 100146 seule se relance, trois essais au plus, 30 s d'écart ; ensuite, en « remplacer » et
# « remplacer-differe », wrangler doit avoir écrit qu'il modifiait (ou créait) l'application de la cellule du banc,
# megga-agents-banc-celluleb1 (le nom suit la règle des trois de la production : le Worker, puis la classe ; à confirmer au
# premier passage). BANC_SECOND_ENVOI=1 : après un déploiement réussi, 30 s d'attente, puis le même envoi une seconde
# fois, ce que fait le flux après une erreur 100146 (une seconde version). C'est l'approximation de l'essai 5 : l'erreur
# 100146 ne se provoque pas.
#
# La dernière ligne de la sortie, « BANC_RESUME {…} », résume les envois (heures en millisecondes, codes, applications
# modifiées, versions) pour banc/scenario_remplacer.py : ni adresse ni identifiant de compte.
# Sortie 0 : déployé (et l'application modifiée hors « garder ») ; 1 : échec ; 2 : mauvais usage ou configuration refusée.
# BANC_WRANGLER : un autre wrangler (un faux), pour les essais locaux de ce script seulement : refusé sans
# BANC_ESSAI_LOCAL=1, et nommé dans le résumé (« wrangler »:« faux »). Sinon, celui de banc/node_modules.
set +x
set -uo pipefail

mode="${1:-}"
etiquette="${2:-}"
journal="${3:-}"
usage() { echo "usage : banc/deployer_banc.sh <remplacer|remplacer-differe|garder> <étiquette, 12 hexadécimaux> <journal hors dépôt>"; exit 2; }
case "$mode" in remplacer | remplacer-differe | garder) ;; *) usage ;; esac
[[ "$etiquette" =~ ^[0-9a-f]{12}$ ]] || usage
[ -n "$journal" ] || usage

banc="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
racine="$(cd "$banc/.." && pwd)"
dossier_journal="$(cd "$(dirname "$journal")" 2>/dev/null && pwd)" || { echo "le dossier du journal n'existe pas"; exit 2; }
if git -C "$dossier_journal" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "refus : le journal va hors de tout dépôt git (il porte l'adresse du banc et l'identifiant du compte)"; exit 2
fi
journal="$dossier_journal/$(basename "$journal")"
if [ -e "$journal" ] || [ -L "$journal" ]; then echo "refus : le journal existe déjà (un nom neuf par passage)"; exit 2; fi

if [ -n "${BANC_WRANGLER:-}" ]; then
  [ "${BANC_ESSAI_LOCAL:-}" = 1 ] || { echo "refus : BANC_WRANGLER sans BANC_ESSAI_LOCAL=1 (un autre wrangler, pour les essais locaux seulement)"; exit 2; }
  wrangler=("$BANC_WRANGLER"); sorte_wrangler="faux"
else
  wrangler=(npx --no wrangler); sorte_wrangler="banc/node_modules"
fi

maintenant_ms() { perl -MTime::HiRes=time -e 'printf "%d", time * 1000'; }

# La configuration du banc, lue (sans ses commentaires) et vérifiée : jamais celle de la production.
node -e '
  const fs = require("fs");
  const texte = fs.readFileSync(process.argv[1], "utf8");
  let c;
  try { c = JSON.parse(texte.replace(/^\s*\/\/.*$/gm, "")); } catch (e) { console.error("configuration du banc illisible"); process.exit(2); }
  // Une liste fermée : les clés de premier niveau du banc, aucune autre sorte de liaison (services, files, KV, D1,
  // consommateurs de journaux, routes, env…). Les liaisons d objets sans script_name, sur les trois classes du banc.
  const CLES = ["$schema", "name", "main", "compatibility_date", "workers_dev", "preview_urls", "observability", "rules", "version_metadata", "containers", "durable_objects", "migrations", "r2_buckets", "vars"];
  const CLASSES = ["Cellule", "CelluleB1", "CelluleAtelier"];
  const objets = c.durable_objects?.bindings;
  const refus = [
    ...Object.keys(c).filter((k) => !CLES.includes(k)).map((k) => "la clé " + k),
    c.name !== "megga-agents-banc" && "le nom",
    c.main !== "src/index.js" && "l entrée",
    c.workers_dev !== true && "workers_dev",
    c.preview_urls !== undefined && c.preview_urls !== false && "preview_urls",
    Object.keys(c.durable_objects ?? {}).some((k) => k !== "bindings") && "une clé de durable_objects autre que bindings",
    (!Array.isArray(objets) || !objets.length) && "aucune liaison d objet",
    (objets ?? []).some((b) => !b || Object.keys(b).some((k) => !["name", "class_name"].includes(k)) || !CLASSES.includes(b.class_name)) && "une liaison d objet hors du banc (script_name, autre classe ou autre clé)",
    (!Array.isArray(c.r2_buckets) || !c.r2_buckets.length || c.r2_buckets.some((b) => !b || b.bucket_name !== "megga-agents-banc" || Object.keys(b).some((k) => !["binding", "bucket_name", "jurisdiction"].includes(k)))) && "un seau autre que celui du banc",
    // Les conteneurs : une liste fermée de clés (jamais « name », qui viserait une application de la production).
    (!Array.isArray(c.containers) || c.containers.some((k) => !k || !CLASSES.includes(k.class_name) || Object.keys(k).some((x) => !["class_name", "image", "image_build_context", "instance_type", "max_instances", "constraints"].includes(x)))) && "un conteneur hors du banc (autre classe ou autre clé, dont name)",
    // Les migrations : seulement des classes neuves du banc (jamais un transfert ni un renommage depuis un autre Worker).
    (!Array.isArray(c.migrations) || c.migrations.some((m) => !m || Object.keys(m).some((x) => !["tag", "new_sqlite_classes"].includes(x)) || !Array.isArray(m.new_sqlite_classes) || m.new_sqlite_classes.some((k) => !CLASSES.includes(k)))) && "une migration hors du banc",
    Object.keys(c.version_metadata ?? {}).some((k) => k !== "binding") && "version_metadata",
    Object.values(c.vars ?? {}).some((v) => typeof v !== "string") && "une variable qui n est pas un texte",
    /api\.megga\.ai|megga-recopies-|megga-exports-|megga-agents-annuaire|AgentEurope"|AgentEtatsUnis"|"Atelier"|"megga-agents"|megga-agents-agent|megga-agents-atelier|megga-agents\.|api-963/.test(texte + JSON.stringify(c)) && "une marque de la production",
  ].filter(Boolean);
  if (refus.length) { console.error("refus : ce n est pas la configuration du banc (" + refus.join(", ") + ")"); process.exit(2); }
' "$banc/wrangler.jsonc" || exit 2

# Le journal : un fichier neuf, créé après tous les refus et avant tout envoi ; jamais un dossier, jamais un fichier
# existant écrasé.
( set -o noclobber; umask 077; : > "$journal" ) 2>/dev/null || { echo "refus : impossible de créer le journal"; exit 2; }

config="$banc/wrangler.jsonc"
copie=""
dockerfile=""
nettoyer() { [ -n "$copie" ] && rm -f "$copie"; [ -n "$dockerfile" ] && rm -f "$dockerfile"; }
trap nettoyer EXIT
trap 'nettoyer; exit 130' INT
trap 'nettoyer; exit 143' TERM

if [ "$mode" != garder ]; then
  # La copie à côté de l'original : wrangler résout « main », l'image et son contexte par rapport à la configuration.
  copie="$banc/wrangler.remplacer.$$.jsonc"
  dockerfile="$banc/.remplacer.$$.Dockerfile"
  { cat "$racine/socle/Dockerfile"; printf '\nLABEL megga.banc.passage="%s"\n' "$etiquette"; } > "$dockerfile"
  node -e '
    const fs = require("fs");
    const [source, cible, image] = process.argv.slice(1);
    const texte = fs.readFileSync(source, "utf8");
    const debut = texte.indexOf("\"class_name\": \"CelluleB1\"");
    const suivante = texte.indexOf("\"class_name\"", debut + 1);
    const ligne = "\"image\": \"../socle/Dockerfile\"";
    const i = texte.indexOf(ligne, debut);
    if (debut < 0 || i < 0 || (suivante >= 0 && i > suivante)) { console.error("la ligne de l image de CelluleB1 n a pas la forme attendue"); process.exit(2); }
    const copie = texte.slice(0, i) + "\"image\": \"./" + image + "\"" + texte.slice(i + ligne.length);
    // Seule l image de la cellule change : celle de l atelier du banc reste socle/Dockerfile.
    if ((copie.match(/"image": "\.\.\/socle\/Dockerfile"/g) ?? []).length !== 1) { console.error("la copie change plus que l image de la cellule"); process.exit(2); }
    fs.writeFileSync(cible, copie, { mode: 0o600 });
  ' "$config" "$copie" "$(basename "$dockerfile")" || exit 2
  config="$copie"
fi

case "$mode" in
  garder) options=(--containers-rollout=none) ;;
  remplacer) options=(--containers-rollout=immediate --durable-objects-code-update-mode immediate) ;;
  remplacer-differe) options=(--containers-rollout=immediate) ;;
esac

essais_json=""

# Un envoi : comme le flux, la seule erreur 100146 se relance, trois essais au plus, 30 s d'écart.
# --name : le nom du Worker imposé ; --env-file /dev/null : aucun .env du dossier relu ; un environnement sans jeton hérité.
envoyer() {
  local envoi="$1" essai code debut fin texte
  for essai in 1 2 3; do
    debut=$(maintenant_ms)
    texte=$(cd "$banc" && env -i PATH="$PATH" HOME="$HOME" FORCE_COLOR=0 "${wrangler[@]}" deploy -c "$config" --name megga-agents-banc --env-file /dev/null --tag "$etiquette" "${options[@]}" 2>&1)
    code=$?
    fin=$(maintenant_ms)
    printf '%s\n' "$texte" >> "$journal"
    local appli="inconnue" version
    if printf '%s\n' "$texte" | grep -qE "(Modified|Created) application megga-agents-banc-celluleb1( |$)"; then appli="modifiée"
    elif printf '%s\n' "$texte" | grep -q "No changes to be made"; then appli="inchangée"; fi
    version=$(printf '%s\n' "$texte" | sed -n 's/.*Current Version ID: *\([0-9a-f]\{8\}\).*/\1/p' | tail -n 1)
    local e100146=false
    printf '%s\n' "$texte" | grep -q "code: 100146" && e100146=true
    essais_json="$essais_json${essais_json:+,}{\"envoi\":$envoi,\"essai\":$essai,\"debut_ms\":$debut,\"fin_ms\":$fin,\"code\":$code,\"application\":\"$appli\",\"version\":\"${version:-}\",\"e100146\":$e100146}"
    echo "envoi $envoi, essai $essai : code $code, application de la cellule $appli, version ${version:-inconnue}"
    [ "$code" = 0 ] && return 0
    [ "$e100146" = true ] || return "$code"
    [ "$essai" = 3 ] && return 1
    echo "Cloudflare ne trouve pas encore la version (100146) : essai $essai sur 3, nouvel essai dans 30 s."
    sleep 30
  done
}

resume() {
  printf 'BANC_RESUME {"mode":"%s","etiquette":"%s","wrangler":"%s","second_envoi":%s,"essais":[%s],"verdict":"%s"}\n' \
    "$mode" "$etiquette" "$sorte_wrangler" "$([ "${BANC_SECOND_ENVOI:-}" = 1 ] && echo true || echo false)" "$essais_json" "$1"
}

envoyer 1 || { resume "échec"; exit 1; }
if [ "${BANC_SECOND_ENVOI:-}" = 1 ]; then
  echo "Le second envoi (l'approximation de la relance après 100146) dans 30 s."
  sleep 30
  envoyer 2 || { resume "échec du second envoi"; exit 1; }
fi

# Comme le flux : hors « garder », l'application de la cellule doit avoir été modifiée (un envoi au moins).
if [ "$mode" != garder ] && ! grep -qE "(Modified|Created) application megga-agents-banc-celluleb1( |$)" "$journal"; then
  echo "wrangler n'a pas écrit qu'il modifiait megga-agents-banc-celluleb1. Les applications nommées dans le journal :"
  grep -oE "(Modified|Created) application [a-z0-9-]+" "$journal" | sort -u | sed 's/^/  /'
  resume "application de la cellule non modifiée"
  exit 1
fi
resume "déployé"
