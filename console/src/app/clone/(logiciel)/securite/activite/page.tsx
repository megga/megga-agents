import { redirect } from "next/navigation";

// Activité et appareils est une page de Compte et sécurité, dans les Réglages (lot 5 de l'audit) : l'adresse d'avant y mène.
export default async function PageActivite() {
  redirect("/clone/reglages/compte/activite");
}

export const instant = false;
