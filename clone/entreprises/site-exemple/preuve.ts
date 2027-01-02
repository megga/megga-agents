// La preuve anti-robot, demandée avant de créer un visiteur. Le service qui la donne n'est pas choisi : voici ce que le serveur attend de
// lui, quel qu'il soit. La vérification inventée des essais est dans test/entreprises/preuve-fictive.ts.

export interface PreuveLue {
  /** Ce qui distingue cette preuve de toute autre, tiré de ce que le service a vérifié et non de la chaîne reçue. */
  id: string;
  /** L'hôte où la personne l'a obtenue. */
  hote: string;
  /** L'heure après laquelle le service la refuserait. */
  jusqua: number;
}

export interface Verification {
  /** Ce que le service dit de cette preuve ; null si elle est fausse. Une panne est une erreur, jamais un null ni un oui. */
  verifier(preuve: string): Promise<PreuveLue | null>;
}

/** Tant qu'aucun service n'est choisi : aucun visiteur neuf. */
export const SANS_SERVICE: Verification = { verifier: () => Promise.reject(new Error("aucun service de preuve")) };
