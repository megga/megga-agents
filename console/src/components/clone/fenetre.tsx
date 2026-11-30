"use client";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export { BOUTON, BOUTON2, BOUTON2_FEN } from "./styles";

// Les fenêtres du logiciel, comme la toile (.voile, .fen) : le voile floute l'écran, la fenêtre sans liseré monte en grandissant
// un peu (globals.css, html.logiciel-actif). Base UI garde le focus dedans, la ferme à Échap ou d'un clic sur le voile, et rend
// le focus à ce qui l'a ouverte. Le titre (une question courte) la nomme pour les lecteurs d'écran.

/** La rangée des actions d'une fenêtre : le lien discret à gauche, puis Annuler et le geste à droite (règle de Julien du 27.11.2026). */
export function ActionsFenetre({ lien, children }: { lien?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap-reverse items-center justify-end gap-2.5">
      {lien && <span className="mr-auto">{lien}</span>}
      {children}
    </div>
  );
}

/** Une fenêtre : son titre, puis son contenu (souvent la seule rangée des actions). */
export function Fenetre({ ouvert, fermer, titre, children, large = false }: {
  ouvert: boolean;
  fermer: () => void;
  titre: string;
  children: React.ReactNode;
  /** Une fenêtre qui porte une liste ou un formulaire (la toile, .c-bento : 440 px). */
  large?: boolean;
}) {
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && fermer()}>
      <DialogContent showCloseButton={false} className={`flex w-[calc(100%-32px)] flex-col gap-[22px] rounded-2xl p-7 text-[15px] leading-6 ${large ? "max-w-[440px] sm:max-w-[440px]" : "max-w-[400px] sm:max-w-[400px]"}`}>
        <DialogTitle className="m-0 pr-0 text-[22px] leading-7 font-medium tracking-[-0.6px] text-balance text-c-texte">{titre}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}
