import { redirect } from "next/navigation";

// L'autonomie est une section des Réglages (lot 5 de l'audit) : l'adresse d'avant y mène.
export default async function PageAutonomie() {
  redirect("/clone/reglages/autonomie");
}

export const instant = false;
