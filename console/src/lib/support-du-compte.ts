import "server-only";
import { membreEnCours } from "./admin/membres";
import { prenomAPart } from "./clone";
import { identifiantSupportDe } from "./clone-support";
import type { Base } from "./donnees/base";
import { accesSupport, supportBranche } from "./support-en-ligne";

/** Ce compte est-il celui d'un client entreprise : une place en cours chez l'une d'elles, l'équipe de MEGGA à part. */
async function estEntreprise(b: Base, utilisateur: string): Promise<boolean> {
  const m = await membreEnCours(b, utilisateur);
  return !!m?.externe && m.perimetre !== "tous" && m.perimetre.length > 0;
}

/**
 * L'accès d'un compte au support en ligne, le même depuis son clone et depuis l'espace de son entreprise : une personne qui a
 * les deux retrouve ses échanges, et reste une entreprise. null si le support n'est pas branché.
 */
export async function supportDuCompte(b: Base, u: { utilisateur: string; courriel: string; nom: string }) {
  if (!supportBranche()) return null;
  return accesSupport({
    identifiant: await identifiantSupportDe(b, u.utilisateur),
    courriel: u.courriel,
    prenom: (await prenomAPart(b, u.utilisateur)) ?? u.nom,
    entreprise: await estEntreprise(b, u.utilisateur),
  });
}
