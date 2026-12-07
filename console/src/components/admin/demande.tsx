"use client";

import { useCallback, useState } from "react";
import { FENETRE, LIEN, PLEIN, RANGEE_BAS, TITRE, useStyleDossiers } from "@/components/admin/gestes-dossier";
import { useHabitsCompte } from "@/components/compte/habits";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { TA } from "@/lib/admin/textes";

type Demande = { question: string; bouton: string; faire: () => void };

/** Le style d'avant, gardé hors de l'admin (l'espace client) ; le logiciel du clone donne le sien (components/compte/habits.tsx). */
const ANCIEN = {
  fenetre: "gap-4 rounded-[22px] bg-bg p-5 shadow-doux sm:max-w-[420px]",
  titreFenetre: "text-[17px] font-extrabold",
  bas: "flex justify-end gap-2",
  bouton2: "rounded-full px-4 py-2 text-[14px] font-semibold text-ink hover:bg-hover",
  // Le bouton plein en bleu, jamais le rouge d'avant (règle de Julien du 29.11.2026).
  bouton: "rounded-full bg-bleu px-4 py-2 text-[14px] font-bold text-on-bleu",
};
/** Dans l'admin, celui de la toile (.ko-fen) : le titre au milieu, Annuler en mot gris et le geste à droite. */
const TOILE = { fenetre: FENETRE, titreFenetre: TITRE, bas: RANGEE_BAS, bouton2: LIEN, bouton: PLEIN };

/**
 * Chaque geste se confirme (règle de Julien du 19.11.2026). Pour un geste qui part d'un formulaire ou d'un menu, là où
 * Confirmation (un bouton qui ouvre sa fenêtre) ne s'emploie pas : demander(question, bouton, faire) ouvre une fenêtre avec
 * la question, Annuler et `bouton` ; faire ne part qu'après ce bouton. Le geste garde ses propres messages (envoi, erreurs).
 * avant(question, bouton, soumettre) : le onSubmit d'un formulaire qui demande d'abord.
 */
export function useDemande() {
  const [d, setD] = useState<Demande | null>(null);
  const ancien = useHabitsCompte(ANCIEN);
  const s = useStyleDossiers() ? TOILE : ancien;
  const demander = useCallback((question: string, bouton: string, faire: () => void) => setD({ question, bouton, faire }), []);
  const avant = useCallback(
    (question: string, bouton: string, soumettre: (e: React.FormEvent) => unknown) => (e: React.FormEvent) => {
      e.preventDefault();
      setD({ question, bouton, faire: () => void soumettre(e) });
    },
    [],
  );
  const fenetre = (
    <Dialog open={d !== null} onOpenChange={(o) => !o && setD(null)}>
      <DialogContent showCloseButton={false} className={s.fenetre}>
        <DialogTitle className={s.titreFenetre}>{d?.question}</DialogTitle>
        <div className={s.bas}>
          <button type="button" onClick={() => setD(null)} className={s.bouton2}>
            {TA.annuler}
          </button>
          <button
            type="button"
            onClick={() => {
              const f = d?.faire;
              setD(null);
              f?.();
            }}
            className={s.bouton}
          >
            {d?.bouton}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
  return { demander, avant, fenetre };
}
