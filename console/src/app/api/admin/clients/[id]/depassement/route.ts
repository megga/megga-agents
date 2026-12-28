import { Refus } from "@/lib/agents";
import { atelier } from "@/lib/admin/atelier";
import { estObjet } from "@/lib/admin/champs";
import { garde } from "@/lib/admin/garde";
import { TA } from "@/lib/admin/textes";
import { choixDepassement } from "@/lib/depassement";

// Le choix d'une entreprise pour ses conversations épuisées, noté par MEGGA à sa demande.
export const PUT = garde(
  { droit: "tarifs.regler", client: (p: { id: string }) => p.id, action: "depassement.choisir", detail: (c) => ({ choix: choixDepassement(estObjet(c) ? c.choix : null) }) },
  async ({ params, corps }) => {
    const choix = choixDepassement(estObjet(corps) ? corps.choix : null);
    if (!choix) throw new Refus(400, TA.depassementInvalide);
    return atelier.choisirDepassement(params.id, choix);
  },
);
