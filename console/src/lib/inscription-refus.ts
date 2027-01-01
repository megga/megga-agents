import { TC } from "./textes-clone";

// Les refus communs aux trois inscriptions d'un clone (par e-mail, par un fournisseur, avec un compte déjà ouvert).

/**
 * Ce qui manque aux accords de l'inscription (l'âge, les conditions, la politique), ou null. Une page ouverte avant une mise en
 * ligne ne connaît pas l'âge et ne l'envoie pas du tout : la recharger suffit.
 */
export function refusAccords(c: Record<string, unknown>): string | null {
  const lus = c.accordConditions === true && c.accordConfidentialite === true;
  if (lus && c.majeur === true) return null;
  return lus && c.majeur === undefined ? TC.erreurPageAncienne : TC.erreurChamps;
}

/** Le refus d'une naissance que la porte n'a pas faite : trop d'inscriptions dans la minute (429), sinon une panne (503). */
export const refusNaissance = (statut: number): [number, string] => (statut === 429 ? [429, TC.erreurTropDInscriptions] : [503, TC.erreurGenerale]);
