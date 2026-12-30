import { connection } from "next/server";
import { auClone } from "@/lib/clone";
import { idAgent } from "@/lib/clone-agents";
import { savoirFaireDe } from "@/lib/clone-savoir-faire";
import { titulaireDe } from "@/lib/clone-session";
import { refus, refusDeLaPorte } from "../../reponses";

// Ce que sait faire un agent du titulaire, le clone compris (GET /agents/:id/workflows de la porte), avec les mots de la
// console et le prix de chacun en crédits.

export async function GET(requete: Request, { params }: RouteContext<"/api/clone/agents/[id]/savoir-faire">): Promise<Response> {
  await connection(); // à la requête seulement
  const id = idAgent((await params).id);
  if (!id) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return Response.json(savoirFaireDe(await auClone<unknown>(t.lien.titulaire, `/agents/${id}/workflows`)), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return refusDeLaPorte(e);
  }
}
