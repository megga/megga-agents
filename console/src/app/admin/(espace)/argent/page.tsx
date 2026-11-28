import { gardePage } from "@/lib/admin/garde";
import { DossierMois } from "./mois/dossier";

// L'arrivée dans Argent : sur un grand cadre, le mois en cours s'ouvre à côté de la liste (titré h2, la liste porte le h1) ;
// sur un petit, la liste seule (cadre.tsx).
export default async function PageArgent() {
  const a = await gardePage("couts.voir");
  return <DossierMois a={a} niveau="h2" />;
}

export const instant = false;
