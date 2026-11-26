import "server-only";
import { passkey } from "@better-auth/passkey";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { timingSafeEqual } from "node:crypto";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { getMigrations } from "better-auth/db/migration";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins/admin";
import { twoFactor } from "better-auth/plugins/two-factor";
import { cloneDe, ENTETE_CLONE, jetonInscriptionClone, revoquerClone } from "./clone";
import { headers } from "next/headers";
import { cache } from "react";
import { invitationPour } from "./admin/invitations";
import { noter } from "./admin/journal";
import { noterConnexion } from "./admin/usage";
import { donnees, pret } from "./base";
import { appareilALaConnexion, contexteDe, type GenreActivite, noterActivite, TEMOIN_APPAREIL, TEMOIN_APPAREIL_S, temoinDe } from "./clone-activite";
import type { Base } from "./donnees/base";
import { estAdressePhoto } from "./photo-adresse";
import { enMs, type Facteurs, PREUVE_ATTENDUE, recente } from "./preuve";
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

/** Google et Microsoft sont préparés ; chacun ne s'allume que si ses deux clés sont posées. */
export function fournisseurs(env: Env = process.env): Fournisseurs {
  const f: Fournisseurs = {};
  // En mode invitation, ni l'un ni l'autre ne crée de compte : ils ne servent qu'à un compte qui existe déjà.
  const fermee = inscriptionOuverte(env) ? {} : { disableSignUp: true };
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    f.google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, ...fermee };
  }
  if (env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET) {
    f.microsoft = { clientId: env.MICROSOFT_CLIENT_ID, clientSecret: env.MICROSOFT_CLIENT_SECRET, tenantId: env.MICROSOFT_TENANT_ID || "common", ...fermee };
  }
  return f;
}

export function fournisseursActifs(): ("google" | "microsoft")[] {
  return Object.keys(fournisseurs()) as ("google" | "microsoft")[];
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

/** Ce qu'un compte a comme facteurs forts : au moins une clé d'accès, la double authentification posée. */
export async function facteursDe(b: Base, utilisateur: string): Promise<Facteurs> {
  const cle = !!(await b.un('SELECT id FROM passkey WHERE "userId" = ?', utilisateur));
  return { cle, code: await avecDoubleAuthentification(b, utilisateur) };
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
 * La preuve qu'attend un geste sur les facteurs forts (CHEMINS_FACTEURS), ou le refus PREUVE_ATTENDUE. Un compte de clone sans
 * clé ni application la donne par un code reçu à son courriel (api/clone/preuve, décision de Julien du 26.11.2026), ou par le
 * code de son inscription, juste vérifié ; un compte d'entreprise sans facteur fort n'en a pas besoin, sauf pour poser une clé
 * plus de 10 minutes après sa connexion.
 */
export async function exigerPreuve(b: Base, s: { user: { id: string }; session: Preuves }, chemin: string, maintenant = Date.now(), clone = false): Promise<void> {
  if (recente(s.session.preuveLe, maintenant) || recente(s.session.forteLe, maintenant)) return;
  const f = await facteursDe(b, s.user.id);
  if (!clone && !f.cle && !f.code && (!CHEMINS_NOUVELLE_CLE.includes(chemin) || recente(s.session.createdAt, maintenant))) return;
  throw new APIError("FORBIDDEN", { code: PREUVE_ATTENDUE, message: T.preuveAttendue });
}

/**
 * Les marques d'une session, d'après le chemin qui l'ouvre ou la confirme : forte et prouvée par la clé d'accès ou le code de
 * l'application ; prouvée seulement par un code de secours ; aucune par le mot de passe seul.
 */
export function marquesDeSession(chemin: string | undefined, maintenant = new Date()): { forteLe?: Date; preuveLe?: Date } {
  if (chemin === CONNEXION_CLE || chemin === CODE_APPLI) return { forteLe: maintenant, preuveLe: maintenant };
  return chemin === CODE_SECOURS ? { preuveLe: maintenant } : {};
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
 * Les seuls chemins par lesquels un compte de clone (ou à double authentification) ouvre une session : son mot de passe puis
 * son code, ou sa clé d'accès (plus forte que les deux).
 */
export const sessionDeClonePermise = (chemin: string) =>
  ["/sign-in/email", "/sign-up/email", "/change-password", CONNEXION_CLE].includes(chemin) || chemin.startsWith("/two-factor/");

/** Les routes de Better Auth qui ouvrent une session de connexion : le mot de passe (sans code), la clé, le code. */
const CHEMINS_CONNEXION = ["/sign-in/email", CONNEXION_CLE, ...CHEMINS_CODE];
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
 * compte. Une connexion par mot de passe d'un compte à double authentification se note au code, pas avant ; un code donné
 * dans une session déjà ouverte (la preuve d'identité) n'est pas une connexion. Ne bloque jamais le geste.
 */
async function activiteApres(b: Base, ctx: CtxApres, env: Env = process.env): Promise<void> {
  if (ctx.context.returned instanceof Error) return;
  const entetes = ctx.headers ?? ctx.request?.headers;
  const nouvelle = ctx.context.newSession as { user: { id: string; email: string; twoFactorEnabled?: unknown } } | null | undefined;
  if (nouvelle && CHEMINS_CONNEXION.includes(ctx.path)) {
    const parCode = CHEMINS_CODE.includes(ctx.path);
    // Au code : seulement à la fin d'une connexion (le témoin de l'étape du code de Better Auth est là).
    if (parCode && !/(^|;\s*)(__Secure-)?[\w.-]*two_factor=/.test(entetes?.get("cookie") ?? "")) return;
    if (ctx.path === "/sign-in/email" && nouvelle.user.twoFactorEnabled) return;
    const contexte = contexteDe(entetes);
    await noterActivite(b, nouvelle.user.id, "connexion", contexte, env);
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

/**
 * Les options de Better Auth sur une base donnée (celle de la console par défaut, une base en mémoire dans les essais).
 * L'extension admin refuse toute nouvelle session à un compte suspendu (BANNED_USER, T.compteSuspendu) ; nextCookies reste
 * la dernière extension. En mode invitation (inscriptionOuverte), un compte ne se crée que jeton à l'appui, et un compte
 * Google ou Microsoft ne se lie jamais de lui-même à un compte existant de même courriel.
 */
export function optionsAuth(b: Base = donnees(), env: Env = process.env): BetterAuthOptions {
  const ouverte = inscriptionOuverte(env);
  return {
    appName: "MEGGA",
    // Les deux adresses de la même console : l'admin (BETTER_AUTH_URL) et l'espace client (APP_URL, lib/hotes.ts).
    trustedOrigins: [env.BETTER_AUTH_URL, env.APP_URL].filter((u): u is string => !!u),
    database: b.pourAuth() as BetterAuthOptions["database"],
    // L'heure de la dernière authentification forte de la session et celle de sa dernière preuve d'identité (lib/preuve.ts),
    // et les mauvais codes donnés d'affilée dans la session (ECHECS_PREUVE_MAX) : posés par la console seule, jamais par le
    // corps d'une requête.
    session: {
      additionalFields: {
        forteLe: { type: "date", required: false, input: false },
        preuveLe: { type: "date", required: false, input: false },
        // La ville de l'appareil (docs/clone-agent/24) : vue par Cloudflare à l'ouverture, gardée avec la session et effacée
        // avec elle. L'adresse IP, elle, n'est jamais gardée (ipAddress vidé à la création).
        ville: { type: "string", required: false, input: false },
        echecsPreuve: { type: "number", required: false, input: false },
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
      onPasswordReset: async ({ user }) => revoquerClone(b, user.id),
    },
    socialProviders: fournisseurs(env),
    ...(ouverte ? {} : { account: { accountLinking: { enabled: false } } }),
    telemetry: { enabled: false },
    databaseHooks: {
      user: {
        // À la création, aucune image : celle d'un fournisseur (Google, Microsoft) ou d'un corps d'inscription n'est pas gardée,
        // sans refuser l'inscription ; la photo se pose ensuite depuis Mon compte.
        create: {
          before: async (u, ctx) => {
            if (!ouverte) await verifierInvitation(b, u.email, ctx, env);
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
      session: {
        create: {
          // Un compte de clone, ou tout compte qui a posé sa double authentification, n'ouvre de session que par son mot de
          // passe puis son code, ou par sa clé d'accès : jamais par Google ou Microsoft, ni par aucun autre chemin qui
          // contournerait le code. La session garde comment elle s'est ouverte (marquesDeSession).
          before: async (s, ctx) => {
            if (!ctx?.path) return;
            if (!sessionDeClonePermise(ctx.path) && ((await cloneDe(b, s.userId)) || (await avecDoubleAuthentification(b, s.userId))))
              throw new APIError("FORBIDDEN", { code: "MOT_DE_PASSE_ET_CODE", message: T.connexionParMotDePasse });
            // Les marques de la preuve, la ville de l'appareil ; jamais l'adresse IP (la limite de débit la lit dans la requête).
            const { ville } = contexteDe(ctx.headers ?? ctx.request?.headers);
            return { data: { ...s, ...marquesDeSession(ctx.path), ipAddress: null, ...(ville ? { ville } : {}) } };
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
        if (CHEMINS_PREUVE_CLONE.includes(ctx.path) || ctx.path === "/update-user") {
          const s = await getSessionFromCtx(ctx).catch(() => null);
          // Sans session, l'extension refuse d'elle-même.
          if (!s) return;
          const clone = !!(await cloneDe(b, s.user.id));
          // Le prénom d'un clone change aussi dans son instance : seulement par la console (api/clone/nom).
          if (ctx.path === "/update-user") {
            if (clone) throw new APIError("FORBIDDEN", { code: "PAR_LA_CONSOLE", message: TC.nomParSecurite });
            return;
          }
          if (clone || CHEMINS_FACTEURS.includes(ctx.path)) await exigerPreuve(b, s as { user: { id: string }; session: Preuves }, ctx.path, Date.now(), clone);
          return;
        }
        if (ctx.path !== "/sign-out") return;
        const s = await getSessionFromCtx(ctx).catch(() => null);
        if (s) await revoquerClone(b, s.user.id);
      }),
      after: createAuthMiddleware(async (ctx) => {
        await activiteApres(b, ctx);
        if (CHEMINS_CODE.includes(ctx.path)) {
          // Sans session ouverte (une connexion en cours), Better Auth compte lui-même les mauvais codes.
          const s = (await getSessionFromCtx(ctx).catch(() => null)) as { user: { id: string }; session: { token: string; echecsPreuve?: unknown } } | null;
          if (!s) return;
          if (!(ctx.context.returned instanceof Error)) {
            await ctx.context.internalAdapter.updateSession(s.session.token, { ...marquesDeSession(ctx.path), echecsPreuve: 0 });
            return;
          }
          const echecs = (Number(s.session.echecsPreuve) || 0) + 1;
          if (echecs < ECHECS_PREUVE_MAX) {
            await ctx.context.internalAdapter.updateSession(s.session.token, { echecsPreuve: echecs });
            return;
          }
          // Trop de mauvais codes : la session se ferme, et celles de la porte du clone avec elle.
          await ctx.context.internalAdapter.deleteSession(s.session.token);
          await revoquerClone(b, s.user.id);
          await noterActivite(b, s.user.id, "codes_faux", contexteDe(ctx.headers));
          return;
        }
        if (!CHEMINS_REVOCATION.includes(ctx.path)) return;
        const id = ctx.context.session?.user.id ?? ctx.context.newSession?.user.id;
        if (id) await revoquerClone(b, id);
      }),
    },
    disabledPaths: CHEMINS_ADMIN_FERMES,
    // La double authentification (code à 6 chiffres d'une application) : proposée à un clone après l'inscription, facultative
    // (lib/clone-garde.ts) ; une fois posée, la connexion demande le code. Les entreprises la posent depuis Mon compte.
    // Les clés d'accès (WebAuthn) : la connexion préférée, sans mot de passe ni code ; elles se posent depuis Sécurité (clone)
    // ou Mon compte (entreprises), sur le domaine que partagent les deux adresses de la console (rpIdDe).
    plugins: [
      admin({ bannedUserMessage: T.compteSuspendu }),
      twoFactor({ issuer: "MEGGA" }),
      passkey({ rpName: "MEGGA", rpID: rpIdDe(env), ...(originesCle(env).length ? { origin: originesCle(env) } : {}) }),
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
