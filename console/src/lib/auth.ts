import "server-only";
import { passkey } from "@better-auth/passkey";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { addOAuthServerContext, APIError, createAuthMiddleware, getOAuthState, getSessionFromCtx } from "better-auth/api";
import { deleteSessionCookie } from "better-auth/cookies";
import { decryptOAuthToken } from "better-auth/oauth2";
import { getMigrations } from "better-auth/db/migration";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins/admin";
import { twoFactor } from "better-auth/plugins/two-factor";
import { cloneDe, effacerCompte, ENTETE_CLONE, facteurExige, jetonInscriptionClone, revoquerClone } from "./clone";
import { headers } from "next/headers";
import { cache } from "react";
import { adresseAProuver, invitationPour } from "./admin/invitations";
import { noter } from "./admin/journal";
import { TA } from "./admin/textes";
import { TS } from "./admin/textes-securite";
import { noterConnexion } from "./admin/usage";
import { donnees, pret } from "./base";
import { appareilALaConnexion, contexteDe, type GenreActivite, noterActivite, TEMOIN_APPAREIL, TEMOIN_APPAREIL_S, temoinDe } from "./clone-activite";
import { autreCompte, ENTETE_COMPTE } from "./clone-premiers-pas";
import { CHEMINS_UN_SEUL_GESTE, codesSeuls, garer, GESTES, gestesSuivis, remettre, reparer, secoursSansAppli } from "./clone-secours";
import type { Base } from "./donnees/base";
import {
  ADRESSE_DEJA_INSCRITE,
  apresCompteFournisseur,
  appleBranche,
  EQUIPE_SANS_FOURNISSEUR,
  estFournisseur,
  estMembreEquipe,
  type EtatParcours,
  type Fournisseur,
  FOURNISSEURS,
  LIEN_VOULU,
  lireJeton,
  politiqueFournisseur,
  retenirProfil,
  RETOUR_FOURNISSEUR,
  revoquerApple,
  secretApple,
} from "./fournisseurs";
import { estAdressePhoto } from "./photo-adresse";
import { fermetureConfirmee, recopieConfirmee } from "./recopie-confirmee";
import { AUTRE_COMPTE, DERNIER_FACTEUR, enMs, type Facteurs, PREUVE_ATTENDUE, recente } from "./preuve";
import { T } from "./textes";
import { TC } from "./textes-clone";

type Fournisseurs = NonNullable<BetterAuthOptions["socialProviders"]>;
type Env = Record<string, string | undefined>;

/**
 * L'inscription libre, seulement si on l'écrit (CONSOLE_INSCRIPTION=ouverte : le local et les parcours). Sinon, en ligne
 * notamment, un compte ne se crée que depuis la page d'un lien d'invitation, jeton à l'appui.
 */
export function inscriptionOuverte(env: Env = process.env): boolean {
  return env.CONSOLE_INSCRIPTION === "ouverte";
}

/** L'en-tête qui porte le jeton du lien d'invitation avec la demande d'inscription (rejoindre.tsx), jamais une adresse. */
export const ENTETE_INVITATION = "x-megga-invitation-token";

/** Le seul chemin qui crée un compte en mode invitation : l'inscription par courriel. */
const INSCRIPTION_COURRIEL = "/sign-up/email";

/**
 * Google, Microsoft et Apple, pour l'espace client seulement (lib/fournisseurs.ts) ; chacun ne s'allume qu'avec ses réglages.
 * - Le retour revient toujours sur l'espace client (APP_URL, app.megga.ai) : ses cookies y restent, et la console de l'équipe
 *   n'a pas d'adresse de retour.
 * - Un compte ne naît d'un fournisseur que si le bouton le demande (requestSignUp, connexion et inscription du clone).
 * - Seulement l'identité : openid, e-mail, profil ; ni la photo de Microsoft, ni ses autres accès.
 * - Jamais un jeton de fournisseur donné directement (idToken à /sign-in/social ou /link-social) : toujours le parcours chez
 *   le fournisseur, avec son état signé.
 * - Le secret d'Apple est fait ici depuis sa clé privée, à chaque besoin (secretApple), jamais posé à la main.
 */
export function fournisseurs(env: Env = process.env): Fournisseurs {
  const f: Fournisseurs = {};
  const app = env.APP_URL ? env.APP_URL.replace(/\/+$/, "") : null;
  const retour = (id: Fournisseur) => (app ? { redirectURI: `${app}/api/auth/callback/${id}` } : {});
  const commun = { disableImplicitSignUp: true, disableIdTokenSignIn: true } as const;
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    f.google = {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      prompt: "select_account",
      // Le prénom, pour « Presque fini » ; Google le donne à part du nom complet.
      mapProfileToUser: (p) => ({ name: p.given_name || p.name }),
      ...commun,
      ...retour("google"),
    };
  }
  if (env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET) {
    f.microsoft = {
      clientId: env.MICROSOFT_CLIENT_ID,
      clientSecret: env.MICROSOFT_CLIENT_SECRET,
      tenantId: env.MICROSOFT_TENANT_ID || "common",
      disableDefaultScope: true,
      scope: ["openid", "profile", "email"],
      disableProfilePhoto: true,
      ...commun,
      ...retour("microsoft"),
    };
  }
  if (appleBranche(env)) {
    f.apple = {
      clientId: env.APPLE_CLIENT_ID!,
      get clientSecret() {
        return secretApple(env);
      },
      ...commun,
      ...retour("apple"),
    };
  }
  return f;
}

/** Couper l'accès de MEGGA chez Apple pour un compte lié à Apple (le jeton gardé, déchiffré puis révoqué) ; une panne ne retient rien. */
export async function revoquerAppleDe(b: Base, utilisateur: string): Promise<void> {
  const apple = await b.un<{ refreshToken: string | null }>(`SELECT "refreshToken" FROM account WHERE "userId" = ? AND "providerId" = 'apple'`, utilisateur);
  if (!apple?.refreshToken) return;
  const jeton = await Promise.resolve(decryptOAuthToken(apple.refreshToken, await auth().$context)).catch(() => null);
  if (!(await revoquerApple(jeton))) console.error("révocation chez Apple non confirmée");
}

/** Effacer un compte qui n'a pas fini « Presque fini » (aucun clone) : l'accès chez Apple coupé d'abord, puis tout le compte. */
export async function effacerCompteEnAttente(b: Base, utilisateur: string, o: { purge?: boolean } = {}): Promise<void> {
  await revoquerAppleDe(b, utilisateur);
  await effacerCompte(b, utilisateur, o);
}

export function fournisseursActifs(): Fournisseur[] {
  const f = fournisseurs();
  return FOURNISSEURS.filter((x) => x in f);
}

/** La dernière connexion d'un compte, notée à chaque session créée ; une panne ne refuse jamais la connexion. */
async function noterSansBloquer(b: Base, utilisateur: string): Promise<void> {
  try {
    await noterConnexion(b, utilisateur);
  } catch (e) {
    console.error("dernière connexion :", e);
  }
}

/**
 * En mode invitation, avant toute création de compte : seule l'inscription par courriel passe, et seulement avec le jeton
 * d'une invitation en attente pour ce même courriel (en-tête ENTETE_INVITATION). Les courriels ne sont pas vérifiés : une
 * invitation en attente ne suffit pas, sinon qui connaît l'adresse d'un invité prendrait son compte avant lui. L'invitation
 * n'est pas consommée ici : elle s'accepte ensuite par sa route (POST /api/admin/invitation).
 */
async function verifierInvitation(b: Base, courriel: string, ctx: { path?: string; headers?: Headers } | null, env: Env): Promise<void> {
  // L'inscription d'un clone, faite par la route du serveur (/api/clone/inscription) : son jeton ne quitte jamais le serveur.
  const clone = ctx?.path === INSCRIPTION_COURRIEL ? ctx.headers?.get(ENTETE_CLONE) : null;
  const attendu = jetonInscriptionClone(env);
  if (clone && attendu && clone.length === attendu.length && timingSafeEqual(Buffer.from(clone), Buffer.from(attendu))) return;
  const jeton = ctx?.path === INSCRIPTION_COURRIEL ? ctx.headers?.get(ENTETE_INVITATION) : null;
  if (jeton && (await invitationPour(b, jeton, courriel))) return;
  throw new APIError("FORBIDDEN", { code: "INSCRIPTION_SUR_INVITATION", message: T.inscriptionSurInvitation });
}

/**
 * Le champ image d'un compte n'est jamais que null ou l'adresse de sa propre photo (photo-adresse.ts), posée par la route
 * vérifiée de Mon compte : /update-user de Better Auth, ouvert à toute session, ne peut y mettre une adresse d'ailleurs, une
 * data: URI ou la photo d'un autre compte. Le compte visé est celui de la session de la requête : sans session, rien d'autre
 * que null ne s'écrit.
 */
function verifierImageEcrite(u: Record<string, unknown>, ctx: { context?: { session?: { user?: { id?: string } } | null } } | null): void {
  if (!("image" in u) || u.image === null || u.image === undefined) return;
  const id = ctx?.context?.session?.user?.id;
  if (id && estAdressePhoto(u.image, id)) return;
  throw new APIError("BAD_REQUEST", { code: "IMAGE_REFUSEE", message: T.imageRefusee });
}

/**
 * Les quinze routes HTTP de l'extension admin de Better Auth (ban-user, impersonate-user, set-role…), toutes fermées : ses
 * rôles ne servent pas. L'extension ne sert qu'au bannissement, écrit côté serveur par les routes gardées de l'admin (comptes.ts).
 */
export const CHEMINS_ADMIN_FERMES: string[] = Object.values(admin().endpoints).map((e) => e.path);

/** Les routes de Better Auth sur les comptes des fournisseurs qui ne s'ouvrent pas (lib/fournisseurs.ts). */
export const CHEMINS_JETONS_FERMES = ["/refresh-token", "/get-access-token", "/account-info", "/unlink-account"];

/** La vérification seule du mot de passe de la session : aucun écran ne s'en sert, la console a la sienne (api/clone/mot-de-passe). */
export const CHEMINS_MOT_DE_PASSE_FERMES = ["/verify-password"];

/** Les routes de Better Auth après lesquelles les sessions de la porte d'un clone sont révoquées. */
const CHEMINS_REVOCATION = ["/change-password", "/two-factor/disable", "/passkey/delete-passkey", "/revoke-session", "/revoke-sessions", "/revoke-other-sessions"];

/** La connexion par une clé d'accès (l'extension passkey). */
const CONNEXION_CLE = "/passkey/verify-authentication";
/** Le code de l'application : forte, comme la clé d'accès. */
const CODE_APPLI = "/two-factor/verify-totp";
/** Un code de secours : une preuve d'identité, jamais forte (il ne vaut pas au plancher). */
const CODE_SECOURS = "/two-factor/verify-backup-code";
/** Le code de la double authentification : il finit une connexion, ou confirme l'identité dans une session déjà ouverte. */
const CHEMINS_CODE = [CODE_APPLI, CODE_SECOURS];
/**
 * Les mauvais codes d'affilée dans une session déjà ouverte, avant qu'elle se ferme : Better Auth ne les compte qu'à la
 * connexion, et un bon code y vaut maintenant une preuve d'identité.
 */
export const ECHECS_PREUVE_MAX = 5;

/**
 * Un essai de code de plus dans une session ouverte, réservé avant sa vérification, en une seule écriture (SQLite et
 * Postgres) : false au-delà de ECHECS_PREUVE_MAX, ou sans la session. La seule règle des trois codes donnés dans une session
 * ouverte (l'application, un code de secours : le crochet before ; le code reçu par e-mail : lib/preuve-courriel.ts). Des
 * codes envoyés ensemble ne sont donc jamais plus de cinq à être vérifiés ; un bon code remet le compte à zéro. Un essai
 * réservé dont la requête meurt reste compté : il compte comme un mauvais code.
 */
export async function reserverEssai(b: Base, jeton: string): Promise<boolean> {
  const l = await b.un<{ n: unknown }>(
    'UPDATE session SET "echecsPreuve" = COALESCE("echecsPreuve", 0) + 1 WHERE token = ? AND COALESCE("echecsPreuve", 0) < ? RETURNING "echecsPreuve" AS n',
    jeton,
    ECHECS_PREUVE_MAX,
  );
  return !!l;
}

/** Rend un essai réservé dont le code n'a pas été vérifié (un autre geste tient le compte) : il ne compte pas comme mauvais. */
const rendreEssai = (b: Base, jeton: string) =>
  b.ecrire('UPDATE session SET "echecsPreuve" = "echecsPreuve" - 1 WHERE token = ? AND "echecsPreuve" > 0', jeton);

/** La session qui a donné un code, et de quoi noter sa fermeture. */
export type SessionDuCode = { user: { id: string; email: string }; session: { token: string; ville?: unknown } };

/**
 * Ferme la session dont les essais sont épuisés (ECHECS_PREUVE_MAX ou plus, en cours ou passés), quel que soit le code qui
 * la ferme : après un mauvais code, ou à un code refusé sans être vérifié (reserverEssai). La ligne s'efface en une seule
 * écriture, sous condition (DELETE … RETURNING, SQLite et Postgres) : seule la requête qui l'efface révoque les sessions de
 * la porte du clone et note la fermeture (codes_faux à l'activité du clone ; compte.preuveFermee au journal, pour un membre),
 * une fois en tout, même quand plusieurs codes finissent ensemble ou qu'une requête est morte avant. true quand la session
 * est fermée (par cette requête ou une autre), false quand il lui reste des essais.
 */
export async function fermerSiEpuisee(b: Base, s: SessionDuCode, entetes: Headers | undefined): Promise<boolean> {
  const effacee = await b.un('DELETE FROM session WHERE token = ? AND COALESCE("echecsPreuve", 0) >= ? RETURNING token', s.session.token, ECHECS_PREUVE_MAX);
  if (!effacee) return !(await b.un("SELECT token FROM session WHERE token = ?", s.session.token));
  await revoquerClone(b, s.user.id);
  await noterActivite(b, s.user.id, "codes_faux", contexteDe(entetes));
  await noterPreuveFermee(b, s.user, s.session.ville);
  return true;
}

/**
 * Le refus d'un code de l'application ou de secours quand la session a déjà ses cinq essais en cours ou passés : il n'est pas
 * vérifié, et la session est fermée avant le refus (fermerSiEpuisee, dans le crochet before : Better Auth 1.7.25 ne lance
 * pas les crochets after quand un before lève une erreur).
 */
export const ESSAIS_EPUISES = "ESSAIS_EPUISES";

/**
 * L'appareil de confiance de Better Auth (trustDevice, 30 jours) : jamais. Il ouvrirait ensuite la session par le mot de
 * passe seul, sans code et sans que la connexion soit notée.
 */
export const APPAREIL_DE_CONFIANCE = "APPAREIL_DE_CONFIANCE";
/** Le témoin de l'appareil de confiance, sous son nom avec ou sans préfixe. */
const TEMOIN_CONFIANCE = /(^|;\s*)(__Secure-)?[\w.-]*trust_device=/;

/** Le refus d'un code d'application, ou de l'adresse de son secret, à un compte qui n'a que ses codes de secours. */
export const SANS_APPLI = "TOTP_NOT_ENABLED";

/** Poser une clé d'accès. */
const CHEMINS_NOUVELLE_CLE = ["/passkey/generate-register-options", "/passkey/verify-registration"];

/**
 * Les gestes qui ajoutent, montrent ou retirent un facteur fort (clé d'accès, double authentification). Un compte qui a déjà un
 * facteur fort ne les fait qu'après une preuve de moins de 10 minutes (sa clé ou son code) : sinon, qui volerait une session,
 * même avec le mot de passe, poserait sa propre clé ou retirerait celles du titulaire pour en poser une. Un compte sans facteur
 * fort pose sa première clé dans les 10 minutes qui suivent sa connexion (son mot de passe, Google ou Microsoft) ; la double
 * authentification, elle, redemande le mot de passe.
 */
export const CHEMINS_FACTEURS = [
  ...CHEMINS_NOUVELLE_CLE,
  "/passkey/delete-passkey",
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/generate-backup-codes",
  "/two-factor/get-totp-uri",
];

/**
 * Pour un compte de clone, toute modification du compte attend aussi sa preuve (docs/clone-agent/24, étape 1) : le mot de
 * passe (l'actuel à l'appui, en plus) et le nom d'une clé d'accès. Le prénom passe par la console (api/clone/nom), jamais par
 * /update-user. Déconnecter un appareil n'en demande pas : c'est le geste d'urgence de la personne.
 */
export const CHEMINS_PREUVE_CLONE = [...CHEMINS_FACTEURS, "/change-password", "/passkey/update-passkey"];

/**
 * Pour un membre de l'équipe de MEGGA (interne, sans clone), toute modification du compte attend sa preuve de moins de 10
 * minutes, sans exception (décisions de Julien du 26.11.2026) : les facteurs forts, même le premier ; le mot de passe (l'actuel
 * en plus) ; le nom et la photo (/update-user, que les routes de Mon compte appellent aussi) ; le nom d'une clé ; l'adresse
 * (/change-email reste fermé par Better Auth : l'adresse change par api/admin/compte/courriel). Se déconnecter n'en demande pas.
 */
export const CHEMINS_PREUVE_EQUIPE = [...CHEMINS_PREUVE_CLONE, "/update-user", "/change-email"];

/**
 * Ce qu'un compte a comme facteurs forts : au moins une clé d'accès, la double authentification posée. Et ses codes de secours,
 * quand il les a sans elle.
 */
export async function facteursDe(b: Base, utilisateur: string): Promise<Facteurs> {
  await reparer(b, utilisateur);
  const cle = !!(await b.un('SELECT id FROM passkey WHERE "userId" = ?', utilisateur));
  const code = await avecDoubleAuthentification(b, utilisateur);
  return cle && !code && (await secoursSansAppli(b, utilisateur)) ? { cle, code, secours: true } : { cle, code };
}

/** Les clés d'accès d'un compte, de la plus ancienne à la plus récente : leur nom (le navigateur qui l'a posée) et leur date. */
export async function clesDe(b: Base, utilisateur: string): Promise<{ id: string; nom: string | null; creeLe: string }[]> {
  const l = await b.tous<{ id: string; name: string | null; createdAt: unknown }>('SELECT id, name, "createdAt" FROM passkey WHERE "userId" = ? ORDER BY "createdAt"', utilisateur);
  return l.map((c) => ({ id: c.id, nom: c.name, creeLe: new Date(enMs(c.createdAt) ?? 0).toISOString() }));
}

/**
 * Ce que la session dit de ses preuves (lib/preuve.ts) : preuveLe (clé d'accès, code de l'application ou de secours), forteLe
 * (clé d'accès ou code de l'application), createdAt (la connexion qui l'a ouverte).
 */
type Preuves = { preuveLe?: unknown; forteLe?: unknown; createdAt?: unknown };

/**
 * À qui s'applique quelle règle de la preuve : un compte de clone, un membre de l'équipe de MEGGA (interne, sans clone), ou un
 * autre compte (une entreprise, un externe de l'admin).
 */
export type ReglePreuve = "clone" | "equipe" | "autre";

/** La règle de la preuve d'un compte (ReglePreuve) : le clone d'abord, puis l'équipe. */
export async function reglePreuveDe(b: Base, utilisateur: string): Promise<ReglePreuve> {
  if (await cloneDe(b, utilisateur)) return "clone";
  return (await estMembreEquipe(b, utilisateur)) ? "equipe" : "autre";
}

/**
 * La preuve qu'attend un geste sur le compte, ou le refus PREUVE_ATTENDUE. Un compte de clone sans clé ni application la donne
 * par un code reçu à son courriel (api/clone/preuve, décision de Julien du 26.11.2026), ou par le code de son inscription,
 * juste vérifié ; un membre de l'équipe sans clé ni application, par un code reçu à son adresse (api/admin/compte/preuve), et
 * sans aucune exception (CHEMINS_PREUVE_EQUIPE) ; un autre compte sans facteur fort n'en a pas besoin, sauf pour poser une clé
 * plus de 10 minutes après sa connexion.
 */
export async function exigerPreuve(b: Base, s: { user: { id: string }; session: Preuves }, chemin: string, maintenant = Date.now(), regle: ReglePreuve = "autre"): Promise<void> {
  if (recente(s.session.preuveLe, maintenant) || recente(s.session.forteLe, maintenant)) return;
  if (regle === "autre") {
    const f = await facteursDe(b, s.user.id);
    if (!f.cle && !f.code && (!CHEMINS_NOUVELLE_CLE.includes(chemin) || recente(s.session.createdAt, maintenant))) return;
  }
  throw new APIError("FORBIDDEN", { code: PREUVE_ATTENDUE, message: T.preuveAttendue });
}

/**
 * Une session de ce compte déjà ouverte dans ce navigateur (le témoin de session de la requête, une session qui vit et
 * n'attend pas le code reçu par e-mail) : une clé d'accès ou un code donnés là sont une preuve, pas une connexion. Lu dans la
 * table, sans toucher au contexte de Better Auth.
 */
async function sessionOuverteDe(b: Base, utilisateur: string, ctx: { getSignedCookie?: unknown; context?: unknown } | null | undefined): Promise<boolean> {
  try {
    const c = ctx as { getSignedCookie: (nom: string, secret: string) => Promise<string | null | false>; context: { secret: string; authCookies: { sessionToken: { name: string } } } };
    if (typeof c?.getSignedCookie !== "function" || !c.context?.authCookies) return false;
    const jeton = await c.getSignedCookie(c.context.authCookies.sessionToken.name, c.context.secret);
    if (!jeton) return false;
    const l = await b.un<{ userId: string; expiresAt: unknown; codeAttendu: unknown }>('SELECT "userId", "expiresAt", "codeAttendu" FROM session WHERE token = ?', jeton);
    return !!l && l.userId === utilisateur && (enMs(l.expiresAt) ?? 0) > Date.now() && !l.codeAttendu;
  } catch {
    return false;
  }
}

/**
 * Les marques d'une session, d'après le chemin qui l'ouvre ou la confirme : forte et prouvée par la clé d'accès ou le code de
 * l'application ; prouvée seulement par un code de secours ; aucune par le mot de passe seul. Dans les trois cas, la session
 * a donné un facteur du compte (facteurLe).
 */
export function marquesDeSession(chemin: string | undefined, maintenant = new Date()): { forteLe?: Date; preuveLe?: Date; facteurLe?: Date } {
  if (chemin === CONNEXION_CLE || chemin === CODE_APPLI) return { forteLe: maintenant, preuveLe: maintenant, facteurLe: maintenant };
  return chemin === CODE_SECOURS ? { preuveLe: maintenant, facteurLe: maintenant } : {};
}

/**
 * L'identifiant de la partie qui reçoit les clés d'accès (rpID). La console a deux adresses (lib/hotes.ts) : une clé posée sur
 * l'une doit servir sur l'autre, donc le domaine qu'elles partagent (console.megga.ai et app.megga.ai : megga.ai). Sans domaine
 * commun d'au moins deux labels (en local, localhost et app.localhost : le navigateur refuse « localhost » sur app.localhost),
 * l'adresse de l'espace client (APP_URL), où se connectent les clones et les entreprises. PASSKEY_RP_ID le fixe.
 */
export function rpIdDe(env: Env = process.env): string | undefined {
  if (env.PASSKEY_RP_ID) return env.PASSKEY_RP_ID;
  const hotes = [env.APP_URL, env.BETTER_AUTH_URL].flatMap((u) => {
    try {
      return u ? [new URL(u).hostname] : [];
    } catch {
      return [];
    }
  });
  if (!hotes.length) return undefined;
  const parts = hotes.map((h) => h.split(".").reverse());
  const commun: string[] = [];
  for (let i = 0; parts.every((p) => i < p.length && p[i] === parts[0][i]); i++) commun.push(parts[0][i]);
  const rp = commun.reverse().join(".");
  return commun.length >= 2 ? rp : hotes[0];
}

/** Les origines d'où une clé d'accès se pose ou sert : les deux adresses de la console. */
export function originesCle(env: Env = process.env): string[] {
  return [env.BETTER_AUTH_URL, env.APP_URL].flatMap((u) => {
    try {
      return u ? [new URL(u).origin] : [];
    } catch {
      return [];
    }
  });
}

const avecDoubleAuthentification = async (b: Base, utilisateur: string) =>
  !!(await b.un<{ v: unknown }>('SELECT "twoFactorEnabled" AS v FROM "user" WHERE id = ?', utilisateur))?.v;

/** Au journal de l'admin, pour un membre seulement : la double authentification activée (premier code vérifié) ou retirée. */
async function noterDoubleAuthentification(b: Base, u: { id: string; email: string; twoFactorEnabled?: unknown }, chemin: string | undefined): Promise<void> {
  const action = chemin === "/two-factor/verify-totp" && u.twoFactorEnabled ? "compte.doubleAuthentification" : chemin === "/two-factor/disable" ? "compte.sansDoubleAuthentification" : null;
  if (!action) return;
  try {
    if (await b.un("SELECT utilisateur FROM admin_membre WHERE utilisateur = ?", u.id)) await noter(b, { qui: u.id, courriel: u.email, action, cible: null, resultat: "ok", detail: null });
  } catch (e) {
    console.error("journal de l'admin :", e);
  }
}

/**
 * Au journal de l'admin, pour un membre seulement : sa session fermée après cinq mauvais codes, de l'application, de secours
 * ou reçus par e-mail (fermerSiEpuisee). Ne change jamais la réponse.
 */
async function noterPreuveFermee(b: Base, u: { id: string; email: string }, ville: unknown): Promise<void> {
  try {
    if (!(await b.un("SELECT utilisateur FROM admin_membre WHERE utilisateur = ?", u.id))) return;
    await noter(b, { qui: u.id, courriel: u.email, action: "compte.preuveFermee", cible: null, resultat: "refuse code", detail: typeof ville === "string" && ville ? { ville } : null });
  } catch (e) {
    console.error("journal de l'admin :", e);
  }
}

/** La session attend-elle le code reçu par e-mail (un membre de l'équipe entré par son mot de passe seul) ? */
export const codeMailAttendu = (s: { session: unknown } | null | undefined): boolean => !!(s?.session as { codeAttendu?: unknown } | undefined)?.codeAttendu;

/** Le refus d'un geste sur le compte tant que la session attend le code reçu par e-mail. */
export const CODE_MAIL_ATTENDU = "CODE_MAIL_ATTENDU";

/** La page où un membre de l'équipe entre le code reçu par e-mail. */
export const PAGE_CODE_MAIL = "/admin/connexion/code-mail";

/**
 * Une session d'un membre de l'équipe (interne) attend le code reçu par e-mail, sauf si elle s'ouvre par un facteur fort (la
 * clé d'accès, le code de l'application ou un code de secours) ou si elle remplace une session qui l'a déjà donné (un mot de
 * passe changé ferme les autres sessions et en ouvre une neuve). Un client, un titulaire de clone : jamais.
 * Un membre qui a rejoint par une invitation et n'a pas encore prouvé son adresse (lib/admin/invitations.ts) : toujours,
 * même par un facteur fort, qu'il a pu poser lui-même avant de rejoindre.
 */
async function attendCodeMail(b: Base, utilisateur: string, ctx: { path?: string; context?: { session?: unknown } }): Promise<boolean> {
  if (!ctx.path) return false;
  if (await adresseAProuver(b, utilisateur)) return true;
  if ([CONNEXION_CLE, CODE_APPLI, CODE_SECOURS].includes(ctx.path)) return false;
  if (!(await estMembreEquipe(b, utilisateur))) return false;
  const actuelle = ctx.context?.session as { session?: { codeAttendu?: unknown } } | null | undefined;
  if (ctx.path === "/change-password" && actuelle?.session && !actuelle.session.codeAttendu) return false;
  return true;
}

/** Un mot de passe changé remplace la session par une neuve : le facteur qu'elle avait donné la suit. */
function facteurReporte(ctx: { path?: string; context?: { session?: unknown } }): { facteurLe?: Date } {
  if (ctx.path !== "/change-password") return {};
  const s = (ctx.context?.session as { session?: { facteurLe?: unknown; forteLe?: unknown } } | null | undefined)?.session;
  const t = enMs(s?.facteurLe) ?? enMs(s?.forteLe);
  return t === undefined ? {} : { facteurLe: new Date(t) };
}

/** Refuse le retrait du dernier facteur (sa seule clé sans application, ou l'application sans clé) d'un clone qui en exige un. */
async function garderUnFacteur(b: Base, utilisateur: string, chemin: string, corps: unknown): Promise<void> {
  if (chemin !== "/two-factor/disable" && chemin !== "/passkey/delete-passkey") return;
  const f = await facteursDe(b, utilisateur);
  const id = (corps as { id?: unknown } | undefined)?.id;
  const reste =
    chemin === "/two-factor/disable" ? f.cle : f.code || !!(await b.un('SELECT id FROM passkey WHERE "userId" = ? AND id <> ?', utilisateur, typeof id === "string" ? id : ""));
  if (!reste) throw new APIError("FORBIDDEN", { code: DERNIER_FACTEUR, message: TS.sansFacteur });
}

/**
 * Ce qu'une session qui attend le code reçu par e-mail ne peut pas faire sur le compte : poser ou retirer un facteur fort (sinon
 * le mot de passe seul en poserait un, puis entrerait par lui sans code), changer le mot de passe, le nom ou l'adresse, fermer
 * des sessions, lier un fournisseur. Se déconnecter reste permis.
 */
const CHEMINS_SANS_CODE_MAIL = [...CHEMINS_PREUVE_CLONE, "/update-user", "/change-email", "/revoke-session", "/revoke-sessions", "/revoke-other-sessions", "/link-social"];

/**
 * Ce qui lit ou change le compte de la session : ses clés d'accès, sa double authentification et ses codes, son mot de passe,
 * ses sessions, ses fournisseurs. Un onglet resté sur un autre compte (l'en-tête du compte de l'onglet,
 * components/clone/compte-onglet.ts) n'y touche jamais, comme aux routes du compte de la console (lib/clone-session.ts,
 * sessionDuCompte). Jamais la déconnexion ni la lecture de la session : elles ferment ou disent la session de ce navigateur.
 * La clé d'accès (CHEMINS_CLE) est la preuve sous une session, et la connexion sans session : elle seule passe sans session.
 */
const CHEMINS_CLE = ["/passkey/generate-authenticate-options", CONNEXION_CLE];
const CHEMINS_DU_COMPTE = [...CHEMINS_SANS_CODE_MAIL, ...CHEMINS_CODE, ...CHEMINS_CLE, "/passkey/list-user-passkeys", "/list-sessions", "/list-accounts", "/delete-user"];

/** Comment une connexion s'est faite, selon la route qui l'a finie. */
const MOYENS_CONNEXION: Record<string, keyof typeof TA.moyensConnexion> = {
  "/sign-in/email": "motDePasse",
  [CONNEXION_CLE]: "cle",
  [CODE_APPLI]: "code",
  [CODE_SECOURS]: "secours",
};

/**
 * Au journal de l'admin, pour un membre seulement : chaque connexion, avec son moyen et sa ville (qui entre encore avec un
 * mot de passe seul se voit). Ne bloque jamais la connexion.
 */
async function noterConnexionMembre(b: Base, u: { id: string; email: string }, chemin: string, ville: string | undefined): Promise<void> {
  const moyen = MOYENS_CONNEXION[chemin];
  if (!moyen) return;
  try {
    if (!(await b.un("SELECT utilisateur FROM admin_membre WHERE utilisateur = ?", u.id))) return;
    await noter(b, { qui: u.id, courriel: u.email, action: "compte.connexion", cible: null, resultat: "ok", detail: { moyen: TA.moyensConnexion[moyen], ...(ville ? { ville } : {}) } });
  } catch (e) {
    console.error("journal de l'admin :", e);
  }
}

/**
 * Au journal de l'admin : un mot de passe refusé pour l'adresse d'un membre (incorrect, ou compte suspendu). Une adresse qui
 * n'est pas celle d'un membre ne laisse rien : le journal ne grossit pas des essais d'inconnus. Ne change jamais la réponse.
 */
async function noterConnexionRefusee(b: Base, ctx: CtxApres): Promise<void> {
  if (ctx.path !== "/sign-in/email" || !(ctx.context.returned instanceof Error)) return;
  const corps = ctx.body as { email?: unknown } | undefined;
  const courriel = typeof corps?.email === "string" ? corps.email.trim().toLowerCase() : "";
  if (!courriel) return;
  try {
    const m = await b.un<{ id: string; email: string }>('SELECT u.id, u.email FROM "user" u JOIN admin_membre m ON m.utilisateur = u.id WHERE lower(u.email) = ?', courriel);
    if (!m) return;
    const code = (ctx.context.returned as { body?: { code?: unknown } }).body?.code;
    const { ville } = contexteDe(ctx.headers ?? ctx.request?.headers);
    await noter(b, { qui: m.id, courriel: m.email, action: "compte.connexionRefusee", cible: null, resultat: code === "BANNED_USER" ? "refuse suspendu" : "refuse identifiants", detail: ville ? { ville } : null });
  } catch (e) {
    console.error("journal de l'admin :", e);
  }
}

/**
 * Les seuls chemins par lesquels un compte de clone (ou à double authentification) ouvre une session : son mot de passe puis
 * son code, sa clé d'accès (plus forte que les deux), ou Google, Microsoft, Apple, le code suivant s'il est posé
 * (codeApresFournisseur). Jamais un jeton de fournisseur donné directement (/sign-in/social avec idToken).
 */
export const sessionDeClonePermise = (chemin: string) =>
  ["/sign-in/email", "/sign-up/email", "/change-password", CONNEXION_CLE, RETOUR_FOURNISSEUR].includes(chemin) || chemin.startsWith("/two-factor/");

/** Les routes de Better Auth qui ouvrent une session de connexion : le mot de passe (sans code), la clé, le code, un fournisseur. */
const CHEMINS_CONNEXION = ["/sign-in/email", CONNEXION_CLE, ...CHEMINS_CODE, RETOUR_FOURNISSEUR];
/** Les gestes de Better Auth qui s'écrivent à l'activité du clone, une fois réussis. */
const GESTES_ACTIVITE: Record<string, GenreActivite> = {
  "/change-password": "mot_de_passe",
  "/passkey/verify-registration": "cle_ajoutee",
  "/passkey/delete-passkey": "cle_retiree",
  "/two-factor/generate-backup-codes": "codes_secours",
  "/passkey/update-passkey": "cle_renommee",
  "/revoke-session": "appareil_deconnecte",
  "/revoke-sessions": "sessions_fermees",
  "/revoke-other-sessions": "sessions_fermees",
};

type CtxApres = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

/**
 * L'activité d'un compte de clone après un geste de Better Auth (docs/clone-agent/24, étape 3) : chaque connexion, avec son
 * appareil et sa ville, et l'appareil inconnu signalé par courriel (lib/clone-activite.ts) ; chaque modification réussie du
 * compte ; chaque code de secours accepté. Une connexion par mot de passe d'un compte à double authentification se note au
 * code, pas avant ; un code donné dans une session déjà ouverte (la preuve d'identité) n'est pas une connexion. Ne bloque
 * jamais le geste.
 */
async function activiteApres(b: Base, ctx: CtxApres, env: Env = process.env): Promise<void> {
  // Le retour d'un fournisseur finit par une redirection (une erreur au sens de Better Auth) : réussi, il a ouvert une session.
  if (ctx.context.returned instanceof Error && !(ctx.path === RETOUR_FOURNISSEUR && ctx.context.newSession)) return;
  const entetes = ctx.headers ?? ctx.request?.headers;
  // Un code de secours accepté, à la connexion ou dans une session ouverte : Better Auth rend le compte dans les deux cas.
  if (ctx.path === CODE_SECOURS) {
    const u = (ctx.context.returned as { user?: { id?: string } } | undefined)?.user?.id;
    if (u) await noterActivite(b, u, "code_secours", contexteDe(entetes), env);
  }
  const nouvelle = ctx.context.newSession as { user: { id: string; email: string; twoFactorEnabled?: unknown } } | null | undefined;
  if (nouvelle && CHEMINS_CONNEXION.includes(ctx.path)) {
    const parCode = CHEMINS_CODE.includes(ctx.path);
    // Au code : seulement à la fin d'une connexion (le témoin de l'étape du code de Better Auth est là).
    if (parCode && !/(^|;\s*)(__Secure-)?[\w.-]*two_factor=/.test(entetes?.get("cookie") ?? "")) return;
    if (ctx.path === "/sign-in/email" && nouvelle.user.twoFactorEnabled) return;
    const contexte = contexteDe(entetes);
    await noterActivite(b, nouvelle.user.id, "connexion", contexte, env);
    // Une session qui attend le code reçu par e-mail se note quand le code est bon (api/equipe/code-mail).
    if (!codeMailAttendu(ctx.context.newSession as { session: unknown } | null)) await noterConnexionMembre(b, nouvelle.user, ctx.path, contexte.ville);
    const temoin = temoinDe(entetes);
    const r = await appareilALaConnexion(b, nouvelle.user, temoin, contexte, env);
    if (r.temoin !== temoin)
      ctx.setCookie(TEMOIN_APPAREIL, r.temoin, { httpOnly: true, sameSite: "lax", path: "/", maxAge: TEMOIN_APPAREIL_S, secure: (env.BETTER_AUTH_URL ?? "").startsWith("https:") });
    return;
  }
  const genre = GESTES_ACTIVITE[ctx.path];
  const id = ctx.context.session?.user.id ?? (nouvelle?.user.id as string | undefined);
  if (genre && id) await noterActivite(b, id, genre, contexteDe(entetes), env);
}

/** La page où finit une connexion à double authentification (le client de Better Auth y mène après le mot de passe). */
export const PAGE_CODE = "/connexion/code";

/**
 * Au retour de Google, Microsoft ou Apple, un compte qui a posé sa double authentification n'a pas encore fini : Better Auth
 * ne le demande qu'après le mot de passe. La session qui vient de naître est donc défaite, et l'étape du code commence comme
 * après le mot de passe (le témoin signé two_factor, 10 minutes, 5 essais) : la page du code la finit. Rend false sans rien
 * faire pour un autre compte ; sinon, redirige vers la page du code.
 */
async function codeApresFournisseur(ctx: CtxApres): Promise<false> {
  const n = ctx.context.newSession as { user: { id: string; twoFactorEnabled?: unknown }; session: { token: string } } | null | undefined;
  if (ctx.path !== RETOUR_FOURNISSEUR || !n?.user.twoFactorEnabled) return false;
  deleteSessionCookie(ctx, true);
  await ctx.context.internalAdapter.deleteSession(n.session.token);
  ctx.context.setNewSession(null);
  const duree = 600;
  const temoin = ctx.context.createAuthCookie("two_factor", { maxAge: duree });
  const etape = `2fa-${randomBytes(15).toString("base64url")}`;
  const fin = new Date(Date.now() + duree * 1000);
  await ctx.context.internalAdapter.createVerificationValue({ value: n.user.id, identifier: etape, expiresAt: fin });
  await ctx.context.internalAdapter.createVerificationValue({ value: "0", identifier: `2fa-attempts-${etape}`, expiresAt: fin });
  await ctx.setSignedCookie(temoin.name, etape, ctx.context.secret, temoin.attributes);
  throw ctx.redirect(PAGE_CODE);
}

/**
 * Les options de Better Auth sur une base donnée (celle de la console par défaut, une base en mémoire dans les essais).
 * L'extension admin refuse toute nouvelle session à un compte suspendu (BANNED_USER, T.compteSuspendu) ; nextCookies reste
 * la dernière extension. En mode invitation (inscriptionOuverte), un compte ne se crée que jeton à l'appui, ou depuis Google,
 * Microsoft ou Apple pour un clone (« Presque fini » le finit). Un compte de fournisseur ne se lie de lui-même à un compte
 * existant de même adresse que par Google, quand Google la garantit (lib/fournisseurs.ts, politiqueFournisseur).
 */
export function optionsAuth(b: Base = donnees(), env: Env = process.env): BetterAuthOptions {
  const ouverte = inscriptionOuverte(env);
  return {
    appName: "MEGGA",
    // Les deux adresses de la même console : l'admin (BETTER_AUTH_URL) et l'espace client (APP_URL, lib/hotes.ts). Apple
    // revient par un POST depuis sa page (form_post).
    trustedOrigins: [env.BETTER_AUTH_URL, env.APP_URL, ...(appleBranche(env) ? ["https://appleid.apple.com"] : [])].filter((u): u is string => !!u),
    database: b.pourAuth() as BetterAuthOptions["database"],
    // L'heure de la dernière authentification forte de la session et celle de sa dernière preuve d'identité (lib/preuve.ts),
    // et les mauvais codes donnés d'affilée dans la session (ECHECS_PREUVE_MAX) : posés par la console seule, jamais par le
    // corps d'une requête.
    session: {
      additionalFields: {
        forteLe: { type: "date", required: false, input: false },
        preuveLe: { type: "date", required: false, input: false },
        // Le code reçu au courriel d'un compte de clone sans clé ni application (api/clone/preuve) : sa preuve au plancher (Q6
        // de l'audit). À part de preuveLe, qu'un code de secours ou l'inscription posent aussi : eux n'ouvrent jamais le plancher.
        courrielLe: { type: "date", required: false, input: false },
        // La session a donné un facteur du compte (une clé d'accès, le code de l'application, un code de secours), ou vient de
        // poser une clé : ce qu'attend un clone ouvert depuis le compte d'une entreprise (lib/clone-facteur.ts).
        facteurLe: { type: "date", required: false, input: false },
        // La ville de l'appareil (docs/clone-agent/24) : vue par Cloudflare à l'ouverture, gardée avec la session et effacée
        // avec elle. L'adresse IP, elle, n'est jamais gardée (ipAddress vidé à la création).
        ville: { type: "string", required: false, input: false },
        echecsPreuve: { type: "number", required: false, input: false },
        // Un membre de l'équipe entré par son mot de passe seul : sa session attend le code reçu par e-mail (décision de
        // Julien du 29.11.2026). Tant qu'elle l'attend, l'admin ne s'ouvre pas (lib/admin/garde.ts, api/equipe/code-mail).
        codeAttendu: { type: "boolean", required: false, input: false },
      },
    },
    // Le mot de passe oublié d'un clone (docs/clone-agent/24, étape 4) passe par /reset-password, appelé par la console seule
    // après le code reçu par courriel (api/clone/mot-de-passe-oublie) : toutes les sessions se ferment, celles de la porte
    // aussi. /reset-password n'a pas de session à lire (CHEMINS_REVOCATION) : la porte se révoque ici, compte à l'appui.
    // Sans sendResetPassword, /request-password-reset reste fermé : aucun lien de réinitialisation ne part.
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      autoSignIn: true,
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => {
        // Une connexion commencée avec l'ancien mot de passe, arrêtée à l'étape du code, ne se finit plus.
        await b.ecrire("DELETE FROM verification WHERE value = ? AND identifier LIKE '2fa-%'", user.id);
        await revoquerClone(b, user.id);
      },
    },
    socialProviders: fournisseurs(env),
    account: {
      // La liaison à un compte existant : Better Auth la laisse passer, le contrôle des comptes (user.validateUserInfo) décide.
      // Une liaison voulue depuis Comptes liés peut avoir une autre adresse (l'adresse masquée d'Apple).
      accountLinking: { enabled: true, trustedProviders: [...FOURNISSEURS], allowDifferentEmails: true, requireLocalEmailVerified: false },
      // Rien de neuf n'est gardé à chaque connexion ; le jeton gardé d'Apple est chiffré.
      updateAccountOnSignIn: false,
      encryptOAuthTokens: true,
    },
    // L'état du parcours (signé, gardé côté serveur) dit si la liaison a été voulue depuis Comptes liés.
    user: { validateUserInfo: async (d) => politiqueFournisseur(b, d as Parameters<typeof politiqueFournisseur>[1], (await getOAuthState()) as EtatParcours) },
    telemetry: { enabled: false },
    databaseHooks: {
      user: {
        // À la création, aucune image : celle d'un fournisseur (Google, Microsoft) ou d'un corps d'inscription n'est pas gardée,
        // sans refuser l'inscription ; la photo se pose ensuite depuis Mon compte. Un compte né d'un fournisseur attend
        // « Presque fini » (lib/fournisseurs.ts, attenteDe).
        create: {
          before: async (u, ctx) => {
            if (!ouverte && ctx?.path !== RETOUR_FOURNISSEUR) await verifierInvitation(b, u.email, ctx, env);
            return u.image ? { data: { ...u, image: null } } : undefined;
          },
        },
        update: {
          before: async (u, ctx) => verifierImageEcrite(u, ctx as Parameters<typeof verifierImageEcrite>[1]),
          after: async (u, ctx) => {
            await noterDoubleAuthentification(b, u, ctx?.path);
            // À l'activité du clone (docs/clone-agent/24) : la double authentification activée (premier code vérifié) ou retirée.
            const genre = ctx?.path === "/two-factor/verify-totp" && u.twoFactorEnabled ? "double_authentification" : ctx?.path === "/two-factor/disable" ? "double_authentification_retiree" : null;
            if (genre) await noterActivite(b, u.id, genre, contexteDe(ctx?.headers ?? ctx?.request?.headers));
          },
        },
      },
      account: {
        create: {
          // Un compte de Google, Microsoft ou Apple, par quelque chemin qu'il arrive : rien n'en est gardé que l'identité. D'Apple
          // seulement, le jeton qui permet de couper l'accès à la suppression du compte (chiffré par Better Auth). Au retour du
          // fournisseur, son profil est retenu pour Comptes liés et « Presque fini », écrit une fois le compte créé (after).
          before: async (a, ctx) => {
            if (!estFournisseur(a.providerId)) return;
            if (ctx?.path === RETOUR_FOURNISSEUR) retenirProfil(a.providerId, a.accountId, lireJeton(a.idToken));
            return {
              data: {
                ...a,
                accessToken: null,
                idToken: null,
                accessTokenExpiresAt: null,
                refreshTokenExpiresAt: null,
                scope: null,
                refreshToken: a.providerId === "apple" ? a.refreshToken : null,
              },
            };
          },
          // L'adresse du compte lié et sa garantie (lib/fournisseurs.ts) ; à l'activité du clone, avec l'alerte par e-mail :
          // Google, Microsoft ou Apple lié (un compte neuf n'a pas encore de clone).
          after: async (a, ctx) => {
            if (!estFournisseur(a.providerId)) return;
            await apresCompteFournisseur(b, a.userId, a.providerId, a.accountId);
            if (ctx?.path === RETOUR_FOURNISSEUR) await noterActivite(b, a.userId, `${a.providerId}_lie`, contexteDe(ctx.headers ?? ctx.request?.headers));
          },
        },
        // Une liaison refaite (linkSocial sur un compte déjà lié) réécrirait les jetons : rien n'en est gardé non plus. Better
        // Auth fusionne ce que rend ce contrôle avec la mise à jour : une clé retirée resterait, d'où les null écrits.
        update: {
          before: async (a) => {
            if (!("accessToken" in a || "idToken" in a || "refreshToken" in a)) return;
            const refreshToken = a.providerId === "apple" && "refreshToken" in a ? a.refreshToken : null;
            return { data: { ...a, accessToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null, refreshToken } };
          },
        },
      },
      session: {
        create: {
          // Un compte de clone, ou tout compte qui a posé sa double authentification, n'ouvre de session que par son mot de
          // passe puis son code, sa clé d'accès, ou Google, Microsoft, Apple (le code suit alors, codeApresFournisseur) : jamais
          // par un autre chemin qui contournerait le code. L'équipe de MEGGA n'entre jamais par un fournisseur. La session
          // garde comment elle s'est ouverte (marquesDeSession).
          before: async (s, ctx) => {
            if (!ctx?.path) return;
            if (ctx.path === RETOUR_FOURNISSEUR && (await estMembreEquipe(b, s.userId)))
              throw new APIError("FORBIDDEN", { code: EQUIPE_SANS_FOURNISSEUR, message: T.connexionParMotDePasse });
            if (!sessionDeClonePermise(ctx.path) && ((await cloneDe(b, s.userId)) || (await avecDoubleAuthentification(b, s.userId))))
              throw new APIError("FORBIDDEN", { code: "MOT_DE_PASSE_ET_CODE", message: T.connexionParMotDePasse });
            // Les codes de secours d'une clé d'accès seule (lib/clone-secours.ts) ne valent que dans une session déjà ouverte :
            // seule une connexion à double authentification se finit par un code.
            if (ctx.path === CODE_SECOURS && (await facteurExige(b, s.userId)) && !(await avecDoubleAuthentification(b, s.userId)))
              throw new APIError("FORBIDDEN", { code: "MOT_DE_PASSE_ET_CODE", message: T.connexionParMotDePasse });
            // Les marques de la preuve, la ville de l'appareil ; jamais l'adresse IP (la limite de débit la lit dans la requête).
            const { ville } = contexteDe(ctx.headers ?? ctx.request?.headers);
            const attente = (await attendCodeMail(b, s.userId, ctx)) ? { codeAttendu: true } : {};
            // Pour un membre de l'équipe, la preuve de la connexion ne compte pas : une clé ou un code ne marquent la session
            // neuve que donnés dans une session déjà ouverte (la fenêtre de la preuve), jamais à l'entrée.
            const equipe = (await estMembreEquipe(b, s.userId)) && !(await cloneDe(b, s.userId));
            const marques = equipe && !(await sessionOuverteDe(b, s.userId, ctx)) ? {} : marquesDeSession(ctx.path);
            return { data: { ...s, ...facteurReporte(ctx), ...marques, ipAddress: null, ...(ville ? { ville } : {}), ...attente } };
          },
          after: async (s) => noterSansBloquer(b, s.userId),
        },
      },
    },
    // Après un changement qui touche la sécurité du compte (mot de passe, double authentification retirée, sessions révoquées),
    // toutes les sessions de la porte de son clone sont révoquées aussi (lib/clone.ts). Sans clone, rien.
    // À la déconnexion, la session est lue avant (après, elle n'existe plus).
    // Un geste sur les facteurs forts attend sa preuve (exigerPreuve). Un code donné dans une session déjà ouverte (pour un
    // engagement au plancher, ou pour changer une clé) la marque à cette heure-là, seulement s'il est bon : forte et prouvée
    // par le code de l'application, prouvée seulement par un code de secours (marquesDeSession).
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // En mode invitation, l'inscription par courriel se refuse ici, avant que Better Auth calcule le mot de passe et ouvre
        // sa transaction : le crochet de création (databaseHooks) vient après eux et reste le contrôle de tous les chemins.
        // Un corps sans adresse lisible reste à Better Auth, qui le refuse avant tout calcul.
        if (!ouverte && ctx.path === INSCRIPTION_COURRIEL) {
          const courriel = (ctx.body as { email?: unknown } | undefined)?.email;
          if (typeof courriel === "string") await verifierInvitation(b, courriel, ctx, env);
        }
        // Un onglet resté sur un autre compte ne touche jamais au compte de la session (CHEMINS_DU_COMPTE) : refusé comme sans
        // session, avec son code, que le logiciel du clone dit « Session expirée » (lib/auth-client.ts). Sans session lisible,
        // l'en-tête suffit à refuser : un code ne sert alors jamais la connexion en cours d'un autre compte. Seule la clé
        // d'accès passe, qui connecte.
        if (CHEMINS_DU_COMPTE.includes(ctx.path) && ctx.headers?.has(ENTETE_COMPTE)) {
          const s = await getSessionFromCtx(ctx).catch(() => null);
          if (s ? autreCompte(ctx.headers, s.user.id) : !CHEMINS_CLE.includes(ctx.path)) throw new APIError("UNAUTHORIZED", { code: AUTRE_COMPTE, message: TC.erreurGenerale });
        }
        // Une session qui attend le code reçu par e-mail ne touche pas au compte (CHEMINS_SANS_CODE_MAIL).
        if (CHEMINS_SANS_CODE_MAIL.includes(ctx.path)) {
          const attente = await getSessionFromCtx(ctx).catch(() => null);
          if (codeMailAttendu(attente)) throw new APIError("FORBIDDEN", { code: CODE_MAIL_ATTENDU, message: TA.codeMailAttendu });
        }
        // Un code de l'application ou de secours ne pose jamais l'appareil de confiance (APPAREIL_DE_CONFIANCE), refusé avant
        // tout essai. Dans une session ouverte, son essai est réservé avant la vérification (reserverEssai) ; au-delà de cinq, il
        // est refusé sans être vérifié, et la session se ferme ici (fermerSiEpuisee), confirmée par la recopie (sinon 503).
        // Sans session ouverte (une connexion en cours), Better Auth compte lui-même.
        if (CHEMINS_CODE.includes(ctx.path)) {
          if ((ctx.body as { trustDevice?: unknown } | undefined)?.trustDevice) throw new APIError("BAD_REQUEST", { code: APPAREIL_DE_CONFIANCE, message: TC.erreurGenerale });
          const s = (await getSessionFromCtx(ctx).catch(() => null)) as SessionDuCode | null;
          await reparer(b, s?.user.id);
          // Un compte qui n'a que ses codes de secours n'a pas d'application à vérifier.
          if (s && ctx.path === CODE_APPLI && (await codesSeuls(b, s.user.id))) throw new APIError("BAD_REQUEST", { code: SANS_APPLI, message: TC.erreurCode });
          if (s && !(await reserverEssai(b, s.session.token))) {
            if (await fermerSiEpuisee(b, s, ctx.headers)) {
              const refus = await fermetureConfirmee(ctx.path);
              if (refus) return refus;
            }
            throw new APIError("UNAUTHORIZED", { code: ESSAIS_EPUISES, message: TC.erreurCode });
          }
          // Le premier code de l'application l'active : un geste sur les facteurs, comme ceux de CHEMINS_UN_SEUL_GESTE.
          if (s && ctx.path === CODE_APPLI && (await facteurExige(b, s.user.id)) && !(await avecDoubleAuthentification(b, s.user.id)))
            try {
              GESTES.set(ctx.context, await garer(b, s.user.id, ctx.path, ctx.context.secretConfig));
            } catch (e) {
              await rendreEssai(b, s.session.token);
              throw e;
            }
          return;
        }
        // Un témoin d'appareil de confiance posé avant qu'il soit refusé : ce qui le rend valable s'efface, et le mot de passe
        // seul redemande le code (Better Auth le cherche dans verification).
        if (ctx.path === "/sign-in/email" && TEMOIN_CONFIANCE.test(ctx.headers?.get("cookie") ?? "")) await b.ecrire("DELETE FROM verification WHERE identifier LIKE 'trust-device-%'");
        // Lier Google, Microsoft ou Apple (Comptes liés) : un clone fini seulement, jamais un membre de l'équipe ni un compte
        // qui attend « Presque fini » ; la preuve d'identité de moins de 10 minutes, toujours ; puis la liaison voulue est
        // inscrite dans l'état du parcours, côté serveur : la seule qui ouvre Microsoft et Apple sur ce compte (politiqueFournisseur).
        if (ctx.path === "/link-social") {
          const s = await getSessionFromCtx(ctx).catch(() => null);
          if (!s) return;
          if (await estMembreEquipe(b, s.user.id)) throw new APIError("FORBIDDEN", { code: EQUIPE_SANS_FOURNISSEUR, message: T.connexionParMotDePasse });
          if (!(await cloneDe(b, s.user.id))) throw new APIError("FORBIDDEN", { code: ADRESSE_DEJA_INSCRITE, message: TC.erreurGenerale });
          await exigerPreuve(b, s as { user: { id: string }; session: Preuves }, ctx.path, Date.now(), "clone");
          await addOAuthServerContext({ [LIEN_VOULU]: s.user.id });
          return;
        }
        if (CHEMINS_PREUVE_EQUIPE.includes(ctx.path)) {
          const s = await getSessionFromCtx(ctx).catch(() => null);
          // Sans session, l'extension refuse d'elle-même.
          if (!s) return;
          const regle = await reglePreuveDe(b, s.user.id);
          const preuves = s as { user: { id: string }; session: Preuves };
          // Le prénom d'un clone change aussi dans son instance : seulement par la console (api/clone/nom).
          if (ctx.path === "/update-user" && regle === "clone") throw new APIError("FORBIDDEN", { code: "PAR_LA_CONSOLE", message: TC.nomParSecurite });
          // Un membre de l'équipe : toujours sa preuve, même appelé directement (sans les routes de Mon compte).
          if (regle === "equipe") return exigerPreuve(b, preuves, ctx.path, Date.now(), regle);
          if (!CHEMINS_PREUVE_CLONE.includes(ctx.path)) return;
          if (regle === "clone" || CHEMINS_FACTEURS.includes(ctx.path)) await exigerPreuve(b, preuves, ctx.path, Date.now(), regle);
          if (regle !== "clone") return;
          if (ctx.path === "/two-factor/get-totp-uri") {
            await reparer(b, s.user.id);
            if (await codesSeuls(b, s.user.id)) throw new APIError("BAD_REQUEST", { code: SANS_APPLI, message: TC.erreurCode });
          }
          // Un seul geste à la fois sur les facteurs d'un compte, du contrôle du dernier facteur à la fin du geste. L'application
          // activée ou retirée garde au compte ses codes de secours (lib/clone-secours.ts), remis dans after.
          if (CHEMINS_UN_SEUL_GESTE.includes(ctx.path) && (await facteurExige(b, s.user.id)))
            GESTES.set(ctx.context, await garer(b, s.user.id, ctx.path, ctx.context.secretConfig, () => garderUnFacteur(b, s.user.id, ctx.path, ctx.body)));
          return;
        }
        if (ctx.path !== "/sign-out") return;
        const s = await getSessionFromCtx(ctx).catch(() => null);
        if (s) await revoquerClone(b, s.user.id);
      }),
      after: createAuthMiddleware(async (ctx) => {
        const geste = GESTES.get(ctx.context);
        if (geste) {
          const rendu = ctx.context.returned;
          const codes = await remettre(b, geste, !(rendu instanceof Error), ctx.context.secretConfig);
          // L'activation montre les codes du compte, ceux qui valent.
          if (codes) return ctx.json({ ...(rendu as object), backupCodes: codes });
        }
        // Au retour d'un fournisseur, un compte à double authentification passe d'abord par son code (la connexion se note là).
        await codeApresFournisseur(ctx);
        await activiteApres(b, ctx);
        await noterConnexionRefusee(b, ctx);
        if (CHEMINS_CODE.includes(ctx.path)) {
          // Sans session ouverte (une connexion en cours), Better Auth compte lui-même les mauvais codes.
          const s = (await getSessionFromCtx(ctx).catch(() => null)) as SessionDuCode | null;
          if (!s) return;
          if (!(ctx.context.returned instanceof Error)) {
            await ctx.context.internalAdapter.updateSession(s.session.token, { ...marquesDeSession(ctx.path), echecsPreuve: 0 });
            // Le premier code après /two-factor/enable ouvre une session neuve, copiée de celle-ci avec son essai réservé
            // (Better Auth 1.7.25, totp, createSession(…, activeSession)) : son compte repart de zéro aussi.
            const neuve = ctx.context.newSession?.session.token;
            if (neuve && neuve !== s.session.token) await b.ecrire('UPDATE session SET "echecsPreuve" = 0 WHERE token = ?', neuve);
            return;
          }
          // Le mauvais code est déjà compté (reserverEssai, avant sa vérification). Ses essais épuisés (en cours ou passés), la
          // session se ferme, avec celles de la porte du clone, révoquées et notées une fois en tout (fermerSiEpuisee). Puis,
          // après la dernière écriture, la fermeture confirmée par la recopie (D3 ; lot 4, section 7, point 7) : sinon 503.
          if (await fermerSiEpuisee(b, s, ctx.headers)) return fermetureConfirmee(ctx.path);
          return;
        }
        // Une clé d'accès posée : cette session vient de la donner.
        if (ctx.path === "/passkey/verify-registration" && !(ctx.context.returned instanceof Error)) {
          const s = await getSessionFromCtx(ctx).catch(() => null);
          if (s) await ctx.context.internalAdapter.updateSession(s.session.token, { facteurLe: new Date() });
          return;
        }
        if (!CHEMINS_REVOCATION.includes(ctx.path)) return;
        const id = ctx.context.session?.user.id ?? ctx.context.newSession?.user.id;
        if (id) await revoquerClone(b, id);
      }),
    },
    // Fermés aussi : les jetons des fournisseurs (aucun n'est gardé pour être lu ou rafraîchi) et la déliaison directe (elle
    // passe par la console, preuve à l'appui, avec la révocation chez Apple : api/clone/comptes-lies).
    disabledPaths: [...CHEMINS_ADMIN_FERMES, ...CHEMINS_JETONS_FERMES, ...CHEMINS_MOT_DE_PASSE_FERMES],
    // La double authentification (code à 6 chiffres d'une application) : proposée à un clone après l'inscription, facultative
    // (lib/clone-garde.ts) ; une fois posée, la connexion demande le code. Les entreprises la posent depuis Mon compte.
    // Les clés d'accès (WebAuthn) : la connexion préférée, sans mot de passe ni code ; elles se posent depuis Sécurité (clone)
    // ou Mon compte (entreprises), sur le domaine que partagent les deux adresses de la console (rpIdDe).
    plugins: [
      admin({ bannedUserMessage: T.compteSuspendu }),
      // allowPasswordless : un compte sans mot de passe (né de Google, Microsoft ou Apple) la pose aussi, preuve d'identité à
      // l'appui (exigerPreuve) ; un compte qui a un mot de passe le redonne toujours.
      // Les codes de secours restent ceux par défaut (dix, de dix signes, chiffrés) : lib/clone-secours.ts les fait
      // lui-même au même format. Changer backupCodeOptions ici demande de le changer aussi, et la règle qui remet le
      // tiret d'un code tapé sans lui (lib/preuve.ts, codeSecours).
      gestesSuivis(twoFactor({ issuer: "MEGGA", allowPasswordless: true })),
      gestesSuivis(passkey({ rpName: "MEGGA", rpID: rpIdDe(env), ...(originesCle(env).length ? { origin: originesCle(env) } : {}) })),
      recopieConfirmee(CHEMINS_REVOCATION),
      nextCookies(),
    ],
  };
}

const globale = globalThis as unknown as { authConsole?: ReturnType<typeof betterAuth>; migre?: Promise<void> };

export function auth() {
  if (!globale.authConsole) globale.authConsole = betterAuth(optionsAuth());
  return globale.authConsole;
}

/** Les tables de Better Auth, créées au premier appel (et complétées après une mise à jour). */
export function migrer(): Promise<void> {
  if (!globale.migre) {
    globale.migre = getMigrations(auth().options)
      .then(({ runMigrations }) => runMigrations())
      .catch((e) => {
        globale.migre = undefined; // un échec n'est pas gardé : la prochaine requête réessaie
        throw e;
      });
  }
  return globale.migre;
}

/**
 * La session de la requête en cours. Lue une fois par rendu (cache de React) : la coquille et la page de l'admin la
 * demandent chacune, et elle ne change pas pendant un même rendu.
 */
export const session = cache(async () => {
  await pret();
  return auth().api.getSession({ headers: await headers() });
});

export async function sessionDe(requete: Request) {
  await pret();
  return auth().api.getSession({ headers: requete.headers });
}
