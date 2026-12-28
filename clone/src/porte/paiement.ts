// Le paiement du clone, côté porte (lot 3 de l'audit, B2) : l'essai et l'abonnement par Stripe Checkout, le portail de Stripe
// pour la carte, les factures, le changement d'offre et la résiliation, la facture à payer d'un impayé, et les événements de
// Stripe, relus puis appliqués à l'instance du titulaire.
//
// La porte tient seule la clé de Stripe (décision B), avec les instances des titulaires, du même Worker (les tranches de
// l'usage) ; la console n'a aucun secret de plus. Payer avec la carte enregistrée
// (« Commencer maintenant ») et ouvrir le portail (qui donne la main sur la carte) demandent une preuve d'identité récente,
// comme au plancher (Q6 de l'audit) ; Checkout et la facture à payer se règlent sur la page de Stripe, carte en main.
//
// Un titulaire n'a qu'un abonnement vivant : la page de paiement n'en ouvre pas un second, l'instance n'en prend qu'un, et un
// doublon né malgré tout (deux pages payées) est arrêté et remboursé. Chaque identifiant de Stripe est noté avec son mode
// (test ou réel) : un identifiant de test ne vaut jamais en réel.

import { cleDePrix, deviseDuPays, ESSAI, estPaquet, estPayante, estRythme, PAQUETS, PLAFONDS_USAGE, PRIX, prixDesCredits, RAPPEL_ESSAI_JOURS, type Payante, type Rythme } from "../../commun/offres";
import { facturer, PaiementRefuse, PanneSansPrelevement } from "./achats";
import type { Env } from "../env";
import type { Titulaire } from "../titulaire/instance";
import type { AchatPaye, LigneSolde, Precisions, Resultat } from "../titulaire/abonnement";
import { hmac } from "../titulaire/chiffrement";
import { instanceDe } from "./instances";
import * as parrainage from "./parrainage";
import { type Session, preuveRecente } from "./session";
import {
  type Abonnement,
  abonnementsDu,
  cleEnOrdre,
  configurationPortail,
  lireAbonnement,
  modePaiement,
  modeVoulu,
  moisApres,
  type ObjetAbonnement,
  ouAbsent,
  PanneStripe,
  prixDe,
  relireAbonnement,
  resteAnnuel,
  stripe,
  VIVANTS,
} from "./stripe";

const JOUR = 86_400_000;

/** Un refus lisible, avec son statut. */
export class RefusPaiement extends Error {
  constructor(
    message: string,
    readonly statut = 400,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

type Fiche = { id: string; zone: string; pays: string; empreinte_courriel: string; stripe_client: string | null; stripe_mode: string | null; abonnement: string | null };
const COLONNES = "id, zone, pays, empreinte_courriel, stripe_client, stripe_mode, abonnement";

export const fiche = (env: Env, titulaire: string) => env.ANNUAIRE.prepare(`SELECT ${COLONNES} FROM titulaires WHERE id = ? AND etat = 'actif'`).bind(titulaire).first<Fiche>();

const ficheDuClient = (env: Env, client: string) => env.ANNUAIRE.prepare(`SELECT ${COLONNES} FROM titulaires WHERE stripe_client = ? AND etat = 'actif'`).bind(client).first<Fiche>();

/** Le client et l'abonnement de Stripe du titulaire, seulement s'ils sont du mode de paiement qui vaut pour lui. */
export function idsDe(env: Env, f: Fiche): { client: string | null; abonnement: string | null } {
  const mode = modePaiement(env, f.id);
  return mode !== "coupe" && f.stripe_mode === mode ? { client: f.stripe_client, abonnement: f.abonnement } : { client: null, abonnement: null };
}

function ouvert(env: Env, titulaire: string): "test" | "reel" {
  const m = modePaiement(env, titulaire);
  if (m === "coupe") throw new RefusPaiement("paiement fermé", 409);
  return m;
}

export const console_ = (env: Env) => (env.ADRESSE_CONSOLE ?? "https://app.megga.ai").replace(/\/+$/, "");
const debutDuMois = () => Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1);
const ms = (x: number | null | undefined) => (typeof x === "number" && x > 0 ? x * 1000 : null);

/**
 * L'essai encore possible pour cette personne : jamais pris sur cette instance, ni demandé avec cette adresse (dans ce mode) ;
 * et les essais accordés du mois (genre « place », une ligne par titulaire) sous PLACES_GRATUITES (décision D). Au-delà, l'offre
 * reste possible, sans essai.
 */
async function essaiPossible(env: Env, f: Fiche, essaiPris: boolean, mode: "test" | "reel"): Promise<boolean> {
  if (essaiPris) return false;
  if (await env.ANNUAIRE.prepare("SELECT 1 FROM essais WHERE empreinte = ? AND mode = ?").bind(f.empreinte_courriel, mode).first()) return false;
  const n = await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM essais WHERE mode = ? AND genre = 'place' AND le >= ?").bind(mode, debutDuMois()).first<{ n: number }>();
  return (n?.n ?? 0) < Number(env.PLACES_GRATUITES);
}

/**
 * L'essai d'un abonnement est-il accordé ? Rejouable : un essai accordé le reste, sauf si sa carte devient celle d'un autre.
 * - « plein » : le mois est plein depuis l'ouverture de la page. Rien n'est noté dans `essais` : la personne garde son droit à un
 *   essai.
 * - « pris » : la carte a servi à l'essai d'un autre, ou ce titulaire a déjà présenté un autre essai.
 *
 * La carte est lue d'abord : une panne de Stripe ne laisse rien de noté. La place du mois, l'adresse et la carte s'écrivent
 * ensuite dans une seule transaction (`batch`), qui compte aussi les places : des pages payées au même instant ne dépassent pas
 * le plafond, et celui qui arrive trop tard ne perd rien. La place se prend une fois par titulaire et jamais avec la carte d'un
 * autre, sinon une seule carte derrière beaucoup d'adresses fermerait l'essai à tous.
 */
async function accorderEssai(env: Env, f: Fiche, a: Abonnement, mode: "test" | "reel"): Promise<"accorde" | "plein" | "pris"> {
  const moi = await instanceDe(env, f.id, f.zone);
  // Lu avant d'écrire : un abonnement déjà payé n'est pas un essai, et un second essai ne prend pas de place ni ne note sa carte.
  const connu = await moi.essaiPresente(a.id, false);
  if (connu === "paye") return "accorde";
  if (connu === "autre") return "pris";
  let carte: string | null = null;
  if (a.moyen) {
    const pm = await stripe<{ card?: { fingerprint?: string } }>(env, "GET", `/v1/payment_methods/${encodeURIComponent(a.moyen)}`);
    if (pm.card?.fingerprint) carte = await hmac(env.CLE_ANNUAIRE, `carte:${pm.card.fingerprint}`);
  }
  const maintenant = Date.now();
  const place = `place:${f.id}`;
  // ?1 le mode, ?2 le titulaire, ?3 sa place, ?4 la carte (NULL sans empreinte : jamais celle d'un autre).
  const A_SA_PLACE = "EXISTS (SELECT 1 FROM essais WHERE empreinte = ?3 AND mode = ?1)";
  const CARTE_D_UN_AUTRE = "EXISTS (SELECT 1 FROM essais WHERE empreinte = ?4 AND mode = ?1 AND titulaire != ?2)";
  const base = [mode, f.id, place, carte] as const;
  const noter = (empreinte: string, genre: "courriel" | "carte") =>
    env.ANNUAIRE.prepare(`INSERT OR IGNORE INTO essais (empreinte, genre, titulaire, mode, le) SELECT ?5, ?6, ?2, ?1, ?7 WHERE ${A_SA_PLACE} OR ${CARTE_D_UN_AUTRE}`).bind(...base, empreinte, genre, maintenant);
  const r = await env.ANNUAIRE.batch<{ place: number; autre: number }>([
    env.ANNUAIRE.prepare(
      "INSERT OR IGNORE INTO essais (empreinte, genre, titulaire, mode, le) SELECT ?3, 'place', ?2, ?1, ?5 " +
        `WHERE NOT ${CARTE_D_UN_AUTRE} AND (SELECT COUNT(*) FROM essais WHERE mode = ?1 AND genre = 'place' AND le >= ?6) < ?7`,
    ).bind(...base, maintenant, debutDuMois(), Number(env.PLACES_GRATUITES)),
    noter(f.empreinte_courriel, "courriel"),
    ...(carte ? [noter(carte, "carte")] : []),
    env.ANNUAIRE.prepare(`SELECT ${A_SA_PLACE} AS place, ${CARTE_D_UN_AUTRE} AS autre`).bind(...base),
  ]);
  const vu = r[r.length - 1].results[0];
  // Un essai que l'instance tient déjà ne dépend plus des places du mois.
  if (!vu.place && !vu.autre && connu !== "tenu") return "plein";
  // Accordé ou refusé pour sa carte, cet abonnement compte comme l'essai du titulaire : le suivant n'en est plus un.
  const presente = await moi.essaiPresente(a.id, true);
  // Payé pendant la lecture de la carte (« Commencer maintenant ») : gardé.
  if (presente === "paye") return "accorde";
  return presente !== "autre" && !vu.autre ? "accorde" : "pris";
}

/**
 * Ce que la console montre : l'état, les prix dans la devise du titulaire, l'essai encore possible. Un abonnement dont la
 * période est finie sans nouvelles de Stripe (un événement perdu) est relu au passage.
 */
export async function etat(env: Env, titulaire: string, moi: DurableObjectStub<Titulaire>) {
  const f = await fiche(env, titulaire);
  if (!f) throw new RefusPaiement("titulaire introuvable", 404);
  const mode = modePaiement(env, titulaire);
  let ab = await moi.abonnement();
  const ids = idsDe(env, f);
  if (mode !== "coupe" && ids.abonnement && ab.aRelire) {
    try {
      const relu = await ouAbsent(() => relireAbonnement(env, ids.abonnement!));
      if (relu?.a) {
        await appliquer(env, f, relu.a, relu.brut, `relu:${crypto.randomUUID()}`);
        ab = await moi.abonnement();
      }
    } catch {
      console.log(JSON.stringify({ porte: "paiement-relecture-en-panne" }));
    }
  }
  const possible = mode !== "coupe" && (await essaiPossible(env, f, ab.essaiPris, mode));
  // L'essai commencé maintenant : Stripe le fait finir N jours (trial_period_days) après la création de l'abonnement, au
  // paiement de la page de Checkout, donc quelques minutes plus tard au plus ; le rappel part RAPPEL_ESSAI_JOURS avant
  // (abonnement.ts). Sans essai possible, ni l'un ni l'autre.
  const fin = Date.now() + ESSAI.jours * JOUR;
  return {
    paiement: mode,
    ...ab,
    devise: ab.devise ?? deviseDuPays(f.pays),
    essaiPossible: possible,
    essai: { jours: ESSAI.jours, credits: ESSAI.credits, ...(possible ? { fin, rappel: fin - RAPPEL_ESSAI_JOURS * JOUR } : {}) },
    // Le choix « je demande que le service commence tout de suite » (conditions § 10) : dans l'UE et l'EEE, sans essai.
    renonciation: f.pays.toUpperCase() !== "CH",
    prix: Object.fromEntries((Object.keys(PRIX) as Payante[]).map((o) => [o, PRIX[o]])),
    paquets: PAQUETS,
    plafonds: ab.offre ? PLAFONDS_USAGE[ab.offre] : [],
  };
}

/**
 * Acheter des crédits (Q3) : 100, 500 ou 1 000, au prix du crédit au-delà de l'offre, payés avec la carte de l'abonnement ; ils
 * ne périment pas. Un abonné seulement (ni pendant l'essai, ni sans abonnement). Hors de Suisse, la demande de commencer tout
 * de suite d'abord (conditions § 10). Preuve d'identité exigée : la carte enregistrée paie sans être redonnée.
 */
export async function acheter(env: Env, titulaire: string, moi: DurableObjectStub<Titulaire>, session: Session, c: Record<string, unknown>) {
  ouvert(env, titulaire);
  if (!preuveRecente(session)) throw new RefusPaiement("preuve d'identité attendue", 403, { preuve: true });
  if (!estPaquet(c.credits)) throw new RefusPaiement("crédits : 100, 500 ou 1 000");
  // La clé de cet achat, donnée par la console (une par fenêtre d'achat) : un double clic, ou un nouvel essai après une réponse
  // perdue, retombe sur la même facture chez Stripe, prélevée et créditée une seule fois.
  if (typeof c.cle !== "string" || !/^[\w-]{16,80}$/.test(c.cle)) throw new RefusPaiement("cle : la clé de l'achat", 400, { champ: "cle" });
  const credits = c.credits;
  const f = await fiche(env, titulaire);
  const ids = f ? idsDe(env, f) : { client: null, abonnement: null };
  if (!f || !ids.client || !ids.abonnement) throw new RefusPaiement("aucun abonnement", 409);
  const ab = await moi.abonnement();
  if (ab.etat !== "actif" || !ab.offre) throw new RefusPaiement("aucun abonnement", 409);
  if (f.pays.toUpperCase() !== "CH" && c.tout_de_suite !== true) throw new RefusPaiement("accord attendu : commencer tout de suite", 400, { champ: "tout_de_suite" });
  const { a } = await relireAbonnement(env, ids.abonnement);
  try {
    const facture = await facturer(env, {
      client: ids.client,
      moyen: a?.moyen ?? null,
      montant: prixDesCredits(ab.offre, credits),
      devise: ab.devise ?? deviseDuPays(f.pays),
      credits,
      genre: "achat",
      titulaire,
      cle: `clone-achat-${titulaire}-${c.cle}`,
    });
    return moi.crediterFacture(facture, credits, "achat");
  } catch (e) {
    if (e instanceof PaiementRefuse) throw new RefusPaiement("paiement refusé", 402);
    // Rien de prélevé : la console peut réessayer avec une autre clé de l'achat.
    if (e instanceof PanneSansPrelevement) throw new RefusPaiement("paiement indisponible", 502, { rien_preleve: true });
    throw e;
  }
}

/**
 * Régler l'usage (Q3) : l'allumer, ou relever ou retirer son plafond, demande une preuve d'identité (des prélèvements
 * suivront) ; l'éteindre ou baisser le plafond, non.
 */
export async function usage(env: Env, titulaire: string, moi: DurableObjectStub<Titulaire>, session: Session, c: Record<string, unknown>) {
  ouvert(env, titulaire);
  if (c.actif !== undefined && typeof c.actif !== "boolean") throw new RefusPaiement("actif : vrai ou faux");
  if (c.plafond !== undefined && c.plafond !== null && typeof c.plafond !== "number") throw new RefusPaiement("plafond : un nombre ou null");
  const ab = await moi.abonnement();
  const avant = ab.usage.plafond;
  const releve = c.plafond !== undefined && avant !== null && (c.plafond === null || (c.plafond as number) * 100 > avant);
  if ((c.actif === true || releve) && !preuveRecente(session)) throw new RefusPaiement("preuve d'identité attendue", 403, { preuve: true });
  if (!ab.offre || !["actif", "impaye", "pause"].includes(ab.etat)) throw new RefusPaiement("usage : seulement pour un abonné", 409);
  if (c.plafond !== undefined && !PLAFONDS_USAGE[ab.offre].includes(c.plafond as number | null)) throw new RefusPaiement("plafond invalide", 409);
  try {
    return await moi.reglerUsage({ ...(c.actif !== undefined ? { actif: c.actif as boolean } : {}), ...(c.plafond !== undefined ? { plafond: c.plafond as number | null } : {}) });
  } catch (e) {
    throw new RefusPaiement(e instanceof Error && /plafond invalide/.test(e.message) ? "plafond invalide" : "usage : seulement pour un abonné", 409);
  }
}

/** Le client du titulaire chez Stripe dans ce mode, créé une fois (avec son adresse : Stripe y envoie reçus et factures). */
async function client(env: Env, f: Fiche, moi: DurableObjectStub<Titulaire>, mode: "test" | "reel"): Promise<string> {
  const ids = idsDe(env, f);
  if (ids.client) return ids.client;
  const c = await stripe<{ id: string }>(env, "POST", "/v1/customers", { email: await moi.adressePaiement(), "metadata[titulaire]": f.id, "preferred_locales[0]": "fr" }, `clone-client-${mode}-${f.id}`);
  // Une date de fin d'abonnement d'un autre mode ne vaut rien dans celui-ci (voir `MAJ_SANS_LE`) : elle tombe avec lui.
  await env.ANNUAIRE.prepare(
    "UPDATE titulaires SET stripe_client = ?, stripe_mode = ?, abonnement = NULL, sans_le = CASE WHEN stripe_mode IS ? THEN sans_le ELSE NULL END WHERE id = ? AND (stripe_client IS NULL OR stripe_mode IS NULL OR stripe_mode != ?)",
  )
    .bind(c.id, mode, mode, f.id, mode)
    .run();
  const relue = await fiche(env, f.id);
  return relue && relue.stripe_mode === mode && relue.stripe_client ? relue.stripe_client : c.id;
}

/**
 * Commencer : la page de paiement de Stripe, avec l'essai de 14 jours s'il est encore possible (rien n'est prélevé pendant
 * l'essai), sinon l'abonnement tout de suite ; hors de Suisse, sans essai, la demande de commencer tout de suite est exigée.
 * Un abonnement déjà vivant chez Stripe (une page payée dont le retour s'est perdu) est appliqué, et rien d'autre n'est ouvert ;
 * les pages encore ouvertes du titulaire sont fermées : une seule peut aboutir.
 */
export async function commencer(env: Env, titulaire: string, moi: DurableObjectStub<Titulaire>, c: Record<string, unknown>): Promise<{ url: string; essai: boolean }> {
  const mode = ouvert(env, titulaire);
  if (!estPayante(c.offre)) throw new RefusPaiement("offre : plus, pro ou ultra");
  if (!estRythme(c.rythme)) throw new RefusPaiement("rythme : mois ou an");
  const offre: Payante = c.offre, rythme: Rythme = c.rythme;
  const f = await fiche(env, titulaire);
  if (!f) throw new RefusPaiement("titulaire introuvable", 404);
  const ab = await moi.abonnement();
  if (ab.etat !== "sans") throw new RefusPaiement("abonnement déjà en cours", 409);
  // Avant tout refus : une page payée dont l'application a échoué se reprend ici, même si son adresse est déjà notée.
  const connu = idsDe(env, f).client;
  const vu = Date.now();
  const vivant = connu ? (await abonnementsDu(env, connu)).find((s) => VIVANTS.has(s.status) && lireAbonnement(s)) : undefined;
  if (vivant) {
    await appliquer(env, f, lireAbonnement(vivant, vu)!, vivant, `relu:${crypto.randomUUID()}`);
    throw new RefusPaiement("abonnement déjà en cours", 409);
  }
  const essai = await essaiPossible(env, f, ab.essaiPris, mode);
  const renonciation = c.tout_de_suite === true;
  if (!essai && f.pays.toUpperCase() !== "CH" && !renonciation) throw new RefusPaiement("accord attendu : commencer tout de suite", 400, { champ: "tout_de_suite" });
  const cus = await client(env, f, moi, mode);
  const ouvertes = await stripe<{ data: { id: string }[] }>(env, "GET", "/v1/checkout/sessions", { customer: cus, status: "open", limit: 10 });
  for (const s of ouvertes.data) await ouAbsent(() => stripe(env, "POST", `/v1/checkout/sessions/${encodeURIComponent(s.id)}/expire`));
  const depuis = c.depuis === "forfait" ? "/clone/reglages/forfait" : "/clone/essai";
  const prix = await prixDe(env, cleDePrix(offre, rythme, deviseDuPays(f.pays)));
  const s = await stripe<{ url: string }>(env, "POST", "/v1/checkout/sessions", {
    mode: "subscription",
    customer: cus,
    client_reference_id: f.id,
    locale: "fr",
    // La carte seule : son empreinte borne l'essai (un essai par carte), et un prélèvement différé n'ouvre pas un impayé.
    "payment_method_types[0]": "card",
    "line_items[0][price]": prix.id,
    "line_items[0][quantity]": 1,
    success_url: `${console_(env)}${depuis}?session={CHECKOUT_SESSION_ID}`,
    cancel_url: `${console_(env)}${depuis}`,
    "metadata[titulaire]": f.id,
    "subscription_data[metadata][titulaire]": f.id,
    ...(essai
      ? {
          payment_method_collection: "always",
          "subscription_data[trial_period_days]": ESSAI.jours,
          "subscription_data[trial_settings][end_behavior][missing_payment_method]": "cancel",
        }
      : {}),
    ...(renonciation && !essai ? { "metadata[renonciation]": "1", "subscription_data[metadata][renonciation]": "1" } : {}),
  });
  return { url: s.url, essai };
}

/** Une facture de cet abonnement a déjà été payée, quelle qu'elle soit (la dernière peut être celle d'un refus). */
async function dejaPaye(env: Env, abonnement: string): Promise<boolean> {
  const l = await stripe<{ data: { amount_paid: number }[] }>(env, "GET", "/v1/invoices", { subscription: abonnement, status: "paid", limit: 100 });
  return l.data.some((f) => f.amount_paid > 0);
}

/** Rembourser en entier les factures payées d'un abonnement (un doublon, un essai payé pendant son arrêt), une fois par facture. */
async function rembourserTout(env: Env, abonnement: string, motif: string): Promise<void> {
  const l = await stripe<{ data: { id: string; amount_paid: number; post_payment_credit_notes_amount?: number }[] }>(env, "GET", "/v1/invoices", { subscription: abonnement, status: "paid", limit: 100 });
  for (const f of l.data) {
    const reste = f.amount_paid - (f.post_payment_credit_notes_amount ?? 0);
    if (reste > 0)
      await stripe(
        env,
        "POST",
        "/v1/credit_notes",
        { invoice: f.id, "lines[0][type]": "custom_line_item", "lines[0][description]": motif, "lines[0][quantity]": 1, "lines[0][unit_amount]": reste, refund_amount: reste, "metadata[usage]": "clone-doublon" },
        `clone-avoir-doublon-${f.id}`,
      );
  }
}

/**
 * Arrêter un essai qui n'est pas accordé. Relu juste avant : s'il n'est plus en essai (« Commencer maintenant » entre-temps, ou
 * déjà arrêté par un autre traitement), il est rendu tel quel. Un paiement passé entre cette relecture et l'arrêt est remboursé.
 * Si l'arrêt ou le remboursement échoue, le journal le dit à l'équipe : à la relivraison, l'abonnement peut être déjà fini, et
 * rien ne referait ce remboursement (un annuel rend quand même ses mois non commencés, rembourserAnnuel).
 */
async function arreterEssai(env: Env, a: Abonnement): Promise<{ a: Abonnement; brut: ObjetAbonnement }> {
  const relu = await relireAbonnement(env, a.id);
  if (relu.a && relu.a.etat !== "essai") return { a: relu.a, brut: relu.brut };
  const aVerifier = () => console.log(JSON.stringify({ porte: "essai-arrete-remboursement-a-verifier", abonnement: a.id }));
  let brut: ObjetAbonnement;
  try {
    brut = await stripe<ObjetAbonnement>(env, "DELETE", `/v1/subscriptions/${encodeURIComponent(a.id)}`, { prorate: false, invoice_now: false });
  } catch (e) {
    // Une réponse perdue : l'arrêt a pu se faire.
    aVerifier();
    throw e;
  }
  // Un arrêt est définitif : daté à la réponse, il passe après toute lecture partie avant lui.
  const fini = lireAbonnement(brut) ?? a;
  try {
    await rembourserTout(env, a.id, "Abonnement arrêté");
  } catch {
    aVerifier();
  }
  return { a: fini, brut };
}

/**
 * L'abonnement relu chez Stripe, appliqué à l'instance puis recopié dans l'annuaire (offre, statut, client, abonnement, mode).
 * Un essai n'est gardé que s'il est accordé (accorderEssai) ; sinon il est arrêté (arreterEssai) : le titulaire revient
 * sur « Votre offre », sans essai, avec son accord à donner. Un second abonnement
 * vivant, que l'instance ne prend pas, est arrêté et remboursé.
 */
async function appliquer(env: Env, f: Fiche, a: Abonnement, brut: ObjetAbonnement, evenement: string, facture?: Precisions["facture"]): Promise<Resultat | null> {
  const mode = modePaiement(env, f.id);
  if (mode === "coupe" || a.mode !== mode) return null;
  const p: Precisions = facture ? { facture } : {};
  if (a.etat === "essai") {
    const reponse = await accorderEssai(env, f, a, mode);
    if (reponse !== "accorde") {
      const s = await arreterEssai(env, a);
      a = s.a;
      brut = s.brut;
      if (reponse === "pris") p.essaiPris = true;
    }
  }
  // Un impayé : le montant et la date de la facture refusée, pour les e-mails, quel que soit l'événement qui l'apprend.
  if (a.etat === "impaye" && !p.facture) {
    const id = typeof brut.latest_invoice === "string" ? brut.latest_invoice : brut.latest_invoice?.id;
    const x = id ? await ouAbsent(() => stripe<{ amount_due: number; currency: string; created: number }>(env, "GET", `/v1/invoices/${encodeURIComponent(id)}`)) : null;
    if (x) p.facture = { montant: x.amount_due, devise: x.currency === "chf" ? "chf" : "eur", le: x.created * 1000 };
  }
  // Un paiement dont l'événement s'est perdu : un abonné qui a payé garde ses 14 jours.
  if (a.etat === "impaye" && !a.paye) a = { ...a, paye: await dejaPaye(env, a.id) };
  const moi = await instanceDe(env, f.id, f.zone);
  const r = await moi.synchroniserAbonnement(evenement, a, p);
  if (!r.accepte && a.etat !== "sans" && r.id && r.id !== a.id) {
    // Rembourser d'abord, arrêter ensuite : une panne entre les deux laisse le doublon vivant, repris à la relivraison.
    console.log(JSON.stringify({ porte: "abonnement-en-double-arrete" }));
    await rembourserTout(env, a.id, "Abonnement en double");
    await stripe(env, "DELETE", `/v1/subscriptions/${encodeURIComponent(a.id)}`, { prorate: false, invoice_now: false });
  }
  // `sans_le` suit `statut` dans la même écriture, pour que les deux ne puissent pas diverger : l'instant où un abonnement
  // prend fin, rien quand il reprend, et inchangé tant que le compte reste sans abonnement (un compte né `sans` n'a jamais
  // été abonné, donc pas de date : conditions, section 11, et `clone/migrations/0008_veille.sql`).
  await env.ANNUAIRE.prepare(
    `UPDATE titulaires SET offre = ?, statut = ?, stripe_client = ?, stripe_mode = ?, abonnement = ?, ${MAJ_SANS_LE} WHERE id = ?`,
  )
    .bind(r.offre, r.etat, a.client, mode, r.id, ...valeursSansLe(r.etat, mode, Date.now()), f.id)
    .run();
  return r;
}

/** Le retour de la page de paiement : l'abonnement relu tout de suite, sans attendre l'événement de Stripe. */
export async function retour(env: Env, titulaire: string, c: Record<string, unknown>) {
  ouvert(env, titulaire);
  const id = typeof c.session === "string" && /^cs_\w{1,200}$/.test(c.session) ? c.session : null;
  if (!id) throw new RefusPaiement("session attendue");
  const s = await ouAbsent(() => stripe<{ client_reference_id?: string | null; subscription?: string | { id: string } | null }>(env, "GET", `/v1/checkout/sessions/${id}`));
  if (!s || s.client_reference_id !== titulaire) throw new RefusPaiement("session introuvable", 404);
  const f = await fiche(env, titulaire);
  if (!f) throw new RefusPaiement("titulaire introuvable", 404);
  const sub = typeof s.subscription === "string" ? s.subscription : s.subscription?.id;
  if (!sub) return { etat: "sans" };
  const relu = await ouAbsent(() => relireAbonnement(env, sub));
  if (!relu?.a) throw new RefusPaiement("abonnement introuvable", 404);
  const r = await appliquer(env, f, relu.a, relu.brut, `relu:${crypto.randomUUID()}`);
  return { etat: r?.etat ?? "sans", offre: r?.offre ?? null };
}

/** « Commencer maintenant » : l'essai finit, le premier mois se paie avec la carte enregistrée. Preuve d'identité exigée. */
export async function maintenant(env: Env, titulaire: string, session: Session) {
  ouvert(env, titulaire);
  if (!preuveRecente(session)) throw new RefusPaiement("preuve d'identité attendue", 403, { preuve: true });
  const f = await fiche(env, titulaire);
  const id = f ? idsDe(env, f).abonnement : null;
  if (!f || !id) throw new RefusPaiement("aucun essai en cours", 409);
  const relu = await ouAbsent(() => relireAbonnement(env, id));
  if (!relu?.a || relu.a.etat !== "essai") throw new RefusPaiement("aucun essai en cours", 409);
  await stripe(env, "POST", `/v1/subscriptions/${encodeURIComponent(id)}`, { trial_end: "now", proration_behavior: "none" }, `clone-maintenant-${id}`);
  const apres = await relireAbonnement(env, id);
  if (!apres.a) throw new RefusPaiement("abonnement introuvable", 404);
  const r = await appliquer(env, f, apres.a, apres.brut, `relu:${crypto.randomUUID()}`);
  return { etat: r?.etat ?? "sans", offre: r?.offre ?? null };
}

/**
 * Le portail de Stripe : la carte, les factures, le changement d'offre (une hausse au prorata tout de suite, une baisse et le
 * passage au mensuel au renouvellement, l'essai gardé : réglés dans la configuration du portail) et la résiliation. Preuve
 * d'identité exigée : le portail donne la main sur la carte.
 */
export async function portail(env: Env, titulaire: string, session: Session, c: Record<string, unknown>): Promise<{ url: string }> {
  ouvert(env, titulaire);
  if (!preuveRecente(session)) throw new RefusPaiement("preuve d'identité attendue", 403, { preuve: true });
  const f = await fiche(env, titulaire);
  const ids = f ? idsDe(env, f) : { client: null, abonnement: null };
  if (!f || !ids.client) throw new RefusPaiement("aucun abonnement", 409);
  const p: Record<string, string | number> = {
    customer: ids.client,
    configuration: await configurationPortail(env),
    return_url: `${console_(env)}/clone/reglages/forfait`,
    locale: "fr",
  };
  if (c.flux !== undefined) {
    if (!ids.abonnement) throw new RefusPaiement("aucun abonnement", 409);
    if (c.flux === "carte") p["flow_data[type]"] = "payment_method_update";
    else if (c.flux === "resilier") {
      p["flow_data[type]"] = "subscription_cancel";
      p["flow_data[subscription_cancel][subscription]"] = ids.abonnement;
    } else if (c.flux === "changer") {
      if (!estPayante(c.offre) || !estRythme(c.rythme)) throw new RefusPaiement("offre et rythme attendus");
      const { brut } = await relireAbonnement(env, ids.abonnement);
      const ligne = brut.items?.data?.[0]?.id;
      if (!ligne) throw new RefusPaiement("abonnement introuvable", 404);
      const prix = await prixDe(env, cleDePrix(c.offre, c.rythme, deviseDuPays(f.pays)));
      p["flow_data[type]"] = "subscription_update_confirm";
      p["flow_data[subscription_update_confirm][subscription]"] = ids.abonnement;
      p["flow_data[subscription_update_confirm][items][0][id]"] = ligne;
      p["flow_data[subscription_update_confirm][items][0][price]"] = prix.id;
      p["flow_data[subscription_update_confirm][items][0][quantity]"] = 1;
    } else throw new RefusPaiement("flux : carte, resilier ou changer");
  }
  return { url: (await stripe<{ url: string }>(env, "POST", "/v1/billing_portal/sessions", p)).url };
}

/** La facture à payer d'un impayé, sur la page de Stripe. */
export async function facture(env: Env, titulaire: string): Promise<{ url: string }> {
  ouvert(env, titulaire);
  const f = await fiche(env, titulaire);
  const id = f ? idsDe(env, f).abonnement : null;
  if (!id) throw new RefusPaiement("aucune facture à payer", 404);
  const l = await stripe<{ data: { hosted_invoice_url?: string | null }[] }>(env, "GET", "/v1/invoices", { subscription: id, status: "open", limit: 1 });
  const url = l.data[0]?.hosted_invoice_url;
  if (!url) throw new RefusPaiement("aucune facture à payer", 404);
  return { url };
}

type Facture = { id: string; amount_paid: number; post_payment_credit_notes_amount?: number; created: number };

/**
 * Le remboursement d'un abonnement annuel arrêté (conditions § 10, décision F) : ce qui a été payé pour l'année en cours (la
 * facture de l'année et celles d'une montée au prorata), moins les mois commencés au prix mensuel, compté à la date de l'arrêt
 * de Stripe (jamais à l'heure où l'événement arrive), moins ce qui a déjà été rendu (tout avoir sur ces factures). Un avoir
 * par facture, du plus gros au plus petit.
 */
async function rembourserAnnuel(env: Env, a: Abonnement, brut: ObjetAbonnement): Promise<number> {
  if (a.rythme !== "an" || !a.debut) return 0;
  const arret = ms(brut.ended_at) ?? ms(brut.cancel_at);
  if (!arret) return 0;
  const l = await stripe<{ data: Facture[] }>(env, "GET", "/v1/invoices", { subscription: a.id, status: "paid", limit: 100 });
  const factures = l.data.filter((f) => f.amount_paid > 0 && f.created * 1000 >= a.debut - 2 * JOUR).sort((x, y) => y.amount_paid - x.amount_paid);
  if (!factures.length) return 0;
  // Ce qui a déjà été rendu pour l'année : un avoir de l'annuel passé avant une panne, et tout remboursement de l'équipe
  // (lot 3 de l'audit, 3.6) ; seul le reste est encore rendu : l'année ne rend jamais plus que les mois non commencés.
  let deja = 0;
  for (const f of factures) {
    const notes = await stripe<{ data: { amount?: number; status?: string }[] }>(env, "GET", "/v1/credit_notes", { invoice: f.id, limit: 100 });
    deja += notes.data.filter((n) => n.status !== "void").reduce((s, n) => s + (n.amount ?? 0), 0);
  }
  const libre = (f: Facture) => f.amount_paid - (f.post_payment_credit_notes_amount ?? 0);
  let reste = Math.max(0, resteAnnuel(factures.reduce((s, f) => s + f.amount_paid, 0), PRIX[a.offre].mois, a.debut, arret) - deja);
  const total = reste;
  for (const f of factures) {
    const part = Math.min(reste, libre(f));
    if (part <= 0) continue;
    await stripe(
      env,
      "POST",
      "/v1/credit_notes",
      {
        invoice: f.id,
        "lines[0][type]": "custom_line_item",
        "lines[0][description]": "Mois non commencés",
        "lines[0][quantity]": 1,
        "lines[0][unit_amount]": part,
        refund_amount: part,
        "metadata[usage]": "clone-annuel",
      },
      `clone-avoir-annuel-${f.id}-${deja}`,
    );
    reste -= part;
  }
  return total;
}

/**
 * Un annuel résilié à la fin de son année (cancel_at_period_end, ou une date d'arrêt à la fin de la période en facturation
 * flexible) s'arrête à la fin du mois commencé ; le reste sera rendu à l'arrêt (décision F du lot 3). Vrai si l'arrêt a été avancé.
 */
async function arretAnnuel(env: Env, a: Abonnement, brut: ObjetAbonnement): Promise<boolean> {
  if (a.rythme !== "an" || a.etat === "sans" || !a.debut) return false;
  const finDePeriode = !!brut.cancel_at_period_end || (!!brut.cancel_at && brut.cancel_at * 1000 >= a.fin - JOUR);
  if (!finDePeriode) return false;
  const maintenant = Date.now();
  let k = 1;
  while (moisApres(a.debut, k) <= maintenant && k < 12) k++;
  const fin = moisApres(a.debut, k);
  if (fin >= a.fin) return false;
  await stripe(env, "POST", `/v1/subscriptions/${encodeURIComponent(a.id)}`, { cancel_at: Math.floor(fin / 1000), proration_behavior: "none" }, `clone-arret-annuel-${a.id}-${fin}`);
  return true;
}

type ObjetEvenement = {
  id?: string;
  object?: string;
  customer?: string | null;
  subscription?: string | null;
  metadata?: Record<string, string>;
  parent?: { subscription_details?: { subscription?: string; metadata?: Record<string, string> } };
  subscription_details?: { metadata?: Record<string, string> };
  amount_due?: number;
  amount_paid?: number;
  amount_total?: number;
  payment_status?: string;
  currency?: string;
  created?: number;
  billing_reason?: string;
};

const SUIVIS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.paid",
  "invoice.payment_failed",
]);

/**
 * Un événement de Stripe, paiement ouvert. Le titulaire est trouvé par les métadonnées de l'objet ou de son abonnement, sinon
 * par son client ; un client inconnu (les agences de l'atelier, sur le même compte), un événement d'un autre mode (test ou
 * réel), ou un titulaire pour qui le paiement est coupé sont ignorés. L'abonnement est relu chez Stripe puis appliqué ; ensuite
 * seulement, l'avoir d'un annuel arrêté (qui ne bloque donc jamais l'arrêt) ; un paiement réel récompense le parrainage. Une
 * panne lève : Stripe relivre, et seul ce qui manque est refait.
 */
export async function evenement(env: Env, evt: { id: string; type: string; livemode?: boolean; data: { object: ObjetEvenement } }): Promise<{ ignore?: true; recu?: true }> {
  if (!SUIVIS.has(evt.type)) return { ignore: true };
  if (typeof evt.livemode === "boolean" && evt.livemode !== (modeVoulu(env) === "reel")) return { ignore: true };
  const o = evt.data.object;
  const t = o.metadata?.titulaire ?? o.parent?.subscription_details?.metadata?.titulaire ?? o.subscription_details?.metadata?.titulaire;
  let f = t ? await fiche(env, t) : null;
  if (!f && typeof o.customer === "string") f = await ficheDuClient(env, o.customer);
  if (!f || modePaiement(env, f.id) === "coupe") return { ignore: true };
  // Des crédits payés (un paquet, une tranche de l'usage) : donnés une fois, même si la réponse du paiement s'est perdue.
  if (evt.type === "invoice.paid" && o.object === "invoice" && o.metadata?.usage === "clone-credits") {
    const credits = Number(o.metadata.credits);
    const genre = o.metadata.genre === "usage" ? "usage" : "achat";
    if (typeof o.id === "string" && Number.isInteger(credits) && credits > 0) await (await instanceDe(env, f.id, f.zone)).crediterFacture(o.id, credits, genre, o.amount_paid ?? 0);
    return { recu: true };
  }
  const sub = o.object === "subscription" ? o.id : (o.subscription ?? o.parent?.subscription_details?.subscription ?? null);
  if (!sub) return { ignore: true };
  let relu = await ouAbsent(() => relireAbonnement(env, sub));
  if (!relu?.a) return { ignore: true };
  if (await arretAnnuel(env, relu.a, relu.brut)) relu = await relireAbonnement(env, sub);
  const a = relu.a;
  if (!a) return { ignore: true };
  const facture =
    evt.type === "invoice.payment_failed" && typeof o.amount_due === "number"
      ? { montant: o.amount_due, devise: (o.currency === "chf" ? "chf" : "eur") as "chf" | "eur", le: (o.created ?? Math.floor(Date.now() / 1000)) * 1000 }
      : undefined;
  const r = await appliquer(env, f, a, relu.brut, evt.id, facture);
  if (a.etat === "sans") await rembourserAnnuel(env, a, relu.brut);
  // Le parrainage (docs/parrainage.md) : au premier paiement réel de l'abonnement que tient l'instance, jamais pendant l'essai.
  if (evt.type === "invoice.paid" && r?.accepte && r.id === a.id && r.etat === "actif" && parrainage.paiementReel(o)) await parrainage.recompenser(env, f.id);
  return { recu: true };
}

/**
 * `sans_le` suit `statut` dans la même écriture, pour que les deux ne puissent pas diverger. Il porte l'instant où un
 * abonnement a pris fin, et rien d'autre : les conditions, section 11, comptent les onze et douze mois depuis la
 * résiliation, pas depuis la naissance du compte. Voir `migrations/0008_veille.sql`.
 *
 * La date n'est posée que si le statut d'AVANT était celui d'un abonnement qui courait : `actif`, `impaye`, `pause`,
 * `essai`. Une liste blanche, et non la seule exclusion de `sans`, parce que tout le reste veut dire « on ne sait pas
 * qu'il y a eu un abonnement » et qu'on n'efface personne sur une histoire qu'on n'a pas vue. NULL en particulier, le
 * statut d'un compte né avant le paiement ou né en mode test : en SQL, `statut = 'sans'` y vaut NULL, donc une simple
 * exclusion de `'sans'` aurait posé la date.
 *
 * Elle n'est posée que si l'abonnement qui finit était du mode de Stripe en cours (`stripe_mode` d'avant égal au mode
 * lié) : au passage du test au réel, un statut `actif` ou `essai` venu d'un abonnement de test ne prouve aucune
 * résiliation réelle. Pour la même raison, une date d'un autre mode tombe : une date est toujours celle du mode en
 * cours, et `client()` la retire aussi quand le titulaire change de mode.
 *
 * `offert` ne pose rien et n'efface rien. `etat()` rend `offert` dès qu'un accès est offert, PAR-DESSUS l'abonnement de
 * Stripe et quel qu'il soit : ce statut ne dit donc pas s'il y a un abonnement. Une date déjà posée reste pendant
 * l'accès offert, mais elle REPART du jour où l'accès est retiré : le client a eu son clone pendant tout l'accès, et
 * garder la vieille date le rendrait effaçable le jour même du retrait, sans l'avis des onze mois.
 *
 * Il faut aussi un abonnement connu sur l'ancienne ligne (`abonnement`, gardé par `appliquer()` après la fin, remis à
 * NULL par `client()` au changement de mode) : un statut d'abonné sans abonnement de ce mode ne prouve rien. Et c'est
 * lui qui voit une résiliation survenue PENDANT un accès offert, que le statut `offert` masquait : au retrait, si un
 * abonnement était connu et que l'instance rend `sans`, il a pris fin, et la date se pose du jour du retrait, jamais
 * plus tôt que la vraie fin.
 *
 * Cinq valeurs à lier, dans cet ordre : celles de `valeursSansLe`.
 */
export const MAJ_SANS_LE =
  "sans_le = CASE WHEN ? = 'offert' THEN sans_le WHEN ? = 'sans' THEN (CASE " +
  "WHEN stripe_mode IS NOT ? THEN NULL " +
  "WHEN statut IN ('actif', 'impaye', 'pause', 'essai') AND abonnement IS NOT NULL THEN ? " +
  "WHEN statut = 'offert' AND (sans_le IS NOT NULL OR abonnement IS NOT NULL) THEN ? " +
  "ELSE sans_le END) ELSE NULL END";

/** Les valeurs de `MAJ_SANS_LE`, dans l'ordre : le nouveau statut deux fois, le mode de Stripe en cours, l'instant deux fois. */
export function valeursSansLe(statut: string, mode: string | null, instant: number): [string, string, string | null, number, number] {
  return [statut, statut, mode, instant, instant];
}

type FactureCredits = { id: string; amount_paid: number; post_payment_credit_notes_amount?: number; metadata?: Record<string, string> };

/**
 * Le solde des crédits achetés, rendu quand le titulaire supprime son compte (conditions § 10), au prix payé, par un avoir de
 * Stripe par facture. L'instance fait le plan et retire les crédits d'abord (abonnement.planifierSolde) ; ici, chaque avoir du
 * plan passe une seule fois : on cherche d'abord s'il existe (Stripe ne garde une clé d'idempotence que 24 h). L'usage à la
 * tranche ne se rend pas.
 *
 * Un avoir que Stripe refuse pour de bon (un litige, un paiement déjà rendu ailleurs) n'empêche pas l'effacement, qui est un
 * droit : le journal nomme la facture, à vérifier à la main avant de rendre quoi que ce soit. Une panne (réseau, clé, débit)
 * l'arrête, comme pour l'annuel : le journal nomme ce qui reste dû, et le plan attend le nouvel essai. Ce que l'équipe a rendu
 * de la facture entre-temps se déduit. À l'effacement à douze mois (`neuf` faux), seul un plan déjà écrit s'exécute.
 */
async function rembourserAchetes(env: Env, f: Fiche, client: string, neuf: boolean): Promise<void> {
  const achats: AchatPaye[] = [];
  let apres: string | undefined;
  for (;;) {
    const l = await ouAbsent(() => stripe<{ data: FactureCredits[]; has_more?: boolean }>(env, "GET", "/v1/invoices", { customer: client, status: "paid", limit: 100, starting_after: apres }));
    if (!l) {
      console.log(JSON.stringify({ porte: "solde-sans-factures", titulaire: f.id }));
      break;
    }
    for (const x of l.data) {
      const credits = Number(x.metadata?.credits);
      if (x.metadata?.usage !== "clone-credits" || x.metadata.genre !== "achat" || !Number.isInteger(credits) || credits <= 0) continue;
      achats.push({ facture: x.id, credits, paye: x.amount_paid, rendu: x.post_payment_credit_notes_amount ?? 0 });
    }
    apres = l.data.at(-1)?.id;
    if (!l.has_more || !apres) break;
  }
  const moi = await instanceDe(env, f.id, f.zone);
  const plan = await moi.planifierSolde(neuf ? achats : []);
  /** Rendu de cette facture depuis le plan, par l'équipe ou par notre avoir dont la réponse s'est perdue. */
  const renduDepuis = (l: LigneSolde) => Math.max(0, (achats.find((a) => a.facture === l.facture)?.rendu ?? l.rendu) - l.rendu);
  for (const [i, l] of plan.entries()) {
    const { facture, cle } = l;
    const depuis = renduDepuis(l);
    const montant = Math.max(0, l.montant - depuis);
    const aVerifier = (statut: number | null, code: string | null) => console.log(JSON.stringify({ porte: "solde-a-verifier", facture, montant, statut, code }));
    try {
      const avoirs = await stripe<{ data: { status?: string; metadata?: Record<string, string> }[] }>(env, "GET", "/v1/credit_notes", { invoice: facture, limit: 100 });
      // Le nôtre, passé alors que sa réponse s'est perdue : lui aussi compte dans ce qui a été rendu depuis.
      if (!avoirs.data.some((a) => a.status !== "void" && a.metadata?.usage === "clone-solde" && a.metadata.cle === cle)) {
        // Rendu entre-temps par l'équipe, ou un paquet réglé sans argent (le solde du client chez Stripe) : rien à rendre ici.
        if (montant <= 0) aVerifier(null, null);
        else {
          await stripe(
            env,
            "POST",
            "/v1/credit_notes",
            {
              invoice: facture,
              "lines[0][type]": "custom_line_item",
              "lines[0][description]": "Crédits non utilisés",
              "lines[0][quantity]": 1,
              "lines[0][unit_amount]": montant,
              refund_amount: montant,
              "metadata[usage]": "clone-solde",
              "metadata[cle]": cle,
            },
            `clone-${cle}-${facture}-${l.essai}-${montant}`,
          );
          // Passé, en moins : ce que l'équipe avait rendu entre-temps en est déduit. Rien à faire à la main.
          if (depuis > 0) console.log(JSON.stringify({ porte: "solde-reduit", facture, montant, deduit: depuis }));
        }
      }
    } catch (e) {
      const statut = e instanceof PanneStripe ? e.statut : 0;
      const code = e instanceof PanneStripe ? (e.code ?? null) : null;
      if (statut < 400 || statut >= 500 || [401, 403, 409, 429].includes(statut)) {
        for (const r of plan.slice(i)) console.log(JSON.stringify({ porte: "solde-en-attente", facture: r.facture, montant: Math.max(0, r.montant - renduDepuis(r)), statut, code }));
        // Stripe rejoue un 5xx sous la même clé pendant 24 h : le prochain essai en prend une autre, après avoir cherché l'avoir.
        if (statut >= 500) await moi.avancerSolde(cle, facture, "panne");
        throw e;
      }
      aVerifier(statut, code);
    }
    await moi.avancerSolde(cle, facture, "fini");
  }
}

/**
 * L'effacement du compte (conditions § 10) : chaque abonnement vivant du titulaire est arrêté tout de suite, un annuel est
 * remboursé des mois non commencés, le solde des crédits achetés est rendu (quand le titulaire supprime lui-même), les pages de
 * paiement encore ouvertes sont fermées, puis le client est effacé chez Stripe (son adresse avec). Rejouable : un remboursement en panne se refait au nouvel essai. Une panne de Stripe empêche l'effacement
 * (502) : un abonnement ne doit jamais survivre à son titulaire. Des identifiants d'un autre mode (de test, en réel) ne se
 * touchent pas.
 *
 * `etat` : « efface » pour l'effacement à douze mois (src/porte/effacement-douze.ts), qui ferme d'abord la ligne de l'annuaire
 * (`etat = 'efface'`) et n'arrête l'abonnement qu'ensuite ; la fiche est alors lue sur cette ligne fermée.
 */
export async function arreterPourEffacement(env0: Env, titulaire: string, etat: "actif" | "efface" = "actif"): Promise<void> {
  const f =
    etat === "actif"
      ? await fiche(env0, titulaire)
      : await env0.ANNUAIRE.prepare(`SELECT ${COLONNES} FROM titulaires WHERE id = ? AND etat = 'efface' AND efface_etape = 'decidee' AND coupe = 0`).bind(titulaire).first<Fiche>();
  // L'effacement à douze mois sur une ligne qui n'est plus décidée, ou coupée par l'équipe : une erreur, jamais une sortie muette
  // qui laisserait vider l'instance.
  if (etat === "efface" && !f) throw new Error("effacement : ligne non décidée");
  if (!f?.stripe_client || (f.stripe_mode !== "test" && f.stripe_mode !== "reel")) return;
  // Le mode des identifiants, pas celui du moment : un abonnement réel s'arrête même si le paiement a été recoupé depuis.
  const env = { ...env0, PAIEMENT: f.stripe_mode } as Env;
  if (!cleEnOrdre(env)) {
    // Un abonnement de test sans sa clé ne prélève rien : l'effacement passe. Un abonnement réel sans la clé réelle : jamais.
    if (f.stripe_mode === "test") return;
    console.log(JSON.stringify({ porte: "effacement-abonnement-reel-sans-cle" }));
    throw new PanneStripe(503, "configuration");
  }
  const cus = f.stripe_client;
  const tous = (await ouAbsent(() => abonnementsDu(env, cus))) ?? [];
  const maintenant = Date.now();
  for (const s of tous) {
    let brut = s;
    if (!["canceled", "incomplete_expired"].includes(s.status)) brut = (await ouAbsent(() => stripe<ObjetAbonnement>(env, "DELETE", `/v1/subscriptions/${encodeURIComponent(s.id)}`, { prorate: false, invoice_now: false }))) ?? s;
    const a = lireAbonnement(brut);
    const fin = ms(brut.ended_at);
    if (a && fin && maintenant - fin < 30 * JOUR) await rembourserAnnuel(env, a, brut);
  }
  await rembourserAchetes(env, f, cus, etat === "actif");
  const ouvertes = (await ouAbsent(() => stripe<{ data: { id: string }[] }>(env, "GET", "/v1/checkout/sessions", { customer: cus, status: "open", limit: 10 })))?.data ?? [];
  for (const s of ouvertes) await ouAbsent(() => stripe(env, "POST", `/v1/checkout/sessions/${encodeURIComponent(s.id)}/expire`));
  await ouAbsent(() => stripe(env, "DELETE", `/v1/customers/${encodeURIComponent(cus)}`));
}

/** La nouvelle adresse du titulaire chez Stripe (ses reçus et ses factures) ; une panne ne fait pas échouer le changement. */
export async function changerAdresse(env: Env, titulaire: string, courriel: string): Promise<void> {
  const f = await fiche(env, titulaire);
  const cus = f ? idsDe(env, f).client : null;
  if (!cus) return;
  try {
    await ouAbsent(() => stripe(env, "POST", `/v1/customers/${encodeURIComponent(cus)}`, { email: courriel }));
  } catch {
    console.log(JSON.stringify({ porte: "stripe-adresse-non-changee" }));
  }
}

export { PanneStripe };
