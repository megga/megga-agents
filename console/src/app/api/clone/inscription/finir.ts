import { noterAccords } from "@/lib/accords";
import { auth, type sessionDe } from "@/lib/auth";
import { effacerALaPorte, inscriptionFermee, lier, naitre, RefusPorte } from "@/lib/clone";
import { rendreCode, verifierCode } from "@/lib/clone-code";
import type { Base } from "@/lib/donnees/base";
import { codeValable, normaliserCode } from "@/lib/parrainage";
import { estPays } from "@/lib/pays-clone";
import { TC } from "@/lib/textes-clone";

// La fin de l'inscription d'un clone pour un compte qui existe déjà : né de Google, Microsoft ou Apple (« Presque fini »,
// fournisseur/route.ts), ou compte d'une entreprise qui ouvre son clone (compte/route.ts, docs/clones-et-agents.md, règle 7).
// Chaque route décide d'abord QUI peut finir ; ici, ce qui est demandé à tous : le prénom, le pays, les deux accords (les
// conditions acceptées, la politique lue ; lot 1 de l'audit), le code reçu à l'adresse quand rien d'autre ne la garantit, puis
// la naissance à la porte et le lien, comme l'inscription par e-mail (api/clone/inscription).

const repondre = (statut: number, corps: unknown) => Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

/** La session de la requête, telle que sessionDe la rend. */
export type SessionLue = NonNullable<Awaited<ReturnType<typeof sessionDe>>>;

/**
 * Ce qui prouve l'adresse du compte. `garantie` : un fournisseur la garantit déjà, aucun code. Sinon le code reçu à l'adresse
 * d'abord, sans lequel rien ne naît : celui de l'inscription (sa clé est l'adresse seule), ou un code lié au compte (`cle`,
 * lib/clone-code.ts, cleDeCode), que personne d'autre ne peut ni demander ni user.
 */
export type PreuveAdresse = { garantie: true } | { garantie: false; cle?: string };

/**
 * La session naît prouvée, comme après le code de l'inscription. `dejaInscrit` : la phrase du refus quand la porte dit que
 * l'adresse a déjà un titulaire qui ne se rouvre pas (409).
 */
export async function finirInscription(requete: Request, s: SessionLue, b: Base, preuve: PreuveAdresse, dejaInscrit: string = TC.erreurDejaInscrit): Promise<Response> {
  const garantie = preuve.garantie;
  const c = (await requete.json().catch(() => null)) as Record<string, unknown> | null;
  if (!c || typeof c !== "object") return refus(400, TC.erreurChamps);
  const prenom = typeof c.prenom === "string" ? c.prenom.trim() : "";
  const code = typeof c.code === "string" ? c.code : "";
  // Le code de parrainage (docs/parrainage.md), facultatif, comme par e-mail : mal formé, il ne part pas à la porte et l'écran
  // suivant dit qu'il a été ignoré ; il n'empêche jamais l'inscription.
  const parrainDonne = typeof c.parrain === "string" && c.parrain.trim() !== "";
  const parrain = normaliserCode(c.parrain);
  if (!/^[\p{L}][\p{L}' -]{0,39}$/u.test(prenom) || !estPays(c.pays)) return refus(400, TC.erreurChamps);
  if (c.accordConditions !== true || c.accordConfidentialite !== true) return refus(400, TC.erreurChamps);
  const courriel = s.user.email.toLowerCase();

  // Sans adresse garantie, le code reçu à l'adresse d'abord : sans lui, rien ne naît.
  const consomme = preuve.garantie ? null : await verifierCode(b, preuve.cle ?? courriel, code);
  if (!garantie && !consomme) return refus(400, TC.erreurCode);

  let lien;
  try {
    // accordUe : pour un résident suisse, ses données dans l'UE, ce que les conditions acceptées et la politique (§ 7) disent.
    lien = await naitre({ courriel, prenom, pays: c.pays, accordUe: true, ...(codeValable(parrain) ? { parrain } : {}) });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    console.error("naissance du clone :", statut, e instanceof RefusPorte ? e.message : "");
    if (statut === 409) return refus(409, dejaInscrit);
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
      await noterAccords(tx, s.user.id, ["conditions", "confidentialite"]);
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
