// Les lignes tirées au hasard (phase 6, lot 6) : 100 par table, tirées dans la base source, cherchées par leur clé dans
// l'autre et comparées en entier, colonne à colonne, sous la forme de SQLite (formes.ts, lignesEgales). Un autre chemin que
// l'empreinte : une date d'une autre forme, un booléen d'un autre type, une ligne absente y font un écart.
//
// Sous Postgres, les lignes tirées d'une table se cherchent en une seule requête (= ANY, ou unnest pour une clé à plusieurs
// colonnes) : un aller et retour par table et non par ligne, le gel de la console ne dépend pas de la latence de Neon fois
// deux mille cinq cents lignes.

import { randomInt } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type pg from "pg";
import { ligneDePostgres } from "./empreintes";
import { type LigneSqlite, type ValeurSqlite, assainir, lignesEgales, versSqlite } from "./formes";
import { type Table, colonnesDeTri, genreDe, nomSql } from "./liste";
import { lignesSqlite } from "./locale";
import { curseur } from "./postgres";

export const LIGNES_AU_HASARD = 100;

/** `n` éléments tirés au hasard, uniformément, en un passage, sans tout garder en mémoire (l'échantillonnage par réservoir). */
export async function tirage<T>(elements: AsyncIterable<T> | Iterable<T>, n: number): Promise<T[]> {
  const reservoir: T[] = [];
  let i = 0;
  for await (const x of elements) {
    if (i < n) reservoir.push(x);
    else {
      const j = randomInt(0, i + 1);
      if (j < n) reservoir[j] = x;
    }
    i++;
  }
  return reservoir;
}

/** Une clé en texte, pour la retrouver : ses textes assainis, comme le retour les écrit sous Postgres. */
const cleTexte = (cle: readonly ValeurSqlite[]) => JSON.stringify(cle.map((v) => (typeof v === "string" ? assainir(v) : v)));

async function* clesPostgres(c: pg.Client, table: Table): AsyncGenerator<ValeurSqlite[]> {
  const tri = colonnesDeTri(table);
  for await (const r of curseur(c, `SELECT ${tri.map(nomSql).join(", ")} FROM public.${nomSql(table.nom)}`)) {
    yield tri.map((col) => versSqlite(genreDe(table, col), r[col], `${table.nom}.${col}`));
  }
}

function* clesSqlite(db: DatabaseSync, table: Table): Generator<ValeurSqlite[]> {
  const tri = colonnesDeTri(table);
  for (const l of lignesSqlite(db, `SELECT ${tri.map(nomSql).join(", ")} FROM ${nomSql(table.nom)}`)) yield tri.map((col) => l[col]);
}

/** Les lignes de ces clés sous Postgres, en une requête, sous la forme de SQLite, rangées par clé. */
async function cherchePostgres(c: pg.Client, table: Table, cles: ValeurSqlite[][]): Promise<Map<string, LigneSqlite[]>> {
  const tri = colonnesDeTri(table);
  const types = tri.map((col) => (genreDe(table, col) === "texte" ? "text" : "bigint"));
  const params = tri.map((_, i) => cles.map((k) => (typeof k[i] === "string" ? assainir(k[i] as string) : k[i])));
  const ou = tri.length === 1
    ? `${nomSql(tri[0])} = ANY($1::${types[0]}[])`
    : `(${tri.map(nomSql).join(", ")}) IN (SELECT * FROM unnest(${tri.map((_, i) => `$${i + 1}::${types[i]}[]`).join(", ")}))`;
  const r = await c.query(`SELECT ${table.colonnes.map(([col]) => nomSql(col)).join(", ")} FROM public.${nomSql(table.nom)} WHERE ${ou}`, params);
  const parCle = new Map<string, LigneSqlite[]>();
  for (const x of r.rows as Record<string, unknown>[]) {
    const ligne = ligneDePostgres(table, x);
    const k = cleTexte(tri.map((col) => ligne[col]));
    parCle.set(k, [...(parCle.get(k) ?? []), ligne]);
  }
  return parCle;
}

function chercheSqlite(db: DatabaseSync, table: Table, cle: ValeurSqlite[]): LigneSqlite[] {
  const tri = colonnesDeTri(table);
  const ou = tri.map((col) => `${nomSql(col)} = ?`).join(" AND ");
  return [...lignesSqlite(db, `SELECT ${table.colonnes.map(([col]) => nomSql(col)).join(", ")} FROM ${nomSql(table.nom)} WHERE ${ou}`, ...(cle as (string | number | null)[]))];
}

/**
 * `n` lignes de `table` tirées au hasard dans la source (Postgres pour la copie et la vérification, SQLite pour le retour),
 * comparées à l'autre base. Une table à clé : une ligne de chaque côté, égales en entier. Une table sans clé (toutes ses
 * colonnes font la clé) : le même nombre de lignes identiques de chaque côté. Rend { comparees, ecarts }.
 */
export async function lignesAuHasard(table: Table, source: "postgres" | "sqlite", c: pg.Client, db: DatabaseSync, n = LIGNES_AU_HASARD) {
  const tirees = await tirage<ValeurSqlite[]>(source === "postgres" ? clesPostgres(c, table) : clesSqlite(db, table), n);
  if (!tirees.length) return { comparees: 0, ecarts: 0 };
  const sousPostgres = await cherchePostgres(c, table, tirees);
  let ecarts = 0;
  for (const cle of tirees) {
    const a = sousPostgres.get(cleTexte(cle)) ?? [];
    const b = chercheSqlite(db, table, cle);
    const egales = table.cle.length ? a.length === 1 && b.length === 1 && lignesEgales(table, a[0], b[0]) : a.length === b.length && a.length > 0;
    if (!egales) ecarts++;
  }
  return { comparees: tirees.length, ecarts };
}
