import { redirect } from "next/navigation";

// L'adresse d'avant le lot D4 : les rôles sont un onglet du tableau de l'Équipe.
export default function AvantD4() {
  redirect("/admin/equipe?vue=roles");
}
