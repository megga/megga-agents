import { createContext, useContext } from "react";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";

// Le compte de cet onglet (la coquille du logiciel le dit à son montage) : les gestes et les relectures du logiciel le
// portent (ENTETE_COMPTE), comme ceux du compte (Sécurité, Mes données, la fenêtre de la preuve), et une route ne sert jamais
// un autre compte que celui que l'écran montre (lib/clone-session.ts, sessionDuCompte). Un onglet resté sur un compte quand un
// autre s'est connecté ailleurs, ou une clé d'accès d'un autre compte donnée sous une session fermée, ne touchent donc jamais
// à l'autre compte : la route répond comme sans session.

let compte: string | null = null;

export function retenirCompteOnglet(utilisateur: string): void {
  compte = utilisateur;
}

/** L'en-tête du compte de l'onglet, s'il est connu. */
export function enteteCompte(): Record<string, string> {
  return compte ? { [ENTETE_COMPTE]: compte } : {};
}

/** Le compte de l'onglet, pour ce qui se fait à un geste (un clic, une touche) ; null avant la coquille. */
export const compteOnglet = (): string | null => compte;

/**
 * Le compte que la coquille montre, connu dès le rendu : ce qu'un écran lit ou garde dans l'onglet à son arrivée (le message
 * en cours, lib/clone-cible.ts) le porte. `compteOnglet` ne suffit pas là : la coquille ne le dit qu'après les effets de ses
 * écrans, qui liraient encore le compte d'avant.
 */
export const CompteOnglet = createContext<string | null>(null);
export const useCompteOnglet = () => useContext(CompteOnglet);
