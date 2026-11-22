import { redirect } from "next/navigation";
import { CarteClone } from "@/components/clone/carte";
import { etapeClone } from "@/lib/clone-garde";
import { paysTries } from "@/lib/pays-clone";
import { TC } from "@/lib/textes-clone";
import { FormulaireClone } from "./formulaire";

// L'inscription d'un clone (lot C1.4b), sur l'espace client (app.megga.ai). Un compte qui a déjà son clone va plus loin.
export default async function PageInscriptionClone() {
  const e = await etapeClone();
  if (e.etape === "pret") redirect("/clone");
  if (e.etape === "sans-2fa") redirect("/clone/securite");
  return (
    <CarteClone titre={TC.titre}>
      <FormulaireClone pays={paysTries()} />
    </CarteClone>
  );
}

export const instant = false;
