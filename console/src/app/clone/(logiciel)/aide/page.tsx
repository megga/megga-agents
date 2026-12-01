import { redirect } from "next/navigation";

// Aide est une section des Réglages (lot 5 de l'audit) : l'adresse d'avant y mène.
export default async function PageAide() {
  redirect("/clone/reglages/aide");
}

export const instant = false;
