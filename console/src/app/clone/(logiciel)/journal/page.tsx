import { Panne } from "@/components/clone/etats";
import { auClone, auCloneOuRien } from "@/lib/clone";
import { gardeClone } from "@/lib/clone-garde";
import { actionsDe, pageJournalDe } from "@/lib/clone-journal";
import { serveur } from "@/lib/clone-outils";
import { tacheEnCoursDe } from "@/lib/clone-taches";
import { TC } from "@/lib/textes-clone";
import { EcranJournal } from "./ecran";
import { VuesJournal } from "./vues";

// Le Journal du clone : une ligne par tâche (lot J3), lue chez le clone (GET /journal/taches) et relue champ par champ. La
// page a les mesures de la planche Journal de la toile (.journal, .colonne, .haut-journal) : le titre défile avec la colonne
// de 760 px, 24 px de marge sur les côtés. Les serveurs d'outils du titulaire donnent le nom de chaque application d'une
// ligne ; une panne les tait, le nom vient alors de l'identifiant. Les actions (GET /journal) donnent le détail de chaque
// étape, lues en même temps que la page pour qu'aucune ligne ne bouge après l'affichage ; une panne les tait, les étapes
// restent. Le titre et les deux vues, « Fait » et « Prévu » (les routines), sont dans vues.tsx. La tâche qui tourne chez le
// clone ouvre « Fait » (ecran.tsx) ; une panne la tait, le Journal reste.
export default async function PageJournal() {
  const e = await gardeClone();
  const [page, actions, noms, enCours] = await Promise.all([
    auClone<unknown>(e.lien.titulaire, "/journal/taches")
      .then(pageJournalDe)
      .catch(() => null),
    auClone<unknown>(e.lien.titulaire, "/journal")
      .then(actionsDe)
      .catch(() => null),
    // 5 secondes au plus : les noms attardent peu le Journal.
    auClone<unknown>(e.lien.titulaire, "/outils", undefined, process.env, 5_000)
      .then((l): Record<string, string> => Object.fromEntries((Array.isArray(l) ? l.slice(0, 500) : []).map(serveur).flatMap((s) => (s.id && s.nom ? [[s.id, s.nom] as const] : []))))
      .catch((): Record<string, string> => ({})),
    // 5 secondes par appel au clone : la ligne attarde peu le Journal.
    auCloneOuRien<unknown>(e.lien.titulaire, "/taches/en-cours", process.env, 5_000)
      .then(tacheEnCoursDe)
      .catch(() => null),
  ]);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-8 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] @max-[700px]:px-4 @max-[700px]:pt-1 @max-[700px]:pb-4">
      <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col gap-7">
        <VuesJournal fait={page ? <EcranJournal page={page} actions={actions} noms={noms} enCours={enCours} /> : <Panne />} />
      </div>
    </div>
  );
}

export const metadata = { title: TC.journal };

export const instant = false;
