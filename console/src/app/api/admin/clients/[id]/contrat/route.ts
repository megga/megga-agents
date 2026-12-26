import { Refus } from "@/lib/agents";
import { atelier } from "@/lib/admin/atelier";
import { estObjet } from "@/lib/admin/champs";
import { lireVus } from "@/lib/admin/facturation";
import { garde } from "@/lib/admin/garde";
import { TE } from "@/lib/admin/textes-entreprises";

// Le contrat d'une entreprise au palier Entreprise et l'abonnement qui le porte, écrits ensemble ; l'atelier les valide et fixe
// la devise. { vu: { prix, mise_en_service } } : les montants que la fenêtre a montrés, quand Stripe encaisse déjà ; l'atelier
// refuse s'il en calcule d'autres. Le journal garde le moyen de paiement et le rythme, jamais un montant.
export const PUT = garde(
  {
    droit: "tarifs.regler",
    client: (p: { id: string }) => p.id,
    action: "contrat.regler",
    detail: (corps) => {
      const c = estObjet(corps) && estObjet(corps.contrat) ? corps.contrat : {};
      const a = estObjet(corps) && estObjet(corps.abonnement) ? corps.abonnement : {};
      return {
        paiement: c.paiement === "facture" || c.paiement === "carte" ? c.paiement : null,
        rythme: a.rythme === "mensuel" || a.rythme === "annuel" ? a.rythme : null,
      };
    },
  },
  async ({ params, corps }) => {
    if (!estObjet(corps) || !estObjet(corps.contrat) || !estObjet(corps.abonnement)) throw new Refus(400, TE.contratInvalide);
    return atelier.reglerContrat(params.id, { contrat: corps.contrat, abonnement: corps.abonnement }, lireVus(corps.vu));
  },
);
