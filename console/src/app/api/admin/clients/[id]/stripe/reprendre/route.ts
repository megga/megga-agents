import { atelier } from "@/lib/admin/atelier";
import { garde } from "@/lib/admin/garde";

// Annule une résiliation prévue pour la fin de la période : l'abonnement continue, au même prix.
export const POST = garde({ droit: "tarifs.regler", client: (p: { id: string }) => p.id, action: "stripe.reprendre" }, async ({ params }) =>
  atelier.reprendreAbonnement(params.id),
);
