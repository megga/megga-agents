"use client";

import { useCallback, useState } from "react";
import { BOUTON2_FEN } from "@/components/clone/styles";
import type { Question } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";
import { Confirmer, lireJson, PLEIN, poster } from "../gestes";

// Les questions du clone (lot C3.4), dans Apprendre (Q12 de l'audit) : ce qu'il a lu et veut vérifier. Oui confirme, non
// oublie ; chaque réponse passe par une confirmation. Sans question, la carte n'est pas là.

export function QuestionsClone({ initial, className = "" }: { initial: Question[]; className?: string }) {
  const [liste, setListe] = useState<Question[]>(initial);
  const [reponse, setReponse] = useState<{ q: Question; oui: boolean } | null>(null);
  const [souci, setSouci] = useState<string | null>(null);
  const relire = useCallback(async () => {
    const l = await lireJson<Question[]>("/api/clone/questions");
    if (l) setListe(l);
  }, []);
  if (!liste.length && !souci) return null;
  return (
    <section className={`flex flex-col gap-3.5 rounded-[18px] bg-c-carte p-5 text-c-texte @max-[700px]:p-4 ${className}`} aria-labelledby="questions-clone">
      <h2 id="questions-clone" className="m-0 text-[16px] leading-[22px] font-medium">
        {TC.questions}
      </h2>
      {liste.map((q) => (
        <div key={q.id} className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-xl bg-c-fond py-2.5 pr-2.5 pl-3.5" data-testid={`question-${q.id}`}>
          <span className="min-w-0 flex-1 basis-[240px] text-[14.5px] leading-[21px]">{q.texte}</span>
          <div className="ml-auto flex flex-none items-center gap-2.5">
            <button type="button" className={BOUTON2_FEN} onClick={() => setReponse({ q, oui: false })}>
              {TC.non}
            </button>
            <button type="button" className={PLEIN} onClick={() => setReponse({ q, oui: true })}>
              {TC.oui}
            </button>
          </div>
        </div>
      ))}
      {souci && (
        <p role="status" className="m-0 text-[14px] text-c-texte-2">
          {souci}
        </p>
      )}
      <Confirmer
        question={reponse?.oui ? TC.ouiConfirmer : TC.nonConfirmer}
        action={reponse?.oui ? TC.oui : TC.non}
        ouvert={reponse !== null}
        fermer={() => setReponse(null)}
        faire={async () => {
          setSouci(null);
          if (reponse && !(await poster("/api/clone/questions", { id: reponse.q.id, oui: reponse.oui })).ok) setSouci(TC.erreurGenerale);
          await relire();
        }}
      />
    </section>
  );
}
