import { noterAccords } from "@/lib/accords";
import { origineAdmise } from "@/lib/admin/garde";
import { auth, effacerCompteEnAttente, sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { adresseDuClient, cloneBranche, cloneDe, effacerALaPorte, inscriptionFermee, lier, naitre, RefusPorte } from "@/lib/clone";
import { refusDeLOptionB } from "@/lib/donnees/recopie";
import { rendreCode, verifierCode } from "@/lib/clone-code";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { jsonBorne } from "@/lib/corps-borne";
import { attenteDe } from "@/lib/fournisseurs";
import { codeValable, normaliserCode } from "@/lib/parrainage";
import { estPays } from "@/lib/pays-clone";
import { TC } from "@/lib/textes-clone";

// « Presque fini » : la fin de l'inscription d'un clone né de Google, Microsoft ou Apple (décisions de Julien du 29.11.2026).
// Le compte existe déjà (Better Auth, au retour du fournisseur) mais n'a donné aucun accord : le prénom, le pays et les deux
// accords (18 ans ou plus et les conditions acceptées, la politique lue ; lot 1 de l'audit), puis la naissance à la porte et le
// lien, comme l'inscription par e-mail (api/clone/inscription). Quand le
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

  const c = (await jsonBorne(requete)) as Record<string, unknown> | null;
  if (!c || typeof c !== "object") return refus(400, TC.erreurChamps);
  const prenom = typeof c.prenom === "string" ? c.prenom.trim() : "";
  const code = typeof c.code === "string" ? c.code : "";
  // Le code de parrainage (docs/parrainage.md), facultatif, comme par e-mail : mal formé, il ne part pas à la porte et l'écran
  // suivant dit qu'il a été ignoré ; il n'empêche jamais l'inscription.
  const parrainDonne = typeof c.parrain === "string" && c.parrain.trim() !== "";
  const parrain = normaliserCode(c.parrain);
  if (!/^[\p{L}][\p{L}' -]{0,39}$/u.test(prenom) || !estPays(c.pays)) return refus(400, TC.erreurChamps);
  if (c.majeur !== true || c.accordConditions !== true || c.accordConfidentialite !== true) return refus(400, TC.erreurChamps);
  const courriel = s.user.email.toLowerCase();

  // Sans adresse garantie, le code reçu à l'adresse d'abord : sans lui, rien ne naît.
  const consomme = attente.garantie ? null : await verifierCode(b, courriel, code);
  if (!attente.garantie && !consomme) return refus(400, TC.erreurCode);

  let lien;
  try {
    // accordUe : pour un résident suisse, ses données dans l'UE, ce que les conditions acceptées et la politique (§ 7) disent.
    lien = await naitre({ courriel, prenom, pays: c.pays, accordUe: true, adresse: adresseDuClient(requete.headers), ...(codeValable(parrain) ? { parrain } : {}) });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    console.error("naissance du clone :", statut, e instanceof RefusPorte ? e.message : "");
    if (statut === 409) return refus(409, TC.erreurDejaInscrit);
    // Un pays fermé ou les places gratuites du mois prises : un refus, jamais une liste d'attente (Julien, 01.12.2026) ; le
    // code n'est pas rendu, comme par e-mail.
    if (inscriptionFermee(e)) return refus(403, TC.inscriptionFermee);
    if (consomme) await rendreCode(b, consomme); // la porte n'a pas répondu : le même code vaut encore
    return refus(statut === 429 ? 429 : 503, TC.erreurGenerale);
  }
  const clone = lien;
  try {
    // Le lien et les accords, ensemble ou pas du tout (lib/accords.ts : le texte, sa version, l'heure).
    await b.transaction(async (tx) => {
      await lier(tx, s.user.id, clone);
      await noterAccords(tx, s.user.id, ["conditions", "confidentialite", "majeur"]);
    });
  } catch {
    // Jamais un titulaire qui existait déjà (une autre inscription au même courriel l'a eu).
    if (!lien.deja) await effacerALaPorte(lien.titulaire).catch(() => console.error("titulaire à effacer :", lien.titulaire));
    return refus(500, TC.erreurGenerale);
  }
  const ctx = await auth().$context;
  // Le prénom choisi, et l'adresse prouvée (par le fournisseur, ou le code) ; la session naît prouvée, comme après le code.
  await ctx.internalAdapter.updateUser(s.user.id, { name: prenom, emailVerified: true }).catch(() => console.error("prénom du compte non écrit"));
  await ctx.internalAdapter.updateSession(s.session.token, { preuveLe: new Date() }).catch(() => undefined);
  const ignore = parrainDonne && (!codeValable(parrain) || lien.parrainage === "ignore");
  return repondre(201, { suite: ignore ? "/clone/securite/premiere?parrainage=ignore" : "/clone/securite/premiere" });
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
