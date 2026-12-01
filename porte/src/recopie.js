// La recopie des bases, côté objet (option B ; plan, docs/base-cloudflare/README.md, sections 5.2 à 5.6).
//
// La base d'un propriétaire (un client, l'atelier) est un fichier SQLite sur le disque de son conteneur. Litestream
// la recopie dans R2 à travers la réserve (src/reserve.js), une interception sortante servie par l'objet. L'objet est
// la source de vérité de la recopie : il tient ici l'incarnation, la lignée, le bail et le témoin.
//
// - L'incarnation : un identifiant tiré au premier démarrage de la cellule, gardé dans l'objet et dans l'annuaire.
//   Un client supprimé puis recréé sous le même identifiant ne retrouve jamais l'ancienne recopie.
// - La lignée : un numéro. La recopie vit sous <famille>/<identifiant>/<incarnation>/<lignée>/. Une lignée neuve
//   est « en préparation » (elle a une source) tant que son témoin est nul.
// - Le bail : tiré à chaque démarrage et posé dans les props de l'interception. Le conteneur ne peut ni le changer ni
//   en demander un autre. Avant d'en tirer un neuf, l'objet retire le courant et attend la fin des écritures en cours
//   de l'ancien titulaire. Au-delà d'un délai, il alerte et ouvre une lignée neuve.
// - Le témoin : le plus grand TXID de niveau 0 accepté dans chaque lignée. La réserve refuse un fichier de niveau 0
//   qui ne le dépasse pas ; l'amorce refuse une restauration qui reste en dessous.
//
// - Les lignées (phase 3) : chaque lignée garde l'heure où elle est devenue la courante et celle où elle a cessé de
//   l'être. Une restauration (à un instant donné, ou depuis un export) écrit toujours une lignée neuve, sous le gel,
//   et l'objet ne bascule dessus qu'avec le compte rendu du service « restauration », vérifié contre le témoin. Une
//   lignée abandonnée se garde le temps de la fenêtre de restauration, puis la porte la supprime.
//
// - La migration (phase 4 ; plan, 6.2) : une cellule sur Neon, gelée, passe à l'option B par le service « migration »,
//   en deux passages : la copie (Neon en lecture seule vers une lignée neuve, puis la recopie), puis la vérification
//   (une vraie restauration depuis R2, les empreintes et des lignes tirées au hasard comparées à Neon). L'objet ne
//   bascule qu'après les deux comptes rendus, vérifiés contre le témoin et sans aucun écart. Le retour arrière ramène la
//   base de l'option B dans Neon par le même service, puis la cellule repart sur Neon.
//
// Rien ici n'écrit dans R2 : la réserve le fait, après avoir demandé à l'objet (debut) et avant de lui rendre compte (fin).

// 2 (phase 3) : /_etat rend la restauration demandée au service « restauration », et la réserve sert le registre
// d'effacements (/_effacements) et le compte rendu de restauration (/_restauration). L'amorce lit les deux versions.
export const PROTOCOLE = 2;
// L'amorce qui sait servir la migration (phase 4) l'annonce en plus ; l'objet refuse le service « migration » à une autre
// (une image d'avant, servie un moment après un déploiement), tout de suite, avec la raison.
export const PROTOCOLE_MIGRATION = 3;
export const HOTE_RESERVE = "r2.megga.internal";
export const HOTE_EXPORTS = "exports.megga.internal";
export const CHEMIN_BASE = "/data/base.db";
export const FAMILLES = new Set(["clients", "atelier", "console"]);
// Les identifiants réservés de l'annuaire (plan, 5.2) : jamais un client. « undefined » et « null » aussi : un nom absent
// écrit en toutes lettres n'est jamais pris pour un client (R46).
export const IDENTIFIANTS_RESERVES = new Set(["megga", "atelier", "console", "neon", "undefined", "null"]);
// La juridiction vient de la classe de l'objet, traduite en liaisons R2 par cette table fermée.
export const LIAISONS = {
  eu: { recopies: "RECOPIES_EU", exports: "EXPORTS_EU" },
  us: { recopies: "RECOPIES_US", exports: "EXPORTS_US" },
};
export const SERVICES = new Set(["normal", "migration", "restauration"]);

// L'attente des écritures en cours de l'ancien titulaire avant un nouveau bail. Une écriture de la réserve porte au
// plus une partie de 32 Mio : quelques secondes. Au-delà, la lignée change (mesuré en phase 1 : docs/base-cloudflare/phase-1.md).
export const ATTENTE_ECRITURES_MS = 30_000;
// Une écriture déclarée et jamais rendue (la réserve a disparu) ne compte plus au-delà de ce délai.
export const TICKET_MS = 120_000;
// Les plafonds d'écriture par propriétaire (débit et volume), comptés par l'objet.
export const ECRITURES_PAR_MINUTE = 1200;
export const OCTETS_PAR_JOUR = 20 * 1024 ** 3;
// Les exports d'un propriétaire par jour (src/exports.js) : un quotidien, et un par heure pendant les 24 heures de
// surveillance d'une bascule (plan, 6.2), avec de la marge. Leurs budgets sont à part : un export, ou un processus qui
// en abuserait, ne bloque jamais la recopie (revue de sécurité de la phase 1, constat 1).
export const EXPORTS_PAR_JOUR = 32;
export const ENVOIS_EXPORT_PAR_JOUR = 64;
export const EXPORTS_ECRITURES_PAR_MINUTE = 120;
export const EXPORTS_OCTETS_PAR_JOUR = 20 * 1024 ** 3;
// Un fichier de niveau 0 ne saute jamais plus loin que cette fenêtre au-dessus du témoin : les TXID de Litestream se
// suivent, et le témoin ne retarde que d'une fin d'écriture perdue. Un saut empoisonnerait le témoin (constat 5). Les
// niveaux 1 à 9 ont la même borne, au-dessus du témoin de niveau 0.
export const FENETRE_TXID = 100;
// La fenêtre de restauration à un instant donné : la rétention des instantanés de Litestream (noyau/amorce.py, 192 h,
// soit 7 à 8 jours selon l'heure du dernier instantané). Une lignée abandonnée se garde jusqu'à ce que son dernier
// point en sorte, puis la porte la supprime (plan, 5.9).
export const RETENTION_LIGNEE_MS = 192 * 3_600_000;
// La fenêtre garantie : un instantané par jour, gardé 192 heures, donne au moins 168 heures (phase-3.md, 2.3). Un instant
// plus ancien est refusé avant tout gel (troisième relecture : accepté, il gelait la cellule pour un échec probable de
// Litestream, « no matching backup files »). Au-delà, un export.
export const FENETRE_RESTAURATION_MS = 168 * 3_600_000;
// Le service « restauration » : au-delà, il est arrêté et la restauration est un échec (la lignée reste abandonnée).
// Une base de 1 Go : l'import (jusqu'à une heure) puis la recopie (15 minutes au plus) ; avec de la marge.
export const RESTAURATION_MAX_MS = 2 * 60 * 60_000;
// Le service « migration » (phase 4) : la copie d'une base de 1 Go (export, import, recopie), avec de la marge ; au-delà,
// il est arrêté et l'étape est un échec.
export const MIGRATION_MAX_MS = 2 * 60 * 60_000;
// Les étapes d'une migration en cours : le service « migration » tourne ou va tourner, la cellule reste gelée.
export const MIGRATION_EN_COURS = new Set(["copie", "verification", "retour"]);
// Les étapes finales : basculée (sur l'option B), revenue (sur Neon, après un retour arrière), échec.
const MIGRATION_FINIE = new Set(["basculee", "revenue", "echec"]);
// La clé du stockage qui garde les empreintes de la copie (le contenu des tables, haché), à part de l'état de la recopie
// que la réserve relit à chaque écriture ; jamais rendue par une route d'administration.
export const CLE_EMPREINTES = "migration_empreintes";
// Les empreintes de Neon relevées à la copie, gardées après la bascule : au retour arrière, l'objet les rend au service,
// pour qu'il vérifie que Neon n'a pas changé depuis la copie avant de l'écraser (relecture de la phase 6, point 8). Un
// retour qui a écrit chez Neon rend celles de Neon après son écriture : elles remplacent celles de la copie, sans quoi un
// retour échoué ferait refuser tous les suivants. Levées quand la cellule est revenue sur Neon. Jamais rendues par une
// route d'administration.
export const CLE_NEON_COPIE = "migration_neon_copie";
// Les tables qu'un compte rendu de migration peut nommer : celles du noyau (megga_*, agno_*). Une autre famille donne sa
// liste fermée à l'état de sa recopie (`tables`) : la console de MEGGA, ses 25 tables (phase 6, lot 3 ;
// console/migration/liste.ts). Un nom hors de la liste rend le compte rendu mal formé.
const NOM_TABLE = /^(megga|agno)_[a-z0-9_]{1,60}$/;
const tableDuNoyau = (nom) => NOM_TABLE.test(nom);
const SHA256_HEX = /^[0-9a-f]{64}$/;
const CLE_DONNEES = /^[0-9a-f]{64}$/;
const CLE_EXPORT = /^(quotidien|mensuel)\/[0-9]{8}T[0-9]{6}Z-[0-9a-f]{16}\.export$/;
// Les opérations qui rendent un fichier visible dans la recopie : elles seules retiennent un successeur.
const VISIBLES = new Set(["put", "complete", "delete"]);
const ECRIT = new Set(["put", "complete"]);
const EXPORT = new Set(["export", "partie_export", "envoi_export"]);
const RETIRES_MAX = 8;

const IDENTIFIANT = /^[a-z0-9][a-z0-9-]{1,62}$/;
const ALEA = /^[0-9a-f]{32}$/;

/** Un identifiant aléatoire de 128 bits, en hexadécimal. */
export function aleatoire(octets = 16) {
  return [...crypto.getRandomValues(new Uint8Array(octets))].map((o) => o.toString(16).padStart(2, "0")).join("");
}

/** Le dossier d'un propriétaire dans les seaux : <famille>/<identifiant>/<incarnation>. Lève si un morceau manque. */
export function dossierDe({ famille, identifiant, incarnation }) {
  if (!FAMILLES.has(famille)) throw new Error("famille inconnue");
  if (!IDENTIFIANT.test(String(identifiant ?? ""))) throw new Error("identifiant manquant ou invalide");
  if (!ALEA.test(String(incarnation ?? ""))) throw new Error("incarnation manquante ou invalide");
  return `${famille}/${identifiant}/${incarnation}`;
}

export const identifiantReserve = (id) => IDENTIFIANTS_RESERVES.has(String(id ?? ""));

export class RefusRecopie extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function etatNeuf() {
  return {
    v: PROTOCOLE, active: false, incarnation: null, inscrite: false, lignee: 1, source: null, temoins: { 1: 0 }, niveaux: {}, bail: null, retires: [],
    tickets: {}, compteur: { minute: 0, n: 0, jour: "", octets: 0 }, compteur_exports: { minute: 0, n: 0, jour: "", octets: 0, exports: 0, envois: 0 },
    alertees: {}, lignees: {}, abandonnees: [], restauration: null, migration: null,
  };
}

/** Des empreintes de tables bien formées ({table: {lignes, sha256}}), ou null. `nomValide` : les tables permises. */
function empreintesValides(x, nomValide = tableDuNoyau) {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const sortie = {};
  for (const [nom, v] of Object.entries(x)) {
    if (!nomValide(nom) || !Number.isSafeInteger(v?.lignes) || v.lignes < 0 || !SHA256_HEX.test(String(v?.sha256))) return null;
    sortie[nom] = { lignes: v.lignes, sha256: v.sha256 };
  }
  return Object.keys(sortie).length ? sortie : null;
}

/** Une liste de noms de tables (bornée), ou null si elle est mal formée. `nomValide` : les tables permises. */
function nomsDeTables(x, nomValide = tableDuNoyau, max = 200) {
  if (!Array.isArray(x) || x.length > max || !x.every((n) => nomValide(String(n)))) return null;
  return [...new Set(x.map(String))].sort();
}

/**
 * L'état de la recopie d'un propriétaire, dans le stockage de son objet (une seule clé, « recopie »).
 * `stockage` : celui de l'objet (get, put). `attendre(ms)` : scheduler.wait dans un Worker. `tables` : les noms des tables
 * qu'un compte rendu de migration peut citer, une liste fermée ; sans elle, celles du noyau (megga_*, agno_*).
 */
export class EtatRecopie {
  constructor(stockage, { maintenant = () => Date.now(), attendre = (ms) => scheduler.wait(ms), alerter = async () => {}, tables = null } = {}) {
    this.stockage = stockage;
    this.maintenant = maintenant;
    this.attendre = attendre;
    this.alerter = alerter;
    const permises = tables ? new Set(tables) : null;
    this.tableValide = permises ? (nom) => permises.has(nom) : tableDuNoyau;
    this.etat = null;
  }

  async charger() {
    this.etat ??= { ...etatNeuf(), ...((await this.stockage.get("recopie")) ?? {}) };
    return this.etat;
  }

  async enregistrer() {
    await this.stockage.put("recopie", this.etat);
  }

  async active() {
    return (await this.charger()).active === true;
  }

  /** Passe la cellule à l'option B (route d'administration, phases 3 et 4). */
  async activer(oui = true) {
    const e = await this.charger();
    e.active = Boolean(oui);
    await this.enregistrer();
    return e.active;
  }

  /**
   * L'incarnation, comparée à celle de l'annuaire (`annuaire` : la valeur lue, null si la colonne est vide, ou undefined
   * pour l'atelier, qui n'y est pas). Rend { incarnation, a_inscrire } : a_inscrire tant que l'annuaire ne l'a pas reçue
   * (le démarrage attend incarnationInscrite()). Jamais une base vide par erreur : tout cas ambigu est un refus.
   * - aucune des deux : premier démarrage, une incarnation neuve ;
   * - celle de l'objet, pas encore inscrite : l'inscription est rejouée, la même ;
   * - la même des deux côtés : la cellule ;
   * - celle de l'objet, inscrite, et l'annuaire vide : client recréé, ou annuaire abîmé. Refus : l'ancienne recopie
   *   n'est jamais servie, et rien n'est abandonné sans qu'une personne le décide (reinitialiser) ;
   * - l'annuaire seul : le stockage de l'objet est perdu, avec la lignée et le témoin. Refus ;
   * - deux différentes : refus.
   */
  async incarnation(annuaire) {
    const e = await this.charger();
    const objet = e.incarnation;
    if (annuaire === undefined) {
      // L'atelier : l'objet seul fait foi.
      if (!objet) {
        Object.assign(e, { incarnation: aleatoire(), inscrite: true, lignee: 1, source: null, temoins: { 1: 0 }, lignees: { 1: { ouverte: this.maintenant(), fermee: null } } });
        await this.enregistrer();
      }
      return { incarnation: e.incarnation, a_inscrire: false };
    }
    if (objet && annuaire && objet !== annuaire) throw new RefusRecopie("incarnation", "incarnation de l'objet et de l'annuaire différentes");
    if (!objet && annuaire) throw new RefusRecopie("incarnation", "l'objet n'a plus son état de recopie alors que l'annuaire a une incarnation");
    if (objet && annuaire) {
      if (!e.inscrite) {
        e.inscrite = true;
        await this.enregistrer();
      }
      return { incarnation: objet, a_inscrire: false };
    }
    if (objet && !e.inscrite) return { incarnation: objet, a_inscrire: true };
    if (objet) throw new RefusRecopie("incarnation", "incarnation absente de l'annuaire : client recréé, ou annuaire abîmé");
    Object.assign(e, { incarnation: aleatoire(), inscrite: false, lignee: 1, source: null, temoins: { 1: 0 }, lignees: { 1: { ouverte: this.maintenant(), fermee: null } } });
    await this.enregistrer();
    return { incarnation: e.incarnation, a_inscrire: true };
  }

  /** L'annuaire a reçu l'incarnation : le démarrage peut continuer. */
  async incarnationInscrite(incarnation) {
    const e = await this.charger();
    if (e.incarnation !== incarnation) throw new RefusRecopie("incarnation", "incarnation changée pendant l'inscription");
    e.inscrite = true;
    await this.enregistrer();
  }

  /**
   * Une incarnation neuve, décidée par une personne (route d'administration) : un client recréé repart à vide, et
   * l'ancienne recopie reste dans R2 jusqu'à sa suppression, faite à part (plan, 5.9).
   */
  async reinitialiser() {
    const e = await this.charger();
    const ancienne = e.incarnation;
    Object.assign(e, { incarnation: aleatoire(), inscrite: false, lignee: 1, source: null, temoins: { 1: 0 }, bail: null, tickets: {},
      lignees: { 1: { ouverte: this.maintenant(), fermee: null } }, abandonnees: [], restauration: null, niveaux: {} });
    await this.enregistrer();
    return { ancienne, incarnation: e.incarnation };
  }

  /** Les écritures en cours de ces baux qui rendent un fichier visible dans la recopie (ni les parties, ni les exports). */
  ticketsDe(bails) {
    return Object.entries(this.etat.tickets).filter(([, t]) => bails.has(t.bail) && VISIBLES.has(t.operation));
  }

  /** Une alerte par heure au plus pour un même motif : un abus ne noie pas les alertes. */
  async alerterUneFois(quoi, message) {
    const heure = Math.floor(this.maintenant() / 3_600_000);
    this.etat.alertees ??= {};
    if (this.etat.alertees[quoi] === heure) return;
    this.etat.alertees[quoi] = heure;
    await this.alerter(quoi, message);
  }

  /** Oublie les écritures déclarées depuis trop longtemps ; rend leur nombre. */
  purgerTickets() {
    const limite = this.maintenant() - TICKET_MS;
    let n = 0;
    for (const [id, t] of Object.entries(this.etat.tickets)) {
      if (t.depuis < limite) {
        delete this.etat.tickets[id];
        n++;
      }
    }
    return n;
  }

  /**
   * Retire le bail courant, attend la fin des écritures en cours de tous les baux retirés (délai borné), puis tire un
   * bail neuf. Si l'attente expire, une lignée neuve est ouverte : une écriture tardive ne peut plus se mêler.
   * `service` : normal, migration ou restauration. Rend ce que l'objet met dans les props.
   */
  async nouveauBail(service = "normal", { attenteMs = ATTENTE_ECRITURES_MS } = {}) {
    if (!SERVICES.has(service)) throw new Error("service inconnu");
    const e = await this.charger();
    if (!e.incarnation) throw new RefusRecopie("incarnation", "incarnation absente");
    // Une restauration en cours : seul le service « restauration » écrit, et dans sa lignée neuve ; le service normal
    // attend qu'elle soit finie ou abandonnée (le gel le retient déjà ; ceci le garantit).
    const r = e.restauration;
    if (service === "restauration" && r?.etape !== "service") throw new RefusRecopie("restauration", "aucune restauration à servir");
    if (service !== "restauration" && r && !["finie", "echec"].includes(r.etape)) throw new RefusRecopie("restauration", "une restauration est en cours");
    // Une migration en cours (phase 4) : seul le service « migration » prend un bail, et aucun autre service ne démarre.
    const m = e.migration;
    const migrer = service === "migration";
    if (migrer && !this.migrationEnCours()) throw new RefusRecopie("migration", "aucune migration à servir");
    if (!migrer && this.migrationEnCours()) throw new RefusRecopie("migration", "une migration est en cours");
    const debut = this.maintenant();
    if (e.bail) {
      e.retires = [...e.retires, { id: e.bail.id, retire: debut }].slice(-RETIRES_MAX);
      e.bail = null;
      await this.enregistrer();
    }
    const retires = new Set(e.retires.map((r) => r.id));
    // Une écriture déclarée il y a plus de TICKET_MS est finie ou morte : elle ne peut plus arriver dans R2.
    this.purgerTickets();
    while (this.ticketsDe(retires).length && this.maintenant() - debut < attenteMs) {
      await this.attendre(100);
      this.purgerTickets();
    }
    // L'attente laisse passer d'autres événements : une restauration ouverte, ou un autre bail tiré pendant elle, se
    // revérifie avant de tirer le bail (troisième relecture : le second bail écrasait le premier sans le retirer).
    if (this.attendu(r, service) || e.bail) {
      throw new RefusRecopie("restauration", e.bail ? "un autre bail a été tiré pendant l'attente" : "la restauration a changé pendant l'attente");
    }
    // De même pour une migration : ouverte, finie ou remplacée pendant l'attente.
    if (migrer ? this.etat.migration !== m || !this.migrationEnCours() : this.migrationEnCours()) {
      throw new RefusRecopie("migration", "la migration a changé pendant l'attente");
    }
    const encore = this.ticketsDe(retires).length;
    const attente_ms = this.maintenant() - debut;
    let lignee_neuve = false;
    if (encore) {
      // Une écriture de l'ancien titulaire peut encore arriver : le successeur écrit ailleurs. Un service de restauration ou
      // de migration échoue ici ; ses écritures en cours restent comptées, pour que le prochain bail les attende encore, et
      // ouvre une lignée neuve s'il le faut (première relecture de la phase 4 : effacées, elles pouvaient tomber dans la
      // lignée du successeur).
      if (service === "restauration") {
        // Une écriture tardive de l'ancien titulaire pourrait encore tomber dans la lignée de la restauration : elle est
        // abandonnée, et la restauration échoue (une personne la relance sur une lignée neuve).
        await this.abandonnerRestauration("attente des écritures expirée avant le service de restauration");
        await this.alerter("bail", `attente des écritures expirée (${encore} en cours) : restauration abandonnée`);
        throw new RefusRecopie("restauration", "attente des écritures expirée");
      }
      if (migrer) {
        // De même pour la migration : l'étape échoue, une personne la relance (une copie neuve, sur une lignée neuve).
        await this.echouerMigration("attente des écritures expirée avant le service de migration");
        await this.alerter("bail", `attente des écritures expirée (${encore} en cours) : migration arrêtée`);
        throw new RefusRecopie("migration", "attente des écritures expirée");
      }
      for (const [id] of this.ticketsDe(retires)) delete e.tickets[id];
      const ancienne = e.lignee;
      // Écrite, la lignée fermée devient la source de la neuve. Jamais écrite (en préparation), elle n'est la source de
      // rien : elle est abandonnée, l'écriture tardive y arrive, et la porte la supprime à la fin de la fenêtre comme les
      // autres (relecture des phases 1 à 3 : fermée sans être abandonnée, elle restait dans R2 sans limite).
      if ((e.temoins[ancienne] ?? 0) > 0) e.source = ancienne;
      else this.abandonner(ancienne);
      e.lignee = this.ligneeSuivante();
      e.temoins[e.lignee] = 0;
      this.fermerLignee(ancienne);
      e.lignees[e.lignee] = { ouverte: this.maintenant(), fermee: null };
      lignee_neuve = true;
      await this.alerter("bail", `attente des écritures expirée (${encore} en cours) : lignée ${e.lignee} ouverte`);
    }
    const restaurer = service === "restauration";
    const lignee = restaurer ? r.cible : migrer ? m.lignee : e.lignee;
    // La vérification et le retour arrière ne font que lire la recopie : la réserve leur refuse toute écriture.
    const lecture = migrer && m.etape !== "copie";
    e.bail = { id: aleatoire(), secret: aleatoire(), remis: false, depuis: this.maintenant(), service, lignee, source: restaurer ? r.source : migrer ? null : e.source, lecture };
    await this.enregistrer();
    return { bail: e.bail.id, lignee, source: e.bail.source, attente_ms, lignee_neuve };
  }

  /** Vrai si l'état de la restauration ne permet plus de tirer ce bail (`r` : la restauration vue avant l'attente). */
  attendu(r, service) {
    const maintenant = this.etat.restauration;
    if (service === "restauration") return maintenant !== r || maintenant?.etape !== "service";
    return Boolean(maintenant) && !["finie", "echec"].includes(maintenant.etape);
  }

  /** Retire le bail courant (après l'arrêt du conteneur, ou pour couper un conteneur périmé). */
  async retirerBail() {
    const e = await this.charger();
    if (!e.bail) return false;
    e.retires = [...e.retires, { id: e.bail.id, retire: this.maintenant() }].slice(-RETIRES_MAX);
    e.bail = null;
    await this.enregistrer();
    return true;
  }

  /** Les props des interceptions : posées par l'objet seul, jamais lues du conteneur. */
  async props({ famille, identifiant, juridiction, objet }) {
    const e = await this.charger();
    if (!e.bail) throw new RefusRecopie("bail", "aucun bail");
    if (!LIAISONS[juridiction]) throw new Error("juridiction inconnue");
    return {
      v: PROTOCOLE,
      famille,
      identifiant,
      incarnation: e.incarnation,
      dossier: dossierDe({ famille, identifiant, incarnation: e.incarnation }),
      juridiction,
      objet,
      bail: e.bail.id,
      secret: e.bail.secret,
      service: e.bail.service,
      lignee: e.bail.lignee,
      source: e.bail.source ?? null,
      lecture: Boolean(e.bail.lecture),
    };
  }

  bailValide(bail) {
    return Boolean(bail) && this.etat?.bail?.id === bail;
  }

  // Les appels de la réserve (src/reserve.js).

  /**
   * GET /_etat : la lignée et les témoins ; le secret une seule fois par bail (au premier appel, celui de l'amorce).
   * `protocoles` : les versions que l'amorce annonce (x-megga-protocoles) ; sans annonce, une amorce d'avant la phase 3,
   * à qui l'échange répond en version 1. Le service « restauration » exige la version 2 : sur une image trop ancienne,
   * la restauration échoue tout de suite (au lieu d'attendre son délai), avec la raison. La version ne se juge que pour
   * l'amorce (/_etat passe toujours la liste, vide pour une ancienne) : le témoin lu avant un DeleteObjects de
   * Litestream, qui n'annonce rien, ne fait jamais échouer une restauration (troisième relecture).
   */
  async pourReserve({ bail, remettre = false, protocoles = null }) {
    const e = await this.charger();
    if (!this.bailValide(bail)) return { ok: false, code: "bail" };
    const v = Array.isArray(protocoles) && protocoles.includes(PROTOCOLE) ? PROTOCOLE : 1;
    if (Array.isArray(protocoles) && v < 2 && e.bail.service === "restauration") {
      const r = e.restauration;
      if (r?.etape === "service" && !r.rapport) {
        r.rapport = { ok: false, raison: "image trop ancienne pour le service de restauration (échange en version 1)", quand: this.maintenant() };
        await this.enregistrer();
      }
      return { ok: false, code: "version" };
    }
    // Un bail « migration » ne sert que pendant une migration : sinon, l'amorce prendrait une étape finie pour une demande.
    if (e.bail.service === "migration" && !this.migrationEnCours()) return { ok: false, code: "bail" };
    if (Array.isArray(protocoles) && e.bail.service === "migration" && !protocoles.includes(PROTOCOLE_MIGRATION)) {
      const m = e.migration;
      if (this.migrationEnCours() && !m.rapport) {
        m.rapport = { ok: false, raison: "image trop ancienne pour le service de migration", quand: this.maintenant() };
        await this.enregistrer();
      }
      return { ok: false, code: "version" };
    }
    let secret = null;
    if (remettre && !e.bail.remis) {
      secret = e.bail.secret;
      e.bail.remis = true;
      await this.enregistrer();
    }
    const source = e.bail.source ?? null;
    const sortie = {
      ok: true,
      v,
      lignee: e.bail.lignee,
      temoin: e.temoins[e.bail.lignee] ?? 0,
      source,
      temoin_source: source ? (e.temoins[source] ?? 0) : null,
      service: e.bail.service,
      secret,
    };
    // Le service « restauration » reçoit ce qu'il doit restaurer ; la clé de données d'un export, avec le secret, une
    // seule fois (au premier appel, celui de l'amorce).
    const r = e.restauration;
    if (e.bail.service === "restauration" && r) {
      sortie.restauration = { quand: r.quand ? new Date(r.quand).toISOString().replace(/\.\d{3}Z$/, "Z") : null, export: r.export ?? null, proprietaire: r.proprietaire ?? null };
      if (secret && r.cle_donnees) sortie.restauration.cle_donnees = r.cle_donnees;
    }
    // Le service « migration » reçoit son étape ; la vérification, avec le secret (une seule fois), les empreintes que la
    // copie a relevées : celles de Neon et celles attendues de la recopie ; le retour, de même, celles de Neon à la copie.
    const m = e.migration;
    if (e.bail.service === "migration" && m) {
      sortie.migration = { id: m.id, etape: m.etape, proprietaire: m.proprietaire ?? null };
      if (secret && m.etape === "verification") {
        const empreintes = await this.stockage.get(CLE_EMPREINTES);
        if (empreintes?.id === m.id) Object.assign(sortie.migration, { neon: empreintes.neon, attendu: empreintes.attendu, touchees: empreintes.touchees });
      }
      if (secret && m.etape === "retour") {
        const copie = await this.stockage.get(CLE_NEON_COPIE);
        if (copie?.neon) sortie.migration.neon = copie.neon;
      }
    }
    return sortie;
  }

  // La migration d'une cellule de Neon (phase 4 ; plan, 6.2).

  migrationEnCours() {
    const m = this.etat?.migration;
    return Boolean(m) && MIGRATION_EN_COURS.has(m.etape);
  }

  /** Une migration finie dont la fin (l'historique, les secrets, l'alerte) n'est pas encore faite. */
  migrationAFinir() {
    const m = this.etat?.migration;
    return Boolean(m) && MIGRATION_FINIE.has(m.etape) && m.historise === false;
  }

  /** Une lignée neuve et vide devient la courante (une cellule hors service : personne d'autre ne l'écrit). */
  ligneeNeuveCourante() {
    const e = this.etat;
    const n = this.ligneeSuivante();
    e.lignee = n;
    e.source = null;
    e.temoins[n] = 0;
    e.lignees ??= {};
    e.lignees[n] = { ouverte: null, fermee: null };
    return n;
  }

  /**
   * Ouvre la migration d'une cellule sur Neon (sous le gel, le conteneur arrêté) : la copie écrira une lignée jamais
   * écrite ni donnée à une autre copie, que seul le service « migration » écrit. Rend { id, lignee }.
   */
  async ouvrirMigration({ proprietaire = null } = {}) {
    const e = await this.charger();
    if (!e.incarnation) throw new RefusRecopie("incarnation", "incarnation absente");
    if (e.active) throw new RefusRecopie("migration", "la cellule est déjà sur l'option B");
    if (this.migrationEnCours() || this.migrationAFinir()) throw new RefusRecopie("migration", "une migration est déjà en cours");
    if (e.restauration && !["finie", "echec"].includes(e.restauration.etape)) throw new RefusRecopie("migration", "une restauration est en cours");
    const l = e.lignee;
    const ecrite = (e.temoins[l] ?? 0) > 0 || Object.keys(e.niveaux?.[l] ?? {}).length > 0 || e.lignees?.[l]?.migration;
    if (ecrite) {
      this.abandonner(l);
      this.ligneeNeuveCourante();
    }
    e.lignees ??= {};
    // Une lignée de copie n'est la courante qu'à la bascule : un instant d'avant n'y sera jamais cherché.
    e.lignees[e.lignee] = { ouverte: null, fermee: null, migration: true };
    e.migration = {
      id: aleatoire(8), genre: "aller", etape: "copie", lignee: e.lignee, proprietaire, demandee: this.maintenant(), lance: null, rapport: null,
      copie: null, verification: null, historise: false,
    };
    await this.enregistrer();
    return { id: e.migration.id, lignee: e.lignee };
  }

  /**
   * Ouvre le retour arrière d'une cellule basculée (sous le gel, le conteneur arrêté) : le service « migration » restaure
   * la lignée courante, en lecture seule, et la ramène dans Neon. Rend { id, lignee }.
   */
  async ouvrirRetour({ proprietaire = null } = {}) {
    const e = await this.charger();
    if (!e.active) throw new RefusRecopie("migration", "la cellule n'est pas sur l'option B");
    if (this.migrationEnCours() || this.migrationAFinir()) throw new RefusRecopie("migration", "une migration est déjà en cours");
    if (e.restauration && !["finie", "echec"].includes(e.restauration.etape)) throw new RefusRecopie("migration", "une restauration est en cours");
    if (e.source || !((e.temoins[e.lignee] ?? 0) > 0)) throw new RefusRecopie("migration", "la lignée courante n'est pas complète : rien à ramener");
    e.migration = { id: aleatoire(8), genre: "retour", etape: "retour", lignee: e.lignee, proprietaire, demandee: this.maintenant(), lance: null, rapport: null, historise: false };
    await this.enregistrer();
    return { id: e.migration.id, lignee: e.lignee };
  }

  /** Le compte rendu du service « migration » (POST /_migration, réserve), avec le secret de son bail. */
  async compteRenduMigration({ bail, secret, compte_rendu }) {
    const e = await this.charger();
    const m = e.migration;
    if (!this.bailValide(bail) || e.bail.service !== "migration" || !this.migrationEnCours()) return { ok: false, code: "bail" };
    if (!secret || secret !== e.bail.secret) return { ok: false, code: "secret" };
    const c = compte_rendu ?? {};
    if (c.etape !== m.etape) return { ok: false, code: "etape" };
    const quand = this.maintenant();
    const nombre = (x) => (Number.isSafeInteger(x) && x >= 0 ? x : null);
    const duree = (x) => (Number.isFinite(Number(x)) && Number(x) >= 0 ? Math.round(Number(x) * 100) / 100 : null);
    if (c.ok !== true) {
      m.rapport = { ok: false, raison: String(c.raison ?? "échec").slice(0, 200), quand };
      await this.enregistrer();
      return { ok: true };
    }
    const ecarts = nomsDeTables(c.ecarts ?? [], this.tableValide);
    const touchees = nomsDeTables(c.touchees ?? [], this.tableValide);
    if (ecarts === null || touchees === null) return { ok: false, code: "forme" };
    const rapport = { ok: true, duree_s: duree(c.duree_s), lignes: nombre(c.lignes), tables: nombre(c.tables), ecarts, touchees, effacees: nombre(c.effacees) ?? 0,
      comparees: nombre(c.comparees), quand };
    if (m.etape === "copie") {
      const neon = empreintesValides(c.neon, this.tableValide);
      const attendu = empreintesValides(c.attendu, this.tableValide);
      if (!Number.isSafeInteger(c.txid) || c.txid < 1 || !neon || !attendu) return { ok: false, code: "forme" };
      rapport.txid = c.txid;
      // Les empreintes (des hachés du contenu) à part, pour la vérification ; l'état de la recopie n'en garde que le compte.
      await this.stockage.put(CLE_EMPREINTES, { id: m.id, neon, attendu, touchees });
    }
    if (m.etape === "retour" && c.neon !== undefined) {
      // Le retour a écrit chez Neon : Neon porte maintenant cette écriture, que le retour réussisse ou non. Le retour suivant
      // comparera Neon à ces empreintes-ci, plus à celles de la copie (CLE_NEON_COPIE).
      const neon = empreintesValides(c.neon, this.tableValide);
      if (!neon) return { ok: false, code: "forme" };
      await this.stockage.put(CLE_NEON_COPIE, { id: m.id, neon });
    }
    m.rapport = rapport;
    await this.enregistrer();
    return { ok: true };
  }

  /**
   * Une étape de la migration qui échoue : à l'aller, la lignée de la copie est abandonnée (supprimée à la fin de la
   * fenêtre) et une lignée neuve attend la prochaine copie ; au retour, la cellule reste sur l'option B, sa lignée entière.
   */
  async echouerMigration(raison) {
    const e = await this.charger();
    const m = e.migration;
    if (!m || !MIGRATION_EN_COURS.has(m.etape)) return false;
    if (m.genre === "aller") {
      this.abandonner(m.lignee);
      if (e.lignee === m.lignee) this.ligneeNeuveCourante();
    }
    Object.assign(m, { etape: "echec", echouee_a: m.etape, finie: this.maintenant(), raison: String(raison ?? "").slice(0, 200) });
    await this.stockage.delete?.(CLE_EMPREINTES);
    await this.enregistrer();
    return true;
  }

  /**
   * La fin d'un passage du service « migration » (son conteneur arrêté, son bail retiré) :
   * - la copie : la vérification suit, si le compte rendu est là et que le témoin le confirme ;
   * - la vérification : la bascule (la cellule passe à l'option B sur la lignée de la copie), seulement sans aucun écart ;
   * - le retour : la cellule repart sur Neon, seulement sans aucun écart ; sa lignée de l'option B est abandonnée.
   * Sinon, l'étape échoue (echouerMigration). Rend { suite, bascule, retour, raison }.
   */
  async terminerMigration() {
    const e = await this.charger();
    const m = e.migration;
    if (!m || !MIGRATION_EN_COURS.has(m.etape)) return { raison: "aucune migration en cours" };
    const rapport = m.rapport;
    const maintenant = this.maintenant();
    const sansEcart = rapport?.ok === true && Array.isArray(rapport.ecarts) && rapport.ecarts.length === 0;
    let raison = null;
    if (!rapport) raison = "aucun compte rendu du service de migration";
    else if (rapport.ok !== true) raison = rapport.raison;
    else if (!sansEcart) raison = `écarts dans ${rapport.ecarts.length} table(s) : ${rapport.ecarts.slice(0, 5).join(", ")}`;
    if (!raison && m.etape === "copie") {
      const temoin = e.temoins[m.lignee] ?? 0;
      const empreintes = await this.stockage.get(CLE_EMPREINTES);
      if (!(temoin >= rapport.txid)) raison = `témoin ${temoin} sous le TXID annoncé ${rapport.txid}`;
      else if (empreintes?.id !== m.id) raison = "empreintes de la copie absentes";
      else {
        Object.assign(m, { copie: rapport, etape: "verification", lance: null, rapport: null });
        await this.enregistrer();
        return { suite: "verification" };
      }
    }
    if (raison) {
      await this.echouerMigration(raison);
      return { raison };
    }
    if (m.etape === "verification") {
      e.active = true;
      e.source = null;
      e.lignees ??= {};
      e.lignees[m.lignee] = { ouverte: maintenant, fermee: null };
      Object.assign(m, { verification: rapport, etape: "basculee", basculee: maintenant, finie: maintenant, rapport: null });
      const empreintes = await this.stockage.get(CLE_EMPREINTES);
      if (empreintes?.neon) await this.stockage.put(CLE_NEON_COPIE, { id: m.id, neon: empreintes.neon });
      await this.stockage.delete?.(CLE_EMPREINTES);
      await this.enregistrer();
      return { bascule: true, lignee: m.lignee };
    }
    // Le retour : la cellule quitte l'option B ; sa lignée est gardée le temps de la fenêtre, puis supprimée.
    e.active = false;
    this.abandonner(m.lignee);
    if (e.lignee === m.lignee) this.ligneeNeuveCourante();
    Object.assign(m, { retour: rapport, etape: "revenue", revenue: maintenant, finie: maintenant, rapport: null });
    // Neon porte maintenant la base de l'option B : les empreintes de la copie ne disent plus rien.
    await this.stockage.delete?.(CLE_NEON_COPIE);
    await this.enregistrer();
    return { retour: true, lignee: m.lignee };
  }

  /** Le compte rendu du service « restauration » (POST /_restauration, réserve), avec le secret de son bail. */
  async compteRenduRestauration({ bail, secret, compte_rendu }) {
    const e = await this.charger();
    const r = e.restauration;
    if (!this.bailValide(bail) || e.bail.service !== "restauration" || !r || r.etape !== "service") return { ok: false, code: "bail" };
    if (!secret || secret !== e.bail.secret) return { ok: false, code: "secret" };
    const c = compte_rendu ?? {};
    r.rapport = c.ok === true && Number.isSafeInteger(c.txid) && c.txid >= 1
      ? { ok: true, txid: c.txid, duree_s: Number(c.duree_s) || null, effacees: Number(c.effacees) || 0, quand: this.maintenant() }
      : { ok: false, raison: String(c.raison ?? "échec").slice(0, 200), quand: this.maintenant() };
    await this.enregistrer();
    return { ok: true };
  }

  async bail({ bail }) {
    await this.charger();
    return { valide: this.bailValide(bail) };
  }

  /**
   * GET /_effacements : le registre d'effacements, qui porte sa clé en clair, n'est remis qu'une fois par bail, comme le
   * secret (au premier appel, celui de l'amorce), et c'est enregistré avant de répondre. Un second appel est refusé,
   * avec une alerte : seul un code qui aurait pris le secret du bail peut le faire (relecture des phases 1 à 3, I5).
   */
  async remettreRegistre({ bail }) {
    const e = await this.charger();
    if (!this.bailValide(bail)) return { ok: false, code: "bail" };
    if (e.bail.registre_remis) {
      await this.alerterUneFois("recopie_effacements", "registre d'effacements redemandé sous le même bail : refusé");
      await this.enregistrer();
      return { ok: false, code: "remis" };
    }
    e.bail.registre_remis = true;
    await this.enregistrer();
    return { ok: true };
  }

  /**
   * Une écriture va commencer : le bail, le témoin (niveau 0 : au-dessus du dernier accepté ; niveaux suivants :
   * au-dessus du dernier de son niveau, ce qui interdit de recréer un fichier effacé ; tous : dans la fenêtre au-dessus
   * du témoin de niveau 0) et les plafonds, ceux de la recopie et ceux des exports à part. Rend un ticket.
   * `envoi` : le jeton d'un envoi en plusieurs parties, à sa fin ; il fait reconnaître la même fin, rejouée.
   */
  async debut({ bail, operation, niveau = null, max = null, octets = 0, envoi = null }) {
    const e = await this.charger();
    if (!this.bailValide(bail)) return { ok: false, code: "bail" };
    const lignee = e.bail.lignee;
    if (ECRIT.has(operation) && Number.isInteger(niveau)) {
      const temoin = niveau === 0 ? (e.temoins[lignee] ?? 0) : (e.niveaux?.[lignee]?.[niveau] ?? 0);
      if (!Number.isSafeInteger(max) || max <= temoin) return { ok: false, code: "temoin", temoin };
      // La borne haute vaut pour tous les niveaux, comptée depuis le témoin de niveau 0 : un compactage ou un instantané
      // ne porte que des TXID déjà recopiés au niveau 0, ou à peine en avance (relecture des phases 1 à 3, I4 : sans elle,
      // un seul fichier de niveau 9 au TXID énorme faisait refuser tout instantané suivant).
      const temoin0 = e.temoins[lignee] ?? 0;
      if (max > temoin0 + FENETRE_TXID) {
        await this.alerterUneFois("recopie_temoin", `niveau ${niveau} : TXID ${max} bien au-dessus du témoin ${temoin0}, refusé`);
        await this.enregistrer();
        return { ok: false, code: "temoin", temoin };
      }
      // La fin d'un envoi en plusieurs parties n'a pas de création seule dans R2 : la réserve regarde la clé, puis finit.
      // Une autre écriture de la même clé, glissée entre les deux, serait écrasée, les deux acquittées (relecture des
      // phases 1 à 3). Tant que l'une est en cours, l'autre est refusée. Deux envois simples se croisent sans risque (la
      // création seule de R2) ; la même fin d'envoi, rejouée, passe ; une écriture déclarée depuis plus de TICKET_MS ne
      // compte plus ; une fin sans jeton (une réserve d'avant ce contrôle, un moment après un déploiement) passe comme avant.
      const limite = this.maintenant() - TICKET_MS;
      const enCours = Object.values(e.tickets).filter((t) => ECRIT.has(t.operation) && t.lignee === lignee && t.niveau === niveau && t.max === max && t.depuis >= limite);
      const croisee = operation === "complete" ? Boolean(envoi) && enCours.some((t) => t.envoi !== envoi) : enCours.some((t) => t.operation === "complete");
      if (croisee) return { ok: false, code: "concurrent" };
    }
    const maintenant = this.maintenant();
    const minute = Math.floor(maintenant / 60_000);
    const jour = new Date(maintenant).toISOString().slice(0, 10);
    const exp = EXPORT.has(operation);
    const c = exp ? (e.compteur_exports ??= { minute: 0, n: 0, jour: "", octets: 0, exports: 0, envois: 0 }) : e.compteur;
    if (c.minute !== minute) Object.assign(c, { minute, n: 0 });
    if (c.jour !== jour) Object.assign(c, { jour, octets: 0, exports: 0, envois: 0 });
    const plafond = exp
      ? c.n + 1 > EXPORTS_ECRITURES_PAR_MINUTE || c.octets + octets > EXPORTS_OCTETS_PAR_JOUR ||
        (operation === "export" && (c.exports ?? 0) + 1 > EXPORTS_PAR_JOUR) || (operation === "envoi_export" && (c.envois ?? 0) + 1 > ENVOIS_EXPORT_PAR_JOUR)
      : c.n + 1 > ECRITURES_PAR_MINUTE || c.octets + octets > OCTETS_PAR_JOUR;
    if (plafond) {
      await this.alerterUneFois(exp ? "exports_plafond" : "recopie_plafond", exp ? "plafond des exports atteint" : "plafond d'écriture de la recopie atteint");
      await this.enregistrer();
      return { ok: false, code: "debit" };
    }
    c.n += 1;
    c.octets += octets;
    if (operation === "export") c.exports = (c.exports ?? 0) + 1;
    if (operation === "envoi_export") c.envois = (c.envois ?? 0) + 1;
    const ticket = aleatoire(8);
    e.tickets[ticket] = { bail, depuis: maintenant, operation, niveau, max, lignee, ...(envoi ? { envoi } : {}) };
    await this.enregistrer();
    return { ok: true, ticket, lignee };
  }

  /** Une écriture est finie. Les témoins avancent même pour un ticket oublié : ils doivent suivre ce que R2 contient. */
  async fin({ ticket, succes, operation, niveau = null, max = null, lignee }) {
    const e = await this.charger();
    const t = e.tickets[ticket];
    delete e.tickets[ticket];
    const l = t?.lignee ?? lignee;
    if (succes && ECRIT.has(operation) && Number.isInteger(niveau) && Number.isSafeInteger(max) && l !== undefined) {
      if (niveau === 0) {
        if (max > (e.temoins[l] ?? 0)) e.temoins[l] = max;
        // Une lignée en préparation (après une attente expirée) est complète dès son premier fichier de niveau 0 (un
        // instantané entier) : sa source devient une lignée abandonnée. Une restauration attend son compte rendu.
        if (l === e.lignee && e.source && e.temoins[l] > 0) {
          this.abandonner(e.source);
          e.source = null;
        }
      } else {
        e.niveaux ??= {};
        e.niveaux[l] ??= {};
        if (max > (e.niveaux[l][niveau] ?? 0)) e.niveaux[l][niveau] = max;
      }
    }
    await this.enregistrer();
    return { ok: true, temoin: e.temoins[l] ?? 0 };
  }

  // Les lignées (phase 3 ; plan, 5.9 et 5.11).

  /** Le prochain numéro de lignée : jamais un numéro déjà donné (ses fichiers, même abandonnés, peuvent être dans R2). */
  ligneeSuivante() {
    const e = this.etat;
    const pris = [e.lignee, ...Object.keys(e.temoins ?? {}).map(Number), ...Object.keys(e.lignees ?? {}).map(Number)];
    return Math.max(...pris.filter(Number.isSafeInteger)) + 1;
  }

  /** L'heure de fermeture d'une lignée (elle cesse d'être la courante). */
  fermerLignee(n) {
    const e = this.etat;
    e.lignees ??= {};
    e.lignees[n] ??= { ouverte: 0, fermee: null };
    e.lignees[n].fermee ??= this.maintenant();
  }

  /** Une lignée abandonnée : supprimée par la porte à la fin de la fenêtre de restauration (lignéesASupprimer). */
  abandonner(n) {
    const e = this.etat;
    this.fermerLignee(n);
    e.abandonnees ??= [];
    if (!e.abandonnees.some((a) => a.lignee === n)) e.abandonnees.push({ lignee: n, fermee: e.lignees[n].fermee });
  }

  /**
   * La lignée qui contient l'état de la base à l'instant `quand` (ms) : la courante si elle l'était déjà, sinon une
   * lignée abandonnée encore dans R2 qui l'était à cet instant. Refus hors de la fenêtre ou dans le futur.
   */
  ligneeA(quand) {
    const e = this.etat;
    const m = this.maintenant();
    if (!Number.isFinite(quand) || quand > m) throw new RefusRecopie("restauration", "instant invalide ou dans le futur");
    if (quand < m - FENETRE_RESTAURATION_MS) throw new RefusRecopie("restauration", "instant hors de la fenêtre de restauration (7 jours)");
    const candidates = Object.entries(e.lignees ?? {})
      .map(([n, l]) => ({ n: Number(n), ...l }))
      // Seule une lignée qui a été la courante (ouverte) : la lignée d'une restauration abandonnée n'a jamais servi, et ses
      // fichiers, écrits pendant la restauration, sont tous datés d'après l'instant qu'elle restaurait (vu à l'exercice).
      .filter((l) => !l.supprimee && Number.isFinite(l.ouverte) && (e.temoins[l.n] ?? 0) > 0 && l.ouverte <= quand && (l.fermee === null || l.fermee === undefined || quand < l.fermee));
    // Une cellule d'avant la phase 3 n'a pas d'historique : sa lignée courante l'est depuis toujours.
    if (!candidates.length && !e.lignees?.[e.lignee] && (e.temoins[e.lignee] ?? 0) > 0) return e.lignee;
    if (!candidates.length) throw new RefusRecopie("restauration", "aucune lignée ne contient cet instant");
    return candidates.sort((a, b) => b.n - a.n)[0].n;
  }

  /**
   * Ouvre une restauration (sous le gel, la cellule arrêtée) : une lignée neuve, en préparation, que seul le service
   * « restauration » écrit. `quand` (ms) : un instant ; `export` : la clé d'un export et `cle_donnees` (sa clé de données,
   * ouverte hors de la plateforme). Rend { id, cible, source }.
   */
  async ouvrirRestauration({ quand = null, export: cleExport = null, cle_donnees = null, proprietaire = null } = {}) {
    const e = await this.charger();
    if (!e.incarnation) throw new RefusRecopie("incarnation", "incarnation absente");
    if (e.restauration && !["finie", "echec"].includes(e.restauration.etape)) throw new RefusRecopie("restauration", "une restauration est déjà en cours");
    // Pendant une migration (phase 4), le conteneur qui tourne est le service « migration » : une restauration l'arrêterait.
    if (this.migrationEnCours() || this.migrationAFinir()) throw new RefusRecopie("restauration", "une migration est en cours : attendre sa fin");
    if ((quand === null) === (cleExport === null)) throw new RefusRecopie("restauration", "un instant ou un export, l'un des deux");
    let source = null;
    if (quand !== null) source = this.ligneeA(quand);
    else {
      if (!CLE_EXPORT.test(String(cleExport))) throw new RefusRecopie("restauration", "clé d'export invalide");
      if (!CLE_DONNEES.test(String(cle_donnees))) throw new RefusRecopie("restauration", "clé de données de l'export invalide");
    }
    const cible = this.ligneeSuivante();
    e.temoins[cible] = 0;
    e.lignees ??= {};
    e.lignees[cible] = { ouverte: null, fermee: null };
    e.restauration = {
      id: aleatoire(8), cible, source, quand, export: cleExport, cle_donnees, proprietaire, demandee: this.maintenant(), etape: "service", rapport: null,
      historise: false,
    };
    await this.enregistrer();
    return { id: e.restauration.id, cible, source };
  }

  /**
   * La fin du service « restauration » (son conteneur arrêté, son bail retiré) : la bascule sur la lignée neuve, si et
   * seulement si le compte rendu dit qu'elle est complète et que le témoin y est. Sinon, la lignée est abandonnée et la
   * courante ne change pas. Rend { bascule, raison }.
   */
  async terminerRestauration() {
    const e = await this.charger();
    const r = e.restauration;
    if (!r || r.etape !== "service") return { bascule: false, raison: "aucune restauration en cours" };
    const rapport = r.rapport;
    const temoin = e.temoins[r.cible] ?? 0;
    if (!rapport?.ok || !(temoin >= rapport.txid)) {
      const raison = rapport?.ok === false ? rapport.raison : !rapport ? "aucun compte rendu du service de restauration" : `témoin ${temoin} sous le TXID annoncé ${rapport.txid}`;
      await this.abandonnerRestauration(raison);
      return { bascule: false, raison };
    }
    const ancienne = e.lignee;
    this.abandonner(ancienne);
    if (e.source) this.abandonner(e.source);
    e.lignee = r.cible;
    e.source = null;
    e.lignees[r.cible] = { ouverte: this.maintenant(), fermee: null };
    Object.assign(r, { etape: "finie", finie: this.maintenant(), ancienne, cle_donnees: null });
    await this.enregistrer();
    return { bascule: true, lignee: r.cible, ancienne };
  }

  /** Une restauration qui échoue : sa lignée est abandonnée (supprimée à la fin de la fenêtre), la courante reste. */
  async abandonnerRestauration(raison) {
    const e = await this.charger();
    const r = e.restauration;
    if (!r || ["finie", "echec"].includes(r.etape)) return false;
    this.abandonner(r.cible);
    Object.assign(r, { etape: "echec", finie: this.maintenant(), raison: String(raison ?? "").slice(0, 200), cle_donnees: null });
    await this.enregistrer();
    return true;
  }

  /** Les lignées abandonnées sorties de la fenêtre de restauration, jamais la courante, sa source ni une restauration en cours. */
  async ligneesASupprimer() {
    const e = await this.charger();
    const m = this.maintenant();
    const protegees = new Set([e.lignee, e.source, e.bail?.lignee, e.bail?.source, ...(e.restauration && !["finie", "echec"].includes(e.restauration.etape) ? [e.restauration.cible, e.restauration.source] : []),
      ...(this.migrationEnCours() ? [e.migration.lignee] : [])]);
    return (e.abandonnees ?? []).filter((a) => !protegees.has(a.lignee) && a.fermee + RETENTION_LIGNEE_MS <= m).map((a) => a.lignee);
  }

  /** Une lignée abandonnée dont tous les fichiers sont supprimés. */
  async ligneeSupprimee(n) {
    const e = await this.charger();
    e.abandonnees = (e.abandonnees ?? []).filter((a) => a.lignee !== n);
    if (e.lignees?.[n]) e.lignees[n].supprimee = this.maintenant();
    await this.enregistrer();
  }

  /** Ce que l'administration voit (sans le secret ni la clé de données). */
  async resume() {
    const e = await this.charger();
    const r = e.restauration;
    return {
      active: e.active,
      incarnation: e.incarnation,
      lignee: e.lignee,
      source: e.source,
      temoins: e.temoins,
      niveaux: e.niveaux ?? {},
      lignees: e.lignees ?? {},
      abandonnees: e.abandonnees ?? [],
      restauration: r ? { id: r.id, cible: r.cible, source: r.source, quand: r.quand, export: r.export, etape: r.etape, demandee: r.demandee, finie: r.finie ?? null, raison: r.raison ?? null, rapport: r.rapport } : null,
      bail: e.bail ? { depuis: e.bail.depuis, service: e.bail.service, remis: e.bail.remis, lecture: Boolean(e.bail.lecture) } : null,
      ecritures_en_cours: Object.keys(e.tickets).length,
      // La migration : l'étape et les comptes rendus (des comptes, des durées, des noms de tables), jamais une empreinte.
      migration: e.migration ? { ...e.migration } : null,
    };
  }
}
