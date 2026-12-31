import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL, exigerEspace } from "@/lib/accueil";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { demandeRecue } from "@/lib/offres";
import { T } from "@/lib/textes";

// Le forfait que l'entreprise demande à MEGGA (atelier/routes_forfaits.py) : une demande, qui ne change ni son abonnement ni
// son paiement. Au client seul.
type P = { client: string };

export const PUT = garde(
  { droit: DROIT_ACCUEIL, client: (p: P) => p.client, action: "accueil.demande_forfait", detail: (c) => ({ ...(demandeRecue(c) ?? { forfait: null }) }) },
  async ({ acces, params, corps }) => {
    exigerEspace(acces);
    if (!acces.externe) throw new Refus(403, TA.sansDroit);
    const d = demandeRecue(corps);
    if (!d) throw new Refus(400, T.erreurGenerale);
    await accueil.demanderForfait(params.client, d);
    return { demande: true };
  },
);

export const DELETE = garde({ droit: DROIT_ACCUEIL, client: (p: P) => p.client, action: "accueil.demande_retiree" }, async ({ acces, params }) => {
  exigerEspace(acces);
  if (!acces.externe) throw new Refus(403, TA.sansDroit);
  await accueil.retirerDemandeForfait(params.client);
  return { demande: false };
});
