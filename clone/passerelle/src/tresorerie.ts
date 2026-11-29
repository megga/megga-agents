// La trésorerie de la passerelle (docs/clone-agent/13, « La trésorerie ») : le coût de chaque appel, et un plafond de
// dépense par fournisseur et par jour. Au-delà, la passerelle échoue fermée : Claude plafonné, la tâche passe aux
// modèles maison ; les modèles maison plafonnés, rien ne part.
//
// Chaque appel réserve d'abord son coût le plus haut possible, dans le Durable Object du fournisseur (qui ne traite
// qu'une requête à la fois) : des appels simultanés ne peuvent pas dépasser le plafond ensemble. Après l'appel, la
// réservation est remplacée par le coût réel.
//
// Les prix sont des réglages (dollars par million de jetons : entrée, sortie, lecture du cache), recalés sur les
// factures ; l'écriture du cache compte 1,25 fois l'entrée. Le coût se compte en millionièmes de dollar, en entiers.
// Une seule trésorerie par déploiement de la passerelle : si la passerelle est un jour déployée par zone, le plafond
// devient un plafond par zone.
//
// Le plafond grandit avec la clientèle (docs/clone-agent/22) : la porte pose chaque heure la recette du jour des payants
// (posee). Le plafond d'un fournisseur est alors le plus grand de son plafond fixe (le plancher) et de sa part de la recette
// (PART_RECETTE_*). Une recette pas reposée depuis deux jours ne compte plus : le plafond retombe au plancher. La part des
// gratuits reste calculée sur le plancher : elle ne grandit pas avec les payants.

import { DurableObject } from "cloudflare:workers";

export type Fournisseur = "anthropic" | "maison";

export interface EnvTresorerie {
  TRESORERIE: DurableObjectNamespace<Tresorerie>;
  /** Prix « entrée,sortie,cache » en dollars par million de jetons, par palier de modèle. */
  PRIX_LEGER: string;
  /** Le modèle léger au-delà de 100 000 jetons lus par requête (exterieur.ts, SEUIL_LONG). */
  PRIX_LEGER_LONG: string;
  PRIX_STANDARD: string;
  PRIX_DIFFICILE: string;
  PRIX_MAISON_PETIT: string;
  PRIX_MAISON_GRAND: string;
  /** Plafonds du jour, en dollars, par fournisseur. */
  PLAFOND_JOUR_ANTHROPIC: string;
  PLAFOND_JOUR_MAISON: string;
  /** La part du plafond de chaque fournisseur que les titulaires gratuits peuvent prendre à eux tous (0,3 par défaut). */
  PART_GRATUIT?: string;
  /** La part de la recette du jour des payants que chaque fournisseur peut prendre (0 par défaut : le plafond reste fixe). */
  PART_RECETTE_ANTHROPIC?: string;
  PART_RECETTE_MAISON?: string;
}

export interface Usage {
  entree: number;
  sortie: number;
  /** Jetons lus dans le cache. */
  cache: number;
  /** Jetons écrits dans le cache. */
  creation?: number;
}

export type Prix = [number, number, number];

/** « 2,10,0.1 » : entrée, sortie, cache. Un prix illisible compte au plus cher, jamais à zéro. */
export function lirePrix(brut: string | undefined): Prix {
  const p = (brut ?? "").split(",").map((x) => Number(x.trim()));
  if (p.length !== 3 || p.some((x) => !Number.isFinite(x) || x < 0)) return [100, 100, 100];
  return p as Prix;
}

/** Le coût d'un appel, en millionièmes de dollar : jetons fois dollars par million, soit des millionièmes. */
export function cout(prix: Prix, u: Usage): number {
  return Math.ceil(u.entree * prix[0] + u.sortie * prix[1] + u.cache * prix[2] + (u.creation ?? 0) * prix[0] * 1.25);
}

/**
 * Le coût le plus haut qu'un appel puisse avoir : toute la requête en entrée (un jeton pour deux caractères, écrite
 * au prix de l'écriture du cache), et `sortieMax` jetons en sortie.
 */
export function coutMaximal(prix: Prix, caracteres: number, sortieMax: number): number {
  return cout(prix, { entree: 0, sortie: sortieMax, cache: 0, creation: Math.ceil(caracteres / 2) });
}

/** Une réservation oubliée (un appel interrompu sans règlement) expire au bout de vingt minutes, plus que le pire appel. */
const EXPIRATION_MS = 20 * 60_000;
/** Une recette pas reposée par la porte depuis ce temps ne compte plus (la porte la pose chaque heure). */
const RECETTE_VALIDE_MS = 48 * 3600_000;

const jour = () => new Date().toISOString().slice(0, 10);

interface Compte {
  jour: string;
  depense: number;
  reservations: { id: string; montant: number; le: number }[];
}

const reserve = (c: Compte) => c.reservations.reduce((s, r) => s + r.montant, 0);

/** Une instance par fournisseur : la dépense et les réservations du jour, comptées en série. */
export class Tresorerie extends DurableObject {
  private async compte(): Promise<Compte> {
    const c = await this.ctx.storage.get<Compte>("compte");
    if (!c || c.jour !== jour() || !Array.isArray(c.reservations)) return { jour: jour(), depense: c?.jour === jour() ? (c.depense ?? 0) : 0, reservations: [] };
    const vivantes = c.reservations.filter((r) => Date.now() - r.le < EXPIRATION_MS);
    return { ...c, reservations: vivantes };
  }

  /** La recette du jour des payants, en millionièmes de dollar, posée par la porte ; 0 si elle est trop ancienne. */
  private async recette(): Promise<number> {
    const r = await this.ctx.storage.get<{ micro: number; le: number }>("recette");
    return r && Date.now() - r.le < RECETTE_VALIDE_MS && Number.isFinite(r.micro) && r.micro > 0 ? r.micro : 0;
  }

  async poserRecette(micro: number): Promise<void> {
    await this.ctx.storage.put("recette", { micro: Number.isFinite(micro) && micro > 0 ? Math.floor(micro) : 0, le: Date.now() });
  }

  /** Le plafond en vigueur : le plancher, ou la part de la recette quand elle est plus haute. */
  private async plafondEnVigueur(plancher: number, partRecette: number): Promise<number> {
    return partRecette > 0 ? Math.max(plancher, Math.floor(partRecette * (await this.recette()))) : plancher;
  }

  /**
   * Réserver `estimation` si la dépense, les réservations et elle restent sous le plafond (le plancher, ou la part de la
   * recette) : l'identifiant de la réservation, ou null.
   */
  async reserver(estimation: number, plafond: number, partRecette = 0): Promise<string | null> {
    const c = await this.compte();
    if (c.depense + reserve(c) + estimation > (await this.plafondEnVigueur(plafond, partRecette))) return null;
    const id = crypto.randomUUID();
    await this.ctx.storage.put("compte", { ...c, reservations: [...c.reservations, { id, montant: estimation, le: Date.now() }] });
    return id;
  }

  /** Remplacer une réservation (par son identifiant ; null s'il n'y en a pas eu) par le coût réel de l'appel. */
  async regler(id: string | null, reel: number): Promise<number> {
    const c = await this.compte();
    const i = id ? c.reservations.findIndex((r) => r.id === id) : -1;
    const reservations = i >= 0 ? [...c.reservations.slice(0, i), ...c.reservations.slice(i + 1)] : c.reservations;
    const n = { ...c, reservations, depense: c.depense + Math.max(0, Math.round(reel)) };
    await this.ctx.storage.put("compte", n);
    return n.depense;
  }

  async etat(plancher = 0, partRecette = 0): Promise<{ depense: number; reserve: number; recette: number; plafond: number }> {
    const c = await this.compte();
    return { depense: c.depense, reserve: reserve(c), recette: await this.recette(), plafond: await this.plafondEnVigueur(plancher, partRecette) };
  }
}

export const plafondMicro = (dollars: string | undefined): number => {
  const n = Number(dollars);
  // Un plafond illisible ferme le robinet : mieux vaut une tâche qui attend qu'une dépense sans borne.
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1_000_000) : 0;
};

/** La caisse du fournisseur (toute la dépense), ou celle de la part des gratuits (« anthropic:gratuit »). */
export const tresorerie = (env: EnvTresorerie, nom: string) => env.TRESORERIE.get(env.TRESORERIE.idFromName(nom));

/**
 * Une réservation : dans la caisse du fournisseur, et, pour un titulaire gratuit, aussi dans la part des gratuits. Des
 * comptes gratuits sans fin n'épuisent ainsi jamais plus que leur part : le reste du plafond attend les payants.
 */
export type Reservation = { principal: string; gratuit?: string } | null;

const partGratuit = (env: EnvTresorerie) => {
  const p = Number(env.PART_GRATUIT ?? "0.3");
  return Number.isFinite(p) && p >= 0 && p <= 1 ? p : 0;
};

/** La part de la recette qu'un fournisseur peut prendre : illisible ou hors de 0 à 1, aucune (le plafond reste fixe). */
export const partRecette = (env: EnvTresorerie, f: Fournisseur) => {
  const p = Number((f === "anthropic" ? env.PART_RECETTE_ANTHROPIC : env.PART_RECETTE_MAISON) ?? "0");
  return Number.isFinite(p) && p >= 0 && p <= 1 ? p : 0;
};

/** Le plancher d'un fournisseur : son plafond fixe du jour, en millionièmes de dollar. */
export const plancher = (env: EnvTresorerie, f: Fournisseur) => plafondMicro(f === "anthropic" ? env.PLAFOND_JOUR_ANTHROPIC : env.PLAFOND_JOUR_MAISON);

/** Réserver sans jamais lever : une trésorerie injoignable vaut un plafond atteint. */
export async function reserverSur(env: EnvTresorerie, f: Fournisseur, estimation: number, gratuit = false): Promise<Reservation> {
  const plafond = plancher(env, f);
  let part: string | null = null;
  try {
    if (gratuit) {
      part = await tresorerie(env, `${f}:gratuit`).reserver(estimation, Math.floor(plafond * partGratuit(env)));
      if (!part) return null;
    }
    const principal = await tresorerie(env, f).reserver(estimation, plafond, partRecette(env, f));
    if (principal) return { principal, ...(part ? { gratuit: part } : {}) };
  } catch {
    console.log(JSON.stringify({ passerelle: "tresorerie-injoignable", fournisseur: f, temps: "lecture" }));
  }
  if (part) await reglerUne(env, `${f}:gratuit`, part, 0);
  return null;
}

/** Régler après un appel déjà fait : une panne est consignée et réessayée une fois, la réponse n'est jamais perdue. */
export async function reglerSur(env: EnvTresorerie, f: Fournisseur, reservation: Reservation, reel: number, gratuit = false): Promise<void> {
  await reglerUne(env, f, reservation?.principal ?? null, reel);
  if (gratuit) await reglerUne(env, `${f}:gratuit`, reservation?.gratuit ?? null, reel);
}

async function reglerUne(env: EnvTresorerie, nom: string, reservation: string | null, reel: number): Promise<void> {
  for (let essai = 0; essai < 2; essai++) {
    try {
      await tresorerie(env, nom).regler(reservation, reel);
      return;
    } catch {
      console.log(JSON.stringify({ passerelle: "tresorerie-injoignable", fournisseur: nom, temps: "ecriture", essai }));
    }
  }
}
