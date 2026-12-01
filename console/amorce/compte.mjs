// L'effacement d'un compte de la console, en un seul endroit (phase 6 de la base chez Cloudflare, lot 4 ; D6 ; relecture de
// la phase 6, point 5 : un seul contrat pour le rejeu). Du JavaScript sans dépendance, hors de Next : trois appelants le
// partagent, chacun avec sa base, toujours dans une transaction ouverte par lui :
//  - la suppression d'un compte en ligne (console/src/lib/clone.ts, effacerCompte), sur la base de la console ;
//  - le rejeu du registre d'effacements par l'amorce, après chaque restauration (amorce/effacements.mjs, node:sqlite) ;
//  - le rejeu par l'outil de la migration, sur la copie SQLite et sur Neon au retour (console/migration, pg).
// La base reçue a les méthodes de la console (console/src/lib/donnees/base.ts) : tous(sql, ...params) et
// ecrire(sql, ...params) qui rend { changements } ; le SQL s'écrit une fois, avec des « ? », pour les deux moteurs.
//
// Ce qui identifie une personne au registre : « compte:<identifiant> », l'identifiant que Better Auth donne au compte
// (tiré au hasard, jamais redonné), sous une empreinte HMAC-SHA256 à la clé de la cellule (porte/src/effacements.js).
// Jamais une adresse, ni en clair ni en empreinte : une personne qui revient avec la même adresse est un compte neuf.
// D'où le rejeu sans heure : un identifiant effacé ne sert jamais à un compte écrit plus tard (le registre garde l'heure
// de la demande pour les clients du noyau, dont la personne est un numéro qui peut revenir).

import { createHmac } from "node:crypto";

/**
 * Ce que l'effacement d'un compte retire, dans cet ordre (les sessions, comptes, facteurs et clés avant le compte, que leurs
 * clés étrangères visent) : [table, colonne qui nomme le compte]. Les mêmes lignes qu'avant le lot 4 (lib/clone.ts,
 * effacerCompte) : la suppression en ligne et le rejeu effacent exactement la même chose.
 */
export const LIGNES_DU_COMPTE = Object.freeze([
  ["session", "userId"],
  ["account", "userId"],
  ["twoFactor", "userId"],
  ["passkey", "userId"],
  ["compte_connexion", "utilisateur"],
  ["compte_photo", "utilisateur"],
  ["clone_compte", "utilisateur"],
  // L'identifiant de support (lib/clone-support.ts).
  ["clone_support", "utilisateur"],
  // Google, Microsoft, Apple (lib/fournisseurs.ts) : l'adresse d'un compte lié et sa garantie.
  ["compte_fournisseur", "utilisateur"],
  // Les accords donnés, leurs versions et leurs dates (src/lib/accords.ts, lot 1 de l'audit).
  ["compte_accord", "utilisateur"],
  ["user", "id"],
]);

const nom = (x) => `"${x}"`;
const EMPREINTE = /^[0-9a-f]{64}$/;

/** Ce qui identifie un compte au registre d'effacements (jamais son adresse). */
export const personneDuCompte = (utilisateur) => `compte:${utilisateur}`;

/** L'empreinte d'une personne au registre : HMAC-SHA256 sous la clé de la cellule, comme porte/src/effacements.js. */
export function empreinte(cle, personne) {
  if (!EMPREINTE.test(String(cle ?? ""))) throw new Error("clé du registre invalide");
  return createHmac("sha256", Buffer.from(cle, "hex")).update(String(personne), "utf8").digest("hex");
}

/**
 * @typedef {{ tous(sql: string, ...params: unknown[]): Promise<Record<string, unknown>[]>; ecrire(sql: string, ...params: unknown[]): Promise<{ changements: number }> }} BaseDeRejeu
 */

/**
 * Efface un compte dans `tx`, déjà dans une transaction ; `tables` : les tables présentes (toutes si absent). Rend le
 * nombre de lignes effacées.
 * @param {BaseDeRejeu} tx
 * @param {string} utilisateur
 * @param {Set<string> | null} [tables]
 * @returns {Promise<number>}
 */
export async function effacerUnCompte(tx, utilisateur, tables = null) {
  if (typeof utilisateur !== "string" || !utilisateur) throw new Error("compte : un identifiant est attendu");
  let lignes = 0;
  for (const [table, colonne] of LIGNES_DU_COMPTE) {
    if (tables && !tables.has(table)) continue;
    lignes += (await tx.ecrire(`DELETE FROM ${nom(table)} WHERE ${nom(colonne)} = ?`, utilisateur)).changements;
  }
  return lignes;
}

/**
 * Le registre d'effacements rejoué dans `tx` ({cle, entrees : [{e, quand}]}, tel que la réserve le rend) : chaque compte de
 * la base dont l'empreinte est au registre est effacé, ses lignes entières (pas d'heure : un identifiant n'est jamais
 * redonné). `tables` : les tables présentes, la base d'un export ancien pouvant en avoir moins. Rend { personnes (les
 * comptes vus dans la base), effacees (les comptes effacés), lignes }. Le même registre rejoué deux fois ne change plus
 * rien : la même base, à toute heure.
 */
/**
 * @param {BaseDeRejeu} tx
 * @param {unknown} registre
 * @param {Set<string> | null} [tables]
 * @returns {Promise<{ personnes: number; effacees: number; lignes: number }>}
 */
export async function rejouerRegistre(tx, registre, tables = null) {
  const r = /** @type {{ cle?: unknown; entrees?: unknown } | null} */ (registre);
  const entrees = Array.isArray(r?.entrees) ? r.entrees : [];
  const lues = entrees.map((x) => (typeof x === "string" ? x : x?.e));
  // Une entrée illisible (le registre abîmé) : refus, jamais un effacement oublié sans bruit (relecture de la PR 315).
  const illisibles = lues.filter((e) => typeof e !== "string" || !EMPREINTE.test(e)).length;
  if (illisibles) throw new Error(`registre d'effacements illisible : ${illisibles} entrée(s) mal formée(s), rien n'est rejoué`);
  const voulues = new Set(lues);
  if (!voulues.size) return { personnes: 0, effacees: 0, lignes: 0 };
  const cle = String(r?.cle ?? "");
  const vus = new Set();
  for (const [table, colonne] of LIGNES_DU_COMPTE) {
    if (tables && !tables.has(table)) continue;
    for (const l of await tx.tous(`SELECT DISTINCT ${nom(colonne)} AS id FROM ${nom(table)}`)) if (typeof l.id === "string" && l.id) vus.add(l.id);
  }
  let effacees = 0;
  let lignes = 0;
  for (const id of [...vus].sort()) {
    if (!voulues.has(empreinte(cle, personneDuCompte(id)))) continue;
    const n = await effacerUnCompte(tx, id, tables);
    if (n) effacees += 1;
    lignes += n;
  }
  return { personnes: vus.size, effacees, lignes };
}

/**
 * Ce qu'une restauration ferme (décision de Julien du 01.12.2026 ; docs/base-cloudflare/phase-6-lot-4.md, section 7) :
 * toutes les sessions ; les jetons en cours de Better Auth (verification : un défi de double authentification, l'état d'une
 * connexion par Google ou Microsoft, le jeton de remise du mot de passe) ; les codes par e-mail de la console (clone_code :
 * l'inscription, la preuve d'identité, le mot de passe oublié, 10 minutes). La confirmation par la recopie protège d'une
 * panne, pas d'une restauration volontaire à un instant d'avant une révocation : ce qui a été fermé ou utilisé après cet
 * instant reviendrait. Tout le monde se reconnecte ; un code en cours est à redemander.
 */
export const FERMEES_A_LA_RESTAURATION = Object.freeze(["session", "verification", "clone_code"]);

/**
 * @param {BaseDeRejeu} tx
 * @param {Set<string> | null} [tables]
 * @returns {Promise<{ sessions: number; jetons: number; codes: number }>}
 */
export async function fermerLesSessions(tx, tables = null) {
  /** @type {Record<string, number>} */
  const n = {};
  // Une table absente (une base d'un export ancien) : rien à fermer.
  for (const table of FERMEES_A_LA_RESTAURATION) n[table] = tables && !tables.has(table) ? 0 : (await tx.ecrire(`DELETE FROM ${nom(table)}`)).changements;
  return { sessions: n.session, jetons: n.verification, codes: n.clone_code };
}

