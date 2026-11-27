import { redirect } from "next/navigation";

// Les forfaits sont dans Argent (lot D3, modèle Dossiers) : une ancienne adresse y mène. Les formulaires restent ici
// (abonnement.tsx, catalogue.tsx), le dossier d'Argent les reprend.
export default function PageForfaits() {
  redirect("/admin/argent/forfaits");
}
