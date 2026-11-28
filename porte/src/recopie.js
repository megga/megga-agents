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
// Rien ici n'écrit dans R2 : la réserve le fait, après avoir demandé à l'objet (debut) et avant de lui rendre compte (fin).

export const PROTOCOLE = 1;
export const HOTE_RESERVE = "r2.megga.internal";
export const HOTE_EXPORTS = "exports.megga.internal";
export const CHEMIN_BASE = "/data/base.db";
export const FAMILLES = new Set(["clients", "atelier", "console"]);
// Les identifiants réservés de l'annuaire (plan, 5.2) : jamais un client.
export const IDENTIFIANTS_RESERVES = new Set(["megga", "atelier", "console", "neon"]);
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
// surveillance d'une bascule (plan, 6.2), avec de la marge.
export const EXPORTS_PAR_JOUR = 32;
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
    v: PROTOCOLE, active: false, incarnation: null, inscrite: false, lignee: 1, source: null, temoins: { 1: 0 }, bail: null, retires: [], tickets: {},
    compteur: { minute: 0, n: 0, jour: "", octets: 0, exports: 0 },
  };
}

/**
 * L'état de la recopie d'un propriétaire, dans le stockage de son objet (une seule clé, « recopie »).
 * `stockage` : celui de l'objet (get, put). `attendre(ms)` : scheduler.wait dans un Worker.
 */
export class EtatRecopie {
  constructor(stockage, { maintenant = () => Date.now(), attendre = (ms) => scheduler.wait(ms), alerter = async () => {} } = {}) {
    this.stockage = stockage;
    this.maintenant = maintenant;
    this.attendre = attendre;
    this.alerter = alerter;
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
        Object.assign(e, { incarnation: aleatoire(), inscrite: true, lignee: 1, source: null, temoins: { 1: 0 } });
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
    Object.assign(e, { incarnation: aleatoire(), inscrite: false, lignee: 1, source: null, temoins: { 1: 0 } });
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
    Object.assign(e, { incarnation: aleatoire(), inscrite: false, lignee: 1, source: null, temoins: { 1: 0 }, bail: null, tickets: {} });
    await this.enregistrer();
    return { ancienne, incarnation: e.incarnation };
  }

  ticketsDe(bails) {
    return Object.entries(this.etat.tickets).filter(([, t]) => bails.has(t.bail));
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
    const encore = this.ticketsDe(retires).length;
    const attente_ms = this.maintenant() - debut;
    let lignee_neuve = false;
    if (encore) {
      // Une écriture de l'ancien titulaire peut encore arriver : le successeur écrit ailleurs.
      for (const [id] of this.ticketsDe(retires)) delete e.tickets[id];
      const ancienne = e.lignee;
      if ((e.temoins[ancienne] ?? 0) > 0) e.source = ancienne;
      e.lignee = ancienne + 1;
      e.temoins[e.lignee] = 0;
      lignee_neuve = true;
      await this.alerter("bail", `attente des écritures expirée (${encore} en cours) : lignée ${e.lignee} ouverte`);
    }
    e.bail = { id: aleatoire(), secret: aleatoire(), remis: false, depuis: this.maintenant(), service, lignee: e.lignee };
    await this.enregistrer();
    return { bail: e.bail.id, lignee: e.lignee, source: e.source, attente_ms, lignee_neuve };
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
      source: e.source,
    };
  }

  bailValide(bail) {
    return Boolean(bail) && this.etat?.bail?.id === bail;
  }

  // Les appels de la réserve (src/reserve.js).

  /** GET /_etat : la lignée et les témoins ; le secret une seule fois par bail (au premier appel, celui de l'amorce). */
  async pourReserve({ bail, remettre = false }) {
    const e = await this.charger();
    if (!this.bailValide(bail)) return { ok: false, code: "bail" };
    let secret = null;
    if (remettre && !e.bail.remis) {
      secret = e.bail.secret;
      e.bail.remis = true;
      await this.enregistrer();
    }
    return {
      ok: true,
      v: PROTOCOLE,
      lignee: e.bail.lignee,
      temoin: e.temoins[e.bail.lignee] ?? 0,
      source: e.source,
      temoin_source: e.source ? (e.temoins[e.source] ?? 0) : null,
      service: e.bail.service,
      secret,
    };
  }

  async bail({ bail }) {
    await this.charger();
    return { valide: this.bailValide(bail) };
  }

  /** Une écriture va commencer : le bail, le témoin (niveau 0) et les plafonds. Rend un ticket. */
  async debut({ bail, operation, niveau = null, max = null, octets = 0 }) {
    const e = await this.charger();
    if (!this.bailValide(bail)) return { ok: false, code: "bail" };
    const lignee = e.bail.lignee;
    if (niveau === 0 && (operation === "put" || operation === "complete") && max <= (e.temoins[lignee] ?? 0))
      return { ok: false, code: "temoin", temoin: e.temoins[lignee] ?? 0 };
    const maintenant = this.maintenant();
    const minute = Math.floor(maintenant / 60_000);
    const jour = new Date(maintenant).toISOString().slice(0, 10);
    const c = e.compteur;
    if (c.minute !== minute) Object.assign(c, { minute, n: 0 });
    if (c.jour !== jour) Object.assign(c, { jour, octets: 0, exports: 0 });
    if (c.n + 1 > ECRITURES_PAR_MINUTE || c.octets + octets > OCTETS_PAR_JOUR) return { ok: false, code: "debit" };
    if (operation === "export" && (c.exports ?? 0) + 1 > EXPORTS_PAR_JOUR) return { ok: false, code: "debit" };
    c.n += 1;
    c.octets += octets;
    if (operation === "export") c.exports = (c.exports ?? 0) + 1;
    const ticket = aleatoire(8);
    e.tickets[ticket] = { bail, depuis: maintenant, operation, niveau, max, lignee };
    await this.enregistrer();
    return { ok: true, ticket, lignee };
  }

  /** Une écriture est finie. Le témoin avance même pour un ticket oublié : il doit suivre ce que R2 contient. */
  async fin({ ticket, succes, operation, niveau = null, max = null, lignee }) {
    const e = await this.charger();
    const t = e.tickets[ticket];
    delete e.tickets[ticket];
    const l = t?.lignee ?? lignee;
    if (succes && niveau === 0 && (operation === "put" || operation === "complete") && Number.isSafeInteger(max) && l !== undefined) {
      if (max > (e.temoins[l] ?? 0)) e.temoins[l] = max;
      // Une lignée en préparation est complète dès son premier fichier de niveau 0 (un instantané entier, TXID 1).
      if (l === e.lignee && e.source && e.temoins[l] > 0) e.source = null;
    }
    await this.enregistrer();
    return { ok: true, temoin: e.temoins[l] ?? 0 };
  }

  /** Ce que l'administration voit (sans le secret). */
  async resume() {
    const e = await this.charger();
    return {
      active: e.active,
      incarnation: e.incarnation,
      lignee: e.lignee,
      source: e.source,
      temoins: e.temoins,
      bail: e.bail ? { depuis: e.bail.depuis, service: e.bail.service, remis: e.bail.remis } : null,
      ecritures_en_cours: Object.keys(e.tickets).length,
    };
  }
}
