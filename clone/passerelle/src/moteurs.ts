// Le moteur extérieur de chaque titulaire : le fournisseur qui répond et le niveau de réflexion de chaque palier.
//
// Réglé par MEGGA seul, dans l'environnement de la passerelle : l'instance du titulaire n'en sait rien (commun/modele.ts).
//  - FOURNISSEUR : le fournisseur de tous les titulaires (« anthropic » par défaut, ou « google ») ;
//  - REFLEXION : la réflexion de chaque palier, « léger,standard,difficile », sur l'échelle commune bas, moyen, haut
//    (« moyen,moyen,moyen » par défaut) ;
//  - MOTEURS_TITULAIRES (secret, pour que les identifiants des titulaires ne soient pas dans le dépôt) : les exceptions,
//    en JSON, par identifiant opaque : { "t_…": { "fournisseur": "google", "reflexion": "bas,moyen,haut" } }. Un champ
//    absent reprend la valeur de tous.
// Une valeur illisible reprend la valeur par défaut, jamais une autre : la passerelle échoue vers Claude en moyen.

import type { Palier } from "../../commun/modele";

export type FournisseurExterieur = "anthropic" | "google";
export type Reflexion = "bas" | "moyen" | "haut";

export interface Moteur {
  fournisseur: FournisseurExterieur;
  reflexion: Record<Palier, Reflexion>;
}

export interface EnvMoteurs {
  FOURNISSEUR?: string;
  REFLEXION?: string;
  MOTEURS_TITULAIRES?: string;
}

const FOURNISSEURS: FournisseurExterieur[] = ["anthropic", "google"];
const NIVEAUX: Reflexion[] = ["bas", "moyen", "haut"];
const MOYEN: Record<Palier, Reflexion> = { leger: "moyen", standard: "moyen", difficile: "moyen" };

const fournisseur = (v: unknown, d: FournisseurExterieur): FournisseurExterieur =>
  typeof v === "string" && (FOURNISSEURS as string[]).includes(v.trim()) ? (v.trim() as FournisseurExterieur) : d;

/** « bas,moyen,haut » : léger, standard, difficile ; une seule valeur vaut pour les trois paliers. */
export function lireReflexion(v: unknown, d: Record<Palier, Reflexion> = MOYEN): Record<Palier, Reflexion> {
  if (typeof v !== "string" || !v.trim()) return d;
  const l = v.split(",").map((x) => x.trim());
  const n = l.length === 1 ? [l[0], l[0], l[0]] : l;
  if (n.length !== 3 || n.some((x) => !(NIVEAUX as string[]).includes(x))) return d;
  return { leger: n[0] as Reflexion, standard: n[1] as Reflexion, difficile: n[2] as Reflexion };
}

// La table des exceptions, lue une fois par valeur du secret (il ne change qu'avec une nouvelle version du Worker).
let lu: { brut: string; table: Record<string, unknown> } | null = null;

function exceptions(brut: string | undefined): Record<string, unknown> {
  if (!brut?.trim()) return {};
  if (lu?.brut === brut) return lu.table;
  let table: Record<string, unknown> = {};
  try {
    const t = JSON.parse(brut) as unknown;
    if (t && typeof t === "object" && !Array.isArray(t)) table = t as Record<string, unknown>;
    else throw new Error();
  } catch {
    console.log(JSON.stringify({ passerelle: "moteurs-illisibles" }));
  }
  lu = { brut, table };
  return table;
}

/** Le moteur d'un titulaire : ses exceptions, sinon celui de tous. */
export function moteurDe(env: EnvMoteurs, titulaire: string): Moteur {
  const tous: Moteur = { fournisseur: fournisseur(env.FOURNISSEUR, "anthropic"), reflexion: lireReflexion(env.REFLEXION) };
  const x = Object.hasOwn(exceptions(env.MOTEURS_TITULAIRES), titulaire) ? exceptions(env.MOTEURS_TITULAIRES)[titulaire] : undefined;
  if (!x || typeof x !== "object") return tous;
  const e = x as { fournisseur?: unknown; reflexion?: unknown };
  return { fournisseur: fournisseur(e.fournisseur, tous.fournisseur), reflexion: lireReflexion(e.reflexion, tous.reflexion) };
}
