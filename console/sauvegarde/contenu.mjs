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
const LIGNE_MAX = 1 << 20;
const PREFIXE = ".sauvegarde-";
const HEX64 = /^[0-9a-f]{64}$/;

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

async function* lignesDuContenu(copie, { effacements, tables, octets, sha256 }) {
  yield `${JSON.stringify({ sauvegarde: 1, effacements: effacements ?? {} })}\n`;
  yield `${JSON.stringify({ console: 1, contenu: "sqlite", octets, sha256, tables })}\n`;
  let blocs = 0;
  for await (const bloc of createReadStream(copie, { highWaterMark: BLOC })) {
    yield `${JSON.stringify({ b: bloc.toString("base64") })}\n`;
    blocs += 1;
  }
  yield `${JSON.stringify({ fin: { blocs, octets, sha256 } })}\n`;
}

/** Écrit un flux d'octets dans un fichier déjà créé (0600), bloc après bloc, et le pose sur le disque. */
async function ecrireTout(flux, chemin) {
  const fd = openSync(chemin, "r+");
  let octets = 0;
  try {
    for await (const bloc of flux) {
      writeSync(fd, bloc);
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
 * de la console (une base vide ou neuve ne devient jamais une sauvegarde).
 * Rend { fichier, octets, lignes, tables } ; l'appelant envoie le fichier puis l'efface.
 */
export async function exporterBase({ base, publique, effacements = {}, tablesExigees = [], dossier = dirname(base), cree = new Date() }) {
  const clePublique = lirePublique(publique);
  // Une base absente est une erreur, jamais une base vide (node:sqlite la créerait).
  if (!existsSync(base) || !statSync(base).isFile()) throw new ErreurSauvegarde("base absente");
  const copie = fichierPrive(dossier, ".sqlite");
  let chiffre = null;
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
    const gzip = Readable.from(lignesDuContenu(copie, { effacements, tables, octets, sha256 })).pipe(createGzip());
    const meta = { cree: `${cree.toISOString().slice(0, 19)}+00:00`, contenu: CONTENU };
    const taille = await ecrireTout(chiffrer(gzip, clePublique, meta), chiffre);
    return { fichier: chiffre, octets: taille, lignes: Object.values(tables).reduce((a, n) => a + n, 0), tables };
  } catch (e) {
    if (chiffre) rmSync(chiffre, { force: true });
    throw e instanceof ErreurSauvegarde ? e : new ErreurSauvegarde(`export en échec (${e?.code ?? e?.name ?? "erreur"})`);
  } finally {
    // La copie claire ne vit que le temps de la chiffrer.
    rmSync(copie, { force: true });
  }
}

/** Les lignes de texte d'un flux d'octets, sans leur saut ; une ligne trop longue est refusée. */
async function* lignesDe(octets) {
  let reste = Buffer.alloc(0);
  for await (const bloc of octets) {
    reste = reste.length ? Buffer.concat([reste, bloc]) : bloc;
    for (let i = reste.indexOf(10); i >= 0; i = reste.indexOf(10)) {
      yield reste.subarray(0, i).toString("utf8");
      reste = reste.subarray(i + 1);
    }
    if (reste.length > LIGNE_MAX) throw new ErreurSauvegarde("contenu de sauvegarde illisible");
  }
  if (reste.length) yield reste.toString("utf8");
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
        writeSync(fd, bloc);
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
    throw e instanceof ErreurSauvegarde ? e : new ErreurSauvegarde(`restauration en échec (${e?.code ?? e?.name ?? "erreur"})`);
  }
}

/**
 * La restauration depuis un export : `source` (un flux d'octets chiffrés, par exemple le corps d'une réponse de
 * l'entrée des exports) déchiffré au fil avec sa clé de données (hexadécimal), décompressé et écrit en base SQLite à
 * `destination`. Rien de clair n'est écrit à part la base. Rend { octets, lignes, tables, effacements } : le registre
 * joint à l'export, que l'amorce rejoue (celui de l'objet d'abord ; celui-ci quand l'objet est perdu).
 */
export async function restaurerExport({ source, cleDonnees, destination, tablesAttendues = [] }) {
  const donnees = lireCleDonnees(cleDonnees);
  const gunzip = createGunzip();
  const clair = Readable.from(dechiffrer(source, donnees));
  // Une erreur du déchiffrement (un morceau refusé) doit arrêter la décompression, et garder son message.
  clair.on("error", (e) => gunzip.destroy(e));
  clair.pipe(gunzip);
  try {
    const lignes = lignesDe(gunzip);
    const premiere = await lignes.next();
    const tete = premiere.done ? null : ligneJson(premiere.value);
    if (tete?.sauvegarde !== 1) throw new ErreurSauvegarde("contenu de sauvegarde inconnu");
    const resume = await poserBase(lignes, destination, { tablesAttendues });
    return { ...resume, effacements: tete.effacements ?? {} };
  } catch (e) {
    if (e instanceof ErreurSauvegarde) throw e;
    // Une erreur de zlib : le contenu déchiffré n'est pas ce qu'on attend.
    throw new ErreurSauvegarde("contenu de sauvegarde illisible");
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
