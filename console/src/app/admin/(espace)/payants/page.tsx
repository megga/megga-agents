import { redirect } from "next/navigation";

// Les clients payants sont dans Argent, dossier du mois en cours (lot D3, modèle Dossiers) : une ancienne adresse y mène.
export default function PagePayants() {
  redirect("/admin/argent/mois");
}
