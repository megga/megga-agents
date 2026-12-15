import { Panne } from "@/components/clone/etats";
import { auClone, auCloneOuRien } from "@/lib/clone";
import type { LigneJournal } from "@/lib/clone-validation";
import { gardeClone } from "@/lib/clone-garde";
import { etatDuClone } from "@/lib/clone-profil";
import { tacheEnCoursDe } from "@/lib/clone-taches";
import { TC } from "@/lib/textes-clone";
import { EcranJournal } from "./ecran";
import { VuesJournal } from "./vues";

// Le journal du clone (lot C4.1) : chaque action, ce qui l'a provoquée et son résultat. La page a les mesures de la planche
// Journal de la toile (.journal, .colonne, .haut-journal) : le titre défile avec la colonne de 760 px, 24 px de marge sur les
// côtés. Les comptes branchés disent le logo d'un mail ou d'un événement, comme À valider. Le titre et les deux vues, « Fait »
// et « Prévu » (les routines), sont dans vues.tsx. La tâche qui tourne chez le clone ouvre « Fait » (ecran.tsx) ; une panne
// la tait, le journal reste.
export default async function PageJournal() {
  const e = await gardeClone();
  const [liste, comptes, enCours] = await Promise.all([
    auClone<LigneJournal[]>(e.lien.titulaire, "/journal").catch(() => null),
    // Une panne les tait, le journal reste. Lus dans les 5 secondes, une fois par requête (etatDuClone).
    etatDuClone(e.lien.titulaire)
      .then((a) => (Array.isArray(a?.comptes) ? a.comptes.map((c) => c?.service).filter((x): x is string => typeof x === "string") : []))
      .catch((): string[] => []),
    // 5 secondes par appel au clone : la ligne attarde peu le journal.
    auCloneOuRien<unknown>(e.lien.titulaire, "/taches/en-cours", process.env, 5_000)
      .then(tacheEnCoursDe)
      .catch(() => null),
  ]);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-8 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] @max-[700px]:px-4 @max-[700px]:pt-1 @max-[700px]:pb-4">
      <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col gap-7">
        <VuesJournal fait={liste ? <EcranJournal lignes={liste} comptes={comptes} enCours={enCours} /> : <Panne />} />
      </div>
    </div>
  );
}

export const metadata = { title: TC.journal };

export const instant = false;
