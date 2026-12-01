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
 * Le premier code juste après /two-factor/enable est ce qui allume la double authentification. Lu dans Better Auth 1.7.25
 * (two-factor/totp et verify-two-factor) : dans une session ouverte, il pose twoFactorEnabled, crée une session neuve, efface
 * l'ancienne, et rend le jeton de l'ancienne ; une connexion rend le jeton de sa session neuve ; une preuve dans une session
 * ouverte ne crée aucune session. Seule l'activation est confirmée : ni une connexion, ni une preuve.
 */
const ACTIVATION = "/two-factor/verify-totp";

/** Le code de la réponse 503 d'un geste que la recopie n'a pas confirmé. */
export const CODE_RECOPIE = "RECOPIE_NON_CONFIRMEE";

/**
 * Les comptes dont l'activation a reçu un 503 (relecture de la PR 315) : ce qu'elle a écrit est là, mais pas acquitté. Le
 * code suivant passe alors pour une preuve (rien n'est plus à écrire) : il est confirmé quand même, sinon la personne verrait
 * « vérifié » pour une activation qu'une panne pourrait encore perdre. En mémoire : un arrêt doux recopie tout, et une
 * panne perd l'activation avec lui, que le code suivant refait (une session neuve, confirmée).
 */
const activationsEnAttente = new Set<string>();

type Retour = { token?: unknown; user?: { id?: unknown } } | null | undefined;
type Ctx = { path?: string; context: { returned?: unknown; newSession?: { session?: { token?: unknown } } | null } };

const compteDe = (ctx: Ctx): string | null => {
  const id = (ctx.context.returned as Retour)?.user?.id;
  return typeof id === "string" && id ? id : null;
};

/** L'activation : une session neuve, mais le jeton rendu est celui de la session d'avant (une connexion rend le sien). */
function activation(ctx: Ctx): boolean {
  const neuve = ctx.context.newSession?.session?.token;
  const rendu = (ctx.context.returned as Retour)?.token;
  return typeof neuve === "string" && typeof rendu === "string" && rendu !== neuve;
}

/** Ce geste, réussi, est-il une écriture de sécurité à confirmer ? */
export function aConfirmer(ctx: Ctx, chemins: ReadonlySet<string>): boolean {
  if (ctx.context.returned instanceof Error) return false; // le geste a échoué : rien n'est écrit
  const chemin = ctx.path ?? "";
  if (chemins.has(chemin)) return true;
  if (chemin !== ACTIVATION) return false;
  if (activation(ctx)) return true;
  const compte = compteDe(ctx);
  return !ctx.context.newSession && compte !== null && activationsEnAttente.has(compte);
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
            const c = ctx as unknown as Ctx;
            if (!aConfirmer(c, chemins)) return;
            const compte = ctx.path === ACTIVATION ? compteDe(c) : null;
            try {
              await confirmer();
              if (compte) activationsEnAttente.delete(compte);
            } catch (e) {
              if (!(e instanceof RecopieNonConfirmee)) throw e;
              if (compte) activationsEnAttente.add(compte);
              console.error(JSON.stringify({ evt: "recopie_non_confirmee", chemin: ctx.path, raison: e.message }));
              throw new APIError("SERVICE_UNAVAILABLE", { code: CODE_RECOPIE, message: T.erreurGenerale });
            }
          }),
        },
      ],
    },
  };
}
