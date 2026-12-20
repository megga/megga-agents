import { auClone, RefusPorte } from "@/lib/clone";
import { serveur } from "@/lib/clone-outils";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Les serveurs d'outils du catalogue (lot C4.6a du clone), branchés ou non, pour l'écran Mes comptes.
export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return Response.json({ erreur: TC.erreurGenerale }, { status: 401, headers: { "cache-control": "no-store" } });
  try {
    const l = await auClone<unknown[]>(t.lien.titulaire, "/outils");
    return Response.json((Array.isArray(l) ? l : []).map(serveur), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("outils du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return Response.json({ erreur: TC.erreurGenerale }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
