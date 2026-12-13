import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { carteRoutineDe, decisionDe, ETATS_ROUTINE, idProposition } from "@/lib/clone-routines";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";

// La routine dite (06.12.2026) : accepter une routine proposée dans la conversation, telle quelle ou changée sur sa carte
// (l'agent, les jours, l'heure), ou la refuser ; au clic, à l'écran, sans confirmation (un choix), sans preuve récente (comme
// POST /routines de la porte). Seuls la décision, l'agent et la fréquence partent (lib/clone-routines.ts, decisionDe) ; la carte
// relue revient, et remplace l'ancienne à l'écran. Une proposition close ou introuvable le dit (close) : la carte se ferme.

const SANS_CACHE = { "cache-control": "no-store" };
const refus = (statut: number, erreur: string = TC.erreurGenerale, close = false) => Response.json({ erreur, ...(close ? { close: true } : {}) }, { status: statut, headers: SANS_CACHE });

/** Le refus de la porte en mots : le texte de la porte sert à reconnaître le refus, jamais montré tel quel. */
function refusDeLaPorte(e: unknown): Response {
  if (!(e instanceof RefusPorte)) return refus(503);
  const m = e.message;
  if (e.statut === 404) return /agent/.test(m) || e.champ === "agent" ? refus(404, TC.routine.agentIndisponible) : refus(404, TC.routine.fermee, true);
  if (e.statut === 409) {
    if (/close/.test(m)) return refus(409, TC.routine.fermee, true);
    if (/tranch/.test(m)) return refus(409, TC.dejaTraitee);
    if (/trop de routines/.test(m)) return refus(409, TC.routine.pleines);
    if (/double/.test(m)) return refus(409, TC.routine.enDouble);
    if (/agent|indisponible/.test(m)) return refus(409, TC.routine.agentIndisponible);
    return refus(409);
  }
  if (e.statut === 400) {
    if (e.champ === "frequence" || /frequence/.test(m)) return refus(400, TC.routine.datePassee);
    if (e.champ === "agent" || /agent/.test(m)) return refus(400, TC.routine.agentIndisponible);
    return refus(400, TC.erreurChamps);
  }
  if (e.statut === 429) return refus(429, TC.erreurTropDeDemandes);
  return refus(503);
}

export async function POST(requete: Request, { params }: RouteContext<"/api/clone/routines/proposees/[id]">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const id = idProposition((await params).id);
  if (!id) return refus(404, TC.routine.fermee, true);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const d = decisionDe(await requete.json().catch(() => null));
  if (!d) return refus(400, TC.erreurChamps);
  try {
    // La décision attend son tour derrière la tâche en cours du clone : le même délai que l'envoi d'un message.
    const r = await auClone<{ etat?: unknown; carte?: unknown }>(t.lien.titulaire, `/routines/proposees/${id}`, d, process.env, 120_000);
    const etat = ETATS_ROUTINE.find((x) => x === r?.etat);
    const carte = carteRoutineDe(r?.carte);
    // La carte relue doit être celle de la proposition : une autre ne remplacerait rien à l'écran.
    return Response.json({ ...(etat ? { etat } : {}), ...(carte && carte.id === id ? { carte } : {}) }, { headers: SANS_CACHE });
  } catch (e) {
    console.error("routine proposée :", e instanceof RefusPorte ? e.statut : "panne");
    return refusDeLaPorte(e);
  }
}
