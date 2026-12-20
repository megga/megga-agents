// La garde du processus enfant de la seconde voie du relevé (outils/releve-cle-enfant.mjs). Sans autre import que Node : elle
// entre dans le fichier construit de l'enfant, et ses essais la prennent telle quelle (outils/releve-cle-garde.test.mjs).
//
// L'enfant tourne sous le modèle de permissions de Node (releve-cle.mjs, lancerEnfant) avec le réseau permis (--allow-net,
// sans finesse d'hôte). Cette garde ferme ce que le réseau permis laisse ouvert : toute connexion TCP passe par elle, la
// résolution des noms aussi, et l'UDP est fermé. Une réponse lue par node:http ou node:https (Odoo, et axios sous Node) est
// bornée comme le filtre de sortie du Worker borne celle de fetch (REPONSE_MAX, applications/src/sortie.ts).

import dgram from "node:dgram";
import dns from "node:dns";
import dnsPromesses from "node:dns/promises";
import http from "node:http";
import net from "node:net";
import { syncBuiltinESMExports } from "node:module";

const objet = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const refus = () => new Error("sortie refusée");

let permis = new Set();
/** Les seuls hôtes joignables, ceux de la clé de l'application (hotesDeLaCle) ; vide avant la clé. */
export function permettre(hotes) {
  permis = new Set(hotes);
}

/** Les adresses jamais jointes, en IPv4 et en IPv6 : privées, de bouclage, locales au lien, partagées, de documentation, multicast, réservées. */
const INTERDITES = new net.BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]])
  INTERDITES.addSubnet(a, n, "ipv4");
for (const [a, n] of [["::", 128], ["::1", 128], ["::", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 32], ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8]])
  INTERDITES.addSubnet(a, n, "ipv6");

/** Une adresse IP que la garde refuse ; une IPv4 écrite en IPv6 (« ::ffff:127.0.0.1 ») est jugée en IPv4. */
export function adresseRefusee(ip) {
  const v = net.isIP(ip);
  if (v === 4) return INTERDITES.check(ip, "ipv4");
  if (v !== 6) return true;
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (m) return INTERDITES.check(m[1], "ipv4");
  if (/^::ffff:/i.test(ip)) return true;
  return INTERDITES.check(ip, "ipv6");
}

/**
 * La seule résolution de noms : un hôte permis, résolu par le système, et refusé entier si une seule de ses adresses l'est.
 * `resoudre` : la résolution du système, prise avant que fermerResolution ne la remplace.
 */
export function lookupSur(resoudre = dns.lookup) {
  return function lookup(hote, options, rappel) {
    const cb = typeof options === "function" ? options : rappel;
    const o = objet(options) ? options : typeof options === "number" ? { family: options } : {};
    if (typeof hote !== "string" || !permis.has(hote)) return process.nextTick(() => cb(refus()));
    resoudre(hote, { ...o, all: true }, (e, adresses) => {
      if (e) return cb(e);
      const l = Array.isArray(adresses) ? adresses : [];
      if (!l.length || l.some((x) => adresseRefusee(x?.address))) return cb(refus());
      if (o.all) return cb(null, l);
      return cb(null, l[0].address, l[0].family);
    });
  };
}

let gardee = false;
/**
 * Toute connexion TCP du processus (fetch et undici, node:https, tls) passe par Socket.prototype.connect : elle ne s'ouvre que
 * vers un hôte permis, sur le port 443, sans résolution venue de l'appelant ; un nom est résolu par lookupSur, une adresse IP
 * écrite est jugée telle quelle. Un chemin de socket local est refusé. Posée une fois.
 */
export function gardeReseau(resoudre = dns.lookup) {
  if (gardee) return;
  gardee = true;
  const connecter = net.Socket.prototype.connect;
  const lookup = lookupSur(resoudre);
  net.Socket.prototype.connect = function connect(...args) {
    const refuser = () => {
      process.nextTick(() => this.destroy(refus()));
      return this;
    };
    let o = Array.isArray(args[0]) ? (objet(args[0][0]) ? args[0][0] : null) : objet(args[0]) ? args[0] : null;
    if (!o) {
      // La forme (port, hôte, rappel), refaite en options.
      if (!(typeof args[0] === "number" || (typeof args[0] === "string" && /^\d+$/.test(args[0])))) return refuser();
      o = { port: args[0], host: typeof args[1] === "string" ? args[1] : "localhost" };
      const rappel = args.find((f) => typeof f === "function");
      args = rappel ? [o, rappel] : [o];
    }
    const hote = typeof o.host === "string" ? o.host : "localhost";
    if (o.path != null || o.lookup !== undefined || Number(o.port) !== 443 || !permis.has(hote)) return refuser();
    if (net.isIP(hote)) {
      if (adresseRefusee(hote)) return refuser();
    } else o.lookup = lookup;
    return connecter.apply(this, args);
  };
}

/**
 * La résolution des noms, fermée : dns.lookup devient lookupSur (un hôte permis seulement) ; resolve*, reverse, Resolver et
 * dns/promises lèvent ou rejettent. Rend la résolution du système, pour gardeReseau.
 */
export function fermerResolution() {
  const systeme = dns.lookup;
  const sure = lookupSur(systeme);
  const non = () => {
    throw refus();
  };
  for (const k of Object.keys(dns)) if (/^(?:resolve|reverse|lookupService)/.test(k) && typeof dns[k] === "function") dns[k] = non;
  dns.lookup = sure;
  dns.Resolver = class Resolver {
    constructor() {
      throw refus();
    }
  };
  for (const k of Object.keys(dnsPromesses)) if (/^(?:resolve|reverse|lookup)/.test(k) && typeof dnsPromesses[k] === "function") dnsPromesses[k] = async () => non();
  dnsPromesses.Resolver = dns.Resolver;
  if (objet(dns.promises)) {
    for (const k of Object.keys(dns.promises)) if (/^(?:resolve|reverse|lookup)/.test(k) && typeof dns.promises[k] === "function") dns.promises[k] = async () => non();
    dns.promises.Resolver = dns.Resolver;
  }
  syncBuiltinESMExports();
  return systeme;
}

/** L'UDP fermé : ni createSocket, ni la classe Socket. */
export function fermerUdp() {
  dgram.createSocket = () => {
    throw refus();
  };
  dgram.Socket = class Socket {
    constructor() {
      throw refus();
    }
  };
  syncBuiltinESMExports();
}

/** La taille au-delà de laquelle une réponse lue par node:http ou node:https est coupée : REPONSE_MAX du Worker. */
export const REPONSE_MAX = 5_000_000;
const LU = Symbol("lu");
let bornee = false;
/**
 * Toute réponse lue par node:http ou node:https passe par IncomingMessage.push, quel que soit le mode de lecture de l'appelant :
 * au-delà de `max` octets, elle est détruite (« réponse trop grande ») et rien de plus n'est lu. Posée une fois.
 */
export function bornerReponses(max = REPONSE_MAX) {
  if (bornee) return;
  bornee = true;
  const pousser = http.IncomingMessage.prototype.push;
  http.IncomingMessage.prototype.push = function push(morceau, ...reste) {
    if (morceau !== null && morceau !== undefined) {
      this[LU] = (this[LU] ?? 0) + (typeof morceau === "string" ? Buffer.byteLength(morceau) : morceau.byteLength ?? 0);
      if (this[LU] > max) {
        this.destroy(new Error("réponse trop grande"));
        return false;
      }
    }
    return pousser.call(this, morceau, ...reste);
  };
}
