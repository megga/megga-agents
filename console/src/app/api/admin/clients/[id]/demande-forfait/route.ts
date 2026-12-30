import { atelier } from "@/lib/admin/atelier";
import { garde } from "@/lib/admin/garde";

// Écarter le forfait demandé par une entreprise, sans changer son abonnement. Régler le forfait demandé y répond tout seul.
export const DELETE = garde({ droit: "tarifs.regler", client: (p: { id: string }) => p.id, action: "demande_forfait.ecarter" }, async ({ params }) => {
  await atelier.ecarterDemandeForfait(params.id);
  return { demande: false };
});
