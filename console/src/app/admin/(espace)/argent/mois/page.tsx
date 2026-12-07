import { redirect } from "next/navigation";
import { gardePage } from "@/lib/admin/garde";

// L'adresse d'avant du mois en cours : le mois est désormais l'arrivée d'Argent (/admin/argent).
export default async function PageMois() {
  await gardePage();
  redirect("/admin/argent");
}

export const instant = false;
