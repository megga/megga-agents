import { redirect } from "next/navigation";
import { gardePage } from "@/lib/admin/garde";

// L'adresse d'avant du parrainage des clones : il vit désormais dans Argent, côté Clones (toile Console MEGGA, Argent.dc.html).
export default async function PageParrainageClones() {
  await gardePage("clones.voir");
  redirect("/admin/argent/parrainage?qui=clones");
}

export const instant = false;
