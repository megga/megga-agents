import "server-only";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, isAPIError } from "better-auth/api";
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
// l'appel (garer) et remis après (remettre). Entre les deux, aucun code ne vaut : un code n'est jamais accepté puis remis. Il
// attend en base, toujours chiffré (clone_compte.jeu_gare) : un geste mort en route se répare avant que ses codes servent encore
// (reparer).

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
    await rendre(tx, utilisateur, maintenant);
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

/** Le premier code de l'application : dans une session ouverte, il l'active. */
const ACTIVATION = "/two-factor/verify-totp";
/** Les gestes de Better Auth qui changent les facteurs ou les codes d'un compte, un seul à la fois. */
export const CHEMINS_UN_SEUL_GESTE = ["/two-factor/enable", "/two-factor/disable", "/two-factor/generate-backup-codes", "/passkey/delete-passkey"];

/**
 * Un geste qui tient son compte. `codes` : le jeu mis de côté, chiffré, s'il y en a un. `attend` : depuis quand il attend que
 * Better Auth commence ; absent, il est à l'œuvre.
 */
export type Geste = { utilisateur: string; chemin: string; codes: string | null; attend?: number };

/**
 * Les gestes en cours, un par compte ; la console tient dans un seul processus (hebergement/). Sur globalThis, comme la base
 * (lib/base.ts) : les pages et les routes n'ont pas toujours le même exemplaire de ce module.
 */
const globale = globalThis as unknown as { gestesFacteurs?: Map<string, Geste> };
const enCours = (globale.gestesFacteurs ??= new Map());
/** Un geste que Better Auth n'a jamais commencé ne retient pas le suivant plus longtemps ; à l'œuvre, il tient jusqu'à sa fin. */
const GESTE_MAX_MS = 30_000;

/** Les facteurs ou les codes de ce compte changent-ils en ce moment ? */
export function changementEnCours(utilisateur: string): boolean {
  const g = enCours.get(utilisateur);
  return !!g && (g.attend === undefined || Date.now() - g.attend < GESTE_MAX_MS);
}

/** Prendre le compte pour un geste, refusé tant qu'un autre n'a pas fini. À libérer toujours (liberer). */
export function prendre(utilisateur: string, chemin: string): Geste {
  if (changementEnCours(utilisateur)) throw new APIError("CONFLICT", { code: "CODES_EN_COURS", message: TC.erreurGenerale });
  const g: Geste = { utilisateur, chemin, codes: null };
  enCours.set(utilisateur, g);
  return g;
}

export function liberer(g: Geste): void {
  if (enCours.get(g.utilisateur) === g) enCours.delete(g.utilisateur);
}

/** Le jeu mis de côté, tel qu'il attend en base : sa ligne, ses codes chiffrés, et ce qui en tient la place (aucun code). */
type Jeu = { id: string; codes: string; place: string };

/**
 * Le jeu mis de côté rendu au compte, d'après ce que le geste a fait : l'application est toujours là, il revient à sa ligne ;
 * elle n'y est pas (retirée, ou pas encore activée), il revient sans elle, et une connexion commencée avec elle ne se finit
 * plus. Rien sans jeu en base : un compte dont le clone est parti ne reçoit pas de codes. `tx` : une transaction ouverte par
 * l'appelant, qui sait qu'aucun autre geste n'est en cours.
 */
export async function rendre(tx: Base, utilisateur: string, maintenant = new Date()): Promise<void> {
  const l = await tx.un<{ jeu: string; exige: number; appli: unknown }>(
    `SELECT c.jeu_gare AS jeu, c.facteur_exige AS exige, u."twoFactorEnabled" AS appli
     FROM clone_compte c JOIN "user" u ON u.id = c.utilisateur WHERE c.utilisateur = ? AND c.jeu_gare IS NOT NULL`,
    utilisateur,
  );
  if (!l) return;
  const jeu = JSON.parse(l.jeu) as Jeu;
  await tx.ecrire("UPDATE clone_compte SET jeu_gare = NULL WHERE utilisateur = ?", utilisateur);
  if (l.appli) {
    await tx.ecrire('UPDATE "twoFactor" SET "backupCodes" = ? WHERE id = ? AND "backupCodes" = ?', jeu.codes, jeu.id, jeu.place);
    return;
  }
  await tx.ecrire("DELETE FROM verification WHERE value = ? AND identifier LIKE '2fa-%'", utilisateur);
  if (l.exige) await poser(tx, utilisateur, jeu.codes, maintenant);
}

/**
 * Avant de lire ou d'employer les codes : le jeu qu'un geste mort a laissé de côté est rendu, jamais pendant un geste en cours.
 * Sans compte (une connexion qui se finit par un code, avant de savoir de qui), tous les jeux laissés.
 */
export async function reparer(b: Base, utilisateur?: string): Promise<void> {
  const laisses = await b.tous<{ u: string }>(
    `SELECT utilisateur AS u FROM clone_compte WHERE jeu_gare IS NOT NULL${utilisateur === undefined ? "" : " AND utilisateur = ?"}`,
    ...(utilisateur === undefined ? [] : [utilisateur]),
  );
  for (const { u } of laisses)
    // Relu dans la transaction : un geste commencé après cette lecture attend son tour dans la file de la base.
    await b.transaction(async (tx) => {
      if (!changementEnCours(u)) await rendre(tx, u);
    });
}

/**
 * Avant un geste de Better Auth : le compte pris, le `controle` du geste passé, puis le jeu à garder mis de côté, par une
 * écriture qui ne vaut que sur les codes lus juste avant (un code employé au même instant gagne, et le jeu est relu sans lui ;
 * sinon c'est lui qui est refusé). Un second geste du même compte est refusé tant que le premier n'a pas fini.
 */
export async function garer(b: Base, utilisateur: string, chemin: string, key: Cle, controle?: () => Promise<void>): Promise<Geste> {
  const g = prendre(utilisateur, chemin);
  try {
    await controle?.();
    const place = await chiffrerCodes(key, []);
    await b.transaction(async (tx) => {
      await rendre(tx, utilisateur);
      const appli = !!(await tx.un('SELECT 1 AS n FROM "user" WHERE id = ? AND "twoFactorEnabled" = 1', utilisateur));
      const garder = chemin === "/two-factor/disable" ? appli : chemin === "/two-factor/enable" && !appli && (await secoursSansAppli(tx, utilisateur));
      while (garder && !g.codes) {
        const l = await tx.un<{ id: string; codes: string }>('SELECT id, "backupCodes" AS codes FROM "twoFactor" WHERE "userId" = ?', utilisateur);
        if (!l) break;
        const { changements } = await tx.ecrire('UPDATE "twoFactor" SET "backupCodes" = ? WHERE id = ? AND "backupCodes" = ?', place, l.id, l.codes);
        if (!changements) continue;
        await tx.ecrire("UPDATE clone_compte SET jeu_gare = ? WHERE utilisateur = ?", JSON.stringify({ ...l, place } satisfies Jeu), utilisateur);
        g.codes = l.codes;
      }
    });
    g.attend = Date.now();
    return g;
  } catch (e) {
    liberer(g);
    throw e;
  }
}

/**
 * Après le geste : le jeu remis, le compte libéré. `reussi` : Better Auth l'a fait.
 * - L'application en cours d'activation : ses codes neufs cèdent la place à ceux du compte, rendus ici pour que l'écran montre
 *   ceux qui valent. Sans code encore valable, les neufs restent.
 * - Sinon, le jeu revient selon ce que le geste a fait (rendre).
 */
export async function remettre(b: Base, g: Geste, reussi: boolean, key: Cle, maintenant = new Date()): Promise<string[] | null> {
  const { utilisateur, chemin } = g;
  // Un geste qui a perdu son compte n'y écrit plus.
  if (enCours.get(utilisateur) !== g) return null;
  try {
    if (!g.codes) return null;
    if (!reussi || chemin !== "/two-factor/enable") {
      await b.transaction((tx) => rendre(tx, utilisateur, maintenant));
      return null;
    }
    const codes = await lireCodes(key, g.codes);
    return await b.transaction(async (tx) => {
      const l = await tx.un<{ jeu: string }>("SELECT jeu_gare AS jeu FROM clone_compte WHERE utilisateur = ? AND jeu_gare IS NOT NULL", utilisateur);
      if (!l) return null;
      await tx.ecrire("UPDATE clone_compte SET jeu_gare = NULL WHERE utilisateur = ?", utilisateur);
      if (!codes.length) return null;
      const jeu = JSON.parse(l.jeu) as Jeu;
      await tx.ecrire('UPDATE "twoFactor" SET "backupCodes" = ? WHERE id = ?', jeu.codes, jeu.id);
      return codes;
    });
  } finally {
    liberer(g);
  }
}

/** Le geste d'une requête à Better Auth, d'un crochet à l'autre (lib/auth.ts), par son contexte. */
export const GESTES = new WeakMap<object, Geste>();

/**
 * Une extension de Better Auth dont les gestes tiennent leur compte tant qu'ils sont à l'œuvre. Better Auth 1.7.25 ne passe pas
 * ses crochets after quand un geste finit par une erreur ordinaire, qui n'est pas une APIError (api/dispatch.mjs) : le compte est
 * alors libéré ici, et le jeu mis de côté, rendu avant la prochaine lecture des codes (reparer).
 */
export function gestesSuivis(extension: BetterAuthPlugin): BetterAuthPlugin {
  const suivre = (e: NonNullable<BetterAuthPlugin["endpoints"]>[string]) => {
    if (![...CHEMINS_UN_SEUL_GESTE, ACTIVATION].includes(e.path)) return e;
    const suivi = async (ctx: { context: object }) => {
      const g = GESTES.get(ctx.context);
      if (!g) return e(ctx as never);
      if (enCours.get(g.utilisateur) !== g || !changementEnCours(g.utilisateur)) throw new APIError("CONFLICT", { code: "CODES_EN_COURS", message: TC.erreurGenerale });
      g.attend = undefined;
      try {
        return await e(ctx as never);
      } catch (erreur) {
        if (!isAPIError(erreur)) liberer(g);
        throw erreur;
      }
    };
    return Object.assign(suivi, { path: e.path, options: e.options }) as unknown as typeof e;
  };
  return { ...extension, endpoints: Object.fromEntries(Object.entries(extension.endpoints ?? {}).map(([nom, e]) => [nom, suivre(e)])) };
}
