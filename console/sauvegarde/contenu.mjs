// Le contenu d'un export de la console (projet d'ADR : docs/base-cloudflare/phase-6-lot-5.md).
//
// Un fichier SQLite pris par VACUUM INTO, porté par des lignes de texte, compressées (gzip) puis chiffrées :
//   {"sauvegarde":1,"effacements":{…}}      la même première ligne que le noyau (le registre d'effacements joint)
//   {"console":1,"contenu":"sqlite","octets":N,"sha256":"…","tables":{"user":4,…}}
//   {"b":"<base64>"}                          le fichier, par blocs de 48 Kio
//   {"fin":{"blocs":K,"octets":N,"sha256":"…"}}
// Des lignes de texte, pour que `python -m noyau.sauvegarde dechiffrer` et `registre` ouvrent l'export tels quels.

import { createHash, randomBytes } from "node:crypto";
import { closeSync, constants, createReadStream, existsSync, fsyncSync, openSync, readdirSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { createGunzip, createGzip } from "node:zlib";
import { ErreurSauvegarde, chiffrer, dechiffrer, lireCleDonnees, lirePublique } from "./chiffrement.mjs";

export const CONTENU = "console-sqlite-1";
const BLOC = 48 * 1024;
// Une ligne de données : un bloc de 48 Kio en base64 en fait 64 Kio ; 1 Mio laisse de la marge et borne la mémoire.
const LIGNE_MAX = 1 << 20;
// La première ligne porte le registre d'effacements joint, qui grandit avec les années (ADR-014 : au-delà de 10 000
// personnes ; environ 95 octets chacune). 32 Mio, la taille d'un corps de la réserve, en tiennent plus de 300 000.
// L'export refuse au-delà, plutôt que d'écrire un export qui ne se restaurerait pas.
export const REGISTRE_MAX = 32 * 1024 * 1024;
const PREFIXE = ".sauvegarde-";
const HEX64 = /^[0-9a-f]{64}$/;
const EN_ROUTE = "export interrompu en route (réseau ou délai)";

/** Le code d'une erreur pour un message : un texte (ENOENT, Z_DATA_ERROR), sinon son nom, jamais un code numérique. */
const codeDe = (e) => (typeof e?.code === "string" ? e.code : (e?.name ?? "erreur"));

/** Un flux coupé en route (le réseau, le délai d'inactivité) : ce n'est pas un contenu illisible, et cela se réessaie. */
const enRoute = (e) =>
  e?.name === "AbortError" || e?.name === "TimeoutError" || e?.message === "terminated" ||
  /^(ECONNRESET|ECONNREFUSED|ECONNABORTED|EPIPE|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR)/.test(String(e?.cause?.code ?? e?.code ?? ""));

/**
 * Détruit des flux et attend leur fermeture (2 s au plus) : après un échec, rien ne reste ouvert sur la copie claire
 * quand on l'efface (un fichier effacé mais ouvert garde sa place sur le disque, et reste lisible).
 */
async function fermer(...flux) {
  const fermes = flux.filter(Boolean).map((f) => new Promise((ok) => {
    if (f.closed) return ok();
    f.once("close", ok);
    f.destroy();
  }));
  await Promise.race([Promise.all(fermes), new Promise((ok) => setTimeout(ok, 2000).unref())]);
}

/** Un fichier neuf, à nous seuls (0600), dans `dossier` : jamais un fichier qui existait. */
export function fichierPrive(dossier, suffixe) {
  const chemin = join(dossier, `${PREFIXE}${randomBytes(6).toString("hex")}${suffixe}`);
  closeSync(openSync(chemin, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600));
  return chemin;
}

/** Efface ce qu'un export ou une restauration interrompus ont laissé dans `dossier` ; rend leur nombre. À l'amorce. */
export function effacerRestes(dossier) {
  let n = 0;
  for (const nom of readdirSync(dossier)) {
    if (!nom.startsWith(PREFIXE)) continue;
    rmSync(join(dossier, nom), { force: true });
    n += 1;
  }
  return n;
}

const guillemets = (nom) => `"${String(nom).replaceAll('"', '""')}"`;

/** Les tables d'une base (hors celles de SQLite) et leur nombre de lignes, triées par nom. */
function compter(db) {
  const tables = {};
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all())
    tables[name] = Number(db.prepare(`SELECT count(*) AS n FROM ${guillemets(name)}`).get().n);
  return tables;
}

/** Une base SQLite jugée : entière (integrity_check), ses clés étrangères tenues ; rend ses tables et leurs comptes. */
export function verifierBase(chemin, { tablesAttendues = [] } = {}) {
  let db;
  try {
    db = new DatabaseSync(chemin, { readOnly: true });
    const controle = db.prepare("PRAGMA integrity_check").all();
    if (controle.length !== 1 || controle[0].integrity_check !== "ok") throw new ErreurSauvegarde("base abîmée (integrity_check)");
    if (db.prepare("PRAGMA foreign_key_check").all().length) throw new ErreurSauvegarde("base incohérente (clés étrangères)");
    const tables = compter(db);
    if (!Object.keys(tables).length) throw new ErreurSauvegarde("base sans aucune table");
    const absentes = tablesAttendues.filter((t) => !(t in tables));
    if (absentes.length) throw new ErreurSauvegarde(`tables attendues absentes : ${absentes.join(", ").slice(0, 200)}`);
    return tables;
  } catch (e) {
    if (e instanceof ErreurSauvegarde) throw e;
    throw new ErreurSauvegarde("base illisible");
  } finally {
    if (db?.isOpen) db.close();
  }
}

async function empreinteFichier(chemin) {
  const h = createHash("sha256");
  let octets = 0;
  for await (const bloc of createReadStream(chemin)) {
    h.update(bloc);
    octets += bloc.length;
  }
  return { octets, sha256: h.digest("hex") };
}

async function* lignesDuContenu(copie, tete, { tables, octets, sha256 }) {
  yield tete;
  yield `${JSON.stringify({ console: 1, contenu: "sqlite", octets, sha256, tables })}\n`;
  let blocs = 0;
  for await (const bloc of createReadStream(copie, { highWaterMark: BLOC })) {
    yield `${JSON.stringify({ b: bloc.toString("base64") })}\n`;
    blocs += 1;
  }
  yield `${JSON.stringify({ fin: { blocs, octets, sha256 } })}\n`;
}

/**
 * Écrit tout `bloc` à la position courante de `fd`. Une écriture peut en prendre moins que demandé sans erreur (un disque
 * qui se remplit à la dernière) : on reprend jusqu'au bout, comme le noyau, sinon un export tronqué passerait pour entier.
 * `ecrire` : writeSync, remplacé dans les essais seulement.
 */
export function ecrireEntier(fd, bloc, ecrire = writeSync) {
  for (let fait = 0; fait < bloc.length; ) {
    const n = ecrire(fd, bloc, fait, bloc.length - fait);
    if (!(n > 0)) throw new ErreurSauvegarde("écriture refusée par le disque");
    fait += n;
  }
}

/** Écrit un flux d'octets dans un fichier déjà créé (0600), bloc après bloc, et le pose sur le disque. */
async function ecrireTout(flux, chemin) {
  const fd = openSync(chemin, "r+");
  let octets = 0;
  try {
    for await (const bloc of flux) {
      ecrireEntier(fd, bloc);
      octets += bloc.length;
    }
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  return octets;
}

/**
 * Un export chiffré de la base de la console, écrit dans un fichier privé à côté d'elle.
 * `base` : le chemin de la base ; `publique` : la clé publique des sauvegardes, en base64 (sans elle, aucun export) ;
 * `effacements` : le registre joint, tel que l'objet le donne ; `tablesExigees` : sans elles, la base n'est pas celle
 * de la console (une base vide, sans table, ne devient jamais une sauvegarde). Une console neuve a déjà ses tables : son
 * export, vide de comptes, passe ; ce qui empêche une console de démarrer vide sur une lignée déjà écrite, c'est l'amorce.
 * Rend { fichier, octets, lignes, tables } ; l'appelant envoie le fichier puis l'efface.
 */
export async function exporterBase({ base, publique, effacements = {}, tablesExigees = [], dossier = dirname(base), cree = new Date() }) {
  const clePublique = lirePublique(publique);
  // La première ligne, bornée comme la restauration la lit : jamais un export qui ne se restaurerait pas.
  const tete = `${JSON.stringify({ sauvegarde: 1, effacements: effacements ?? {} })}\n`;
  if (Buffer.byteLength(tete) - 1 > REGISTRE_MAX) throw new ErreurSauvegarde("registre d'effacements trop grand pour un export");
  // Une base absente est une erreur, jamais une base vide (node:sqlite la créerait).
  if (!existsSync(base) || !statSync(base).isFile()) throw new ErreurSauvegarde("base absente");
  const copie = fichierPrive(dossier, ".sqlite");
  let chiffre = null;
  let source = null;
  let gzip = null;
  try {
    // VACUUM INTO : une copie cohérente, prise dans une transaction de lecture, WAL compris, sans gêner l'écrivain.
    let db;
    try {
      db = new DatabaseSync(base, { readOnly: true });
      db.exec("PRAGMA busy_timeout = 5000");
      db.prepare("VACUUM INTO ?").run(copie);
    } catch {
      throw new ErreurSauvegarde("copie de la base refusée");
    } finally {
      if (db?.isOpen) db.close();
    }
    const tables = verifierBase(copie, { tablesAttendues: tablesExigees });
    const { octets, sha256 } = await empreinteFichier(copie);
    chiffre = fichierPrive(dossier, ".chiffree");
    // Une erreur de lecture de la copie arrête la compression et remonte par le chiffrement qui la lit : jamais une
    // erreur sans écouteur, qui arrêterait le processus de la console.
    source = Readable.from(lignesDuContenu(copie, tete, { tables, octets, sha256 }));
    gzip = createGzip();
    source.on("error", (e) => gzip.destroy(e));
    gzip.on("error", () => {});
    source.pipe(gzip);
    const meta = { cree: `${cree.toISOString().slice(0, 19)}+00:00`, contenu: CONTENU };
    const taille = await ecrireTout(chiffrer(gzip, clePublique, meta), chiffre);
    return { fichier: chiffre, octets: taille, lignes: Object.values(tables).reduce((a, n) => a + n, 0), tables };
  } catch (e) {
    if (chiffre) rmSync(chiffre, { force: true });
    throw e instanceof ErreurSauvegarde ? e : new ErreurSauvegarde(`export en échec (${codeDe(e)})`);
  } finally {
    // La copie claire ne vit que le temps de la chiffrer : les flux fermés d'abord, pour que rien ne la garde ouverte.
    await fermer(source, gzip);
    rmSync(copie, { force: true });
  }
}

/**
 * Les lignes de texte d'un flux d'octets, sans leur saut ; une ligne trop longue est refusée. `premiere` : la borne de
 * la première ligne (le registre d'effacements, REGISTRE_MAX), les autres ont LIGNE_MAX. Les morceaux d'une ligne sont
 * gardés à part et joints une fois : une longue ligne ne se recopie pas à chaque morceau reçu.
 */
async function* lignesDe(octets, { premiere = LIGNE_MAX } = {}) {
  let morceaux = [];
  let taille = 0;
  let vues = 0;
  const borne = () => (vues ? LIGNE_MAX : premiere);
  for await (const recu of octets) {
    const bloc = Buffer.isBuffer(recu) ? recu : Buffer.from(recu);
    let debut = 0;
    for (let i = bloc.indexOf(10); i >= 0; i = bloc.indexOf(10, debut)) {
      if (taille + i - debut > borne()) throw new ErreurSauvegarde("contenu de sauvegarde illisible");
      morceaux.push(bloc.subarray(debut, i));
      yield Buffer.concat(morceaux).toString("utf8");
      vues += 1;
      morceaux = [];
      taille = 0;
      debut = i + 1;
    }
    if (debut < bloc.length) {
      morceaux.push(bloc.subarray(debut));
      taille += bloc.length - debut;
    }
    if (taille > borne()) throw new ErreurSauvegarde("contenu de sauvegarde illisible");
  }
  if (taille) yield Buffer.concat(morceaux).toString("utf8");
}

function ligneJson(texte) {
  try {
    const v = JSON.parse(texte);
    if (v !== null && typeof v === "object") return v;
  } catch {
    // jugé ci-dessous
  }
  throw new ErreurSauvegarde("contenu de sauvegarde illisible");
}

/**
 * Les lignes d'un contenu (après la première) écrites en base SQLite à `destination`, qui ne doit pas exister.
 * La base n'apparaît à sa place qu'entière et vérifiée : la somme et la taille annoncées, integrity_check, les clés
 * étrangères, les tables et les comptes de l'export, les tables attendues. Sinon rien n'est laissé.
 */
async function poserBase(lignes, destination, { tablesAttendues = [] } = {}) {
  for (const f of [destination, `${destination}-wal`, `${destination}-shm`, `${destination}-journal`])
    if (existsSync(f)) throw new ErreurSauvegarde("la destination existe : une restauration ne s'écrit que dans une base absente");
  const dossier = dirname(destination);
  const provisoire = fichierPrive(dossier, ".restauration");
  try {
    const it = lignes[Symbol.asyncIterator]();
    const suivante = async () => {
      const { value, done } = await it.next();
      return done ? null : value;
    };
    const texte = await suivante();
    const entete = texte === null ? null : ligneJson(texte);
    if (entete?.console !== 1 || entete.contenu !== "sqlite" || !Number.isSafeInteger(entete.octets) || !HEX64.test(entete.sha256 ?? "") || typeof entete.tables !== "object" || entete.tables === null)
      throw new ErreurSauvegarde("ce n'est pas un export de la console");
    const fd = openSync(provisoire, "r+");
    const h = createHash("sha256");
    let octets = 0;
    let blocs = 0;
    let fin = null;
    try {
      for (let t = await suivante(); t !== null; t = await suivante()) {
        if (fin) throw new ErreurSauvegarde("export suivi d'autre chose");
        const ligne = ligneJson(t);
        if (ligne.fin) {
          fin = ligne.fin;
          continue;
        }
        if (typeof ligne.b !== "string") throw new ErreurSauvegarde("contenu de sauvegarde illisible");
        const bloc = Buffer.from(ligne.b, "base64");
        octets += bloc.length;
        blocs += 1;
        if (octets > entete.octets) throw new ErreurSauvegarde("export plus long qu'annoncé");
        h.update(bloc);
        ecrireEntier(fd, bloc);
      }
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    const somme = h.digest("hex");
    if (!fin) throw new ErreurSauvegarde("export sans ligne de fin");
    if (fin.octets !== octets || fin.blocs !== blocs || fin.sha256 !== somme || entete.octets !== octets || entete.sha256 !== somme)
      throw new ErreurSauvegarde("export aux comptes faux");
    const tables = verifierBase(provisoire, { tablesAttendues });
    const attendu = entete.tables;
    const noms = new Set([...Object.keys(tables), ...Object.keys(attendu)]);
    for (const nom of noms) if (tables[nom] !== attendu[nom]) throw new ErreurSauvegarde(`la base restaurée n'a pas les lignes de l'export (${String(nom).slice(0, 60)})`);
    // Le mode WAL, comme une base du noyau après son import, et rien dans le WAL : Litestream part d'un fichier seul.
    const db = new DatabaseSync(provisoire);
    try {
      db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_checkpoint(TRUNCATE);");
    } finally {
      db.close();
    }
    for (const reste of [`${provisoire}-wal`, `${provisoire}-shm`]) rmSync(reste, { force: true });
    const pose = openSync(provisoire, "r");
    try {
      fsyncSync(pose);
    } finally {
      closeSync(pose);
    }
    renameSync(provisoire, destination);
    const d = openSync(dossier, "r");
    try {
      fsyncSync(d);
    } catch {
      // Un dossier ne se synchronise pas partout : le renommage est fait.
    } finally {
      closeSync(d);
    }
    return { octets, tables, lignes: Object.values(tables).reduce((a, n) => a + n, 0) };
  } catch (e) {
    for (const f of [provisoire, `${provisoire}-wal`, `${provisoire}-shm`]) rmSync(f, { force: true });
    if (e instanceof ErreurSauvegarde) throw e;
    throw new ErreurSauvegarde(enRoute(e) ? EN_ROUTE : `restauration en échec (${codeDe(e)})`);
  }
}

/**
 * La restauration depuis un export : `source` (un flux d'octets chiffrés, par exemple le corps d'une réponse de
 * l'entrée des exports) déchiffré au fil avec sa clé de données (hexadécimal), décompressé et écrit en base SQLite à
 * `destination`. Rien de clair n'est écrit à part la base. Rend { octets, lignes, tables, effacements } : le registre
 * joint à l'export, que le service « restauration » rejoue ensuite, avant Litestream (celui de l'objet d'abord ; celui-ci
 * quand l'objet est perdu).
 */
export async function restaurerExport({ source, cleDonnees, destination, tablesAttendues = [] }) {
  const donnees = lireCleDonnees(cleDonnees);
  const gunzip = createGunzip();
  const clair = Readable.from(dechiffrer(source, donnees));
  // Une erreur du déchiffrement (un morceau refusé) doit arrêter la décompression, et garder son message.
  clair.on("error", (e) => gunzip.destroy(e));
  clair.pipe(gunzip);
  try {
    const lignes = lignesDe(gunzip, { premiere: REGISTRE_MAX });
    const premiere = await lignes.next();
    const tete = premiere.done ? null : ligneJson(premiere.value);
    if (tete?.sauvegarde !== 1) throw new ErreurSauvegarde("contenu de sauvegarde inconnu");
    const resume = await poserBase(lignes, destination, { tablesAttendues });
    return { ...resume, effacements: tete.effacements ?? {} };
  } catch (e) {
    if (e instanceof ErreurSauvegarde) throw e;
    // Le flux coupé en route se réessaie ; une erreur de zlib : le contenu déchiffré n'est pas ce qu'on attend.
    throw new ErreurSauvegarde(enRoute(e) ? EN_ROUTE : "contenu de sauvegarde illisible");
  } finally {
    donnees.fill(0);
    clair.destroy();
    gunzip.destroy();
  }
}

/**
 * Sur le poste qui garde la clé privée : la base SQLite depuis l'export en clair qu'écrit
 * `python -m noyau.sauvegarde dechiffrer` (le contenu sans sa première ligne).
 */
export async function reconstruire(clair, destination, options = {}) {
  return poserBase(lignesDe(createReadStream(clair)), destination, options);
}
