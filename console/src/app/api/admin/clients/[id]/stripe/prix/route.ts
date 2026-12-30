import { Refus } from "@/lib/agents";
import { atelier } from "@/lib/admin/atelier";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// Le prix du forfait a changé depuis : l'abonnement que Stripe encaisse passe au prix d'aujourd'hui. { prix } : le montant que
// l'écran a montré ; l'atelier refuse s'il en calcule un autre. Le journal n'en garde rien.
export const POST = garde(
  { droit: "tarifs.regler", client: (p: { id: string }) => p.id, action: "stripe.prix" },
  async ({ params, corps }) => {
    const prix = estObjet(corps) ? corps.prix : null;
    if (typeof prix !== "number" || !Number.isFinite(prix)) throw new Refus(400, TA.abonnementInvalide);
    return atelier.appliquerPrix(params.id, { prix });
  },
);
