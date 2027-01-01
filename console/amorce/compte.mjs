// L'effacement d'un compte de la console, en un seul endroit (phase 6 de la base chez Cloudflare, lot 4 ; D6 ; relecture de
// la phase 6, point 5 : un seul contrat pour le rejeu). Du JavaScript sans dépendance, hors de Next : deux appelants le
// partagent, chacun avec sa base, toujours dans une transaction ouverte par lui :
//  - la suppression d'un compte en ligne (console/src/lib/clone.ts, effacerCompte), sur la base de la console ;
//  - le rejeu du registre d'effacements par l'amorce, après chaque restauration (amorce/effacements.mjs, node:sqlite).
// Le rejeu par l'outil de la migration, sur Neon, est retiré avec Neon le 14.12.2026.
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
 * clés étrangères visent) : [table, colonne qui nomme le compte]. La suppression en ligne (lib/clone.ts, effacerCompte) et le
 * rejeu effacent exactement la même chose ; le rejeu cherche aussi dans ces colonnes les comptes de la base.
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
  // Ajoutées le 01.12.2026 (docs/base-cloudflare/phase-6-lot-4.md, section 7, point 3, décidé par Julien) : un compte
  // supprimé les laissait. Un changement d'adresse en cours, dont la nouvelle adresse en clair (lib/clone-adresse.ts).
  ["clone_adresse", "utilisateur"],
  // L'activité de sécurité pas encore remise au clone (l'appareil, la ville) et les appareils vus (lib/clone-activite.ts).
  ["clone_activite_attente", "utilisateur"],
  ["clone_appareil", "utilisateur"],
  // Ses agents (lib/base.ts), après leur usage (LIGNES_PAR_LE_COMPTE).
  ["agent", "utilisateur"],
  // Sa propre ligne dans l'équipe, et elle seule : un membre qu'il a ajouté (ajoute_par) reste membre (lib/admin/membres.ts).
  // Sans compte, elle n'ouvre plus rien, mais elle comptait encore comme un superadmin (autresSuperadmins).
  ["admin_membre", "utilisateur"],
  // La marque d'un membre qui n'a pas encore prouvé son adresse (lib/admin/invitations.ts).
  ["admin_adresse_a_prouver", "utilisateur"],
  // La marque d'une inscription défaite que le registre avait refusé d'effacer (lib/clone.ts).
  ["clone_inscription_defaite", "utilisateur"],
  ["user", "id"],
]);

const nom = (x) => `"${x}"`;
const EMPREINTE = /^[0-9a-f]{64}$/;

/** Un motif LIKE qui ne trouve que `texte`, tel quel, n'importe où ; le joker et l'échappement neutralisés. */
const contient = (texte) => `%${String(texte).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Les lignes que le compte laisse ailleurs, par ses propres lignes ou à l'intérieur d'une valeur : effacées avant celles de
 * LIGNES_DU_COMPTE (usage_agent passe par ses agents, admin_clone_relance et clone_accord_cle par son lien au clone), jamais lues par le rejeu
 * pour trouver un compte. `tables` : celles dont l'effacement a besoin (une base d'un export ancien peut ne pas les avoir).
 * Chaque `effacer(tx, utilisateur)` rend le nombre de lignes effacées. Un LIKE ne sert qu'à trier sur le moteur (il ignore
 * la casse sous SQLite, pas sous Postgres) : la décision se prend ici, au caractère près, sur les deux moteurs.
 * @type {ReadonlyArray<{ tables: string[]; effacer: (tx: BaseDeRejeu, utilisateur: string) => Promise<number> }>}
 */
export const LIGNES_PAR_LE_COMPTE = Object.freeze([
  {
    // Les messages de ses agents par jour (lib/admin/usage.ts).
    tables: ["usage_agent", "agent"],
    effacer: async (tx, u) => (await tx.ecrire(`DELETE FROM "usage_agent" WHERE "agent" IN (SELECT "id" FROM "agent" WHERE "utilisateur" = ?)`, u)).changements,
  },
  {
    // Une relance de son clone demandée par l'équipe (lib/admin/clones.ts) : le titulaire, que son lien seul relie à lui.
    tables: ["admin_clone_relance", "clone_compte"],
    effacer: async (tx, u) =>
      (await tx.ecrire(`DELETE FROM "admin_clone_relance" WHERE "titulaire" IN (SELECT "titulaire" FROM "clone_compte" WHERE "utilisateur" = ?)`, u)).changements,
  },
  {
    // Une page d'accord de WooCommerce en cours (lib/clone-accord.ts, sous-lot 26.8) : l'empreinte de son état et le
    // titulaire, que son lien seul relie à lui.
    tables: ["clone_accord_cle", "clone_compte"],
    effacer: async (tx, u) =>
      (await tx.ecrire(`DELETE FROM "clone_accord_cle" WHERE "titulaire" IN (SELECT "titulaire" FROM "clone_compte" WHERE "utilisateur" = ?)`, u)).changements,
  },
  {
    // Les jetons en cours de Better Auth qui le nomment (lu dans Better Auth 1.7.25) : son identifiant pour valeur (un appareil
    // de confiance de la double authentification, 30 jours ; une connexion qui attend son code ; une remise du mot de passe),
    // ou cité dans une valeur JSON (le défi d'une clé d'accès, l'état d'une liaison à Google, Microsoft ou Apple). Avec un défi
    // de connexion, son compteur d'essais (2fa-attempts-…).
    tables: ["verification"],
    effacer: async (tx, u) => {
      const cite = JSON.stringify(u);
      const lignes = await tx.tous(`SELECT "id", "identifier", "value" FROM "verification" WHERE "value" = ? OR "value" LIKE ? ESCAPE '\\'`, u, contient(cite));
      let n = 0;
      for (const l of lignes) {
        if (l.value !== u && !String(l.value ?? "").includes(cite)) continue;
        n += (await tx.ecrire(`DELETE FROM "verification" WHERE "id" = ?`, l.id)).changements;
        if (String(l.identifier ?? "").startsWith("2fa-")) n += (await tx.ecrire(`DELETE FROM "verification" WHERE "identifier" = ?`, `2fa-attempts-${l.identifier}`)).changements;
      }
      return n;
    },
  },
  {
    // Ses codes par e-mail en cours (lib/clone-code.ts, cleDeCode) : « motif:compte:adresse », l'adresse en clair. Un code
    // d'inscription, dont la clé est l'adresse seule, n'est à aucun compte.
    tables: ["clone_code"],
    effacer: async (tx, u) => {
      const motif = new RegExp(`^[a-z]+:${u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:`);
      const lignes = await tx.tous(`SELECT "courriel" FROM "clone_code" WHERE "courriel" LIKE ? ESCAPE '\\'`, contient(`:${u}:`));
      let n = 0;
      for (const l of lignes) if (motif.test(String(l.courriel))) n += (await tx.ecrire(`DELETE FROM "clone_code" WHERE "courriel" = ?`, l.courriel)).changements;
      return n;
    },
  },
]);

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
  for (const l of LIGNES_PAR_LE_COMPTE) {
    if (tables && !l.tables.every((t) => tables.has(t))) continue;
    lignes += await l.effacer(tx, utilisateur);
  }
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

