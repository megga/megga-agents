import { Panne } from "@/components/clone/etats";
import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { auClone } from "@/lib/clone";
import type { Question } from "@/lib/clone-accueil";
import { etatApprentissage } from "@/lib/clone-apprentissage";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { EcranApprendre } from "./ecran";
import { QuestionsClone } from "./questions";

// Apprendre : le mode Learning et le learning score du clone (docs/clone-agent/20-learning.md), d'après la maquette de Thomas
// reprise dans la toile du logiciel. Le jeu « Qui a écrit ça ? » s'y joue. À la suite, les questions du clone sur ce qu'il a
// lu (lot C3.4, Q12 de l'audit) : une panne de la porte les tait.
export default async function PageApprendre() {
  const e = await gardeClone();
  const [etat, questions] = await Promise.all([
    auClone<unknown>(e.lien.titulaire, "/apprentissage")
      .then(etatApprentissage)
      .catch(() => null),
    auClone<Question[]>(e.lien.titulaire, "/questions").catch((): Question[] => []),
  ]);
  return (
    <>
      <EnTeteEcran titre={TC.apprendre.titre} large />
      <CorpsEcran large>
        {etat ? (
          <>
            <EcranApprendre initial={etat} />
            <QuestionsClone initial={Array.isArray(questions) ? questions : []} />
          </>
        ) : (
          <Panne />
        )}
      </CorpsEcran>
    </>
  );
}

export const metadata = { title: TC.apprendre.titre };

export const instant = false;
