import { Panne } from "@/components/clone/etats";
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
    <>
      <EnTeteEcran titre={TC.questions} />
      <CorpsEcran>{liste ? <EcranQuestions initial={liste} /> : <Panne />}</CorpsEcran>
    </>
  );
}

export const metadata = { title: TC.questions };

export const instant = false;
