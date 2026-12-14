import { redirect } from "next/navigation";
import { voitReglesAlertes } from "@/lib/admin/acces";
import { gardePage } from "@/lib/admin/garde";

// L'adresse d'avant le lot D5 : les règles des alertes sont dans les Réglages (pour un périmètre complet) ; les alertes d'un
// client, dans son dossier, et la liste des Clients met les soucis en tête.
export default async function AvantD5() {
  redirect(voitReglesAlertes(await gardePage()) ? "/admin/reglages/alertes" : "/admin/entreprises");
}

export const instant = false;
