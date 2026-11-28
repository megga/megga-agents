// L'objet d'un client : il démarre son conteneur, lui remet sa configuration et
// ses secrets, et lui transmet les webhooks. Un objet par client, dans la zone du
// client (juridiction UE ou États-Unis) ; son conteneur, contraint à la même zone.
//
// Les secrets propres au client (l'adresse de sa base) sont rangés dans le stockage
// de cet objet par la route d'administration, jamais relus vers l'extérieur.
// Ceux de MEGGA (clés des modèles, jeton et clé de l'app Meta) sont des secrets du Worker.
//
// L'atelier (lot 5) tourne de la même façon : un objet, un conteneur de la même image.
import { DurableObject } from "cloudflare:workers";
import { clientParId, incarnationDe, inscrireIncarnation } from "./annuaire.js";
import { ARRET_DOUX_MS, VIDER_MS, arreterEnDouceur } from "./arret.js";
import { CHEMIN_BASE, EtatRecopie, HOTE_EXPORTS, HOTE_RESERVE, LIAISONS, PROTOCOLE } from "./recopie.js";
import { releverSiDu } from "./releves.js";

const PORT = 8080;
const INACTIVITE_MS = 15 * 60 * 1000; // le conteneur s'endort après 15 minutes sans message
// Après un message, la porte demande au conteneur s'il a un rappel à venir (le tour a pu en créer un).
const VERIFICATION_MS = 90 * 1000;
// Pendant le gel (plan de la base chez Cloudflare, 5.6), les routes répondent 503 avec ce délai avant de réessayer.
const GEL_REESSAI_S = 60;
// Pendant le gel, chaque webhook est gardé sous sa propre clé, sans limite d'âge, jusqu'à ce nombre ; au-delà, 503, et
// Meta le renvoie plus tard. Une alerte à 100 (plan, 2.2). Revue de sécurité de la phase 1, constat 3.
const GEL_GARDES_MAX = 5000;
const GARDES_ALERTE = 100;
// Après un refus de l'amorce, le prochain démarrage attend, de plus en plus : une recopie abîmée ne fait pas restaurer
// la base à chaque requête (constat 11).
const REESSAIS_REFUS_MS = [60_000, 120_000, 300_000, 600_000, 900_000];
// Les alertes qu'une personne doit acquitter : jamais résolues par un /sante sain (constat 8).
const ALERTES_A_ACQUITTER = new Set(["arret", "refus", "webhooks", "recopie_bail", "recopie_temoin", "recopie_plafond", "exports_plafond", "recopie_incarnation"]);
// Le suivi : une lecture récente est rendue telle quelle (en mémoire seulement, jamais rangée).
const CACHE_SUIVI_MS = 5 * 60 * 1000;
const CACHE_CONVERSATIONS_MS = 60 * 1000;
const ALERTES_MAX = 10;
// Une alarme en échec (base ou conteneur indisponible) se repose elle-même, de plus en plus tard, sans jamais
// s'arrêter : Cloudflare ne la retente que six fois, puis l'oublie (relecture du 16.11.2026, I8).
const REESSAIS_ALARME_MS = [60_000, 120_000, 300_000, 600_000, 900_000];
// Un webhook que le conteneur n'a pas reçu (démarrage en échec, panne) est gardé et rejoué, au plus ce nombre,
// pas plus vieux qu'un jour : Meta ne le renvoie pas, la porte lui a déjà répondu (I9).
const GARDES_MAX = 200;
const GARDE_MS = 24 * 3600 * 1000;
const REJOUER_MS = 5_000;
// Un client ne dort jamais (Julien, 17.11.2026 : un vocal attendait 2 minutes, le conteneur réveillé à froid ; l'ancien
// Worker d'Alix ne dormait pas). L'alarme passe toutes les 4 minutes : elle relance le conteneur s'il s'est arrêté
// (déploiement, panne, Cloudflare qui le déplace) et repousse son sommeil de 15 minutes. Environ 7 dollars par mois
// et par client (mémoire et disque d'une instance « basic » ; le processeur ne compte que quand il travaille).
const VEILLE_MS = 4 * 60 * 1000;
// Le temps laissé au conteneur pour démarrer à froid : il en met une à deux minutes (alertes du 17.11.2026). La
// porte abandonnait après une vingtaine de secondes, et le message attendait une minute de plus pour être rejoué.
const DEMARRAGE_MS = 180 * 1000;

/** Le jeton des routes internes d'un client : HMAC du jeton d'administration et de son nom. */
export async function jetonInterne(admin, nom) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(admin), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(`interne:${nom}`)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// Les secrets propres à un client, posés par la route d'administration : sa base (exigée), et pour un client
// qui a des rôles et une gestion de site (lot 7.1) ses gestionnaires et la clé de sa gestion, et celle de son site
// pour /site/… (lot 7.4), et la clé du vocal que l'agent dit de lui-même à la demande de l'équipe (/vocal, VOCAL_CLE,
// reprise d'Alix FSP le 17.11.2026).
// Cloudflare refuse au conteneur une variable d'environnement de plus de 16 000 octets (journal du 17.11.2026 :
// « the size of the env variable exceeds the limit of 16000 bytes »). Une configuration plus longue (consignes,
// accueil, oral) part en parties, CLIENT_CONFIG_1 à CLIENT_CONFIG_<n>, que le noyau recolle (noyau/app.py).
// Une partie : au plus 3 500 caractères, donc 14 000 octets en UTF-8, coupée entre deux caractères entiers.
export const OCTETS_MAX_VARIABLE = 15000;
const CARACTERES_PAR_PARTIE = 3500;

/** La configuration en une variable, ou en parties si elle dépasse la limite d'une variable. */
export function variablesDeConfiguration(config) {
  if (new TextEncoder().encode(config).length <= OCTETS_MAX_VARIABLE) return { CLIENT_CONFIG: config };
  const caracteres = Array.from(config);
  const env = {};
  let n = 0;
  for (let i = 0; i < caracteres.length; i += CARACTERES_PAR_PARTIE) {
    env[`CLIENT_CONFIG_${++n}`] = caracteres.slice(i, i + CARACTERES_PAR_PARTIE).join("");
  }
  env.CLIENT_CONFIG_PARTIES = String(n);
  return env;
}

export const SECRETS_CLIENT_REQUIS = ["DATABASE_URL"];
// DATABASE_URL_NEON : l'adresse Neon d'une cellule passée à l'option B, gardée pour le retour arrière et jamais remise
// au service normal (plan de la base chez Cloudflare, 5.6 et 6.2).
export const SECRETS_CLIENT = [...SECRETS_CLIENT_REQUIS, "DATABASE_URL_NEON", "GESTIONNAIRES", "GESTION_CLE", "SITE_CLE", "VOCAL_CLE"];
// COMPOSIO_API_KEY : le projet Composio de MEGGA, où chaque client connecte ses comptes (noyau/composio.py).
const SECRETS_MEGGA = ["META_TOKEN", "META_APP_SECRET", "ANTHROPIC_API_KEY", "DEEPSEEK_API_KEY", "ELEVENLABS_API_KEY", "COMPOSIO_API_KEY"];
// L'atelier a besoin des modèles (mode d'essai), de Composio (les liens de connexion) et d'ElevenLabs (les extraits des
// voix que l'accueil fait écouter, lot E3) : il n'envoie rien sur WhatsApp.
const SECRETS_ATELIER = ["ANTHROPIC_API_KEY", "DEEPSEEK_API_KEY", "COMPOSIO_API_KEY", "ELEVENLABS_API_KEY"];
// Ceux qu'on pose dans l'objet de l'atelier : sa base, la clé qui signe les ordres de pilotage, et Stripe (sa clé, le
// secret qui signe ses événements), que Julien pose lui-même.
const SECRETS_POSES_ATELIER = ["DATABASE_URL", "PILOTAGE_CLE", "STRIPE_CLE", "STRIPE_SIGNATURE"];

/** Un objet qui fait tourner un conteneur de l'image unique, et lui transmet les requêtes. */
class Conteneur extends DurableObject {
  // Le propriétaire de la base, pour la recopie de l'option B : la famille et la juridiction viennent de la classe.
  static famille = "clients";
  static juridiction = "eu";

  constructor(ctx, env) {
    super(ctx, env);
    const c = ctx.container;
    if (c?.running) void ctx.blockConcurrencyWhile(() => c.setInactivityTimeout(INACTIVITE_MS));
  }

  /** L'état de la recopie de la base (src/recopie.js) : incarnation, lignée, bail, témoin. */
  recopie() {
    this.etatRecopie ??= new EtatRecopie(this.ctx.storage, { alerter: (quoi, m) => this.noterAlerte(`recopie_${quoi}`, m) });
    return this.etatRecopie;
  }

  // Les appels de la réserve (src/reserve.js), par RPC : l'objet décide de chaque écriture.
  reserveEtat(a) {
    return this.recopie().pourReserve(a);
  }

  reserveBail(a) {
    return this.recopie().bail(a);
  }

  reserveDebut(a) {
    return this.recopie().debut(a);
  }

  reserveFin(a) {
    return this.recopie().fin(a);
  }

  /** Le gel (plan, 5.6) : aucun service normal ne démarre, les webhooks sont gardés, les autres routes répondent 503. */
  async gel() {
    return (await this.ctx.storage.get("gel")) ?? null;
  }

  async geler(raison = "") {
    const gel = (await this.gel()) ?? { depuis: Date.now(), raison: String(raison).slice(0, 200) };
    await this.ctx.storage.put("gel", gel);
    // Un démarrage en cours (il a passé le test du gel avant qu'il soit posé) va au bout ou échoue, puis l'arrêt doux
    // arrête ce qu'il a démarré : le gel ne rend jamais « fait » avec un conteneur qui démarre (constat 2).
    if (this.demarrage) await this.demarrage.catch(() => {});
    const arret = await this.arreterEnDouceur("gel");
    return { gel, arret };
  }

  /** Les alertes de la base, acquittées par une personne (route d'administration). */
  async acquitter() {
    const alertes = (await this.ctx.storage.get("alertes")) ?? [];
    const maintenant = Date.now();
    await this.ctx.storage.put("alertes", alertes.map((a) => (a.resolue ? a : { ...a, resolue: maintenant, acquittee: true })));
    return { acquittees: alertes.filter((a) => !a.resolue).length };
  }

  async degeler() {
    const etait = await this.gel();
    await this.ctx.storage.delete("gel");
    // Le service repart à l'alarme, qui rejoue aussi les webhooks gardés pendant le gel.
    if (etait) await this.ctx.storage.setAlarm(Date.now());
    return { degele: Boolean(etait) };
  }

  /** La version du code de cet objet : après un déploiement, il peut garder l'ancienne une à deux minutes. */
  versions() {
    return { porte: this.env.VERSION_PORTE?.id ?? null, etiquette: this.env.VERSION_PORTE?.tag ?? null, protocole: PROTOCOLE };
  }

  /** L'état de la base d'une cellule, pour l'administration : sans secret ni contenu. */
  async base() {
    return { gel: await this.gel(), recopie: await this.recopie().resume(), conteneur: Boolean(this.ctx.container?.running), versions: this.versions() };
  }

  /** Ce que l'arrêt doux demande avant SIGTERM : rien ici (l'atelier n'a pas de tours à vider). */
  async vider() {}

  /**
   * L'arrêt doux (src/arret.js) : /interne/vider, SIGTERM, l'attente bornée ; destroy() en dernier recours, alerté.
   * Sous l'option B, le bail est retiré une fois le conteneur arrêté. Un démarrage attend la fin d'un arrêt en cours.
   */
  arreterEnDouceur(raison) {
    this.arret ??= (async () => {
      const r = await arreterEnDouceur(this.ctx.container, {
        vider: () => this.vider(),
        attenteMs: ARRET_DOUX_MS,
        alerter: (quoi, m) => this.noterAlerte(quoi, `${raison} : ${m}`),
      });
      if (r.tournait && (await this.recopie().active())) await this.recopie().retirerBail();
      return r;
    })().finally(() => (this.arret = undefined));
    return this.arret;
  }

  /** Les secrets qu'on peut ranger dans cet objet. */
  secretsPermis() {
    return SECRETS_CLIENT;
  }

  /** Range les secrets propres à cet objet ; ne rend que leurs noms. */
  async poserSecrets(secrets) {
    const gardes = {};
    for (const k of this.secretsPermis()) if (typeof secrets?.[k] === "string" && secrets[k]) gardes[k] = secrets[k];
    if (!Object.keys(gardes).length) throw new Error("aucun secret reconnu");
    const avant = (await this.ctx.storage.get("secrets")) ?? {};
    await this.ctx.storage.put("secrets", { ...avant, ...gardes });
    // Les nouveaux secrets s'appliquent au prochain démarrage du conteneur.
    await this.redemarrer();
    return Object.keys(gardes);
  }

  /** Arrête le conteneur en douceur s'il tourne : le prochain appel le relance avec l'annuaire et les secrets du moment. */
  async redemarrer() {
    if (!this.ctx.container?.running) return false;
    await this.arreterEnDouceur("redémarrage");
    return true;
  }

  /** L'état du conteneur, ses dernières pannes et l'échec de son relevé chiffré s'il y en a un, sans rien de privé. */
  async etat() {
    const [alertes, echec] = [await this.ctx.storage.get("alertes"), await this.ctx.storage.get("releve_echec")];
    return { demarre: Boolean(this.ctx.container?.running), alertes: alertes ?? [], ...(echec ? { releve_echec: echec } : {}) };
  }

  /** Garde une panne (démarrage, transmission, rappels) pour le suivi : l'heure et un message technique. */
  async noterAlerte(quoi, e) {
    const message = String(e?.message ?? e).slice(0, 200);
    const alertes = (await this.ctx.storage.get("alertes").catch(() => null)) ?? [];
    alertes.push({ quand: Date.now(), quoi, message, resolue: null });
    await this.ctx.storage.put("alertes", alertes.slice(-ALERTES_MAX)).catch(() => {});
  }

  /** Le conteneur répond de nouveau : les pannes en cours sont marquées résolues, avec l'heure, sauf celles qu'une personne doit acquitter. */
  async resoudreAlertes() {
    const alertes = (await this.ctx.storage.get("alertes")) ?? [];
    if (!alertes.some((a) => !a.resolue && !ALERTES_A_ACQUITTER.has(a.quoi))) return;
    const maintenant = Date.now();
    await this.ctx.storage.put("alertes", alertes.map((a) => (a.resolue || ALERTES_A_ACQUITTER.has(a.quoi) ? a : { ...a, resolue: maintenant })));
  }

  async fetch(requete) {
    const url = new URL(requete.url);
    this.activite = Date.now(); // une vraie requête (message, rappel) : le conteneur doit rester éveillé
    if (await this.gel()) return new Response("cellule gelée", { status: 503, headers: { "retry-after": String(GEL_REESSAI_S) } });
    try {
      await this.pret();
      url.protocol = "http:";
      url.host = "container";
      const transmise = new Request(url, requete);
      transmise.headers.delete("host");
      const reponse = await this.ctx.container.getTcpPort(PORT).fetch(transmise);
      await this.apres(url.pathname);
      return reponse;
    } catch (e) {
      await this.noterAlerte("transmission", e);
      throw e;
    }
  }

  async apres() {}

  pret() {
    this.demarrage ??= (async () => {
      if (this.arret) await this.arret; // un arrêt doux en cours va au bout avant tout redémarrage
      await this.demarrer();
    })().finally(() => (this.demarrage = undefined));
    return this.demarrage;
  }

  async demarrer() {
    if (await this.gel()) throw new Error("cellule gelée");
    const c = this.ctx.container;
    if (!c.running) {
      const refus = await this.ctx.storage.get("refus");
      if (refus && Date.now() < refus.jusqua) throw new Error(`refus de l'amorce, nouvel essai après ${new Date(refus.jusqua).toISOString()}`);
      const env = await this.environnement();
      // Le commit déployé (wrangler deploy --tag), quand l'image construite par Cloudflare ne le connaît pas.
      const revision = this.env.VERSION_PORTE?.tag;
      if (revision) env.MEGGA_REVISION = revision;
      if (await this.recopie().active()) await this.demarrerRecopie(c, env);
      else {
        if (await this.gel()) throw new Error("cellule gelée"); // posé pendant les attentes ci-dessus
        c.start({ enableInternet: true, env });
      }
    }
    await c.setInactivityTimeout(INACTIVITE_MS);
    const port = c.getTcpPort(PORT);
    let derniere;
    for (const fin = Date.now() + DEMARRAGE_MS; Date.now() < fin; ) {
      let refus = null;
      try {
        const r = await port.fetch("http://container/sante", { signal: AbortSignal.timeout(1000) });
        if (r.ok) {
          await r.body?.cancel();
          if (await this.ctx.storage.get("refus")) await this.ctx.storage.delete("refus");
          await this.resoudreAlertes().catch(() => {});
          return;
        }
        const corps = r.status === 503 ? await r.json().catch(() => null) : (await r.body?.cancel(), null);
        if (corps?.etat === "refus") refus = String(corps.raison ?? "refus").slice(0, 200);
        derniere = new Error(`santé ${r.status}`);
      } catch (e) {
        derniere = e;
      }
      if (refus) {
        // L'amorce n'a pas ouvert la base (option B : restauration refusée, réserve muette, secret déjà remis). Le
        // conteneur est arrêté en douceur : le prochain démarrage (l'alarme, de plus en plus tard) tire un bail neuf, et
        // sa restauration est de nouveau vérifiée contre le témoin. Rien n'est jamais ouvert sans cette vérification.
        await this.noterAlerte("refus", refus);
        const avant = (await this.ctx.storage.get("refus")) ?? { n: 0 };
        const n = avant.n + 1;
        await this.ctx.storage.put("refus", { n, raison: refus, jusqua: Date.now() + REESSAIS_REFUS_MS[Math.min(n, REESSAIS_REFUS_MS.length) - 1] });
        await this.arreterEnDouceur("refus de l'amorce");
        throw new Error(`refus de l'amorce : ${refus}`);
      }
      await scheduler.wait(200);
    }
    throw new Error("le conteneur ne répond pas", { cause: derniere });
  }

  /** L'incarnation de l'annuaire (les clients), ou undefined (l'atelier n'y est pas). */
  async incarnationAnnuaire() {
    return undefined;
  }

  async inscrireIncarnation() {}

  /**
   * Le démarrage d'une cellule passée à l'option B (plan, 5.4 à 5.6) : l'incarnation vérifiée, un bail neuf (après
   * l'attente des écritures de l'ancien titulaire), la base locale, et l'interception de la réserve, dont l'objet seul
   * fixe les props. L'adresse Neon n'est jamais remise au service normal.
   */
  async demarrerRecopie(c, env) {
    const r = this.recopie();
    const { famille, juridiction } = this.constructor;
    if (!(await r.charger()).incarnation) {
      // Avant de tirer une incarnation neuve : aucun dossier de ce propriétaire dans le seau. Sinon, le stockage de
      // l'objet a été perdu (l'atelier n'a pas d'annuaire pour le dire) : refus, jamais une base vide (constat 4).
      const seau = this.env[LIAISONS[juridiction].recopies];
      if (!seau) throw new Error("seau des recopies absent");
      const deja = await seau.list({ prefix: `${famille}/${this.ctx.id.name}/`, limit: 1 });
      if (deja.objects.length) {
        await this.noterAlerte("recopie_incarnation", "une recopie existe déjà pour ce propriétaire alors que l'objet n'a pas d'incarnation : intervention requise");
        throw new Error("une recopie existe déjà pour ce propriétaire : intervention requise");
      }
    }
    const { incarnation, a_inscrire } = await r.incarnation(await this.incarnationAnnuaire());
    if (a_inscrire) {
      await this.inscrireIncarnation(incarnation);
      await r.incarnationInscrite(incarnation);
    }
    const bail = await r.nouveauBail("normal");
    if (await this.gel()) {
      // Le gel est arrivé pendant l'attente des écritures : rien ne démarre.
      await r.retirerBail();
      throw new Error("cellule gelée");
    }
    const props = await r.props({ famille, identifiant: this.ctx.id.name, juridiction, objet: this.ctx.id.toString() });
    env.MEGGA_RECOPIE = "1";
    env.DATABASE_URL = `sqlite:///${CHEMIN_BASE}`;
    delete env.DATABASE_URL_NEON;
    c.start({ enableInternet: true, env });
    await c.interceptOutboundHttp(HOTE_RESERVE, this.ctx.exports.Reserve({ props }));
    // L'entrée des exports, quand le seau des exports de la juridiction est lié (créé en phase 3, avec ses verrous).
    if (this.env[LIAISONS[juridiction].exports]) await c.interceptOutboundHttp(HOTE_EXPORTS, this.ctx.exports.Exports({ props }));
    if (bail.lignee_neuve) await this.noterAlerte("recopie_bail", `lignée ${bail.lignee} ouverte après ${bail.attente_ms} ms d'attente`);
  }
}

class AgentClient extends Conteneur {
  /**
   * Le jeton des routes internes de ce client. Sans ADMIN_TOKEN, il ne se calculerait qu'à partir du nom du client,
   * que tout le monde connaît : refusé (relecture du 16.11.2026).
   */
  async jeton() {
    if (!this.env.ADMIN_TOKEN) throw new Error("ADMIN_TOKEN manquant : pas de jeton interne");
    return jetonInterne(this.env.ADMIN_TOKEN, this.ctx.id.name ?? "");
  }

  /** Avant SIGTERM, le noyau finit ses tours (/interne/vider) ; un conteneur qui ne répond plus est signalé quand même. */
  async vider() {
    const r = await this.ctx.container
      .getTcpPort(PORT)
      .fetch("http://container/interne/vider", { method: "POST", headers: { "x-megga-interne": await this.jeton() }, signal: AbortSignal.timeout(VIDER_MS) });
    await r.body?.cancel();
  }

  incarnationAnnuaire() {
    return incarnationDe(this.env.ANNUAIRE, this.ctx.id.name);
  }

  inscrireIncarnation(incarnation) {
    return inscrireIncarnation(this.env.ANNUAIRE, this.ctx.id.name, incarnation);
  }

  /** Un webhook de Meta : s'il n'arrive pas au conteneur, il est gardé pour être rejoué, rien ne se perd. */
  async fetch(requete) {
    if (new URL(requete.url).pathname !== "/whatsapp" || requete.method !== "POST") return super.fetch(requete);
    const corps = await requete.text();
    const signature = requete.headers.get("x-hub-signature-256") ?? "";
    // Pendant le gel, tout webhook est gardé, même si un conteneur (de migration, de restauration) tourne : il est
    // rejoué au dégel. Rien ne réveille le service normal.
    if (await this.gel()) {
      if (!(await this.garderWebhookGel(corps, signature))) return new Response("gel : trop de webhooks gardés, renvoyer plus tard", { status: 503, headers: { "retry-after": String(GEL_REESSAI_S) } });
      return new Response("gardé", { status: 202 });
    }
    await this.veiller();
    if (!this.ctx.container?.running) {
      // Endormi ou arrêté : le réveil prend une à deux minutes, plus que ce que la porte peut attendre. Le message est
      // gardé, et l'alarme, tout de suite, réveille le conteneur et le lui rejoue dès qu'il répond.
      this.activite = Date.now();
      await this.garderWebhook(corps, signature, Date.now());
      return new Response("gardé", { status: 202 });
    }
    try {
      return await super.fetch(new Request(requete.url, { method: "POST", body: corps, headers: requete.headers }));
    } catch (e) {
      await this.garderWebhook(corps, signature);
      throw e;
    }
  }

  async garderWebhook(corps, signature, t = Date.now() + REJOUER_MS) {
    const gardes = (await this.ctx.storage.get("webhooks").catch(() => null)) ?? [];
    gardes.push({ quand: Date.now(), corps, signature });
    if (gardes.length > GARDES_MAX) await this.noterAlerte("webhooks", `plus de ${GARDES_MAX} webhooks gardés : les plus anciens sont perdus`);
    else if (gardes.length === GARDES_ALERTE) await this.noterAlerte("webhooks", `${GARDES_ALERTE} webhooks gardés`);
    await this.ctx.storage.put("webhooks", gardes.slice(-GARDES_MAX));
    const a = await this.ctx.storage.getAlarm();
    if (!a || a > t) await this.ctx.storage.setAlarm(t);
  }

  /**
   * Un webhook reçu pendant le gel : sous sa propre clé, sans limite d'âge, rejoué au dégel avant les autres. Rend faux
   * au plafond (le webhook n'est pas gardé : la porte répond 503 et Meta le renvoie).
   */
  async garderWebhookGel(corps, signature) {
    const debut = (await this.ctx.storage.get("gel_webhooks_debut")) ?? 0;
    const n = (await this.ctx.storage.get("gel_webhooks_n")) ?? 0;
    if (n - debut >= GEL_GARDES_MAX) {
      await this.noterAlerte("webhooks", `gel : ${GEL_GARDES_MAX} webhooks gardés, les suivants refusés (Meta les renvoie)`);
      return false;
    }
    await this.ctx.storage.put(`gel_webhook_${n}`, { quand: Date.now(), corps, signature });
    await this.ctx.storage.put("gel_webhooks_n", n + 1);
    if (n + 1 - debut === GARDES_ALERTE) await this.noterAlerte("webhooks", `gel : ${GARDES_ALERTE} webhooks gardés`);
    const a = await this.ctx.storage.getAlarm();
    if (!a) await this.ctx.storage.setAlarm(Date.now() + VEILLE_MS);
    return true;
  }

  /** Le nombre de webhooks gardés (ceux du gel compris). */
  async webhooksGardes() {
    const debut = (await this.ctx.storage.get("gel_webhooks_debut")) ?? 0;
    const n = (await this.ctx.storage.get("gel_webhooks_n")) ?? 0;
    return ((await this.ctx.storage.get("webhooks")) ?? []).length + n - debut;
  }

  /** Les webhooks gardés pendant un gel, rejoués dans l'ordre ; le premier qui échoue arrête le rejeu (gardé avec les suivants). */
  async rejouerWebhooksGel(jeton) {
    let debut = (await this.ctx.storage.get("gel_webhooks_debut")) ?? 0;
    const n = (await this.ctx.storage.get("gel_webhooks_n")) ?? 0;
    for (; debut < n; debut++) {
      const w = await this.ctx.storage.get(`gel_webhook_${debut}`);
      if (w) {
        let ok = false;
        try {
          const r = await this.ctx.container.getTcpPort(PORT).fetch("http://container/whatsapp", {
            method: "POST",
            body: w.corps,
            headers: { "x-hub-signature-256": w.signature, "content-type": "application/json", "x-megga-interne": jeton, "x-megga-rejoue": "1" },
          });
          await r.body?.cancel();
          ok = r.ok;
        } catch {
          ok = false;
        }
        if (!ok) {
          await this.ctx.storage.put("gel_webhooks_debut", debut);
          throw new Error(`${n - debut} webhook(s) du gel pas encore rejoué(s)`);
        }
        await this.ctx.storage.delete(`gel_webhook_${debut}`);
      }
    }
    await this.ctx.storage.delete("gel_webhooks_debut");
    await this.ctx.storage.delete("gel_webhooks_n");
  }

  /** Les webhooks gardés, rejoués au conteneur qui répond de nouveau (marqués : il les lit même plus vieux que 15 minutes). */
  async rejouerWebhooks(jeton) {
    await this.rejouerWebhooksGel(jeton);
    const gardes = (await this.ctx.storage.get("webhooks")) ?? [];
    if (!gardes.length) return;
    const restants = [];
    for (const w of gardes) {
      if (Date.now() - w.quand > GARDE_MS) continue;
      try {
        const r = await this.ctx.container.getTcpPort(PORT).fetch("http://container/whatsapp", {
          method: "POST",
          body: w.corps,
          headers: { "x-hub-signature-256": w.signature, "content-type": "application/json", "x-megga-interne": jeton, "x-megga-rejoue": "1" },
        });
        await r.body?.cancel();
        if (!r.ok) restants.push(w);
      } catch {
        restants.push(w);
      }
    }
    if (restants.length) await this.ctx.storage.put("webhooks", restants);
    else await this.ctx.storage.delete("webhooks");
    if (restants.length) throw new Error(`${restants.length} webhook(s) gardé(s) pas encore rejoué(s)`);
  }

  async apres(chemin) {
    if (chemin === "/whatsapp") await this.verifierBientot();
  }

  /** La veille : une alarme est toujours posée, au plus tard dans 4 minutes (VEILLE_MS). */
  async veiller(maintenant = Date.now()) {
    const a = await this.ctx.storage.getAlarm();
    if (!a || a > maintenant + VEILLE_MS) await this.ctx.storage.setAlarm(maintenant + VEILLE_MS);
  }

  /** Une vérification des rappels sous peu, sauf si une alarme plus proche est déjà posée. */
  async verifierBientot(maintenant = Date.now()) {
    const t = maintenant + VERIFICATION_MS;
    const a = await this.ctx.storage.getAlarm();
    if (!a || a > t) await this.ctx.storage.setAlarm(t);
  }

  /**
   * Un redémarrage en douceur : il se fait à l'alarme, qui laisse le conteneur finir ses
   * tours en cours (réponse en route, messages en regroupement) avant de l'arrêter.
   * Rend vrai si un conteneur tournait.
   */
  async redemarrer() {
    if (!this.ctx.container?.running) return false;
    await this.ctx.storage.put("a_redemarrer", true);
    await this.ctx.storage.setAlarm(Date.now());
    return true;
  }

  /** Le suivi du conteneur (volumes, conversations, alertes), lu par l'atelier à travers la porte. */
  async suivre(chemin, recherche = "") {
    if (!/^(\/conversations(\/(\+?\d{6,20}|api:[a-z0-9][a-z0-9-]{0,19}:[A-Za-z0-9._-]{1,40}))?|\/alertes)?$/.test(chemin)) throw new Error("chemin de suivi");
    const cle = chemin + recherche;
    const duree = chemin.startsWith("/conversations") ? CACHE_CONVERSATIONS_MS : CACHE_SUIVI_MS;
    this.cacheSuivi ??= new Map();
    const garde = this.cacheSuivi.get(cle);
    if (garde && Date.now() - garde.quand < duree) return { statut: 200, donnees: garde.donnees };
    try {
      await this.pret();
    } catch (e) {
      await this.noterAlerte("demarrage", e);
      throw e;
    }
    const jeton = await this.jeton();
    const r = await this.ctx.container
      .getTcpPort(PORT)
      .fetch(`http://container/interne/suivi${chemin.replace(/:/g, "%3A")}${recherche}`, { headers: { "x-megga-interne": jeton } });
    const texte = await r.text();
    let donnees = null;
    try {
      donnees = JSON.parse(texte);
    } catch {
      donnees = { erreur: texte.slice(0, 200) };
    }
    if (r.status === 200) {
      for (const [k, v] of this.cacheSuivi) if (Date.now() - v.quand >= CACHE_SUIVI_MS) this.cacheSuivi.delete(k);
      this.cacheSuivi.set(cle, { quand: Date.now(), donnees });
    }
    await this.veiller().catch(() => {});
    return { statut: r.status, donnees };
  }

  /**
   * L'entretien d'une conversation (audit du 17.11.2026) : « oublier » la repart à neuf (le fil reste), « rappels » liste
   * ses rappels en attente, « annuler » en annule un. `personne` : un numéro au format +….
   */
  async entretenir(action, personne, ident = "") {
    if (!/^\+\d{6,20}$/.test(personne ?? "")) throw new Error("personne");
    if (action === "annuler" && !/^[A-Za-z0-9_-]{1,80}$/.test(ident ?? "")) throw new Error("identifiant de rappel");
    if (!["oublier", "rappels", "annuler"].includes(action)) throw new Error("action");
    try {
      await this.pret();
    } catch (e) {
      await this.noterAlerte("demarrage", e);
      throw e;
    }
    const entetes = { "x-megga-interne": await this.jeton(), "content-type": "application/json" };
    const port = this.ctx.container.getTcpPort(PORT);
    const r =
      action === "rappels"
        ? await port.fetch(`http://container/interne/rappels/${encodeURIComponent(personne)}`, { headers: entetes })
        : await port.fetch(`http://container/interne/${action === "oublier" ? "oublier" : "rappels/annuler"}`, {
            method: "POST",
            headers: entetes,
            body: JSON.stringify(action === "oublier" ? { personne } : { personne, id: ident }),
          });
    const texte = await r.text();
    let donnees;
    try {
      donnees = JSON.parse(texte);
    } catch {
      donnees = { erreur: texte.slice(0, 200) };
    }
    await this.veiller().catch(() => {});
    return { statut: r.status, donnees };
  }

  /** Les clés des logiciels (entrée par API), gardées en empreinte par le conteneur : lister, ajouter, retirer. */
  async cles(methode, chemin = "", corps = null) {
    if (!/^(\/[0-9a-f]{12})?$/.test(chemin)) throw new Error("chemin de clé");
    try {
      await this.pret();
    } catch (e) {
      await this.noterAlerte("demarrage", e);
      throw e;
    }
    const jeton = await this.jeton();
    const options = { method: methode, headers: { "x-megga-interne": jeton } };
    if (corps !== null) {
      options.body = JSON.stringify(corps);
      options.headers["content-type"] = "application/json";
    }
    const r = await this.ctx.container.getTcpPort(PORT).fetch(`http://container/interne/cles${chemin}`, options);
    const texte = await r.text();
    let donnees;
    try {
      donnees = JSON.parse(texte);
    } catch {
      donnees = { erreur: texte.slice(0, 200) };
    }
    await this.veiller().catch(() => {});
    return { statut: r.status, donnees };
  }

  /**
   * L'heure d'un rappel (ou d'une vérification, d'un redémarrage, d'un webhook à rejouer) : le conteneur envoie ce qui
   * est échu. En échec, l'alarme se repose elle-même, une minute plus tard, puis de plus en plus tard (15 minutes au
   * plus), tant qu'il le faut : rien ne s'arrête après une panne de quelques minutes.
   */
  async alarm() {
    this.activite = Date.now();
    // Pendant le gel, l'alarme se repose sans réveiller le conteneur (plan de la base chez Cloudflare, 5.6).
    if (await this.gel()) {
      await this.ctx.storage.setAlarm(Date.now() + VEILLE_MS);
      return;
    }
    try {
      await this.traiterAlarme();
      await this.ctx.storage.delete("echecs_alarme");
    } catch (e) {
      await this.noterAlerte("rappels", e);
      const n = ((await this.ctx.storage.get("echecs_alarme").catch(() => 0)) ?? 0) + 1;
      await this.ctx.storage.put("echecs_alarme", n).catch(() => {});
      const t = Date.now() + REESSAIS_ALARME_MS[Math.min(n, REESSAIS_ALARME_MS.length) - 1];
      const a = await this.ctx.storage.getAlarm().catch(() => null);
      if (!a || a <= Date.now() || a > t) await this.ctx.storage.setAlarm(t).catch(() => {});
    }
  }

  async traiterAlarme() {
    const jeton = await this.jeton();
    if (await this.ctx.storage.get("a_redemarrer")) {
      // L'arrêt doux : les tours finis, SIGTERM, la dernière recopie sous l'option B ; plus jamais destroy() en routine.
      await this.arreterEnDouceur("redémarrage");
      await this.ctx.storage.delete("a_redemarrer");
    }
    // Relance (avec la nouvelle configuration s'il y a lieu), webhooks gardés, et rappels échus.
    await this.pret();
    let rejeu = null;
    try {
      await this.rejouerWebhooks(jeton);
    } catch (e) {
      rejeu = e; // les rappels passent quand même ; l'alarme se reposera
    }
    const r = await this.ctx.container.getTcpPort(PORT).fetch("http://container/interne/rappels", {
      method: "POST",
      headers: { "x-megga-interne": jeton },
    });
    if (!r.ok) throw new Error(`rappels ${r.status}`); // l'alarme est retentée par la plateforme
    const { prochain } = await r.json();
    // Le prochain rappel, ou la veille si elle vient avant : le conteneur ne s'endort pas entre les deux.
    const veille = Date.now() + VEILLE_MS;
    await this.ctx.storage.setAlarm(prochain ? Math.min(Math.max(Math.round(prochain * 1000), Date.now() + 5000), veille) : veille);
    await releverSiDu(this, this.ctx.container.getTcpPort(PORT), jeton); // releves.js : ne lève rien, garde son échec à part
    if (rejeu) throw rejeu;
  }

  /** L'environnement du conteneur : la configuration de l'annuaire, ses secrets et ceux de MEGGA. */
  async environnement() {
    const nom = this.ctx.id.name;
    const client = await clientParId(this.env.ANNUAIRE, nom);
    if (!client) throw new Error("client inconnu ou inactif");
    const secrets = (await this.ctx.storage.get("secrets")) ?? {};
    // Sous l'option B, la base est locale : l'adresse d'une base n'est plus exigée (demarrerRecopie la pose).
    const requis = (await this.recopie().active()) ? [] : SECRETS_CLIENT_REQUIS;
    for (const k of requis) if (!secrets[k]) throw new Error(`secret du client manquant : ${k}`);
    const env = { ...variablesDeConfiguration(client.config), ...secrets, INTERNE_TOKEN: await this.jeton() };
    for (const k of SECRETS_MEGGA) if (this.env[k]) env[k] = this.env[k];
    // Internet : Meta, les modèles et la base. Le resserrer hôte par hôte viendra avec les outils.
    return env;
  }
}

// Une classe par zone : chacune a son application de conteneurs, contrainte à sa juridiction. La juridiction de la
// recopie vient de la classe, jamais d'une donnée (plan de la base chez Cloudflare, 5.2).
export class AgentEurope extends AgentClient {
  static juridiction = "eu";
}
export class AgentEtatsUnis extends AgentClient {
  static juridiction = "us";
}

/**
 * L'atelier de MEGGA (un seul, en zone Europe) : la même image, en service « atelier ».
 * Sa base (versions des configurations, jetons des clients) se pose comme celle d'un client,
 * de même que la clé de pilotage, qui signe les ordres des installations hors Cloudflare.
 * Il reçoit aussi les relevés de leurs pilotes (/pilotage/…), chaque minute : piloter une
 * installation le garde éveillé.
 */
export class Atelier extends Conteneur {
  static famille = "atelier";
  static juridiction = "eu";

  /** L'atelier ne s'arrête qu'entre deux requêtes : une mise en service ou un essai en cours va au bout. */
  async fetch(requete) {
    this.enCours = (this.enCours ?? 0) + 1;
    try {
      const r = await super.fetch(requete);
      // Lue en entier avant de rendre la main : un redémarrage ne coupe pas une réponse en route.
      return new Response(await r.arrayBuffer(), r);
    } finally {
      this.enCours -= 1;
      if (this.enCours === 0 && this.aRedemarrer) {
        // La réponse est déjà lue : l'arrêt doux se fait après elle, et un démarrage suivant l'attend (pret).
        this.aRedemarrer = false;
        this.ctx.waitUntil(this.arreterEnDouceur("redémarrage"));
      }
    }
  }

  secretsPermis() {
    return SECRETS_POSES_ATELIER;
  }

  async redemarrer() {
    if (!this.ctx.container?.running) return false;
    if (this.enCours) {
      this.aRedemarrer = true; // à la fin de la dernière requête en cours
      return true;
    }
    return super.redemarrer();
  }

  async environnement() {
    const secrets = (await this.ctx.storage.get("secrets")) ?? {};
    if (!secrets.DATABASE_URL && !(await this.recopie().active())) throw new Error("secret de l'atelier manquant : DATABASE_URL");
    if (!this.env.ADMIN_TOKEN || !this.env.PORTE_URL) throw new Error("ADMIN_TOKEN et PORTE_URL attendus");
    const env = { MEGGA_SERVICE: "atelier", DATABASE_URL: secrets.DATABASE_URL, ADMIN_TOKEN: this.env.ADMIN_TOKEN, PORTE_URL: this.env.PORTE_URL };
    // Sans elle, l'atelier sert tout, sauf les ordres de pilotage (scripts/pilotage.py poser).
    if (secrets.PILOTAGE_CLE) env.PILOTAGE_CLE = secrets.PILOTAGE_CLE;
    // Sans eux, l'atelier sert tout, sauf Stripe (ses routes répondent 503).
    for (const k of ["STRIPE_CLE", "STRIPE_SIGNATURE"]) if (secrets[k]) env[k] = secrets[k];
    for (const k of SECRETS_ATELIER) if (this.env[k]) env[k] = this.env[k];
    return env;
  }
}
