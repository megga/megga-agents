import { Refus } from "@/lib/agents";
import { atelier } from "@/lib/admin/atelier";
import { peutReglerTarifs } from "@/lib/admin/acces";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";

// La marge et les taux de change du paiement à l'usage, pour toutes les entreprises ; l'atelier les valide. Le journal n'en
// garde aucun chiffre, comme pour les tarifs.
export const PUT = garde({ droit: "tarifs.regler", action: "depassement.regler" }, async ({ acces, corps }) => {
  if (!peutReglerTarifs(acces)) throw new Refus(403, TA.sansDroit);
  if (!estObjet(corps)) throw new Refus(400, TA.depassementInvalide);
  return atelier.reglerDepassement(corps);
});
