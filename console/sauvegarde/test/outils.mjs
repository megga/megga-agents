// Les outils des essais : des clés tirées dans l'essai, une base fabriquée, et la vraie entrée des exports de la porte
// (porte/src/exports.js) servie en HTTP sur un R2 simulé (porte/test/outils/r2.js).

import { createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { servirExports } from "../../../porte/src/exports.js";
import { EtatRecopie } from "../../../porte/src/recopie.js";
import { R2Simule } from "../../../porte/test/outils/r2.js";
import { identifiant } from "../chiffrement.mjs";

export const TABLES_CONSOLE = ["user", "session", "account", "verification", "admin_journal", "compte_photo"];
export const TEMOIN = "julien@exemple.test";

/** Un dossier d'essai, effacé à la fin. */
export function dossier(t) {
  const d = mkdtempSync(join(tmpdir(), "megga-sauvegarde-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}

export const restes = (d) => readdirSync(d).filter((n) => n.startsWith(".sauvegarde-"));

/** Une paire de clés d'essai : jamais une vraie clé. */
export function paire() {
  const { privateKey } = generateKeyPairSync("x25519");
  const jwk = privateKey.export({ format: "jwk" });
  const publique = Buffer.from(jwk.x, "base64url");
  return { privee: Buffer.from(jwk.d, "base64url"), publique, publiqueB64: publique.toString("base64") };
}

/**
 * La clé de données d'un export, par la clé privée : ce que fait `python -m noyau.sauvegarde cle-donnees` sur le poste
 * qui garde la clé. Dans les essais seulement : la bibliothèque ne sait pas ouvrir une enveloppe.
 */
export function ouvrirEnveloppe(entete, privee) {
  // Une clé privée X25519 brute, dans son enveloppe PKCS#8 (RFC 8410).
  const clePrivee = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b656e04220420", "hex"), privee]), format: "der", type: "pkcs8" });
  const publique = Buffer.from(createPublicKey(clePrivee).export({ format: "jwk" }).x, "base64url");
  if (entete.cle !== identifiant(publique)) throw new Error("export chiffré pour une autre clé");
  const eph = Buffer.from(entete.ephemere, "base64");
  const enveloppe = Buffer.from(entete.enveloppe, "base64");
  const partage = diffieHellman({ privateKey: clePrivee, publicKey: createPublicKey({ key: { kty: "OKP", crv: "X25519", x: eph.toString("base64url") }, format: "jwk" }) });
  const kek = Buffer.from(hkdfSync("sha256", partage, Buffer.concat([eph, publique]), Buffer.from("megga sauvegarde 1 enveloppe"), 32));
  const d = createDecipheriv("aes-256-gcm", kek, enveloppe.subarray(0, 12));
  d.setAAD(Buffer.from("megga sauvegarde 1 cle de donnees"));
  d.setAuthTag(enveloppe.subarray(enveloppe.length - 16));
  return Buffer.concat([d.update(enveloppe.subarray(12, enveloppe.length - 16)), d.final()]);
}

export async function* enMorceaux(octets, pas = 300_000) {
  for (let i = 0; i < octets.length; i += pas) yield octets.subarray(i, i + pas);
}

export async function tout(flux) {
  const blocs = [];
  for await (const b of flux) blocs.push(b);
  return Buffer.concat(blocs);
}

/**
 * Une base fabriquée, à l'image de celle de la console : des tables de Better Auth, une clé auto-incrémentée, une clé
 * étrangère, un index, une photo en base64, des octets. Elle reste ouverte en WAL, sans point de contrôle : ce qui
 * vient d'être écrit est encore dans le WAL. `poids` : des octets au hasard en plus, pour grossir l'export.
 */
export function fabriquerBase(chemin, { poids = 0 } = {}) {
  const db = new DatabaseSync(chemin);
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA wal_autocheckpoint = 0;
    CREATE TABLE "user" (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, "emailVerified" INTEGER NOT NULL, "createdAt" TEXT NOT NULL);
    CREATE TABLE session (id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, "userId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE, "expiresAt" TEXT NOT NULL);
    CREATE INDEX session_user ON session("userId");
    CREATE TABLE account (id TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "user"(id), password TEXT);
    CREATE TABLE verification (id TEXT PRIMARY KEY, identifier TEXT NOT NULL, value TEXT NOT NULL);
    CREATE TABLE admin_journal (id INTEGER PRIMARY KEY AUTOINCREMENT, quoi TEXT NOT NULL, poids REAL, quand TEXT NOT NULL);
    CREATE TABLE compte_photo (compte TEXT PRIMARY KEY REFERENCES "user"(id), donnees TEXT NOT NULL, octets BLOB);
  `);
  const u = db.prepare('INSERT INTO "user" VALUES (?, ?, ?, ?, ?)');
  for (let i = 0; i < 4; i++) u.run(`u${i}`, i === 0 ? "Julien Élève d'été 日本" : `Compte ${i}`, i === 0 ? TEMOIN : `c${i}@exemple.test`, i % 2, "2026-11-30T17:00:00.000Z");
  for (let i = 0; i < 3; i++) db.prepare("INSERT INTO session VALUES (?, ?, ?, ?)").run(`s${i}`, randomBytes(24).toString("hex"), `u${i}`, "2026-12-30T17:00:00.000Z");
  db.prepare("INSERT INTO account VALUES (?, ?, ?)").run("a0", "u0", "hachage-de-mot-de-passe-d-essai");
  for (let i = 0; i < 9; i++) db.prepare("INSERT INTO admin_journal (quoi, poids, quand) VALUES (?, ?, ?)").run(`geste ${i}`, i / 4, "2026-11-30T17:00:00.000Z");
  // Deux lignes retirées : la prochaine clé (sqlite_sequence) doit survivre à la restauration.
  db.exec("DELETE FROM admin_journal WHERE id > 7");
  db.prepare("INSERT INTO compte_photo VALUES (?, ?, ?)").run("u0", randomBytes(60_000).toString("base64"), randomBytes(1000));
  if (poids) {
    db.exec("CREATE TABLE lest (id INTEGER PRIMARY KEY, o BLOB NOT NULL)");
    for (let reste = poids; reste > 0; reste -= 1 << 20) db.prepare("INSERT INTO lest (o) VALUES (?)").run(randomBytes(Math.min(reste, 1 << 20)));
  }
  return db;
}

/** Tout ce qu'une base contient, pour comparer deux bases : le schéma, chaque ligne, les prochaines clés. */
export function image(chemin) {
  const db = new DatabaseSync(chemin, { readOnly: true });
  try {
    const schema = db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name").all().map((l) => ({ ...l }));
    const tables = {};
    for (const { name } of schema.filter((l) => l.type === "table")) {
      const h = createHash("sha256");
      let n = 0;
      for (const ligne of db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).iterate()) {
        h.update(JSON.stringify(Object.entries(ligne).map(([k, v]) => [k, typeof v, v instanceof Uint8Array ? Buffer.from(v).toString("hex") : typeof v === "bigint" ? String(v) : v])));
        n += 1;
      }
      tables[name] = { n, sha256: h.digest("hex") };
    }
    return { schema, tables };
  } finally {
    db.close();
  }
}

/**
 * La vraie entrée des exports de la porte, en HTTP. Le service « normal » écrit ; `service("restauration")` passe au
 * service qui seul peut relire, sur le même seau et le même dossier, comme une restauration ouverte par l'objet.
 */
export async function entree(t) {
  const r2 = new R2Simule();
  const requetes = [];
  async function cellule(service) {
    const stockage = new Map();
    const etat = new EtatRecopie(
      { get: async (k) => structuredClone(stockage.get(k)), put: async (k, v) => void stockage.set(k, structuredClone(v)) },
      { attendre: async () => {}, alerter: async () => {} },
    );
    await etat.incarnation(undefined);
    if (service === "restauration") await etat.ouvrirRestauration({ export: "quotidien/20261130T020000Z-0123456789abcdef.export", cle_donnees: "ab".repeat(32) });
    await etat.nouveauBail(service);
    const props = await etat.props({ famille: "console", identifiant: "console", juridiction: "eu", objet: "a".repeat(64) });
    return { etat, props, objet: { reserveBail: (a) => etat.bail(a), reserveDebut: (a) => etat.debut(a), reserveFin: (a) => etat.fin(a) } };
  }
  const normal = await cellule("normal");
  const restauration = await cellule("restauration");
  restauration.props.dossier = normal.props.dossier;
  let courant = normal;
  const serveur = createServer(async (req, res) => {
    try {
      const avecCorps = !["GET", "HEAD"].includes(req.method);
      requetes.push({ methode: req.method, chemin: req.url, sha256: req.headers["x-megga-sha256"] ?? null, longueur: req.headers["content-length"] ?? null });
      const requete = new Request(`http://exports.megga.internal${req.url}`, { method: req.method, headers: req.headers, body: avecCorps ? Readable.toWeb(req) : undefined, duplex: "half" });
      const r = await servirExports(requete, { props: courant.props, r2, objet: courant.objet });
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch {
      res.writeHead(500).end();
    }
  });
  await new Promise((ok) => serveur.listen(0, "127.0.0.1", ok));
  t.after(() => new Promise((ok) => (serveur.closeAllConnections(), serveur.close(ok))));
  return {
    url: `http://127.0.0.1:${serveur.address().port}`,
    r2,
    requetes,
    dossier: normal.props.dossier,
    normal,
    service: (nom) => void (courant = nom === "restauration" ? restauration : normal),
    /** Les octets d'un export, lus dans le seau simulé (ce que R2 garde). */
    objet: (cle) => Buffer.from(r2.objets.get(`${cle.split("/")[0]}/${normal.props.dossier}/${cle.split("/")[1]}`).donnees),
  };
}

/** Une entrée programmable, pour les pannes : `repondre(req, corps)` rend [statut, json, entêtes]. */
export async function fausseEntree(t, repondre) {
  const requetes = [];
  const serveur = createServer(async (req, res) => {
    const corps = await tout(req);
    requetes.push({ methode: req.method, chemin: req.url, octets: corps.length });
    const [statut, json = {}, entetes = {}] = repondre(req, corps, requetes.length);
    res.writeHead(statut, { "content-type": "application/json", ...entetes });
    res.end(statut === 204 ? undefined : JSON.stringify(json));
  });
  await new Promise((ok) => serveur.listen(0, "127.0.0.1", ok));
  t.after(() => new Promise((ok) => (serveur.closeAllConnections(), serveur.close(ok))));
  return { url: `http://127.0.0.1:${serveur.address().port}`, requetes };
}
