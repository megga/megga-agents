import { decryptOAuthToken } from "better-auth/oauth2";
import { origineAdmise } from "@/lib/admin/garde";
import { auth, facteursDe, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe, effacerALaPorte, effacerCompte, RefusPorte } from "@/lib/clone";
import { estRaisonDepart, noterDepart, precisionsPropres } from "@/lib/clone-depart";
import { revoquerApple } from "@/lib/fournisseurs";
import { forteLe, recente } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

// Supprimer mon compte (lot C1.4c ; parcours de Julien du 27.11.2026). D'abord pourquoi : une raison de la liste, et des
// précisions facultatives, gardées à part sans lien avec le compte (lib/clone-depart.ts). Puis l'identité, au plancher
// (« Supprimer définitivement », décision de Thomas du 26.11.2026) : un compte qui a une clé d'accès ou une application
// d'authentification la donne, une authentification forte de moins de 10 minutes dans cette session (sinon la réponse dit
// preuve: true et l'écran la demande) ; le mot de passe ne suffit pas. Un compte sans clé ni application donne un code reçu
// à l'adresse du compte (api/clone/preuve, décision de Julien du 27.11.2026), de moins de 10 minutes aussi. Ensuite le clone
// à la porte (son instance, sa clé, sa ligne de l'annuaire), puis le compte ici : si la porte ne répond pas, rien n'est
// supprimé. Un clone déjà effacé à la porte (404) laisse supprimer le compte. La réponse ferme la session de ce navigateur.

const refus = (statut: number, erreur: string, plus: Record<string, unknown> = {}) =>
  Response.json({ erreur, ...plus }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = await sessionDe(requete);
  const b = await pret();
  const lien = s ? await cloneDe(b, s.user.id) : undefined;
  if (!s || !lien) return refus(401, TC.erreurGenerale);
  const c = (await requete.json().catch(() => null)) as { raison?: unknown; precisions?: unknown } | null;
  if (!estRaisonDepart(c?.raison)) return refus(400, TC.erreurChamps);
  const raison = c.raison;
  const precisions = precisionsPropres(c.precisions);

  const facteurs = await facteursDe(b, s.user.id);
  const marques = s.session as { forteLe?: unknown; preuveLe?: unknown };
  const prouve = facteurs.cle || facteurs.code ? recente(forteLe(marques.forteLe)) : recente(marques.preuveLe);
  if (!prouve) return refus(403, TC.preuvePlancher, { preuve: true });

  try {
    await effacerALaPorte(lien.titulaire);
  } catch (e) {
    // Seule la porte qui dit ne plus connaître ce titulaire laisse supprimer le compte : un autre 404 (une adresse mal posée)
    // laisserait le clone orphelin.
    if (!(e instanceof RefusPorte && e.statut === 404 && e.message === "titulaire introuvable")) {
      console.error("effacement du clone :", e instanceof RefusPorte ? e.statut : "panne");
      return refus(503, TC.erreurGenerale);
    }
  }
  // Lié à Apple : l'accès de MEGGA chez Apple est coupé (le jeton gardé, révoqué) ; une panne ne retient pas la suppression.
  const apple = await b.un<{ refreshToken: string | null }>(`SELECT "refreshToken" FROM account WHERE "userId" = ? AND "providerId" = 'apple'`, s.user.id);
  if (apple?.refreshToken) {
    const jeton = await Promise.resolve(decryptOAuthToken(apple.refreshToken, await auth().$context)).catch(() => null);
    if (!(await revoquerApple(jeton))) console.error("révocation chez Apple non confirmée");
  }
  // Tout le compte, lien compris, en une transaction : une panne laisse le compte entier, et un nouvel essai le retrouve.
  await effacerCompte(b, s.user.id);
  // Puis pourquoi, à part : une panne ici ne retient pas la suppression.
  await noterDepart(b, raison, precisions).catch(() => console.error("raison du départ non notée"));
  // Puis les cookies de ce navigateur : la session n'existe déjà plus (rien à révoquer à la porte).
  const sortie = await auth().api.signOut({ headers: requete.headers, asResponse: true }).catch(() => null);
  const r = new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  for (const cookie of sortie?.headers.getSetCookie() ?? []) r.headers.append("set-cookie", cookie);
  return r;
}
