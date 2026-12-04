import { RefusPorte } from "@/lib/clone";
import { AGENTS_MAX, type AgentVu, agentDe, agentsDe, type Refus } from "@/lib/clone-agents";
import { nomSpecialiste } from "@/lib/clone-specialistes";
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
    if (e.champ === "prenom" || e.champ === "specialite" || e.champ === "image" || e.champ === "couleur") return refus(400, texteDuChamp(e.champ), e.champ);
    return refus(400, TC.erreurChamps);
  }
  if (e.statut === 409 && e.champ === "agents") return refus(409, TC.agents.tropDAgents(AGENTS_MAX), "agents");
  if (e.statut === 401 || e.statut === 404 || e.statut === 409) return refus(e.statut);
  if (e.statut === 413) return refus(413, TC.erreurChamps);
  return refus(503);
}

/** Le corps d'une écriture : 600 000 octets au plus (une image de 400 Ko en base64 et son JSON), relu sans confiance. */
export const POIDS_MAX = 600_000;
export async function corpsBorne(requete: Request): Promise<{ corps: unknown } | Response> {
  if (Number(requete.headers.get("content-length") ?? 0) > POIDS_MAX) return refus(413, TC.erreurChamps);
  const texte = await requete.text().catch(() => "");
  if (texte.length > POIDS_MAX) return refus(413, TC.erreurChamps);
  try {
    return { corps: JSON.parse(texte) as unknown };
  } catch {
    return { corps: null };
  }
}
