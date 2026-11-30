import { redirect } from "next/navigation";

// Les brouillons vivent dans À valider (Q12 de l'audit) : l'adresse d'avant y mène.
export default async function PageBrouillons() {
  redirect("/clone/a-valider");
}

export const instant = false;
