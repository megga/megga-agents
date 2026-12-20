// Le Portrait de l'onboarding K (écran 7, lot O5b) : POST et GET /accueil/portrait, POST /accueil/portrait/corriger. Le
// calcul vit dans l'instance (src/titulaire/portrait/calcul.ts) ; la porte relit les entrées, ferme la route d'un clone coupé,
// et réserve le livrable dans l'annuaire avant de le demander à l'instance (src/porte/quota-portrait.ts) : 6 par adresse sur
// 24 heures glissantes, 2 par compte à vie, compté par l'empreinte de l'e-mail (gardée après l'effacement, comme les essais).
//
// L'adresse est celle du visiteur, relayée signée par la console (relayee, src/porte/dictee.ts), réduite puis hachée : jamais
// en clair, ni dans l'annuaire, ni dans l'instance, ni dans un journal. Sans elle hors essai, le Portrait se fait sans livrable.
// Les journaux ne portent que des codes et des nombres : jamais le métier, jamais l'adresse ni son empreinte.
//
// Deux appels à l'instance quand un livrable est en jeu : le premier dit s'il en faut un (sans rien écrire), la porte réserve,
// le second lance le calcul avec la réservation. L'instance rend elle-même une réservation qui n'a rien coûté, ou qu'elle n'a
// plus l'usage de (un métier changé entre les deux appels).

import type { Env } from "../env";
import { contientSecret } from "../titulaire/secrets";
import { ID_OUTIL, LIMITES, SECRET } from "../titulaire/onboarding";
import type { DemandePortrait, Jeton, ReponsePortrait } from "../titulaire/portrait/calcul";
import { adresseClient } from "./debit";
import { relayee } from "./dictee";
import { empreinteAdressePortrait, rendreLivrable, reserverLivrable } from "./quota-portrait";

/** La correction du livrable par le client, en caractères au plus. */
export const CORRECTION_MAX = 500;

export type Refus = { erreur: string; champ: string };
const longueur = (t: string) => [...t].length;

/** Le métier et les outils de POST /accueil/portrait, relus comme les réponses de l'onboarding (onboarding.ts). */
export function lireCalcul(c: Record<string, unknown>): { genre: "calcul"; travail: string; outils: string[] } | Refus {
  let travail = "";
  if (c.travail !== undefined && c.travail !== null) {
    if (typeof c.travail !== "string") return { erreur: "travail invalide", champ: "travail" };
    travail = c.travail.trim();
    if (longueur(travail) > LIMITES.travail) return { erreur: "travail trop long", champ: "travail" };
    if (contientSecret(travail)) return { erreur: SECRET, champ: "travail" };
  }
  const o = c.outils ?? [];
  if (!Array.isArray(o) || o.length > LIMITES.outils || !o.every((x) => typeof x === "string" && ID_OUTIL.test(x)) || new Set(o).size !== o.length)
    return { erreur: "outils invalide", champ: "outils" };
  return { genre: "calcul", travail, outils: o as string[] };
}

/** La correction de POST /accueil/portrait/corriger : un texte de 500 caractères au plus, sans secret. */
export function lireCorrection(c: Record<string, unknown>): { genre: "corriger"; correction: string } | Refus {
  if (typeof c.correction !== "string") return { erreur: "correction invalide", champ: "correction" };
  const correction = c.correction.trim();
  if (!correction) return { erreur: "correction invalide", champ: "correction" };
  if (longueur(correction) > CORRECTION_MAX) return { erreur: "correction trop longue", champ: "correction" };
  if (contientSecret(correction)) return { erreur: SECRET, champ: "correction" };
  return { genre: "corriger", correction };
}

/** Ce que l'instance expose au Portrait (src/titulaire/instance.ts). */
export interface InstancePortrait {
  portraitAccueil(d: DemandePortrait, jeton?: Jeton): Promise<ReponsePortrait>;
  vuePortraitAccueil(): Promise<ReponsePortrait>;
}

/** Une réponse de la porte : le statut et le corps. */
export type Sortie = { statut: number; corps: object };

/**
 * Un POST du Portrait (le calcul, ou la correction du livrable), pour le titulaire `ligne` : la coupure d'abord (aucun appel au
 * modèle), puis l'instance, puis, si elle demande un livrable, la réservation dans l'annuaire, et l'instance de nouveau.
 */
export async function demander(
  env: Env,
  r: Request,
  ligne: { id: string; empreinte_courriel: string; coupe: number },
  moi: InstancePortrait,
  d: DemandePortrait,
  maintenant = Date.now(),
): Promise<Sortie> {
  if (ligne.coupe === 1 || env.COUPURE_GENERALE === "1") return { statut: 403, corps: { erreur: "portrait coupé", code: "coupe" } };
  const premier = await moi.portraitAccueil(d);
  if (premier.statut !== "besoin") return sortie(premier);

  // Un livrable est en jeu : l'adresse signée par la console, ou, en essai, l'adresse vue (une adresse fixe à défaut).
  const vue = (await relayee(env, r, maintenant)) ?? (env.MODE === "essai" ? (adresseClient(r) ?? "essai") : null);
  let jeton: Jeton;
  if (!vue) {
    console.log(JSON.stringify({ porte: "portrait-sans-adresse", genre: d.genre }));
    // La correction n'est qu'un livrable : sans adresse, rien à faire. Le calcul se fait sans livrable.
    if (d.genre === "corriger") return { statut: 400, corps: { erreur: "requête refusée", code: "sans_adresse" } };
    jeton = { absent: true };
  } else {
    const x = await reserverLivrable(env, { adresse: await empreinteAdressePortrait(env, vue), compte: ligne.empreinte_courriel, maintenant });
    jeton = "id" in x ? { id: x.id } : { refuse: x.refuse };
    if ("refuse" in x) console.log(JSON.stringify({ porte: "portrait-plafond", par: x.refuse }));
  }
  try {
    return sortie(await moi.portraitAccueil(d, jeton));
  } catch (e) {
    // L'instance n'a pas pu prendre la réservation : elle est rendue, et la panne suit son chemin ordinaire.
    if ("id" in jeton) await rendreLivrable(env, jeton.id).catch(() => undefined);
    throw e;
  }
}

/** La réponse de l'instance, telle que la porte la rend : les données seulement, jamais un texte d'interface. */
export function sortie(x: ReponsePortrait): Sortie {
  switch (x.statut) {
    case "vide":
      return { statut: 200, corps: { vide: true } };
    case "garde":
      return { statut: 200, corps: x.vue };
    case "lance":
      return { statut: 202, corps: x.vue };
    case "aucun":
      return { statut: 404, corps: { erreur: "aucun portrait", code: "aucun" } };
    case "refus":
      return { statut: x.http, corps: { erreur: x.erreur, code: x.code } };
    case "besoin":
      // Jamais rendu : la porte réserve d'abord (demander).
      return { statut: 500, corps: { erreur: "erreur interne" } };
  }
}
