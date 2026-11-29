import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { auClone } from "@/lib/clone";
import type { Question } from "@/lib/clone-accueil";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { EcranQuestions } from "./ecran";

// Les questions du clone (lot C3.4), annoncées par le point du jour.
export default async function PageQuestions() {
  const e = await gardeClone();
  const liste = await auClone<Question[]>(e.lien.titulaire, "/questions").catch(() => null);
  return (
    <main className="flex h-dvh flex-col bg-side">
      <EnTeteEcran titre={TC.questions} />
      <CorpsEcran>{liste ? <EcranQuestions initial={liste} /> : <p role="alert" className="text-[14px] text-muted-ink">{TC.erreurGenerale}</p>}</CorpsEcran>
    </main>
  );
}

export const instant = false;
