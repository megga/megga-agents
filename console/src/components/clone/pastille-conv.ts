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
 * Deux contextes et non un seul. Celui du compteur ne change jamais d'identité : il enveloppe l'écran, et une valeur
 * neuve à chaque changement obligerait React à refaire côté navigateur l'écran encore en chargement (voir la même
 * précaution sur `ouvrirListe`, dans la coquille). Celui du compte n'enveloppe que la fiche, qui est seule à le lire.
 *
 * Un compte et non un oui-ou-non : deux en-têtes peuvent coexister un instant, ce qui s'observe en développement local
 * quand on passe de la conversation à un autre écran. Un oui-ou-non se tromperait alors au démontage du premier ; le
 * compte, non. En production un oui-ou-non suffirait sans doute, mais rien ne coûte ici à être sûr.
 */
const CompterContexte = createContext<React.Dispatch<React.SetStateAction<number>>>(() => {});
const NombreContexte = createContext(0);

export const CompterFournisseur = CompterContexte.Provider;
export const NombreFournisseur = NombreContexte.Provider;

/** La fiche : y a-t-il une pastille à l'écran pour porter le nom du clone ? */
export const usePastilleConv = () => useContext(NombreContexte) > 0;

/** L'en-tête de la conversation : il se signale tant qu'il est là. */
export function useDirePastille() {
  const compter = useContext(CompterContexte);
  useEffect(() => {
    compter((n) => n + 1);
    return () => compter((n) => n - 1);
  }, [compter]);
}

/**
 * D'où part la fiche du clone : la pastille de l'en-tête, mesurée dans le cadre où la fiche est placée (coquille), le même
 * repère pour la mesure et pour le placement. Le menu de la barre s'en sert aussi (coquille, AgentsDuRail).
 */
export function departDePastille(el: Element): { bw: number; bh: number; by: number } {
  const b = el.getBoundingClientRect();
  const z = el.closest("[data-zone-ecran]")?.getBoundingClientRect();
  return { bw: Math.round(b.width), bh: Math.round(b.height), by: Math.round(b.top - (z?.top ?? 0)) };
}
