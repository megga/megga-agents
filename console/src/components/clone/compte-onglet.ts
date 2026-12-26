import { createContext, useContext } from "react";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";

// Le compte de cet onglet, dit par l'écran qui le montre : la coquille du logiciel et, hors d'elle, l'étape de sécurité, le
// parrainage et « Presque fini ». Les gestes et les relectures le portent (ENTETE_COMPTE, aussi par authClient :
// lib/auth-client.ts), comme ceux du compte (Sécurité, Mes données, la fenêtre de la preuve), et une route ne sert jamais un
// autre compte que celui que l'écran montre (lib/clone-session.ts, sessionDuCompte). Un onglet resté sur un compte quand un
// autre s'est connecté ailleurs, ou une clé d'accès d'un autre compte donnée sous une session fermée, ne touchent donc jamais
// à l'autre compte : la route répond comme sans session.

let compte: { utilisateur: string } | null = null;

/**
 * Retient le compte de l'onglet, et rend de quoi l'oublier. L'écran le dit dans un useLayoutEffect : avant les effets de ses
 * enfants, dont les premières lectures le portent déjà ; il l'oublie quand il se démonte ou que Next le cache, pour que la
 * connexion, ouverte ensuite dans le même onglet, ne porte aucun compte. Un écran n'oublie que ce qu'il a dit lui-même : celui
 * qui le remplace, même pour le même compte, garde le sien.
 */
export function retenirCompteOnglet(utilisateur: string): () => void {
  const dit = { utilisateur };
  compte = dit;
  return () => {
    if (compte === dit) compte = null;
  };
}

/** L'en-tête du compte de l'onglet, s'il est connu. */
export function enteteCompte(): Record<string, string> {
  return compte ? { [ENTETE_COMPTE]: compte.utilisateur } : {};
}

/** Le compte de l'onglet, pour ce qui se fait à un geste (un clic, une touche) ; null avant la coquille. */
export const compteOnglet = (): string | null => compte?.utilisateur ?? null;

/**
 * Le compte que la coquille montre, connu dès le rendu : ce qu'un écran lit ou garde dans l'onglet à son arrivée (le message
 * en cours, lib/clone-cible.ts) le porte. `compteOnglet` ne suffit pas là : la coquille ne le dit qu'une fois rendue, et un
 * écran qui se rend lirait encore le compte d'avant.
 */
export const CompteOnglet = createContext<string | null>(null);
export const useCompteOnglet = () => useContext(CompteOnglet);
