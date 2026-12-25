import { Refus } from "@/lib/agents";
import { atelier } from "@/lib/admin/atelier";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// Arrête l'encaissement chez Stripe, à la fin de la période déjà facturée ou tout de suite. L'agent, lui, continue de répondre.
const quand = (corps: unknown) => (estObjet(corps) && (corps.quand === "fin" || corps.quand === "maintenant") ? corps.quand : null);

export const POST = garde(
  { droit: "tarifs.regler", client: (p: { id: string }) => p.id, action: "stripe.resilier", detail: (corps) => ({ quand: quand(corps) }) },
  async ({ params, corps }) => {
    const q = quand(corps);
    if (!q) throw new Refus(400, TA.abonnementInvalide);
    return atelier.resilier(params.id, { quand: q });
  },
);
