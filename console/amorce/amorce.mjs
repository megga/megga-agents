// L'amorce du conteneur de la console : la commande de l'image (node amorce/amorce.mjs). Du JavaScript sans dépendance,
// hors de Next : elle tourne avant la console.
//
// Plan : docs/base-cloudflare/phase-6.md, section 3.3. Le modèle, suivi cas par cas : noyau/amorce.py (README, 5.5) et
// ses essais, tests/test_amorce.py. Le compte rendu : docs/base-cloudflare/phase-6-lot-2.md.
//
// Sans MEGGA_RECOPIE=1, que seul l'objet de la porte pose, elle se remplace par la console (process.execve : le même
// processus, le même environnement), par console.mjs comme sous l'option B : la console sur Neon, les essais,
// l'intégration continue. Ses routes internes servent ainsi sur Neon aussi : la porte vide la console avant chaque gel.
//
// Avec MEGGA_RECOPIE=1 (la console passée à l'option B), dans l'ordre :
// 1. la santé répond 503 (« restauration ») pendant toute la préparation, à toute adresse du port de la console ;
// 2. elle attend la réserve (GET /_etat), qui rend la lignée, les témoins et, une seule fois par bail, le secret que
//    Litestream présentera ; elle annonce les versions de l'échange qu'elle lit ; une réserve muette vaut refus ;
// 3. elle efface la base locale et l'état local de Litestream ;
// 4. elle restaure, vérifiée contre le témoin :
//    - témoin nul (lignée jamais écrite) : restore -if-replica-exists ; si quelque chose est restauré quand même, refus ;
//    - témoin non nul : restore -integrity-check quick ; refus si rien n'est restauré ou si le TXID restauré est plus petit ;
//    une lignée neuve en préparation se restaure depuis sa source ;
// 5. un refus n'ouvre jamais la base : la santé répond 503 avec la raison, jusqu'à l'arrêt du conteneur ;
// 6. elle rejoue le registre d'effacements sur la base restaurée, avant Litestream, par la fonction d'effacement de la
//    console (le point d'accroche du lot 4, effacements.mjs) ; un registre qu'elle ne sait pas rejouer est un refus ;
// 7. elle lance litestream replicate -exec « node amorce/console.mjs server.js » (console.mjs : sans lui, Litestream
//    sauterait sa dernière recopie à chaque arrêt de Next), lui relaie un seul SIGTERM, et l'arrête au premier refus de
//    bail (vérifié toutes les 10 secondes, et tout de suite quand un journal en parle) ; si Litestream meurt seul, elle
//    arrête la console, qui n'écrirait plus dans la recopie, et sort en échec.
//
// Les services « restauration » et « migration » (sous le gel, avec un bail sur une lignée neuve) : des commandes lancées
// à la place de la console, que d'autres lots écrivent (les points d'accroche, plus bas). Absentes de l'image : un refus,
// rendu à l'objet tout de suite.
//
// Le secret n'est jamais écrit sur le disque ni dans un environnement : la configuration passe à Litestream par un tube
// anonyme (-config /dev/fd/3, -no-expand-env). Les journaux ne portent ni contenu ni secret : des durées, des TXID, des
// tailles, des raisons.

import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { createServer, request } from "node:http";
import { constants as os } from "node:os";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const ICI = dirname(fileURLToPath(import.meta.url));

/** Un délai en secondes lu dans l'environnement (les essais le raccourcissent), rendu en millisecondes. */
function delaiMs(nom, defaut) {
  const v = Number(process.env[nom] ?? defaut);
  return (Number.isFinite(v) && v >= 0 ? v : defaut) * 1000;
}

/**
 * Les réglages, lus une fois dans l'environnement ; les essais en changent un champ, comme ceux du noyau changent un
 * attribut du module.
 */
export const reglages = {
  reserve: process.env.MEGGA_RESERVE_URL ?? "http://r2.megga.internal",
  // Le dossier de la base : /data dans l'image (à l'utilisateur node) ; un autre pour les essais sur un poste.
  dossier: (process.env.MEGGA_DOSSIER_BASE ?? "/data").replace(/\/+$/, ""),
  litestream: process.env.MEGGA_LITESTREAM ?? "/usr/local/bin/litestream",
  // La console : server.js de la sortie autonome de Next, à côté du dossier de l'amorce (/console dans l'image).
  serveur: process.env.MEGGA_SERVEUR ?? join(ICI, "..", "server.js"),
  // Le dossier des points d'accroche (plus bas) : celui de l'amorce ; un autre pour les essais.
  accroches: process.env.MEGGA_ACCROCHES ?? ICI,
  port: Number(process.env.PORT ?? 3000),
  attenteReserveMs: delaiMs("MEGGA_ATTENTE_RESERVE_S", 30),
  verificationBailMs: delaiMs("MEGGA_VERIFICATION_BAIL_S", 10),
};

// Les points d'accroche : des commandes que d'autres lots écrivent, dans le dossier de l'amorce. Chacune est un module
// lancé par Node dans son propre processus. Absente de l'image, ce qui en dépend est refusé, jamais fait à moitié.
//  - effacements.mjs (lot 4) : « node effacements.mjs rejouer <base> », le registre d'effacements en JSON sur l'entrée
//    standard ({cle, entrees : [{e, quand}]}) ; il efface dans la base SQLite de la console, avant Litestream, ce que le
//    registre désigne, et sa dernière ligne de sortie est un résumé JSON ({effacees}) ; un code non nul est un refus.
//    Sur une lignée jamais écrite, la base n'existe pas encore : rien à effacer.
//  - restauration.mjs et migration.mjs (lot 3, avec les lots 5 et 6) : « node <service>.mjs <base> », lancés à la place
//    de la console sous le service du même nom ; l'état rendu par la réserve (le secret du bail compris) en JSON sur
//    l'entrée standard ; leur code de sortie est celui du conteneur. La migration seule reçoit l'adresse Neon
//    (DATABASE_URL_NEON, jamais CONSOLE_BASE_URL). Les étapes, celles du noyau (noyau/amorce.py, service_restauration
//    et service_migration), dans cet ordre, sans en sauter une :
//    restauration : l'état local effacé ; la base rendue (à un instant, depuis la lignée source ; ou depuis un export,
//      la clé de données reçue avec le secret) ; le registre d'effacements rejoué ; la base recopiée dans la lignée
//      neuve jusqu'à ce que le TXID recopié atteigne le TXID local, Litestream arrêté en douceur ; enfin le compte
//      rendu à /_restauration, avec ce TXID. Sans compte rendu, l'objet ne bascule jamais ;
//    migration, copie : l'état local effacé ; la copie depuis Neon (le registre rejoué par l'outil) ; la recopie
//      jusqu'au TXID ; le compte rendu à /_migration, avec le TXID et les empreintes de Neon et de la copie ;
//    migration, vérification : une vraie restauration de la lignée, vérifiée contre le témoin ; la comparaison à Neon
//      et aux empreintes de la copie ; le compte rendu ;
//    migration, retour : la restauration de la lignée courante ; le registre rejoué ; la base ramenée dans Neon (le
//      registre rejoué de nouveau, les empreintes de Neon relevées à la copie passées à l'outil) ; le compte rendu.
//    Un refus est rendu à l'objet avec sa raison, le conteneur sort en échec (3) ; un SIGTERM sort sans rien rendre.
export const ACCROCHES = { effacements: "effacements.mjs", restauration: "restauration.mjs", migration: "migration.mjs" };
const accroche = (nom) => join(reglages.accroches, ACCROCHES[nom]);

// Les versions de l'échange que cette amorce lit (porte/src/recopie.js, PROTOCOLE) : 1 et 2 (le registre d'effacements,
// le compte rendu du service « restauration »). 3 annonce qu'elle sait servir la migration : seulement quand l'image a
// la commande de la migration, sinon l'objet refuse ce service tout de suite, avec la raison.
export const protocoles = () => [1, 2, ...(existsSync(accroche("migration")) ? [3] : [])];

// Une partie de 16 Mio, deux à la fois : une requête à la réserve en porte au plus 32 Mio (porte/src/reserve.js,
// CORPS_MAX), comme pour le noyau.
const PARTIE = 16 * 1024 * 1024;
// L'arrêt : la console s'arrête sous SIGTERM (Next sort tout de suite), puis Litestream fait sa dernière recopie (15 s au
// plus) ; shutdown-timeout borne le tout à 45 s ; la porte attend 60 s (porte/src/arret.js). Les valeurs du noyau.
const SHUTDOWN_TIMEOUT = "45s";
const SHUTDOWN_SYNC_TIMEOUT = "15s";
const SECRET = /^[0-9a-f]{32}$/;
export const REFUS_BAIL = "MEGGA-BAIL-RETIRE";
// Litestream mort seul : le temps laissé au groupe pour disparaître après SIGKILL.
const DELAI_ORPHELINS_MS = 2000;
// Le code de sortie de l'amorce quand Litestream est mort seul et qu'il n'en a pas laissé un qui dise l'échec.
export const ECHEC_LITESTREAM = 1;
// Le code de sortie d'un service qui n'a pas pu être servi (comme le noyau).
export const ECHEC_SERVICE = 3;
const ETAPES_MIGRATION = ["copie", "verification", "retour"];
const IDENTIFIANT = /^[a-z0-9][a-z0-9-]{1,62}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/;
const CLE_DONNEES = /^[0-9a-f]{64}$/;
// Les services que l'objet demande (porte/src/recopie.js, SERVICES) ; sans service nommé, le service normal.
const SERVICES = [undefined, null, "normal", "restauration", "migration"];
// Le rejeu du registre d'effacements : le temps qu'on lui laisse (comme le noyau).
const DELAI_REJEU_MS = 600_000;

export function journal(evt, champs = {}) {
  process.stdout.write(`${JSON.stringify({ evt: `amorce_${evt}`, ...champs })}\n`);
}

/** La base n'est pas ouverte : la raison est servie par la santé. */
export class Refus extends Error {}

/** SIGTERM pendant la préparation : rien n'a été ouvert, rien n'est écrit dans la recopie. */
export class Arret extends Error {}

class ErreurHttp extends Error {
  constructor(statut, corps) {
    super(`réserve ${statut}`);
    this.statut = statut;
    this.corps = corps;
  }
}

/**
 * Le nom d'une erreur, sans son message (qui pourrait citer une adresse) : un code de texte (ECONNREFUSED, ENOTFOUND),
 * celui de sa cause d'abord, sinon son nom. Jamais le code numérique d'une DOMException : un délai dépassé porte le code
 * 23, et la santé disait « réserve muette (23) » au lieu de « TimeoutError » (relecture de la phase 6, point 1).
 */
export const nomErreur = (e) => {
  if (e instanceof ErreurHttp) return e.message;
  const texte = (x) => (typeof x === "string" && x ? x : null);
  return texte(e?.cause?.code) ?? texte(e?.code) ?? texte(e?.name) ?? "Erreur";
};
const arrondi = (x) => Math.round(x * 100) / 100;
const estObjet = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Un drapeau qu'on attend : l'équivalent du threading.Event du noyau. */
export class Evenement {
  pose = false;
  #attentes = new Set();

  poser() {
    if (this.pose) return;
    this.pose = true;
    for (const f of this.#attentes) f();
    this.#attentes.clear();
  }

  /** true si le drapeau est posé avant `ms` (sans `ms` : quand il le sera). */
  attendre(ms = null) {
    if (this.pose) return Promise.resolve(true);
    return new Promise((ok) => {
      let minuterie = null;
      const f = () => {
        if (minuterie) clearTimeout(minuterie);
        ok(true);
      };
      this.#attentes.add(f);
      if (ms !== null)
        minuterie = setTimeout(() => {
          this.#attentes.delete(f);
          ok(false);
        }, ms);
    });
  }
}

/**
 * La base sous l'option B : un fichier SQLite de son dossier (/data), nommé par l'objet dans DATABASE_URL
 * (sqlite:////data/base.db : porte/src/agent.js, demarrerRecopie), comme celle du noyau. La console la reçoit dans
 * CONSOLE_BASE. Une adresse Postgres (CONSOLE_BASE_URL), ou un autre fichier, feraient écrire la console hors de la
 * recopie : refus.
 */
export function cheminBase(env = process.env) {
  const url = env.DATABASE_URL ?? "";
  if (!url.startsWith("sqlite:////")) throw new Refus("DATABASE_URL : une base SQLite locale est attendue");
  const chemin = url.slice("sqlite:///".length);
  if (dirname(chemin) !== reglages.dossier || chemin.includes("..") || !basename(chemin))
    throw new Refus(`DATABASE_URL : la base doit vivre dans ${reglages.dossier}`);
  if (env.CONSOLE_BASE_URL) throw new Refus("CONSOLE_BASE_URL posée sous l'option B : la console écrirait hors de la recopie");
  if (env.CONSOLE_BASE && env.CONSOLE_BASE !== chemin) throw new Refus("CONSOLE_BASE nomme une autre base que DATABASE_URL");
  return chemin;
}

/**
 * La santé de la préparation (503), jusqu'au lancement de la console, ou pour toujours après un refus. L'en-tête
 * x-megga-amorce la signe : l'objet de la console ne transmet jamais cette réponse à une visite (sa raison ne sort pas),
 * il montre la page d'attente (console/hebergement, lot 3).
 */
export class Sante {
  etat = { ok: false, etat: "restauration" };

  constructor(port) {
    this.port = port;
    this.serveur = createServer((req, res) => {
      req.resume(); // un corps éventuel est lu et oublié
      const corps = JSON.stringify(this.etat);
      res.writeHead(503, {
        "content-type": "application/json",
        "retry-after": "5",
        "cache-control": "no-store",
        "x-megga-amorce": "preparation",
        "content-length": Buffer.byteLength(corps),
      });
      res.end(corps);
    });
  }

  ouvrir() {
    return new Promise((ok, echec) => {
      this.serveur.once("error", echec);
      this.serveur.listen(this.port, "0.0.0.0", ok);
    });
  }

  /** Le port rendu tout de suite, connexions gardées ouvertes comprises : la console va l'écouter. */
  fermer() {
    return new Promise((ok) => {
      this.serveur.close(() => ok());
      this.serveur.closeAllConnections();
    });
  }
}

/** Un appel à la réserve : les versions annoncées, le secret pour les routes qui l'exigent ; lève ErreurHttp. */
async function lireJson(chemin, { delaiMs: delai = 5000, secret = null, corps } = {}) {
  const entetes = { accept: "application/json", "x-megga-protocoles": protocoles().join(",") };
  if (secret) entetes["x-megga-secret"] = secret;
  const init = { method: corps === undefined ? "GET" : "POST", headers: entetes, signal: AbortSignal.timeout(delai) };
  if (corps !== undefined) {
    entetes["content-type"] = "application/json";
    init.body = JSON.stringify(corps);
  }
  const r = await fetch(reglages.reserve + chemin, init);
  const texte = await r.text();
  if (!r.ok) throw new ErreurHttp(r.status, texte.slice(0, 2048));
  return JSON.parse(texte);
}

/**
 * GET /_etat, réessayé jusqu'à l'attente de la réserve. Une réserve muette ou qui refuse vaut refus. Un SIGTERM
 * (`arret`) pendant l'attente lève Arret.
 */
export async function etatReserve(arret = null) {
  const fin = Date.now() + reglages.attenteReserveMs;
  let derniere = "aucune réponse";
  let e;
  for (;;) {
    try {
      e = await lireJson("/_etat");
      break;
    } catch (err) {
      if (err instanceof ErreurHttp && err.statut === 403) {
        if (err.corps.includes("MEGGA-VERSION")) throw new Refus("la réserve refuse cette image : trop ancienne pour ce service");
        throw new Refus("la réserve refuse ce conteneur (bail retiré)");
      }
      derniere = nomErreur(err);
    }
    if (Date.now() >= fin) throw new Refus(`réserve muette (${derniere})`);
    if (arret ? await arret.attendre(500) : (await pause(500), false)) throw new Arret();
  }
  if (!estObjet(e) || !protocoles().includes(e.v) || !e.ok) throw new Refus("réserve d'une version d'échange inconnue");
  if (!SERVICES.includes(e.service)) throw new Refus("réserve : service inconnu"); // jamais servi comme le service normal
  for (const k of ["lignee", "temoin"]) if (!Number.isInteger(e[k]) || e[k] < 0) throw new Refus(`réserve : ${k} invalide`);
  if (e.source !== null && e.source !== undefined && (!Number.isInteger(e.source) || !Number.isInteger(e.temoin_source)))
    throw new Refus("réserve : source invalide");
  if (!SECRET.test(String(e.secret ?? ""))) throw new Refus("le secret de la recopie a déjà été remis : un autre processus l'a demandé");
  if (e.service === "restauration") {
    const r = e.restauration;
    if (e.v < 2) throw new Refus("restauration : une réserve d'une version d'échange trop ancienne");
    if (!estObjet(r) || Boolean(r.quand) === Boolean(r.export)) throw new Refus("restauration : un instant ou un export, l'un des deux");
    if (r.quand && (!INSTANT.test(String(r.quand)) || !e.source || !e.temoin_source)) throw new Refus("restauration : instant ou source invalide");
    if (r.export && !CLE_DONNEES.test(String(r.cle_donnees ?? ""))) throw new Refus("restauration : la clé de données de l'export manque");
  }
  if (e.service === "migration") {
    const m = e.migration;
    if (e.v < 2 || !estObjet(m) || !ETAPES_MIGRATION.includes(m.etape)) throw new Refus("migration : demande invalide");
    if (!IDENTIFIANT.test(String(m.proprietaire ?? ""))) throw new Refus("migration : propriétaire invalide");
    if (m.etape === "verification" && (!estObjet(m.neon) || !estObjet(m.attendu))) throw new Refus("migration : les empreintes de la copie manquent");
    if (m.etape === "copie" && (e.temoin || e.source)) throw new Refus("migration : la lignée de la copie n'est pas neuve");
    if (m.etape !== "copie" && !e.temoin) throw new Refus("migration : la lignée à restaurer est vide");
  }
  return e;
}

/**
 * Le registre d'effacements de la console (GET /_effacements) : {cle, entrees : [{e, quand}]}. Une réserve qui ne le rend
 * pas vaut refus : une base restaurée ne s'ouvre jamais sans que le registre y soit rejoué.
 */
export async function lireEffacements(secret) {
  let r;
  try {
    r = await lireJson("/_effacements", { delaiMs: 10_000, secret });
  } catch (err) {
    throw new Refus(`registre d'effacements illisible (${nomErreur(err)})`);
  }
  if (!estObjet(r) || !Array.isArray(r.entrees) || (r.entrees.length && !/^[0-9a-f]{64}$/.test(String(r.cle ?? ""))))
    throw new Refus("registre d'effacements invalide");
  return { cle: r.cle ?? null, entrees: r.entrees };
}

const sans = (env, noms) => Object.fromEntries(Object.entries(env).filter(([k]) => !noms.includes(k)));

/** L'environnement des travaux sur la base avant Litestream (le rejeu, l'outil de migration) : sans MEGGA_RECOPIE, SQLite
 * garde ses points de contrôle, Litestream ne tournant pas encore. Jamais une adresse Neon, sauf `neon` : l'adresse que
 * l'objet donne au service « migration » (DATABASE_URL_NEON), pour l'outil de la migration seul (lot 6). */
export const sansRecopie = (env = process.env, { neon = false } = {}) =>
  sans(env, ["MEGGA_RECOPIE", "CONSOLE_BASE_URL", ...(neon ? [] : ["DATABASE_URL_NEON"])]);

/** L'environnement de Litestream, et de la console qu'il lance : jamais une adresse Neon. */
export const sansNeon = (env = process.env) => sans(env, ["DATABASE_URL_NEON", "CONSOLE_BASE_URL"]);

/** Un sous-processus mené jusqu'au bout : sa sortie lue en texte sans jamais lever (un octet hors UTF-8 devient U+FFFD). */
function executer(commande, args, { entree = "", env, delai = null }) {
  return new Promise((ok) => {
    const p = spawn(commande, args, { env, stdio: ["pipe", "pipe", "pipe"] });
    const sortie = [];
    const erreurs = [];
    p.stdout.on("data", (m) => sortie.push(m));
    p.stderr.on("data", (m) => erreurs.push(m));
    const minuterie = delai === null ? null : setTimeout(() => p.kill("SIGKILL"), delai);
    let fini = false;
    const finir = (code) => {
      if (fini) return;
      fini = true;
      if (minuterie) clearTimeout(minuterie);
      const texte = (morceaux) => new TextDecoder().decode(Buffer.concat(morceaux));
      ok({ code, sortie: texte(sortie), erreurs: texte(erreurs) });
    };
    p.on("error", () => finir(null));
    p.on("close", (code) => finir(code));
    p.stdin.on("error", () => {}); // le sous-processus est sorti sans tout lire : son code le dira
    p.stdin.end(entree);
  });
}

const derniereLigne = (texte) => texte.trim().split("\n").at(-1) ?? "";

/**
 * Le registre rejoué sur la base restaurée, avant Litestream : ses écritures entrent dans le premier fichier recopié. Par
 * la fonction d'effacement de la console (le point d'accroche du lot 4) ; le registre passe par l'entrée standard.
 */
export async function rejouerEffacements(base, registre) {
  if (!registre.entrees?.length) return { effacees: 0, duree_s: 0 };
  const commande = accroche("effacements");
  if (!existsSync(commande)) throw new Refus("le registre d'effacements ne peut pas être rejoué : cette image n'a pas la fonction d'effacement de la console");
  const debut = performance.now();
  const p = await executer(process.execPath, [commande, "rejouer", base], { entree: JSON.stringify(registre), env: sansRecopie(), delai: DELAI_REJEU_MS });
  if (p.code !== 0) {
    journal("effacements_echec", { code: p.code });
    throw new Refus("le registre d'effacements n'a pas pu être rejoué");
  }
  let resume;
  try {
    resume = JSON.parse(derniereLigne(p.sortie));
  } catch {
    throw new Refus("rejeu du registre illisible");
  }
  return { effacees: resume?.effacees ?? 0, duree_s: arrondi((performance.now() - debut) / 1000) };
}

/** La configuration de Litestream (sa forme est essayée avec le vrai binaire, amorce/test/litestream.test.mjs). */
export function configuration(base, lignee, secret, socket = null) {
  let texte = `dbs:
  - path: ${base}
    monitor-interval: 1s
    busy-timeout: 5s
    replica:
      type: s3
      bucket: recopie
      path: "${lignee}"
      endpoint: ${reglages.reserve}
      region: auto
      force-path-style: true
      access-key-id: ${secret}
      secret-access-key: ${secret}
      sync-interval: 1s
      part-size: ${PARTIE}
      concurrency: 2
snapshot:
  interval: 24h
  retention: 192h
shutdown-timeout: ${SHUTDOWN_TIMEOUT}
shutdown-sync-timeout: ${SHUTDOWN_SYNC_TIMEOUT}
logging:
  stderr: true
`;
  if (socket) texte += `socket:\n  enabled: true\n  path: ${socket}\n`;
  return texte;
}

// Le tube. Node ne sait pas créer un tube anonyme : le « pipe » de child_process est une paire de sockets, que Litestream
// ne peut pas ouvrir par /dev/fd/N sous Linux (ENXIO : mesuré le 30.11.2026 dans l'image de la console), et un FIFO
// nommé bloque l'ouverture tant qu'il n'a pas d'écrivain. sh lit donc la configuration sur son entrée (la socket), la
// garde dans une variable non exportée, puis se remplace par la commande (exec : le même processus, les signaux lui vont
// droit) avec un document en ligne sur le fd 3, dont dash et bash font un tube anonyme. Mesuré dans l'image (Debian
// 12.15, dash et bash 5.2.15) : /proc/self/fd/3 est un « pipe:[…] », aucun processus enfant laissé derrière. Sur un
// poste macOS (les essais seulement), sh en fait un fichier temporaire.
const TUBE = 'c=$(cat) && exec "$0" "$@" 3<<FIN\n$c\nFIN';

/** Lance `commande args…` avec `config` lisible une seule fois sur /dev/fd/3. Rend le processus (celui de sh, puis le sien). */
export function lancerAvecTube(commande, args, config, options = {}) {
  const p = spawn("/bin/sh", ["-c", TUBE, commande, ...args], { ...options, stdio: ["pipe", "pipe", "pipe"] });
  p.stdin.on("error", () => {}); // sorti avant d'avoir tout lu : son code de sortie le dira
  p.stdin.end(config);
  return p;
}

/** Ce qu'un démarrage précédent a laissé : la base, son WAL, l'état de Litestream, et les restes d'un export interrompu. */
export function effacerLocal(base) {
  const dossier = dirname(base);
  const nom = basename(base);
  for (const f of readdirSync(dossier)) {
    // Les copies claires d'un export interrompu : celles du noyau (stockage.COPIE_EXPORT) et celles de la console
    // (console/sauvegarde, préfixe « .sauvegarde- », lot 5).
    if (f === nom || f.startsWith(`${nom}-`) || f.startsWith(`.${nom}.export-`) || f.startsWith(".sauvegarde-")) rmSync(join(dossier, f), { force: true });
  }
  rmSync(join(dossier, `.${nom}-litestream`), { recursive: true, force: true });
}

/** La sortie entière d'un processus, et sa fin ({code, signal}) : `close`, après que ses tubes sont fermés. */
function suivre(p) {
  const sortie = [];
  const erreurs = [];
  p.stdout?.on("data", (m) => sortie.push(m));
  p.stderr?.on("data", (m) => erreurs.push(m));
  const fin = new Promise((ok) => {
    p.on("error", () => ok({ code: null, signal: null }));
    p.on("close", (code, signal) => ok({ code, signal }));
  });
  const texte = (morceaux) => new TextDecoder().decode(Buffer.concat(morceaux));
  return { fin, sortie: () => texte(sortie), erreurs: () => texte(erreurs) };
}

/**
 * La restauration, vérifiée contre le témoin. Rend un résumé ; lève Refus (ou Arret sous SIGTERM).
 * `quand` : un instant (pour un service « restauration ») ; l'état restauré ne dépasse alors jamais le témoin de la source.
 */
export async function restaurer(base, lecture, temoin, secret, arret = null, quand = null) {
  const debut = performance.now();
  const args = ["restore", "-no-expand-env", "-json", ...(temoin === 0 ? ["-if-replica-exists"] : ["-integrity-check", "quick"])];
  if (quand) args.push("-timestamp", quand);
  const p = lancerAvecTube(reglages.litestream, [...args, "-config", "/dev/fd/3", base], configuration(base, lecture, secret), { env: sansNeon() });
  const suivi = suivre(p);
  const issue = await Promise.race([suivi.fin, ...(arret ? [arret.attendre().then(() => "arret")] : [])]);
  if (issue === "arret") {
    p.kill("SIGKILL");
    await suivi.fin;
    throw new Arret();
  }
  const { code, signal } = issue;
  const erreurs = suivi.erreurs();
  const presente = existsSync(base);
  const resume = { lignee_lue: lecture, temoin, duree_s: arrondi((performance.now() - debut) / 1000), code: code ?? signal, octets: presente ? statSync(base).size : 0 };
  if (code !== 0) {
    const lignes = erreurs.trim().split("\n");
    // Une panique de Go finit par sa pile : la ligne utile est celle qui commence par « panic: » (sans secret : le secret
    // n'est que dans la configuration, passée par le tube).
    const panique = lignes.find((l) => l.startsWith("panic:") || l.startsWith("fatal error:"));
    journal("restauration_echec", { code: code ?? signal, erreur: (panique ?? lignes.at(-1) ?? "?").slice(-300) });
    // Sans -if-replica-exists, Litestream sort en erreur quand la lignée est vide : une recopie vide, témoin non nul.
    if (quand && erreurs.includes("no matching backup")) throw new Refus("aucun état de la recopie à cet instant (hors de la fenêtre de restauration)");
    if (temoin && erreurs.includes("no matching backup")) throw new Refus("rien n'a été restauré alors que le témoin n'est pas nul : la recopie est vide");
    throw new Refus(`restauration en échec (code ${code ?? signal})`);
  }
  if (temoin === 0) {
    if (presente) throw new Refus("une recopie existe alors que le témoin est nul : rien n'est ouvert");
    return { ...resume, txid: 0 };
  }
  if (!presente) throw new Refus("rien n'a été restauré alors que le témoin n'est pas nul");
  let txid;
  try {
    const t = JSON.parse(suivi.sortie()).txid;
    if (typeof t !== "string" || !/^[0-9a-fA-F]{1,16}$/.test(t)) throw new Error();
    txid = parseInt(t, 16);
  } catch {
    throw new Refus("TXID de la restauration illisible");
  }
  if (quand) {
    if (!(txid >= 1 && txid <= temoin)) throw new Refus(`restauration à un instant hors de la lignée source (${txid}, témoin ${temoin})`);
    return { ...resume, txid };
  }
  if (txid < temoin) throw new Refus(`restauration en retard sur le témoin (${txid} < ${temoin})`);
  return { ...resume, txid };
}

/** Le compte rendu d'un service à l'objet (POST /_restauration ou /_migration) : sans lui, l'objet ne bascule jamais. */
export async function rapporter(secret, compteRendu, chemin = "/_restauration") {
  try {
    await lireJson(chemin, { delaiMs: 15_000, secret, corps: compteRendu });
  } catch (err) {
    journal("compte_rendu_echec", { erreur: nomErreur(err) });
    throw new Refus("compte rendu refusé par la réserve");
  }
}

/** Le bail de ce conteneur est-il encore le bon ? null si la réserve ne répond pas. */
export async function bailValide() {
  try {
    return (await lireJson("/_bail")).valide !== false;
  } catch {
    return null;
  }
}

/** Une requête à la socket de contrôle de Litestream (HTTP sur une socket Unix) ; lève sur une erreur ou un statut ≥ 400. */
export function litestream(socket, methode, route, corps = undefined, delai = 3000) {
  return new Promise((ok, echec) => {
    const texte = corps === undefined ? undefined : JSON.stringify(corps);
    const req = request(
      { socketPath: socket, method: methode, path: route, timeout: delai, headers: texte ? { "content-type": "application/json", "content-length": Buffer.byteLength(texte) } : {} },
      (res) => {
        const morceaux = [];
        res.on("data", (m) => morceaux.push(m));
        res.on("error", echec);
        res.on("end", () => {
          if ((res.statusCode ?? 500) >= 400) return echec(new Error(`litestream ${res.statusCode}`));
          try {
            ok(JSON.parse(Buffer.concat(morceaux).toString("utf8") || "{}"));
          } catch (e) {
            echec(e);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("litestream muet")));
    req.on("error", echec);
    req.end(texte);
  });
}

/**
 * La première recopie, forcée dès que la socket de contrôle répond. Litestream 0.5.18 ne suit une base qu'à sa première
 * recopie (DB.init, au premier tic de monitor-interval, une seconde après son lancement) et, à l'arrêt, ne recopie
 * qu'une base suivie (DB.Close) : arrêté avant ce tic, il perdait tout ce qui venait d'être écrit, même acquitté (mesuré
 * le 30.11.2026, amorce/test/litestream.test.mjs). Rend {txid, ms} ; lève si la socket ne répond pas à temps, ou dès
 * que `encore()` est faux (Litestream est sorti).
 */
export async function premiereRecopie(socket, base, { delai = 10_000, encore = () => true } = {}) {
  const debut = performance.now();
  for (const fin = Date.now() + delai; ; ) {
    try {
      const r = await litestream(socket, "POST", "/sync", { path: base, wait: false, timeout: 2 });
      return { txid: Number(r.txid ?? 0), ms: Math.round(performance.now() - debut) };
    } catch (e) {
      if (Date.now() > fin || !encore()) throw e;
      await pause(50);
    }
  }
}

/** Le chemin de la socket de contrôle, et le dossier de travail de Litestream quand le chemin est trop long. */
export function socketDe(base) {
  const socket = join(dirname(base), "litestream.sock");
  // Un chemin de socket Unix tient en 104 octets sur macOS (108 sous Linux) : sur un poste d'essai au dossier profond,
  // la socket est nommée depuis le dossier de la base, où Litestream est lancé. En ligne, /data/litestream.sock.
  if (Buffer.byteLength(socket) > 100) return { socket: "litestream.sock", dossierTravail: dirname(base) };
  return { socket, dossierTravail: null };
}

/** Reste-t-il un processus dans ce groupe ? Un zombie compte (Node ne recueille que ses propres enfants). */
export function groupeVivant(groupe) {
  try {
    process.kill(-groupe, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

/**
 * Ce qui reste du groupe de Litestream après sa mort (la console) : SIGKILL tout de suite. Rien de ce qu'elle écrirait
 * encore n'irait dans la recopie : elle n'écrit plus, et ne répond plus (relecture de la phase 4 du noyau, I1).
 */
export async function arreterOrphelins(groupe) {
  try {
    process.kill(-groupe, "SIGKILL");
  } catch {
    // déjà parti
  }
  const fin = Date.now() + DELAI_ORPHELINS_MS;
  while (Date.now() < fin && groupeVivant(groupe)) await pause(50);
}

const citer = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
const envoyer = (p, signal) => {
  try {
    p.kill(signal);
  } catch {
    // déjà sorti
  }
};

/** Relaie les lignes d'un flux d'un sous-processus ; `surLigne` les voit passer. Se résout à la fin du flux. */
function relayer(flux, vers, surLigne = () => {}) {
  return new Promise((ok) => {
    const lignes = createInterface({ input: flux, crlfDelay: Infinity });
    lignes.on("line", (ligne) => {
      vers.write(`${ligne}\n`);
      surLigne(ligne);
    });
    lignes.on("close", ok);
  });
}

/** Remplace les relais de signaux de la préparation par `relais` (le même processus : aucun signal ne passe entre deux). */
function poserRelaisDeSignaux(relais, preparation) {
  for (const s of ["SIGTERM", "SIGINT"]) {
    process.on(s, relais);
    if (preparation) process.off(s, preparation);
  }
}

const codeDeSortie = ({ code, signal }) => code ?? 128 + (os.signals[signal] ?? 0);

/**
 * Litestream recopie la lignée courante et lance la console ; l'amorce relaie les signaux et surveille le bail.
 * `arret` : le drapeau que pose le SIGTERM de la préparation, relu ici une fois le relais posé ; `preparation` : son
 * gestionnaire, retiré. Si Litestream meurt seul, la console ne lui survit pas : l'amorce l'arrête et sort en échec.
 */
export async function servir(base, etat, restaurationS = null, arret = null, preparation = null) {
  const { socket, dossierTravail } = socketDe(base);
  const arrete = new Evenement();
  let p = null;
  // Un seul signal relayé : un second interromprait l'arrêt de Litestream avant sa dernière recopie. Posé avant le
  // lancement : un SIGTERM qui arrive pendant le lancement n'est pas perdu.
  poserRelaisDeSignaux((signal) => {
    if (arrete.pose) return;
    arrete.poser();
    if (p) envoyer(p, signal);
  }, preparation);
  // Un SIGTERM reçu entre la fin de la restauration et la pose du relais (pendant la fermeture de la santé de la
  // préparation) n'est pas perdu : rien n'est lancé, comme pendant la préparation.
  if (arret?.pose) {
    journal("arret", { raison: "SIGTERM avant le service" });
    return 0;
  }
  // Une lignée jamais écrite : rien n'est restauré, la base n'existe pas encore. Elle naît vide ici, avant Litestream :
  // il ne suit pas une base absente, et ne recopie pas à l'arrêt une base qu'il ne suit pas (premiereRecopie).
  if (!existsSync(base)) closeSync(openSync(base, "a"));
  const env = { ...sansNeon(), CONSOLE_BASE: base, MEGGA_LITESTREAM_SOCKET: socket };
  if (restaurationS !== null) env.MEGGA_RESTAURATION_S = restaurationS.toFixed(2); // un SLI du relevé (plan, 5.12)
  // Litestream dans un groupe de processus à lui (detached), dont la console (lancée par -exec) hérite : si Litestream
  // meurt seul, l'amorce atteint encore la console par ce groupe. Les signaux, eux, ne vont qu'à Litestream, qui arrête
  // la console puis fait sa dernière recopie. La console passe par console.mjs : sans lui, Litestream sauterait sa
  // dernière recopie à chaque arrêt (le code 143 de Next, voir console.mjs).
  p = lancerAvecTube(
    reglages.litestream,
    ["replicate", "-no-expand-env", "-config", "/dev/fd/3", "-exec", [process.execPath, join(ICI, "console.mjs"), reglages.serveur].map(citer).join(" ")],
    configuration(base, etat.lignee, etat.secret, socket),
    { env, cwd: dossierTravail ?? undefined, detached: true },
  );
  const sortie = new Promise((ok) => {
    p.on("error", () => ok({ code: null, signal: "SIGKILL" }));
    p.on("exit", (code, signal) => ok({ code, signal }));
  });
  if (arrete.pose) envoyer(p, "SIGTERM"); // SIGTERM reçu pendant le lancement
  // La socket nommée depuis le dossier de la base (un chemin trop long, sur un poste d'essai) : l'amorce s'y place pour
  // la joindre ; ses autres chemins sont absolus.
  if (dossierTravail) process.chdir(dossierTravail);
  premiereRecopie(socket, base, { encore: () => p.exitCode === null && p.signalCode === null }).then(
    (r) => journal("recopie_suivie", r),
    (e) => journal("recopie_suivie_echec", { erreur: nomErreur(e) }), // le premier tic de Litestream la suivra
  );

  const arreter = (raison) => {
    if (arrete.pose) return;
    arrete.poser();
    journal("arret", { raison });
    envoyer(p, "SIGTERM");
  };
  // Le bail, vérifié toutes les 10 s ; une réserve injoignable ne coupe pas le service : Litestream réessaie, l'écart de
  // recopie alerte.
  let verifie = false;
  const veille = setInterval(() => {
    if (arrete.pose || verifie) return;
    verifie = true;
    bailValide()
      .then((v) => v === false && arreter("bail retiré : un autre conteneur a pris la base"))
      .finally(() => (verifie = false));
  }, reglages.verificationBailMs);
  // Une ligne qui parle d'un bail retiré ne décide de rien : la console aussi écrit ici, et un texte venu d'une personne
  // pourrait la contenir. Elle fait seulement vérifier le bail tout de suite.
  let alerte = false;
  const surLigne = (ligne) => {
    if (!ligne.includes(REFUS_BAIL) || arrete.pose || alerte) return;
    alerte = true;
    bailValide()
      .then((v) => v === false && arreter("la réserve refuse le bail de ce conteneur"))
      .finally(() => (alerte = false));
  };
  const relais = Promise.all([relayer(p.stdout, process.stdout, surLigne), relayer(p.stderr, process.stderr, surLigne)]);

  const fin = await sortie;
  clearInterval(veille);
  // Litestream sorti alors qu'il reste un processus dans son groupe : la console lui a survécu. Elle garderait les tubes
  // des journaux ouverts et répondrait encore, sans plus rien recopier : l'amorce l'arrête.
  let mort = null;
  if (groupeVivant(p.pid)) {
    mort = { arretDemande: arrete.pose };
    arrete.poser();
    journal("litestream_mort", { code: fin.code ?? fin.signal, arret_demande: mort.arretDemande });
    await arreterOrphelins(p.pid);
  }
  await relais;
  // Litestream mort seul, sans arrêt demandé : jamais un code de réussite.
  if (mort && !mort.arretDemande && !(fin.code > 0)) return ECHEC_LITESTREAM;
  return codeDeSortie(fin);
}

/**
 * Un service à part (« restauration », « migration ») : sa commande, lancée à la place de la console (le point
 * d'accroche) ; l'état rendu par la réserve lui passe par l'entrée standard. Absente de l'image : le refus, rendu à
 * l'objet tout de suite. Rend le code de sortie du conteneur.
 */
export async function servirAPart(service, base, etat, arret, preparation = null) {
  const commande = accroche(service);
  const compteRendu = service === "migration" ? "/_migration" : "/_restauration";
  if (!existsSync(commande)) {
    const raison = `service « ${service} » absent de cette image`;
    journal("refus", { raison });
    try {
      await rapporter(etat.secret, { ok: false, ...(service === "migration" ? { etape: etat.migration.etape } : {}), raison }, compteRendu);
    } catch (e) {
      if (!(e instanceof Refus)) throw e;
    }
    return ECHEC_SERVICE;
  }
  let p = null;
  let relaye = false;
  poserRelaisDeSignaux((signal) => {
    if (relaye) return;
    relaye = true;
    if (p) envoyer(p, signal);
  }, preparation);
  if (arret.pose) {
    journal("arret", { raison: `SIGTERM avant le service « ${service} »` });
    return 0;
  }
  // La migration seule reçoit l'adresse Neon (DATABASE_URL_NEON, posée par l'objet pour ce service) ; jamais l'adresse de
  // la console d'avant (CONSOLE_BASE_URL, refusée plus haut).
  const env = { ...(service === "migration" ? process.env : sansNeon()), CONSOLE_BASE: base };
  delete env.CONSOLE_BASE_URL;
  p = spawn(process.execPath, [commande, base], { env, stdio: ["pipe", "pipe", "pipe"] });
  const fin = new Promise((ok) => {
    p.on("error", () => ok({ code: null, signal: "SIGKILL" }));
    p.on("close", (code, signal) => ok({ code, signal }));
  });
  if (relaye) envoyer(p, "SIGTERM");
  p.stdin.on("error", () => {});
  p.stdin.end(`${JSON.stringify(etat)}\n`);
  await Promise.all([relayer(p.stdout, process.stdout), relayer(p.stderr, process.stderr)]);
  const code = codeDeSortie(await fin);
  journal(`${service}_fini`, { code });
  return code;
}

/**
 * Hors de l'option B : la console dans ce même processus (aucun retour), par console.mjs comme sous l'option B. Sans lui,
 * /interne/vider répondait 404 sur Neon : les flux longs restaient ouverts au premier gel, et la porte faisait destroy()
 * à 60 s (relecture de la PR 301, point 5).
 */
export function lancerTelQuel(execve = process.execve) {
  execve(process.execPath, [process.execPath, join(ICI, "console.mjs"), reglages.serveur], process.env);
}

/** L'amorce entière ; rend le code de sortie du conteneur. */
export async function principal() {
  if (process.env.MEGGA_RECOPIE !== "1") return lancerTelQuel();
  const sante = new Sante(reglages.port);
  await sante.ouvrir();
  const arret = new Evenement();
  const preparation = () => arret.poser();
  for (const s of ["SIGTERM", "SIGINT"]) process.on(s, preparation);
  let base;
  let etat;
  let restaurationS;
  try {
    const debut = performance.now();
    base = cheminBase();
    etat = await etatReserve(arret);
    if (etat.service === "restauration" || etat.service === "migration") {
      const code = await servirAPart(etat.service, base, etat, arret, preparation);
      if (code) sante.etat = { ok: false, etat: "refus", raison: `${etat.service} en échec` };
      await sante.fermer();
      return code;
    }
    const [lecture, temoin] = etat.source ? [etat.source, etat.temoin_source] : [etat.lignee, etat.temoin];
    effacerLocal(base);
    const resume = await restaurer(base, lecture, temoin, etat.secret, arret);
    const rejeu = etat.v >= 2 ? await rejouerEffacements(base, await lireEffacements(etat.secret)) : { effacees: 0 };
    restaurationS = arrondi((performance.now() - debut) / 1000);
    journal("restauration", { ...resume, lignee: etat.lignee, effacees: rejeu.effacees, total_s: restaurationS });
  } catch (e) {
    if (e instanceof Arret) {
      journal("arret", { raison: "SIGTERM pendant la préparation" });
      await sante.fermer();
      return 0;
    }
    if (!(e instanceof Refus)) throw e;
    sante.etat = { ok: false, etat: "refus", raison: e.message };
    journal("refus", { raison: e.message });
    await arret.attendre();
    await sante.fermer();
    return 0;
  }
  if (arret.pose) {
    await sante.fermer();
    return 0;
  }
  await sante.fermer();
  return servir(base, etat, restaurationS, arret, preparation);
}

const lanceDirectement = (() => {
  try {
    return realpathSync(process.argv[1] ?? "") === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (lanceDirectement) {
  principal().then(
    (code) => {
      // Les journaux d'abord : process.exit couperait une écriture en cours vers un tube.
      process.exitCode = code ?? 0;
      setTimeout(() => process.exit(process.exitCode), 2000).unref();
    },
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
