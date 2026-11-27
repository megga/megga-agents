import { redirect } from "next/navigation";

// L'adresse d'avant le lot D5 : les comptes sont fondus dans le dossier qui les tient (l'onglet Accès d'un client).
export default function AvantD5() {
  redirect("/admin/clients");
}
