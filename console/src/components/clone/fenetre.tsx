"use client";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ACTIONS_FENETRE, FENETRE_BASE, TITRE_FENETRE } from "./styles";

export { BOUTON, BOUTON2, BOUTON2_FEN } from "./styles";

// Les fenêtres du logiciel, comme la toile (.voile, .fen) : le voile floute l'écran, la fenêtre sans liseré monte en grandissant
// un peu (globals.css, html.logiciel-actif). Base UI garde le focus dedans, la ferme à Échap ou d'un clic sur le voile, et rend
// le focus à ce qui l'a ouverte. Le titre (une question courte) la nomme pour les lecteurs d'écran.

/** La rangée des actions d'une fenêtre : le lien discret à gauche, puis Annuler et le geste à droite (règle de Julien du 27.11.2026). */
export function ActionsFenetre({ lien, children }: { lien?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={ACTIONS_FENETRE}>
      {lien && <span className="mr-auto">{lien}</span>}
      {children}
    </div>
  );
}

/** Une fenêtre : son titre (et sa ligne de précision), puis son contenu (souvent la seule rangée des actions). */
export function Fenetre({ ouvert, fermer, titre, sous, children, large = false, classe = "" }: {
  ouvert: boolean;
  fermer: () => void;
  titre: React.ReactNode;
  /** Une ligne sous le titre (la toile, .c-bento-sous), qui le précise. */
  sous?: string | null;
  children: React.ReactNode;
  /** Une fenêtre qui porte une liste ou un formulaire (la toile, .c-bento : 440 px). */
  large?: boolean;
  /** Des classes de plus pour la fenêtre (la toile, .rt-fen : son intervalle et sa hauteur). */
  classe?: string;
}) {
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && fermer()}>
      <DialogContent showCloseButton={false} className={`${FENETRE_BASE} ${large ? "max-w-[440px] sm:max-w-[440px]" : "max-w-[400px] sm:max-w-[400px]"} ${classe}`}>
        <DialogTitle className={TITRE_FENETRE}>{titre}</DialogTitle>
        {sous && <DialogDescription className="m-0 -mt-4 text-[14px] leading-5 text-c-texte-2 [overflow-wrap:anywhere]">{sous}</DialogDescription>}
        {children}
      </DialogContent>
    </Dialog>
  );
}
