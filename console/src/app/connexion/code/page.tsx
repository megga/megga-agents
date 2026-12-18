import { redirect } from "next/navigation";
import Link from "next/link";
import { EntreeClone } from "@/components/clone/entree";
import { session } from "@/lib/auth";
import { TC } from "@/lib/textes-clone";
import { Code } from "./code";
import { connection } from "next/server";

// La fin d'une connexion avec double authentification : le code de l'application, ou un code de secours. Better Auth garde
// l'étape en cours dans un cookie signé : sans elle, la vérification échoue et la connexion est à refaire.
export default async function PageCode() {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  // Une session déjà ouverte (le code a été donné) : « / » mène où il faut.
  if (await session()) redirect("/");
  return (
    <EntreeClone
      scene="code"
      titre={TC.codeTitre}
      bas={
        <Link href="/connexion" className="font-medium text-ink no-underline hover:underline">
          {TC.seConnecter}
        </Link>
      }
    >
      <Code />
    </EntreeClone>
  );
}

export const instant = false;
