import { Panne } from "@/components/clone/etats";
import { auClone } from "@/lib/clone";
import type { Question } from "@/lib/clone-accueil";
import { etatApprentissage } from "@/lib/clone-apprentissage";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { EcranApprendre } from "./ecran";
import { QuestionsClone } from "./questions";

// Apprendre : le mode Learning et le learning score du clone (docs/clone-agent/20-learning.md), d'après la maquette de Thomas
// reprise dans la toile du logiciel. Le jeu « Qui a écrit ça ? » s'y joue. À la suite, les questions du clone sur ce qu'il a
// lu (lot C3.4, Q12 de l'audit) : une panne de la porte les tait. La page a les mesures de la planche (.apprendre, .colonne,
// .titre) : le titre défile avec la colonne, 24 px de marge sur les côtés.
export default async function PageApprendre() {
  const e = await gardeClone();
  const [etat, questions] = await Promise.all([
    auClone<unknown>(e.lien.titulaire, "/apprentissage")
      .then(etatApprentissage)
      .catch(() => null),
    auClone<Question[]>(e.lien.titulaire, "/questions").catch((): Question[] => []),
  ]);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-8 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] @max-[700px]:px-4 @max-[700px]:pt-1 @max-[700px]:pb-4">
      <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-1">
        <h1 className="m-0 mb-4 text-[28px] leading-[35px] font-medium tracking-[-0.84px] text-c-texte @max-[700px]:mt-1 @max-[700px]:mb-3 @max-[700px]:text-[24px] @max-[700px]:leading-[30px]">{TC.apprendre.titre}</h1>
        {etat ? (
          <>
            <EcranApprendre initial={etat} />
            <QuestionsClone initial={Array.isArray(questions) ? questions : []} className="mt-3" />
          </>
        ) : (
          <Panne />
        )}
      </div>
    </div>
  );
}

export const metadata = { title: TC.apprendre.titre };

export const instant = false;
