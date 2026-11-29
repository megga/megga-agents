import { redirect } from "next/navigation";

// L'adresse d'avant le lot D4 : les invitations et les rôles sont dans la liste de l'Équipe, chacun en dossier.
export default function AvantD4() {
  redirect("/admin/equipe");
}
