import { redirect } from "next/navigation";
import { EntreeClone } from "@/components/clone/entree";
import { session } from "@/lib/auth";
import { cloneBranche } from "@/lib/clone";
import { entetes, surApp } from "@/lib/hotes";
import { TC } from "@/lib/textes-clone";
import { Oubli } from "./oubli";

// Le mot de passe oublié d'un clone (docs/clone-agent/24, étape 4) : sur l'espace client, la porte branchée ; dans la nouvelle
// DA (toile Logiciel du clone, C. Mot de passe oublié : Kumo et Brio).
export default async function PageOubli() {
  if (await session()) redirect("/");
  if (!(surApp(await entetes()) && cloneBranche())) redirect("/connexion");
  return (
    <EntreeClone scene="oubli" titre={TC.oubliTitre}>
      <Oubli />
    </EntreeClone>
  );
}

export const instant = false;
