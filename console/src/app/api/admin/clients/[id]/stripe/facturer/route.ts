import { Refus } from "@/lib/agents";
import { atelier } from "@/lib/admin/atelier";
import { estObjet } from "@/lib/admin/champs";
import { lireVus } from "@/lib/admin/facturation";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// Ouvre l'abonnement payé sur facture : Stripe envoie une facture par période au responsable, à payer sous l'échéance (celle du
// contrat ; sinon { echeance_jours }). { prix, mise_en_service, courriel } : ce que la fenêtre a montré ; l'atelier refuse s'il
// enverrait autre chose, ou ailleurs, et garantit qu'un seul abonnement s'ouvre. Le journal ne garde que l'échéance choisie.
const echeance = (corps: unknown) => (estObjet(corps) && Number.isInteger(corps.echeance_jours) ? { echeance_jours: corps.echeance_jours } : {});

export const POST = garde(
  { droit: "tarifs.regler", client: (p: { id: string }) => p.id, action: "stripe.facturer", detail: echeance },
  async ({ params, corps }) => {
    const { prix, mise_en_service } = lireVus(corps);
    const courriel = estObjet(corps) && typeof corps.courriel === "string" ? corps.courriel : null;
    if (prix === undefined || mise_en_service === undefined || !courriel) throw new Refus(400, TA.abonnementInvalide);
    return atelier.facturer(params.id, { ...echeance(corps), prix, mise_en_service, courriel });
  },
);
