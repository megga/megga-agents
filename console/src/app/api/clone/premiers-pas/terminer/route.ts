import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { titulaireDuCompte } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";

// La construction finie (lot O7) : l'onboarding est fini (POST /accueil/terminer), « Votre essai » ou le logiciel s'ouvre.
// Rejouable.

const refus = (statut: number) => Response.json({ erreur: TC.erreurGenerale }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDuCompte(requete);
  if (!t) return refus(401);
  try {
    await auClone(t.lien.titulaire, "/accueil/terminer", {});
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("fin de l'onboarding :", e instanceof RefusPorte ? e.statut : "panne");
    return refus(e instanceof RefusPorte && e.statut === 409 ? 409 : 503);
  }
}
