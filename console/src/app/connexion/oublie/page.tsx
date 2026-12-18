import { redirect } from "next/navigation";
import { session } from "@/lib/auth";
import { cloneBranche } from "@/lib/clone";
import { entetes, surApp } from "@/lib/hotes";
import { Oubli } from "./oubli";
import { connection } from "next/server";

// Le mot de passe oublié d'un clone (docs/clone-agent/24, étape 4) : sur l'espace client, la porte branchée ; dans la nouvelle
// DA (toile Logiciel du clone, C. Mot de passe oublié : Kumo et Brio).
export default async function PageOubli() {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  if (await session()) redirect("/");
  if (!(surApp(await entetes()) && cloneBranche())) redirect("/connexion");
  return <Oubli />;
}

export const instant = false;
