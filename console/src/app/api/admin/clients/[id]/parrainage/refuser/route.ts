import { atelier } from "@/lib/admin/atelier";
import { garde } from "@/lib/admin/garde";

// Refuser le parrainage d'un client filleul encore inscrit (docs/parrainage.md) : personne ne sera crédité. L'atelier refuse
// (409) un parrainage déjà payé. Pour un client du périmètre ; noté au journal.

export const POST = garde(
  { droit: "tarifs.regler", client: (p: { id: string }) => p.id, action: "parrainage.refuser", detail: () => null },
  async ({ params }) => atelier.refuserParrainage(params.id),
);
