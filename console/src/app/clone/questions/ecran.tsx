"use client";

import { useCallback, useState } from "react";
import type { Question } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";
import { cadre, Confirmer, CONTOUR, lireJson, PLEIN, poster } from "../gestes";

// Les questions du clone (lot C3.4) : ce qu'il a lu et veut vérifier. Oui confirme, non oublie ; chaque réponse passe par
// une confirmation.

export function EcranQuestions({ initial }: { initial: Question[] }) {
  const [liste, setListe] = useState<Question[]>(initial);
  const [reponse, setReponse] = useState<{ q: Question; oui: boolean } | null>(null);
  const [souci, setSouci] = useState<string | null>(null);
  const relire = useCallback(async () => {
    const l = await lireJson<Question[]>("/api/clone/questions");
    if (l) setListe(l);
  }, []);
  return (
    <>
      {!liste.length && <p className="text-[14px] text-muted-ink">{TC.aucuneQuestion}</p>}
      {liste.map((q) => (
        <div key={q.id} className={cadre(false)} data-testid={`question-${q.id}`}>
          <span>{q.texte}</span>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={PLEIN} onClick={() => setReponse({ q, oui: true })}>{TC.oui}</button>
            <button type="button" className={CONTOUR} onClick={() => setReponse({ q, oui: false })}>{TC.non}</button>
          </div>
        </div>
      ))}
      {souci && <p role="status" className="text-[14px] text-muted-ink">{souci}</p>}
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
    </>
  );
}
