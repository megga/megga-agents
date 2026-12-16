import { redirect } from "next/navigation";
import { peut, voitReglesAlertes } from "@/lib/admin/acces";
import { gardePage } from "@/lib/admin/garde";

// L'adresse d'avant : les liens des e-mails d'alerte (atelier) y mènent. Ce qui demande un regard est dans Santé
// (06.12.2026) ; sans clients.voir, les règles des alertes dans les Réglages (périmètre complet), sinon la Vue d'ensemble.
export default async function AlertesAvant() {
  const a = await gardePage();
  redirect(peut(a, "clients.voir") ? "/admin/sante" : voitReglesAlertes(a) ? "/admin/reglages/alertes" : "/admin");
}

export const instant = false;
