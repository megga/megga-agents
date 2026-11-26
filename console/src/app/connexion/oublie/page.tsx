import { redirect } from "next/navigation";
import { CarteClone } from "@/components/clone/carte";
import { session } from "@/lib/auth";
import { cloneBranche } from "@/lib/clone";
import { entetes, surApp } from "@/lib/hotes";
import { TC } from "@/lib/textes-clone";
import { Oubli } from "./oubli";

// Le mot de passe oublié d'un clone (docs/clone-agent/24, étape 4) : sur l'espace client, la porte branchée.
export default async function PageOubli() {
  if (await session()) redirect("/");
  if (!(surApp(await entetes()) && cloneBranche())) redirect("/connexion");
  return (
    <CarteClone titre={TC.oubliTitre}>
      <Oubli />
    </CarteClone>
  );
}

export const instant = false;
