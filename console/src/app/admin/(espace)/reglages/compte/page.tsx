import { gardePage } from "@/lib/admin/garde";
import { DossierCompte } from "../dossiers";

// Mon compte, choisi dans la liste des Réglages : ouvert à tout membre en cours, sans droit particulier.
export default async function PageMonCompte() {
  return <DossierCompte a={await gardePage()} niveau="h1" />;
}

export const instant = false;
