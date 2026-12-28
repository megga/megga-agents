import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL, exigerEspace } from "@/lib/accueil";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { choixRecu } from "@/lib/depassement";

// Ce qui se passe quand les conversations du mois sont épuisées (atelier/depassement.py) : le paiement à l'usage ou l'arrêt
// de l'agent. Au client seul : l'équipe de MEGGA a son geste dans l'admin.
export const PUT = garde(
  { droit: DROIT_ACCUEIL, client: (p: { client: string }) => p.client, action: "accueil.depassement", detail: (c) => ({ ...(choixRecu(c) ?? { choix: null }) }) },
  async ({ acces, params, corps }) => {
    exigerEspace(acces);
    if (!acces.externe) throw new Refus(403, TA.sansDroit);
    const choix = choixRecu(corps);
    if (!choix) throw new Refus(400, TA.depassementInvalide);
    return accueil.choisirDepassement(params.client, choix);
  },
);
