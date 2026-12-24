import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { Base, Ligne, Valeur } from "./base";
import { basePourAuth } from "./pour-auth";

// Le moteur SQLite (node:sqlite) : une seule connexion, et toute opération, de la console ou de Better Auth, passe par un
// verrou (une file de promesses). Une transaction garde le verrou de BEGIN IMMEDIATE à COMMIT ou ROLLBACK : une requête
// lancée d'ailleurs pendant qu'elle attend un await passe après elle, sans y entrer ni être annulée avec elle. Une requête
// lancée de l'intérieur (un crochet de Better Auth pendant la sienne) y entre, tant qu'elle est ouverte ; après, elle
// reprend la file. L'inverse est refusé : Better Auth n'est jamais appelé dans une transaction ouverte par la console.
// Il a ses propres attentes en mémoire (le verrou d'un jeton à usage unique, le contrôle du schéma), prises avant la
// file : une autre requête qui en tient une et attend la file, et plus rien ne finit. Le refus tombe quand l'appel
// atteint la base, donc à chaque fois qu'il est seul : un tel code ne passe aucun essai.

const versSqlite = (params: Valeur[]): SQLInputValue[] => params.map((p) => (typeof p === "boolean" ? (p ? 1 : 0) : p));

export function baseSqlite(chemin: string): Base {
  if (chemin !== ":memory:") mkdirSync(dirname(chemin), { recursive: true });
  const db = new DatabaseSync(chemin);
  // Les réglages de l'option B (docs/base-cloudflare/phase-6.md, section 3.3 ; ceux du noyau, README 5.5). Sous Litestream
  // (MEGGA_RECOPIE=1) seulement, et avant toute autre instruction : attendre un verrou au lieu d'échouer net. Litestream
  // prend la base un instant (quand il commence à la suivre, à un point de contrôle) : le passage en WAL ci-dessous
  // échouait pendant ce temps (mesuré par l'intégration continue). Hors de lui, le verrou reste celui d'aujourd'hui :
  // next build, dont les ouvriers ouvrent ce fichier ensemble pour pré-rendre, casse quand ils s'attendent (mesuré,
  // docs/base-cloudflare/phase-6-lot-2.md).
  if (process.env.MEGGA_RECOPIE === "1") db.exec("PRAGMA busy_timeout = 5000;");
  db.exec(chemin === ":memory:" ? "PRAGMA foreign_keys = ON;" : "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  // Le WAL sans fsync à chaque commit, les pages libérées remises à zéro ; sous Litestream, lui seul mène les points de
  // contrôle.
  db.exec("PRAGMA synchronous = NORMAL; PRAGMA secure_delete = ON;");
  if (process.env.MEGGA_RECOPIE === "1") db.exec("PRAGMA wal_autocheckpoint = 0;");

  let file: Promise<unknown> = Promise.resolve();
  /** f passe quand tout ce qui a été lancé avant lui est fini, réussi ou non. */
  function verrou<T>(f: () => Promise<T>): Promise<T> {
    const r = file.then(f);
    file = r.catch(() => undefined);
    return r;
  }

  // La transaction d'où vient l'appel, suivie par Node d'un await à l'autre.
  const enCours = new AsyncLocalStorage<{ ouverte: boolean; par: "console" | "auth" }>();
  const dedans = () => !!enCours.getStore()?.ouverte;
  const passer = <T>(f: () => Promise<T>): Promise<T> => (dedans() ? f() : verrou(f));

  /** Dans une transaction ouverte, une autre n'en fait qu'une avec elle. */
  function transaction<T>(f: () => Promise<T>, par: "console" | "auth"): Promise<T> {
    if (dedans()) return f();
    return verrou(async () => {
      const t = { ouverte: true, par };
      db.exec("BEGIN IMMEDIATE");
      try {
        const r = await enCours.run(t, f);
        db.exec("COMMIT");
        return r;
      } catch (e) {
        if (db.isTransaction) db.exec("ROLLBACK");
        throw e;
      } finally {
        t.ouverte = false; // sans await depuis COMMIT ou ROLLBACK : rien ne passe entre les deux
      }
    });
  }

  /** Better Auth appelé dans une transaction ouverte par la console : refusé par une erreur, à sa première requête. */
  const pourAuthSeul = <T>(f: () => Promise<T>): Promise<T> => {
    const t = enCours.getStore();
    return t?.ouverte && t.par === "console" ? Promise.reject(new Error("Better Auth appelé dans une transaction de la console")) : f();
  };
  const pourAuth = basePourAuth(db, {
    passer: (f) => pourAuthSeul(() => passer(f)),
    transaction: (f) => pourAuthSeul(() => transaction(f, "auth")),
    dedans,
  });

  const base: Base = {
    dialecte: "sqlite",
    un: <T extends Ligne>(sql: string, ...params: Valeur[]) => passer(async () => db.prepare(sql).get(...versSqlite(params)) as T | undefined),
    tous: <T extends Ligne>(sql: string, ...params: Valeur[]) => passer(async () => db.prepare(sql).all(...versSqlite(params)) as T[]),
    ecrire: (sql, ...params) => passer(async () => ({ changements: Number(db.prepare(sql).run(...versSqlite(params)).changes) })),
    executer: (sql) => passer(async () => db.exec(sql)),
    transaction: (f) => transaction(() => f(base), "console"),
    pourAuth: () => pourAuth,
    fermer: () =>
      verrou(async () => {
        if (db.isOpen) db.close();
      }),
  };
  return base;
}
