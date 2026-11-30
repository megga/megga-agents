import { redirect } from "next/navigation";
import { PremiersPas } from "@/components/clone/premiers-pas/parcours";
import { etapeClone } from "@/lib/clone-garde";

// L'onboarding du clone (lot 6 de l'audit ; toile « Logiciel du clone », page Onboarding) : après l'inscription et la première
// protection, avant le logiciel, hors de sa coquille. Les questions se suivent dans cette page (parcours.tsx).
export default async function PagePremiersPas() {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  return <PremiersPas prenom={e.prenom} utilisateur={e.utilisateur} />;
}

// Propre à chaque titulaire : rendue à la demande, après la vérification de la session.
export const instant = false;
