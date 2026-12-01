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
