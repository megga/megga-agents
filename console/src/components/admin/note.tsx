"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { TA } from "@/lib/admin/textes";

// Le toast d'après un geste (toile Console MEGGA, .ko-note) : sombre, en bas à droite (bord à bord au téléphone), il dit ce qui
// vient d'être fait puis s'efface seul en 2,8 s. Un geste qui se défait (toile, .kt) passe un rappel : le toast garde alors
// « Annuler » pendant 6 s, et le rappel ne joue qu'au clic. Un seul à la fois : le suivant remplace le précédent. Les lecteurs
// d'écran l'entendent (role="status"). Hors d'un NotesDossier, dire() ne fait rien.

type Dire = (texte: string, annuler?: () => void) => void;
const Notes = createContext<Dire>(() => {});

/** Le texte du toast d'après un geste, et de quoi le défaire (« Annuler », 6 s). */
export const useNote = () => useContext(Notes);

export function NotesDossier({ children }: { children: React.ReactNode }) {
  const [note, setNote] = useState<{ texte: string; n: number; annuler?: () => void } | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dire = useCallback<Dire>((texte, annuler) => {
    if (minuteur.current) clearTimeout(minuteur.current);
    setNote((x) => ({ texte, n: (x?.n ?? 0) + 1, annuler }));
    minuteur.current = setTimeout(() => setNote(null), annuler ? 6000 : 2800);
  }, []);
  useEffect(() => () => {
    if (minuteur.current) clearTimeout(minuteur.current);
  }, []);
  return (
    <Notes.Provider value={dire}>
      {children}
      <div role="status" className="pointer-events-none fixed right-6 bottom-6 z-[60] max-[700px]:right-4 max-[700px]:bottom-4 max-[700px]:left-4">
        {note && (
          <p
            key={note.n}
            className={
              "ko-note m-0 flex max-w-[400px] items-center gap-3 rounded-2xl bg-note py-3.5 pl-3.5 text-[13.5px] leading-5 font-[500] text-sur-note shadow-[0_12px_32px_-8px_var(--ombre)] max-[700px]:max-w-none " +
              (note.annuler ? "ko-note-annulable pointer-events-auto pr-2" : "pr-[18px]")
            }
          >
            <svg viewBox="0 0 24 24" aria-hidden className="size-5 flex-none" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <path d="m9 12 2 2 4-4" />
            </svg>
            <span className="min-w-0 flex-1">{note.texte}</span>
            {note.annuler && (
              <button
                type="button"
                onClick={() => {
                  const defaire = note.annuler;
                  if (minuteur.current) clearTimeout(minuteur.current);
                  setNote(null);
                  defaire?.();
                }}
                className="ml-2 h-8 flex-none rounded-[40px] px-3 text-[13.5px] leading-none font-[600] text-sur-note hover:bg-[color-mix(in_srgb,var(--sur-note)_12%,var(--note))] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sur-note"
              >
                {TA.annuler}
              </button>
            )}
          </p>
        )}
      </div>
    </Notes.Provider>
  );
}
