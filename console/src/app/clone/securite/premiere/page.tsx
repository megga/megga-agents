import { redirect } from "next/navigation";
import { EntreeClone } from "@/components/clone/entree";
import { facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { etapeClone } from "@/lib/clone-garde";
import { aUnMotDePasse } from "@/lib/fournisseurs";
import { TC } from "@/lib/textes-clone";
import { PremiereFois } from "./premiere-fois";

// Juste après l'inscription, sans clé ni code : la carte les propose, la clé d'abord ; facultatives, on peut passer (décision
// de Julien du 22.11.2026). Un compte qui en a déjà une va à Sécurité.
export default async function PagePremiereFois() {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  const b = await pret();
  const facteurs = await facteursDe(b, e.utilisateur);
  if (facteurs.cle || facteurs.code) redirect("/clone/securite");
  return (
    <EntreeClone scene="securite" titre={TC.premiereTitre}>
      <PremiereFois motDePasse={await aUnMotDePasse(b, e.utilisateur)} />
    </EntreeClone>
  );
}

export const instant = false;
