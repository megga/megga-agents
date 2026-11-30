import "server-only";
import { cache } from "react";
import { auClone } from "./clone";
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
