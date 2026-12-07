import { redirect } from "next/navigation";
import { gardePage } from "@/lib/admin/garde";

// L'adresse d'avant du parrainage des entreprises : il vit désormais dans Argent (toile Console MEGGA, Argent.dc.html).
export default async function PageParrainagePayants() {
  await gardePage("couts.voir");
  redirect("/admin/argent/parrainage");
}

export const instant = false;
