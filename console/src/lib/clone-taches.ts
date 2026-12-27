import { PREMIER } from "@/lib/clone-agents";
import { type Confiee, confieeDe } from "@/lib/clone-confiee";
import { titreDe } from "@/lib/clone-routines";

// La tâche qui tourne chez le clone (GET /taches/en-cours, lot G), pour sa ligne dans « Fait » du Journal (la toile : la tâche
// en cours, « Arrêter »). Relue champ par champ, sans confiance : son identifiant (pour l'arrêter), son agent (sa tête) et ce
// qu'elle fait (`quoi`, la demande du titulaire ou le titre de la routine, sur une ligne). Sans `quoi`, aucune ligne : la
// console n'écrit pas de texte à sa place.
//
// La conversation lit la même réponse pour une autre raison : `confiee`, l'agent à qui le clone a confié un travail, présent
// seulement pendant qu'il travaille. Elle n'a pas besoin de `quoi`, dont le Journal continue de dépendre.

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

/** Le clone attend un agent : la tâche à arrêter, et ce qu'il lui a confié. */
export type TacheConfiee = { tache: string; confiee: Confiee };
/** La même, telle qu'elle est lue. `depuis` : les millisecondes écoulées depuis que la tâche tourne, au moment de la lecture. */
export type TacheConfieeLue = TacheConfiee & { depuis: number };

/** Ce que la route rend au navigateur : la tâche du Journal, celle de la conversation, ou les deux ; null sinon. */
export function tacheRelue(v: unknown): (Partial<TacheEnCours> & Partial<TacheConfieeLue> & { genre?: "demande" }) | null {
  const journal = tacheEnCoursDe(v);
  const fil = tacheConfieeDe(v);
  return journal || fil ? { agent: PREMIER, ...journal, ...(fil ? { genre: "demande" as const, ...fil } : {}) } : null;
}

/**
 * Le travail que le clone (l'agent 1) a confié et attend, ou null. Seulement pour une demande : la reprise d'une demande
 * d'avant peut tourner pendant qu'un nouveau message attend son tour ; sa ligne et son « Arrêter » passeraient pour ce message.
 */
export function tacheConfieeDe(v: unknown): TacheConfieeLue | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const c = v as Record<string, unknown>;
  const confiee = confieeDe(c.confiee);
  if (!confiee || !estTache(c.tache) || c.agent !== PREMIER || c.genre !== "demande" || !Number.isSafeInteger(c.depuis) || (c.depuis as number) < 0) return null;
  return { tache: c.tache, confiee, depuis: c.depuis as number };
}

/**
 * Celle du message qui attend sa réponse, ou null. `ecoule` : les millisecondes entre l'envoi du message et la réception de
 * la lecture ; une tâche qui tourne depuis plus longtemps est celle d'une demande d'avant. `depuis` s'arrête ici : il change à
 * chaque lecture, et la ligne, elle, ne change pas.
 */
export function confieeDuMessage(v: unknown, ecoule: number): TacheConfiee | null {
  const t = tacheConfieeDe(v);
  return t && t.depuis <= ecoule ? { tache: t.tache, confiee: t.confiee } : null;
}

/** L'attente entre la fin d'une lecture et la suivante, pendant que le clone répond. */
export const RELIRE_CONFIEE_MS = 2000;

type Page = Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;

/**
 * Suit la tâche confiée jusqu'à l'appel de la fonction rendue. Une lecture à la fois, la suivante RELIRE_CONFIEE_MS après la
 * fin de la précédente ; aucune quand l'onglet est caché, une au retour. `lire` rend undefined sur une panne : ce qui est
 * montré reste. `recevoir` n'est appelé que sur un changement, jamais après l'arrêt.
 */
export function suivreConfiee(lire: () => Promise<TacheConfiee | null | undefined>, recevoir: (t: TacheConfiee | null) => void, page: Page = document): () => void {
  let fini = false;
  let enVol = false;
  let vue: string | undefined;
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  const relancer = () => void verifier();
  const verifier = async () => {
    clearTimeout(minuteur);
    if (fini || enVol || page.visibilityState !== "visible") return;
    enVol = true;
    const v = await lire().catch(() => undefined);
    enVol = false;
    if (fini) return;
    const cle = v === undefined ? vue : JSON.stringify(v);
    if (v !== undefined && cle !== vue) {
      vue = cle;
      recevoir(v);
    }
    minuteur = setTimeout(relancer, RELIRE_CONFIEE_MS);
  };
  minuteur = setTimeout(relancer, RELIRE_CONFIEE_MS);
  page.addEventListener("visibilitychange", relancer);
  return () => {
    fini = true;
    clearTimeout(minuteur);
    page.removeEventListener("visibilitychange", relancer);
  };
}
