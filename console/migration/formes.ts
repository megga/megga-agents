// Les formes d'une valeur sur chaque moteur, et la forme commune des empreintes (phase 6, lot 6).
//
// La forme de référence est celle que Better Auth et la console écrivent sous SQLite : un texte tel quel, un entier, une date
// en texte de toISOString(), un booléen en 0 ou 1 (liste.ts, Genre). La copie convertit Postgres vers cette forme
// (versSqlite), le retour arrière la ramène vers Postgres (versPostgres) ; les empreintes et les lignes tirées au hasard
// comparent les deux côtés sous cette forme, Postgres converti, SQLite tel qu'il est lu.

import { Refus } from "./refus";
import type { Genre, Table } from "./liste";

/** Une valeur telle que SQLite la rend (les entiers lus en bigint sont ramenés en nombre : lueSqlite). */
export type ValeurSqlite = string | number | null | Uint8Array;
export type LigneSqlite = Record<string, ValeurSqlite>;

// Un horodatage de Postgres lu en texte, la session en UTC et au format ISO (postgres.ts) : « 2026-11-30 10:00:00.123456+00 ».
const DATE_POSTGRES = /^(\d{4,})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?\+00$/;
// Le texte de toISOString() : quatre chiffres d'année, ou six signés hors de 0 à 9999.
const ISO = /^(?:\d{4}|[+-]\d{6})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * Un horodatage lu sous Postgres : le texte de toISOString() à la milliseconde, et s'il a perdu des microsecondes (une
 * valeur posée par le défaut CURRENT_TIMESTAMP de Better Auth ; Better Auth lui-même la relit à la milliseconde, par pg).
 * Null s'il ne se lit pas (infinity, une date avant notre ère, une année hors de Date).
 */
export function dateDePostgres(brut: string): { iso: string; tronquee: boolean } | null {
  const m = DATE_POSTGRES.exec(brut);
  if (!m) return null;
  const [, a, mo, j, h, mi, s, f = ""] = m;
  const d = new Date(0);
  d.setUTCFullYear(Number(a), Number(mo) - 1, Number(j));
  d.setUTCHours(Number(h), Number(mi), Number(s), Number(f.padEnd(3, "0").slice(0, 3)));
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() !== Number(a) || d.getUTCMonth() !== Number(mo) - 1 || d.getUTCDate() !== Number(j)) return null;
  return { iso: d.toISOString(), tronquee: /[1-9]/.test(f.slice(3)) };
}

/** Le texte exact de toISOString() : la seule forme d'une date que Better Auth relit et compare correctement sous SQLite. */
export function isoCanonique(v: unknown): v is string {
  if (typeof v !== "string" || !ISO.test(v)) return false;
  const d = new Date(v);
  return !Number.isNaN(d.getTime()) && d.toISOString() === v;
}

/**
 * Un texte sous la forme que les deux moteurs gardent : sans caractère NUL, que Postgres refuse et que SQLite accepte (la
 * règle du noyau, stockage.assainir ; un substitut Unicode seul n'arrive jamais ici : pg et node:sqlite écrivent de
 * l'UTF-8 valide). Le compromis, celui du noyau : deux textes qui ne diffèrent que par des NUL ont la même empreinte.
 */
export function assainir(v: string): string {
  return v.includes("\u0000") ? v.replaceAll("\u0000", "") : v;
}

const INT4 = 2 ** 31;

/** Une valeur lue sous Postgres (postgres.ts : dates et bigint en texte brut), sous la forme qu'elle prend sous SQLite. */
export function versSqlite(genre: Genre, v: unknown, ou: string, tronquees?: { n: number }): ValeurSqlite {
  if (v === null || v === undefined) return null;
  switch (genre) {
    case "texte":
      if (typeof v === "string") return v;
      break;
    case "entier":
      if (typeof v === "number" && Number.isSafeInteger(v)) return v;
      break;
    case "identite": {
      const n = typeof v === "string" && /^-?\d{1,16}$/.test(v) ? Number(v) : NaN;
      if (Number.isSafeInteger(n)) return n;
      break;
    }
    case "date":
      if (typeof v === "string") {
        const d = dateDePostgres(v);
        if (d) {
          if (d.tronquee && tronquees) tronquees.n++;
          return d.iso;
        }
      }
      break;
    case "booleen":
      if (typeof v === "boolean") return v ? 1 : 0;
      break;
  }
  throw new Refus(`valeur illisible sous Postgres : ${ou} (${genre})`);
}

/** Une valeur lue par node:sqlite, les entiers en bigint (setReadBigInts) : ramenés en nombre, jamais arrondis. */
export function lueSqlite(v: unknown, ou: string): ValeurSqlite {
  if (typeof v === "bigint") {
    const n = Number(v);
    if (!Number.isSafeInteger(n)) throw new Refus(`entier hors des bornes sous SQLite : ${ou}`);
    return n;
  }
  if (v === null || typeof v === "string" || typeof v === "number" || v instanceof Uint8Array) return v;
  throw new Refus(`valeur illisible sous SQLite : ${ou}`);
}

/**
 * Une valeur de SQLite, pour Postgres (le retour arrière) : seulement la forme qu'écrivent Better Auth et la console. Une
 * date d'une autre forme, un booléen qui n'est ni 0 ni 1, un entier hors de `integer` : refusés, nommés, jamais devinés.
 * Un texte est assaini (assainir) et compté.
 */
export function versPostgres(genre: Genre, v: ValeurSqlite, ou: string, assainies?: { n: number }): string | number | boolean | null {
  if (v === null) return null;
  switch (genre) {
    case "texte":
      if (typeof v === "string") {
        const a = assainir(v);
        if (a !== v && assainies) assainies.n++;
        return a;
      }
      break;
    case "entier":
      if (typeof v === "number" && Number.isSafeInteger(v) && v >= -INT4 && v < INT4) return v;
      break;
    case "identite":
      if (typeof v === "number" && Number.isSafeInteger(v)) return v;
      break;
    case "date":
      if (isoCanonique(v)) return v;
      break;
    case "booleen":
      if (v === 0 || v === 1) return v === 1;
      break;
  }
  throw new Refus(`valeur non conforme sous SQLite : ${ou} (${genre})`);
}

/**
 * La forme commune d'une valeur non NULL pour l'empreinte, d'après sa forme sous SQLite : les règles du noyau
 * (stockage._canon : le texte tel quel en UTF-8, assaini ; un entier en entier ; des octets en hexadécimal ; une date marquée
 * {"$t": …}), plus les deux de la console : une date est le texte exact de toISOString(), un booléen vaut 0 ou 1. Ce qui
 * n'a pas la forme attendue est marqué {"$n": …} : une date d'une autre forme, un booléen 2, un réel dans un entier ne
 * valent jamais la valeur correcte de l'autre moteur, ils font un écart.
 */
export function canonique(genre: Genre, v: Exclude<ValeurSqlite, null>): unknown {
  if (v instanceof Uint8Array) return { $n: { $o: Buffer.from(v).toString("hex") } };
  switch (genre) {
    case "texte":
      return typeof v === "string" ? assainir(v) : { $n: v };
    case "entier":
    case "identite":
      return typeof v === "number" && Number.isSafeInteger(v) ? v : { $n: v };
    case "date":
      return isoCanonique(v) ? { $t: v } : { $n: v };
    case "booleen":
      return v === 0 || v === 1 ? v : { $n: v };
  }
}

/**
 * Une ligne en octets pour l'empreinte : ses colonnes non NULL (un NULL vaut une colonne absente, comme au noyau), triées
 * par nom, en JSON compact, suivi d'un saut de ligne.
 */
export function ligneCanonique(table: Table, ligne: LigneSqlite): string {
  const paires = table.colonnes
    .filter(([c]) => ligne[c] !== null && ligne[c] !== undefined)
    .map(([c, g]) => [c, canonique(g, ligne[c] as Exclude<ValeurSqlite, null>)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `${JSON.stringify(Object.fromEntries(paires))}\n`;
}

/**
 * Deux lignes sous la forme de SQLite, comparées colonne à colonne, en entier et à l'identique : par un autre chemin que
 * l'empreinte. Une date doit être le même texte, un booléen le même nombre ; seul le NUL d'un texte est retiré des deux
 * côtés (assainir), comme pour l'empreinte.
 */
export function lignesEgales(table: Table, a: LigneSqlite, b: LigneSqlite): boolean {
  return table.colonnes.every(([c, g]) => {
    const x = a[c] ?? null;
    const y = b[c] ?? null;
    if (x === null || y === null) return x === y;
    if (x instanceof Uint8Array || y instanceof Uint8Array) return false;
    if (g === "texte" && typeof x === "string" && typeof y === "string") return assainir(x) === assainir(y);
    return typeof x === typeof y && x === y;
  });
}

/**
 * L'ordre de deux clés : les nombres par leur valeur, les textes par leurs octets UTF-8, c'est-à-dire par point de code
 * (COLLATE "C" sous Postgres, BINARY sous SQLite). Une clé NULL ou de types mêlés : refusée.
 */
export function comparerCles(a: readonly ValeurSqlite[], b: readonly ValeurSqlite[]): number {
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (typeof x === "number" && typeof y === "number") {
      if (x !== y) return x < y ? -1 : 1;
    } else if (typeof x === "string" && typeof y === "string") {
      const o = Buffer.compare(Buffer.from(x, "utf8"), Buffer.from(y, "utf8"));
      if (o) return o;
    } else {
      throw new Refus("une clé NULL ou de types mêlés");
    }
  }
  return 0;
}
