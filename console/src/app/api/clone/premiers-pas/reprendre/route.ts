import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { titulaireDuCompte } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";

// « Réessayer » à l'écran 7 bis (lot 6) : la construction repart de l'étape en échec (POST /accueil/reprendre).

const refus = (statut: number) => Response.json({ erreur: TC.erreurGenerale }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDuCompte(requete);
  if (!t) return refus(401);
  try {
    await auClone(t.lien.titulaire, "/accueil/reprendre", {});
  } catch (e) {
    // Plus rien en échec (un autre onglet a déjà relancé) : l'écran relit la construction.
    if (!(e instanceof RefusPorte && e.statut === 409)) {
      console.error("reprise de la construction :", e instanceof RefusPorte ? e.statut : "panne");
      return refus(503);
    }
  }
  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}
