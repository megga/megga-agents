import "server-only";
import { APIError } from "better-auth/api";
import { generateRandomString, symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import type { Base } from "./donnees/base";
import { TC } from "./textes-clone";

// Les codes de secours d'un clone ouvert depuis le compte d'une entreprise, dès sa première clé d'accès, sans l'application
// d'authentification (décision de Julien du 22.12.2026). Ils vivent là où Better Auth 1.7.25 garde ceux de l'application (la
// ligne twoFactor du compte, dix codes chiffrés) : la vérification, l'usage unique et l'effacement avec le compte sont les
// siens. Le compte n'a pas la double authentification pour autant (user.twoFactorEnabled reste faux) : sa connexion ne demande
// aucun code. Le secret de l'application manque ; CODES_SEULS en tient la place.
//
// Un compte n'a qu'un jeu, et ce jeu le suit : l'application activée ou retirée, les codes encore valables restent les mêmes.
// Better Auth, lui, les remplace dès /two-factor/enable et les efface à /two-factor/disable. Le jeu est donc mis de côté avant
// l'appel (garer) et remis après (remettre). Entre les deux, aucun code ne vaut : un code n'est jamais accepté puis remis.

type Cle = Parameters<typeof symmetricEncrypt>[0]["key"];

/** À la place du secret de l'application. Ce n'est pas un texte chiffré : rien ne le lit, et /two-factor/enable le remplace. */
export const CODES_SEULS = "codes-seuls";

/** Dix codes comme ceux de Better Auth (backupCode2fa) : dix lettres et chiffres, un tiret au milieu. */
export const nouveauxCodes = (): string[] =>
  Array.from({ length: 10 }, () => generateRandomString(10, "a-z", "0-9", "A-Z")).map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);

export const chiffrerCodes = (key: Cle, codes: string[]): Promise<string> => symmetricEncrypt({ key, data: JSON.stringify(codes) });
const lireCodes = async (key: Cle, chiffres: string) => JSON.parse(await symmetricDecrypt({ key, data: chiffres })) as string[];

/** Ce compte a-t-il reçu ses codes sans l'application ? Appelée pour un compte qui a une clé d'accès et pas l'application. */
export async function secoursSansAppli(b: Base, utilisateur: string): Promise<boolean> {
  return !!(await b.un(
    'SELECT 1 AS n FROM clone_compte c JOIN "twoFactor" t ON t."userId" = c.utilisateur WHERE c.utilisateur = ? AND c.facteur_exige <> 0 AND c.secours_le IS NOT NULL',
    utilisateur,
  ));
}

/** La ligne de ce compte n'a-t-elle que des codes, sans secret d'application ? */
export async function codesSeuls(b: Base, utilisateur: string): Promise<boolean> {
  return !!(await b.un('SELECT 1 AS n FROM "twoFactor" WHERE "userId" = ? AND secret = ?', utilisateur, CODES_SEULS));
}

async function poser(tx: Base, utilisateur: string, chiffres: string, maintenant: Date): Promise<void> {
  // Une activation de l'application commencée puis laissée a pu laisser une ligne, dont personne n'a vu les codes.
  await tx.ecrire('DELETE FROM "twoFactor" WHERE "userId" = ?', utilisateur);
  await tx.ecrire('INSERT INTO "twoFactor" (id, secret, "backupCodes", "userId", verified) VALUES (?, ?, ?, ?, ?)', generateRandomString(32), CODES_SEULS, chiffres, utilisateur, false);
  await tx.ecrire("UPDATE clone_compte SET secours_le = ? WHERE utilisateur = ?", maintenant.toISOString(), utilisateur);
}

/**
 * Les dix premiers codes d'un compte qui a une clé d'accès sans l'application, créés une seule fois : null s'il a déjà les
 * siens, ou si son clone ne les attend pas. Le tout se relit dans la transaction.
 */
export async function creerSecours(b: Base, utilisateur: string, key: Cle, maintenant = new Date()): Promise<string[] | null> {
  const codes = nouveauxCodes();
  const chiffres = await chiffrerCodes(key, codes);
  return b.transaction(async (tx) => {
    if (changementEnCours(utilisateur)) return null;
    const attendus = await tx.un(
      `SELECT 1 AS n FROM clone_compte c JOIN "user" u ON u.id = c.utilisateur
       WHERE c.utilisateur = ? AND c.facteur_exige <> 0 AND COALESCE(u."twoFactorEnabled", 0) = 0
         AND EXISTS (SELECT 1 FROM passkey p WHERE p."userId" = c.utilisateur)`,
      utilisateur,
    );
    if (!attendus || (await secoursSansAppli(tx, utilisateur))) return null;
    await poser(tx, utilisateur, chiffres, maintenant);
    return codes;
  });
}

/** Les gestes de Better Auth qui écrivent les codes d'un compte. */
export const CHEMINS_CODES_ECRITS = ["/two-factor/enable", "/two-factor/disable", "/two-factor/generate-backup-codes"];

/** Le jeu d'un compte mis de côté : sa ligne, ses codes chiffrés, et ce qui en tient la place (aucun code). */
export type Gare = { utilisateur: string; chemin: string; jeu: { id: string; codes: string; place: string } | null };

/** Un seul changement des codes à la fois par compte ; la console tient dans un seul processus (hebergement/). */
const enCours = new Map<string, number>();
/** Un geste mort sans fin ne retient pas le suivant plus longtemps. */
const GESTE_MAX_MS = 30_000;

/** Les codes de ce compte changent-ils en ce moment (l'application qui s'active ou se retire) ? */
export const changementEnCours = (utilisateur: string): boolean => Date.now() - (enCours.get(utilisateur) ?? 0) < GESTE_MAX_MS;

/**
 * Avant un geste de Better Auth qui écrit les codes : le jeu à garder est mis de côté, par une écriture qui ne vaut que sur les
 * codes lus juste avant (un code employé au même instant gagne, et le jeu est relu sans lui ; sinon c'est lui qui est refusé).
 * Un second geste du même compte est refusé tant que le premier n'a pas fini. `appli` : le compte a l'application.
 */
export async function garer(b: Base, utilisateur: string, chemin: string, appli: boolean, key: Cle): Promise<Gare> {
  if (changementEnCours(utilisateur)) throw new APIError("CONFLICT", { code: "CODES_EN_COURS", message: TC.erreurGenerale });
  enCours.set(utilisateur, Date.now());
  const g: Gare = { utilisateur, chemin, jeu: null };
  try {
    const garder = chemin === "/two-factor/disable" ? appli : chemin === "/two-factor/enable" && !appli && (await secoursSansAppli(b, utilisateur));
    while (garder && !g.jeu) {
      const l = await b.un<{ id: string; codes: string }>('SELECT id, "backupCodes" AS codes FROM "twoFactor" WHERE "userId" = ?', utilisateur);
      if (!l) break;
      const place = await chiffrerCodes(key, []);
      const { changements } = await b.ecrire('UPDATE "twoFactor" SET "backupCodes" = ? WHERE id = ? AND "backupCodes" = ?', place, l.id, l.codes);
      if (changements) g.jeu = { ...l, place };
    }
    return g;
  } catch (e) {
    enCours.delete(utilisateur);
    throw e;
  }
}

/**
 * Après le geste : le jeu remis. `reussi` : Better Auth l'a fait.
 * - L'application en cours d'activation : ses codes neufs cèdent la place à ceux du compte, rendus ici pour que l'écran montre
 *   ceux qui valent. Sans code encore valable, les neufs restent.
 * - L'application retirée : le jeu revient sans elle, avec la clé d'accès qui reste. Une connexion commencée avec elle ne se
 *   finit plus.
 * - Un geste refusé : tout est comme avant.
 */
export async function remettre(b: Base, g: Gare, reussi: boolean, key: Cle, maintenant = new Date()): Promise<string[] | null> {
  const { utilisateur, chemin, jeu } = g;
  try {
    if (!jeu) return null;
    if (!reussi) {
      await b.ecrire('UPDATE "twoFactor" SET "backupCodes" = ? WHERE id = ? AND "backupCodes" = ?', jeu.codes, jeu.id, jeu.place);
      return null;
    }
    if (chemin === "/two-factor/disable") {
      await b.transaction(async (tx) => {
        await tx.ecrire("DELETE FROM verification WHERE value = ? AND identifier LIKE '2fa-%'", utilisateur);
        await poser(tx, utilisateur, jeu.codes, maintenant);
      });
      return null;
    }
    const codes = await lireCodes(key, jeu.codes);
    if (!codes.length) return null;
    await b.ecrire('UPDATE "twoFactor" SET "backupCodes" = ? WHERE id = ?', jeu.codes, jeu.id);
    return codes;
  } finally {
    enCours.delete(utilisateur);
  }
}
