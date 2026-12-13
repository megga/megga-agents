import "server-only";
import { createHash } from "node:crypto";
import type { Base } from "./donnees/base";

// La page d'accord de WooCommerce (sous-lot 26.8) : la boutique envoie la clé à notre route de rappel, de serveur à serveur,
// sans la session du titulaire. La console note donc, à la demande de la page d'accord, à quel titulaire son état appartient :
// l'empreinte de l'état seule (jamais l'état), 10 minutes, à usage unique. Le clone garde l'état lui-même et en reste juge.

/** La vie d'un état, celle du clone. */
export const ACCORD_MS = 10 * 60_000;

export async function creerTableAccordCle(b: Base): Promise<void> {
  await b.executer(`CREATE TABLE IF NOT EXISTS clone_accord_cle (
    empreinte TEXT PRIMARY KEY,
    titulaire TEXT NOT NULL,
    expire_le TEXT NOT NULL
  )`);
}

const empreinte = (etat: string) => createHash("sha256").update(etat).digest("hex");

/** L'état d'une page d'accord, lié à son titulaire ; les états échus s'effacent au passage. */
export async function noterAccord(b: Base, etat: string, titulaire: string, maintenant = new Date()): Promise<void> {
  await b.transaction(async (tx) => {
    await tx.ecrire("DELETE FROM clone_accord_cle WHERE expire_le < ?", maintenant.toISOString());
    await tx.ecrire("DELETE FROM clone_accord_cle WHERE empreinte = ?", empreinte(etat));
    await tx.ecrire(
      "INSERT INTO clone_accord_cle (empreinte, titulaire, expire_le) VALUES (?, ?, ?)",
      empreinte(etat),
      titulaire,
      new Date(maintenant.getTime() + ACCORD_MS).toISOString(),
    );
  });
}

/** Le titulaire d'un état, une fois : la ligne s'efface à la lecture, les échues au passage. null pour un état inconnu ou échu. */
export async function prendreAccord(b: Base, etat: string, maintenant = new Date()): Promise<string | null> {
  return b.transaction(async (tx) => {
    await tx.ecrire("DELETE FROM clone_accord_cle WHERE expire_le < ?", maintenant.toISOString());
    const l = await tx.un<{ titulaire: string; expire_le: string }>("SELECT titulaire, expire_le FROM clone_accord_cle WHERE empreinte = ?", empreinte(etat));
    if (!l) return null;
    await tx.ecrire("DELETE FROM clone_accord_cle WHERE empreinte = ?", empreinte(etat));
    return Date.parse(l.expire_le) > maintenant.getTime() ? l.titulaire : null;
  });
}

/**
 * Un état abandonné (WooCommerce refusé dans la boutique) : sa ligne s'efface, seulement si elle est à ce titulaire. Un autre
 * titulaire qui connaîtrait l'état ne peut pas défaire l'essai en cours d'un autre.
 */
export async function abandonnerAccord(b: Base, etat: string, titulaire: string): Promise<void> {
  await b.ecrire("DELETE FROM clone_accord_cle WHERE empreinte = ? AND titulaire = ?", empreinte(etat), titulaire);
}
