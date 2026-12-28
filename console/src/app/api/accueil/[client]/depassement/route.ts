import { Refus } from "@/lib/agents";
import { accueil, DROIT_ACCUEIL, exigerEspace } from "@/lib/accueil";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { choixDepassement } from "@/lib/depassement";

// Ce qui se passe quand les conversations du mois sont épuisées (atelier/depassement.py) : le paiement à l'usage ou l'arrêt
// de l'agent. Au client seul : l'équipe de MEGGA a son geste dans l'admin.
export const PUT = garde(
  { droit: DROIT_ACCUEIL, client: (p: { client: string }) => p.client, action: "accueil.depassement", detail: (c) => ({ choix: choixDepassement(estObjet(c) ? c.choix : null) }) },
  async ({ acces, params, corps }) => {
    exigerEspace(acces);
    if (!acces.externe) throw new Refus(403, TA.sansDroit);
    const choix = choixDepassement(estObjet(corps) ? corps.choix : null);
    if (!choix) throw new Refus(400, TA.depassementInvalide);
    return accueil.choisirDepassement(params.client, choix);
  },
);
