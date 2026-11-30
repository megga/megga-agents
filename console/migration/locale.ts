// SQLite, côté migration (phase 6, lot 6) : la base locale de la console, créée par le code de la console et jamais par une
// copie du schéma de Postgres, puis lue ou remplie par node:sqlite.

import { existsSync, rmSync } from "node:fs";
import { isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getMigrations } from "better-auth/db/migration";
import { optionsAuth } from "@/lib/auth";
import { preparer } from "@/lib/base";
import { baseSqlite } from "@/lib/donnees/sqlite";
import { type LigneSqlite, lueSqlite } from "./formes";
import { IDENTITE, type Table, nomSql } from "./liste";
import { Refus } from "./refus";
import type { SchemaLu } from "./schema";

/** Les fichiers d'une base SQLite : la base, son journal WAL et sa mémoire partagée, un journal de retour. */
const FICHIERS = ["", "-wal", "-shm", "-journal"];

/** Le chemin de la base locale : absolu (l'amorce donne /data/base.db), jamais relatif au dossier courant. */
export function exigerChemin(chemin: string | undefined): string {
  if (!chemin || !isAbsolute(chemin)) throw new Refus("la base locale : un chemin absolu est attendu");
  return chemin;
}

/** La base existe-t-elle, même en partie (un journal laissé seul serait rejoué dans une base neuve) ? */
export function baseLocaleExiste(chemin: string): boolean {
  return FICHIERS.some((s) => existsSync(chemin + s));
}

/** La base et ses fichiers, effacés : seulement une base que la copie a créée elle-même et qu'elle refuse. */
export function effacerLocale(chemin: string): void {
  for (const s of FICHIERS) rmSync(chemin + s, { force: true });
}

/**
 * La base de la console, créée par son code exactement comme pret() le fait au démarrage : les migrations de Better Auth
 * (getMigrations sur les options de la console, lib/auth.ts), puis preparer (lib/base.ts), qui crée les tables de la console
 * et sème les rôles de départ. Les options ne prennent aucun secret ni aucune adresse : le schéma n'en dépend pas.
 */
export async function creerParLeCode(chemin: string): Promise<void> {
  const b = baseSqlite(chemin);
  try {
    const { runMigrations } = await getMigrations(optionsAuth(b, {}));
    await runMigrations();
    await preparer(b);
  } finally {
    await b.fermer();
  }
}

/** Une connexion à la base locale ; en lecture seule pour la vérification et le retour (la base restaurée n'est jamais écrite). */
export function ouvrirLocale(chemin: string, lecture: boolean): DatabaseSync {
  if (!existsSync(chemin)) throw new Refus("base locale absente");
  return new DatabaseSync(chemin, { readOnly: lecture, enableForeignKeyConstraints: true });
}

/** Les lignes d'une requête, une à une ; les entiers relus sans arrondi (lueSqlite). */
export function* lignesSqlite(db: DatabaseSync, sql: string, ...params: (string | number | null)[]): Generator<LigneSqlite> {
  const st = db.prepare(sql);
  st.setReadBigInts(true);
  for (const r of st.iterate(...params)) {
    const ligne: LigneSqlite = {};
    for (const [k, v] of Object.entries(r)) ligne[k] = lueSqlite(v, k);
    yield ligne;
  }
}

/** Le SELECT d'une table de la liste : ses colonnes dans l'ordre de la liste ; trié par ses colonnes de tri, octet par octet. */
export function selectSqlite(table: Table, tri: readonly string[] | null): string {
  const colonnes = table.colonnes.map(([c]) => nomSql(c)).join(", ");
  const ordre = tri?.length
    ? ` ORDER BY ${tri.map((c) => `${nomSql(c)}${table.colonnes.find(([n]) => n === c)?.[1] === "texte" ? " COLLATE BINARY" : ""}`).join(", ")}`
    : "";
  return `SELECT ${colonnes} FROM ${nomSql(table.nom)}${ordre}`;
}

/**
 * Le schéma de la base locale. Les tables internes de SQLite (sqlite_sequence…) et celles de Litestream (_litestream_seq,
 * _litestream_lock, dans une base restaurée) ne sont pas des données de la console : laissées de côté.
 */
export function lireSchemaSqlite(db: DatabaseSync): SchemaLu {
  const lu: SchemaLu = { tables: new Map(), etrangeres: [], ailleurs: [] };
  const tables = db
    .prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_litestream\\_%' ESCAPE '\\'")
    .all() as { name: string; sql: string | null }[];
  for (const t of tables) {
    const colonnes = db.prepare("SELECT name, type, pk FROM pragma_table_info(?)").all(t.name) as { name: string; type: string; pk: number }[];
    const cle = colonnes.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    const auto = /\bAUTOINCREMENT\b/i.test(t.sql ?? "");
    lu.tables.set(t.name, {
      cle,
      colonnes: new Map(colonnes.map((c) => [c.name, { type: c.type, identite: auto && cle.length === 1 && cle[0] === c.name && /^integer$/i.test(c.type) }])),
    });
    for (const f of db.prepare('SELECT "table" AS vers FROM pragma_foreign_key_list(?)').all(t.name) as { vers: string }[]) lu.etrangeres.push([t.name, f.vers]);
  }
  return lu;
}

/**
 * Le dernier numéro que SQLite a donné à admin_journal : le plus grand de sqlite_sequence et des numéros présents
 * (AUTOINCREMENT ne redonne jamais un numéro au-dessous ; 0 si aucun).
 */
export function identiteSqlite(db: DatabaseSync): number {
  const t = nomSql(IDENTITE.table);
  const plusGrand = [...lignesSqlite(db, `SELECT max(${nomSql(IDENTITE.colonne)}) AS n FROM ${t}`)][0]?.n;
  const seq = [...lignesSqlite(db, "SELECT seq AS n FROM sqlite_sequence WHERE name = ?", IDENTITE.table)][0]?.n;
  return Math.max(0, Number(plusGrand ?? 0), Number(seq ?? 0));
}
