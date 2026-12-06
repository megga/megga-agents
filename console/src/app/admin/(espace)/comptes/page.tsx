import { redirect } from "next/navigation";
import { peut } from "@/lib/admin/acces";
import { gardePage } from "@/lib/admin/garde";

// L'adresse d'avant le lot D5 : les comptes sont fondus dans le dossier qui les tient (l'onglet Accès d'un client) ; sans
// clients.voir, la vue d'ensemble, comme pour l'adresse d'un compte (maisonDuCompte).
export default async function AvantD5() {
  redirect(peut(await gardePage("comptes.voir"), "clients.voir") ? "/admin/entreprises" : "/admin");
}

export const instant = false;
