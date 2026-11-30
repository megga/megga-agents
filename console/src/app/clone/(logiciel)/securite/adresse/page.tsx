import { redirect } from "next/navigation";

// Changer d'e-mail est une page de Compte et sécurité, dans les Réglages (lot 5 de l'audit) : l'adresse d'avant y mène.
export default async function PageChangerAdresse() {
  redirect("/clone/reglages/compte/adresse");
}

export const instant = false;
