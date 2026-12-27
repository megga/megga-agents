// La trésorerie de la passerelle (docs/clone-agent/13, « La trésorerie ») : le coût de chaque appel, et un plafond de
// dépense par fournisseur et par jour. Au-delà, la passerelle échoue fermée : un fournisseur extérieur plafonné (Claude
// ou Google), la tâche passe aux modèles maison ; les modèles maison plafonnés, rien ne part.
//
// Chaque appel réserve d'abord son coût le plus haut possible, dans le Durable Object du fournisseur (qui ne traite
// qu'une requête à la fois) : des appels simultanés ne peuvent pas dépasser le plafond ensemble. Après l'appel, la
// réservation est remplacée par le coût réel.
//
// Les prix sont des réglages (dollars par million de jetons : entrée, sortie, lecture du cache), recalés sur les
// factures ; l'écriture du cache compte 1,25 fois l'entrée. Le coût se compte en millionièmes de dollar, en entiers.
// Une seule trésorerie par déploiement de la passerelle : si la passerelle est un jour déployée par zone, le plafond
// devient un plafond par zone.

import { DurableObject } from "cloudflare:workers";
import { avant } from "../../commun/delai";
import type { DepenseDuJour, RechargeGoogle, SoldeEstime } from "../../commun/modele";
import { estimer, lireHistorique, lireRecharges, noterJour, verifierRecharge } from "./soldes";

export type Fournisseur = "anthropic" | "google" | "maison";

export interface EnvTresorerie {
  TRESORERIE: DurableObjectNamespace<Tresorerie>;
  /** Prix « entrée,sortie,cache » en dollars par million de jetons, par palier de modèle. */
  PRIX_LEGER: string;
  /** Le modèle léger au-delà de 100 000 jetons lus par requête (exterieur.ts, SEUIL_LONG). */
  PRIX_LEGER_LONG: string;
  PRIX_STANDARD: string;
  PRIX_DIFFICILE: string;
  /** Les paliers chez Google (moteurs.ts) : pas de prix long. */
  PRIX_GOOGLE_LEGER: string;
  PRIX_GOOGLE_STANDARD: string;
  PRIX_GOOGLE_DIFFICILE: string;
  PRIX_MAISON_PETIT: string;
  PRIX_MAISON_GRAND: string;
  /** Plafonds du jour, en dollars, par fournisseur. */
  PLAFOND_JOUR_ANTHROPIC: string;
  PLAFOND_JOUR_GOOGLE: string;
  PLAFOND_JOUR_MAISON: string;
  /** La part du plafond de chaque fournisseur que les titulaires gratuits peuvent prendre à eux tous (0,3 par défaut). */
  PART_GRATUIT?: string;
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

  /** Réserver `estimation` si la dépense, les réservations et elle restent sous le plafond : l'identifiant de la réservation, ou null. */
  async reserver(estimation: number, plafond: number): Promise<string | null> {
    // Une estimation qui n'est pas un nombre fini ne réserve rien : NaN passerait toutes les comparaisons au plafond.
    if (!Number.isFinite(estimation) || estimation < 0 || !Number.isFinite(plafond)) {
      console.log(JSON.stringify({ passerelle: "tresorerie-montant-illisible", temps: "reservation" }));
      return null;
    }
    const c = await this.compte();
    if (c.depense + reserve(c) + estimation > plafond) return null;
    const id = crypto.randomUUID();
    await this.ctx.storage.put("compte", { ...c, reservations: [...c.reservations, { id, montant: estimation, le: Date.now() }] });
    return id;
  }

  /** Remplacer une réservation (par son identifiant ; null s'il n'y en a pas eu) par le coût réel de l'appel. */
  async regler(id: string | null, reel: number): Promise<number> {
    const c = await this.compte();
    const i = id ? c.reservations.findIndex((r) => r.id === id) : -1;
    const reservations = i >= 0 ? [...c.reservations.slice(0, i), ...c.reservations.slice(i + 1)] : c.reservations;
    // Un coût qui n'est pas un nombre fini compte zéro, et laisse une ligne au journal : jamais NaN dans la dépense du jour.
    if (!Number.isFinite(reel)) console.log(JSON.stringify({ passerelle: "tresorerie-montant-illisible", temps: "reglement" }));
    const n = { ...c, reservations, depense: c.depense + (Number.isFinite(reel) ? Math.max(0, Math.round(reel)) : 0) };
    await this.ctx.storage.put("compte", n);
    await this.noterHistorique(n);
    return n.depense;
  }

  /**
   * Le miroir de la dépense du jour dans l'historique (jour → millionièmes de dollar, 400 jours au plus, soldes.ts), écrit après
   * le règlement : la veille y est déjà, à son dernier règlement. Jamais une cause d'échec d'un règlement : une panne ici
   * laisse une ligne au journal, et le règlement suivant recopie le total du jour.
   */
  private async noterHistorique(n: Compte): Promise<void> {
    try {
      const h = noterJour(await this.ctx.storage.get("historique"), n.jour, n.depense);
      if (h) await this.ctx.storage.put("historique", h);
    } catch {
      console.log(JSON.stringify({ passerelle: "tresorerie-historique-en-panne" }));
    }
  }

  /** Le solde estimé (soldes.ts), pour la caisse de Google : le jour courant se lit dans le compte, les autres dans l'historique. */
  async solde(): Promise<SoldeEstime> {
    const c = await this.compte();
    const h = lireHistorique(await this.ctx.storage.get("historique"));
    if (Number.isFinite(c.depense) && c.depense > 0) h[c.jour] = c.depense;
    return estimer(lireRecharges(await this.ctx.storage.get("recharges")), h, new Date().toISOString());
  }

  /** Saisir une recharge (soldes.ts, verifierRecharge) : rangée, puis le solde estimé qui en résulte ; ou le refus. */
  async recharger(saisie: { montant: unknown; date: unknown }): Promise<RechargeGoogle> {
    const deja = lireRecharges(await this.ctx.storage.get("recharges"));
    const v = verifierRecharge(saisie, deja.length, jour(), new Date().toISOString());
    if (!v.ok) return v;
    await this.ctx.storage.put("recharges", [...deja, v.recharge]);
    return { ok: true, solde: await this.solde() };
  }

  async etat(): Promise<{ depense: number; reserve: number }> {
    const c = await this.compte();
    return { depense: c.depense, reserve: reserve(c) };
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

/** Le plafond du jour d'une caisse : celui du fournisseur, ou la part que les gratuits en ont. */
function plafondDe(env: EnvTresorerie, f: Fournisseur, gratuit: boolean): number {
  const plafond = plafondMicro(f === "anthropic" ? env.PLAFOND_JOUR_ANTHROPIC : f === "google" ? env.PLAFOND_JOUR_GOOGLE : env.PLAFOND_JOUR_MAISON);
  return gratuit ? Math.floor(plafond * partGratuit(env)) : plafond;
}

/** L'attente d'une caisse à la lecture : plus courte que celle de la porte, qui attend la réponse des six ensemble. */
const LECTURE_MS = 5_000;

/**
 * La dépense du jour de chaque caisse, avec son plafond : une lecture seule, sans titulaire (l'alerte de service de la porte).
 * Une caisse qui ne répond pas est rendue « illisible », sans cacher les autres.
 */
export async function depensesDuJour(env: EnvTresorerie, attente = LECTURE_MS): Promise<DepenseDuJour[]> {
  const caisses = (["anthropic", "google", "maison"] as const).flatMap((fournisseur) => [false, true].map((gratuit) => ({ fournisseur, gratuit })));
  const lues = await Promise.allSettled(caisses.map(async ({ fournisseur, gratuit }) => avant(tresorerie(env, gratuit ? `${fournisseur}:gratuit` : fournisseur).etat(), attente)));
  return caisses.map(({ fournisseur, gratuit }, i) => {
    const lue = lues[i];
    const plafond = plafondDe(env, fournisseur, gratuit);
    if (lue.status === "fulfilled") return { fournisseur, gratuit, depense: lue.value.depense, reserve: lue.value.reserve, plafond };
    return { fournisseur, gratuit, depense: 0, reserve: 0, plafond, illisible: true };
  });
}

/** Réserver sans jamais lever : une trésorerie injoignable vaut un plafond atteint. */
export async function reserverSur(env: EnvTresorerie, f: Fournisseur, estimation: number, gratuit = false): Promise<Reservation> {
  let part: string | null = null;
  try {
    if (gratuit) {
      part = await tresorerie(env, `${f}:gratuit`).reserver(estimation, plafondDe(env, f, true));
      if (!part) return null;
    }
    const principal = await tresorerie(env, f).reserver(estimation, plafondDe(env, f, false));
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
