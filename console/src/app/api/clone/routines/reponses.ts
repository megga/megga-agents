import { RefusPorte } from "@/lib/clone";
import { type Routine, routineDe, routinesDe } from "@/lib/clone-routines";
import { TC } from "@/lib/textes-clone";

// Ce que les routes des routines (le Journal, « Prévu ») rendent au navigateur : une routine ou la liste relues champ par champ
// (lib/clone-routines.ts, routineDe), ou un refus avec son texte, jamais celui de la porte.

const SANS_CACHE = { "cache-control": "no-store" };

export const refus = (statut: number, erreur: string = TC.erreurGenerale): Response => Response.json({ erreur }, { status: statut, headers: SANS_CACHE });

export const rendreRoutines = (v: unknown): Response => Response.json(routinesDe(v) satisfies Routine[], { headers: SANS_CACHE });

export const rendreRoutine = (v: unknown, statut = 200): Response => {
  const r = routineDe(v);
  return r ? Response.json(r, { status: statut, headers: SANS_CACHE }) : refus(502);
};

/** Le refus de la porte en mots : son texte sert à reconnaître le refus, jamais montré tel quel. */
export function refusDeLaPorte(e: unknown): Response {
  if (!(e instanceof RefusPorte)) return refus(503);
  const m = e.message;
  if (e.statut === 404) return e.champ === "agent" || /agent/.test(m) ? refus(404, TC.routine.agentIndisponible) : refus(404);
  if (e.statut === 409) {
    if (e.champ === "routines" || /trop de routines/.test(m)) return refus(409, TC.routine.pleines);
    if (e.champ === "agent" || /agent/.test(m)) return refus(409, TC.routine.agentIndisponible);
    return refus(409);
  }
  if (e.statut === 400) {
    if (/secret/.test(m)) return refus(400, TC.erreurSecret);
    if (e.champ === "frequence" || /frequence/.test(m)) return refus(400, TC.routine.datePassee);
    if (e.champ === "agent" || /agent/.test(m)) return refus(400, TC.routine.agentIndisponible);
    return refus(400, TC.erreurChamps);
  }
  if (e.statut === 429) return refus(429, TC.erreurTropDeDemandes);
  return refus(503);
}
