import { redirect } from "next/navigation";
import { CarteClone } from "@/components/clone/carte";
import { etapeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { MiseEnPlace } from "./mise-en-place";

// La double authentification d'un clone (obligatoire, décision de Julien du 22.11.2026), posée juste après l'inscription.
export default async function PageSecuriteClone() {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  if (e.etape === "pret") redirect("/clone");
  return (
    <CarteClone titre={TC.securiteTitre}>
      <MiseEnPlace />
    </CarteClone>
  );
}

export const instant = false;
