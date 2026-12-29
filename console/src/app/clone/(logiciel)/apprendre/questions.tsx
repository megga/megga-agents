"use client";

import { useState } from "react";
import { BOUTON2_FEN, CREUX } from "@/components/clone/styles";
import type { Question } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";
import { OCCUPE, PLEIN, poster, useRelecture } from "../gestes";

// Les questions du clone (lot C3.4), dans Apprendre (Q12 de l'audit) : ce qu'il a lu et veut vérifier. Oui le confirme ; non
// l'oublie (la porte efface la personne ou le fait lu, qui ne revient plus : clone/src/titulaire/consolidation.ts). La
// réponse s'applique au clic, comme dans la toile (règle de Julien du 26.11.2026). Sans question, la carte n'est pas là.

export function QuestionsClone({ initial, className = "" }: { initial: Question[]; className?: string }) {
  const [liste, setListe] = useState<Question[]>(initial);
  // La réponse en route : les boutons attendent la porte.
  const [enRoute, setEnRoute] = useState<number | null>(null);
  const [souci, setSouci] = useState<string | null>(null);
  const relire = useRelecture<Question[]>("/api/clone/questions", setListe);
  const repondre = async (q: Question, oui: boolean) => {
    if (enRoute !== null) return;
    setSouci(null);
    setEnRoute(q.id);
    try {
      if (!(await poster("/api/clone/questions", { id: q.id, oui })).ok) setSouci(TC.erreurGenerale);
      await relire();
    } finally {
      setEnRoute(null);
    }
  };
  if (!liste.length && !souci) return null;
  return (
    <section className={`flex flex-col gap-3.5 rounded-[18px] bg-c-carte p-5 text-c-texte @max-[700px]:p-4 ${className}`} aria-labelledby="questions-clone">
      <h2 id="questions-clone" className="m-0 text-[16px] leading-[22px] font-medium">
        {TC.questions}
      </h2>
      {liste.map((q) => (
        <div key={q.id} className={`${CREUX} flex flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-xl py-2.5 pr-2.5 pl-3.5`} data-testid={`question-${q.id}`}>
          <span className="min-w-0 flex-1 basis-[240px] text-[14.5px] leading-[21px]">{q.texte}</span>
          <div className="ml-auto flex flex-none items-center gap-2.5">
            <button type="button" aria-disabled={enRoute !== null} className={`${BOUTON2_FEN} ${OCCUPE}`} onClick={() => void repondre(q, false)}>
              {TC.non}
            </button>
            <button type="button" aria-disabled={enRoute !== null} className={`${PLEIN} ${OCCUPE}`} onClick={() => void repondre(q, true)}>
              {TC.oui}
            </button>
          </div>
        </div>
      ))}
      <p role="status" className={souci ? "m-0 text-[14px] text-c-texte-2" : "sr-only"}>
        {souci}
      </p>
    </section>
  );
}
