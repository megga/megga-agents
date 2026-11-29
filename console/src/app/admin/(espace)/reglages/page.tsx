import { gardePage } from "@/lib/admin/garde";
import { DossierCompte } from "./dossiers";

// L'arrivée dans les Réglages : sur un grand cadre, Mon compte s'ouvre à côté de la liste (titré h2, la liste porte le h1) ; sur
// un petit, la liste seule (cadre.tsx).
export default async function PageReglages() {
  return <DossierCompte a={await gardePage()} niveau="h2" />;
}

export const instant = false;
