// Stripe, vu de la porte (lot 3 de l'audit) : une clé restreinte aux gestes du clone, des appels HTTP directs (comme l'atelier
// pour les agences), et la lecture des objets de Stripe en un état d'abonnement que l'instance comprend.
//
// Ce qui se paie et à quel prix vient de commun/offres.ts ; les prix de Stripe portent la même clé de recherche (cleDePrix).
// Les métadonnées du clone ne prennent jamais les clés de l'atelier (client, forfait, type) : chacun ignore ce qui n'est pas à
// lui sur le même compte Stripe.

import { type Devise, lirePrix, type Payante, type Rythme } from "../../commun/offres";
import type { Env } from "../env";

export type ModePaiement = "coupe" | "test" | "reel";

/** Le mode demandé par la configuration (PAIEMENT) : « coupe » sauf « test » ou « reel » écrits tels quels. */
export function modeVoulu(env: Env): ModePaiement {
  return env.PAIEMENT === "test" || env.PAIEMENT === "reel" ? env.PAIEMENT : "coupe";
}

/**
 * La clé et le secret du point d'arrivée sont là, et la clé est du mode demandé. Sinon, chaque appel à Stripe échoue (502) :
 * jamais un repli silencieux sur le paiement coupé, qui rendrait le gratuit et laisserait vivre un abonnement à l'effacement ;
 * et jamais un prélèvement réel avec une clé réelle posée en « test ».
 */
export function cleEnOrdre(env: Env): boolean {
  const voulu = modeVoulu(env);
  if (voulu === "coupe") return false;
  const cle = env.STRIPE_CLE ?? "";
  return !!env.STRIPE_SIGNATURE && (voulu === "test" ? /^(rk|sk)_test_/.test(cle) : /^(rk|sk)_live_/.test(cle));
}

/** Les titulaires du mode test (PAIEMENT_TEST_TITULAIRES, des identifiants opaques séparés par des virgules). */
const testeurs = (env: Env) => new Set((env.PAIEMENT_TEST_TITULAIRES ?? "").split(",").map((x) => x.trim()).filter(Boolean));

/**
 * Le mode du paiement pour un titulaire. En « test », seuls les titulaires désignés passent par le paiement de test (une carte
 * de test donnerait sinon une offre à n'importe qui) ; les autres gardent le paiement coupé, la naissance gratuite d'avant. Sans
 * titulaire : le mode demandé.
 */
export function modePaiement(env: Env, titulaire?: string): ModePaiement {
  const voulu = modeVoulu(env);
  if (voulu === "test" && titulaire !== undefined) return testeurs(env).has(titulaire) ? "test" : "coupe";
  return voulu;
}

/** La version de l'API de Stripe : les périodes de facturation sont sur les lignes de l'abonnement (« basil »). */
const VERSION = "2025-03-31.basil";

type Valeur = string | number | boolean | undefined | null;

/** Le corps d'un appel, en formulaire (les clés imbriquées s'écrivent déjà « line_items[0][price] »). */
function formulaire(p: Record<string, Valeur>): string {
  const f = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null) f.append(k, String(v));
  return f.toString();
}

/** Une panne ou un refus de Stripe : le titulaire lit « paiement indisponible », jamais la réponse de Stripe. */
export class PanneStripe extends Error {
  constructor(
    readonly statut: number,
    readonly code?: string,
  ) {
    super("paiement : Stripe indisponible");
  }
}

/**
 * Un appel à Stripe. Une écriture porte une clé d'idempotence quand on la donne : un geste rejoué (double clic, relivraison)
 * ne crée rien deux fois. Les erreurs ne gardent que le statut et le code de Stripe, jamais le corps (il peut nommer une carte).
 */
export async function stripe<T = Record<string, any>>(env: Env, methode: "GET" | "POST" | "DELETE", chemin: string, p: Record<string, Valeur> = {}, idempotence?: string): Promise<T> {
  if (!cleEnOrdre(env)) {
    console.log(JSON.stringify({ porte: "paiement-cle-absente-ou-d-un-autre-mode" }));
    throw new PanneStripe(503, "configuration");
  }
  const corps = formulaire(p);
  const url = `https://api.stripe.com${chemin}${methode === "GET" && corps ? `?${corps}` : ""}`;
  const entetes: Record<string, string> = { authorization: `Bearer ${env.STRIPE_CLE}`, "stripe-version": VERSION };
  if (methode !== "GET") entetes["content-type"] = "application/x-www-form-urlencoded";
  if (idempotence && methode === "POST") entetes["idempotency-key"] = idempotence;
  const appel = env.STRIPE_API ? (u: string, i: RequestInit) => env.STRIPE_API!.fetch(u, i) : fetch;
  let r: Response;
  try {
    // Dix secondes au plus : l'instance qui paie une tranche de l'usage attend Stripe, et rien d'autre ne passe pendant ce temps.
    r = await appel(url, { method: methode, headers: entetes, body: methode === "GET" ? undefined : corps, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new PanneStripe(0);
  }
  if (!r.ok) {
    let code: string | undefined;
    try {
      code = ((await r.json()) as { error?: { code?: string } }).error?.code;
    } catch {
      code = undefined;
    }
    console.log(JSON.stringify({ porte: "stripe-refus", statut: r.status, code: code ?? null, chemin: chemin.replace(/\/(cus|sub|in|cs|pm|price|bpc)_\w+/g, "/$1_…") }));
    throw new PanneStripe(r.status, code);
  }
  return (await r.json()) as T;
}

/** Les prix du clone, retrouvés par leur clé de recherche ; gardés en mémoire le temps de vie du Worker. */
const prixVus = new Map<string, { id: string; montant: number }>();

export async function prixDe(env: Env, cle: string): Promise<{ id: string; montant: number }> {
  const vu = prixVus.get(`${env.PAIEMENT}:${cle}`);
  if (vu) return vu;
  const l = await stripe<{ data: { id: string; unit_amount: number; lookup_key: string }[] }>(env, "GET", "/v1/prices", { "lookup_keys[0]": cle, active: true, limit: 1 });
  const p = l.data.find((x) => x.lookup_key === cle);
  if (!p) {
    console.log(JSON.stringify({ porte: "stripe-prix-absent", cle }));
    throw new PanneStripe(404, "prix_absent");
  }
  const x = { id: p.id, montant: p.unit_amount };
  prixVus.set(`${env.PAIEMENT}:${cle}`, x);
  return x;
}

/** La configuration du portail du clone (créée par le script du catalogue, métadonnée usage=clone). */
let portailVu: { mode: string; id: string } | null = null;

export async function configurationPortail(env: Env): Promise<string> {
  if (portailVu && portailVu.mode === env.PAIEMENT) return portailVu.id;
  const l = await stripe<{ data: { id: string; metadata?: Record<string, string> }[] }>(env, "GET", "/v1/billing_portal/configurations", { active: true, limit: 100 });
  const c = l.data.find((x) => x.metadata?.usage === "clone");
  if (!c) {
    console.log(JSON.stringify({ porte: "stripe-portail-absent" }));
    throw new PanneStripe(404, "portail_absent");
  }
  portailVu = { mode: env.PAIEMENT ?? "", id: c.id };
  return c.id;
}

export type EtatAbonnement = "sans" | "essai" | "actif" | "impaye";

/** Un abonnement tel que l'instance le garde : ce que Stripe en dit, en millisecondes. */
export interface Abonnement {
  id: string;
  client: string;
  etat: EtatAbonnement;
  offre: Payante;
  rythme: Rythme;
  devise: Devise;
  /** La période payée en cours (pour l'annuel, l'année). */
  debut: number;
  fin: number;
  /** La fin de l'essai, pendant l'essai. */
  finEssai: number | null;
  /** La date où l'abonnement s'arrêtera, s'il est résilié. */
  arret: number | null;
  /** L'heure où la relecture chez Stripe est partie, pour ne jamais revenir en arrière. */
  vu: number;
  /** Le moyen de paiement par défaut (pm_…), pour l'empreinte de la carte d'un essai. */
  moyen: string | null;
  /**
   * Sa dernière facture a vraiment été payée (ni un essai, ni une facture à zéro). « active » ne le prouve pas : à la fin d'un
   * essai, Stripe ne tente le prélèvement qu'environ une heure après avoir créé la facture.
   */
  paye: boolean;
  /** Le mode de Stripe de cet abonnement : un abonnement de test ne vaut jamais en réel. */
  mode: "test" | "reel";
}

export type ObjetAbonnement = {
  id: string;
  customer: string;
  status: string;
  trial_end?: number | null;
  cancel_at?: number | null;
  cancel_at_period_end?: boolean;
  ended_at?: number | null;
  current_period_start?: number;
  current_period_end?: number;
  metadata?: Record<string, string>;
  default_payment_method?: string | { id: string } | null;
  /** L'objet entier quand il est demandé (`expand`) : relireAbonnement et abonnementsDu le demandent. */
  latest_invoice?: string | { id: string; status?: string | null; amount_paid?: number } | null;
  livemode?: boolean;
  items?: { data?: { id: string; current_period_start?: number; current_period_end?: number; price?: { id: string; lookup_key?: string | null; unit_amount?: number } }[] };
};

/**
 * L'abonnement de Stripe lu en état du clone. null si ce n'est pas un abonnement du clone (un prix sans clé du clone) : il
 * est ignoré. trialing : essai ; active : actif ; past_due, unpaid : impayé ; le reste (incomplete : un premier paiement
 * jamais passé ; annulé, expiré, en pause) : sans abonnement.
 */
export function lireAbonnement(s: ObjetAbonnement, vu = Date.now()): Abonnement | null {
  const ligne = s.items?.data?.[0];
  const prix = lirePrix(ligne?.price?.lookup_key);
  if (!prix) return null;
  const ms = (x: number | null | undefined) => (typeof x === "number" && x > 0 ? x * 1000 : null);
  const debut = ms(ligne?.current_period_start ?? s.current_period_start) ?? 0;
  const fin = ms(ligne?.current_period_end ?? s.current_period_end) ?? 0;
  const etat: EtatAbonnement =
    s.status === "trialing" ? "essai" : s.status === "active" ? "actif" : ["past_due", "unpaid"].includes(s.status) ? "impaye" : "sans";
  const facture = typeof s.latest_invoice === "object" ? s.latest_invoice : null;
  return {
    id: s.id,
    client: s.customer,
    etat,
    ...prix,
    debut,
    fin,
    finEssai: etat === "essai" ? ms(s.trial_end) : null,
    arret: etat === "sans" ? null : (ms(s.cancel_at) ?? (s.cancel_at_period_end ? fin : null)),
    vu,
    moyen: typeof s.default_payment_method === "string" ? s.default_payment_method : (s.default_payment_method?.id ?? null),
    paye: facture?.status === "paid" && (facture.amount_paid ?? 0) > 0,
    mode: s.livemode === true ? "reel" : "test",
  };
}

/**
 * L'abonnement chez Stripe, relu à chaque événement : l'ordre d'arrivée des événements ne compte plus. La lecture est datée au
 * départ de la demande : une réponse lente, partie avant un paiement, ne passe pas pour plus récente que lui.
 */
export async function relireAbonnement(env: Env, id: string): Promise<{ a: Abonnement | null; brut: ObjetAbonnement }> {
  const vu = Date.now();
  const brut = await stripe<ObjetAbonnement>(env, "GET", `/v1/subscriptions/${encodeURIComponent(id)}`, { "expand[0]": "latest_invoice" });
  return { a: lireAbonnement(brut, vu), brut };
}

/** Un abonnement vivant chez Stripe : en essai, payé, ou en retard de paiement. */
export const VIVANTS = new Set(["trialing", "active", "past_due", "unpaid"]);

/** Les abonnements d'un client chez Stripe, tous états compris (les cent derniers). */
export async function abonnementsDu(env: Env, client: string): Promise<ObjetAbonnement[]> {
  return (await stripe<{ data: ObjetAbonnement[] }>(env, "GET", "/v1/subscriptions", { customer: client, status: "all", limit: 100, "expand[0]": "data.latest_invoice" })).data;
}

/** Un objet que Stripe ne connaît pas (un identifiant d'un autre mode, un objet effacé) : null plutôt qu'une panne. */
export async function ouAbsent<T>(f: () => Promise<T>): Promise<T | null> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof PanneStripe && (e.statut === 404 || e.code === "resource_missing")) return null;
    throw e;
  }
}

/** Un mois après `t`, à la même heure, le jour ramené à la fin d'un mois plus court (la règle de Stripe). */
export function moisApres(t: number, n = 1): number {
  const d = new Date(t);
  const heure = t - Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const a = d.getUTCFullYear(), m = d.getUTCMonth() + n;
  return Date.UTC(a, m, Math.min(d.getUTCDate(), new Date(Date.UTC(a, m + 1, 0)).getUTCDate())) + heure;
}

/**
 * Le remboursement d'un abonnement annuel qui s'arrête (conditions § 10, décision F du lot 3) : les mois commencés sont
 * recomptés au prix mensuel, le reste est rendu. Rien pour un mensuel, rien s'il ne reste rien.
 */
export function resteAnnuel(paye: number, mensuel: number, debut: number, arret: number): number {
  if (paye <= 0 || mensuel <= 0 || arret <= debut) return 0;
  let mois = 0;
  while (mois < 12 && moisApres(debut, mois) < arret) mois++;
  return Math.max(0, paye - mois * mensuel);
}
