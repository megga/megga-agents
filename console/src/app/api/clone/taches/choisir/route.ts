import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { choixDe } from "@/lib/clone-choix";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";

// La réponse du titulaire à une question à choix du clone, ou d'un agent, posée dans la conversation : au clic, à l'écran, sans
// confirmation (un choix), sans preuve récente (comme un message). Seuls la demande, le rang de la question et le numéro de
// l'option partent (lib/clone-choix.ts, choixDe). La demande repart ensuite d'elle-même chez le clone, et sa suite rejoint la
// conversation. Une question close ou introuvable le dit (close) ; un clone ou un agent au repos refuse, et la question reste
// ouverte.

const SANS_CACHE = { "cache-control": "no-store" };
const refus = (statut: number, erreur: string = TC.erreurGenerale, close = false) => Response.json({ erreur, ...(close ? { close: true } : {}) }, { status: statut, headers: SANS_CACHE });

/** Pourquoi un clone arrêté ne prend pas la réponse (clone/src/titulaire/reprise.ts, arret). */
const ARRETS: Record<string, string> = { coupure: TC.cloneCoupe, pause: TC.enPause, attente: TC.choix.cloneAttend, jour: TC.limiteDuJour };

/** Le refus de la porte en mots : le texte de la porte sert à reconnaître le refus, jamais montré tel quel. */
function refusDeLaPorte(e: unknown): Response {
  if (!(e instanceof RefusPorte)) return refus(503);
  const m = e.message;
  if (e.statut === 404) return refus(404, TC.choix.fermee, true);
  if (e.statut === 409) {
    if (m === "question close") return refus(409, TC.choix.fermee, true);
    if (m === "agent en pause") return refus(409, TC.choix.agentEnPause);
    if (m === "agent archivé") return refus(409, TC.choix.agentArchive);
    const arret = /^clone arrêté : (\w+)$/.exec(m)?.[1];
    return refus(409, arret && Object.hasOwn(ARRETS, arret) ? ARRETS[arret] : TC.erreurGenerale);
  }
  if (e.statut === 400) return refus(400, TC.erreurChamps);
  if (e.statut === 401) return refus(401);
  if (e.statut === 429) return refus(429, TC.erreurTropDeDemandes);
  return refus(503);
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = choixDe(await jsonBorne(requete));
  if (!c) return refus(400, TC.erreurChamps);
  try {
    await auClone<unknown>(t.lien.titulaire, "/taches/choisir", c);
    return Response.json({ ok: true }, { headers: SANS_CACHE });
  } catch (e) {
    console.error("question à choix :", e instanceof RefusPorte ? e.statut : "panne");
    return refusDeLaPorte(e);
  }
}
