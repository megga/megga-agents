import { redirect } from "next/navigation";

// Utilisation est une section des Réglages (lot 5 de l'audit) : l'adresse d'avant y mène.
export default async function PageUtilisation() {
  redirect("/clone/reglages/utilisation");
}

export const instant = false;
