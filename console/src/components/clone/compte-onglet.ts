import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";

// Le compte de cet onglet, dit par l'écran qui le montre : la coquille du logiciel, et hors d'elle les écrans du clone qui
// agissent sur le compte (« Sécurisez votre compte », le parrainage). Les gestes et les relectures le portent (ENTETE_COMPTE,
// aussi par authClient : lib/auth-client.ts), et une route ne sert jamais un autre compte que celui que l'écran montre
// (lib/clone-session.ts, sessionDuCompte ; chez Better Auth, lib/auth.ts, CHEMINS_DU_COMPTE). Un onglet resté sur un compte
// quand un autre s'est connecté ailleurs ne touche donc jamais à l'autre compte : la route répond comme sans session. Ce qui
// suit le cookie sans en-tête : l'image de l'avatar (une balise img), et le rendu des pages par le serveur. La coquille, la
// conversation et les écrans hors du logiciel ont une clé par compte : relus pour un autre compte, ils repartent de zéro. Les
// autres pages du logiciel gardent leur état, mais leurs gestes portent le compte de la coquille, et sont refusés.

let compte: string | null = null;

/**
 * Retient le compte de l'onglet, et rend de quoi l'oublier. L'écran le dit dans un useLayoutEffect : avant les effets de ses
 * enfants, dont les premières lectures le portent déjà ; et l'oublie quand il se démonte ou se cache.
 */
export function retenirCompteOnglet(utilisateur: string): () => void {
  compte = utilisateur;
  return () => {
    if (compte === utilisateur) compte = null;
  };
}

/** L'en-tête du compte de l'onglet, s'il est connu. */
export function enteteCompte(): Record<string, string> {
  return compte ? { [ENTETE_COMPTE]: compte } : {};
}
