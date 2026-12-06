import { atelier } from "@/lib/admin/atelier";
import { detailFiche, lireFiche } from "@/lib/admin/fiche";
import { garde } from "@/lib/admin/garde";

// La fiche de l'entreprise (page Identité) : les champs donnés changent, null ou "" les vide, les autres restent. Rangée dans
// l'atelier hors de la configuration : aucune version, aucun conteneur touché. Les mêmes droits que le pays ; l'atelier rend ses
// refus champ par champ (422). Le journal garde les noms des champs changés, jamais leurs valeurs.
export const PATCH = garde(
  { droit: "clients.creer", client: (p: { id: string }) => p.id, action: "clients.fiche", detail: detailFiche },
  async ({ params, corps }) => atelier.reglerFiche(params.id, lireFiche(corps)),
);
