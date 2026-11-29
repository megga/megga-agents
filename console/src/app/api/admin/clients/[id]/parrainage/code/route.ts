import { Refus } from "@/lib/agents";
import { atelier } from "@/lib/admin/atelier";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TP } from "@/lib/admin/textes-parrainage";

// Suspendre ou rétablir le code de parrainage d'un client ({ suspendu }, docs/parrainage.md) : suspendu, il ne vaut plus pour
// de nouvelles inscriptions et le client ne peut pas en créer un autre. Pour un client du périmètre ; noté au journal.

const suspendu = (c: unknown) => (estObjet(c) && typeof c.suspendu === "boolean" ? c.suspendu : null);

export const PUT = garde(
  { droit: "tarifs.regler", client: (p: { id: string }) => p.id, action: "parrainage.code", detail: (c) => ({ suspendu: suspendu(c) }) },
  async ({ params, corps }) => {
    const s = suspendu(corps);
    if (s === null) throw new Refus(400, TP.suspenduInvalide);
    return atelier.suspendreCodeParrainage(params.id, s);
  },
);
