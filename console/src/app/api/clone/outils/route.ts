import { retourOutils } from "@/lib/clone-retour";

// Le retour de l'écran de connexion d'un éditeur du catalogue (lot C4.6b du clone) : l'adresse que le clone déclare en
// s'enregistrant chez lui ; lib/clone-retour.ts.
export function GET(requete: Request): Promise<Response> {
  return retourOutils(requete);
}
