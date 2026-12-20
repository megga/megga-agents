import { redirect } from "next/navigation";
import { peut } from "@/lib/admin/acces";
import { gardePage } from "@/lib/admin/garde";

// L'adresse des e-mails d'alerte envoyés avant le 18.12.2026 (atelier/alertes.py mène depuis à /admin/sante) : Santé pour
// qui voit les clients, la Vue d'ensemble sinon.
export default async function AlertesAvant() {
  const a = await gardePage();
  redirect(peut(a, "clients.voir") ? "/admin/sante" : "/admin");
}

export const instant = false;
