import { gardePage } from "@/lib/admin/garde";
import { DossierApparence } from "../dossiers";

// Apparence, choisie dans la liste des Réglages : le thème de l'admin dans ce navigateur, ouvert à tout membre.
export default async function PageApparence() {
  await gardePage();
  return <DossierApparence />;
}

export const instant = false;
