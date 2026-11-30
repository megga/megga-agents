// Les empreintes des tables de la console (phase 6, lot 6 ; docs/base-cloudflare/phase-6.md, section 4) : pour chaque table de
// la liste, le nombre de lignes et un SHA-256 de ses lignes triées par clé primaire, au format que lit la porte
// (porte/src/recopie.js : {table: {lignes, sha256}}). Les deux côtés passent par le même code : Postgres converti sous la
// forme de SQLite (formes.ts, versSqlite), SQLite tel qu'il est lu ; puis la même forme commune (formes.ts, canonique).
//
// Le tri se fait par point de code (COLLATE "C" sous Postgres, BINARY sous SQLite) et se vérifie ligne à ligne : un ordre
// différent est une erreur, jamais une empreinte fausse. Une table sans clé primaire (clone_demande) se trie par toutes ses
// colonnes, deux lignes identiques côte à côte. L'empreinte de admin_journal finit par le dernier numéro que son identité a
// donné : une identité mal remise fait un écart, comme une ligne.

import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type pg from "pg";
import { type LigneSqlite, comparerCles, ligneCanonique, versSqlite } from "./formes";
import { IDENTITE, TABLES, type Table, colonnesDeTri } from "./liste";
import { identiteSqlite, lignesSqlite, selectSqlite } from "./locale";
import { curseur, identitePostgres, selectPostgres } from "./postgres";
import { Refus } from "./refus";

export type Empreinte = { lignes: number; sha256: string };
export type Empreintes = Record<string, Empreinte>;

function hacheur(table: Table) {
  const h = createHash("sha256");
  const tri = colonnesDeTri(table);
  let n = 0;
  let avant: LigneSqlite[string][] | null = null;
  return {
    ajouter(ligne: LigneSqlite): void {
      const cle = tri.map((c) => ligne[c] ?? null);
      if (avant) {
        const o = comparerCles(avant, cle);
        if (o > 0 || (o === 0 && table.cle.length)) throw new Refus(`${table.nom} : lignes mal triées par le moteur`);
      }
      avant = cle;
      h.update(ligneCanonique(table, ligne), "utf8");
      n++;
    },
    finir(identite: number | null): Empreinte {
      if (identite !== null) h.update(`${JSON.stringify({ $identite: identite })}\n`, "utf8");
      return { lignes: n, sha256: h.digest("hex") };
    },
  };
}

/** Une ligne lue sous Postgres, sous la forme de SQLite. `tronquees` compte les horodatages qui perdent leurs microsecondes. */
export function ligneDePostgres(table: Table, r: Record<string, unknown>, tronquees?: { n: number }): LigneSqlite {
  const ligne: LigneSqlite = {};
  for (const [c, g] of table.colonnes) ligne[c] = versSqlite(g, r[c], `${table.nom}.${c}`, tronquees);
  return ligne;
}

/**
 * Les empreintes de Postgres, dans la transaction ouverte sur `c` (un seul instantané : REPEATABLE READ). `tronquees`
 * reçoit, par table, le nombre d'horodatages qui avaient des microsecondes (la forme de SQLite s'arrête à la milliseconde).
 */
export async function empreintesPostgres(c: pg.Client, tronquees?: Record<string, number>): Promise<Empreintes> {
  const sortie: Empreintes = {};
  for (const table of TABLES) {
    const h = hacheur(table);
    const t = { n: 0 };
    for await (const r of curseur(c, selectPostgres(table, colonnesDeTri(table)))) h.ajouter(ligneDePostgres(table, r, t));
    sortie[table.nom] = h.finir(table.nom === IDENTITE.table ? await identitePostgres(c) : null);
    if (t.n && tronquees) tronquees[table.nom] = t.n;
  }
  return sortie;
}

/** Les empreintes de la base locale, lues dans une seule transaction (un seul instantané) : la sienne, ou celle déjà ouverte. */
export function empreintesSqlite(db: DatabaseSync): Empreintes {
  const sortie: Empreintes = {};
  const propre = !db.isTransaction;
  if (propre) db.exec("BEGIN");
  try {
    for (const table of TABLES) {
      const h = hacheur(table);
      for (const ligne of lignesSqlite(db, selectSqlite(table, colonnesDeTri(table)))) h.ajouter(ligne);
      sortie[table.nom] = h.finir(table.nom === IDENTITE.table ? identiteSqlite(db) : null);
    }
  } finally {
    if (propre) db.exec("ROLLBACK");
  }
  return sortie;
}

/** Les tables dont les empreintes diffèrent ; une table absente d'un côté vaut une table vide. */
export function comparer(a: Empreintes, b: Empreintes): string[] {
  const vide: Empreinte = { lignes: 0, sha256: createHash("sha256").digest("hex") };
  const noms = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...noms].filter((n) => (a[n] ?? vide).lignes !== (b[n] ?? vide).lignes || (a[n] ?? vide).sha256 !== (b[n] ?? vide).sha256).sort();
}

/** Des empreintes bien formées ({table: {lignes, sha256}}, des tables de la liste), ou null : ce que l'objet remet à la vérification. */
export function empreintesValides(x: unknown): Empreintes | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const noms = new Set(TABLES.map((t) => t.nom));
  const sortie: Empreintes = {};
  for (const [nom, v] of Object.entries(x as Record<string, unknown>)) {
    const e = v as Partial<Empreinte> | null;
    if (!noms.has(nom) || !Number.isSafeInteger(e?.lignes) || (e?.lignes ?? -1) < 0 || !/^[0-9a-f]{64}$/.test(String(e?.sha256))) return null;
    sortie[nom] = { lignes: e!.lignes!, sha256: e!.sha256! };
  }
  return Object.keys(sortie).length ? sortie : null;
}
