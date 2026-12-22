import "server-only";
import { facteursDe } from "./auth";
import { facteurExige } from "./clone";
import type { Base } from "./donnees/base";
import { enMs } from "./preuve";

// Un clone ouvert depuis le compte d'une entreprise attend une clé d'accès ou l'application d'authentification, et une session
// qui a donné l'une des deux, ou un code de secours (décision de Julien du 22.12.2026). La même règle pour les pages
// (lib/clone-garde.ts) et pour les routes (lib/clone-session.ts). L'espace de l'entreprise ne la suit pas ; un clone né d'une
// inscription publique non plus : la protection y reste facultative.

/**
 * « facteur » : le compte n'en a aucun, il en pose un ; « preuve » : il en a un, que cette session n'a pas donné ; « codes » :
 * il a une clé d'accès sans l'application, et pas encore ses codes de secours (lib/clone-secours.ts).
 */
export type Manque = "facteur" | "preuve" | "codes";

type Session = { user: { id: string }; session: unknown };

/** Ce qui manque à cette session pour entrer dans le clone de son compte ; null, elle entre. */
export async function manqueAuClone(b: Base, s: Session): Promise<Manque | null> {
  if (!(await facteurExige(b, s.user.id))) return null;
  const f = await facteursDe(b, s.user.id);
  if (!f.cle && !f.code) return "facteur";
  const m = s.session as { facteurLe?: unknown; forteLe?: unknown };
  if (enMs(m.facteurLe) === undefined && enMs(m.forteLe) === undefined) return "preuve";
  return f.code || f.secours ? null : "codes";
}
