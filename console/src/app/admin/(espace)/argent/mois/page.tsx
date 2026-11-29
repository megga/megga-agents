import { gardePage } from "@/lib/admin/garde";
import { DossierMois } from "./dossier";

// Le mois en cours, choisi dans la liste d'Argent.
export default async function PageMois() {
  const a = await gardePage("couts.voir");
  return <DossierMois a={a} niveau="h1" />;
}

export const instant = false;
