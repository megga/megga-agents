import "server-only";
import { cache } from "react";
import { auClone } from "./clone";
import type { EtatAccueil } from "./clone-accueil";
import { lireProfil, PROFIL_DEFAUT, type Profil } from "./clone-premiers-pas";

/**
 * Le clone du titulaire tel qu'il l'a choisi à l'onboarding (lot 6) : sa mascotte, ou son avatar et son prénom, gardés à la
 * porte (GET /profil, contrat du 30.11.2026). Une porte qui ne le sait pas encore, ou en panne, laisse Zephi, la mascotte par
 * défaut de la toile : le logiciel s'ouvre toujours. Une seule lecture par requête.
 */
export const profilDuClone = cache(async (titulaire: string): Promise<Profil> => {
  try {
    return lireProfil(await auClone<unknown>(titulaire, "/profil", undefined, process.env, 5_000));
  } catch {
    return PROFIL_DEFAUT;
  }
});

/**
 * Où en est le clone (GET /accueil) : l'onboarding fini (termine), ses comptes, ses curseurs, sa construction. null quand la
 * porte ne répond pas (le logiciel le dit, il ne mène nulle part). Une seule lecture par requête : la mise en page du logiciel
 * et sa page la partagent.
 */
export const etatDuClone = cache(async (titulaire: string): Promise<EtatAccueil | null> => {
  try {
    return await auClone<EtatAccueil>(titulaire, "/accueil");
  } catch {
    return null;
  }
});
