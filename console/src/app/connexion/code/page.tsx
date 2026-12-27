import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { session } from "@/lib/auth";
import { TC } from "@/lib/textes-clone";
import { Code } from "./code";

export const metadata: Metadata = { title: { absolute: TC.onboarding.titreOnglet(TC.codeTitre) } };

// La fin d'une connexion avec double authentification : le code de l'application, ou un code de secours. Better Auth garde
// l'étape en cours dans un cookie signé : sans elle, la vérification échoue et la connexion est à refaire.
export default async function PageCode() {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  // Une session déjà ouverte (le code a été donné) : « / » mène où il faut.
  if (await session()) redirect("/");
  return <Code />;
}

export const instant = false;
