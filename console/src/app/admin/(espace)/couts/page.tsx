import { redirect } from "next/navigation";

// Les coûts sont dans Argent, dossier du mois en cours (lot D3) : une ancienne adresse y mène.
export default function PageCouts() {
  redirect("/admin/argent/mois");
}
