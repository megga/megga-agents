import { type AgentVu, PREMIER } from "./clone-agents";

// La pause du clone : ce que la porte en dit (GET /moi). Une coupure par MEGGA met aussi le clone en pause : elle se lit d'abord,
// et le titulaire ne la lève jamais (clone/src/titulaire/instance.ts, regler). La coupure générale se lit comme la sienne.

/** « marche » : il agit selon l'autonomie réglée ; « pause » : celle du titulaire ; « megga » : la coupure, que MEGGA seul lève. */
export type EtatPause = "marche" | "pause" | "megga";

/** L'état lu à la porte ; null pour une réponse d'une autre forme : jamais « en marche » sans l'avoir lu. */
export function pauseDe(v: unknown): EtatPause | null {
  const c = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  if (typeof c?.pause !== "boolean" || typeof c.coupe !== "boolean") return null;
  return c.coupe ? "megga" : c.pause ? "pause" : "marche";
}

export const estEtatPause = (v: unknown): v is EtatPause => v === "marche" || v === "pause" || v === "megga";

/**
 * Le seul bandeau d'une conversation (toile, Main ; Julien, issue #457), dans l'ordre : arrêté par MEGGA, l'argent qui fait
 * attendre le clone, sa pause, puis l'argent qui prévient ; null laisse la place à « Hors ligne ».
 */
export function bandeauDe(pause: EtatPause | null, avis: { attend: boolean } | null): "megga" | "argent" | "pause" | null {
  if (pause === "megga") return "megga";
  if (avis?.attend) return "argent";
  if (pause === "pause") return "pause";
  return avis ? "argent" : null;
}

/**
 * « En pause » sous le nom du clone, dans la barre : le même état que le bandeau, la coupure générale comprise. Pas lu, la pause
 * que porte la liste des agents, qui ne connaît pas cette coupure.
 */
export const enPauseDansLaBarre = (etat: EtatPause | null, agents: readonly Pick<AgentVu, "id" | "pause">[] | null): boolean =>
  etat ? etat !== "marche" : agents?.find((a) => a.id === PREMIER)?.pause === true;
