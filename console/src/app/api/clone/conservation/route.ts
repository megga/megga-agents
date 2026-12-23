import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { type Conservation, estConservation } from "@/lib/clone-conservation";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// La durée de garde des conversations, choisie dans Réglages, Confidentialité, gardée au compte (dans le clone). Réglée au clic
// comme les autres réglages du logiciel (la toile) : la session du titulaire suffit, sans preuve d'identité. À la différence du
// thème, une valeur illisible est une panne : la route ne rend que ce que la porte garde, jamais une valeur de repli.

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });
const rendre = (garde: Conservation) => Response.json({ garde }, { headers: { "cache-control": "no-store" } });

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    const c = await auClone<{ garde?: unknown }>(t.lien.titulaire, "/reglages/conversations", undefined, process.env, 10_000);
    return estConservation(c.garde) ? rendre(c.garde) : refus(503);
  } catch (e) {
    console.error("conservation des conversations :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(503);
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await jsonBorne(requete)) as { garde?: unknown } | null;
  if (!estConservation(c?.garde)) return refus(400, TC.erreurChamps);
  try {
    const r = await auClone<{ garde?: unknown }>(t.lien.titulaire, "/reglages/conversations", { garde: c.garde }, process.env, 10_000, "PUT");
    return estConservation(r.garde) ? rendre(r.garde) : refus(503);
  } catch (e) {
    return refus(e instanceof RefusPorte && e.statut === 400 ? 400 : 503);
  }
}
