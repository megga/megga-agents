import { redirect } from "next/navigation";

// Les forfaits sont dans Argent (lot D3, modèle Dossiers) : une ancienne adresse y mène. Le formulaire de l'abonnement reste ici
// (abonnement.tsx), le dossier d'Argent le reprend.
export default function PageForfaits() {
  redirect("/admin/argent/forfaits");
}
