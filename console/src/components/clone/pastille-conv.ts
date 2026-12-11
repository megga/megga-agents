"use client";

import { createContext, useContext, useEffect } from "react";

/**
 * Qui porte le nom du clone, en haut de l'écran.
 *
 * La fiche du clone réserve en haut la hauteur d'une pastille (`.ag-fiche`, `padding-top: calc(--bh + 12px)`), parce que
 * la toile y laisse flotter celle de l'en-tête de la conversation (`.tete-conv` en z-index 7 au-dessus de `.fiche`). Là
 * où cette pastille existe, la fiche n'écrit pas de nom : il serait dessiné deux fois. Partout ailleurs, elle l'écrit,
 * sans quoi la carte est anonyme et sa bande reste vide.
 *
 * « Ailleurs » ne se déduit pas de l'adresse. La fiche ne se referme pas quand on change d'écran, et sur `/clone` même
 * la pastille manque pendant le chargement (`loading.tsx` ne montre qu'un squelette) et après une panne (`error.tsx` ne
 * montre que `Panne`) ; à l'inverse, les Réglages ouverts en bento changent l'adresse tout en laissant la conversation,
 * et sa pastille, derrière eux. C'est donc la pastille elle-même qui se signale, tant qu'elle est montée.
 *
 * Un compte, et non un oui-ou-non : pendant une navigation, l'écran qui arrive est monté avant que celui qui part ne
 * s'en aille, et deux pastilles peuvent se chevaucher un instant.
 */
const PastilleContexte = createContext<{ nombre: number; compter: React.Dispatch<React.SetStateAction<number>> }>({
  nombre: 0,
  compter: () => {},
});

export const PastilleFournisseur = PastilleContexte.Provider;

/** La fiche : y a-t-il une pastille à l'écran pour porter le nom du clone ? */
export const usePastilleConv = () => useContext(PastilleContexte).nombre > 0;

/** L'en-tête de la conversation : il se signale tant qu'il est là. */
export function useDirePastille() {
  const { compter } = useContext(PastilleContexte);
  useEffect(() => {
    compter((n) => n + 1);
    return () => compter((n) => n - 1);
  }, [compter]);
}
