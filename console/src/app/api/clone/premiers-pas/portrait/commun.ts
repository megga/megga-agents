import { RefusPorte } from "@/lib/clone";
import { TC } from "@/lib/textes-clone";

// Ce que les deux routes du Portrait (écran 7, lot O5b) partagent : pas de cache, et les refus de la porte qui ont un code du
// contrat (« B2 → D ») rendus tels quels ; tout autre refus est une panne.

export const SANS_CACHE = { "cache-control": "no-store" };
export const refus = (statut: number, code?: string) => Response.json({ erreur: TC.erreurGenerale, ...(code ? { code } : {}) }, { status: statut, headers: SANS_CACHE });

/** Les codes du contrat que le navigateur sait lire. */
const CODES = new Set(["aucun", "coupe", "accueil_termine", "sans_adresse", "corriger"]);
/** Les champs qu'un refus de la porte peut nommer (un secret dans le métier ou la correction). */
const CHAMPS = new Set(["travail", "outils", "correction"]);

export function refusDeLaPorte(e: unknown, quoi: string): Response {
  if (e instanceof RefusPorte && e.code && CODES.has(e.code) && [400, 403, 404, 409].includes(e.statut)) return refus(e.statut, e.code);
  if (e instanceof RefusPorte && e.statut === 400 && e.champ && CHAMPS.has(e.champ)) return Response.json({ erreur: TC.erreurGenerale, champ: e.champ }, { status: 400, headers: SANS_CACHE });
  console.error(`${quoi} :`, e instanceof RefusPorte ? e.statut : "panne");
  return refus(503);
}
