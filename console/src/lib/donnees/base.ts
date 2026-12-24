import { resolve } from "node:path";
import { refusBase } from "./recopie";
import { baseSqlite } from "./sqlite";

// L'interface de la base de la console : tout le SQL de console/src/lib passe par elle. Un seul moteur la sert : SQLite
// (intégré à Node), en local, dans les essais et en production, où c'est le fichier que Litestream recopie (option B,
// src/lib/donnees/recopie.ts). Postgres, le moteur de Neon, est retiré avec Neon le 14.12.2026.

export type Valeur = string | number | boolean | null;
export type Ligne = Record<string, unknown>;

export interface Base {
  readonly dialecte: "sqlite";
  /** La première ligne, ou undefined. */
  un<T extends Ligne>(sql: string, ...params: Valeur[]): Promise<T | undefined>;
  tous<T extends Ligne>(sql: string, ...params: Valeur[]): Promise<T[]>;
  /** Le nombre de lignes touchées. */
  ecrire(sql: string, ...params: Valeur[]): Promise<{ changements: number }>;
  /** Du DDL : une seule instruction, sans paramètre. */
  executer(sql: string): Promise<void>;
  /**
   * f tourne dans une transaction, tout ou rien, l'une après l'autre avec toutes les transactions de la console et de Better
   * Auth. Ce que f appelle y entre, par tx ou par la base ; une transaction ouverte dans une autre n'en fait qu'une avec elle.
   * f attend tout ce qu'elle lance : ce qui lui survit repasse par la file, une requête à la fois, hors de la transaction.
   * f n'appelle jamais Better Auth (auth().api, son adaptateur) : l'appel est refusé par une erreur (sqlite.ts).
   */
  transaction<T>(f: (tx: Base) => Promise<T>): Promise<T>;
  /** Ce que Better Auth reçoit dans `database` : la même connexion SQLite, par la même file (pour-auth.ts). */
  pourAuth(): unknown;
  fermer(): Promise<void>;
}

/** Le fichier SQLite de la console. */
export function cheminBase(env: Record<string, string | undefined> = process.env): string {
  return env.CONSOLE_BASE || resolve(process.cwd(), ".donnees/console.sqlite");
}

/**
 * SQLite sur cheminBase(). La garde d'abord (refusBase) : jamais une adresse Postgres, jamais un fichier SQLite perdu au
 * premier arrêt du conteneur, ni une console qui écrirait hors de la recopie.
 */
export function ouvrirBase(env: Record<string, string | undefined> = process.env): Base {
  const refus = refusBase(env);
  if (refus) throw new Error(`base refusée : ${refus}`);
  return baseSqlite(cheminBase(env));
}
