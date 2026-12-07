import { atelier } from "@/lib/admin/atelier";
import { exiger } from "@/lib/admin/acces";
import { detailFiche, lireFiche } from "@/lib/admin/fiche";
import { garde } from "@/lib/admin/garde";

// La fiche de l'entreprise (page Identité) : les champs donnés changent, null ou "" les vide, les autres restent. Rangée dans
// l'atelier hors de la configuration : aucune version, aucun conteneur touché. Les mêmes droits que le pays ; changer la devise
// effective est un geste sur l'argent, qui demande en plus tarifs.regler (l'atelier la fige dès un paiement, 409). L'atelier
// rend ses refus champ par champ (422). Le journal garde les noms des champs changés et la devise, jamais les autres valeurs.
export const PATCH = garde(
  { droit: "clients.creer", client: (p: { id: string }) => p.id, action: "clients.fiche", detail: detailFiche },
  async ({ acces, params, corps }) => {
    const fiche = lireFiche(corps);
    if ("devise" in fiche && fiche.devise !== (await atelier.client(params.id)).devise) exiger(acces, "tarifs.regler");
    return atelier.reglerFiche(params.id, fiche);
  },
);
