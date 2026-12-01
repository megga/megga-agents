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

/**
 * Confirme par la recopie un geste de sécurité réussi dans Better Auth, ou lève l'APIError 503 (RECOPIE_NON_CONFIRMEE) qui
 * devient la réponse.
 */
async function confirmerOuRefuser(chemin: string | undefined): Promise<void> {
  try {
    await confirmer();
  } catch (e) {
    if (!(e instanceof RecopieNonConfirmee)) throw e;
    console.error(JSON.stringify({ evt: "recopie_non_confirmee", chemin, raison: e.message }));
    throw new APIError("SERVICE_UNAVAILABLE", { code: CODE_RECOPIE, message: T.erreurGenerale });
  }
}

/**
 * La session que le crochet de la console (lib/auth.ts) ferme lui-même après cinq mauvais codes d'affilée, confirmée par la
 * recopie (docs/base-cloudflare/phase-6-lot-4.md, section 7, point 7, décidé par Julien le 01.12.2026) : une révocation que
 * personne ne demande, mais qu'une panne ne doit pas défaire sans que la réponse le dise. Rend la réponse 503 entière quand
 * la recopie ne confirme pas, et non une APIError : le geste a déjà échoué (un mauvais code, 401), et Better Auth 1.7.25
 * garde le statut du geste pour une APIError levée dans un crochet after (better-call, toResponse). Un 401 dirait à l'écran
 * « session fermée » (components/compte/preuve.tsx), une fermeture que R2 n'a peut-être pas.
 * Attention : un appel serveur de ces chemins (auth.api.verifyTOTP ou verifyBackupCode, sans asResponse) recevrait cette
 * Response comme un résultat, sans erreur levée. Il n'y en a aucun : seul l'écran les appelle, par HTTP (relecture de la PR
 * 329). Un tel appel devrait lire le statut de la Response.
 */
export async function fermetureConfirmee(chemin: string | undefined): Promise<Response | undefined> {
  try {
    await confirmerOuRefuser(chemin);
    return undefined;
  } catch (e) {
    if (!(e instanceof APIError)) throw e;
    return Response.json(e.body, { status: 503, headers: { "cache-control": "no-store" } });
  }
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
              await confirmerOuRefuser(ctx.path);
              if (compte) activationsEnAttente.delete(compte);
            } catch (e) {
              if (compte && e instanceof APIError) activationsEnAttente.add(compte);
              throw e;
            }
          }),
        },
      ],
    },
  };
}
