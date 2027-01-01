import { oublierSupport } from "./support-en-ligne";

// « À bientôt » (la toile, Pièces : Deconnexion ; Logiciel : « se déconnecter : le logiciel s'efface, puis À bientôt ») :
// l'écran qui suit la déconnexion et la suppression du compte. Le logiciel s'efface 0,42 s, puis une vraie navigation vers
// /clone/a-bientot, qui vide la page (cacheComponents garderait sinon les écrans du titulaire). Le prénom passe par
// sessionStorage, propre à cet onglet : jamais dans l'adresse, qui reste dans l'historique et les journaux.

export const ADRESSE_A_BIENTOT = "/clone/a-bientot";
const CLE = "clone-a-bientot";
/** La durée de l'effacement du logiciel (la toile, .lg-racine.sortie : 0,42 s), celle de lg-sortie dans globals.css. */
export const DUREE_SORTIE = 420;

/** Le prénom du titulaire, retenu par la coquille du logiciel pour l'écran qui suit son départ. */
let prenomDuLogiciel = "";
export function retenirPrenom(prenom: string) {
  prenomDuLogiciel = prenom;
}

/** Le prénom gardé pour « À bientôt », dans cet onglet ; null sans prénom ou sans stockage. */
export function prenomGarde(): string | null {
  try {
    const p = sessionStorage.getItem(CLE)?.trim();
    return p ? p : null;
  } catch {
    return null;
  }
}

/**
 * Le prénom de l'écran, lu une seule fois par page : il quitte aussitôt le stockage de l'onglet (une adresse rouverte, un
 * onglet dupliqué ne le montrent plus) et reste en mémoire le temps de la page.
 */
let prenomLu: string | null | undefined;
export function prenomDeLaPage(): string | null {
  if (prenomLu === undefined) {
    prenomLu = prenomGarde();
    oublierPrenom();
  }
  return prenomLu;
}

/** Le prénom n'a plus à rester dans l'onglet. */
export function oublierPrenom() {
  try {
    sessionStorage.removeItem(CLE);
  } catch {
    // le stockage refusé : rien n'y est gardé
  }
}

/**
 * Partir vers « À bientôt » : le support fermé et ses traces effacées, le prénom gardé dans l'onglet, l'effacement du logiciel
 * s'il est ouvert (sauf mouvement réduit), puis une vraie navigation. La session est déjà fermée par l'appelant.
 */
export async function partirVersABientot(prenom: string = prenomDuLogiciel): Promise<void> {
  oublierSupport();
  try {
    if (prenom.trim()) sessionStorage.setItem(CLE, prenom.trim());
    else sessionStorage.removeItem(CLE);
  } catch {
    // le stockage refusé : l'écran ira à la connexion, faute de prénom
  }
  const racine = document.documentElement;
  if (racine.classList.contains("logiciel-actif") && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    racine.classList.add("logiciel-sortie");
    await new Promise((fini) => setTimeout(fini, DUREE_SORTIE));
  }
  window.location.replace(ADRESSE_A_BIENTOT);
}
