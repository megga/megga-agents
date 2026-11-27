"use client";

import { useCallback, useState } from "react";
import { FENETRE, GRIS, PLEIN, RANGEE_BAS, TITRE, useStyleDossiers } from "@/components/admin/gestes-dossier";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { TA } from "@/lib/admin/textes";

type Demande = { question: string; bouton: string; faire: () => void };

/** Le style d'avant, gardé hors de l'admin (le clone, l'espace client). */
const ANCIEN = {
  fenetre: "gap-4 rounded-[22px] bg-bg p-5 shadow-doux sm:max-w-[420px]",
  titre: "text-[17px] font-extrabold",
  bas: "flex justify-end gap-2",
  annuler: "rounded-full px-4 py-2 text-[14px] font-semibold text-ink hover:bg-hover",
  oui: "rounded-full bg-marque px-4 py-2 text-[14px] font-bold text-on-marque",
};
/** Dans l'admin, celui de la toile (.fen) : le titre en 22, Annuler et le geste à droite (lot D6). */
const TOILE = { fenetre: FENETRE, titre: TITRE, bas: RANGEE_BAS, annuler: GRIS, oui: PLEIN };

/**
 * Chaque geste se confirme (règle de Julien du 19.11.2026). Pour un geste qui part d'un formulaire ou d'un menu, là où
 * Confirmation (un bouton qui ouvre sa fenêtre) ne s'emploie pas : demander(question, bouton, faire) ouvre une fenêtre avec
 * la question, Annuler et `bouton` ; faire ne part qu'après ce bouton. Le geste garde ses propres messages (envoi, erreurs).
 * avant(question, bouton, soumettre) : le onSubmit d'un formulaire qui demande d'abord.
 */
export function useDemande() {
  const [d, setD] = useState<Demande | null>(null);
  const s = useStyleDossiers() ? TOILE : ANCIEN;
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
        <DialogTitle className={s.titre}>{d?.question}</DialogTitle>
        <DialogDescription className="sr-only">{d?.question}</DialogDescription>
        <div className={s.bas}>
          <button type="button" onClick={() => setD(null)} className={s.annuler}>
            {TA.annuler}
          </button>
          <button
            type="button"
            onClick={() => {
              const f = d?.faire;
              setD(null);
              f?.();
            }}
            className={s.oui}
          >
            {d?.bouton}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
  return { demander, avant, fenetre };
}
