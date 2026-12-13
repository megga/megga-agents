import "server-only";
import { creerTableAccords } from "./accords";
import { creerTableRemboursements } from "./admin/argent-clones";
import { creerTableRelances } from "./admin/clones";
import { creerTablesAdmin } from "./admin/tables";
import { creerTableClone } from "./clone";
import { creerTableAccordCle } from "./clone-accord";
import { creerTablesActivite } from "./clone-activite";
import { creerTableAdresse } from "./clone-adresse";
import { creerTablesCode } from "./clone-code";
import { creerTableDepart } from "./clone-depart";
import { creerTableSupport } from "./clone-support";
import { creerTablesFournisseurs } from "./fournisseurs";
import { migrer } from "./auth";
import { ouvrirBase, type Base } from "./donnees/base";

export { cheminBase } from "./donnees/base";

// La base de la console : les comptes de Better Auth, les agents de chaque compte et les tables de l'admin.
// SQLite, intégré à Node, en local et dans les essais ; Postgres quand CONSOLE_BASE_URL est posée (src/lib/donnees).

const globale = globalThis as unknown as { baseConsole?: Base; baseConsolePrete?: Promise<Base> };

/** Les tables de la console sur une base ouverte : les agents de chaque compte, puis celles de l'admin. */
export async function preparer(b: Base): Promise<void> {
  await b.executer(`CREATE TABLE IF NOT EXISTS agent (
    id TEXT PRIMARY KEY,
    utilisateur TEXT NOT NULL,
    prenom TEXT NOT NULL,
    metier TEXT NOT NULL,
    couleur INTEGER NOT NULL DEFAULT 0,
    yeux INTEGER NOT NULL DEFAULT 0,
    epingle INTEGER NOT NULL DEFAULT 0,
    cree_le TEXT NOT NULL
  )`);
  await b.executer("CREATE INDEX IF NOT EXISTS agent_utilisateur ON agent (utilisateur)");
  await creerTablesAdmin(b);
  await creerTableClone(b);
  await creerTableRelances(b);
  await creerTableRemboursements(b);
  await creerTablesCode(b);
  await creerTableAdresse(b);
  await creerTablesActivite(b);
  await creerTableDepart(b);
  await creerTableSupport(b);
  await creerTablesFournisseurs(b);
  await creerTableAccords(b);
  await creerTableAccordCle(b);
}

/** La base de la console, ouverte une fois ; ses tables sont prêtes après pret(). */
export function donnees(): Base {
  globale.baseConsole ??= ouvrirBase();
  return globale.baseConsole;
}

/** La base de la console, Better Auth migré et ses tables créées : à attendre avant toute requête. */
export function pret(): Promise<Base> {
  globale.baseConsolePrete ??= (async () => {
    const b = donnees();
    await migrer();
    await preparer(b);
    return b;
  })().catch((e: unknown) => {
    globale.baseConsolePrete = undefined; // un échec n'est pas gardé : la prochaine requête réessaie
    throw e;
  });
  return globale.baseConsolePrete;
}
