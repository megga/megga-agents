import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";

// Débrancher Google (lot C2.4) : la porte retire l'autorisation chez Google, par le relais, puis efface les jetons. La
// réponse dit si Google l'a confirmé. Le titulaire confirme le geste à l'écran avant cet appel.

const refus = (statut: number) => Response.json({ erreur: TC.erreurGenerale }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    const r = await auClone<{ revoque?: boolean }>(t.lien.titulaire, "/comptes/google", undefined, process.env, 20_000, "DELETE");
    return Response.json({ revoque: r.revoque === true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return refus(e instanceof RefusPorte && e.statut === 400 ? 400 : 503);
  }
}
