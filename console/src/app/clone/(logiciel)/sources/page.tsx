import { redirect } from "next/navigation";

// Mes sources vivent sur la page de Gmail, dans les Réglages, Applications (Q12 de l'audit) : l'adresse d'avant y mène.
export default async function PageSources() {
  redirect("/clone/reglages/applications/gmail");
}

export const instant = false;
