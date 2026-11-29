import { retourCompte } from "@/lib/clone-retour";

// Le retour de l'écran d'accord de Microsoft (lot C4.5 du clone) : l'adresse déclarée dans l'application de MEGGA chez
// Microsoft Entra ; lib/clone-retour.ts.
export function GET(requete: Request): Promise<Response> {
  return retourCompte(requete, "microsoft");
}
