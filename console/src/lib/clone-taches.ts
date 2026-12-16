import { titreDe } from "@/lib/clone-routines";

// La tâche qui tourne chez le clone (GET /taches/en-cours, lot G), pour sa ligne dans « Fait » du Journal (la toile : la tâche
// en cours, « Arrêter »). Relue champ par champ, sans confiance : son identifiant (pour l'arrêter), son agent (sa tête) et ce
// qu'elle fait (`quoi`, la demande du titulaire ou le titre de la routine, sur une ligne). Sans `quoi`, aucune ligne : la
// console n'écrit pas de texte à sa place.

export type TacheEnCours = { tache: string; agent: number; quoi: string };

/** L'identifiant d'une tâche, à la forme que le clone accepte (POST /taches/arreter, GET /trace). */
export const estTache = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,100}$/.test(v);

/** La tâche en cours rendue par le clone, ou null si elle n'est pas lisible ou n'a rien à dire. */
export function tacheEnCoursDe(v: unknown): TacheEnCours | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const c = v as Record<string, unknown>;
  const quoi = titreDe(c.quoi);
  if (!estTache(c.tache) || !Number.isInteger(c.agent) || (c.agent as number) < 1 || (c.agent as number) > 2 ** 31 || !quoi) return null;
  return { tache: c.tache, agent: c.agent as number, quoi };
}
