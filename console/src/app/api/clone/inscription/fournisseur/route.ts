import { origineAdmise } from "@/lib/admin/garde";
import { auth, effacerCompteEnAttente, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneBranche, cloneDe } from "@/lib/clone";
import { refusDeLOptionB } from "@/lib/donnees/recopie";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { attenteDe } from "@/lib/fournisseurs";
import { TC } from "@/lib/textes-clone";
import { finirInscription } from "../finir";

// « Presque fini » : la fin de l'inscription d'un clone né de Google, Microsoft ou Apple (décisions de Julien du 29.11.2026).
// Le compte existe déjà (Better Auth, au retour du fournisseur) mais n'a donné aucun accord : le prénom, le pays et les deux
// accords (les conditions acceptées, la politique lue ; lot 1 de l'audit), puis la naissance à la porte et le lien, comme l'inscription par e-mail (api/clone/inscription). Quand le
// fournisseur ne garantit pas l'adresse (Microsoft, un compte Google hors Gmail et Workspace), le code reçu à l'adresse d'abord.
// - POST : finir. La session naît prouvée (le fournisseur vient de la confirmer), comme après le code de l'inscription.
// - DELETE : « Changer de compte ». Le compte pas fini est effacé tout de suite (aucun accord donné), puis la session.

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });
/**
 * Le geste vient-il de l'onglet de ce compte ? L'en-tête ENTETE_COMPTE est exigé et doit nommer la session, comme
 * titulaireDuCompte(requete, true) : un onglet resté sur un compte quand un autre s'est connecté ailleurs n'agit jamais sur lui.
 */
const duCompte = (requete: Request, utilisateur: string) => requete.headers.get(ENTETE_COMPTE) === utilisateur;

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  if (!cloneBranche()) return refus(503, TC.erreurIndisponible);
  const s = await sessionDe(requete);
  const b = await pret();
  if (!s || !duCompte(requete, s.user.id)) return refus(401, TC.erreurGenerale);
  if (await cloneDe(b, s.user.id)) return repondre(200, { suite: "/clone" });
  const attente = await attenteDe(b, s.user.id);
  if (!attente) return refus(409, TC.erreurGenerale);

  return finirInscription(requete, s, b, { garantie: attente.garantie });
}

export async function DELETE(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = await sessionDe(requete);
  const b = await pret();
  if (!s) return repondre(204);
  if (!duCompte(requete, s.user.id)) return refus(401, TC.erreurGenerale);
  // Seulement un compte pas fini : jamais un clone, jamais un compte d'entreprise.
  if ((await cloneDe(b, s.user.id)) || !(await attenteDe(b, s.user.id))) return refus(409, TC.erreurGenerale);
  // Tout le compte d'abord : sous l'option B, le registre d'effacements, puis la recopie confirmée (lib/clone.ts), sinon 503,
  // la session gardée pour un nouvel essai. Puis la session : ses cookies repartent avec la réponse (comme api/clone/effacer).
  try {
    await effacerCompteEnAttente(b, s.user.id);
  } catch (e) {
    if (!refusDeLOptionB(e)) throw e;
    console.error("compte pas fini, effacement :", e instanceof Error ? e.name : "panne");
    return refus(503, TC.erreurGenerale);
  }
  const sortie = await auth().api.signOut({ headers: requete.headers, asResponse: true }).catch(() => null);
  const r = repondre(204);
  for (const cookie of sortie?.headers.getSetCookie() ?? []) r.headers.append("set-cookie", cookie);
  return r;
}
