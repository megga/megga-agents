import { redirect } from "next/navigation";

// Mon portrait est une section des Réglages (lot 5 de l'audit) : l'adresse d'avant y mène.
export default async function PagePortrait() {
  redirect("/clone/reglages/portrait");
}

export const instant = false;
