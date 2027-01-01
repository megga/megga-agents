import "server-only";
import { cache } from "react";
import { auClone } from "./clone";
import type { EtatAccueil } from "./clone-accueil";
import { lireProfilOuNull, PROFIL_DEFAUT, type Profil } from "./clone-premiers-pas";
import { type Paiement, paiementDe } from "./clone-paiement";
import { type EtatPause, pauseDe } from "./clone-pause";

/**
 * Une lecture de la porte bornée dans le temps, la session de la porte comprise (elle peut attendre plus que l'appel) : passé
 * ce délai, sa valeur de repli. Le logiciel ne reste jamais blanc derrière une porte lente.
 */
export async function borne<T>(ms: number, lecture: () => Promise<T>, repli: T): Promise<T> {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([lecture().catch(() => repli), new Promise<T>((r) => (minuterie = setTimeout(() => r(repli), ms)))]);
  } finally {
    clearTimeout(minuterie);
  }
}

/**
 * Le clone du titulaire tel que la porte le garde (GET /profil, contrat du 30.11.2026) : sa mascotte, ou son avatar et son
 * prénom ; null quand la porte ne répond pas dans les 3 secondes ou rend autre chose. L'onboarding ne le prend qu'ainsi :
 * jamais Zephi à la place du clone choisi. Une seule lecture par requête.
 */
export const profilDeLaPorte = cache(
  (titulaire: string): Promise<Profil | null> =>
    borne(3_000, async () => lireProfilOuNull(await auClone<unknown>(titulaire, "/profil", undefined, process.env, 3_000)), null),
);

/**
 * Le clone du titulaire tel qu'il l'a choisi à l'onboarding (lot 6), pour tout le logiciel. Une porte qui ne le sait pas
 * encore, ou lente, ou en panne, laisse Zephi, la mascotte par défaut de la toile : le logiciel s'ouvre toujours.
 */
export const profilDuClone = cache(async (titulaire: string): Promise<Profil> => (await profilDeLaPorte(titulaire)) ?? PROFIL_DEFAUT);

/**
 * L'abonnement du titulaire (GET /paiement, lot 3 de l'audit), relu champ par champ ; null quand la porte ne répond pas dans
 * les 5 secondes ou rend autre chose (rien n'est alors imposé). Une seule lecture par requête.
 */
export const paiementDuClone = cache(
  async (titulaire: string): Promise<Paiement | null> => paiementDe(await borne(5_000, () => auClone<unknown>(titulaire, "/paiement", undefined, process.env, 5_000), null)),
);

/**
 * Le clone en marche, en pause ou arrêté par MEGGA (GET /moi) ; null quand la porte ne répond pas dans les 3 secondes ou rend
 * autre chose : l'écran ne dit alors rien de faux. Une seule lecture par requête.
 */
export const pauseDuClone = cache(
  (titulaire: string): Promise<EtatPause | null> => borne(3_000, async () => pauseDe(await auClone<unknown>(titulaire, "/moi", undefined, process.env, 3_000)), null),
);

/**
 * Où en est le clone (GET /accueil) : l'onboarding fini (termine), ses comptes, ses curseurs, sa construction. null quand la
 * porte ne répond pas dans les 5 secondes, session comprise (la conversation dit la panne, elle ne mène nulle part). Une
 * seule lecture par requête.
 */
export const etatDuClone = cache(
  (titulaire: string): Promise<EtatAccueil | null> => borne(5_000, () => auClone<EtatAccueil>(titulaire, "/accueil", undefined, process.env, 5_000), null),
);
