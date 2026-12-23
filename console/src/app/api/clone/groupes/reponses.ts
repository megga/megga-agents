import { RefusPorte } from "@/lib/clone";
import { dissocieDe, groupesDe, type Refus } from "@/lib/clone-groupes";
import { TC } from "@/lib/textes-clone";
import { refus, refusDeLaPorte as refusDesAgents } from "../agents/reponses";

// Ce que les routes des groupes rendent au navigateur : la liste relue champ par champ, ou un refus avec un texte général. Un nom
// déjà pris (409) dit quel groupe le porte.

const SANS_CACHE = { "cache-control": "no-store" };

export const rendreGroupes = (v: unknown, statut = 200): Response => {
  const groupes = groupesDe(v);
  return groupes ? Response.json({ groupes }, { status: statut, headers: SANS_CACHE }) : refus(502);
};

/** Après une dissociation : la liste, et le groupe parti, pour l'annuler. */
export const rendreDissocie = (v: unknown): Response => {
  const groupes = groupesDe(v);
  const dissocie = dissocieDe(v);
  return groupes && dissocie ? Response.json({ groupes, dissocie }, { headers: SANS_CACHE }) : refus(502);
};

/** Un refus relu avant la porte. */
export const refusAvant = (r: Refus): Response => refus(400, TC.erreurChamps, r.champ);

/** Les champs qu'un refus 400 ou 404 de la porte peut nommer au navigateur. */
const CHAMPS = ["nom", "membres", "groupe", "place", "rang", "id"];

/** Un refus de la porte : 409 avec son champ, et le groupe qui a le nom ; 400 et 404 avec le leur ; sinon comme pour les agents. */
export function refusDeLaPorte(e: unknown): Response {
  if (e instanceof RefusPorte && (e.statut === 400 || e.statut === 404)) return refus(e.statut, e.statut === 400 ? TC.erreurChamps : TC.erreurGenerale, CHAMPS.find((c) => c === e.champ));
  if (!(e instanceof RefusPorte) || e.statut !== 409) return refusDesAgents(e);
  return Response.json({ erreur: TC.erreurGenerale, champ: e.champ, groupe: e.groupe }, { status: 409, headers: SANS_CACHE });
}
