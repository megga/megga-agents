import { redirect } from "next/navigation";
import { CarteClone } from "@/components/clone/carte";
import { etapeClone } from "@/lib/clone-garde";
import { normaliserCode } from "@/lib/parrainage";
import { paysTries } from "@/lib/pays-clone";
import { TC } from "@/lib/textes-clone";
import { FormulaireClone } from "./formulaire";

// L'inscription d'un clone (lot C1.4b), sur l'espace client (app.megga.ai). Un compte qui a déjà son clone va plus loin. Le
// lien d'un parrain (?parrain=CODE, docs/parrainage.md) préremplit le code de parrainage, que le formulaire garde.
export default async function PageInscriptionClone({ searchParams }: PageProps<"/clone/inscription">) {
  const e = await etapeClone();
  if (e.etape === "pret") redirect("/clone");
  const p = (await searchParams).parrain;
  return (
    <CarteClone titre={TC.titre}>
      <FormulaireClone pays={paysTries()} parrain={normaliserCode(Array.isArray(p) ? p[0] : p)} />
    </CarteClone>
  );
}

export const instant = false;
