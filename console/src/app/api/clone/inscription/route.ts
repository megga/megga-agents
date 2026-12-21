import { noterAccords } from "@/lib/accords";
import { origineAdmise } from "@/lib/admin/garde";
import { auth } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneBranche, effacerALaPorte, effacerCompte, ENTETE_CLONE, inscriptionFermee, inscriptionsDefaites, jetonInscriptionClone, lier, naitre, noterInscriptionDefaite, RefusPorte } from "@/lib/clone";
import { rendreCode, verifierCode } from "@/lib/clone-code";
import type { Base } from "@/lib/donnees/base";
import { refusDeLOptionB, RegistreInjoignable } from "@/lib/donnees/recopie";
import { codeValable, normaliserCode } from "@/lib/parrainage";
import { estPays } from "@/lib/pays-clone";
import { TC } from "@/lib/textes-clone";
import { CORPS_ANONYME_MAX, lireJsonBorne } from "@/lib/corps";

// L'inscription d'un clone (lot C1.4b), sur l'espace client. Dans cet ordre : le code reçu par courriel (le courriel est bien
// à la personne), la naissance à la porte (rejouable : un même courriel retrouve le même titulaire), puis le compte (Better
// Auth, mot de passe) et le lien. Si le compte ou le lien échouent, ce qui vient d'être créé est défait : le titulaire est
// effacé à la porte s'il vient de naître ici, le compte est supprimé s'il n'a pas pu être lié. La double authentification est
// proposée ensuite (/clone/securite/premiere), sans être obligatoire.

const refus = (statut: number, erreur: string) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

/**
 * Le compte d'une inscription défaite, effacé par la suppression partagée (lib/clone.ts, effacerCompte) : sous l'option B, le
 * registre d'effacements d'abord (docs/base-cloudflare/phase-6-lot-4.md, section 7, point 6, décidé par Julien le
 * 01.12.2026), pour qu'une restauration ne ramène jamais un compte sans clone. Un refus de l'option B s'arrête là : le
 * registre a refusé, et rien n'est effacé hors de lui (le compte reste, sans clone) ; ou le compte est effacé et inscrit,
 * sans être confirmé. Le compte que le registre a refusé d'effacer est noté (clone_inscription_defaite) : la prochaine
 * inscription à cette adresse le reprend, sans quoi l'adresse resterait prise (relecture de la PR 329). Une autre panne (la
 * base) : au moins Better Auth, comme avant ; sous l'option B, le registre a déjà inscrit le compte, et son rejeu effacera
 * le reste. Le journal dit la raison, jamais l'identifiant.
 */
async function effacerLeCompteDefait(b: Base, utilisateur: string): Promise<void> {
  try {
    await effacerCompte(b, utilisateur);
  } catch (e) {
    console.error("inscription défaite, effacement du compte :", e instanceof Error ? e.constructor.name : "panne");
    if (e instanceof RegistreInjoignable) await noterInscriptionDefaite(b, utilisateur).catch(() => console.error("inscription défaite : compte à noter"));
    if (refusDeLOptionB(e)) return;
    await (await auth().$context).internalAdapter.deleteUser(utilisateur).catch(() => console.error("inscription défaite : compte à supprimer"));
  }
}

export async function POST(requete: Request): Promise<Response> {
  if (!cloneBranche()) return refus(503, TC.erreurIndisponible);
  // Seulement depuis la console, comme toute écriture du clone.
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const lu = await lireJsonBorne(requete, CORPS_ANONYME_MAX);
  if (lu.tropGrand) return refus(413, TC.erreurChamps);
  const c = lu.corps as Record<string, unknown> | null;
  if (!c || typeof c !== "object") return refus(400, TC.erreurChamps);
  const prenom = typeof c.prenom === "string" ? c.prenom.trim() : "";
  const courriel = typeof c.courriel === "string" ? c.courriel.trim().toLowerCase() : "";
  const motDePasse = typeof c.motDePasse === "string" ? c.motDePasse : "";
  const code = typeof c.code === "string" ? c.code : "";
  // Le code de parrainage (docs/parrainage.md), facultatif : mal formé, il ne part pas à la porte et l'écran suivant dit
  // qu'il a été ignoré ; il n'empêche jamais l'inscription.
  const parrainDonne = typeof c.parrain === "string" && c.parrain.trim() !== "";
  const parrain = normaliserCode(c.parrain);
  if (!/^[\p{L}][\p{L}' -]{0,39}$/u.test(prenom) || !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(courriel) || !estPays(c.pays)) return refus(400, TC.erreurChamps);
  if (motDePasse.length < 8 || motDePasse.length > 128) return refus(400, TC.erreurMotDePasseCourt);
  // Les deux cases de « Presque fini » (lot 1 de l'audit) : les conditions acceptées, la politique lue. L'écran ne les laisse
  // pas passer vides ; sans elles, rien ne naît.
  if (c.accordConditions !== true || c.accordConfidentialite !== true) return refus(400, TC.erreurChamps);

  const b = await pret();
  // Le code d'abord : sans lui, rien ne dit si ce courriel a déjà un compte.
  const consomme = await verifierCode(b, courriel, code);
  if (!consomme) return refus(400, TC.erreurCode);
  const existant = await b.un<{ id: string }>('SELECT id FROM "user" WHERE lower(email) = ?', courriel);
  if (existant) {
    // Le compte d'une inscription défaite que le registre avait refusé d'effacer (effacerLeCompteDefait) : l'adresse vient
    // d'être prouvée par son code, il est effacé maintenant, le registre d'abord, et l'inscription reprend. Tout autre compte
    // garde son adresse.
    if (!(await inscriptionsDefaites(b, existant.id)).length) return refus(409, TC.erreurDejaInscrit);
    try {
      await effacerCompte(b, existant.id);
    } catch (e) {
      // Effacé et inscrit au registre mais pas confirmé : l'inscription reprend. Le registre refuse encore : le code vaut encore.
      if (!refusDeLOptionB(e)) throw e;
      if (e instanceof RegistreInjoignable) {
        await rendreCode(b, consomme);
        return refus(503, TC.erreurGenerale);
      }
    }
  }

  let lien;
  try {
    // accordUe : pour un résident suisse, ses données dans l'UE, ce que les conditions acceptées et la politique (§ 7) disent.
    lien = await naitre({ courriel, prenom, pays: c.pays, accordUe: true, ...(codeValable(parrain) ? { parrain } : {}) });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    console.error("naissance du clone :", statut, e instanceof RefusPorte ? e.message : "");
    if (statut === 409) return refus(409, TC.erreurDejaInscrit);
    // Un pays fermé ou les places gratuites du mois prises : un refus, jamais une liste d'attente (Julien, 01.12.2026) ; le
    // code n'est pas rendu, un nouvel essai serait refusé de même.
    if (inscriptionFermee(e)) return refus(403, TC.inscriptionFermee);
    await rendreCode(b, consomme); // la porte n'a pas répondu : le même code vaut encore
    return refus(statut === 429 ? 429 : 503, TC.erreurGenerale);
  }

  // Défaire ce qui vient d'être créé : jamais un titulaire qui existait déjà (une autre inscription au même courriel l'a eu).
  const defaire = async () => {
    if (!lien.deja) await effacerALaPorte(lien.titulaire).catch(() => console.error("titulaire à effacer :", lien.titulaire));
  };
  const entetes = new Headers({ [ENTETE_CLONE]: jetonInscriptionClone() ?? "" });
  for (const k of ["x-forwarded-for", "user-agent", "origin"]) {
    const v = requete.headers.get(k);
    if (v) entetes.set(k, v);
  }
  const r = await auth().api.signUpEmail({ body: { name: prenom, email: courriel, password: motDePasse }, headers: entetes, asResponse: true });
  const compte = (await r.clone().json().catch(() => null)) as { token?: string | null; user?: { id?: string } } | null;
  if (!r.ok || !compte?.user?.id) {
    await defaire();
    return refus(r.status === 422 ? 409 : 400, r.status === 422 ? TC.erreurDejaInscrit : TC.erreurGenerale);
  }
  const utilisateur = compte.user.id;
  const clone = lien;
  try {
    // Le lien et les accords, ensemble ou pas du tout (lib/accords.ts : le texte, sa version, l'heure).
    await b.transaction(async (tx) => {
      await lier(tx, utilisateur, clone);
      await noterAccords(tx, utilisateur, ["conditions", "confidentialite"]);
    });
  } catch {
    // Tout ce que le compte a déjà laissé, le registre d'effacements d'abord (effacerLeCompteDefait).
    await effacerLeCompteDefait(b, utilisateur);
    await defaire();
    return refus(500, TC.erreurGenerale);
  }
  // Le code du courriel vient d'être vérifié : la session naît prouvée (lib/preuve.ts), et la première clé d'accès ou la double
  // authentification se posent sans rien redonner, dans les 10 minutes.
  if (compte.token) await (await auth().$context).internalAdapter.updateSession(compte.token, { preuveLe: new Date() }).catch(() => undefined);
  // La session de Better Auth (ses cookies) suit la réponse ; la page enchaîne sur la première protection du compte, qui dit
  // en un mot un code de parrainage ignoré (mal formé, ou ignoré par la porte).
  const ignore = parrainDonne && (!codeValable(parrain) || lien.parrainage === "ignore");
  const suite = ignore ? "/clone/securite/premiere?parrainage=ignore" : "/clone/securite/premiere";
  const sortie = Response.json({ suite }, { status: 201, headers: { "cache-control": "no-store" } });
  for (const cookie of r.headers.getSetCookie()) sortie.headers.append("set-cookie", cookie);
  return sortie;
}
