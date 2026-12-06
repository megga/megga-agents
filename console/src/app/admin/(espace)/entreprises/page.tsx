import { redirect } from "next/navigation";
import { gardePage } from "@/lib/admin/garde";

// Entreprises (toile Console MEGGA) : l'adresse de la barre ; l'écran n'est pas encore migré, elle mène aux Clients d'ici là.
// Le lot de l'écran Entreprises remplace cette page.
export default async function PageEntreprises() {
  await gardePage("clients.voir");
  redirect("/admin/clients");
}

export const instant = false;
