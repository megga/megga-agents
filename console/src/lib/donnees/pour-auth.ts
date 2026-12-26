import type { DatabaseSync } from "node:sqlite";
import { NodeSqliteDialect } from "@better-auth/kysely-adapter/node-sqlite-dialect";
import { type DatabaseConnection, type Driver, Kysely } from "kysely";

// Better Auth sur la connexion de la console. Donnée telle quelle, son pilote y tient sa propre file et son propre BEGIN :
// l'un écrivait dans la transaction de l'autre, et perdait son écriture avec elle. Ici, chacune de ses requêtes passe par
// la file de la console, et sa transaction est une transaction de la console (sqlite.ts).

/** La file de la console : une opération, une transaction, et si l'appelant est déjà dans une transaction ouverte. */
export interface File {
  passer<T>(f: () => Promise<T>): Promise<T>;
  transaction<T>(f: () => Promise<T>): Promise<T>;
  dedans(): boolean;
}

/** Le dialecte de Better Auth pour node:sqlite, sans sa file ni ses BEGIN, COMMIT et ROLLBACK. */
class Dialecte extends NodeSqliteDialect {
  #file: File;

  constructor(db: DatabaseSync, file: File) {
    super({ database: db });
    this.#file = file;
  }

  override createDriver(): Driver {
    const file = this.#file;
    const pilote = super.createDriver();
    let connexion: DatabaseConnection;
    const rien = async () => {};
    return {
      init: async () => {
        await pilote.init();
        const directe = await pilote.acquireConnection();
        connexion = {
          executeQuery: (requete) => file.passer(async () => directe.executeQuery(requete)),
          streamQuery: (requete, taille) => directe.streamQuery(requete, taille),
        };
      },
      acquireConnection: async () => connexion,
      // Une transaction de Kysely ouverte autrement que par transaction() (plus bas) n'en serait pas une : refusée.
      beginTransaction: async () => {
        if (!file.dedans()) throw new Error("transaction de Better Auth hors de la file de la console");
      },
      commitTransaction: rien,
      rollbackTransaction: rien,
      releaseConnection: rien,
      destroy: () => pilote.destroy(),
    };
  }
}

/** Ce que Better Auth reçoit dans `database`. */
export function basePourAuth(db: DatabaseSync, file: File) {
  const kysely = new Kysely<unknown>({ dialect: new Dialecte(db, file) });
  const ouvrir = kysely.transaction.bind(kysely);
  kysely.transaction = () => {
    const t = ouvrir();
    const executer = t.execute.bind(t);
    t.execute = (f) => file.transaction(() => executer(f));
    return t;
  };
  return { db: kysely, type: "sqlite" as const, transaction: true };
}
