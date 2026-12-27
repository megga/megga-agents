import "server-only";
import type { Base } from "@/lib/donnees/base";
import { garderPrenomAPart, prenomAPart } from "@/lib/clone";
import { poserPhoto, retirerPhoto } from "./photo";

// Le nom et la photo du compte d'un externe qui a aussi un clone, changés dans son entreprise (api/admin/compte). Better Auth
// lui ferme /update-user (lib/auth.ts : le prénom d'un clone change aussi dans son instance) ; les routes gardées écrivent donc
// ici, la preuve d'identité donnée, sur le seul compte de la session. L'image n'est jamais que l'adresse rendue par poserPhoto.

/**
 * Le nom du compte dans l'entreprise. Le prénom du clone ne bouge pas : s'il était encore le nom du compte, l'ancien nom est
 * gardé à part, dans la même transaction.
 */
export async function changerNom(b: Base, utilisateur: string, nom: string, maintenant = new Date()): Promise<void> {
  await b.transaction(async (tx) => {
    const ancien = (await tx.un<{ name: string | null }>('SELECT name FROM "user" WHERE id = ?', utilisateur))?.name;
    if (ancien === nom) return;
    if (ancien && (await prenomAPart(tx, utilisateur)) === null) await garderPrenomAPart(tx, utilisateur, ancien);
    await tx.ecrire('UPDATE "user" SET name = ?, "updatedAt" = ? WHERE id = ?', nom, maintenant.toISOString(), utilisateur);
  });
}

const ecrireImage = (tx: Base, utilisateur: string, image: string | null, maintenant: Date) =>
  tx.ecrire('UPDATE "user" SET image = ?, "updatedAt" = ? WHERE id = ?', image, maintenant.toISOString(), utilisateur);

/** La photo vérifiée et rangée (photo.ts), et le champ image du compte qui pointe vers elle ; rend son adresse. */
export function changerPhoto(b: Base, utilisateur: string, donnees: string, type: string, maintenant = new Date()): Promise<string> {
  return b.transaction(async (tx) => {
    const image = await poserPhoto(tx, utilisateur, donnees, type, maintenant);
    await ecrireImage(tx, utilisateur, image, maintenant);
    return image;
  });
}

export async function oterPhoto(b: Base, utilisateur: string, maintenant = new Date()): Promise<void> {
  await b.transaction(async (tx) => {
    await retirerPhoto(tx, utilisateur);
    await ecrireImage(tx, utilisateur, null, maintenant);
  });
}
