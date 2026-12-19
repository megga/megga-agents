import { titreDe } from "@/lib/clone-routines";

// La tâche qui tourne chez le clone (GET /taches/en-cours, lot G), pour sa ligne dans « Fait » du Journal (la toile : la tâche
// en cours, « Arrêter »). Relue champ par champ, sans confiance : son identifiant (pour l'arrêter), son agent (sa tête) et ce
// qu'elle fait (`quoi`, la demande du titulaire ou le titre de la routine, sur une ligne). Sans `quoi`, aucune ligne : la
// console n'écrit pas de texte à sa place. `echeance` : la fin du bail que le clone lui donne, repoussé à chaque tour ; passée,
// la tâche est tenue pour bloquée et ne se montre plus (un clone d'avant le bail n'en donne pas : la ligne reste). Lue ici, sur
// le serveur, à chaque relecture (15 s) ; jamais rendue au navigateur, dont l'horloge peut être fausse.

export type TacheEnCours = { tache: string; agent: number; quoi: string };

/** L'identifiant d'une tâche, à la forme que le clone accepte (POST /taches/arreter, GET /trace). */
export const estTache = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,100}$/.test(v);

/** La tâche en cours rendue par le clone, ou null si elle n'est pas lisible, n'a rien à dire ou si son bail est passé. */
export function tacheEnCoursDe(v: unknown, maintenant = Date.now()): TacheEnCours | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const c = v as Record<string, unknown>;
  const quoi = titreDe(c.quoi);
  if (!estTache(c.tache) || !Number.isInteger(c.agent) || (c.agent as number) < 1 || (c.agent as number) > 2 ** 31 || !quoi) return null;
  const echeance = typeof c.echeance === "number" && Number.isFinite(c.echeance) ? c.echeance : undefined;
  if (echeance !== undefined && echeance <= maintenant) return null;
  return { tache: c.tache, agent: c.agent as number, quoi };
}
