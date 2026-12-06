import { gardePage } from "@/lib/admin/garde";

// L'arrivée dans l'Équipe : le tableau seul (la mise en page) ; aucune fiche ne s'ouvre d'office.
export default async function PageEquipe() {
  await gardePage("equipe.gerer");
  return null;
}

export const instant = false;
