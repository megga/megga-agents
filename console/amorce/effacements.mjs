// Le point d'accroche du registre d'effacements (phase 6 de la base chez Cloudflare, lot 4 ; D6 ; contrat du lot 2,
// docs/base-cloudflare/phase-6-lot-2.md, section 6) : l'amorce le lance après chaque restauration, avant Litestream.
//
//   node amorce/effacements.mjs rejouer <base SQLite>
//
// Le registre en JSON sur l'entrée standard ({cle, entrees : [{e, quand}]}, ce que rend GET /_effacements), jamais sur le
// disque ni dans un argument. Chaque compte de la base dont l'empreinte est au registre est effacé (amorce/compte.mjs, le
// même effacement que la suppression en ligne), en une transaction, avec secure_delete : les pages libérées sont remises à
// zéro. La dernière ligne de sortie est le résumé, {evt, personnes, effacees, lignes} ; un refus sort sur la sortie
// d'erreur, sa raison seule, et rend 1 (2 pour un usage faux). Une lignée jamais écrite n'a pas de base : rien à effacer.

import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fermerLesSessions, rejouerRegistre } from "./compte.mjs";

const ecrire = (flux, objet) => new Promise((ok) => flux.write(`${JSON.stringify(objet)}\n`, () => ok()));

/** La base de la console avec les méthodes qu'attend compte.mjs, sur une connexion node:sqlite. */
export function baseDe(db) {
  return {
    tous: async (sql, ...params) => db.prepare(sql).all(...params),
    ecrire: async (sql, ...params) => ({ changements: Number(db.prepare(sql).run(...params).changes) }),
  };
}

/** Les tables de la base (une base d'un export ancien peut en avoir moins que la console d'aujourd'hui). */
export function tablesDe(db) {
  return new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((l) => String(l.name)));
}

/** `faire` sur la base SQLite `chemin`, en une transaction, avec secure_delete (les pages libérées remises à zéro). */
async function dansLaBase(chemin, faire) {
  const db = new DatabaseSync(chemin, { enableForeignKeyConstraints: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec("PRAGMA secure_delete = ON");
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = await faire(baseDe(db), tablesDe(db));
      db.exec("COMMIT");
      return r;
    } catch (e) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw e;
    }
  } finally {
    db.close();
  }
}

/** Le registre rejoué sur la base SQLite `chemin` ; rend le résumé. */
export async function rejouerSurLaBase(chemin, registre) {
  if (!existsSync(chemin)) return { personnes: 0, effacees: 0, lignes: 0, base: "absente" };
  return dansLaBase(chemin, (b, tables) => rejouerRegistre(b, registre, tables));
}

/**
 * Les sessions, les jetons et les codes en cours fermés sur la base SQLite `chemin` (compte.mjs, fermerLesSessions) : le service
 * « restauration » l'appelle après le rejeu du registre, avant d'écrire la lignée neuve ; jamais un démarrage normal.
 */
export async function fermerLesSessionsDeLaBase(chemin) {
  if (!existsSync(chemin)) return { sessions: 0, jetons: 0, codes: 0 };
  return dansLaBase(chemin, (b, tables) => fermerLesSessions(b, tables));
}

async function lireEntree() {
  let texte = "";
  for await (const morceau of process.stdin) texte += String(morceau);
  const x = JSON.parse(texte.trim() || "{}");
  if (!x || typeof x !== "object" || Array.isArray(x)) throw new Error("registre illisible");
  return x;
}

async function principal(argv) {
  if (argv.length !== 2 || argv[0] !== "rejouer" || !argv[1]) {
    await ecrire(process.stderr, { evt: "effacements_usage", usage: "node effacements.mjs rejouer <base SQLite> (le registre en JSON sur l'entrée standard)" });
    return 2;
  }
  try {
    const resume = await rejouerSurLaBase(argv[1], await lireEntree());
    await ecrire(process.stdout, { evt: "effacements_rejoues", ...resume });
    return 0;
  } catch (e) {
    // La raison seule (le nom d'une erreur, ou notre message, qui ne cite ni un identifiant ni une adresse).
    await ecrire(process.stderr, { evt: "effacements_refus", raison: e instanceof Error && /registre|clé|compte/.test(e.message) ? e.message : String(e?.code ?? e?.name ?? "erreur") });
    return 1;
  }
}

// Lancé par l'amorce (et non importé par un essai) : Node 24, celui de l'image, connaît import.meta.main.
if (import.meta.main) process.exitCode = await principal(process.argv.slice(2));
