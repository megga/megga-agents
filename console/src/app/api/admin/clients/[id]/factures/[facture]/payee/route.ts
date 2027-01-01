import { Refus } from "@/lib/agents";
import { atelier } from "@/lib/admin/atelier";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// Un virement reçu : la facture passe payée chez Stripe. L'atelier vérifie qu'elle est bien à cette entreprise.
type P = { id: string; facture: string };

export const POST = garde(
  { droit: "tarifs.regler", client: (p: P) => p.id, action: "facture.payee", detail: (_c, p) => ({ facture: /^in_[A-Za-z0-9]{1,90}$/.test(p.facture) ? p.facture : null }) },
  async ({ params }) => {
    if (!/^in_[A-Za-z0-9]{1,90}$/.test(params.facture)) throw new Refus(404, TA.introuvable);
    return atelier.noterPayee(params.id, params.facture);
  },
);
