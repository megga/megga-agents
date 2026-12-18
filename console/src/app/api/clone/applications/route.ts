import { auClone, RefusPorte } from "@/lib/clone";
import { cheminApplications, pageApplications } from "@/lib/clone-applications";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";
import { connection } from "next/server";

// Le catalogue des applications (GET /applications du clone, lot C4.6c), cherché et lu page par page, pour l'écran Applications.
export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  const t = await titulaireDe(requete);
  if (!t) return Response.json({ erreur: TC.erreurGenerale }, { status: 401, headers: { "cache-control": "no-store" } });
  const u = new URL(requete.url);
  try {
    const r = await auClone<unknown>(t.lien.titulaire, cheminApplications(u.searchParams.get("recherche"), u.searchParams.get("curseur")));
    return Response.json(pageApplications(r), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("applications du clone :", e instanceof RefusPorte ? e.statut : "panne");
    return Response.json({ erreur: TC.erreurGenerale }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
