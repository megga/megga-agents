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
import { ALERTES_BASE, ENVOI_MAX_MS, INJOIGNABLE, INJOIGNABLE_MS, NON_RELAYEES, adresseValide, alertesDeLaBase, francais, heureUtc, rendreRelais } from "./alertes.js";
import { ARRET_DOUX_MS, VIDER_MS, arreterEnDouceur } from "./arret.js";
import { EFFACEMENTS_ALERTE, Registre } from "./effacements.js";
import { issueDe, noterGeste } from "./journal.js";
import { signatureValide } from "./meta.js";
import { CHEMIN_BASE, EtatRecopie, HOTE_EXPORTS, HOTE_RESERVE, LIAISONS, MIGRATION_MAX_MS, PROTOCOLE, RESTAURATION_MAX_MS, dossierDe } from "./recopie.js";
import { SOMMEIL_DOUX, leverEndormi, releverAtelierSiDu, releverSiDu, signalerSommeil } from "./releves.js";

// Le port du conteneur et le chemin de sa santé se lisent sur la classe (Conteneur.port, Conteneur.cheminSante) : le noyau
// écoute sur 8080 et répond sur /sante ; la console de MEGGA, qui hérite de Conteneur dans son propre Worker, a les siens
// (phase 6, lot 1 ; docs/base-cloudflare/phase-6-lot-1.md).
/** L'adresse de la santé du conteneur d'un objet, d'après sa classe : un chemin sans barre au début reste un chemin. */
const santeDe = (objet) => new URL(objet.constructor.cheminSante, "http://container").href;
const INACTIVITE_MS = 15 * 60 * 1000; // le conteneur s'endort après 15 minutes sans message
// Après un message, la porte demande au conteneur s'il a un rappel à venir (le tour a pu en créer un).
const VERIFICATION_MS = 90 * 1000;
// Pendant le gel (plan de la base chez Cloudflare, 5.6), les routes répondent 503 avec ce délai avant de réessayer.
const GEL_REESSAI_S = 60;
// Pendant le gel, chaque webhook est gardé sous sa propre clé, sans limite d'âge, jusqu'à ce nombre ; au-delà, il est
// perdu (la porte a déjà répondu à Meta : troisième relecture de la phase 3, R35). Une alerte à 100 et au plafond
// (plan, 2.2). Revue de sécurité de la phase 1, constat 3.
const GEL_GARDES_MAX = 5000;
const GARDES_ALERTE = 100;
// Un webhook du gel auquel le noyau répond une erreur passagère (5xx) est réessayé, en tête, à autant d'alarmes ; au-delà,
// il est retiré avec une alerte : il ne retient pas les suivants pour toujours (relecture des phases 1 à 3, I3).
const REJEU_ESSAIS_MAX = 5;
// Un webhook gardé que le noyau refuse pour de bon n'est retiré que si le noyau en accepte un autre dans le même rejeu :
// la preuve que le refus tient à ce webhook. Après cette suite de refus sans aucune acceptation dans une liste, une cause
// commune est probable (aucun numéro configuré, un conteneur qui n'a pas le secret de Meta du moment) : le rejeu de cette
// liste s'arrête, rien n'est retiré (relecture de la phase 4 : un 401 commun retirait jusqu'à 5 200 webhooks d'un coup).
// Un webhook signé avec un ancien secret de Meta (une rotation pendant un gel) ne passera plus jamais : la porte le voit
// elle-même avant de le rejouer, et le retire (rejouerUn, « perime »).
const REFUS_SUITE_MAX = 10;
const nouveauJuge = () => ({ attente: [], suite: 0, statut: 0 });
const suiteDeRefus = (juge) => juge.suite >= REFUS_SUITE_MAX;
// Après un refus de l'amorce, le prochain démarrage attend, de plus en plus : une recopie abîmée ne fait pas restaurer
// la base à chaque requête (constat 11).
const REESSAIS_REFUS_MS = [60_000, 120_000, 300_000, 600_000, 900_000];
// Les alertes qu'une personne doit acquitter : jamais résolues par un /sante sain (constat 8).
const ALERTES_A_ACQUITTER = new Set(["arret", "refus", "webhooks", "recopie_bail", "recopie_temoin", "recopie_plafond", "exports_plafond", "recopie_incarnation",
  "recopie_effacements", "recopie_restauration", "recopie_migration", "base_effacements", "base_purge"]);
// La surveillance d'une bascule depuis Neon (plan, 6.2, étape 7) : 24 heures depuis le premier dégel après la bascule
// (le service ne repart qu'alors), un export juste après ce dégel puis chaque heure ; un export en échec se réessaie
// 5 minutes plus tard.
const SURVEILLANCE_MS = 24 * 3_600_000;
const EXPORT_SURVEILLANCE_MS = 3_600_000;
const EXPORT_SURVEILLANCE_REESSAI_MS = 5 * 60_000;
// Le service « migration » doit appeler la réserve (/_etat) dans ce délai après son lancement (un démarrage à froid en
// prend une à deux minutes).
const MIGRATION_MUETTE_MS = 6 * 60_000;
// Le service « restauration » est suivi par l'alarme, toutes les quelques secondes, jusqu'à l'arrêt de son conteneur.
const SUIVI_RESTAURATION_MS = 5_000;
// Sans compte rendu, l'arrêt du service ne se constate pas avant ce délai après son lancement.
const DEMARRAGE_RESTAURATION_MS = 30_000;
// L'export quotidien (plan, 2.2 et 5.11) : après 1 h UTC, une fois par jour ; un échec se réessaie 30 minutes plus tard.
const EXPORT_HEURE_UTC = 1;
const EXPORT_REESSAI_MS = 30 * 60_000;
const EXPORT_MS = 10 * 60_000;
// Une demande d'export ouvre un envoi de son genre à l'entrée des exports, un seul. Elle tombe à la réponse du conteneur ;
// sans réponse (un export plus long que l'attente de la porte, qui s'envoie quand même), après une heure.
const EXPORT_DEMANDE_MS = 3_600_000;
// La suppression des lignées abandonnées (plan, 5.9) : une fois par jour, 10 000 fichiers au plus par passage.
const PURGE_MS = 24 * 3_600_000;
const PURGE_FICHIERS_MAX = 10_000;
const HISTORIQUE_MAX = 10;

/** Le détail d'un export au journal central : son genre, automatique ou à la demande, sa taille, ses lignes, sa durée. */
export function detailExport(genre, mode, r = null) {
  return { genre, mode, octets: r?.octets ?? null, lignes: r?.lignes ?? null, duree_s: r?.duree_s ?? null };
}
// Une personne à effacer : un numéro, ou une personne d'un logiciel (noyau/api.py).
const PERSONNE_A_EFFACER = /^(\+\d{6,20}|api:[a-z0-9][a-z0-9-]{0,19}:[A-Za-z0-9._-]{1,40})$/;
// Le suivi : une lecture récente est rendue telle quelle (en mémoire seulement, jamais rangée).
const CACHE_SUIVI_MS = 5 * 60 * 1000;
const CACHE_CONVERSATIONS_MS = 60 * 1000;
const ALERTES_MAX = 10;
// Les alertes en cours gardées au plus, au-delà des 10 (les résolues partent d'abord).
const ALERTES_EN_COURS_MAX = 30;
// Une alarme en échec (base ou conteneur indisponible) se repose elle-même, de plus en plus tard, sans jamais
// s'arrêter : Cloudflare ne la retente que six fois, puis l'oublie (relecture du 16.11.2026, I8).
const REESSAIS_ALARME_MS = [60_000, 120_000, 300_000, 600_000, 900_000];
// Un webhook que le conteneur n'a pas reçu (démarrage en échec, panne) est gardé et rejoué, au plus ce nombre,
// pas plus vieux qu'un jour : Meta ne le renvoie pas, la porte lui a déjà répondu (I9).
const GARDES_MAX = 200;
const GARDE_MS = 24 * 3600 * 1000;
const REJOUER_MS = 5_000;
// La veille d'un client éveillé : l'alarme passe toutes les 4 minutes, relance le conteneur s'il s'est arrêté
// (déploiement, panne, Cloudflare qui le déplace) et repousse son sommeil de 15 minutes.
//
// Du 17.11 au 06.12.2026, un client ne dormait jamais (Julien : un vocal attendait 2 minutes, le conteneur réveillé à
// froid). Cela coûtait environ 8 dollars par mois et par client (mémoire et disque d'une instance « basic » allumée en
// continu), pour deux clients qui échangent quelques messages par jour, ou aucun ; le budget de Cloudflare est de 50
// dollars par mois (Thomas, 06.12.2026). Depuis, un client dort : sans message depuis SOMMEIL_MS, l'alarme arrête son
// conteneur en douceur (le dernier relevé, puis l'arrêt doux et la dernière recopie). Un message qui arrive pendant le
// sommeil est gardé et rejoué au réveil, une à deux minutes plus tard (fetch). Endormi, l'objet repasse toutes les
// PASSE_SOMMEIL_MS sans toucher au conteneur : il signale qu'il dort (signalerSommeil, pour la règle « Agent silencieux »)
// et ne le réveille que pour ce qui est dû (un rappel, un webhook gardé, l'export du jour).
const VEILLE_MS = 4 * 60 * 1000;
const SOMMEIL_MS = 15 * 60 * 1000;
const PASSE_SOMMEIL_MS = 15 * 60 * 1000;
// L'atelier revenu sur Neon, une lignée abandonnée encore à supprimer : son alarme passe une fois par heure (phase 5).
const PASSE_NEON_MS = 3_600_000;
// Le temps laissé au conteneur pour démarrer à froid : il en met une à deux minutes (alertes du 17.11.2026). La
// porte abandonnait après une vingtaine de secondes, et le message attendait une minute de plus pour être rejoué.
const DEMARRAGE_MS = 180 * 1000;
// Un conteneur vu arrêté pendant cette attente est relancé, au plus autant de fois, après une pause : la requête n'attend
// plus 180 s un conteneur parti (étude coupure-remplacer.md, 5.1, PR 343). Hors option B seulement : sous l'option B, un
// bail neuf tiré trop tôt peut couper la dernière recopie de l'instance qui s'arrête (étude perte-acquittee.md, R-i) ; la
// règle attend la mesure de l'ordre entre SIGTERM et l'arrêt vu par l'objet (branche megga/porte-demarrer-relance).
const RELANCES_MAX = 3;
const RELANCE_PAUSE_MS = 5_000;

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
const SECRETS_MEGGA = ["META_TOKEN", "META_APP_SECRET", "ANTHROPIC_API_KEY", "GOOGLE_API_KEY", "DEEPSEEK_API_KEY", "ELEVENLABS_API_KEY", "COMPOSIO_API_KEY"];
// L'atelier a besoin des modèles (mode d'essai), de Composio (les liens de connexion) et d'ElevenLabs (les extraits des
// voix que l'accueil fait écouter, lot E3) : il n'envoie rien sur WhatsApp.
const SECRETS_ATELIER = ["ANTHROPIC_API_KEY", "GOOGLE_API_KEY", "DEEPSEEK_API_KEY", "COMPOSIO_API_KEY", "ELEVENLABS_API_KEY"];
// Ceux qu'on pose dans l'objet de l'atelier : sa base, la clé qui signe les ordres de pilotage, et Stripe (sa clé, le
// secret qui signe ses événements), que Julien pose lui-même.
// DATABASE_URL_NEON : son adresse Neon gardée après sa bascule (phase 5), reposable comme celle d'un client (un mot de passe
// changé avant un retour arrière) ; jamais remise à son service normal.
const SECRETS_POSES_ATELIER = ["DATABASE_URL", "DATABASE_URL_NEON", "PILOTAGE_CLE", "STRIPE_CLE", "STRIPE_SIGNATURE"];

/**
 * Un objet qui fait tourner un conteneur de l'image unique, et lui transmet les requêtes. Exportée pour le Worker de la
 * console (phase 6 de la base chez Cloudflare) : sa classe en hérite et emprunte les outils de la base, comme l'Atelier.
 */
export class Conteneur extends DurableObject {
  // Le propriétaire de la base, pour la recopie de l'option B : la famille et la juridiction viennent de la classe.
  static famille = "clients";
  static juridiction = "eu";
  // Le port où écoute le conteneur, et le chemin de sa santé : ceux du noyau. La santé rend 200 quand le service est prêt,
  // et 503 avec { etat: "refus", raison } quand l'amorce refuse d'ouvrir la base (demarrer, refusDuService).
  static port = 8080;
  static cheminSante = "/sante";

  constructor(ctx, env) {
    super(ctx, env);
    const c = ctx.container;
    if (c?.running) void ctx.blockConcurrencyWhile(() => c.setInactivityTimeout(INACTIVITE_MS));
    // R46 : le nom gardé dès qu'un appel le porte (nom()). Une erreur du stockage ici ne doit pas réinitialiser l'objet : le
    // prochain nom() réessaie.
    if (ctx.id?.name) void ctx.blockConcurrencyWhile(() => this.nom().catch(() => {}));
  }

  /**
   * Le nom de l'objet : l'identifiant du client, ou « megga » pour l'atelier. `ctx.id.name` manque quand l'objet est joint
   * par idFromString (documentation de Cloudflare, Durable Objects, api/id) ; sur le banc, il a manqué pour toute la vie
   * de l'instance quand c'était son premier appel (R46). Avant R46, la réserve joignait l'objet ainsi : après un
   * redéploiement, le premier appel d'une cellule de l'option B pouvait venir de Litestream. Le nom est gardé dans le
   * stockage dès qu'un appel le porte, puis relu ; undefined s'il n'a jamais été connu (voir nomConnu).
   */
  async nom() {
    const n = this.ctx.id?.name;
    if (n) {
      if (this.nomGarde !== n) {
        try {
          if ((await this.ctx.storage.get("nom")) !== n) await this.ctx.storage.put("nom", n);
          this.nomGarde = n;
        } catch {
          // Une panne du stockage ne coûte jamais le nom à un appel qui le porte : le prochain appel réessaie de le garder.
        }
      }
      return n;
    }
    this.nomGarde ??= (await this.ctx.storage.get("nom")) ?? undefined;
    return this.nomGarde;
  }

  /** Le nom exigé (R46) : ce qui ouvre une lignée, tire un bail ou un jeton interne le demande d'abord, avant tout effet. */
  async nomConnu(message = "nom de l'objet inconnu") {
    const n = await this.nom();
    if (!n) throw new Error(message);
    return n;
  }

  /** L'état de la recopie de la base (src/recopie.js) : incarnation, lignée, bail, témoin. */
  recopie() {
    // Une alerte déjà nommée en entier (recopie_temoin, exports_plafond) garde son nom : celui de ALERTES_A_ACQUITTER.
    this.etatRecopie ??= new EtatRecopie(this.ctx.storage, { alerter: (quoi, m) => this.noterAlerte(/^(recopie|exports)_/.test(quoi) ? quoi : `recopie_${quoi}`, m) });
    return this.etatRecopie;
  }

  /** Le registre d'effacements de la cellule (src/effacements.js). */
  registre() {
    this.registreEffacements ??= new Registre(this.ctx.storage);
    return this.registreEffacements;
  }

  /** GET /_effacements de la réserve : le registre, au titulaire du bail seul, une seule fois par bail. */
  async reserveEffacements({ bail }) {
    const r = await this.recopie().remettreRegistre({ bail });
    if (!r.ok) return r;
    return { ok: true, ...(await this.registre().tout()) };
  }

  /** POST /_restauration de la réserve : le compte rendu du service « restauration ». */
  async reserveRestauration(a) {
    // L'exercice de la bascule interrompue (exercice("perdre_rapport")) : une fois, la réserve répond et rien n'est noté.
    if (await this.ctx.storage.get("exercice_perdre_rapport")) {
      await this.ctx.storage.delete("exercice_perdre_rapport");
      return { ok: true };
    }
    return this.recopie().compteRenduRestauration(a);
  }

  /** POST /_migration de la réserve : le compte rendu du service « migration » (phase 4). */
  reserveMigration(a) {
    return this.recopie().compteRenduMigration(a);
  }

  // Les appels de la réserve (src/reserve.js), par RPC : l'objet décide de chaque écriture.
  /**
   * GET /_etat de la réserve, et le témoin avant un DeleteObjects. Une amorce d'avant la phase 3 (échange en version 1)
   * ne rejoue pas le registre d'effacements : refusée tant que le registre n'est pas vide, avec une alerte (seconde
   * relecture de la phase 3) ; la cellule repart quand la plateforme sert la nouvelle image. La version ne se négocie
   * qu'avec l'amorce, sur /_etat, qui passe toujours `protocoles` (une liste vide pour une ancienne) : Litestream
   * n'annonce rien, et ses suppressions ne se refusent jamais pour la version (troisième relecture).
   */
  async reserveEtat(a) {
    const v2 = Array.isArray(a?.protocoles) && a.protocoles.includes(PROTOCOLE);
    // Les versions annoncées par la dernière amorce : l'image du dernier démarrage, lisible dans GET …/base (troisième
    // relecture : rien ne disait quelle image servait une cellule de megga-agents après un déploiement).
    if (Array.isArray(a?.protocoles)) await this.ctx.storage.put("amorce", { protocoles: a.protocoles, quand: Date.now() });
    if (Array.isArray(a?.protocoles) && !v2 && (await this.registre().nombre()) > 0) {
      await this.noterAlerte("refus", "image trop ancienne pour rejouer le registre d'effacements : nouvel essai plus tard");
      return { ok: false, code: "version" };
    }
    return this.recopie().pourReserve(a);
  }

  reserveBail(a) {
    return this.recopie().bail(a);
  }

  reserveDebut(a) {
    // Le début d'un export (src/exports.js, qui passe son genre) : seulement si l'objet l'a demandé (exporter). Le
    // conteneur ne choisit pas « mensuel », gardé un an sous verrou (relecture des phases 1 à 3).
    if (a?.genre !== undefined && !this.servirDemandeExport(a.genre)) return { ok: false, code: "genre" };
    return this.recopie().debut(a);
  }

  /** Les demandes d'export encore en attente (exporter), gardées en mémoire ; les trop vieilles tombent ici. */
  demandesEnAttente() {
    const maintenant = Date.now();
    this.demandesExport = (this.demandesExport ?? []).filter((d) => d.jusqua > maintenant);
    return this.demandesExport;
  }

  /** Retire la plus ancienne demande d'export de ce genre encore en attente ; rend faux s'il n'y en a pas. */
  servirDemandeExport(genre) {
    const demandes = this.demandesEnAttente();
    const i = demandes.findIndex((d) => d.genre === genre);
    if (i >= 0) demandes.splice(i, 1);
    return i >= 0;
  }

  reserveFin(a) {
    return this.recopie().fin(a);
  }

  /** Le gel (plan, 5.6) : aucun service normal ne démarre, les webhooks sont gardés, les autres routes répondent 503. */
  async gel() {
    return (await this.ctx.storage.get("gel")) ?? null;
  }

  async geler(raison = "") {
    // Un gel demandé par une personne n'est jamais levé par la fin d'une restauration : le marqueur « restauration »
    // (posé par restaurer) tombe, quelle que soit la raison écrite (seconde relecture de la phase 3).
    const avant = await this.gel();
    const gel = avant ? { ...avant, restauration: false } : { depuis: Date.now(), raison: String(raison).slice(0, 200), restauration: false };
    await this.ctx.storage.put("gel", gel);
    // Pendant une restauration, le conteneur qui tourne est le service « restauration » : le gel ne l'arrête pas (il
    // serait abandonné sans compte rendu) ; l'alarme le suit jusqu'au bout, reposée ici au cas où elle se serait perdue.
    // De même pour le service « migration » (phase 4).
    const service = async () => {
      if (await this.restaurationEnCours()) return { restauration: true };
      if (await this.migrationEnCours()) return { migration: true };
      return null;
    };
    const deja = await service();
    if (deja) {
      await this.ctx.storage.setAlarm(Date.now());
      return { gel, arret: null, ...deja };
    }
    // Un démarrage en cours (il a passé le test du gel avant qu'il soit posé) va au bout ou échoue, puis l'arrêt doux
    // arrête ce qu'il a démarré : le gel ne rend jamais « fait » avec un conteneur qui démarre (constat 2).
    if (this.demarrage) await this.demarrage.catch(() => {});
    // Une migration ou une restauration ouverte pendant cette attente (le gel était déjà visible) : ce qui tourne peut
    // être son service, que l'alarme mène ; le gel ne l'arrête pas (relecture de la phase 4, I3).
    const pendant = await service();
    if (pendant) {
      await this.ctx.storage.setAlarm(Date.now());
      return { gel, arret: null, ...pendant };
    }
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

  /** Une restauration lancée ou à lancer (étape « service ») : la cellule doit rester gelée jusqu'à sa fin. */
  async restaurationEnCours() {
    if (!(await this.recopie().active())) return false;
    return (await this.recopie().charger()).restauration?.etape === "service";
  }

  /** Une migration en cours (copie, vérification, retour), ou finie mais pas encore conclue (phase 4). */
  async migrationEnCours() {
    const r = this.recopie();
    await r.charger();
    return r.migrationEnCours() || r.migrationAFinir();
  }

  /** Le nombre de webhooks gardés pendant le gel, que le dégel fera rejouer (0 pour une cellule qui n'en garde pas). */
  async webhooksGardesAuGel() {
    return (await this.ctx.storage.list({ prefix: "gel_webhook_" })).size;
  }

  async degeler() {
    // Dégeler pendant une restauration la laisserait sans suite (l'alarme ne la mène que sous le gel) : refusé.
    if (await this.restaurationEnCours()) throw new Error("une restauration est en cours : attendre sa fin (GET …/base)");
    // Pendant une migration, le service normal ne doit pas repartir : ni sur Neon pendant la copie, ni sur la base de
    // l'option B pendant un retour arrière (phase 4).
    if (await this.migrationEnCours()) throw new Error("une migration est en cours : attendre sa fin (GET …/base)");
    const etait = await this.gel();
    await this.ctx.storage.delete("gel");
    // Le premier dégel après une bascule ouvre la surveillance de 24 heures : la cellule était gelée depuis la bascule,
    // parfois des heures (R39), et rien ne servait sur l'option B (relecture de la phase 4).
    const r = this.recopie();
    const m = (await r.charger()).migration;
    if (m?.etape === "basculee" && !m.degelee) {
      m.degelee = Date.now();
      await r.enregistrer();
    }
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
    const lire = (k) => this.ctx.storage.get(k);
    const recopie = await this.recopie().resume();
    const m = recopie.migration;
    // La surveillance d'une bascule (plan, 6.2, étape 7) : depuis le dégel, jusqu'à quand, et les alertes notées depuis la
    // bascule. Avant le dégel, elle est à venir.
    const surveillance = m?.etape === "basculee" ? {
      a_venir: !m.degelee, depuis: m.degelee ?? null, jusqua: m.degelee ? m.degelee + SURVEILLANCE_MS : null,
      en_cours: Boolean(m.degelee) && Date.now() < m.degelee + SURVEILLANCE_MS,
      alertes: ((await lire("alertes")) ?? []).filter((a) => a.quand >= m.basculee).map((a) => ({ quand: a.quand, quoi: a.quoi, resolue: a.resolue })),
    } : null;
    return {
      gel: await this.gel(), recopie, conteneur: Boolean(this.ctx.container?.running), versions: this.versions(),
      restaurations: (await lire("restaurations")) ?? [], exports: (await lire("exports")) ?? null, sli: (await lire("base_sli")) ?? null,
      effacements: await this.registre().nombre(), audit: ((await lire("audit")) ?? []).slice(-HISTORIQUE_MAX), amorce: (await lire("amorce")) ?? null,
      migrations: (await lire("migrations")) ?? [], surveillance,
      // Les alertes en cours, à lire avant de les acquitter (un rappel d'effacement à redemander en est une).
      alertes: ((await lire("alertes")) ?? []).filter((a) => !a.resolue).map((a) => ({ quand: a.quand, quoi: a.quoi, message: a.message })),
    };
  }

  /**
   * Le journal des actions d'administration sur la base (plan, 5.10) : l'action, l'heure, le résultat ; jamais un contenu.
   * Gardé dans l'objet (les 50 dernières, montrées par base()), et au journal central de l'annuaire (src/journal.js, 90
   * jours) que l'atelier lit pour tous les clients à la fois. plus : { qui, l'identifiant du membre qui a agi (vide pour le
   * moteur) ; detail, des champs séparés (nombres, textes courts) }. Le résultat se lit dans le texte (« refusé : … »).
   */
  async auditer(action, resultat, plus = {}) {
    const entree = { quand: Date.now(), action, resultat: String(resultat).slice(0, 120) };
    console.log(JSON.stringify({ evt: "admin_base", proprietaire: await this.nom(), ...entree }));
    const audit = (await this.ctx.storage.get("audit")) ?? [];
    audit.push(entree);
    await this.ctx.storage.put("audit", audit.slice(-50));
    // L'atelier (et la console, qui emprunte ces outils) sous « :famille », qu'aucun identifiant de client ne peut prendre.
    const famille = this.constructor.famille;
    const client = famille === "clients" ? await this.nom().catch(() => undefined) : `:${famille}`;
    if (client) {
      const issue = plus.resultat ? { resultat: plus.resultat, raison: plus.raison ?? null } : issueDe(entree.resultat);
      await noterGeste(this.env.ANNUAIRE, { client, genre: "base", action, ...issue, qui: plus.qui ?? null, detail: plus.detail ?? null, quand: entree.quand });
    }
  }

  /** Ce que l'arrêt doux demande avant SIGTERM : rien ici (l'atelier n'a pas de tours à vider). */
  async vider() {}

  /**
   * L'arrêt doux (src/arret.js) : /interne/vider, SIGTERM, l'attente bornée ; destroy() en dernier recours, alerté.
   * Sous l'option B, le bail est retiré une fois le conteneur arrêté. Un démarrage attend la fin d'un arrêt en cours.
   */
  arreterEnDouceur(raison) {
    this.arret ??= (async () => {
      const c = this.ctx.container;
      // Le témoin d'un sommeil doux (releves.js, SOMMEIL_DOUX) : retiré avant tout arrêt, posé seulement quand l'arrêt du
      // sommeil laisse le conteneur arrêté sans destroy(). Une écriture manquée ne peut donc que le laisser absent, jamais
      // vrai à tort ; si le retrait échoue, il n'est pas reposé.
      const retire = !c?.running || (await this.ctx.storage.delete(SOMMEIL_DOUX).then(() => true, () => false));
      const r = await arreterEnDouceur(c, {
        vider: () => this.vider(),
        attenteMs: ARRET_DOUX_MS,
        alerter: (quoi, m) => this.noterAlerte(quoi, `${raison} : ${m}`),
      });
      // Arrêté ou non, lu au retour de l'arrêt : une requête peut relancer le conteneur juste après.
      if (r.tournait) r.arrete = !c.running;
      if (retire && raison === "sommeil" && r.doux === true && r.arrete) await this.ctx.storage.put(SOMMEIL_DOUX, true).catch(() => {});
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
    // La même alerte, encore en cours : son heure et son compte avancent, elle ne se double pas (une alerte qui se répète
    // ne pousse plus les autres dehors ; seconde relecture de la phase 3).
    const meme = alertes.find((a) => !a.resolue && a.quoi === quoi && a.message === message);
    if (meme) {
      Object.assign(meme, { quand: Date.now(), fois: (meme.fois ?? 1) + 1 });
      await this.ctx.storage.put("alertes", alertes).catch(() => {});
      return;
    }
    alertes.push({ quand: Date.now(), quoi, message, resolue: null });
    // Au-delà de ALERTES_MAX, les plus anciennes partent : les résolues d'abord, puis les doublons en cours d'un genre qui se
    // lève seul (une autre alerte du même genre reste en cours). Jamais une alerte à acquitter, poussée dehors par d'autres
    // qui vont et viennent (relecture de la phase 3) ; jamais la dernière alerte en cours d'un genre : derrière dix alertes
    // à acquitter, « injoignable » ou « base_export » partaient aussitôt posées (relectures de la PR 284).
    const encore = (a, k, liste) => !a.resolue && liste.some((b, j) => j !== k && !b.resolue && b.quoi === a.quoi);
    let garder = alertes;
    while (garder.length > ALERTES_MAX) {
      let i = garder.findIndex((a) => a.resolue);
      if (i < 0) i = garder.findIndex((a, k, l) => !ALERTES_A_ACQUITTER.has(a.quoi) && encore(a, k, l));
      if (i < 0) break;
      garder = garder.filter((_, k) => k !== i);
    }
    // À la borne de ALERTES_EN_COURS_MAX, il ne reste que des alertes à acquitter et des genres seuls qui se lèvent seuls :
    // d'abord le plus ancien doublon d'un genre à acquitter (le genre reste dans la liste) ; puis la plus ancienne alerte
    // d'un genre qui se lève seul, sauf « injoignable » (sa mesure, une base_*, la reposera) ; en dernier recours la plus
    // ancienne, un filet qu'aucun ensemble de genres d'aujourd'hui n'atteint (13 genres à acquitter, une dizaine qui se
    // lèvent seuls). Troisième relecture de la PR 284 : une alerte à acquitter partait avant les alertes de la base.
    while (garder.length > ALERTES_EN_COURS_MAX) {
      let i = garder.findIndex((a, k, l) => ALERTES_A_ACQUITTER.has(a.quoi) && encore(a, k, l));
      if (i < 0) i = garder.findIndex((a) => !ALERTES_A_ACQUITTER.has(a.quoi) && a.quoi !== INJOIGNABLE);
      if (i < 0) i = 0;
      garder = garder.filter((_, k) => k !== i);
    }
    await this.ctx.storage.put("alertes", garder).catch(() => {});
  }

  /**
   * Le conteneur répond de nouveau : les pannes en cours sont marquées résolues, avec l'heure, sauf celles qu'une personne
   * doit acquitter et celles que leur mesure lève : la base (evaluerBase), l'atelier injoignable (Atelier.relayerAlertes).
   */
  async resoudreAlertes() {
    const alertes = (await this.ctx.storage.get("alertes")) ?? [];
    const garder = (a) => a.resolue || ALERTES_A_ACQUITTER.has(a.quoi) || ALERTES_BASE.has(a.quoi) || a.quoi === INJOIGNABLE;
    if (alertes.every(garder)) return;
    const maintenant = Date.now();
    await this.ctx.storage.put("alertes", alertes.map((a) => (garder(a) ? a : { ...a, resolue: maintenant })));
  }

  /**
   * Les alertes de la base de l'option B (src/alertes.js, alertesDeLaBase), d'après les SLI du dernier relevé et le
   * dernier export : une alerte nouvelle est notée, une alerte dont la mesure est redescendue est levée.
   */
  async evaluerBase(maintenant = Date.now()) {
    const sli = await this.ctx.storage.get("base_sli");
    const exports = await this.ctx.storage.get("exports");
    // Des SLI de plus d'une heure (un relevé qui échoue) ne disent rien : les alertes qu'ils portent ne sont ni levées ni
    // posées (la règle « Agent silencieux » couvre ce cas) ; seul l'âge de l'export se juge encore.
    const frais = Boolean(sli && maintenant - sli.quand < 3_600_000);
    const actives = alertesDeLaBase({ base: frais ? sli : null, dernierExport: exports?.dernier ?? null, active_depuis: exports?.depuis ?? null, maintenant });
    const jugees = frais ? ALERTES_BASE : new Set(["base_export"]);
    const alertes = (await this.ctx.storage.get("alertes")) ?? [];
    const quoi = new Set(actives.map((a) => a.quoi));
    let change = false;
    const suite = alertes.map((a) => {
      if (!a.resolue && jugees.has(a.quoi) && !quoi.has(a.quoi)) {
        change = true;
        return { ...a, resolue: maintenant };
      }
      return a;
    });
    if (change) await this.ctx.storage.put("alertes", suite);
    for (const a of actives) if (!suite.some((x) => !x.resolue && x.quoi === a.quoi)) await this.noterAlerte(a.quoi, a.message);
    return actives;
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
      const reponse = await this.ctx.container.getTcpPort(this.constructor.port).fetch(transmise);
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

  /**
   * Un réveil est en cours : le démarrage du moment (pret) n'a pas fini, et il a lancé le conteneur (lancerConteneur), va
   * le lancer (conteneur encore arrêté), ou l'attend (allumé, mais sa santé ne répond pas encore : demarrer). La simple
   * vérification de santé d'un conteneur qui répond n'en est pas un.
   */
  get reveilEnCours() {
    return Boolean(this.demarrage && (this.reveil === this.demarrage || !this.ctx.container?.running));
  }

  /**
   * Avant tout démarrage du conteneur (lancerConteneur, une restauration, une migration) : le sommeil d'avant ne vaut
   * plus pour ce qui va tourner. L'objet d'un client lève en plus « endormi » sur sa ligne d'état (AgentClient).
   */
  async leverSommeil() {
    if ((await this.ctx.storage.get(SOMMEIL_DOUX)) === undefined) return false;
    await this.ctx.storage.delete(SOMMEIL_DOUX);
    return true;
  }

  async demarrer() {
    if (await this.gel()) throw new Error("cellule gelée");
    const c = this.ctx.container;
    const allumeALEntree = Boolean(c.running);
    if (!allumeALEntree) await this.lancerConteneur(c);
    // La raison d'un arrêt, quand la plateforme la donne (monitor() se résout ou échoue à la sortie du conteneur), suivie
    // seulement quand le conteneur ne répond pas tout de suite. Chaque suivi porte son numéro : la promesse d'une
    // instance précédente qui se résout tard n'écrit rien.
    let raison = null;
    let suivi = 0;
    const suivre = () => {
      // Une ligne au démarrage lent seulement, pas à chaque requête : l'état vu à l'entrée départage les deux lectures de
      // l'étude coupure-remplacer.md (2.3, PR 343).
      if (!suivi) console.log(JSON.stringify({ evt: "demarrer", objet: this.ctx.id.toString(), running: allumeALEntree }));
      const n = ++suivi;
      raison = null;
      const garder = (r) => n === suivi && (raison = r);
      try {
        c.monitor?.().then(() => garder("sortie"), (e) => garder(String(e?.message ?? e).slice(0, 200)));
      } catch (e) {
        garder(String(e?.message ?? e).slice(0, 200));
      }
    };
    await c.setInactivityTimeout(INACTIVITE_MS);
    const port = c.getTcpPort(this.constructor.port);
    let derniere;
    let relances = 0;
    for (const fin = Date.now() + DEMARRAGE_MS; Date.now() < fin; ) {
      if (!c.running && relances < RELANCES_MAX && !(await this.recopie().active())) {
        relances++;
        console.log(JSON.stringify({ evt: "demarrer_relance", objet: this.ctx.id.toString(), n: relances, raison }));
        if (Date.now() + RELANCE_PAUSE_MS >= fin) break;
        await scheduler.wait(RELANCE_PAUSE_MS);
        if (this.arret) await this.arret; // un arrêt doux en cours va au bout avant de relancer (comme pret)
        if (await this.gel()) throw new Error("cellule gelée"); // posé pendant la pause : rien n'est touché
        if (c.running) continue; // reparti pendant la pause : jamais un second start()
        await this.lancerConteneur(c);
        suivre();
        continue;
      }
      let refus = null;
      try {
        const r = await port.fetch(santeDe(this), { signal: AbortSignal.timeout(1000) });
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
      if (!suivi) suivre();
      this.reveil = this.demarrage; // allumé mais pas encore prêt : la passe du sommeil ne l'arrête pas (reveilEnCours)
      await scheduler.wait(200);
    }
    throw new Error("le conteneur ne répond pas", { cause: derniere });
  }

  /** Lance le conteneur arrêté : le refus de l'amorce et le gel respectés, l'option B par son bail. */
  async lancerConteneur(c) {
    const refus = await this.ctx.storage.get("refus");
    if (refus && Date.now() < refus.jusqua) throw new Error(`refus de l'amorce, nouvel essai après ${new Date(refus.jusqua).toISOString()}`);
    const env = await this.environnement();
    // Le commit déployé (wrangler deploy --tag), quand l'image construite par Cloudflare ne le connaît pas.
    const revision = this.env.VERSION_PORTE?.tag;
    if (revision) env.MEGGA_REVISION = revision;
    // Le seul passage de tout démarrage du service, relance comprise (demarrer) : le réveil est marqué (reveilEnCours,
    // qui retombe seul à la fin du démarrage), et le témoin du sommeil est levé ici.
    this.reveil = this.demarrage;
    await this.leverSommeil();
    if (await this.recopie().active()) await this.demarrerRecopie(c, env);
    else {
      if (await this.gel()) throw new Error("cellule gelée"); // posé pendant les attentes ci-dessus
      c.start({ enableInternet: true, env });
    }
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
  /**
   * L'incarnation de la cellule, tirée au besoin et inscrite dans l'annuaire avant tout bail (au premier démarrage de
   * l'option B, ou à l'ouverture d'une migration depuis Neon).
   */
  async assurerIncarnation() {
    const r = this.recopie();
    const { famille, juridiction } = this.constructor;
    if (!(await r.charger()).incarnation) {
      // Avant de tirer une incarnation neuve : aucun dossier de ce propriétaire dans le seau. Sinon, le stockage de
      // l'objet a été perdu (l'atelier n'a pas d'annuaire pour le dire) : refus, jamais une base vide (constat 4).
      const seau = this.env[LIAISONS[juridiction].recopies];
      if (!seau) throw new Error("seau des recopies absent");
      const nom = await this.nomConnu();
      const deja = await seau.list({ prefix: `${famille}/${nom}/`, limit: 1 });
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
    return incarnation;
  }

  async demarrerRecopie(c, env) {
    const identifiant = await this.nomConnu();
    const r = this.recopie();
    const { famille, juridiction } = this.constructor;
    await this.assurerIncarnation();
    const bail = await r.nouveauBail("normal");
    if (await this.gel()) {
      // Le gel est arrivé pendant l'attente des écritures : rien ne démarre.
      await r.retirerBail();
      throw new Error("cellule gelée");
    }
    const props = await r.props({ famille, identifiant, juridiction, objet: this.ctx.id.toString() });
    env.MEGGA_RECOPIE = "1";
    env.DATABASE_URL = `sqlite:///${CHEMIN_BASE}`;
    delete env.DATABASE_URL_NEON;
    // La clé publique des sauvegardes (une variable du Worker, jamais la privée) : sans elle, aucun export chiffré.
    if (this.env.SAUVEGARDES_CLE_PUBLIQUE) env.MEGGA_SAUVEGARDES_CLE = this.env.SAUVEGARDES_CLE_PUBLIQUE;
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
    // R46 : jamais un jeton tiré du nom vide (le même pour tout objet sans nom).
    return jetonInterne(this.env.ADMIN_TOKEN, await this.nomConnu("nom de l'objet inconnu : pas de jeton interne"));
  }

  /** Avant SIGTERM, le noyau finit ses tours (/interne/vider) ; un conteneur qui ne répond plus est signalé quand même. */
  async vider() {
    const r = await this.ctx.container
      .getTcpPort(this.constructor.port)
      .fetch("http://container/interne/vider", { method: "POST", headers: { "x-megga-interne": await this.jeton() }, signal: AbortSignal.timeout(VIDER_MS) });
    await r.body?.cancel();
  }

  async incarnationAnnuaire() {
    return incarnationDe(this.env.ANNUAIRE, await this.nom());
  }

  async inscrireIncarnation(incarnation) {
    return inscrireIncarnation(this.env.ANNUAIRE, await this.nom(), incarnation);
  }

  /**
   * Passe une cellule à l'option B (phase 3 : le client des exercices, qui naît sur l'option B). Refusé pour une cellule
   * qui a une base Neon : sa migration (phase 4) a sa propre route, avec la copie et la réconciliation.
   */
  async activerOptionB(qui = null) {
    const secrets = (await this.ctx.storage.get("secrets")) ?? {};
    if (secrets.DATABASE_URL || secrets.DATABASE_URL_NEON) throw new Error("cette cellule a une base Neon : la migrer (phase 4), pas l'activer");
    if (!this.env[LIAISONS[this.constructor.juridiction].recopies]) throw new Error("seau des recopies absent");
    const avant = await this.recopie().active();
    await this.recopie().activer(true);
    if (!avant) {
      const exports = (await this.ctx.storage.get("exports")) ?? {};
      await this.ctx.storage.put("exports", { ...exports, depuis: exports.depuis ?? Date.now() });
    }
    await this.redemarrer();
    await this.auditer("activer", avant ? "déjà active" : "activée", { qui, detail: { deja: avant } });
    return { active: true, deja: avant };
  }

  /**
   * Restaurer la base à un instant donné (`quand`, en ms) ou depuis un export (`export` et sa clé de données) (plan, 5.11) :
   * une lignée neuve est ouverte, la cellule gelée et arrêtée en douceur, puis l'alarme lance et suit le service
   * « restauration ». Rend tout de suite ; base() montre l'avancement, et l'historique des restaurations la durée.
   */
  async restaurer({ quand = null, export: cleExport = null, cle_donnees = null } = {}, qui = null) {
    // R46 : jamais une lignée, un bail ou un gel ouverts sous un nom inconnu.
    const proprietaire = await this.nomConnu();
    const r = this.recopie();
    if (!(await r.active())) throw new Error("la cellule n'est pas sur l'option B");
    const gel = await this.gel();
    // La lignée neuve d'abord : elle valide la demande (instant dans la fenêtre, export bien formé) avant tout arrêt, et
    // aucun service normal ne peut plus démarrer (nouveauBail le refuse tant qu'elle est en cours). Le gel ensuite ; un
    // objet évincé entre les deux le retrouve posé par l'alarme (avancerRestauration).
    // Le gel de la restauration porte sa raison : à la fin, seul celui-là est levé (un gel posé avant par une personne
    // reste ; celui d'une restauration ratée est levé par la suivante, réussie).
    const o = await r.ouvrirRestauration({ quand, export: cleExport, cle_donnees, proprietaire });
    if (!gel) await this.ctx.storage.put("gel", { depuis: Date.now(), raison: "restauration", restauration: true });
    // L'arrêt doux et le service se font à l'alarme : la route rend tout de suite.
    await this.ctx.storage.setAlarm(Date.now());
    await this.auditer("restaurer", `${quand !== null ? "instant" : "export"}, lignée ${o.cible}`,
      { qui, detail: { genre: quand !== null ? "instant" : "export", lignee: o.cible, instant: quand } });
    return { ...o, etape: "service" };
  }

  /**
   * Le témoin retiré, la ligne d'état du client ne dit plus « endormi », et le prochain passage de l'alarme fait un relevé
   * sans attendre le quart d'heure. L'écriture dans l'annuaire (releves.js, leverEndormi, qui ne lève rien) n'est pas
   * attendue : le réveil d'un client ne dépend jamais de l'annuaire. Perdue, ce premier relevé la reprend.
   */
  async leverSommeil() {
    if (!(await super.leverSommeil())) return false;
    await this.ctx.storage.delete("releve_le").catch(() => {});
    this.levee = leverEndormi(this);
    this.ctx.waitUntil?.(this.levee);
    return true;
  }

  /** Le service « restauration » : un conteneur sans secret ni configuration, avec la réserve et l'entrée des exports. */
  async demarrerRestauration(c) {
    await this.leverSommeil();
    const identifiant = await this.nomConnu();
    const r = this.recopie();
    const { famille, juridiction } = this.constructor;
    await r.nouveauBail("restauration");
    const props = await r.props({ famille, identifiant, juridiction, objet: this.ctx.id.toString() });
    const env = { MEGGA_RECOPIE: "1", DATABASE_URL: `sqlite:///${CHEMIN_BASE}` };
    if (this.env.VERSION_PORTE?.tag) env.MEGGA_REVISION = this.env.VERSION_PORTE.tag;
    c.start({ enableInternet: true, env });
    await c.interceptOutboundHttp(HOTE_RESERVE, this.ctx.exports.Reserve({ props }));
    if (this.env[LIAISONS[juridiction].exports]) await c.interceptOutboundHttp(HOTE_EXPORTS, this.ctx.exports.Exports({ props }));
  }

  /**
   * Fait avancer une restauration en cours, à l'alarme (sous le gel) : lancer le service, attendre l'arrêt de son
   * conteneur, puis basculer sur la lignée neuve (seulement avec un compte rendu vérifié contre le témoin) ou l'abandonner.
   * Rend vrai si une restauration est en cours (l'alarme est alors reposée ici).
   */
  async avancerRestauration(maintenant = Date.now()) {
    const r = this.recopie();
    if (!(await r.active())) return false;
    const e = await r.charger();
    const rest = e.restauration;
    // Conclue mais pas encore finie (un objet redémarré entre les deux) : l'historique, l'alerte ou le dégel restent à faire.
    if (rest && ["finie", "echec"].includes(rest.etape) && rest.historise === false) {
      await this.finirRestauration(maintenant);
      return true;
    }
    if (!rest || rest.etape !== "service") return false;
    // Le gel tient pendant toute la restauration (posé par restaurer() ; reposé ici s'il manque).
    if (!(await this.gel())) await this.ctx.storage.put("gel", { depuis: maintenant, raison: "restauration", restauration: true });
    const c = this.ctx.container;
    if (!rest.lance) {
      try {
        // Un arrêt doux en cours (celui d'un gel) va au bout avant tout lancement : sinon, il prendrait le conteneur du
        // service pour celui qu'il arrête (relecture de la phase 4, I3).
        if (this.arret) await this.arret;
        if (c.running) await this.arreterEnDouceur("restauration");
        await this.demarrerRestauration(c);
        // L'heure du lancement, pas celle du début de l'alarme : l'arrêt doux et l'attente des écritures ont pu prendre
        // des minutes, et la garde « jeune » plus bas se compte depuis le lancement (relecture des phases 1 à 3).
        rest.lance = Date.now();
        await r.enregistrer();
      } catch (err) {
        // Un lancement raté après start() (une interception refusée) : rien ne reste allumé, et son bail ne vaut plus rien
        // (relecture de la phase 4).
        if (c.running) await arreterEnDouceur(c, { alerter: (quoi, m) => this.noterAlerte(quoi, `lancement raté : ${m}`) });
        await r.retirerBail();
        await r.abandonnerRestauration(`service de restauration non lancé : ${String(err?.message ?? err).slice(0, 120)}`);
        await this.finirRestauration(maintenant);
        return true;
      }
      await this.ctx.storage.setAlarm(maintenant + SUIVI_RESTAURATION_MS);
      return true;
    }
    // Une amorce qui refuse (le secret déjà remis : un conteneur relancé par la plateforme ; une demande qu'elle juge
    // invalide) ne rend pas compte et attend SIGTERM : son /sante le dit, la restauration échoue tout de suite au lieu
    // d'attendre deux heures (première relecture de la phase 4).
    if (!rest.rapport && c.running) {
      const refus = await this.refusDuService(c);
      // Le compte rendu a pu arriver pendant la lecture de /sante : sa raison, la vraie, reste (seconde relecture).
      if (refus && !rest.rapport) {
        rest.rapport = { ok: false, raison: `refus de l'amorce : ${refus}`, quand: maintenant };
        await r.enregistrer();
      }
    }
    // Le service tourne encore ; ou il vient d'être lancé, sans compte rendu : un conteneur qui démarre peut ne pas encore
    // paraître allumé, et il ne faut jamais conclure à un arrêt qu'il n'a pas fait.
    const jeune = !rest.rapport && maintenant - rest.lance < DEMARRAGE_RESTAURATION_MS;
    // Le compte rendu arrivé, le service a fini (il ne l'envoie qu'après l'arrêt propre de Litestream) : on conclut.
    if (!rest.rapport && (c.running || jeune) && maintenant - rest.lance < RESTAURATION_MAX_MS) {
      await this.ctx.storage.setAlarm(maintenant + SUIVI_RESTAURATION_MS);
      return true;
    }
    // Encore allumé avec un compte rendu : un conteneur relancé par la plateforme après la fin du service (même bail, il
    // refuse faute de secret ; vu sur le banc local) ; sans compte rendu : un service trop long. Arrêté dans les deux cas.
    if (c.running) await arreterEnDouceur(c, { alerter: (quoi, m) => this.noterAlerte(quoi, rest.rapport ? `après la restauration : ${m}` : `restauration trop longue : ${m}`) });
    await r.retirerBail();
    await r.terminerRestauration();
    await this.finirRestauration(maintenant);
    return true;
  }

  /**
   * Le refus d'une amorce de service (restauration, migration), lu sur son /sante (503, état « refus ») : la raison, ou
   * null (le service travaille, ou ne répond pas encore).
   */
  async refusDuService(c) {
    try {
      const r = await c.getTcpPort(this.constructor.port).fetch(santeDe(this), { signal: AbortSignal.timeout(2000) });
      if (r.status !== 503) {
        await r.body?.cancel();
        return null;
      }
      const corps = await r.json().catch(() => null);
      if (corps?.etat !== "refus") return null;
      const raison = String(corps.raison ?? "refus").slice(0, 160);
      // Un service relancé par la plateforme après sa fin (le même bail) trouve le secret déjà remis : ce n'est pas, le plus
      // souvent, un autre processus qui l'a pris (seconde relecture).
      return /déjà été remis/.test(raison) ? `${raison} (le plus souvent un conteneur relancé par la plateforme, le même bail)` : raison;
    } catch {
      return null;
    }
  }

  /**
   * La fin d'une restauration : l'historique, l'alerte d'un échec, et le dégel si la restauration l'avait posé. Rejouable
   * sans doublon (un objet redémarré au milieu la reprend à l'alarme) : marquée « historisée » à la fin seulement.
   */
  async finirRestauration(maintenant = Date.now()) {
    this.cacheSuivi?.clear(); // le suivi gardé en mémoire date d'avant la restauration
    const r = this.recopie();
    const rest = (await r.charger()).restauration;
    const ok = rest.etape === "finie";
    const historique = (await this.ctx.storage.get("restaurations")) ?? [];
    if (!historique.some((h) => h.id === rest.id)) {
      // L'alerte d'abord : une reprise après une coupure la pose de nouveau plutôt que jamais (noterAlerte ne la double pas).
      if (!ok) await this.noterAlerte("recopie_restauration", `restauration en échec, lignée ${rest.cible} abandonnée : ${rest.raison}`);
      const fin = rest.finie ?? maintenant;
      historique.push({ id: rest.id, genre: rest.quand !== null ? "instant" : "export", demandee: rest.demandee, finie: fin,
        duree_s: Math.round((fin - rest.demandee) / 100) / 10, service_s: rest.rapport?.duree_s ?? null, ok, lignee: ok ? rest.cible : null,
        raison: ok ? null : rest.raison });
      await this.ctx.storage.put("restaurations", historique.slice(-HISTORIQUE_MAX));
      // La cellule reste gelée sur sa lignée d'avant : une personne décide (relancer, ou dégeler).
      await this.auditer("restauration finie", ok ? `basculée sur la lignée ${rest.cible}` : `échec : ${rest.raison}`,
        { detail: { genre: rest.quand !== null ? "instant" : "export", lignee: rest.cible, debut: rest.demandee, fin, duree_s: Math.round((fin - rest.demandee) / 100) / 10 } });
    }
    rest.historise = true;
    await r.enregistrer();
    if (ok && (await this.gel())?.restauration === true) await this.degeler();
    else await this.ctx.storage.setAlarm(maintenant + VEILLE_MS);
  }

  // La migration d'une cellule de Neon vers l'option B, et son retour arrière (phase 4 ; plan, 6.2).

  /** Le gel posé par une personne (pas celui d'une restauration) : la migration et le retour arrière l'exigent. */
  async gelDUnePersonne() {
    const gel = await this.gel();
    return Boolean(gel) && gel.restauration !== true;
  }

  /**
   * Migrer la cellule de Neon vers l'option B (plan, 6.2, étapes 3 à 5). La cellule doit être gelée par une personne
   * (étape 2) et le droit d'écriture du rôle Neon retiré (le service le vérifie). Rend tout de suite ; l'alarme lance la
   * copie, puis la vérification, puis bascule sans aucun écart. La cellule reste gelée : une personne lève le gel après
   * avoir lu le compte rendu (étape 6).
   */
  async migrer(qui = null) {
    // R46 : jamais une lignée, un bail ou un gel ouverts sous un nom inconnu.
    const proprietaire = await this.nomConnu();
    const r = this.recopie();
    if (await r.active()) throw new Error("la cellule est déjà sur l'option B");
    const secrets = (await this.ctx.storage.get("secrets")) ?? {};
    if (!secrets.DATABASE_URL) throw new Error("aucune base Neon pour cette cellule");
    if (!(await this.gelDUnePersonne())) throw new Error("geler d'abord la cellule (…/base/geler), puis retirer le droit d'écriture du rôle Neon");
    if (!this.env[LIAISONS[this.constructor.juridiction].recopies]) throw new Error("seau des recopies absent");
    await this.assurerIncarnation();
    // L'annuaire (D1) laisse passer d'autres requêtes : un dégel a pu lever le gel pendant l'appel (première relecture).
    if (!(await this.gelDUnePersonne())) throw new Error("geler d'abord la cellule (…/base/geler) : le gel a été levé pendant l'ouverture");
    const o = await r.ouvrirMigration({ proprietaire });
    await this.ctx.storage.setAlarm(Date.now());
    await this.auditer("migrer", `copie depuis Neon vers la lignée ${o.lignee}`, { qui, detail: { lignee: o.lignee } });
    return { ...o, etape: "copie" };
  }

  /**
   * Le retour arrière d'une cellule basculée vers Neon (plan, 6.2, étape 8). La cellule doit être gelée par une personne
   * et le droit d'écriture du rôle Neon rendu (le service le vérifie). L'alarme lance le service, qui ramène la base de
   * l'option B dans Neon ; sans aucun écart, la cellule repart sur Neon (gelée jusqu'à ce qu'une personne lève le gel).
   */
  async revenir(qui = null) {
    // R46 : jamais une lignée, un bail ou un gel ouverts sous un nom inconnu.
    const proprietaire = await this.nomConnu();
    const r = this.recopie();
    if (!(await r.active())) throw new Error("la cellule n'est pas sur l'option B");
    const secrets = (await this.ctx.storage.get("secrets")) ?? {};
    if (!secrets.DATABASE_URL_NEON) throw new Error("aucune adresse Neon gardée pour cette cellule : pas de retour arrière");
    if (!(await this.gelDUnePersonne())) throw new Error("geler d'abord la cellule (…/base/geler), puis rendre le droit d'écriture du rôle Neon");
    const o = await r.ouvrirRetour({ proprietaire });
    await this.ctx.storage.setAlarm(Date.now());
    await this.auditer("revenir", `retour arrière depuis la lignée ${o.lignee}`, { qui, detail: { lignee: o.lignee } });
    return { ...o, etape: "retour" };
  }

  /**
   * Le service « migration » : un conteneur sans configuration ni secret de MEGGA, avec la réserve et l'adresse Neon de la
   * cellule (la copie la lit en lecture seule ; le retour y écrit). Jamais l'entrée des exports.
   */
  async demarrerMigration(c) {
    await this.leverSommeil();
    const identifiant = await this.nomConnu();
    const r = this.recopie();
    const m = (await r.charger()).migration;
    const secrets = (await this.ctx.storage.get("secrets")) ?? {};
    const neon = m.genre === "retour" ? secrets.DATABASE_URL_NEON : secrets.DATABASE_URL;
    if (!neon) throw new Error("adresse Neon absente des secrets de la cellule");
    const { famille, juridiction } = this.constructor;
    await r.nouveauBail("migration");
    const props = await r.props({ famille, identifiant, juridiction, objet: this.ctx.id.toString() });
    const env = { MEGGA_RECOPIE: "1", DATABASE_URL: `sqlite:///${CHEMIN_BASE}`, DATABASE_URL_NEON: neon };
    if (this.env.VERSION_PORTE?.tag) env.MEGGA_REVISION = this.env.VERSION_PORTE.tag;
    c.start({ enableInternet: true, env });
    await c.interceptOutboundHttp(HOTE_RESERVE, this.ctx.exports.Reserve({ props }));
  }

  /**
   * Fait avancer une migration, à l'alarme (sous le gel) : lancer le service pour l'étape (copie, vérification, retour),
   * attendre l'arrêt de son conteneur, puis conclure l'étape (src/recopie.js, terminerMigration). Rend vrai si une
   * migration est en cours (l'alarme est alors reposée ici).
   */
  async avancerMigration(maintenant = Date.now()) {
    const r = this.recopie();
    await r.charger();
    if (r.migrationAFinir()) {
      await this.finirMigration(maintenant);
      return true;
    }
    if (!r.migrationEnCours()) return false;
    const m = r.etat.migration;
    // Le gel tient pendant toute la migration (posé par une personne ; reposé ici s'il manque).
    if (!(await this.gel())) await this.ctx.storage.put("gel", { depuis: maintenant, raison: "migration", restauration: false });
    const c = this.ctx.container;
    if (!m.lance) {
      try {
        if (this.arret) await this.arret; // un arrêt doux en cours va au bout (comme pour la restauration)
        if (c.running) await this.arreterEnDouceur("migration");
        await this.demarrerMigration(c);
        m.lance = Date.now(); // l'heure du lancement, comme pour la restauration
        await r.enregistrer();
      } catch (err) {
        // Comme pour la restauration : un conteneur lancé avec l'adresse Neon ne reste jamais allumé après un lancement raté.
        if (c.running) await arreterEnDouceur(c, { alerter: (quoi, msg) => this.noterAlerte(quoi, `lancement raté : ${msg}`) });
        await r.retirerBail();
        await r.echouerMigration(`service de migration non lancé : ${String(err?.message ?? err).slice(0, 120)}`);
        await this.finirMigration(maintenant);
        return true;
      }
      await this.ctx.storage.setAlarm(maintenant + SUIVI_RESTAURATION_MS);
      return true;
    }
    // Une amorce qui refuse sans rendre compte (comme pour la restauration) : l'étape échoue tout de suite.
    if (!m.rapport && c.running) {
      const refus = await this.refusDuService(c);
      if (refus && !m.rapport) {
        m.rapport = { ok: false, raison: `refus de l'amorce : ${refus}`, quand: maintenant };
        await r.enregistrer();
      }
    }
    // Comme pour la restauration : jamais conclure à l'arrêt d'un service lancé depuis moins de 30 s sans compte rendu.
    const jeune = !m.rapport && maintenant - m.lance < DEMARRAGE_RESTAURATION_MS;
    // Un service qui n'a jamais appelé la réserve après quelques minutes : une image sans amorce (servie un moment après un
    // déploiement) qui ne rendra jamais compte ; il est arrêté sans attendre le délai de deux heures.
    const muet = !m.rapport && !r.etat.bail?.remis && maintenant - m.lance >= MIGRATION_MUETTE_MS;
    if (!m.rapport && !muet && (c.running || jeune) && maintenant - m.lance < MIGRATION_MAX_MS) {
      await this.ctx.storage.setAlarm(maintenant + SUIVI_RESTAURATION_MS);
      return true;
    }
    if (muet) {
      m.rapport = { ok: false, raison: "le service n'a jamais appelé la réserve (une image sans amorce ?)", quand: maintenant };
      await r.enregistrer();
    }
    if (c.running) await arreterEnDouceur(c, { alerter: (quoi, msg) => this.noterAlerte(quoi, m.rapport ? `après la migration : ${msg}` : `migration trop longue : ${msg}`) });
    await r.retirerBail();
    const etape = m.etape;
    const fin = await r.terminerMigration();
    await this.auditer(`migration, ${etape}`, fin.suite ? "copie faite, vérification à suivre" : fin.bascule ? `basculée sur la lignée ${fin.lignee}` : fin.retour ? "revenue sur Neon" : `échec : ${fin.raison}`,
      { detail: { etape, lignee: fin.lignee ?? null } });
    if (fin.suite) {
      await this.ctx.storage.setAlarm(maintenant);
      return true;
    }
    await this.finirMigration(maintenant);
    return true;
  }

  /**
   * La fin d'une migration (basculée, revenue ou en échec) : les secrets (l'adresse Neon gardée à part après la bascule,
   * remise après le retour), l'historique, l'alerte d'un échec. La cellule reste gelée : une personne lève le gel.
   * Rejouable sans doublon (un objet redémarré au milieu la reprend à l'alarme).
   */
  async finirMigration(maintenant = Date.now()) {
    this.cacheSuivi?.clear();
    const r = this.recopie();
    const m = (await r.charger()).migration;
    if (!m || m.historise !== false) return;
    const secrets = (await this.ctx.storage.get("secrets")) ?? {};
    if (m.etape === "basculee" && secrets.DATABASE_URL) {
      // L'adresse Neon n'est plus jamais remise au service normal : gardée pour le retour arrière (5.6).
      const { DATABASE_URL, ...reste } = secrets;
      await this.ctx.storage.put("secrets", { ...reste, DATABASE_URL_NEON: DATABASE_URL });
    }
    if (m.etape === "revenue" && secrets.DATABASE_URL_NEON) {
      const { DATABASE_URL_NEON, ...reste } = secrets;
      await this.ctx.storage.put("secrets", { ...reste, DATABASE_URL: DATABASE_URL_NEON });
    }
    const surNeon = m.etape === "revenue" || (m.etape === "echec" && m.genre === "aller");
    if (surNeon) {
      // Un effacement demandé pendant la migration (ou, pour le retour, après le lancement du service, qui a lu le registre
      // avant) : sur Neon, rien ne le rejoue. Une alerte, pour le redemander (déroulé 6).
      const depuis = m.genre === "retour" ? (m.lance ?? m.demandee) : m.demandee;
      const tard = (await this.registre().entrees()).filter((x) => x.quand >= depuis).length;
      if (tard) await this.noterAlerte("base_effacements", `${tard} effacement(s) demandé(s) pendant la migration : à redemander maintenant que la cellule est sur Neon`);
    }
    if (m.etape === "revenue") {
      // Les alertes de la base (l'écart de recopie, la taille...) ne se jugent plus sur Neon : levées, sinon elles resteraient
      // en cours pour toujours (première relecture).
      const alertes = (await this.ctx.storage.get("alertes")) ?? [];
      if (alertes.some((a) => !a.resolue && ALERTES_BASE.has(a.quoi))) {
        await this.ctx.storage.put("alertes", alertes.map((a) => (!a.resolue && ALERTES_BASE.has(a.quoi) ? { ...a, resolue: maintenant } : a)));
      }
    }
    if (m.etape === "basculee") {
      const exports = (await this.ctx.storage.get("exports")) ?? {};
      await this.ctx.storage.put("exports", { ...exports, depuis: exports.depuis ?? maintenant });
    }
    const historique = (await this.ctx.storage.get("migrations")) ?? [];
    if (!historique.some((h) => h.id === m.id)) {
      if (m.etape === "echec") await this.noterAlerte("recopie_migration", `${m.genre === "retour" ? "retour arrière" : "migration"} en échec (${m.echouee_a}) : ${m.raison}`);
      const fin = m.finie ?? maintenant;
      const resume = (x) => (x ? { duree_s: x.duree_s, lignes: x.lignes, tables: x.tables, effacees: x.effacees, touchees: x.touchees, ecarts: x.ecarts, comparees: x.comparees ?? null } : null);
      historique.push({
        id: m.id, genre: m.genre, demandee: m.demandee, finie: fin, duree_s: Math.round((fin - m.demandee) / 100) / 10, etape: m.etape, ok: m.etape !== "echec",
        lignee: m.lignee, raison: m.etape === "echec" ? m.raison : null, copie: resume(m.copie), verification: resume(m.verification), retour: resume(m.retour),
      });
      await this.ctx.storage.put("migrations", historique.slice(-HISTORIQUE_MAX));
      await this.auditer("migration finie", m.etape === "basculee" ? `basculée sur la lignée ${m.lignee}, gel à lever` : m.etape === "revenue" ? "revenue sur Neon, gel à lever" : `échec : ${m.raison}`,
        { detail: { genre: m.genre, etape: m.etape, lignee: m.lignee, debut: m.demandee, fin, duree_s: Math.round((fin - m.demandee) / 100) / 10 } });
    }
    m.historise = true;
    await r.enregistrer();
    await this.ctx.storage.setAlarm(maintenant + VEILLE_MS);
  }

  /**
   * Effacer une personne (plan, 5.9) : d'abord le registre (son empreinte, jamais son numéro), puis la base, par le
   * conteneur, avec la recopie confirmée. Une cellule gelée ou injoignable : l'effacement se fera au prochain démarrage,
   * par le rejeu du registre (option B) ; sur Neon, il faut le redemander.
   */
  async effacerPersonne(personne, qui = null) {
    if (!PERSONNE_A_EFFACER.test(String(personne ?? ""))) throw new Error("personne : un numéro au format +41… ou un identifiant d'API");
    const { nouvelle } = await this.registre().inscrire(personne);
    this.cacheSuivi?.clear(); // le suivi gardé en mémoire ne montre plus sa conversation
    // Ses messages gardés (cellule gelée ou endormie) ne doivent pas revenir après l'effacement, au rejeu des webhooks.
    const gardes = await this.oublierWebhooksDe(personne);
    const n = await this.registre().nombre();
    if (n >= EFFACEMENTS_ALERTE && n % 1000 === 0) await this.noterAlerte("base_effacements", `${n} personnes au registre d'effacements`);
    // Pendant une migration (phase 4), personne ne peut dire de quel côté finira la cellule : un retour arrière vers Neon ne
    // rejoue pas un effacement demandé après sa lecture du registre. L'effacement est à redemander après la migration.
    const migration = await this.migrationEnCours();
    const optionB = (await this.recopie().active()) && !migration;
    if (await this.gel()) {
      await this.auditer("effacer", `inscrite, cellule gelée${migration ? ", migration en cours : à redemander après elle" : ""}, ${gardes} webhook(s) gardé(s) retiré(s)`,
        { qui, detail: { faite: false, migration: Boolean(migration), webhooks_retires: gardes } });
      return { inscrite: true, nouvelle, faite: false, rejeu: optionB, ...(migration ? { migration: true } : {}), webhooks_retires: gardes };
    }
    await this.pret();
    const r = await this.ctx.container.getTcpPort(this.constructor.port).fetch("http://container/interne/effacer", {
      method: "POST", headers: { "x-megga-interne": await this.jeton(), "content-type": "application/json" }, body: JSON.stringify({ personne }),
    });
    const d = await r.json().catch(() => ({}));
    const tables = Object.values(d.tables ?? {}).reduce((x, y) => x + (Number(y) || 0), 0);
    await this.auditer("effacer", `${r.status}, ${tables} ligne(s), recopie ${d.confirme ? "confirmée" : "non confirmée"}`,
      { qui, ...(r.ok || r.status === 503 ? {} : { resultat: "refuse", raison: `refusé par le conteneur (${r.status})` }), detail: { statut: r.status, lignes: tables, recopie_confirmee: Boolean(d.confirme), webhooks_retires: gardes } });
    if (!r.ok && r.status !== 503) throw new Error(`effacement refusé par le conteneur (${r.status})`);
    return { inscrite: true, nouvelle, faite: r.ok || r.status === 503, lignes: tables, confirme: Boolean(d.confirme), rejeu: optionB, webhooks_retires: gardes };
  }

  /**
   * Retire des webhooks gardés ceux qui ne viennent que de cette personne (un numéro : le champ « from » de Meta). Un
   * webhook qui porte aussi les messages d'autres personnes reste (sa signature couvre tout son corps). Rend le nombre de
   * webhooks retirés.
   */
  async oublierWebhooksDe(personne) {
    if (!personne.startsWith("+")) return 0;
    const numero = personne.slice(1);
    const lire = (w) => {
      try {
        const d = JSON.parse(w.corps);
        return (d.entry ?? []).flatMap((e) => (e.changes ?? []).flatMap((c) => (c.value?.messages ?? []).map((m) => String(m.from ?? ""))));
      } catch {
        return [];
      }
    };
    // Un webhook mêlé à d'autres personnes reste : au rejeu, la porte dit au noyau de ne pas lire ses messages à elle
    // (x-megga-effaces, rejouer… ci-dessous).
    const juger = (w) => {
      const de = lire(w);
      return de.length && de.every((x) => x === numero) ? null : w;
    };
    let retires = 0;
    const gardes = (await this.ctx.storage.get("webhooks")) ?? [];
    const suite = gardes.map(juger).filter((w) => (w === null ? (retires++, false) : true));
    if (retires || suite.some((w, i) => w !== gardes[i])) await this.ctx.storage.put("webhooks", suite);
    const debut = (await this.ctx.storage.get("gel_webhooks_debut")) ?? 0;
    const n = (await this.ctx.storage.get("gel_webhooks_n")) ?? 0;
    for (let i = debut; i < n; i++) {
      const w = await this.ctx.storage.get(`gel_webhook_${i}`);
      if (!w) continue;
      const j = juger(w);
      if (j === null) {
        await this.ctx.storage.delete(`gel_webhook_${i}`);
        retires++;
      } else if (j !== w) await this.ctx.storage.put(`gel_webhook_${i}`, j);
    }
    return retires;
  }

  /**
   * Les en-têtes du rejeu d'un webhook gardé : les personnes qu'il porte, effacées depuis qu'il a été gardé, que le noyau
   * ne lit pas (x-megga-effaces). Calculé au moment du rejeu, d'après le registre : un effacement fait pendant un rejeu
   * compte aussi (seconde relecture de la phase 3 : effacer après coup arrivait avant le tour, la réponse partait).
   */
  async entetesDeRejeu(w, jeton) {
    const entetes = { "x-hub-signature-256": w.signature, "content-type": "application/json", "x-megga-interne": jeton, "x-megga-rejoue": "1" };
    let de = [];
    try {
      const d = JSON.parse(w.corps);
      de = (d.entry ?? []).flatMap((e) => (e.changes ?? []).flatMap((c) => (c.value?.messages ?? []).map((m) => `+${String(m.from ?? "")}`)));
    } catch {
      de = [];
    }
    const effaces = await this.registre().effacesApres(de, w.quand ?? 0);
    if (effaces.length) entetes["x-megga-effaces"] = effaces.join(",");
    return entetes;
  }

  /**
   * Les exercices de reprise du client des exercices (plan, 5.12 ; la route ne sert que CLIENT_EXERCICES) : `panne`, une
   * machine qui s'éteint (destroy(), sans arrêt doux ni dernière recopie : jamais pour un arrêt de routine) ; ou
   * `perdre_rapport`, le prochain compte rendu du service « restauration » perdu (la bascule interrompue : la réserve
   * répond, l'objet n'apprend rien, la restauration est abandonnée).
   */
  async exercice(action, qui = null) {
    if (!(await this.recopie().active())) throw new Error("la cellule n'est pas sur l'option B");
    if (action === "panne") {
      if (!this.ctx.container?.running) throw new Error("aucun conteneur allumé");
      const tue = Date.now();
      await this.ctx.container.destroy();
      await this.recopie().retirerBail();
      await this.auditer("exercice", "panne brutale", { qui, detail: { exercice: "panne" } });
      return { tue };
    }
    if (action === "perdre_rapport") {
      await this.ctx.storage.put("exercice_perdre_rapport", true);
      await this.auditer("exercice", "prochain compte rendu de restauration perdu", { qui, detail: { exercice: "perdre_rapport" } });
      return { perdre_rapport: true };
    }
    throw new Error("action : panne ou perdre_rapport");
  }

  /** Un export chiffré, demandé au conteneur (le quotidien, le mensuel, ou à la demande) ; rend son résumé ou lève. */
  async exporter(genre = "quotidien", maintenant = Date.now()) {
    if (!["quotidien", "mensuel"].includes(genre)) throw new Error("genre : quotidien ou mensuel");
    if (!(await this.recopie().active())) throw new Error("la cellule n'est pas sur l'option B");
    await this.pret();
    const jeton = await this.jeton();
    // Le registre joint à l'export sans sa clé en clair (le noyau, le processus le plus exposé, ne la voit pas) : la clé
    // scellée pour la clé publique des sauvegardes, que seule la clé privée ouvre (relecture de la phase 3).
    const effacements = await this.registre().pourExport(this.env.SAUVEGARDES_CLE_PUBLIQUE);
    // La demande, notée juste avant de partir : l'entrée des exports n'ouvre qu'un envoi de ce genre (reserveDebut).
    const demande = { genre, jusqua: Date.now() + EXPORT_DEMANDE_MS };
    this.demandesEnAttente().push(demande);
    const r = await this.ctx.container.getTcpPort(this.constructor.port).fetch("http://container/interne/exporter", {
      method: "POST", headers: { "x-megga-interne": jeton, "content-type": "application/json" },
      // La clé publique part avec la demande : l'enveloppe et le sceau suivent la même clé, même après un changement de
      // clé, avant que le conteneur ne redémarre (seconde relecture de la phase 3).
      body: JSON.stringify({ genre, cle_publique: this.env.SAUVEGARDES_CLE_PUBLIQUE, effacements }), signal: AbortSignal.timeout(EXPORT_MS),
    });
    // Le conteneur a répondu : sa demande est finie, servie ou non.
    this.demandesExport = this.demandesExport.filter((x) => x !== demande);
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.cle) throw new Error(`export ${genre} refusé (${r.status}) : ${String(d.erreur ?? "").slice(0, 120)}`);
    const exports = (await this.ctx.storage.get("exports")) ?? {};
    const dernier = { quand: maintenant, genre, cle: d.cle, octets: d.octets ?? null, lignes: d.lignes ?? null, duree_s: d.duree_s ?? null };
    await this.ctx.storage.put("exports", { ...exports, dernier, ...(genre === "mensuel" ? { mois: new Date(maintenant).toISOString().slice(0, 7) } : { quotidien: maintenant }), echecs: 0, erreur: null });
    return dernier;
  }

  /**
   * Un export automatique (exporterSiDu), noté au journal comme celui demandé par une personne (src/index.js) : le moteur
   * l'a fait, personne n'a agi. Rend son résumé ou lève.
   */
  async exporterAuto(genre, maintenant) {
    try {
      const r = await this.exporter(genre, maintenant);
      await this.auditer("exporter", `${genre}, ${r.octets ?? "?"} octets, automatique`, { detail: detailExport(genre, "automatique", r) });
      return r;
    } catch (e) {
      await this.auditer("exporter", `${genre}, automatique, échec : ${String(e?.message ?? e)}`, { detail: detailExport(genre, "automatique") });
      throw e;
    }
  }

  /** L'export du jour (à l'alarme, après 1 h UTC) : le mensuel aussi au premier du mois. Ne lève rien. */
  async exporterSiDu(maintenant = Date.now()) {
    const juridiction = this.constructor.juridiction;
    if (!this.env[LIAISONS[juridiction].exports] || !this.env.SAUVEGARDES_CLE_PUBLIQUE) return null;
    const exports = (await this.ctx.storage.get("exports")) ?? {};
    // Pendant les 24 heures de surveillance d'une bascule depuis Neon (plan, 6.2, étape 7), comptées depuis le dégel : un
    // export juste après le dégel, puis chaque heure ; un échec se réessaie 5 minutes plus tard.
    const m = (await this.recopie().charger()).migration;
    if (m?.etape === "basculee" && m.degelee && maintenant < m.degelee + SURVEILLANCE_MS) {
      const dernier = exports.dernier?.quand ?? 0;
      const du = dernier < m.degelee || maintenant - dernier >= EXPORT_SURVEILLANCE_MS;
      const reessai = exports.essai_surveillance && maintenant - exports.essai_surveillance < EXPORT_SURVEILLANCE_REESSAI_MS;
      if (du && !reessai) {
        await this.ctx.storage.put("exports", { ...exports, essai_surveillance: maintenant });
        try {
          // Le mensuel du mois aussi, s'il manque : les exports de la surveillance passent pour le quotidien du jour.
          if (exports.mois !== new Date(maintenant).toISOString().slice(0, 7)) await this.exporterAuto("mensuel", maintenant);
          return await this.exporterAuto("quotidien", maintenant);
        } catch (e) {
          const apres = (await this.ctx.storage.get("exports")) ?? {};
          await this.ctx.storage.put("exports", { ...apres, echecs: (apres.echecs ?? 0) + 1, erreur: String(e?.message ?? e).slice(0, 200) });
          return null;
        }
      }
    }
    const jour = new Date(maintenant).toISOString().slice(0, 10);
    // Le jour se juge sur le dernier quotidien réussi, pas sur le dernier export : un mensuel réussi suivi d'un quotidien
    // en échec laisse le quotidien à réessayer (troisième relecture).
    const quotidien = exports.quotidien ?? (exports.dernier?.genre === "quotidien" ? exports.dernier.quand : null);
    if (new Date(maintenant).getUTCHours() < EXPORT_HEURE_UTC || (quotidien && new Date(quotidien).toISOString().slice(0, 10) === jour)) return null;
    if (exports.essai && maintenant - exports.essai < EXPORT_REESSAI_MS) return null;
    await this.ctx.storage.put("exports", { ...exports, essai: maintenant });
    try {
      if (exports.mois !== jour.slice(0, 7)) await this.exporterAuto("mensuel", maintenant);
      return await this.exporterAuto("quotidien", maintenant);
    } catch (e) {
      const apres = (await this.ctx.storage.get("exports")) ?? {};
      await this.ctx.storage.put("exports", { ...apres, echecs: (apres.echecs ?? 0) + 1, erreur: String(e?.message ?? e).slice(0, 200) });
      return null;
    }
  }

  /**
   * La suppression des lignées abandonnées sorties de la fenêtre de restauration (plan, 5.9), une fois par jour, par la
   * liaison du seau, 10 000 fichiers au plus par passage. Jamais la lignée courante, sa source, ni une restauration en cours.
   */
  async purgerLignees(maintenant = Date.now()) {
    if (maintenant - ((await this.ctx.storage.get("purge_le")) ?? 0) < PURGE_MS) return null;
    const r = this.recopie();
    const e = await r.charger();
    const { famille, juridiction } = this.constructor;
    const seau = this.env[LIAISONS[juridiction].recopies];
    // R46 : le nom exigé avant de marquer le passage ; sans lui, le passage est refait à l'alarme suivante, pas un jour
    // plus tard.
    const identifiant = seau && e.incarnation ? await this.nomConnu() : null;
    await this.ctx.storage.put("purge_le", maintenant);
    if (!seau || !e.incarnation) return null;
    const dossier = dossierDe({ famille, identifiant, incarnation: e.incarnation });
    let fichiers = 0;
    const supprimees = [];
    // Au plafond, la lignée commencée finit le lendemain ; le passage entre quand même au journal, avec les lignées
    // supprimées entières avant le plafond (troisième relecture : il en sortait sans trace).
    let entamee = null;
    try {
      parcours: for (const n of await r.ligneesASupprimer()) {
        for (;;) {
          const l = await seau.list({ prefix: `${dossier}/${n}/`, limit: 1000 });
          if (!l.objects.length) break;
          await seau.delete(l.objects.map((o) => o.key));
          fichiers += l.objects.length;
          if (fichiers >= PURGE_FICHIERS_MAX) {
            entamee = n;
            break parcours;
          }
        }
        await r.ligneeSupprimee(n);
        supprimees.push(n);
      }
    } catch (err) {
      await this.noterAlerte("base_purge", `suppression des lignées abandonnées en échec : ${String(err?.message ?? err).slice(0, 120)}`);
    }
    if (supprimees.length || entamee !== null) {
      const quoi = [supprimees.length ? supprimees.join(", ") : null, entamee !== null ? `la ${entamee} en partie` : null].filter(Boolean).join(", ");
      await this.auditer("lignées supprimées", `${quoi} (${fichiers} fichiers)`, { detail: { lignees: supprimees.length, entamee, fichiers } });
    }
    return { fichiers, supprimees };
  }

  /** Un webhook de Meta : s'il n'arrive pas au conteneur, il est gardé pour être rejoué, rien ne se perd. */
  async fetch(requete) {
    if (new URL(requete.url).pathname !== "/whatsapp" || requete.method !== "POST") {
      // L'API et le site : la porte ne vérifie que la forme de la clé (index.js, messageApi et messageSite), le conteneur
      // juge la clé elle-même. Une requête refusée n'est donc pas une conversation et ne repousse pas le sommeil : sinon
      // n'importe qui, avec une clé bien formée et inventée, garderait le conteneur d'un client allumé en continu. Refusée :
      // toute réponse en erreur (le noyau en rend aussi avant de juger la clé : 404, 503), sauf 429, qu'il ne rend qu'à
      // une clé acceptée.
      // Un conteneur que cette requête réveille (arrêté, ou en cours d'arrêt) a sa veille tout de suite, comme par un
      // webhook : le relevé et, sans conversation, le retour au sommeil n'attendent pas la passe du quart d'heure. La
      // requête n'échoue jamais pour elle.
      if (!this.ctx.container?.running || this.arret) await this.veiller().catch(() => {});
      const reponse = await super.fetch(requete);
      if (reponse.status < 400 || reponse.status === 429) await this.ctx.storage.put("activite_le", Date.now());
      return reponse;
    }
    // Un webhook de Meta, dont la porte a déjà vérifié la signature (index.js, webhook) : une conversation, qui garde le
    // conteneur éveillé SOMMEIL_MS de plus.
    await this.ctx.storage.put("activite_le", Date.now());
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
    let reponse;
    try {
      reponse = await super.fetch(new Request(requete.url, { method: "POST", body: corps, headers: requete.headers }));
    } catch (e) {
      await this.garderWebhook(corps, signature);
      throw e;
    }
    // Un noyau qui répond mais échoue (5xx) : gardé et rejoué comme une erreur levée ; le noyau retire l'identifiant d'un
    // message qu'il n'a pas confié à son tour, le rejeu le traite (étude whatsapp-boite.md, PR 346). Sauf 503, la licence
    // échue : rejouer ne sert à rien.
    if (reponse.status >= 500 && reponse.status !== 503) {
      await reponse.body?.cancel();
      await this.garderWebhook(corps, signature);
      return new Response("gardé", { status: 202 });
    }
    return reponse;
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
   * au plafond : le webhook n'est pas gardé, et il est perdu, car la porte a déjà répondu 200 à Meta (index.js, webhook ;
   * troisième relecture : le 503 d'ici ne remonte pas jusqu'à Meta, qui ne le renvoie donc pas). D'où l'alerte.
   */
  async garderWebhookGel(corps, signature) {
    const debut = (await this.ctx.storage.get("gel_webhooks_debut")) ?? 0;
    const n = (await this.ctx.storage.get("gel_webhooks_n")) ?? 0;
    if (n - debut >= GEL_GARDES_MAX) {
      await this.noterAlerte("webhooks", `gel : ${GEL_GARDES_MAX} webhooks gardés, les suivants sont perdus`);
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

  /**
   * Un webhook gardé, rejoué au conteneur. Rend { issue, statut } : « perime » s'il est signé avec un autre secret que
   * celui de Meta aujourd'hui (une rotation depuis sa réception : ni la porte ni le noyau ne l'accepteront plus ; il n'est
   * pas envoyé) ; « ok » ; « refus » si le noyau le refuse (4xx) ; « echec » s'il répond autre chose (5xx, 408, 429 : à
   * réessayer) ; « muet » si le conteneur ne répond pas.
   */
  async rejouerUn(w, jeton) {
    if (this.env.META_APP_SECRET && !(await signatureValide(w.corps, w.signature, this.env.META_APP_SECRET))) return { issue: "perime", statut: 0 };
    try {
      const r = await this.ctx.container.getTcpPort(this.constructor.port).fetch("http://container/whatsapp", {
        method: "POST",
        body: w.corps,
        headers: await this.entetesDeRejeu(w, jeton),
      });
      await r.body?.cancel();
      if (r.ok) return { issue: "ok", statut: r.status };
      const definitif = r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429;
      return { issue: definitif ? "refus" : "echec", statut: r.status };
    } catch {
      return { issue: "muet", statut: 0 };
    }
  }

  /**
   * Les webhooks gardés pendant un gel, rejoués dans l'ordre. Un webhook signé avec un ancien secret de Meta est retiré
   * sans être envoyé, avec une alerte. Un webhook que le noyau refuse (4xx) est mis de côté : retiré, avec une alerte à
   * acquitter, dès que le noyau en accepte un autre dans le même rejeu (le refus lui est propre), et le rejeu continue
   * (relecture des phases 1 à 3, I3) ; après REFUS_SUITE_MAX refus de suite, le rejeu de la liste s'arrête et rien n'est
   * retiré (une cause commune ; relecture de la phase 4). Un conteneur muet, ou un noyau qui répond autre chose, arrête le
   * rejeu (gardé avec les suivants, l'ordre tenu) ; après REJEU_ESSAIS_MAX réponses de ce genre au même webhook, il est
   * retiré de même. Si un gel revient pendant le rejeu, le rejeu s'arrête et le reste attend le dégel. Le nombre gardé se
   * relit à chaque tour, et les compteurs ne repartent jamais de zéro : un webhook gardé pendant le rejeu n'est ni oublié
   * ni écrasé (I2).
   */
  async rejouerWebhooksGel(jeton, juge = nouveauJuge()) {
    const depart = (await this.ctx.storage.get("gel_webhooks_debut")) ?? 0;
    const gardes = async () => (await this.ctx.storage.get("gel_webhooks_n")) ?? 0;
    let debut = depart;
    let retires = 0;
    let dernier = 0;
    let arret = null;
    let perimes = 0;
    for (; debut < (await gardes()); debut++) {
      if (await this.gel()) {
        arret = "gel";
        break;
      }
      const cle = `gel_webhook_${debut}`;
      const w = await this.ctx.storage.get(cle);
      if (!w) continue;
      const { issue, statut } = await this.rejouerUn(w, jeton);
      if (issue === "perime") {
        perimes++;
        await this.ctx.storage.delete(cle);
        continue;
      }
      if (issue === "muet") {
        arret = "muet";
        break;
      }
      if (issue === "echec") {
        const essais = (w.essais ?? 0) + 1;
        if (essais < REJEU_ESSAIS_MAX) {
          // Relu avant d'être récrit : un effacement a pu le retirer pendant l'appel au conteneur.
          const encore = await this.ctx.storage.get(cle);
          if (encore) await this.ctx.storage.put(cle, { ...encore, essais });
          arret = "echec";
          break;
        }
      }
      if (issue === "refus") {
        if (suiteDeRefus(juge)) {
          arret = "refus";
          break;
        }
        juge.suite++;
        juge.statut = statut;
        juge.attente.push({ cle, i: debut });
        continue;
      }
      if (issue === "ok") retires += await this.retirerRefusesProuves(juge);
      else {
        retires++;
        dernier = statut;
      }
      await this.ctx.storage.delete(cle);
    }
    // Le début ne passe jamais un webhook encore mis de côté (ceux qu'une acceptation a prouvés sont déjà retirés).
    const enAttente = juge.attente.filter((x) => x.cle).map((x) => x.i);
    if (enAttente.length) debut = Math.min(debut, ...enAttente);
    if (debut !== depart) await this.ctx.storage.put("gel_webhooks_debut", debut);
    if (perimes) await this.signalerPerimes(perimes, "gel : ");
    if (retires) await this.noterAlerte("webhooks", `gel : ${retires} webhook(s) gardé(s) refusé(s) par le noyau (statut ${dernier || juge.statut}), retiré(s) du rejeu`);
    if (arret === "muet" || arret === "echec" || arret === "refus") {
      throw Object.assign(new Error(`${(await gardes()) - debut} webhook(s) du gel pas encore rejoué(s)`), { muet: arret === "muet" });
    }
  }

  /**
   * Le noyau vient d'accepter un webhook : ceux qu'il a refusés avant, dans ce rejeu, le sont pour une raison qui leur est
   * propre ; ils sont retirés (ceux du gel tout de suite, ceux de la liste ordinaire par `traites`). Rend leur nombre.
   */
  async retirerRefusesProuves(juge, traites = null) {
    const n = juge.attente.length;
    for (const x of juge.attente) {
      if (x.cle) await this.ctx.storage.delete(x.cle);
      else traites?.add(x.id);
    }
    juge.attente = [];
    juge.suite = 0;
    return n;
  }

  /** Des webhooks signés avec un ancien secret de Meta, retirés sans être envoyés : une alerte à acquitter. */
  async signalerPerimes(n, prefixe = "") {
    await this.noterAlerte("webhooks", `${prefixe}${n} webhook(s) gardé(s) signé(s) avec un ancien secret de Meta (une rotation depuis leur réception : ni la porte ni le noyau ne les acceptent plus), retiré(s) du rejeu`);
  }

  /** Des refus sans aucune acceptation dans ce rejeu : rien n'est retiré, une alerte (une cause commune probable). */
  async signalerRefusEnAttente(juge) {
    const n = juge.attente.length;
    if (n) await this.noterAlerte("webhooks", `${n} webhook(s) gardé(s) refusé(s) par le noyau (statut ${juge.statut}) sans qu'aucun autre passe : gardés (une cause commune ? le numéro, le secret de Meta du conteneur)`);
    return n;
  }

  /** Les webhooks gardés, rejoués au conteneur qui répond de nouveau (marqués : il les lit même plus vieux que 15 minutes). */
  async rejouerWebhooks(jeton) {
    // Un webhook du gel que le noyau n'accepte pas encore ne retient pas la liste ordinaire (I3) ; un conteneur muet, si :
    // rien ne passerait, et l'ordre est tenu.
    let gel = null;
    const juge = nouveauJuge();
    try {
      await this.rejouerWebhooksGel(jeton, juge);
    } catch (e) {
      if (e.muet) throw e;
      gel = e;
    }
    const gardes = (await this.ctx.storage.get("webhooks")) ?? [];
    if (!gardes.length) {
      const deCote = await this.signalerRefusEnAttente(juge);
      if (gel) throw gel;
      if (deCote) throw new Error(`${deCote} webhook(s) du gel refusé(s), gardé(s)`);
      return;
    }
    // Les webhooks traités (rejoués, ou trop vieux) sont retirés de la liste relue à la fin, pas remplacés par la liste
    // du début : un webhook gardé pendant le rejeu (les appels au conteneur laissent passer d'autres requêtes) n'est
    // jamais écrasé, ni un webhook retiré par un effacement remis (troisième relecture).
    const id = (w) => `${w.quand}:${w.signature}:${w.corps.length}`;
    const traites = new Set();
    let restants = 0;
    let perdus = 0;
    let refuses = 0;
    let perimes = 0;
    let dernier = 0;
    // La liste ordinaire a sa propre suite de refus : un arrêt dans celle du gel ne la retient pas (I3). Les refus du gel
    // encore de côté y restent : une acceptation ici les prouve aussi.
    juge.suite = 0;
    for (const w of gardes) {
      // Un gel revenu pendant le rejeu : le reste attend le dégel.
      if (await this.gel()) break;
      if (Date.now() - w.quand > GARDE_MS) {
        traites.add(id(w));
        perdus++;
        continue;
      }
      if (suiteDeRefus(juge)) {
        restants++;
        continue;
      }
      const { issue, statut } = await this.rejouerUn(w, jeton);
      if (issue === "perime") {
        traites.add(id(w));
        perimes++;
      } else if (issue === "ok") {
        traites.add(id(w));
        refuses += await this.retirerRefusesProuves(juge, traites);
      } else if (issue === "refus") {
        // Retiré seulement si un autre passe ensuite (REFUS_SUITE_MAX).
        juge.suite++;
        juge.statut = statut;
        juge.attente.push({ id: id(w) });
        dernier = statut;
      } else restants++;
    }
    const suite = ((await this.ctx.storage.get("webhooks")) ?? []).filter((w) => !traites.has(id(w)));
    if (suite.length) await this.ctx.storage.put("webhooks", suite);
    else await this.ctx.storage.delete("webhooks");
    // Un webhook retiré du rejeu laisse une trace, jusqu'à ce qu'une personne l'acquitte.
    if (refuses) await this.noterAlerte("webhooks", `${refuses} webhook(s) gardé(s) refusé(s) par le noyau (statut ${dernier || juge.statut}), retiré(s) du rejeu`);
    restants += await this.signalerRefusEnAttente(juge);
    if (perimes) await this.signalerPerimes(perimes);
    if (perdus) await this.noterAlerte("webhooks", `${perdus} webhook(s) gardé(s) depuis plus de 24 heures, retiré(s) du rejeu`);
    if (gel) throw gel;
    if (restants) throw new Error(`${restants} webhook(s) gardé(s) pas encore rejoué(s)`);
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
      .getTcpPort(this.constructor.port)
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
    const port = this.ctx.container.getTcpPort(this.constructor.port);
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
    const r = await this.ctx.container.getTcpPort(this.constructor.port).fetch(`http://container/interne/cles${chemin}`, options);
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
    // Une restauration en cours (5.11), gel ou pas (un objet évincé avant de le poser) : l'alarme la mène, et pose
    // elle-même l'alarme suivante. Sinon, pendant le gel, l'alarme se repose sans réveiller le conteneur (5.6).
    try {
      if (await this.avancerRestauration()) return;
    } catch (e) {
      await this.noterAlerte("recopie_restauration", e);
      if (await this.restaurationEnCours()) {
        await this.ctx.storage.setAlarm(Date.now() + SUIVI_RESTAURATION_MS);
        return;
      }
    }
    // De même pour une migration (phase 4) : l'alarme la mène, gel ou pas, et pose elle-même l'alarme suivante.
    try {
      if (await this.avancerMigration()) return;
    } catch (e) {
      await this.noterAlerte("recopie_migration", e);
      if (await this.migrationEnCours()) {
        await this.ctx.storage.setAlarm(Date.now() + SUIVI_RESTAURATION_MS);
        return;
      }
    }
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
    // Une restauration ou une migration demandée pendant ce passage : l'alarme qu'il vient de reposer (la veille, 4 minutes)
    // ne la retarde pas.
    if ((await this.restaurationEnCours().catch(() => false)) || (await this.migrationEnCours().catch(() => false))) await this.ctx.storage.setAlarm(Date.now() + 1000);
  }

  /**
   * Le sommeil d'un client (VEILLE_MS, plus haut). Rend faux s'il faut garder le conteneur ou le réveiller : une
   * conversation depuis moins de SOMMEIL_MS, un webhook gardé, un rappel échu (qui compte comme une conversation : une
   * réponse peut suivre). Sinon, l'arrête en douceur s'il tourne, après son dernier relevé, fait ce que l'option B demande
   * (l'export du jour réveille le conteneur, seul), signale le sommeil, pose l'alarme suivante et rend vrai.
   */
  async endormir(maintenant = Date.now()) {
    const stock = this.ctx.storage;
    const activite = await stock.get("activite_le");
    if (activite == null) {
      // Un objet d'avant le sommeil (ou neuf) : compté comme actif à l'instant, il s'endort SOMMEIL_MS plus tard.
      await stock.put("activite_le", maintenant);
      return false;
    }
    if (maintenant - activite < SOMMEIL_MS) return false;
    // Les webhooks gardés, ceux d'un gel compris (rejoués au dégel par l'alarme, qui passe par ici).
    if (await this.webhooksGardes()) return false;
    const rappel = (await stock.get("prochain_rappel")) ?? null;
    if (rappel !== null && rappel <= maintenant + 1000) {
      await stock.put("activite_le", maintenant);
      return false;
    }
    // Une requête est en train de réveiller le conteneur (une à deux minutes à froid, et son heure n'est notée qu'à la
    // réponse) : il n'est pas arrêté sous elle. La veille suit, et le rendort plus tard s'il n'y a pas eu de conversation.
    if (this.reveilEnCours) return false;
    const c = this.ctx.container;
    let arret = null;
    if (c?.running) {
      // Le dernier relevé d'abord : les chiffres du jour sont complets dans l'annuaire pendant le sommeil.
      await stock.delete("releve_le");
      await releverSiDu(this, c.getTcpPort(this.constructor.port), await this.jeton(), maintenant);
      // Relu après les attentes du relevé : une conversation arrivée entre-temps, ou un réveil, et le conteneur reste.
      if (this.reveilEnCours || maintenant - ((await stock.get("activite_le")) ?? 0) < SOMMEIL_MS) return false;
      arret = await this.arreterEnDouceur("sommeil");
      console.log(JSON.stringify({ evt: "sommeil", objet: this.ctx.id.toString(), doux: arret?.doux ?? null }));
      // L'arrêt est rangé tout de suite, sans attendre le quart d'heure : la ligne ne dit plus « démarré », et un arrêt de
      // dernier recours (ou un conteneur tombé pendant le relevé) n'y est pas dit endormi.
      await stock.delete("releve_le");
    }
    // Un redémarrage demandé (une configuration nouvelle) est fait dès que le conteneur a été arrêté : le prochain
    // démarrage la prend. Encore allumé au retour de l'arrêt (ni SIGTERM ni destroy() n'ont abouti), la demande reste, et
    // la veille suivante réessaie.
    if (arret?.arrete !== false) await stock.delete("a_redemarrer");
    if (await this.recopie().active()) {
      await this.exporterSiDu(maintenant).catch(() => null);
      await this.purgerLignees(maintenant).catch(() => null);
      await this.evaluerBase(maintenant).catch(() => null);
    } else if ((await this.recopie().charger()).abandonnees?.length) {
      await this.purgerLignees(maintenant).catch(() => null);
    }
    // Rien n'est signalé pour un conteneur allumé (l'arrêt n'a pas abouti, ou l'export vient de le rallumer), et sans le
    // témoin d'un sommeil doux il n'est pas rangé « endormi » (releves.js, signalerSommeil).
    await signalerSommeil(this, maintenant);
    // Encore allumé, il est rendormi à la veille suivante ; endormi, l'objet repasse plus tard, ou au rappel.
    let suivante = maintenant + (c?.running || this.reveilEnCours ? VEILLE_MS : PASSE_SOMMEIL_MS);
    if (rappel !== null) suivante = Math.min(suivante, Math.max(rappel, maintenant + 5000));
    // L'arrêt doux dure (les tours finis, puis SIGTERM) et la plateforme délivre les requêtes pendant ses attentes : une
    // alarme a pu être posée entre-temps, plus proche (un message gardé par fetch, verifierBientot). Le sommeil ne la
    // repousse jamais, comme veiller et garderWebhook ne repoussent pas celle qui est déjà là ; sans cela, un message
    // reçu pendant l'arrêt attendrait PASSE_SOMMEIL_MS au lieu d'être rejoué tout de suite.
    const posee = await stock.getAlarm();
    if (posee !== null && posee < suivante) suivante = Math.max(posee, maintenant);
    await stock.setAlarm(suivante);
    return true;
  }

  async traiterAlarme() {
    if (await this.endormir()) return;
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
    const r = await this.ctx.container.getTcpPort(this.constructor.port).fetch("http://container/interne/rappels", {
      method: "POST",
      headers: { "x-megga-interne": jeton },
    });
    if (!r.ok) throw new Error(`rappels ${r.status}`); // l'alarme est retentée par la plateforme
    const { prochain } = await r.json();
    // Gardé pour le sommeil : endormi, l'objet sait quand réveiller le conteneur sans le lui demander.
    await this.ctx.storage.put("prochain_rappel", prochain ? Math.round(prochain * 1000) : null);
    // Le prochain rappel, ou la veille si elle vient avant.
    const veille = Date.now() + VEILLE_MS;
    await this.ctx.storage.setAlarm(prochain ? Math.min(Math.max(Math.round(prochain * 1000), Date.now() + 5000), veille) : veille);
    await releverSiDu(this, this.ctx.container.getTcpPort(this.constructor.port), jeton); // releves.js : ne lève rien, garde son échec à part
    if (await this.recopie().active()) {
      // L'option B : l'export du jour, la suppression des lignées abandonnées, les alertes de la base. Rien n'est levé.
      await this.exporterSiDu().catch(() => null);
      await this.purgerLignees().catch(() => null);
      await this.evaluerBase().catch(() => null);
    } else if ((await this.recopie().charger()).abandonnees?.length) {
      // Une cellule sur Neon après une copie en échec ou un retour arrière : ses lignées abandonnées (des copies de sa
      // base) sont supprimées de même, à la fin de la fenêtre (phase 4).
      await this.purgerLignees().catch(() => null);
    }
    if (rejeu) throw rejeu;
  }

  /** L'environnement du conteneur : la configuration de l'annuaire, ses secrets et ceux de MEGGA. */
  async environnement() {
    const nom = await this.nomConnu();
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
    await this.veillerBase().catch(() => {});
    this.enCours = (this.enCours ?? 0) + 1;
    try {
      const r = await super.fetch(requete);
      // Lue en entier avant de rendre la main : un redémarrage ne coupe pas une réponse en route.
      return new Response(await r.arrayBuffer(), r);
    } finally {
      this.finRequete();
    }
  }

  /**
   * La fin d'une requête (ou d'un export) : le redémarrage différé se fait maintenant, la réponse déjà lue ; un démarrage
   * suivant l'attend (pret). Par redemarrer(), qui refait son garde : un service lancé entre-temps (une restauration, une
   * migration) n'est jamais arrêté par lui (relecture de la phase 5).
   */
  finRequete() {
    this.enCours -= 1;
    if (this.enCours === 0 && this.aRedemarrer) {
      this.aRedemarrer = false;
      this.ctx.waitUntil(this.redemarrer().catch(() => {}));
    }
  }

  /** Un export compte comme une requête en cours : un redémarrage attend sa fin au lieu de le couper (relecture de la phase 5). */
  async exporter(genre = "quotidien", maintenant = Date.now()) {
    this.enCours = (this.enCours ?? 0) + 1;
    try {
      return await AgentClient.prototype.exporter.call(this, genre, maintenant);
    } finally {
      this.finRequete();
    }
  }

  /**
   * L'alarme de l'atelier, reposée si elle s'est perdue (Cloudflare abandonne une alarme après six échecs ; les clients ont
   * leur veille à chaque webhook) : sur l'option B, ou tant qu'une lignée abandonnée attend sa suppression. Le déclencheur
   * passe par ici toutes les 5 minutes, même sous le gel (relecture de la phase 5). Sur Neon, la passe d'une heure de
   * l'alarme, pas la veille de 4 minutes (relecture de la ronde) ; une migration en cours, la veille, même sans lignée
   * abandonnée : le gel l'attend (relecture de la seconde ronde). Une restauration n'existe que sur l'option B, déjà veillée.
   */
  async veillerBase() {
    if (await this.ctx.storage.getAlarm()) return;
    const r = this.recopie();
    if ((await r.active()) || (await this.migrationEnCours())) await this.ctx.storage.setAlarm(Date.now() + VEILLE_MS);
    else if ((await r.charger()).abandonnees?.length) await this.ctx.storage.setAlarm(Date.now() + PASSE_NEON_MS);
  }

  secretsPermis() {
    return SECRETS_POSES_ATELIER;
  }

  /** L'état de la base, et celui du relais de ses alertes : actif, les genres signalés, le dernier envoi ou échec (jamais l'adresse). */
  async base() {
    const [adresse, relais, declencheur] = [await this.ctx.storage.get("relais_adresse"), await this.ctx.storage.get("relais_alertes"), await this.ctx.storage.get("declencheur")];
    const [releveLe, releveEchec] = [await this.ctx.storage.get("releve_le"), await this.ctx.storage.get("releve_echec")];
    return {
      ...(await super.base()),
      relais: { actif: Boolean(adresse && this.env.COURRIEL && this.env.COURRIEL_DE), genres: relais?.genres ?? [], dernier: relais?.dernier ?? null,
        echec: relais?.echec ?? null, declencheur: declencheur ?? null },
      // Le dernier essai de relevé (releves.js, releverAtelierSiDu) et son échec en cours : ce que lit scripts/verifier_remplacer.sh.
      releve: { le: releveLe ?? null, echec: releveEchec ?? null },
    };
  }

  /**
   * L'adresse où l'atelier relaie les alertes de sa base (PUT /admin/atelier/relais ; question 24 du plan de la base) :
   * rangée dans l'objet, jamais rendue ; une adresse vide la retire. Une adresse posée, même la même, reçoit les alertes
   * déjà en cours (la mémoire des genres signalés repart à zéro, et la pose compte : une passe en cours pendant elle n'écrit
   * rien). Le geste entre au journal, sans l'adresse. Rend vrai si une adresse est posée.
   */
  async poserRelais(adresse) {
    const a = adresse === "" ? null : adresseValide(adresse);
    if (adresse !== "" && !a) throw new Error("adresse invalide");
    if (a) await this.ctx.storage.put("relais_adresse", a);
    else await this.ctx.storage.delete("relais_adresse");
    await this.ctx.storage.put("relais_pose", ((await this.ctx.storage.get("relais_pose")) ?? 0) + 1);
    await this.ctx.storage.delete("relais_alertes");
    await this.auditer("relais", a ? "adresse posée" : "adresse retirée");
    return Boolean(a);
  }

  /**
   * Un e-mail du relais par la liaison de la porte, borné à ENVOI_MAX_MS : { envoye: true }, ou { envoye: false, code }
   * (refusé, ou sans réponse : « delai ») ; null sans réglage. Ni l'adresse ni le texte ne sont journalisés. Avec `html`
   * (rendu par le gabarit), le texte part tel quel ; sans lui (l'e-mail d'essai), en texte seul, à la typographie française.
   */
  async envoyerRelais(sujet, texte, html = null) {
    const a = await this.ctx.storage.get("relais_adresse");
    if (!a || !this.env.COURRIEL || !this.env.COURRIEL_DE) return null;
    let minuteur;
    try {
      const delai = new Promise((_, refuser) => {
        minuteur = setTimeout(() => refuser(Object.assign(new Error("délai"), { code: "delai" })), this.envoiMaxMs ?? ENVOI_MAX_MS);
      });
      const corps = html ? { text: texte, html } : { text: texte.split("\n").map(francais).join("\n") };
      await Promise.race([this.env.COURRIEL.send({ to: a, from: { email: this.env.COURRIEL_DE, name: "MEGGA" }, subject: sujet, ...corps }), delai]);
    } catch (e) {
      const code = String(e?.code ?? e?.name ?? "erreur").slice(0, 60);
      console.error("relais des alertes de l'atelier, e-mail en échec :", code);
      return { envoye: false, code };
    } finally {
      clearTimeout(minuteur);
    }
    // Un envoi réussi (le relais, ou l'e-mail d'essai) efface l'échec affiché (seconde relecture de la PR 284) ; hors de
    // l'envoi : une erreur du stockage ici ne fait jamais compter comme refusé un e-mail parti (troisième relecture).
    try {
      const etat = await this.ctx.storage.get("relais_alertes");
      if (etat?.echec) await this.ctx.storage.put("relais_alertes", { ...etat, echec: null });
    } catch {
      // l'échec reste affiché jusqu'au prochain envoi réussi
    }
    return { envoye: true };
  }

  /**
   * Le relais des alertes de l'atelier, à chaque passe du déclencheur (src/alertes.js, relayerAlertesAtelier) ; `statut`
   * celui de l'évaluation des alertes (0 : sans réponse ; un statut hors de 2xx : un échec ; null : pas d'évaluation). Un
   * échec du déclencheur qui dure 15 minutes devient l'alerte « injoignable », levée par la première évaluation réussie (ou
   * par une personne, en acquittant), jamais par un simple démarrage du conteneur. Puis, si une adresse est posée, un
   * e-mail pour les genres d'alerte apparus depuis le dernier envoi et pour ceux levés depuis ; rien d'autre. Un genre
   * poussé hors de la liste bornée sans être levé n'est pas dit levé. Un envoi refusé ou sans réponse se reprend à la passe
   * suivante, et se voit dans l'état (GET …/base, relais.echec). Une seule passe à la fois (l'envoi est borné dans le temps).
   */
  relayerAlertes(statut = null, maintenant = Date.now()) {
    this.relais ??= this.relayer(statut, maintenant).finally(() => (this.relais = undefined));
    return this.relais;
  }

  async relayer(statut, maintenant) {
    const stock = this.ctx.storage;
    if (typeof statut === "number") {
      const d = (await stock.get("declencheur")) ?? { echec_depuis: null };
      if (statut >= 200 && statut < 300) {
        if (d.echec_depuis) await stock.put("declencheur", { echec_depuis: null, statut });
        const alertes = (await stock.get("alertes")) ?? [];
        if (alertes.some((a) => !a.resolue && a.quoi === INJOIGNABLE))
          await stock.put("alertes", alertes.map((a) => (!a.resolue && a.quoi === INJOIGNABLE ? { ...a, resolue: maintenant } : a)));
      } else {
        const depuis = d.echec_depuis ?? maintenant;
        await stock.put("declencheur", { echec_depuis: depuis, statut });
        if (maintenant - depuis >= INJOIGNABLE_MS) await this.noterAlerte(INJOIGNABLE, `aucune réponse au déclencheur depuis le ${heureUtc(depuis)}`);
      }
    }
    if (!(await stock.get("relais_adresse")) || !this.env.COURRIEL || !this.env.COURRIEL_DE) return { actif: false };
    const pose = (await stock.get("relais_pose")) ?? 0;
    const enCours = ((await stock.get("alertes")) ?? []).filter((a) => !a.resolue && !NON_RELAYEES.has(a.quoi));
    const genres = [...new Set(enCours.map((a) => a.quoi))];
    const avant = (await stock.get("relais_alertes")) ?? { genres: [], dernier: null, echec: null };
    // Levé : un genre signalé qui n'est plus en cours, que sa levée soit encore dans la liste ou qu'elle en soit sortie (sous
    // la borne de 30, la dernière alerte en cours d'un genre n'en sort jamais : sorti, il a été levé ou acquitté ; troisième
    // relecture de la PR 284). À la borne seulement, un genre poussé dehors peut être dit levé, puis de nouveau signalé.
    const nouveaux = genres.filter((q) => !avant.genres.includes(q));
    const leves = avant.genres.filter((q) => !genres.includes(q));
    if (!nouveaux.length && !leves.length) {
      // Rien à dire : un échec d'avant n'a plus rien qui l'attende.
      if (avant.echec) await stock.put("relais_alertes", { ...avant, echec: null });
      return { actif: true, envoye: false };
    }
    // Rendu par le gabarit (clone/commun/courriels.ts) ; un rendu impossible (l'adresse de la porte absente) compte comme
    // un envoi refusé : il se voit dans l'état et se reprend à la passe suivante.
    let rendu = null;
    try {
      rendu = rendreRelais({ nouvelles: enCours.filter((a) => nouveaux.includes(a.quoi)), leves, gel: Boolean(await this.gel()) }, this.env.PORTE_URL);
    } catch {
      console.error("relais des alertes de l'atelier, e-mail impossible à rendre");
    }
    const r = rendu ? await this.envoyerRelais(rendu.sujet, rendu.texte, rendu.html) : { envoye: false, code: "rendu" };
    console.log(JSON.stringify({ evt: "relais_atelier", nouveaux, leves, envoye: Boolean(r?.envoye) }));
    // Une adresse posée pendant l'envoi, même la même : rien n'est écrit, elle reçoit à la passe suivante les alertes en cours
    // (poserRelais a effacé la mémoire ; secondes et troisième relectures de la PR 284).
    if (((await stock.get("relais_pose")) ?? 0) !== pose) return { actif: true, envoye: Boolean(r?.envoye), nouveaux, leves };
    if (r?.envoye) await stock.put("relais_alertes", { genres, dernier: maintenant, echec: null });
    else await stock.put("relais_alertes", { ...avant, echec: { quand: maintenant, code: r?.code ?? "non réglé" } });
    return { actif: true, envoye: Boolean(r?.envoye), nouveaux, leves };
  }

  async redemarrer() {
    if (!this.ctx.container?.running) return false;
    // Gelé, en restauration ou en migration (phase 5) : ce qui tourne est un service que l'alarme mène ; un redémarrage
    // (après un déploiement, de nouveaux secrets) ne l'arrête pas. Le service normal reprend avec la nouvelle image et les
    // secrets du moment à son prochain démarrage.
    if ((await this.gel()) || (await this.restaurationEnCours()) || (await this.migrationEnCours())) return false;
    if (this.enCours) {
      this.aRedemarrer = true; // à la fin de la dernière requête en cours
      return true;
    }
    return super.redemarrer();
  }

  /**
   * L'alarme de l'atelier (phase 5 de la base ; plan, 6.4) : une restauration ou une migration en cours d'abord, comme pour
   * une cellule ; sous le gel, rien d'autre. Sur l'option B : l'export du jour (et ceux de la surveillance d'une bascule),
   * la suppression des lignées abandonnées, les alertes de la base (l'âge du dernier export) ; seul un export dû réveille
   * le conteneur. Sur Neon, l'alarme ne suit que des lignées abandonnées (une copie ratée, un retour arrière) ; sans elles,
   * aucune alarme, comme avant : l'atelier dort entre deux requêtes.
   */
  async alarm() {
    try {
      if (await this.avancerRestauration()) return;
    } catch (e) {
      await this.noterAlerte("recopie_restauration", e);
      if (await this.restaurationEnCours()) {
        await this.ctx.storage.setAlarm(Date.now() + SUIVI_RESTAURATION_MS);
        return;
      }
    }
    try {
      if (await this.avancerMigration()) return;
    } catch (e) {
      await this.noterAlerte("recopie_migration", e);
      if (await this.migrationEnCours()) {
        await this.ctx.storage.setAlarm(Date.now() + SUIVI_RESTAURATION_MS);
        return;
      }
    }
    if (await this.gel()) {
      await this.ctx.storage.setAlarm(Date.now() + VEILLE_MS);
      return;
    }
    const r = this.recopie();
    if (await r.active()) {
      await this.exporterSiDu().catch(() => null);
      await this.purgerLignees().catch(() => null);
      await this.evaluerBase().catch(() => null);
      await this.ctx.storage.setAlarm(Date.now() + VEILLE_MS);
    } else if ((await r.charger()).abandonnees?.length) {
      // Sur Neon, une lignée abandonnée attend sa suppression (192 heures) : une passe par heure suffit (relecture).
      await this.purgerLignees().catch(() => null);
      await this.ctx.storage.setAlarm(Date.now() + PASSE_NEON_MS);
    }
    // Une restauration ou une migration demandée pendant ce passage : elle n'attend pas la veille.
    if ((await this.restaurationEnCours().catch(() => false)) || (await this.migrationEnCours().catch(() => false))) await this.ctx.storage.setAlarm(Date.now() + 1000);
  }

  /**
   * Le relevé de l'atelier (releves.js, releverAtelierSiDu), appelé par le déclencheur : seulement si le conteneur tourne
   * déjà, hors gel, restauration et migration (ce qui tourne alors n'est pas le service normal), ni pendant un arrêt doux ou
   * un démarrage (/sante y échouerait et le quart d'heure serait perdu). Jamais il ne le réveille.
   */
  async relever(maintenant = Date.now()) {
    if (this.arret || this.demarrage || !this.ctx.container?.running || (await this.gel()) || (await this.restaurationEnCours()) || (await this.migrationEnCours())) return false;
    return releverAtelierSiDu(this, this.ctx.container.getTcpPort(this.constructor.port), maintenant);
  }

  async environnement() {
    const secrets = (await this.ctx.storage.get("secrets")) ?? {};
    if (!secrets.DATABASE_URL && !(await this.recopie().active())) throw new Error("secret de l'atelier manquant : DATABASE_URL");
    if (!this.env.ADMIN_TOKEN || !this.env.PORTE_URL) throw new Error("ADMIN_TOKEN et PORTE_URL attendus");
    // Le jeton interne : la demande d'export de la porte (/interne/exporter, phase 5).
    const env = { MEGGA_SERVICE: "atelier", DATABASE_URL: secrets.DATABASE_URL, ADMIN_TOKEN: this.env.ADMIN_TOKEN, PORTE_URL: this.env.PORTE_URL, INTERNE_TOKEN: await this.jeton() };
    // Sans elle, l'atelier sert tout, sauf les ordres de pilotage (scripts/pilotage.py poser).
    if (secrets.PILOTAGE_CLE) env.PILOTAGE_CLE = secrets.PILOTAGE_CLE;
    // Sans eux, l'atelier sert tout, sauf Stripe (ses routes répondent 503).
    for (const k of ["STRIPE_CLE", "STRIPE_SIGNATURE"]) if (secrets[k]) env[k] = secrets[k];
    for (const k of SECRETS_ATELIER) if (this.env[k]) env[k] = this.env[k];
    return env;
  }
}

// Les outils de la base d'une cellule, ceux des clients, servent tels quels à l'atelier (phase 5 de la base chez Cloudflare ;
// plan, 6.4) : le jeton des routes internes, la restauration, la migration depuis Neon et son retour arrière, les exports, la
// suppression des lignées abandonnées. Ils restent écrits dans AgentClient, à leur place : la correction de R46 (le nom
// de l'objet, PR 269) touchait ces lignes ; ils lisent le nom par nom() et nomConnu(), que l'Atelier hérite de Conteneur.
// Ils ne lisent que ce que Conteneur et l'Atelier ont aussi (porte/test/atelier-base.test.js les exerce sur l'atelier).
// L'export y est aussi, enveloppé par l'Atelier (il compte comme une requête en cours) : seule son enveloppe est posée ici.
export const OUTILS_DE_LA_BASE = ["jeton", "restaurer", "demarrerRestauration", "avancerRestauration", "refusDuService", "finirRestauration",
  "gelDUnePersonne", "migrer", "revenir", "demarrerMigration", "avancerMigration", "finirMigration", "exporterSiDu", "exporterAuto", "purgerLignees"];

/**
 * Pose ces outils sur une classe qui hérite de Conteneur : l'Atelier ici, la console de MEGGA dans son propre Worker
 * (phase 6). Une autre classe est refusée : les outils lisent ce que Conteneur porte (le gel, la recopie, le registre).
 */
export function emprunterOutilsDeLaBase(Classe) {
  if (!(Classe?.prototype instanceof Conteneur)) throw new Error("les outils de la base ne se posent que sur une classe qui hérite de Conteneur");
  for (const nom of OUTILS_DE_LA_BASE) Object.defineProperty(Classe.prototype, nom, Object.getOwnPropertyDescriptor(AgentClient.prototype, nom));
}
emprunterOutilsDeLaBase(Atelier);

/**
 * L'export des clients, pour l'enveloppe d'une classe qui emprunte les outils (exporterSiDu appelle this.exporter) :
 * `exporterDUneCellule.call(this, genre, maintenant)`, comme le fait l'Atelier.
 */
export const exporterDUneCellule = AgentClient.prototype.exporter;
