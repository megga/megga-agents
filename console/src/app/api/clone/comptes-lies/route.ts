import { decryptOAuthToken } from "better-auth/oauth2";
import { origineAdmise } from "@/lib/admin/garde";
import { auth, exigerPreuve, fournisseursActifs } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe } from "@/lib/clone";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { sessionDuCompte } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { confirme } from "@/lib/donnees/recopie";
import { estFournisseur, revoquerApple } from "@/lib/fournisseurs";
import { PREUVE_ATTENDUE } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

// Comptes liés d'un clone (Sécurité ; décisions de Julien du 29.11.2026) : se connecter aussi avec Google, Microsoft ou Apple.
// Les deux gestes attendent la preuve d'identité de moins de 10 minutes (403 avec preuve: true, la fenêtre « Confirmez votre
// identité » s'ouvre puis le geste repart).
// - « lier » : l'adresse de la page du fournisseur (Better Auth, linkSocial ; lib/auth.ts note la liaison attendue). Au retour,
//   le compte est lié, l'activité le note et une alerte part par e-mail. Une autre adresse est permise (l'adresse masquée d'Apple).
// - « delier » : jamais le dernier moyen de se connecter (il faut un mot de passe ou un autre compte lié). Apple coupe aussi son
//   accès chez Apple (le jeton gardé, révoqué).

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });
const codeDe = (e: unknown) => ((e as { body?: { code?: unknown } } | null)?.body?.code as string | undefined) ?? undefined;

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = await sessionDuCompte(requete);
  const b = await pret();
  if (!s || !(await cloneDe(b, s.user.id))) return refus(401, TC.erreurGenerale);
  const c = (await jsonBorne(requete)) as { geste?: unknown; fournisseur?: unknown } | null;
  const f = c?.fournisseur;
  if (!estFournisseur(f) || (c?.geste !== "lier" && c?.geste !== "delier")) return refus(400, TC.erreurChamps);
  const comptes = await b.tous<{ id: string; providerId: string; refreshToken: string | null }>('SELECT id, "providerId", "refreshToken" FROM account WHERE "userId" = ?', s.user.id);
  const cible = comptes.find((x) => x.providerId === f);

  if (c.geste === "lier") {
    if (!fournisseursActifs().includes(f)) return refus(404, TC.erreurGenerale);
    if (cible) return refus(409, TC.lienDeja);
    try {
      const r = await auth().api.linkSocialAccount({
        body: { provider: f, callbackURL: `/clone/securite?lie=${f}`, errorCallbackURL: "/clone/securite?lien=erreur", disableRedirect: true },
        headers: requete.headers,
      });
      return typeof r?.url === "string" ? repondre(200, { url: r.url }) : refus(503, TC.erreurGenerale);
    } catch (e) {
      if (codeDe(e) === PREUVE_ATTENDUE) return repondre(403, { erreur: T.preuveAttendue, preuve: true });
      console.error("liaison :", codeDe(e) ?? "panne");
      return refus(503, TC.erreurGenerale);
    }
  }

  if (!cible) return refus(404, TC.erreurGenerale);
  try {
    await exigerPreuve(b, s as Parameters<typeof exigerPreuve>[1], "/unlink-account", Date.now(), "clone");
  } catch {
    return repondre(403, { erreur: T.preuveAttendue, preuve: true });
  }
  // Le dernier moyen de se connecter reste : un mot de passe ou un autre compte lié.
  if (comptes.length < 2) return refus(409, TC.lienDernier);
  if (f === "apple") {
    const jeton = await Promise.resolve(decryptOAuthToken(cible.refreshToken ?? "", await auth().$context)).catch(() => null);
    if (!(await revoquerApple(jeton))) console.error("révocation chez Apple non confirmée");
  }
  await b.ecrire("DELETE FROM account WHERE id = ?", cible.id);
  await b.ecrire("DELETE FROM compte_fournisseur WHERE utilisateur = ? AND fournisseur = ?", s.user.id, f);
  await noterActivite(b, s.user.id, `${f}_delie`, contexteDe(requete.headers));
  // D3 (phase 6 de la base, lot 4) : un accès retiré n'est acquitté que recopié (sous l'option B ; sinon, 503).
  if (!(await confirme())) return refus(503, TC.erreurGenerale);
  return repondre(204);
}
