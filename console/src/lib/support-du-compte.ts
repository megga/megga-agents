import "server-only";
import { prenomAPart } from "./clone";
import { identifiantSupportDe } from "./clone-support";
import type { Base } from "./donnees/base";
import { accesSupport, supportBranche } from "./support-en-ligne";

/**
 * L'accès d'un compte au support en ligne, le même depuis son clone et depuis l'espace de son entreprise : une personne qui a
 * les deux retrouve ses échanges. null si le support n'est pas branché.
 */
export async function supportDuCompte(b: Base, u: { utilisateur: string; courriel: string; nom: string }) {
  if (!supportBranche()) return null;
  return accesSupport({ identifiant: await identifiantSupportDe(b, u.utilisateur), courriel: u.courriel, prenom: (await prenomAPart(b, u.utilisateur)) ?? u.nom });
}
