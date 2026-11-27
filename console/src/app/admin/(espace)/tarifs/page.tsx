import { redirect } from "next/navigation";

// Les tarifs sont dans Argent (lot D3, modèle Dossiers) : une ancienne adresse y mène.
export default function PageTarifs() {
  redirect("/admin/argent/tarifs");
}
