import { redirect } from "next/navigation";
import { CarteClone } from "@/components/clone/carte";
import { session } from "@/lib/auth";
import { TC } from "@/lib/textes-clone";
import { Code } from "./code";

// La fin d'une connexion avec double authentification : le code de l'application, ou un code de secours. Better Auth garde
// l'étape en cours dans un cookie signé : sans elle, la vérification échoue et la connexion est à refaire.
export default async function PageCode() {
  // Une session déjà ouverte (le code a été donné) : « / » mène où il faut.
  if (await session()) redirect("/");
  return (
    <CarteClone titre={TC.codeTitre}>
      <Code />
    </CarteClone>
  );
}

export const instant = false;
