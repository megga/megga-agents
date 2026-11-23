"use client";

import { causeEnMots, estMail, type LigneJournal, PARTIE, phrase, quand } from "@/lib/clone-validation";
import { TC } from "@/lib/textes-clone";
import { ApercuFixe } from "../a-valider/ecran";

// Le journal du clone (lot C4.1, docs/clone-agent/05) : chaque action, du plus récent au plus ancien, avec son résultat et
// sa date ; ouverte, ce qui l'a provoquée et ce qui partait. Le texte d'un mail n'est montré que s'il est vraiment parti.

export function EcranJournal({ lignes }: { lignes: LigneJournal[] }) {
  if (!lignes.length) return <p className="text-[14px] text-muted-ink">{TC.journalVide}</p>;
  return (
    <ul className="trait m-0 flex list-none flex-col rounded-[22px] bg-bg p-0">
      {lignes.map((l) => {
        const cause = causeEnMots(l.cause, l.apercu);
        return (
          <li key={l.id} className="trait-b last:border-b-0" data-testid={`journal-${l.id}`}>
            <details>
              <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-3 max-[760px]:px-3 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1 font-semibold max-[760px]:basis-full">{phrase(l.apercu)}</span>
                <span className="flex-none text-[13.5px] text-muted-ink">{TC.resultats[l.resultat] ?? l.resultat}</span>
                <span className="flex-none text-[13px] text-muted-ink min-[761px]:w-32 min-[761px]:text-right" suppressHydrationWarning>
                  {quand(l.le)}
                </span>
              </summary>
              <div className="flex flex-col gap-1.5 px-4 pb-4 max-[760px]:px-3">
                {cause && <span className="text-[14px] text-muted-ink">{cause}</span>}
                <ApercuFixe apercu={l.apercu} />
                {estMail(l.apercu) && l.apercu.corps && PARTIE.has(l.resultat) && <p className="m-0 whitespace-pre-wrap text-[14.5px] leading-relaxed">{l.apercu.corps}</p>}
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
