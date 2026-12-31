import { RefusPorte } from "@/lib/clone";
import { AGENTS_MAX, type AgentVu, agentDe, agentsDe, type Refus } from "@/lib/clone-agents";
import { nomSpecialiste } from "@/lib/clone-specialistes";
import { lireJson } from "@/lib/corps-borne";
import { avecPlace } from "@/lib/corps-en-vol";
import { TC } from "@/lib/textes-clone";

// Ce que les routes des agents rendent au navigateur : un agent ou la liste relus champ par champ (le nom français d'un
// spécialiste à la place de celui de la porte), ou un refus avec son texte, jamais celui de la porte.

const SANS_CACHE = { "cache-control": "no-store" };

export const rendreAgent = (v: unknown, statut = 200): Response => {
  const a = agentDe(v, nomSpecialiste);
  return a ? Response.json(a, { status: statut, headers: SANS_CACHE }) : refus(502);
};
export const rendreAgents = (v: unknown): Response => Response.json(agentsDe(v, nomSpecialiste) satisfies AgentVu[], { headers: SANS_CACHE });

/** Le texte d'un champ refusé. */
function texteDuChamp(champ: string | undefined): string {
  if (champ === "prenom") return TC.agents.prenomRefuse;
  if (champ === "specialite") return TC.agents.specialiteRefusee;
  if (champ === "image") return TC.agents.imageRefusee;
  return TC.erreurGenerale;
}

export const refus = (statut: number, erreur: string = TC.erreurGenerale, champ?: string): Response =>
  Response.json(champ ? { erreur, champ } : { erreur }, { status: statut, headers: SANS_CACHE });

/** Un refus relu avant la porte. */
export const refusAvant = (r: Refus): Response => refus(400, texteDuChamp(r.champ), r.champ);

/**
 * Un refus de la porte, au plus juste : un champ refusé (400 avec son texte, ou le texte des champs), trop d'agents (409), un
 * agent introuvable (404), un corps trop lourd (413), une session refusée (401 : l'écran dit « Session expirée ») ; une panne
 * sinon (503).
 */
export function refusDeLaPorte(e: unknown): Response {
  if (!(e instanceof RefusPorte)) return refus(503);
  if (e.statut === 400) {
    if (e.champ === "prenom" || e.champ === "specialite" || e.champ === "image" || e.champ === "couleur" || e.champ === "voix") return refus(400, texteDuChamp(e.champ), e.champ);
    return refus(400, TC.erreurChamps);
  }
  if (e.statut === 409 && e.champ === "agents") return refus(409, TC.agents.tropDAgents(AGENTS_MAX), "agents");
  if (e.statut === 401 || e.statut === 404 || e.statut === 409) return refus(e.statut);
  if (e.statut === 413) return refus(413, TC.erreurChamps);
  return refus(503);
}

/**
 * Le corps d'une écriture (ECRITURE_MAX octets au plus), que `traiter` relit sans confiance ; illisible, `illisible` répond, ou
 * `traiter` reçoit null. Un gros corps tient une place du titulaire jusqu'à la fin du traitement (lib/corps-en-vol.ts) ; sans
 * place, il n'est pas lu.
 */
export async function corpsBorne(
  requete: Request,
  titulaire: string,
  traiter: (corps: unknown) => Promise<Response>,
  illisible: () => Response | Promise<Response> = () => traiter(null),
): Promise<Response> {
  const r = await avecPlace("ecritures", titulaire, requete, async ({ max, delais }) => {
    const lu = await lireJson(requete, max, delais);
    if (lu === "trop") return refus(413, TC.erreurChamps);
    return lu ? traiter(lu.corps) : illisible();
  });
  return r ?? refus(503);
}
