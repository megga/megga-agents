import { redirect } from "next/navigation";

// L'adresse d'avant le lot D5 : l'installation d'un client est dans son dossier (l'onglet Installation).
export default function AvantD5() {
  redirect("/admin/entreprises");
}
