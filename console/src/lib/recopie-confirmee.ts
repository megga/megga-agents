import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { confirmer, RecopieNonConfirmee } from "./donnees/recopie";
import { T } from "./textes";

// D3 (phase 6 de la base chez Cloudflare, lot 4 ; docs/base-cloudflare/phase-6.md, sections 2.3, 6 et 12) : les gestes de
// sécurité qui passent par Better Auth ne sont acquittés qu'une fois recopiés dans R2 (donnees/recopie.ts, confirmer). Sous
// l'option B seulement ; ailleurs, rien ne change.
//
// Une extension, et non une ligne de plus dans le crochet after de la console (lib/auth.ts) : Better Auth 1.7.25 fait
// passer les crochets after des extensions après celui de la console (api/dispatch.mjs, getHooks), donc après toutes ses
// écritures (le journal, l'activité, la révocation à la porte du clone), ce que le plan demande (« confirmer en dernier »,
// section 12) ; et le crochet de la console rend la main tôt sur la plupart des chemins (les codes, tout ce qui n'est pas une
// révocation), qu'un appel à sa fin ne verrait pas. Placée avant nextCookies, qui ne fait que poser les cookies. Une
// APIError levée ici devient la réponse : 503, le geste n'est pas acquitté, la personne recommence.

/**
 * Les gestes confirmés, en plus des révocations que lib/auth.ts nomme (CHEMINS_REVOCATION) : poser la double authentification
 * ou une clé d'accès, changer d'adresse, le mot de passe remis après un oubli (il change le mot de passe et ferme toutes les
 * sessions), de nouveaux codes de secours (les anciens ne valent plus). Jamais une connexion, une preuve, un code donné, le
 * journal : leur perte est bénigne, et une connexion ne paie pas l'aller et retour vers R2.
 */
export const CHEMINS_CONFIRMES_EN_PLUS = ["/two-factor/enable", "/passkey/verify-registration", "/change-email", "/reset-password", "/two-factor/generate-backup-codes"];

/**
 * Le premier code juste après /two-factor/enable est ce qui allume la double authentification (lu dans Better Auth 1.7.25,
 * two-factor/totp : twoFactorEnabled posé, une session neuve). Ce même chemin finit aussi une connexion (le témoin
 * two_factor est là) et sert de preuve dans une session ouverte (aucune session neuve) : ni l'un ni l'autre n'est confirmé.
 */
const ACTIVATION = "/two-factor/verify-totp";
const TEMOIN_CODE = /(^|;\s*)(__Secure-)?[\w.-]*two_factor=/;

type Ctx = { path?: string; headers?: Headers; request?: Request; context: { returned?: unknown; newSession?: unknown } };

/** Ce geste, réussi, est-il une écriture de sécurité à confirmer ? */
export function aConfirmer(ctx: Ctx, chemins: ReadonlySet<string>): boolean {
  if (ctx.context.returned instanceof Error) return false; // le geste a échoué : rien n'est écrit
  const chemin = ctx.path ?? "";
  if (chemins.has(chemin)) return true;
  if (chemin !== ACTIVATION || !ctx.context.newSession) return false;
  const cookie = (ctx.headers ?? ctx.request?.headers)?.get("cookie") ?? "";
  return !TEMOIN_CODE.test(cookie);
}

/** L'extension : `revocation`, les chemins qui révoquent (lib/auth.ts, CHEMINS_REVOCATION). */
export function recopieConfirmee(revocation: readonly string[]): BetterAuthPlugin {
  const chemins = new Set([...revocation, ...CHEMINS_CONFIRMES_EN_PLUS]);
  return {
    id: "recopie-confirmee",
    hooks: {
      after: [
        {
          matcher: (ctx) => chemins.has(ctx.path ?? "") || ctx.path === ACTIVATION,
          handler: createAuthMiddleware(async (ctx) => {
            if (!aConfirmer(ctx as unknown as Ctx, chemins)) return;
            try {
              await confirmer();
            } catch (e) {
              if (!(e instanceof RecopieNonConfirmee)) throw e;
              console.error(JSON.stringify({ evt: "recopie_non_confirmee", chemin: ctx.path, raison: e.message }));
              throw new APIError("SERVICE_UNAVAILABLE", { code: "RECOPIE_NON_CONFIRMEE", message: T.erreurGenerale });
            }
          }),
        },
      ],
    },
  };
}
