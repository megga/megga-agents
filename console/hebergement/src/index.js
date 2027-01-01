// Le Worker megga-console : il porte la console MEGGA (console/Dockerfile) dans un seul conteneur, en juridiction UE,
// derrière console.megga.ai (l'admin de MEGGA) et app.megga.ai (la partie client, voir aiguiller).
//
// Son objet, ConsoleConteneur, hérite de Conteneur (porte/src/agent.js) et emprunte les outils de la base, comme l'atelier
// (ADR-020 ; phase 6 de la base chez Cloudflare, docs/base-cloudflare/phase-6.md, lots 1 et 3) : le gel, le bail, la
// recopie de l'option B par la réserve, les exports chiffrés, la restauration. La console ne tourne que sur l'option B :
// Neon est retiré depuis le 14.12.2026 (docs/base-cloudflare/README.md, 6.6). Il fait de plus :
//  - la veille (décision D5 : la console reste toujours allumée) : une alarme toutes les 4 minutes la relance si elle
//    s'est arrêtée, lit l'écart de recopie sur /api/sante, fait l'export du jour ; le déclencheur repose l'alarme perdue ;
//  - une visite n'attend la console qu'une minute au plus, puis voit la page d'attente en français (503), jamais une
//    erreur brute ; de même sous le gel, pendant un arrêt doux, et quand l'amorce prépare encore la base ;
//  - x-forwarded-for est écrit avec l'adresse que Cloudflare a vue (cf-connecting-ip) : Better Auth compte les connexions
//    par visiteur, et personne ne choisit son adresse ;
//  - les courriels de la console : le conteneur écrit à http://courriel.interne, que l'objet intercepte ; l'envoi passe par
//    la liaison COURRIEL (Email Service), sans jeton ni secret.
// Les chemins internes (/interne/…) ne viennent jamais d'Internet : refusés ici, et le jeton interne les garde aussi dans
// le conteneur. L'administration de la base (/admin/console/…) se fait par le jeton ADMIN_TOKEN de ce Worker.
import { WorkerEntrypoint } from "cloudflare:workers";
import { Conteneur, emprunterOutilsDeLaBase, exporterDUneCellule } from "../../../porte/src/agent.js";
import { VIDER_MS } from "../../../porte/src/arret.js";
import { EFFACEMENTS_ALERTE } from "../../../porte/src/effacements.js";
import { quiValide } from "../../../porte/src/journal.js";
import { egal } from "../../../porte/src/meta.js";
import { LIAISONS, dossierDe } from "../../../porte/src/recopie.js";

// La réserve de la recopie et l'entrée des exports (option B) : les interceptions sortantes que l'objet pose au démarrage
// du conteneur ; elles joignent son objet par la liaison CONSOLE (porte/src/reserve.js, objetDe).
export { Reserve } from "../../../porte/src/reserve.js";
export { Exports } from "../../../porte/src/exports.js";

const NOM = "console"; // un seul objet, donc un seul conteneur
const INACTIVITE_MS = 15 * 60 * 1000; // repoussé à chaque requête et par la veille : la console ne s'endort pas
const ATTENTE_VISITE_MS = 60 * 1000; // ce qu'une visite attend la console au démarrage, avant la page d'attente
// La veille des clients (porte/src/agent.js, VEILLE_MS) : toutes les 4 minutes. En échec, plus tôt : 1 minute, puis 2.
export const VEILLE_MS = 4 * 60 * 1000;
const REESSAIS_VEILLE_MS = [60_000, 120_000, VEILLE_MS];
const SUIVI_SERVICE_MS = 5_000; // une restauration en cours : l'alarme la suit de près
const SANTE_MS = 5_000;
const INVITER_MS = 30_000;
const PREFIXE_ADMIN = "/admin/console";

// Les secrets du Worker remis au conteneur (secrets.sh). BETTER_AUTH_SECRET est exigé. Jamais l'adresse d'une base : la
// base de la console est locale (option B) ; l'amorce refuserait d'ailleurs CONSOLE_BASE_URL (la console écrirait hors de
// la recopie).
const SECRETS_REQUIS = ["BETTER_AUTH_SECRET"];
// Google, Microsoft et Apple (connexion des clients, PR 259) : chacun ne s'allume dans la console qu'avec ses réglages.
const FOURNISSEURS = [
  "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET",
  "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET", "MICROSOFT_TENANT_ID",
  "APPLE_CLIENT_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY", "APPLE_APP_ID",
];
// INTERCOM_CLE_IDENTITE : la clé qui signe l'identité d'un titulaire au support en ligne (console/src/lib/support-en-ligne.ts).
const SECRETS_FACULTATIFS = ["ATELIER_JETON", "CLONE_JETON", "CLONE_ADMIN_JETON", "INTERCOM_CLE_IDENTITE", ...FOURNISSEURS];
// CONTACT_SECURITE : l'adresse où écrire à MEGGA, donnée dans les e-mails d'alerte de sécurité des clones (facultative).
// INTERCOM_ESPACE : l'espace du support en ligne, public ; sans lui ou sans sa clé, « Contacter le support » ouvre l'e-mail.
// FERMETURE_EFFACES : la fermeture des comptes que le clone a effacés au bout de douze mois (console/src/lib/admin/comptes.ts) ;
// absente, « fermee ». Ne s'ouvre que par Thomas, après un passage « a-vide » lu.
const VARIABLES = ["BETTER_AUTH_URL", "APP_URL", "ATELIER_URL", "CLONE_URL", "CONTACT_SECURITE", "INTERCOM_ESPACE", "FERMETURE_EFFACES"];

/** L'adresse que le conteneur appelle pour envoyer un e-mail : elle n'existe que pour lui (interceptOutboundHttp). */
export const HOTE_COURRIEL = "courriel.interne";

/**
 * L'adresse que le conteneur appelle pour inscrire un effacement au registre de l'objet (D6, phase 6, lot 4) : elle
 * n'existe que pour lui (interceptOutboundHttp), avec le bail de son démarrage.
 */
export const HOTE_EFFACEMENTS = "effacements.megga.internal";
/** Ce qui identifie un compte au registre : « compte: » et l'identifiant que Better Auth lui donne (console/amorce/compte.mjs). */
const PERSONNE_COMPTE = /^compte:[A-Za-z0-9_-]{1,128}$/;

/**
 * Le relevé des confirmations de D3 (décision 3 de Julien : une seconde au 95e centile, et les confirmations ratées) : la
 * console le rend sur /api/sante, avec le jeton interne (console/src/lib/donnees/recopie.ts, Confirmations), et la veille le
 * cumule ici, sous la clé base_confirmations, rendu dans sli.confirmations. Le journal des conteneurs n'arrive pas chez
 * Cloudflare (02.12.2026) : c'est la seule lecture de ces mesures en production. Des nombres seulement.
 * Les bornes des seaux, en ms : celles de la console (un essai les compare). Le 95e centile se lit à la borne de son seau,
 * jamais au-delà du maximum : une borne haute, exacte au seuil de 1000 ms, qui est une borne.
 */
export const BORNES_CONFIRMATION_MS = Object.freeze([25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 600, 700, 800, 900, 1000, 1250, 1500, 2000, 3000, 5000, 7500, 10_000]);
const SEAUX_CONFIRMATION = BORNES_CONFIRMATION_MS.length + 1;
/** Les jours gardés : les 24 heures de surveillance, puis les 14 jours (deroules.md, section 13, étape 7). */
export const CONFIRMATIONS_JOURS = 14;
// Les relevés gardés à part pour un jour (un par démarrage de la console) ; au-delà, les plus vieux sont additionnés.
const INSTANCES_PAR_JOUR = 24;
const JOUR_MS = 86_400_000;
const jourUtc = (t) => new Date(t).toISOString().slice(0, 10);
const entierPositif = (x) => Number.isSafeInteger(x) && x >= 0;
// Les plafonds d'un relevé : bien au-delà de ce qu'une console fait en un jour, assez bas pour que le cumul reste exact.
const CONFIRMATIONS_MAX = 10_000_000;
const DUREE_MAX_MS = 10_000_000;

/** Un jour du relevé de la console, vérifié : { n, ratees, max_ms, seaux }, ou null. */
function jourDeConfirmations(j) {
  if (!j || typeof j !== "object" || typeof j.jour !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(j.jour)) return null;
  if (!entierPositif(j.n) || !entierPositif(j.ratees) || j.n > CONFIRMATIONS_MAX || j.ratees > CONFIRMATIONS_MAX) return null;
  if (!Array.isArray(j.seaux) || j.seaux.length !== SEAUX_CONFIRMATION || !j.seaux.every(entierPositif)) return null;
  if (j.seaux.reduce((a, b) => a + b, 0) !== j.n) return null;
  const max = j.n === 0 ? null : j.max_ms;
  if (max !== null && !(typeof max === "number" && Number.isFinite(max) && max >= 0 && max <= DUREE_MAX_MS)) return null;
  if (j.n > 0) {
    // Le maximum tombe dans le plus haut seau non vide, comme la console le range : sinon le 95e centile, borné par lui, ment.
    if (max === null) return null;
    const i = j.seaux.findLastIndex((x) => x > 0);
    if ((i > 0 && max <= BORNES_CONFIRMATION_MS[i - 1]) || (i < BORNES_CONFIRMATION_MS.length && max > BORNES_CONFIRMATION_MS[i])) return null;
  }
  return { n: j.n, ratees: j.ratees, max_ms: max, seaux: [...j.seaux] };
}

/** La somme de deux relevés (null compte pour rien). */
function additionner(a, b) {
  if (!a || !b) {
    const x = a ?? b;
    return x ? { n: x.n, ratees: x.ratees, max_ms: x.max_ms, seaux: [...x.seaux] } : null;
  }
  const max = a.max_ms === null ? b.max_ms : b.max_ms === null ? a.max_ms : Math.max(a.max_ms, b.max_ms);
  return { n: a.n + b.n, ratees: a.ratees + b.ratees, max_ms: max, seaux: a.seaux.map((x, i) => x + b.seaux[i]) };
}

/**
 * Le cumul gardé dans l'objet, { [jour]: { instances: { [instance]: relevé }, anciens } }, après un relevé de la console.
 * La console compte depuis le démarrage de son processus, sous un identifiant tiré au hasard : un relevé de la même
 * instance remplace le précédent (jamais compté deux fois), celui d'une instance neuve (un redémarrage) s'ajoute. Un relevé
 * en retard sur celui gardé, mal formé, ou d'un jour hors d'hier à demain, est ignoré. Les jours d'avant-hier et plus vieux
 * ne changent plus : leurs relevés sont additionnés ; au-delà de CONFIRMATIONS_JOURS, oubliés.
 */
export function cumulerConfirmations(etat, releve, maintenant = Date.now()) {
  const e = structuredClone(etat && typeof etat === "object" ? etat : {});
  const hier = jourUtc(maintenant - JOUR_MS);
  const demain = jourUtc(maintenant + JOUR_MS);
  const plusVieux = jourUtc(maintenant - (CONFIRMATIONS_JOURS - 1) * JOUR_MS);
  // Seulement hier, aujourd'hui et demain : un jour bien écrit mais inexistant (2026-11-31) ne passe pas.
  const permis = new Set([hier, jourUtc(maintenant), demain]);
  const instance = releve?.instance;
  if (typeof instance === "string" && /^[A-Za-z0-9-]{1,64}$/.test(instance) && Array.isArray(releve.jours)) {
    for (const brut of releve.jours.slice(0, 4)) {
      const j = jourDeConfirmations(brut);
      if (!j || !permis.has(brut.jour)) continue;
      // Un jour gardé abîmé (sans `instances`, ou qui n'est pas un objet) est réparé : sinon chaque veille lèverait une
      // erreur ici, et sli.confirmations resterait vide pour toujours.
      let d = e[brut.jour];
      if (!d || typeof d !== "object") d = e[brut.jour] = { instances: {}, anciens: null };
      if (!d.instances || typeof d.instances !== "object") d.instances = {};
      const avant = d.instances[instance];
      if (avant && avant.n + avant.ratees > j.n + j.ratees) continue;
      d.instances[instance] = { ...j, vu: maintenant };
      const autres = Object.entries(d.instances).filter(([id]) => id !== instance).sort(([, a], [, b]) => a.vu - b.vu);
      for (const [id, x] of autres.slice(0, Math.max(0, autres.length + 1 - INSTANCES_PAR_JOUR))) {
        d.anciens = additionner(d.anciens, x);
        delete d.instances[id];
      }
    }
  }
  for (const [jour, d] of Object.entries(e)) {
    if (jour < plusVieux) delete e[jour];
    else if (jour < hier && Object.keys(d?.instances ?? {}).length) {
      e[jour] = { instances: {}, anciens: Object.values(d.instances).reduce(additionner, d.anciens ?? null) };
    }
  }
  return e;
}

/** Le 95e centile au rang le plus proche (comme scripts/seuil_confirmations.py), lu à la borne de son seau. */
function centile95(t) {
  if (!t?.n) return null;
  const rang = Math.ceil(0.95 * t.n);
  let vus = 0;
  for (let i = 0; i < t.seaux.length; i++) {
    vus += t.seaux[i];
    if (vus >= rang) return Math.min(BORNES_CONFIRMATION_MS[i] ?? Infinity, t.max_ms);
  }
  return t.max_ms;
}

const chiffresConfirmations = (t) => ({ n: t?.n ?? 0, p95_ms: centile95(t), max_ms: t?.max_ms ?? null, ratees: t?.ratees ?? 0 });
const totalDuJour = (d) => Object.values(d?.instances ?? {}).reduce(additionner, d?.anciens ?? null);

/** Les confirmations ratées de chaque jour gardé, { [jour]: nombre } : la veille compare deux relevés pour alerter. */
export function rateesParJour(etat) {
  return Object.fromEntries(Object.entries(etat ?? {}).map(([jour, d]) => [jour, totalDuJour(d)?.ratees ?? 0]));
}

/**
 * Ce que GET /admin/console/base montre (sli.confirmations) : chaque jour gardé, puis le cumul de tous (`depuis` : le
 * premier jour gardé). Le cumul sert au seuil : les 24 heures de surveillance passent minuit, et deux 95e centiles ne
 * s'additionnent pas.
 */
export function resumerConfirmations(etat) {
  const jours = Object.keys(etat ?? {}).sort();
  const totaux = jours.map((jour) => totalDuJour(etat[jour]));
  return {
    jours: jours.map((jour, i) => ({ jour, ...chiffresConfirmations(totaux[i]) })),
    cumul: { depuis: jours[0] ?? null, ...chiffresConfirmations(totaux.reduce(additionner, null)) },
  };
}

export const PAGE_ATTENTE = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="10">
<title>MEGGA</title>
<style>
  /* Les couleurs de la console (console/src/app/globals.css : --side, --bg, --ink, --muted ; sombre : « Nuit douce »). */
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f7f7fc; color: #1b1b2f;
    font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 360px; padding: 32px 28px; margin: 16px; border-radius: 28px; background: #ffffff; text-align: center; }
  h1 { margin: 0 0 8px; font-size: 22px; }
  p { margin: 0; color: #6a6a85; }
  @media (prefers-color-scheme: dark) {
    body { background: #15171c; color: #f2f3f5; }
    main { background: #0f1014; }
    p { color: #9aa0ab; }
  }
</style>
</head>
<body>
<main>
<h1>La console se réveille</h1>
<p>Elle sera prête dans un instant. Cette page se recharge toute seule.</p>
</main>
</body>
</html>
`;

/** La page d'attente : 503, en français, rien de technique ; le navigateur réessaie dans 10 secondes. */
export function pageAttente() {
  return new Response(PAGE_ATTENTE, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "retry-after": "10", "cache-control": "no-store" },
  });
}

/**
 * Ce que le conteneur reçoit pour le service normal : les variables du wrangler.jsonc, le mode invitation, la révision,
 * les secrets posés ; le jeton des routes internes (`interne`) ; l'adresse des e-mails seulement si l'objet sait les
 * intercepter (`courriel`).
 */
export function environnementConsole(env, { courriel = false, interne = null } = {}) {
  const manquants = SECRETS_REQUIS.filter((k) => !env[k]);
  if (manquants.length) throw new Error(`secrets manquants : ${manquants.join(", ")}`); // les noms seulement
  const e = { CONSOLE_INSCRIPTION: "invitation" };
  for (const k of [...VARIABLES, ...SECRETS_REQUIS, ...SECRETS_FACULTATIFS]) if (env[k]) e[k] = env[k];
  if (interne) e.INTERNE_TOKEN = interne;
  if (courriel && env.COURRIEL_EXPEDITEUR) e.COURRIEL_URL = `http://${HOTE_COURRIEL}/envoyer`;
  // Le commit déployé (wrangler deploy --tag) : l'image construite par Cloudflare ne le connaît pas. Remis au démarrage du
  // conteneur seulement : après « garder » (deployer-console.yml), le conteneur en marche garde celui de son démarrage
  // jusqu'au prochain (un gel puis un dégel, ou un « remplacer » ; vu au banc au lot 8) ; l'image reste celle du dernier
  // « remplacer » (relecture de la PR 301, point 10 ; docs/console-en-ligne.md).
  if (env.VERSION_PORTE?.tag) e.CONSOLE_REVISION = env.VERSION_PORTE.tag;
  return e;
}

/**
 * Le poids d'un corps que la console accepte (audit du 21.12.2026) : elle tourne dans un seul conteneur, et beaucoup de ses
 * routes lisent le corps en mémoire avant de juger qui l'envoie. 1 Mio partout (le plus gros JSON légitime, un logo en
 * base64, pèse 700 Ko) ; 26 Mio pour un message du clone et ses pièces (src/app/api/clone/messages/envoi.ts, CORPS_MAX).
 */
export const CORPS_MAX = 1024 * 1024;
export const CORPS_MAX_PIECES = 26 * 1024 * 1024;
// L'agent d'accueil (CopilotKit) reçoit à chaque tour le fil entier et son état : 4 Mio, le temps de mesurer ses plus gros
// corps réels. Derrière une session, un membre et le périmètre du client (lib/accueil.ts, accesAccueil).
export const CORPS_MAX_FIL = 4 * 1024 * 1024;
const AVEC_PIECES = /^\/api\/clone\/(?:messages|agents\/[1-9][0-9]{0,8}\/messages)$/;
const AVEC_FIL = /^\/api\/(?:copilotkit|accueil\/[a-z0-9][a-z0-9-]{0,62}\/copilotkit)(?:\/|$)/;
export const borneDuCorps = (chemin) => (AVEC_PIECES.test(chemin) ? CORPS_MAX_PIECES : AVEC_FIL.test(chemin) ? CORPS_MAX_FIL : CORPS_MAX);

/**
 * La requête, son corps borné : un poids annoncé au-delà de la borne est refusé sans rien lire (413) ; sans poids annoncé,
 * le corps est compté pendant qu'il passe et coupé à la borne (`depasse` le dit alors). Rend { refus } ou { requete, depasse }.
 */
export function borner(requete) {
  if (!requete.body) return { requete, depasse: () => false };
  const max = borneDuCorps(new URL(requete.url).pathname);
  const annonce = requete.headers.get("content-length");
  if (annonce !== null) {
    if (!/^[0-9]{1,15}$/.test(annonce) || Number(annonce) > max) return { refus: tropGrand() };
    return { requete, depasse: () => false };
  }
  // Une lecture (GET, HEAD) passe telle quelle : une requête GET ne se reconstruit pas avec un corps, et les routes de
  // lecture de la console n'en lisent aucun.
  if (requete.method === "GET" || requete.method === "HEAD") return { requete, depasse: () => false };
  let total = 0;
  let depasse = false;
  const compteur = new TransformStream({
    transform(morceau, controleur) {
      total += morceau.byteLength;
      if (total > max) {
        depasse = true;
        controleur.error(new Error("corps trop grand"));
      } else controleur.enqueue(morceau);
    },
  });
  return { requete: new Request(requete, { body: requete.body.pipeThrough(compteur), duplex: "half" }), depasse: () => depasse };
}

const tropGrand = () => new Response("trop grand", { status: 413, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

/** La requête telle que la console la reçoit : vers le conteneur, x-forwarded-for écrit par Cloudflare seulement. */
export function versConsole(requete) {
  const origine = new URL(requete.url);
  const url = new URL(requete.url);
  url.protocol = "http:";
  url.host = "container";
  const transmise = new Request(url, requete);
  transmise.headers.delete("host");
  // Le jeton des routes internes ne vient jamais d'Internet : retiré, quoi que le visiteur envoie.
  transmise.headers.delete("x-megga-interne");
  const ip = requete.headers.get("cf-connecting-ip");
  if (ip) transmise.headers.set("x-forwarded-for", ip);
  else transmise.headers.delete("x-forwarded-for"); // jamais celle du client
  // La ville que Cloudflare a déduite de l'adresse (docs/clone-agent/24) : la console la montre avec l'appareil connecté et la
  // garde avec la session, jamais l'adresse elle-même. Encodée (une ville a des accents), écrite par Cloudflare seulement.
  const ville = requete.cf?.city;
  if (typeof ville === "string" && ville) transmise.headers.set("x-megga-ville", encodeURIComponent(ville.slice(0, 80)));
  else transmise.headers.delete("x-megga-ville");
  transmise.headers.set("x-forwarded-host", origine.host);
  transmise.headers.set("x-forwarded-proto", origine.protocol.replace(/:$/, ""));
  return transmise;
}

/** Une réponse de l'amorce (console/amorce/amorce.mjs, Sante) : la base se prépare, la console ne sert pas encore. */
const deLAmorce = (r) => r.headers.has("x-megga-amorce");

/** L'objet qui fait tourner le conteneur de la console, avec les outils de la base des cellules. */
export class ConsoleConteneur extends Conteneur {
  static famille = "console";
  static juridiction = "eu";
  // Next écoute sur 3000 et répond sur /api/sante ; pendant la préparation de la base, l'amorce y répond 503.
  static port = 3000;
  static cheminSante = "/api/sante";
  static horsOptionB = "la console n'est pas sur l'option B : aucune base où tourner (Neon est retiré)";

  /** Ce qu'une visite attend la console au démarrage (les essais le raccourcissent). */
  attenteMs = ATTENTE_VISITE_MS;

  /** Aucun secret ne se range dans l'objet de la console : ni l'adresse d'une base (Neon est retiré), ni autre chose. */
  secretsPermis() {
    return [];
  }

  /**
   * Les adresses Neon que la console garde : celles de son stockage (D9, avant le retrait de Neon), et CONSOLE_BASE_URL, un
   * secret du Worker resté posé (jamais remis au conteneur). Leurs noms seulement : activerOptionB refuse sans base_vide.
   * Avec base_vide, celles du stockage sont effacées ; le secret du Worker s'efface à part (wrangler secret delete).
   */
  async adressesNeonGardees() {
    return [...(await super.adressesNeonGardees()), ...(this.env.CONSOLE_BASE_URL ? ["CONSOLE_BASE_URL"] : [])];
  }

  /**
   * L'export chiffré (exporterSiDu, emprunté, l'appelle) : celui des cellules, demandé à /interne/exporter. Jamais sous le
   * gel : le conteneur allumé peut être celui d'un service, qui ne sert pas cette route (relecture de la PR 301, point 14).
   */
  async exporter(genre = "quotidien", maintenant = Date.now()) {
    if (await this.gel()) throw new Error("console gelée : l'export attend le dégel");
    return exporterDUneCellule.call(this, genre, maintenant);
  }

  /**
   * L'environnement du service normal (Conteneur.lancerConteneur l'appelle, sur l'option B seulement, juste avant de lancer
   * le conteneur). Le jeton des routes internes est exigé : l'export, l'arrêt doux.
   */
  async environnement() {
    return environnementConsole(this.env, { courriel: await this.intercepterCourriels(), interne: await this.jeton() });
  }

  /**
   * L'adresse des e-mails vit autant que le conteneur : posée avant son démarrage (environnement), jamais deux fois. Un échec
   * ne coupe pas la console, seulement ses e-mails.
   */
  async intercepterCourriels() {
    const sortant = this.env.COURRIEL ? this.ctx.exports?.CourrielSortant : undefined;
    if (this.env.COURRIEL && !sortant) console.error("courriels : l'entrée CourrielSortant manque");
    if (!sortant) return false;
    return this.ctx.container.interceptOutboundHttp(HOTE_COURRIEL, sortant({ props: {} })).then(
      () => true,
      (e) => (console.error("courriels : interception impossible :", String(e?.name ?? "erreur")), false),
    );
  }

  /**
   * Le démarrage de l'option B (Conteneur.demarrerRecopie : le bail, la réserve, les exports), puis le chemin du registre
   * d'effacements (D6, phase 6, lot 4) : http://effacements.megga.internal, que la console appelle avant d'effacer un compte
   * (src/lib/donnees/recopie.ts, inscrireEffacement). Ses props ne portent que le bail de ce démarrage, posé par l'objet,
   * jamais le secret. Sans ce chemin, la console tourne, mais refuse toute suppression de compte (503) : l'alerte le dit.
   */
  async demarrerRecopie(c, env) {
    await super.demarrerRecopie(c, env);
    const bail = (await this.recopie().charger()).bail?.id;
    const sortant = this.ctx.exports?.EffacementsSortant;
    try {
      if (!sortant || !bail) throw new Error(sortant ? "aucun bail" : "l'entrée EffacementsSortant manque");
      await c.interceptOutboundHttp(HOTE_EFFACEMENTS, sortant({ props: { bail } }));
    } catch (e) {
      await this.noterAlerte("recopie_effacements", `registre d'effacements injoignable du conteneur : ${String(e?.message ?? e?.name ?? "erreur").slice(0, 120)}`);
    }
  }

  /**
   * D6 : une demande d'effacement d'un compte, venue du conteneur (EffacementsSortant), inscrite au registre de l'objet
   * (porte/src/effacements.js : une empreinte HMAC à clé, jamais l'identifiant) avant l'effacement dans la base, comme
   * AgentClient.effacerPersonne. Seulement pour le bail en service du service normal : un conteneur périmé, ou un service à
   * part, n'inscrit rien. Rend { ok, nouvelle } ou { ok: false, code }.
   */
  async inscrireEffacement({ bail, personne } = {}) {
    if (typeof personne !== "string" || !PERSONNE_COMPTE.test(personne)) return { ok: false, code: "forme" };
    const r = this.recopie();
    const e = await r.charger();
    if (!r.bailValide(bail) || e.bail?.service !== "normal") return { ok: false, code: "bail" };
    const { nouvelle } = await this.registre().inscrire(personne);
    const n = await this.registre().nombre();
    if (n >= EFFACEMENTS_ALERTE && n % 1000 === 0) await this.noterAlerte("base_effacements", `${n} comptes au registre d'effacements`);
    // Jamais la personne ni son empreinte au journal : un compte, et la taille du registre.
    console.log(JSON.stringify({ evt: "console_effacement", nouvelle, registre: n }));
    return { ok: true, nouvelle };
  }

  /**
   * La console est vérifiée (/api/sante) au démarrage seulement : tant que le conteneur tourne et qu'il a répondu une fois,
   * les requêtes lui vont directement, sans un aller-retour de plus chacune (sous l'option B, /api/sante interroge aussi
   * Litestream). Sinon, le démarrage de Conteneur : un arrêt doux en cours va au bout d'abord.
   */
  pret() {
    const c = this.ctx.container;
    if (this.repond && c?.running && !this.arret) return c.setInactivityTimeout(INACTIVITE_MS);
    this.repond = false;
    this.demarrage ??= (async () => {
      if (this.arret) await this.arret;
      await this.demarrer();
      this.repond = true;
    })().finally(() => (this.demarrage = undefined));
    return this.demarrage;
  }

  /** Prête pour une visite dans le temps qu'on lui laisse ? Sinon le démarrage continue, et la visite voit la page d'attente. */
  async pretPourUneVisite() {
    const demarrage = this.pret();
    let minuterie;
    const delai = new Promise((ok) => {
      minuterie = setTimeout(() => ok("attente"), this.attenteMs);
    });
    try {
      const issue = await Promise.race([demarrage.then(() => "pret", (e) => ({ erreur: e })), delai]);
      if (issue === "pret") return true;
      if (issue === "attente") {
        this.ctx.waitUntil?.(Promise.resolve(demarrage).catch(() => {}));
        console.error("la console ne répond pas encore");
      } else console.error("la console ne démarre pas :", String(issue.erreur?.message ?? issue.erreur).slice(0, 200));
      return false;
    } finally {
      clearTimeout(minuterie);
    }
  }

  async fetch(requete) {
    this.activite = Date.now();
    // Sous le gel (une personne, une restauration) ou pendant un arrêt doux : la page d'attente pour tous.
    if ((await this.gel()) || this.arret) return pageAttente();
    // Un corps trop lourd est refusé avant tout : il ne réveille pas la console.
    const bornee = borner(requete);
    if (bornee.refus) return bornee.refus;
    if (!(await this.pretPourUneVisite())) return pageAttente();
    let r;
    try {
      r = await this.ctx.container.getTcpPort(this.constructor.port).fetch(versConsole(bornee.requete));
    } catch (e) {
      // Un corps coupé à la borne : la console n'y est pour rien, elle répond toujours.
      if (bornee.depasse()) return tropGrand();
      this.repond = false; // la prochaine requête revérifie la console avant de lui transmettre
      console.error("la console ne répond pas :", String(e?.message ?? e).slice(0, 200));
      return pageAttente();
    }
    // L'amorce répond pendant la préparation de la base (un conteneur relancé entre deux requêtes) : sa raison ne sort pas.
    if (deLAmorce(r)) {
      await r.body?.cancel();
      this.repond = false;
      return pageAttente();
    }
    return r;
  }

  /**
   * Avant SIGTERM (l'arrêt doux, porte/src/arret.js) : la console ferme ses flux longs (CopilotKit) et finit ses requêtes
   * en cours (console/amorce/interne.mjs), pour que Next sorte et que Litestream fasse sa dernière recopie dans les délais.
   */
  async vider() {
    const r = await this.ctx.container.getTcpPort(this.constructor.port).fetch("http://container/interne/vider", {
      method: "POST",
      headers: { "x-megga-interne": await this.jeton() },
      signal: AbortSignal.timeout(VIDER_MS),
    });
    const d = await r.json().catch(() => null);
    if (d) console.log(JSON.stringify({ evt: "console_vider", statut: r.status, en_cours: d.en_cours ?? null, fermes: d.fermes ?? null, restants: d.restants ?? null, ms: d.ms ?? null }));
    await this.releverAvantArret().catch(() => null);
  }

  /**
   * Le dernier relevé des confirmations, juste avant SIGTERM : le compte vit dans le processus de la console, et les
   * requêtes en cours viennent de finir. Tout arrêt doux dont la console a répondu à /interne/vider passe ici (le gel, une
   * restauration, un retour arrière, un redémarrage) ; un vidage en échec saute ce relevé. Seulement le service normal de l'option B ; le temps qu'il prend est borné par SANTE_MS.
   */
  async releverAvantArret() {
    const r = this.recopie();
    if (!(await r.active()) || (await r.charger()).bail?.service !== "normal") return null;
    return this.releverBase(Date.now(), { seulementConfirmations: true });
  }

  /** L'arrêt doux de Conteneur ; la prochaine requête revérifie la console. Chronométré dans le journal. */
  arreterEnDouceur(raison) {
    this.repond = false;
    const deja = Boolean(this.arret);
    const p = super.arreterEnDouceur(raison);
    if (!deja) {
      p.then(
        (r) => r?.tournait && console.log(JSON.stringify({ evt: "console_arret", raison, doux: r.doux, vide_ms: r.vide_ms, arret_ms: r.arret_ms })),
        () => {},
      );
    }
    return p;
  }

  /**
   * Un redémarrage : à l'alarme, en douceur. Jamais sous le gel ni pendant une restauration : ce qui tourne alors est un
   * service que l'alarme mène. Rend vrai si un redémarrage est demandé.
   */
  async redemarrer() {
    if (!this.ctx.container?.running) return false;
    if ((await this.gel()) || (await this.restaurationEnCours())) return false;
    await this.ctx.storage.put("a_redemarrer", true);
    await this.ctx.storage.setAlarm(Date.now());
    return true;
  }

  /** Le déclencheur, toutes les 5 minutes : l'alarme de la veille est toujours posée (Cloudflare en abandonne une après six échecs). */
  async veillerBase() {
    const a = await this.ctx.storage.getAlarm();
    if (a) return { alarme: a };
    const t = Date.now() + 1000;
    await this.ctx.storage.setAlarm(t);
    return { alarme: t };
  }

  /**
   * L'alarme : une restauration en cours d'abord (les outils de la base la mènent) ; sous le gel, rien
   * d'autre ; sinon la veille (D5). Elle se repose toujours : 4 minutes, plus tôt après un échec.
   */
  async alarm() {
    try {
      if (await this.avancerRestauration()) return;
    } catch (e) {
      await this.noterAlerte("recopie_restauration", e);
      if (await this.restaurationEnCours()) {
        await this.ctx.storage.setAlarm(Date.now() + SUIVI_SERVICE_MS);
        return;
      }
    }
    if (await this.gel()) {
      await this.ctx.storage.setAlarm(Date.now() + VEILLE_MS);
      return;
    }
    let prochaine = VEILLE_MS;
    try {
      await this.veiller();
      await this.ctx.storage.delete("echecs_veille");
    } catch (e) {
      await this.noterAlerte("veille", e);
      const n = ((await this.ctx.storage.get("echecs_veille").catch(() => 0)) ?? 0) + 1;
      await this.ctx.storage.put("echecs_veille", n).catch(() => {});
      prochaine = REESSAIS_VEILLE_MS[Math.min(n, REESSAIS_VEILLE_MS.length) - 1];
    }
    await this.ctx.storage.setAlarm(Date.now() + prochaine).catch(() => {});
    // Une restauration demandée pendant ce passage : elle n'attend pas la veille.
    if (await this.restaurationEnCours().catch(() => false)) await this.ctx.storage.setAlarm(Date.now() + 1000);
  }

  /**
   * Un passage de la veille : le redémarrage demandé, puis la console allumée (relancée si elle s'est arrêtée : un
   * déploiement, une panne, la plateforme qui la déplace) ; l'écart de recopie, l'export du jour, la suppression des
   * lignées abandonnées, les alertes de la base. Hors de l'option B, pret() lève (Conteneur.lancerConteneur, avec l'alerte
   * HORS_OPTION_B) : la veille s'arrête là, et l'alarme se repose plus tôt.
   */
  async veiller(maintenant = Date.now()) {
    if (await this.ctx.storage.get("a_redemarrer")) {
      // Les confirmations depuis la dernière veille sont relevées dans l'arrêt doux, juste avant SIGTERM (vider).
      await this.arreterEnDouceur("redémarrage");
      await this.ctx.storage.delete("a_redemarrer");
    }
    await this.pret();
    await this.oublierNeon().catch(() => {});
    await this.releverBase(maintenant).catch(() => null);
    // Une console qui ne répond plus au relevé (un conteneur relancé par la plateforme avec le même bail refuse faute de
    // secret) est revérifiée tout de suite : pret() passe par le démarrage, qui voit le refus et relance avec un bail
    // neuf, au lieu d'attendre une visite (D5 ; relecture de la PR 301, point 3).
    if (!this.repond) await this.pret();
    await this.exporterSiDu(maintenant).catch(() => null);
    await this.purgerLignees(maintenant).catch(() => null);
    await this.evaluerBase(maintenant).catch(() => null);
  }

  /**
   * L'écart de recopie, lu sur /api/sante (base.ecart_s, console/src/lib/donnees/recopie.ts) : les SLI de la base pour ses
   * alertes (porte/src/alertes.js, alertesDeLaBase), comptés par jour ; avec lui, le relevé des confirmations de D3
   * (cumulerConfirmations), rendu dans sli.confirmations. Une lecture ratée compte comme telle. Avec le jeton
   * interne : sans lui, la santé ne rend pas l'état de la recopie (elle est ouverte à Internet). Une console qui ne répond
   * pas, ou dont l'amorce répond à sa place, n'est plus tenue pour prête : la prochaine demande la revérifie.
   */
  async releverBase(maintenant = Date.now(), { seulementConfirmations = false } = {}) {
    const c = this.ctx.container;
    if (!c?.running) return null;
    let ecart = null;
    let releve = null;
    try {
      const r = await c.getTcpPort(this.constructor.port).fetch(`http://container${this.constructor.cheminSante}`, {
        headers: { "x-megga-interne": await this.jeton() },
        signal: AbortSignal.timeout(SANTE_MS),
      });
      if (!r.ok || deLAmorce(r)) this.repond = false;
      const d = await r.json().catch(() => null);
      const e = d?.base?.ecart_s;
      if (r.ok && typeof e === "number" && Number.isFinite(e) && e >= 0) ecart = e;
      if (r.ok && !deLAmorce(r)) releve = d?.confirmations ?? null;
    } catch {
      // une lecture ratée : la console ne répond pas
      this.repond = false;
    }
    // Le relevé des confirmations (D3), cumulé : une erreur ici ne coûte que ce relevé, jamais celui de l'écart.
    let confirmations = null;
    try {
      const garde = await this.ctx.storage.get("base_confirmations");
      const cumul = cumulerConfirmations(garde, releve, maintenant);
      confirmations = resumerConfirmations(cumul);
      const avant = rateesParJour(garde);
      await this.ctx.storage.put("base_confirmations", cumul);
      // Une confirmation ratée (un geste qui a reçu 503) : une alerte à chaque hausse du compte du jour, jamais à chaque
      // veille. Notée après l'écriture du cumul : un cumul qui n'a pas pu s'écrire refera la même comparaison.
      for (const [jour, n] of Object.entries(rateesParJour(cumul))) {
        const hausse = n - (avant[jour] ?? 0);
        if (hausse > 0) await this.noterAlerte("recopie_confirmations", `${n} confirmation(s) ratée(s) le ${jour} (${hausse} de plus)`);
      }
    } catch (e) {
      console.error("relevé des confirmations :", String(e?.name ?? "erreur"));
    }
    // Avant un arrêt doux (releverAvantArret) : les confirmations seulement ; l'écart reste à la veille, une fois par passage.
    if (seulementConfirmations) return null;
    const jour = new Date(maintenant).toISOString().slice(0, 10);
    const avant = await this.ctx.storage.get("base_sli");
    const e0 = avant?.jour === jour ? (avant.ecart_recopie_s ?? {}) : {};
    const sli = {
      jour,
      quand: maintenant,
      ecart_recopie_s: {
        actuel: ecart,
        p95: null,
        max: ecart === null ? (e0.max ?? null) : Math.max(e0.max ?? 0, ecart),
        echantillons: (e0.echantillons ?? 0) + (ecart === null ? 0 : 1),
        rates: (e0.rates ?? 0) + (ecart === null ? 1 : 0),
      },
      confirmations,
    };
    await this.ctx.storage.put("base_sli", sli);
    return sli;
  }

  /**
   * L'invitation d'un superadmin (npm run admin:inviter, en ligne) : créée par la console elle-même, dans sa base, par sa
   * route interne. Rend le lien, à remettre à la personne ; le journal de l'objet n'en garde ni l'adresse ni le lien.
   */
  async inviter(courriel) {
    if (typeof courriel !== "string" || !courriel || courriel.length > 254) throw new Error("courriel : une adresse est attendue");
    if (await this.gel()) throw new Error("console gelée : l'invitation attend le dégel");
    // Une minute au plus pour que la console soit prête (attenteMs), puis 30 s pour l'invitation ; la commande attend
    // 150 s : jamais une invitation créée après qu'elle a renoncé (relecture de la PR 301, point 13).
    if (!(await this.pretPourUneVisite())) throw new Error("la console démarre : réessayer dans une minute");
    const r = await this.ctx.container.getTcpPort(this.constructor.port).fetch("http://container/interne/inviter", {
      method: "POST",
      headers: { "x-megga-interne": await this.jeton(), "content-type": "application/json" },
      body: JSON.stringify({ courriel }),
      signal: AbortSignal.timeout(INVITER_MS),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || typeof d.lien !== "string") {
      await this.auditer("inviter", `refusé (${r.status})`);
      throw new Error(String(d.erreur ?? `invitation refusée par la console (${r.status})`).slice(0, 200));
    }
    await this.auditer("inviter", "invitation superadmin créée");
    return { lien: d.lien };
  }

  /**
   * L'état de la base, et l'heure de la prochaine alarme : la veille est-elle posée ? Les confirmations se relisent au
   * cumul gardé, pas à la photo de la dernière veille : le relevé d'avant un arrêt doux s'y voit aussi pendant un gel.
   */
  async base() {
    const etat = await super.base();
    const garde = await this.ctx.storage.get("base_confirmations");
    if (garde) etat.sli = { ...(etat.sli ?? {}), confirmations: resumerConfirmations(garde) };
    return { ...etat, alarme: (await this.ctx.storage.getAlarm()) ?? null };
  }
}
emprunterOutilsDeLaBase(ConsoleConteneur);

const texte = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max;
const statut = (s) => new Response(null, { status: s });

/**
 * Un e-mail de la console : POST /envoyer { a, sujet, texte, html? }, envoyé par la liaison COURRIEL, de l'adresse
 * COURRIEL_EXPEDITEUR (la seule que la liaison permet), au nom de MEGGA. 204 envoyé ; 400 mal formé ; 502 refusé. Le
 * journal ne garde jamais l'adresse ni le contenu.
 */
export async function envoyerCourriel(requete, env) {
  if (requete.method !== "POST" || new URL(requete.url).pathname !== "/envoyer") return statut(404);
  if (!env.COURRIEL || !env.COURRIEL_EXPEDITEUR) return statut(503);
  const m = await requete.json().catch(() => null);
  if (!texte(m?.a, 254) || !/^[^\s@,;:<>()"[\]\\]+@[^\s@,;:<>()"[\]\\]+\.[^\s@,;:<>()"[\]\\]+$/.test(m.a) || !texte(m.sujet, 200) || !texte(m.texte, 10_000)) return statut(400);
  if (m.html !== undefined && !texte(m.html, 50_000)) return statut(400);
  try {
    await env.COURRIEL.send({
      to: m.a,
      from: { email: env.COURRIEL_EXPEDITEUR, name: "MEGGA" },
      subject: m.sujet,
      text: m.texte,
      ...(m.html ? { html: m.html } : {}),
    });
  } catch (e) {
    console.error("courriel refusé :", String(e?.code ?? e?.name ?? "erreur").slice(0, 60)); // jamais le message : il peut citer l'adresse
    return statut(502);
  }
  return statut(204);
}

/**
 * Ce que le conteneur appelle à http://effacements.megga.internal (et lui seul, avec le bail de son démarrage dans les
 * props) : POST /inscrire { personne }, une demande d'effacement d'un compte, au registre de l'objet avant l'effacement (D6).
 * 200 inscrite ; 400 mal formée ; 403 un autre bail ou un autre service ; 503 l'objet injoignable.
 */
export async function inscrireAuRegistre(requete, objet, props) {
  if (requete.method !== "POST" || new URL(requete.url).pathname !== "/inscrire") return statut(404);
  const corps = await requete.json().catch(() => null);
  let r;
  try {
    r = await objet.inscrireEffacement({ bail: props?.bail, personne: corps?.personne });
  } catch (e) {
    console.error("registre d'effacements : objet injoignable :", String(e?.name ?? "erreur"));
    return statut(503);
  }
  if (!r?.ok) return statut(r?.code === "forme" ? 400 : 403);
  return Response.json({ nouvelle: Boolean(r.nouvelle) });
}

export class EffacementsSortant extends WorkerEntrypoint {
  fetch(requete) {
    return inscrireAuRegistre(requete, objetConsole(this.env), this.ctx.props);
  }
}

/** Ce que le conteneur appelle à http://courriel.interne (et lui seul : l'adresse n'existe que pour lui). */
export class CourrielSortant extends WorkerEntrypoint {
  fetch(requete) {
    return envoyerCourriel(requete, this.env);
  }
}

/**
 * Les fichiers de construction de Next (/_next/static/…) : leur nom change à chaque construction et la console les sert
 * « immutable ». Gardés au bord de Cloudflare, ils ne traversent le conteneur qu'une fois par construction.
 */
export function estStatique(requete) {
  return requete.method === "GET" && new URL(requete.url).pathname.startsWith("/_next/static/");
}

/**
 * Les deux adresses de la console (décision de Julien du 22.11.2026) : console.megga.ai (BETTER_AUTH_URL) est réservée à
 * MEGGA, app.megga.ai (APP_URL) porte toute la partie client. Le même conteneur sert les deux ; ce tri en amont envoie
 * chacun à la bonne adresse :
 *  - sur l'admin, l'espace client (/accueil, /clone et leur API) part sur app.megga.ai ;
 *  - sur l'espace client, l'admin (/admin et son API) part sur console.megga.ai, sauf la page d'une invitation, qu'un
 *    client ouvre depuis son lien sur l'une ou l'autre adresse, et les routes de Mon compte (/api/admin/compte).
 * Le chemin est comparé tel quel et décodé ; la redirection garde l'écriture reçue. Les exceptions se lisent sur le chemin
 * tel quel : une écriture encodée part sur l'admin.
 * Une redirection (308, la méthode gardée), ou null pour transmettre. Sans APP_URL, rien ne change.
 */
export function aiguiller(requete, env) {
  let app, admin;
  try {
    app = new URL(env.APP_URL);
    admin = new URL(env.BETTER_AUTH_URL);
  } catch {
    return null;
  }
  const url = new URL(requete.url);
  const chemin = url.pathname;
  const dans = (c, racine) => c === racine || c.startsWith(`${racine}/`);
  const formes = formesDuChemin(chemin);
  const sous = (racine) => formes.some((c) => dans(c, racine));
  const vers = (cible) => Response.redirect(`${cible.origin}${chemin}${url.search}`, 308);
  if (url.host === admin.host && (sous("/accueil") || sous("/api/accueil") || sous("/clone") || sous("/api/clone"))) return vers(app);
  // Restent ouverts sur app : la page d'une invitation, et les routes de Mon compte (nom, photo, mot de passe, appareils),
  // que l'espace client appelle depuis sa page Compte.
  const ouvert = ["/admin/invitation", "/api/admin/invitation", "/api/admin/compte"].some((racine) => dans(chemin, racine));
  if (url.host === app.host && !ouvert && (sous("/admin") || sous("/api/admin"))) return vers(admin);
  return null;
}

/** Un chemin tel quel, puis décodé ; un encodage invalide laisse la forme brute seule. */
function formesDuChemin(chemin) {
  try {
    return [chemin, decodeURIComponent(chemin)];
  } catch {
    return [chemin];
  }
}

/**
 * Un chemin interne (/interne/…) : jamais transmis depuis Internet (R71). Lu tel quel et décodé, les barres doublées
 * comptées pour une, sans tenir compte de la casse : aucune écriture détournée ne passe.
 */
export function cheminInterne(chemin) {
  return formesDuChemin(chemin).some((c) => /^\/+interne(\/|$)/i.test(c.replace(/\\/g, "/")));
}

/**
 * La politique d'une image SVG ou d'un document XML, quel que soit son chemin (sous-lot 26.1 du plan 26) : ni script, ni
 * cadre, ni requête, même ouverte à part. Next sert un fichier de public/ d'après son chemin décodé, quand sa propre règle
 * (next.config.ts, « /logos/:fichier ») compare le chemin encodé : « /logos%2Fx.svg » lui échappe, pas à ce Worker, qui
 * juge sur le type que le navigateur lira.
 */
export const POLITIQUE_SVG = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; sandbox";
/** Une image SVG ou un XML (« application/xml », « text/xml », « …+xml ») ; jamais un document Word (« …wordprocessingml… »). */
export const TYPE_SVG_XML = /^image\/svg\+xml\b|^(?:application|text)\/(?:[\w.+-]+\+)?xml\b/i;
export function avecPolitiqueSvg(r) {
  if (!TYPE_SVG_XML.test(r.headers.get("content-type") ?? "")) return r;
  const entetes = new Headers(r.headers);
  // Une politique propre à la route, déjà en bac à sable, reste la sienne.
  if (!/sandbox/i.test(r.headers.get("content-security-policy") ?? "")) entetes.set("content-security-policy", POLITIQUE_SVG);
  entetes.set("x-content-type-options", "nosniff");
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: entetes });
}

const objetConsole = (env) => env.CONSOLE.jurisdiction("eu").getByName(NOM);

async function versObjet(requete, env) {
  try {
    return avecPolitiqueSvg(await objetConsole(env).fetch(requete));
  } catch (e) {
    console.error("objet de la console injoignable :", String(e?.message ?? e).slice(0, 200));
    return pageAttente();
  }
}

const brut = (t, status = 200) => new Response(t, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
const json = (v, status = 200) => Response.json(v, { status, headers: { "cache-control": "no-store" } });
const autorise = (requete, env) => Boolean(env.ADMIN_TOKEN) && egal((requete.headers.get("authorization") ?? "").replace(/^Bearer /, ""), env.ADMIN_TOKEN);

/**
 * L'administration de la console (jeton ADMIN_TOKEN de ce Worker, jamais celui de la porte) :
 *   GET  /admin/console/base                    l'état de la base : gel, recopie de l'option B (sans secret), versions, alertes
 *   POST /admin/console/base/geler {raison}     le gel puis l'arrêt doux : la page d'attente pour tous
 *   POST /admin/console/base/degeler | acquitter
 *   POST /admin/console/base/activer [{base_vide}]   la naissance de la console sur l'option B (Conteneur.activerOptionB) :
 *                                               refusée sous le gel, ou avec une adresse Neon gardée sans base_vide ;
 *                                               base_vide sans X-Megga-Qui : 400
 *   POST /admin/console/base/restaurer {quand} | {export, cle_donnees}
 *   POST /admin/console/base/exporter {genre}
 *   GET  /admin/console/base/exports[/<genre>/<nom>]   la liste des exports, ou l'en-tête d'un export (jamais son contenu)
 *   POST /admin/console/inviter {courriel}      l'invitation d'un superadmin (npm run admin:inviter) : rend le lien
 */
async function administrer(requete, env, url) {
  if (!autorise(requete, env)) return brut("refusé", 401);
  const objet = objetConsole(env);
  const chemin = url.pathname.slice(PREFIXE_ADMIN.length);
  if (chemin === "/inviter") {
    if (requete.method !== "POST") return brut("méthode", 405);
    const attendre = await codeDeCeDeploiement(env, objet);
    if (attendre) return attendre;
    return inviter(requete, objet);
  }
  const m = chemin.match(/^\/base(?:\/(geler|degeler|acquitter|activer|restaurer|exporter|exports)(\/.*)?)?$/);
  if (!m) return brut("introuvable", 404);
  return baseConsole(requete, env, objet, m[1] ?? "", m[2] ?? "");
}

/**
 * Après un déploiement, l'objet garde un moment l'ancien code : une action attend qu'il ait celui de ce Worker (409 sinon).
 * Pour toutes les actions, l'invitation comprise (relecture de la PR 301, point 7).
 */
async function codeDeCeDeploiement(env, objet) {
  const versions = await objet.versions();
  const ici = env.VERSION_PORTE?.id ?? null;
  if (ici && versions.porte !== ici) return json({ erreur: "l'objet n'a pas encore le code de ce déploiement : réessayer (jusqu'à cinq minutes)", objet: versions.porte, worker: ici }, 409);
  return null;
}

async function inviter(requete, objet) {
  const corps = await requete.json().catch(() => null);
  try {
    return json(await objet.inviter(String(corps?.courriel ?? "")));
  } catch (e) {
    return json({ erreur: String(e?.message ?? e).slice(0, 200) }, 409);
  }
}

/**
 * La base de la console : son état, le gel et le dégel, la restauration, les exports. Avant d'agir, l'objet
 * doit tourner le code de ce déploiement : après un déploiement, il garde un moment l'ancien.
 */
async function baseConsole(requete, env, objet, action, suite) {
  if (action !== "exports" && suite) return brut("introuvable", 404);
  if (!action) return requete.method === "GET" ? json(await objet.base()) : brut("méthode", 405);
  if (action === "exports") return requete.method === "GET" ? exportsConsole(env, objet, suite) : brut("méthode", 405);
  if (requete.method !== "POST") return brut("méthode", 405);
  const attendre = await codeDeCeDeploiement(env, objet);
  if (attendre) return attendre;
  // Chaque action d'administration entre au journal de la console (plan, 5.10) ; le journal ne bloque jamais l'action.
  const auditer = (quoi, resultat) => objet.auditer(quoi, resultat).catch(() => {});
  const essayer = async (quoi, f) => {
    try {
      return json(await f());
    } catch (e) {
      await auditer(quoi, `refusé : ${String(e?.message ?? e)}`);
      return json({ erreur: String(e?.message ?? e).slice(0, 200) }, 409);
    }
  };
  if (action === "degeler") {
    return essayer("dégeler", async () => {
      const r = await objet.degeler();
      await auditer("dégeler", r.degele ? "dégelée" : "pas gelée");
      return r;
    });
  }
  if (action === "acquitter") {
    const r = await objet.acquitter();
    await auditer("acquitter", `${r.acquittees} alerte(s)`);
    return json(r);
  }
  let corps = {};
  try {
    corps = (await requete.json()) ?? {};
  } catch {
    // un gel sans raison écrite
  }
  if (action === "activer") {
    // base_vide : une personne nommée confirme (X-Megga-Qui), comme à la porte ; sinon refusé, au journal.
    const qui = quiValide(requete.headers.get("x-megga-qui"));
    if (corps.base_vide === true && !qui) {
      await auditer("activer", "refusé : base_vide sans X-Megga-Qui");
      return json({ erreur: "base_vide : nommer qui confirme (X-Megga-Qui)" }, 400);
    }
    return essayer("activer", () => objet.activerOptionB(qui, { base_vide: corps.base_vide === true }));
  }
  if (action === "restaurer") {
    if (corps.quand !== undefined) {
      const quand = typeof corps.quand === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/.test(corps.quand) ? Date.parse(corps.quand) : NaN;
      if (!Number.isFinite(quand)) return json({ erreur: "quand : un instant ISO 8601 en UTC (2026-11-28T10:00:00Z)" }, 400);
      return essayer("restaurer", () => objet.restaurer({ quand }));
    }
    return essayer("restaurer", () => objet.restaurer({ export: String(corps.export ?? ""), cle_donnees: String(corps.cle_donnees ?? "") }));
  }
  if (action === "exporter") {
    const genre = String(corps.genre ?? "quotidien");
    return essayer("exporter", async () => {
      const r = await objet.exporter(genre);
      await auditer("exporter", `${genre}, ${r.octets ?? "?"} octets`);
      return r;
    });
  }
  const raison = String(corps.raison ?? "").slice(0, 200);
  const r = await objet.geler(raison);
  await auditer("geler", raison || "sans raison écrite");
  return json(r);
}

/**
 * Les exports de la console, lus dans le seau de sa juridiction : la liste (clés, tailles, heures), ou l'en-tête d'un
 * export, en clair et sans contenu, que noyau/sauvegarde.py cle-donnees ouvre avec la clé privée.
 */
async function exportsConsole(env, objet, suite) {
  const seau = env[LIAISONS.eu.exports];
  if (!seau) return json({ erreur: "seau des exports absent" }, 503);
  const incarnation = (await objet.base()).recopie?.incarnation;
  if (!incarnation) return json({ exports: [] });
  const dossier = dossierDe({ famille: ConsoleConteneur.famille, identifiant: NOM, incarnation });
  if (!suite) {
    const exports = [];
    for (const genre of ["quotidien", "mensuel"]) {
      let curseur;
      do {
        const l = await seau.list({ prefix: `${genre}/${dossier}/`, cursor: curseur, limit: 1000 });
        for (const o of l.objects) exports.push({ cle: `${genre}/${o.key.split("/").at(-1)}`, octets: o.size, quand: o.uploaded.toISOString() });
        curseur = l.truncated ? l.cursor : undefined;
      } while (curseur);
    }
    return json({ exports });
  }
  const m = /^\/(quotidien|mensuel)\/([0-9]{8}T[0-9]{6}Z-[0-9a-f]{16}\.export)$/.exec(suite);
  if (!m) return json({ erreur: "export inconnu" }, 404);
  const o = await seau.get(`${m[1]}/${dossier}/${m[2]}`, { range: { offset: 0, length: 16 * 1024 } });
  if (!o) return json({ erreur: "export inconnu" }, 404);
  const debut = new Uint8Array(await o.arrayBuffer());
  const fin = debut.indexOf(10, debut.indexOf(10) + 1);
  if (fin < 0) return json({ erreur: "en-tête illisible" }, 422);
  return new Response(debut.slice(0, fin + 1), { headers: { "content-type": "application/octet-stream", "cache-control": "no-store" } });
}

const worker = {
  /**
   * Les chemins internes refusés ; l'administration par jeton ; puis tout au conteneur unique de la console, en juridiction
   * UE ; les fichiers de construction, depuis le cache.
   */
  async fetch(requete, env, ctx) {
    const url = new URL(requete.url);
    if (cheminInterne(url.pathname)) return brut("introuvable", 404);
    if (url.pathname === PREFIXE_ADMIN || url.pathname.startsWith(`${PREFIXE_ADMIN}/`)) return administrer(requete, env, url);
    const redirection = aiguiller(requete, env);
    if (redirection) return redirection;
    const cache = globalThis.caches?.default;
    if (!cache || !estStatique(requete)) return versObjet(requete, env);
    const garde = await cache.match(requete);
    if (garde) return avecPolitiqueSvg(garde);
    const r = await versObjet(requete, env);
    if (r.status === 200 && /immutable/.test(r.headers.get("cache-control") ?? "")) ctx?.waitUntil(cache.put(requete, r.clone()));
    return r;
  },

  /** Le déclencheur (toutes les 5 minutes) : l'alarme de la veille est reposée si elle s'est perdue. */
  async scheduled(_controleur, env, ctx) {
    ctx.waitUntil(
      objetConsole(env)
        .veillerBase()
        .catch((e) => console.error("veille de la console :", String(e?.message ?? e).slice(0, 200))),
    );
  },
};

export default worker;
