import { atelier } from "@/lib/admin/atelier";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";

// Ouvre l'abonnement payé sur facture : Stripe envoie une facture par période au responsable, à payer sous l'échéance (celle du
// contrat ; sinon { echeance_jours }). L'atelier garantit qu'un seul abonnement s'ouvre. Le journal garde l'échéance choisie.
const echeance = (corps: unknown) => (estObjet(corps) && Number.isInteger(corps.echeance_jours) ? { echeance_jours: corps.echeance_jours } : {});

export const POST = garde(
  { droit: "tarifs.regler", client: (p: { id: string }) => p.id, action: "stripe.facturer", detail: echeance },
  async ({ params, corps }) => atelier.facturer(params.id, echeance(corps)),
);
