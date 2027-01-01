#!/usr/bin/env bash
# La commande d'administration des entreprises (docs/clone-agent/15-deploiement.md, « Les entreprises »). Elle appelle les
# routes /interne/admin du Worker megga-clone-entreprises, fermées sauf le temps d'une opération.
#  - Aucun secret ne passe en argument ni ne s'affiche : un argument refusé n'est jamais répété, et les valeurs que rend
#    « emettre » vont dans un fichier neuf, lisible de vous seul.
#  - La clé de l'opérateur vient du fichier que nomme ENTREPRISES_CLE_FICHIER, ou d'une saisie masquée. curl la reçoit par son
#    entrée : elle n'est pas dans « ps ».
#  - L'adresse vient d'ENTREPRISES_URL : https, ou http vers localhost et 127.0.0.1 pour un essai.
# Compatible avec le bash 3.2 de macOS. Il lui faut curl et node.
set -euo pipefail
set +x # jamais de trace : elle afficherait les valeurs
umask 077
LC_ALL=C # [a-z] ne veut dire que les 26 minuscules, quelle que soit la langue du poste

usage() {
  cat >&2 <<'USAGE'
usage : administrer.sh <commande>
  creer <entreprise> <zone> <configuration.json>
  configurer <entreprise> <configuration.json>
  ouvrir <entreprise>
  couper <entreprise>
  relancer <entreprise>
  effacer <entreprise> [--listes-videes]
  effacements
  emettre <entreprise> recu <portée> <fichier de sortie>
  emettre <entreprise> emis <fichier de sortie>
  retirer <entreprise> recu <portée> <version>
  retirer <entreprise> emis <version>
  empreintes <entreprise>
  gestes <entreprise> <rôle>
  accorder <entreprise> <rôle> <empreinte> [lecture...]
  essai <entreprise> ecrire <message> [personne]
  essai <entreprise> lire <personne> [époque:numéro]
  cle-operateur <identifiant> <fichier de sortie>
zone : europe, etats-unis. portée : site, equipe, administration, export.
Dans l'environnement : ENTREPRISES_URL, l'adresse du Worker ; ENTREPRISES_CLE_FICHIER, le chemin de la clé de l'opérateur.
USAGE
}
refuser() { echo "$1" >&2; exit 2; }
echouer() { echo "$1" >&2; exit 1; }

# Une longue suite de lettres et de chiffres d'un seul tenant : une clé, une empreinte, un jeton.
air_de_secret() {
  [[ "$1" =~ [A-Za-z0-9]{32} ]] && return 0
  # Une clé en base64url porte souvent des tirets, mais jamais moins de 43 signes : un nom de fichier ordinaire en a moins.
  [[ "$1" =~ [A-Za-z0-9_-]{43} && "$1" =~ [A-Z] && "$1" =~ [a-z] && "$1" =~ [0-9] ]] && return 0
  local reste=$1 suite
  while [[ "$reste" =~ [A-Za-z0-9]{20,} ]]; do
    suite=${BASH_REMATCH[0]}
    [[ "$suite" =~ [0-9] && "$suite" =~ [A-Za-z] ]] && return 0
    reste=${reste#*"$suite"}
  done
  return 1
}

nombre() { # le nombre d'arguments attendus, puis les arguments
  local attendus=$1
  shift
  [ "$#" = "$attendus" ] && return
  echo "Il manque un argument, ou il y en a un de trop." >&2
  usage
  exit 2
}
entreprise_valide() {
  if ! [[ "$1" =~ ^[a-z0-9][a-z0-9-]{1,62}$ ]] || air_de_secret "$1"; then
    refuser "Identifiant d'entreprise refusé : 2 à 63 minuscules, chiffres et tirets, et rien qui ressemble à un secret."
  fi
}
portee_valide() {
  case "$1" in site | equipe | administration | export) ;; *) refuser "Portée refusée : site, equipe, administration ou export." ;; esac
}
personne_valide() { [[ "$1" =~ ^[A-Za-z0-9_-]{43}$ ]] || refuser "Personne refusée : l'identifiant rendu au premier message."; }
rang_valide() { [[ "$1" =~ ^[0-9]{1,9}:[0-9]{1,15}$ ]] || refuser "Rang refusé : <époque>:<numéro>, tels que la lecture les a rendus."; }
role_valide() { [[ "$1" =~ ^[a-z]{1,40}$ ]] && ! air_de_secret "$1" || refuser "Rôle refusé : 1 à 40 minuscules, un rôle de la configuration."; }
empreinte_valide() { [[ "$1" =~ ^[0-9a-f]{64}$ ]] || refuser "Empreinte refusée : celle que « gestes » a rendue sous « attente »."; }
geste_valide() { [[ "$1" =~ ^[A-Za-z0-9_-]{1,64}$ ]] && ! air_de_secret "$1" || refuser "Geste refusé : 1 à 64 lettres, chiffres, tirets et tirets bas, et rien qui ressemble à un secret."; }
version_valide() { [[ "$1" =~ ^[1-9][0-9]{0,8}$ ]] || refuser "Version refusée : un nombre entier, à partir de 1."; }
# Le nom seul est regardé : un dossier temporaire peut porter une longue suite de caractères.
sortie_valide() {
  local nom=${1##*/}
  if [ -z "$nom" ] || air_de_secret "$nom" || [[ "$1" =~ [[:cntrl:]] ]]; then refuser "Nom du fichier de sortie refusé."; fi
  if [ -e "$1" ] || [ -L "$1" ]; then refuser "Le fichier de sortie existe déjà : donnez un nom neuf."; fi
}

# Ce que rend le Worker, sans les caractères qui commandent un terminal.
montrer() { printf '%s\n' "$1" | LC_ALL=C tr -d '\000-\010\013-\037\177' | LC_ALL=C sed $'s/\302[\200-\237]//g'; }

lire_adresse() {
  base=${ENTREPRISES_URL-}
  [ -n "$base" ] || refuser "ENTREPRISES_URL manque : l'adresse du Worker des entreprises."
  if [[ "$base" =~ ^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?/?$ ]]; then
    reseau=(--proto '=https')
  elif [[ "$base" =~ ^http://(localhost|127\.0\.0\.1)(:[0-9]{1,5})?/?$ ]]; then
    reseau=(--proto '=http' --noproxy '*')
  else
    refuser "ENTREPRISES_URL refusée : https://<nom>, sans chemin ; http seulement vers localhost ou 127.0.0.1."
  fi
  base=${base%/}
}

lire_cle() {
  local fichier=${ENTREPRISES_CLE_FICHIER-}
  cle=""
  if [ -n "$fichier" ]; then
    [ -f "$fichier" ] && [ -r "$fichier" ] || refuser "ENTREPRISES_CLE_FICHIER ne mène pas à un fichier lisible."
    node -e 'process.exit(require("node:fs").statSync(process.argv[1]).mode & 0o077 ? 1 : 0)' -- "$fichier" 2>/dev/null ||
      refuser "Le fichier de la clé est ouvert à d'autres que vous : chmod 600, puis relancez."
    IFS= read -r cle <"$fichier" || true
  else
    read -rsp "Clé de l'opérateur : " cle || true
    [ -t 0 ] && echo >&2
  fi
  # Rien qui sorte des guillemets de la configuration de curl.
  [[ "$cle" =~ ^[A-Za-z0-9._~+/=-]{16,200}$ ]] || refuser "La clé de l'opérateur manque, ou n'a pas la bonne forme."
}

# Sur un terminal, l'identifiant se retape avant un acte qui ferme.
confirmer() {
  [ -t 0 ] || return 0
  local saisie=""
  read -rp "$1 Retapez l'identifiant de l'entreprise : " saisie || true
  [ "$saisie" = "$2" ] || echouer "Rien n'a été fait : l'identifiant ne correspond pas."
}

# Le corps JSON, à partir de paires champ et valeur : version est un nombre, listes_videes un booléen, rang deux nombres, lectures une liste.
corps_de() {
  node -e '
    const a = process.argv.slice(1), o = {};
    const rang = (v) => { const [epoque, numero] = v.split(":").map(Number); return { epoque, numero }; };
    for (let i = 0; i < a.length; i += 2) o[a[i]] = a[i] === "version" ? Number(a[i + 1]) : a[i] === "listes_videes" ? true : a[i] === "lectures" ? a[i + 1].split(" ").filter(Boolean) : a[i] === "rang" ? rang(a[i + 1]) : a[i + 1];
    process.stdout.write(JSON.stringify(o));' -- "$@"
}

# Le corps qui porte une configuration entière : <fichier>, puis des paires champ et valeur.
corps_avec_config() {
  [ -f "$1" ] && [ -r "$1" ] || refuser "Le fichier de configuration n'existe pas, ou ne se lit pas."
  corps=$(node -e '
    try {
      const [fichier, ...a] = process.argv.slice(1), o = {};
      for (let i = 0; i < a.length; i += 2) o[a[i]] = a[i + 1];
      const config = JSON.parse(require("node:fs").readFileSync(fichier, "utf8"));
      if (config === null || typeof config !== "object" || Array.isArray(config)) process.exit(1);
      process.stdout.write(JSON.stringify({ ...o, config }));
    } catch { process.exit(1); }' -- "$@") || refuser "Le fichier de configuration n'est pas un objet JSON."
}

# appeler <méthode> <route> [corps] : la réponse dans « reponse », son code dans « code ». Sinon le statut de curl.
# -q d'abord : le .curlrc de la machine ne s'applique pas. Aucune redirection n'est suivie, elle emporterait la clé.
appeler() {
  local methode=$1 route=$2 tout
  local options=(--silent --show-error --globoff --max-redirs 0 --connect-timeout 10 --max-time 90 --request "$methode" --write-out '\n%{http_code}')
  reponse="" code=""
  if [ "$methode" = POST ]; then
    tout=$(printf 'header = "Authorization: Bearer %s"\n' "$cle" | curl -q --config - "${reseau[@]}" "${options[@]}" \
      --header 'Content-Type: application/json' --data-binary @<(printf '%s' "$3") "$base/interne/admin/$route") || return $?
  else
    tout=$(printf 'header = "Authorization: Bearer %s"\n' "$cle" | curl -q --config - "${reseau[@]}" "${options[@]}" "$base/interne/admin/$route") || return $?
  fi
  code=${tout##*$'\n'}
  reponse=${tout%$'\n'*}
}
reussi() { [[ "$code" =~ ^2[0-9][0-9]$ ]]; }

# Une route fermée répond comme une route inconnue, et une autre adresse répond autre chose. Tout autre 404 du Worker dit son motif.
dire_fermee() {
  [ "$code" = 404 ] || return 0
  case "$reponse" in *introuvable*) ;; *'"erreur"'*) return 0 ;; esac
  echo "L'administration est fermée, ou l'adresse n'est pas la bonne." >&2
}

executer() { # <méthode> <route> [corps] : la réponse s'affiche, erreur comprise
  appeler "$@" || echouer "L'appel n'a pas abouti. La même commande se relance sans risque : la route finit ce qui a commencé."
  if ! reussi; then
    echo "Refusé ($code)." >&2
    [ -z "$reponse" ] || montrer "$reponse" >&2
    dire_fermee
    exit 1
  fi
  [ -z "$reponse" ] || montrer "$reponse"
}

# « emettre » : où en est l'émission, pour que toute sortie, Ctrl-C compris, dise ce qui reste à faire.
etape="" sortie="" version=""
fin() {
  local statut=$?
  if [ -n "$etape" ]; then
    rm -f -- "$sortie"
    if [ "$etape" = appel ]; then
      if [ -n "$version" ]; then echo "La version $version est née, mais ses valeurs ne sont pas gardées : retirez-la." >&2
      else echo "Une version a pu naître, et ses valeurs ne sont pas gardées : elle est à retirer (docs/clone-agent/15-deploiement.md, « Une émission interrompue »)." >&2; fi
      [ "$statut" != 0 ] || statut=1
    fi
  fi
  exit "$statut"
}
trap fin EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

emettre() { # <corps>
  # Le fichier naît avant l'appel, et ne remplace rien : une valeur rendue une seule fois a toujours où aller.
  node -e 'const f = require("node:fs"); f.closeSync(f.openSync(process.argv[1], "wx", 0o600));' -- "$sortie" 2>/dev/null ||
    refuser "Le fichier de sortie ne peut pas être créé : rien n'a été demandé."
  etape=appel
  local statut=0
  appeler POST emettre "$1" || statut=$?
  case "$statut" in
    0) ;;
    5 | 6 | 7 | 35 | 60) etape=refus; echouer "Le Worker n'a pas été joint : rien n'a été demandé." ;; # nom, connexion ou TLS
    *) echouer "L'appel n'a pas abouti." ;;
  esac
  if ! reussi; then
    # Un refus (4xx) n'a rien écrit ; au-delà, on ne sait pas. Seul le champ « erreur » s'affiche.
    case "$code" in 4*) etape=refus ;; esac
    local erreur
    erreur=$(printf '%s' "$reponse" | node -e '
      let r = {}; try { r = JSON.parse(require("node:fs").readFileSync(0, "utf8")); } catch {}
      process.stdout.write(typeof r?.erreur === "string" ? r.erreur.slice(0, 500) : "réponse sans champ « erreur »");')
    echo "Refusé ($code) :" >&2
    montrer "$erreur" >&2
    dire_fermee
    exit 1
  fi
  version=$(printf '%s' "$reponse" | node -e '
    let r = {}; try { r = JSON.parse(require("node:fs").readFileSync(0, "utf8")); } catch {}
    if (Number.isSafeInteger(r?.version) && r.version > 0) process.stdout.write(String(r.version));')
  printf '%s' "$reponse" | node -e '
    const f = require("node:fs");
    try {
      const r = JSON.parse(f.readFileSync(0, "utf8"));
      const plein = (v) => typeof v === "string" && v.length > 0;
      if (!Number.isSafeInteger(r.version) || r.version < 1 || !plein(r.cle) || !plein(r.secret)) process.exit(1);
      const d = f.openSync(process.argv[1], "r+");
      f.writeFileSync(d, JSON.stringify({ ...JSON.parse(process.argv[2]), version: r.version, cle: r.cle, secret: r.secret }, null, 2) + "\n");
      f.fsyncSync(d);
      f.closeSync(d);
    } catch { process.exit(1); }' -- "$sortie" "$1" || echouer "La réponse n'a pas pu être gardée dans le fichier."
  etape=""
  echo "Version $version, gardée dans $sortie"
}

[ "$#" -gt 0 ] || { usage; exit 2; }
commande=$1
shift
case "$commande" in
  creer)
    nombre 3 "$@"
    entreprise_valide "$1"
    case "$2" in europe | etats-unis) ;; *) refuser "Zone refusée : europe ou etats-unis." ;; esac
    corps_avec_config "$3" entreprise "$1" zone "$2"
    lire_adresse
    lire_cle
    executer POST creer "$corps"
    ;;
  configurer)
    nombre 2 "$@"
    entreprise_valide "$1"
    corps_avec_config "$2" entreprise "$1"
    lire_adresse
    lire_cle
    executer POST configurer "$corps"
    ;;
  ouvrir | relancer | empreintes | couper)
    nombre 1 "$@"
    entreprise_valide "$1"
    lire_adresse
    [ "$commande" != couper ] || confirmer "Couper arrête les réponses et les envois de cette entreprise." "$1"
    lire_cle
    executer POST "$commande" "$(corps_de entreprise "$1")"
    ;;
  effacer)
    [ "$#" = 2 ] || nombre 1 "$@"
    entreprise_valide "$1"
    champs=(entreprise "$1")
    if [ "$#" = 2 ]; then
      [ "$2" = --listes-videes ] || refuser "Option refusée : seule --listes-videes est admise."
      champs+=(listes_videes oui)
    fi
    lire_adresse
    confirmer "Effacer est définitif." "$1"
    lire_cle
    executer POST effacer "$(corps_de "${champs[@]}")"
    ;;
  effacements)
    nombre 0 "$@"
    lire_adresse
    lire_cle
    executer GET effacements
    ;;
  gestes)
    nombre 2 "$@"
    entreprise_valide "$1"
    role_valide "$2"
    lire_adresse
    lire_cle
    executer POST gestes "$(corps_de entreprise "$1" role "$2")"
    ;;
  accorder)
    [ "$#" -ge 3 ] || nombre 3 "$@"
    entreprise_valide "$1"
    role_valide "$2"
    empreinte_valide "$3"
    champs=(entreprise "$1" role "$2" empreinte "$3")
    shift 3
    for geste in "$@"; do geste_valide "$geste"; done
    champs+=(lectures "$*")
    lire_adresse
    lire_cle
    executer POST accorder "$(corps_de "${champs[@]}")"
    ;;
  essai)
    [ "$#" = 4 ] || nombre 3 "$@"
    entreprise_valide "$1"
    champs=(entreprise "$1")
    case "$2" in
      ecrire)
        [ -n "$3" ] || refuser "Le message est vide."
        champs+=(texte "$3")
        if [ "$#" = 4 ]; then personne_valide "$4"; champs+=(personne "$4"); fi
        ;;
      lire)
        personne_valide "$3"
        champs+=(personne "$3")
        if [ "$#" = 4 ]; then rang_valide "$4"; champs+=(rang "$4"); fi
        ;;
      *) refuser "Usage refusé : ecrire ou lire." ;;
    esac
    lire_adresse
    lire_cle
    executer POST essai "$(corps_de "${champs[@]}")"
    ;;
  emettre | retirer)
    [ "$#" -ge 2 ] || nombre 3 "$@"
    entreprise_valide "$1"
    champs=(entreprise "$1" sens "$2")
    case "$2" in
      recu)
        nombre 4 "$@"
        portee_valide "$3"
        champs+=(portee "$3")
        dernier=$4
        ;;
      emis)
        nombre 3 "$@"
        dernier=$3
        ;;
      *) refuser "Sens refusé : recu (de l'entreprise vers la plateforme) ou emis (de la plateforme vers l'entreprise)." ;;
    esac
    if [ "$commande" = emettre ]; then
      sortie_valide "$dernier"
      sortie=$dernier
      lire_adresse
      lire_cle
      emettre "$(corps_de "${champs[@]}")"
    else
      version_valide "$dernier"
      lire_adresse
      lire_cle
      executer POST retirer "$(corps_de "${champs[@]}" version "$dernier")"
    fi
    ;;
  cle-operateur)
    nombre 2 "$@"
    if ! [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$ ]] || air_de_secret "$1"; then
      refuser "Identifiant d'opérateur refusé : 1 à 64 lettres, chiffres, tirets et tirets bas, et rien qui ressemble à un secret."
    fi
    sortie_valide "$2"
    # La clé reste dans node : seule son empreinte en sort.
    node -e '
      const f = require("node:fs"), c = require("node:crypto"), [identifiant, fichier] = process.argv.slice(1);
      try {
        const cle = c.randomBytes(32).toString("base64url");
        const d = f.openSync(fichier, "wx", 0o600);
        f.writeFileSync(d, cle + "\n");
        f.closeSync(d);
        console.log(`${identifiant}:${c.createHash("sha256").update(cle).digest("hex")}`);
      } catch { process.exit(1); }' -- "$1" "$2" || echouer "La clé n'a pas pu être écrite."
    echo "Clé gardée dans $2. La ligne ci-dessus s'ajoute à CLES_ADMIN_ENTREPRISES (clone/secrets.sh --entreprises)." >&2
    ;;
  aide | -h | --help)
    usage
    ;;
  *)
    echo "Commande inconnue." >&2
    usage
    exit 2
    ;;
esac
