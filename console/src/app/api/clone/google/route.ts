import { retourCompte } from "@/lib/clone-retour";

// Le retour de l'écran de consentement de Google (lot C2.3) : lib/clone-retour.ts.
export function GET(requete: Request): Promise<Response> {
  return retourCompte(requete, "google");
}
