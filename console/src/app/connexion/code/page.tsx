import { CarteClone } from "@/components/clone/carte";
import { TC } from "@/lib/textes-clone";
import { Code } from "./code";

// La fin d'une connexion avec double authentification : le code de l'application, ou un code de secours. Better Auth garde
// l'étape en cours dans un cookie signé : sans elle, la vérification échoue et la connexion est à refaire.
export default function PageCode() {
  return (
    <CarteClone titre={TC.codeTitre}>
      <Code />
    </CarteClone>
  );
}
