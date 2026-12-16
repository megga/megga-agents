"use client";

import { useCallback, useId, useMemo, useState } from "react";
import { useCible } from "@/lib/clone-cible";
import { TC } from "@/lib/textes-clone";
import { type CibleJournal, type CibleRoutine, JournalCible } from "./cible";
import { EcranPrevu } from "./prevu";

// Les deux vues du Journal, selon la planche (.haut-journal, .vues) : le titre, et à sa droite « Fait » et « Prévu », dont le
// fond bleu glisse sous la vue choisie (la toile, .glisse). « Fait » est rendu par la page serveur ; « Prévu » se lit la
// première fois qu'on l'ouvre, puis reste en place : passer d'une vue à l'autre ne perd ni une ligne ouverte ni un envoi en
// cours d'annulation. « Voir » d'une routine ramène à « Fait », ses lignes ouvertes (cible.ts).

type Vue = "fait" | "prevu";
const VUES: readonly Vue[] = ["fait", "prevu"];

export function VuesJournal({ fait }: { fait: React.ReactNode }) {
  const [vue, setVue] = useState<Vue>("fait");
  const [prevuVu, setPrevuVu] = useState(false);
  const [cible, setCible] = useState<CibleJournal>(null);
  const [taches, publier] = useState<ReadonlySet<string>>(() => new Set());
  const voir = useCallback((tache: string) => {
    setVue("fait");
    setCible((c) => ({ tache, n: (c?.n ?? 0) + 1 }));
  }, []);
  const [routine, setRoutine] = useState<CibleRoutine>(null);
  // Une ligne choisie dans la recherche : « fait:<ligne> » ou « prevu:<routine> » (lib/clone-cible.ts).
  useCible("journal", (v) => {
    const m = /^(fait|prevu):(\d{1,15})$/.exec(v);
    if (!m) return;
    const id = Number(m[2]);
    if (m[1] === "fait") {
      setVue("fait");
      setCible((c) => ({ ligne: id, n: (c?.n ?? 0) + 1, t: Date.now() }));
    } else {
      setVue("prevu");
      setPrevuVu(true);
      setRoutine((c) => ({ routine: id, n: (c?.n ?? 0) + 1, t: Date.now() }));
    }
  });
  const partage = useMemo(() => ({ cible, voir, taches, publier, routine }), [cible, voir, taches, routine]);
  const id = useId();
  const onglet = (v: Vue) => `${id}-${v}`;
  const changer = (v: Vue) => {
    setVue(v);
    if (v === "prevu") setPrevuVu(true);
  };
  const i = VUES.indexOf(vue);
  return (
    <JournalCible.Provider value={partage}>
      {/* .haut-journal : à l'ordinateur, la rangée prend les 8 px de moins sous le titre, et les vues se centrent sur lui sans la pousser. */}
      <div className="flex flex-wrap items-center justify-between gap-4 @min-[701px]:-mb-2">
        <h1 className="m-0 text-[28px] leading-[35px] font-medium tracking-[-0.84px] text-c-texte @max-[700px]:text-[24px] @max-[700px]:leading-[30px]">{TC.journal}</h1>
        <div
          role="tablist"
          aria-label={TC.journalVue}
          className="relative grid auto-cols-fr grid-flow-col rounded-[80px] bg-c-carte p-1 @min-[701px]:-my-[4.5px]"
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
            e.preventDefault();
            const cible = e.key === "Home" ? "fait" : e.key === "End" ? "prevu" : vue === "fait" ? "prevu" : "fait";
            changer(cible);
            document.getElementById(onglet(cible))?.focus();
          }}
        >
          <span
            aria-hidden
            className="absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/2)] rounded-[50px] bg-c-accent transition-transform duration-[350ms] ease-[cubic-bezier(.34,1.3,.64,1)] motion-reduce:transition-none"
            style={{ transform: `translateX(${i * 100}%)` }}
          />
          {VUES.map((v) => (
            <button
              key={v}
              id={onglet(v)}
              type="button"
              role="tab"
              aria-selected={vue === v}
              aria-controls={v === "fait" || prevuVu ? `${id}-panneau-${v}` : undefined}
              tabIndex={vue === v ? 0 : -1}
              onClick={() => changer(v)}
              className={`relative z-[1] inline-flex h-9 items-center justify-center rounded-[50px] border-0 bg-transparent px-3 text-[14px] font-medium whitespace-nowrap transition-colors duration-[250ms] ${vue === v ? "text-white" : "text-c-texte-2 hover:text-c-texte"}`}
            >
              {v === "fait" ? TC.fait : TC.prevu.titre}
            </button>
          ))}
        </div>
      </div>
      <div id={`${id}-panneau-fait`} role="tabpanel" aria-labelledby={onglet("fait")} hidden={vue !== "fait"} className="flex flex-1 flex-col gap-7 [&[hidden]]:hidden">
        {fait}
      </div>
      {prevuVu && (
        <div id={`${id}-panneau-prevu`} role="tabpanel" aria-labelledby={onglet("prevu")} hidden={vue !== "prevu"} className="flex flex-1 flex-col gap-7 [&[hidden]]:hidden">
          <EcranPrevu />
        </div>
      )}
    </JournalCible.Provider>
  );
}
