import "server-only";
import { cache } from "react";
import { auClone } from "./clone";
import type { EtatAccueil } from "./clone-accueil";
import { lireProfilOuNull, PROFIL_DEFAUT, type Profil } from "./clone-premiers-pas";

/**
 * Le clone du titulaire tel que la porte le garde (GET /profil, contrat du 30.11.2026) : sa mascotte, ou son avatar et son
 * prénom ; null quand la porte ne répond pas ou rend autre chose. L'onboarding ne le prend qu'ainsi : jamais Zephi à la place
 * du clone choisi. Une seule lecture par requête.
 */
export const profilDeLaPorte = cache(async (titulaire: string): Promise<Profil | null> => {
  try {
    return lireProfilOuNull(await auClone<unknown>(titulaire, "/profil", undefined, process.env, 5_000));
  } catch {
    return null;
  }
});

/**
 * Le clone du titulaire tel qu'il l'a choisi à l'onboarding (lot 6), pour tout le logiciel. Une porte qui ne le sait pas
 * encore, ou en panne, laisse Zephi, la mascotte par défaut de la toile : le logiciel s'ouvre toujours.
 */
export const profilDuClone = cache(async (titulaire: string): Promise<Profil> => (await profilDeLaPorte(titulaire)) ?? PROFIL_DEFAUT);

/**
 * Où en est le clone (GET /accueil) : l'onboarding fini (termine), ses comptes, ses curseurs, sa construction. null quand la
 * porte ne répond pas dans les 5 secondes (la conversation dit la panne, elle ne mène nulle part). Une seule lecture par
 * requête.
 */
export const etatDuClone = cache(async (titulaire: string): Promise<EtatAccueil | null> => {
  try {
    return await auClone<EtatAccueil>(titulaire, "/accueil", undefined, process.env, 5_000);
  } catch {
    return null;
  }
});
