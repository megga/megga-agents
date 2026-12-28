// L'abonnement du titulaire, côté instance (lot 3 de l'audit) : ce que Stripe en dit (relu par la porte à chaque événement),
// la période des crédits qui suit la facture, l'attente du clone, l'accès offert et les e-mails de l'abonnement.
//
// Paiement coupé pour ce titulaire (PAIEMENT absent ou « coupe », ou « test » sans lui) : rien ne change par rapport à avant le
// lot 3 (« ancien ») : l'offre de l'annuaire, le mois calendaire, la seule jauge des crédits. Paiement ouvert : sans essai ni
// abonnement de ce mode-là, le clone attend, comme une instance née avant (en « free »), jusqu'à « Votre essai ».

import {
  type DefOffre,
  ESSAI,
  IMPAYE_JOURS,
  type Offre,
  OFFRES,
  PLAFONDS_USAGE,
  PRIX,
  PRIX_CREDIT_MILLIEMES,
  prixDesCredits,
  RAPPEL_ESSAI_JOURS,
  SEUIL_RESTE,
  TRANCHE,
  estPayante,
  type Devise,
  type Payante,
  type Rythme,
} from "../../commun/offres";
import { facturer, type Genre, PaiementRefuse, PanneSansPrelevement } from "../porte/achats";
// `paiement.ts` ne prend d'`abonnement.ts` que des types, donc aucun cycle au chargement.
import { MAJ_SANS_LE, valeursSansLe } from "../porte/paiement";
import { type Abonnement, modePaiement, moisApres, PanneStripe, relireAbonnement } from "../porte/stripe";
import { dateFr, nombre as nombreFr } from "../../commun/courriels";
import { agentCourriel, dateCourriel, envoyerService, lienConsole } from "./courriels";
import type { Magasin } from "./magasin";

const JOUR = 86_400_000;
/** Sans nouvelles de Stripe trois jours après la fin d'une période (un renouvellement jamais reçu), l'abonnement ne vaut plus. */
const MARGE_FIN = 3 * JOUR;

/** L'état vu par le titulaire et par la console : « pause » est un impayé de plus de 14 jours, ou d'un abonnement jamais payé. */
export type Etat = "ancien" | "sans" | "essai" | "actif" | "impaye" | "pause" | "offert";

/**
 * Ce qui fait attendre le clone : pas d'abonnement, la pause d'un impayé, les crédits de l'essai ou ceux du mois épuisés, le
 * plafond du mois de l'usage atteint.
 */
export type Attente = "abonnement" | "pause" | "essai" | "credits" | "plafond";

/** Les réponses du clone qui attend, dans la conversation (les avis de la toile disent le reste). */
export const TEXTES_ATTENTE: Record<Attente, string> = {
  abonnement: "Votre clone attend un abonnement.",
  pause: "Votre clone est en pause : le dernier paiement n'a pas abouti.",
  essai: "Les 50 crédits de l'essai sont épuisés.",
  credits: "Crédits du mois épuisés.",
  plafond: "Plafond du mois atteint.",
};

const mode = (m: Magasin) => modePaiement(m.env, m.titulaire);
export const paiementOuvert = (m: Magasin) => mode(m) !== "coupe";
const nombre = (m: Magasin, cle: string) => {
  const v = Number(m.reglage(cle) ?? 0);
  return Number.isFinite(v) && v > 0 ? v : 0;
};

export function etat(m: Magasin, maintenant = Date.now()): Etat {
  if (mode(m) === "coupe") return "ancien";
  if (estPayante(m.reglage("abo_offert"))) return "offert";
  return etatStripe(m, maintenant);
}

/** L'état de l'abonnement de Stripe seul, sans l'accès offert par-dessus (paiement ouvert). */
function etatStripe(m: Magasin, maintenant = Date.now()): Exclude<Etat, "ancien" | "offert"> {
  const md = mode(m);
  // Un abonnement d'un autre mode (de test, quand le paiement passe au réel) ne vaut rien.
  if (m.reglage("abo_mode") !== md) return "sans";
  const arret = nombre(m, "abo_arret");
  if (arret && maintenant >= arret) return "sans";
  const e = m.reglage("abo_etat");
  if (e === "essai" || e === "actif") return nombre(m, "abo_fin") && maintenant > nombre(m, "abo_fin") + MARGE_FIN ? "sans" : e;
  if (e === "impaye") {
    // Jamais payé (la fin d'un essai refusée, un premier paiement refusé) : la pause tout de suite, pas 14 jours d'offre.
    if (m.reglage("abo_paye") !== "1") return "pause";
    const le = nombre(m, "abo_impaye_le");
    return le && maintenant - le >= IMPAYE_JOURS * JOUR ? "pause" : "impaye";
  }
  return "sans";
}

/**
 * Ni abonnement, ni essai, ni accès offert, jamais, dans aucun mode : ce que l'instance prouve pour un compte sans date de fin
 * (src/porte/veille.ts). Elle garde ce que l'annuaire oublie : un accès offert puis retiré, un abonnement de test d'avant le réel.
 */
export const jamaisAbonne = (m: Magasin): boolean => ["abo_id", "abo_mode", "abo_essai_pris", "abo_offert"].every((c) => m.reglage(c) === null);

/** L'offre qui vaut : l'offre offerte par MEGGA, sinon celle de l'abonnement ; « aucune » sans rien. */
function offreDe(m: Magasin): Offre {
  const offert = m.reglage("abo_offert");
  if (estPayante(offert)) return offert;
  const o = m.reglage("abo_offre");
  return estPayante(o) ? o : "aucune";
}

/**
 * Les limites qui valent maintenant : crédits, dépense du jour, mails triés. Ancien : l'offre de l'annuaire (« aucune » d'une
 * naissance en paiement ouvert compte comme « free » si le paiement est coupé depuis). L'essai garde les fonctions de l'offre
 * choisie mais ses 50 crédits, et une dépense et un tri bornés. Sans abonnement ou en pause : rien.
 */
export function limites(m: Magasin): DefOffre {
  const e = etat(m);
  if (e === "ancien") {
    const o = (m.reglage("offre") ?? "free") as Offre;
    return OFFRES[o === "aucune" ? "free" : o] ?? OFFRES.free;
  }
  if (e === "sans" || e === "pause") return OFFRES.aucune;
  const d = OFFRES[offreDe(m)];
  if (e === "essai") return { ...d, credits: ESSAI.credits, plafondJour: Math.min(d.plafondJour, ESSAI.plafondJour), mailsTries: Math.min(d.mailsTries, ESSAI.mailsTries) };
  return d;
}

/** Les crédits compris de la période. */
export const inclus = (m: Magasin) => limites(m).credits;

/**
 * Les crédits compris de la période en cours : ceux de l'offre, ou plus si une offre plus haute a valu plus tôt dans la même
 * période (une descente d'offre attend le renouvellement, comme la clôture qui les compte ainsi).
 */
export function inclusDeLaPeriode(m: Magasin): number {
  const i = inclus(m);
  const e = etat(m);
  return paiementOuvert(m) && (e === "essai" || e === "actif" || e === "impaye") ? Math.max(i, nombre(m, "periode_inclus")) : i;
}

/**
 * La période des crédits : sa clé, son début et sa fin (magasin.periode, utilisation). Ancien et accès offert : le mois
 * calendaire. Essai : l'essai. Abonné au mois : la période payée de Stripe, telle quelle, jamais roulée ici (un renouvellement
 * se lit dans l'événement). À l'année : un mois à la fois depuis le début de l'année payée, jamais au-delà. Sans abonnement ou
 * en pause : la période ne change pas (rien ne se remet à zéro).
 */
export function periode(m: Magasin, maintenant = Date.now()): { cle: string; debut: number; fin: number } | null {
  const e = etat(m, maintenant);
  if (e === "sans" || e === "pause") return null;
  if (e === "ancien" || e === "offert") {
    const d = new Date(maintenant);
    return { cle: d.toISOString().slice(0, 7), debut: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), fin: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) };
  }
  const debut = nombre(m, "abo_debut"), fin = nombre(m, "abo_fin");
  if (!debut || fin <= debut) return null;
  // L'essai a sa clé à lui : « Commencer maintenant » dans la même seconde que l'essai ouvre quand même un mois neuf.
  if (e === "essai") return { cle: `p:essai:${debut}`, debut, fin };
  if (m.reglage("abo_rythme") !== "an") return { cle: `p:${debut}`, debut, fin };
  let n = 0;
  while (n < 11 && moisApres(debut, n + 1) <= maintenant) n++;
  const d = moisApres(debut, n);
  return { cle: `p:${d}`, debut: d, fin: Math.min(moisApres(debut, n + 1), fin) };
}

/**
 * La réponse à une demande que les crédits restants ne couvrent pas, paiement coupé (« ancien ») : rien n'est en vente, elle dit
 * donc seulement quand les crédits du mois reviennent, au jour UTC où la période change, celui de l'écran Utilisation.
 */
export function creditsManquants(m: Magasin, maintenant = Date.now()): string {
  const p = periode(m, maintenant);
  return `Il ne vous reste pas assez de crédits pour cette demande.${p ? ` Vos crédits du mois reviennent le ${dateFr(new Date(p.fin), "UTC", false)}.` : ""}`;
}

/** Ce qui fait attendre le clone pour une tâche de `cout` crédits, ou null s'il peut la faire. */
export function attente(m: Magasin, cout = 0): Attente | null {
  const e = etat(m);
  if (e === "ancien") return null;
  if (e === "sans") return "abonnement";
  if (e === "pause") return "pause";
  if (cout > 0 && cout > m.jauge().reste) return e === "essai" ? "essai" : "credits";
  return null;
}

/**
 * Un paiement de l'usage refusé attend un jour, une autre carte ou l'usage rallumé avant un nouvel essai ; une panne de Stripe,
 * cinq minutes (sans e-mail).
 */
const REFUS_USAGE_MS = 86_400_000;
const PANNE_USAGE_MS = 5 * 60_000;
const refusUsage = (m: Magasin, maintenant = Date.now()) => nombre(m, "usage_refuse_le") > maintenant - REFUS_USAGE_MS || nombre(m, "usage_panne_le") > maintenant - PANNE_USAGE_MS;

/**
 * L'attente avant une demande : des crédits épuisés que l'usage d'un abonné paiera ne font pas attendre (le moteur paie), sauf
 * le plafond du mois que la tranche suivante dépasserait, ou un paiement de l'usage refusé tout juste.
 */
export function attenteAvantTache(m: Magasin, cout: number): Attente | null {
  const a = attente(m, cout);
  if (a !== "credits" || etat(m) !== "actif" || m.reglage("usage_actif") !== "1") return a;
  const o = offreDe(m);
  if (!estPayante(o)) return a;
  if (refusUsage(m)) return "credits";
  const plafond = plafondUsage(m);
  const manque = Math.max(TRANCHE, cout - m.jauge().reste);
  if (plafond !== null && nombre(m, "usage_montant") + prixDesCredits(o, Math.ceil(manque / TRANCHE) * TRANCHE) > plafond) return "plafond";
  return null;
}

/**
 * Le clone ne lit plus et n'agit plus (toile, Main : « le clone qui attend ») : coupé par MEGGA, ou, paiement ouvert, incapable
 * de faire une tâche d'un crédit. Le tri, les tâches et les échéances attendent ; rien n'est perdu.
 */
export function arrete(m: Magasin): boolean {
  return m.reglage("coupe_megga") === "1" || attenteAvantTache(m, 1) !== null;
}

/** L'abonnement tel que la porte le rend (GET /paiement), sans rien de Stripe que le titulaire n'ait à voir. */
export function lire(m: Magasin) {
  const e = etat(m);
  const num = (k: string) => nombre(m, k) || null;
  const vivant = e === "essai" || e === "actif" || e === "impaye" || e === "pause";
  const offre = offreDe(m);
  return {
    etat: e,
    offre: e === "ancien" ? null : estPayante(offre) ? offre : null,
    rythme: vivant ? ((m.reglage("abo_rythme") as Rythme | null) ?? null) : null,
    devise: (m.reglage("abo_devise") as Devise | null) ?? null,
    debut: vivant ? num("abo_debut") : null,
    fin: vivant ? num("abo_fin") : null,
    finEssai: e === "essai" ? num("abo_fin_essai") : null,
    arret: vivant ? num("abo_arret") : null,
    impayeLe: e === "impaye" || e === "pause" ? num("abo_impaye_le") : null,
    // L'essai pris dans ce mode : un essai de test n'empêche pas un vrai essai.
    essaiPris: m.reglage("abo_essai_pris") === mode(m),
    // Un abonnement noté vivant dont la période est finie sans nouvelles de Stripe : la porte le relit.
    aRelire: ["essai", "actif", "impaye"].includes(m.reglage("abo_etat") ?? "") && m.reglage("abo_mode") === mode(m) && !!nombre(m, "abo_fin") && Date.now() > nombre(m, "abo_fin") + 10 * 60_000,
    attente: attenteAvantTache(m, 1),
    usage: {
      // Allumé ne se dit que pour un abonnement qui vit (un abonnement fini l'éteint au suivant).
      actif: m.reglage("usage_actif") === "1" && (e === "actif" || e === "impaye" || e === "pause"),
      /** Le plafond du mois en centimes, null : aucun. */
      plafond: plafondUsage(m),
      credits: nombre(m, "usage_credits"),
      montant: nombre(m, "usage_montant"),
    },
    achetes: nombre(m, "credits_achetes"),
    /** La fin de la période des crédits (le mois en cours d'un annuel), pour « jusqu'au … » ; null sans période. */
    periodeFin: e === "ancien" ? null : nombre(m, "periode_fin") || null,
    /** Le prix d'un crédit au-delà, en dixièmes de centime, pour l'offre qui vaut (null sans offre payante). */
    prixCredit: estPayante(offre) ? PRIX_CREDIT_MILLIEMES[offre] : null,
  };
}

/** Le plafond du mois de l'usage, en centimes ; null : aucun ; par défaut, le prix de l'abonnement au mois. */
function plafondUsage(m: Magasin): number | null {
  const v = m.reglage("usage_plafond");
  if (v === "aucun") return null;
  if (v && Number(v) > 0) return Number(v);
  const o = offreDe(m);
  return estPayante(o) ? PRIX[o].mois : null;
}

/**
 * Régler l'usage (toile, Forfait et crédits) : l'allumer ou l'éteindre, et le plafond du mois, choisi parmi ceux de l'offre
 * (dans la devise du titulaire ; null : aucun). Seulement pour un abonné.
 */
export function reglerUsage(m: Magasin, r: { actif?: boolean; plafond?: number | null }): void {
  m.titulaire;
  const e = etat(m);
  const o = offreDe(m);
  if (!estPayante(o) || (e !== "actif" && e !== "impaye" && e !== "pause")) throw new Error("usage : seulement pour un abonné");
  if (r.plafond !== undefined) {
    if (!PLAFONDS_USAGE[o].includes(r.plafond)) throw new Error("plafond invalide");
    m.poser("usage_plafond", r.plafond === null ? "aucun" : r.plafond * 100);
  }
  if (r.actif !== undefined) m.poser("usage_actif", r.actif ? 1 : 0);
  // Rallumé : un refus ou une panne d'avant n'empêche plus d'essayer.
  if (r.actif === true) {
    m.poser("usage_refuse_le", 0);
    m.poser("usage_panne_le", 0);
  }
}

/**
 * Un plafond de l'usage qui n'est pas dans la liste de l'offre (après un changement d'offre) : le plus haut de la nouvelle
 * liste qui reste sous l'ancien, jamais plus haut (le relever demande une preuve) ; sans un tel plafond, l'usage s'éteint
 * (à rallumer avec une preuve). L'accès offert n'y touche pas (l'usage ne vaut que pour un abonné).
 */
function ajusterPlafond(m: Magasin): void {
  const v = m.reglage("usage_plafond");
  const o = offreDe(m);
  if (!v || v === "aucun" || !estPayante(o) || etat(m) === "offert") return;
  const ancien = Number(v);
  const liste = PLAFONDS_USAGE[o].filter((x): x is number => x !== null).map((x) => x * 100);
  if (liste.includes(ancien)) return;
  const dessous = liste.filter((x) => x <= ancien);
  if (dessous.length) m.poser("usage_plafond", Math.max(...dessous));
  else {
    m.poser("usage_plafond", "");
    m.poser("usage_actif", 0);
  }
}

/**
 * Des crédits payés (un paquet, une tranche de l'usage), donnés une seule fois par facture : qu'elle soit vue au paiement ou par
 * son événement. Rend faux si la facture était déjà comptée.
 */
export function crediter(m: Magasin, facture: string, credits: number, genre: Genre, montant = 0): boolean {
  m.titulaire;
  if (!Number.isInteger(credits) || credits <= 0 || credits > 100_000) throw new Error("crédits invalides");
  const cle = `facture:${facture}`;
  if (m.compte("SELECT COUNT(*) AS n FROM credits_vus WHERE cle = ?", cle)) return false;
  m.sql("INSERT INTO credits_vus (cle, le) VALUES (?, ?)", cle, Date.now());
  m.periode();
  figerRemboursables(m);
  if (genre === "achat") {
    m.poser("credits_achetes", nombre(m, "credits_achetes") + credits);
    m.poser("credits_remboursables", nombre(m, "credits_remboursables") + credits);
  } else {
    m.poser("usage_credits", nombre(m, "usage_credits") + credits);
    m.poser("usage_montant", nombre(m, "usage_montant") + montant);
  }
  return true;
}

/**
 * Les crédits remboursables (conditions § 10) : la part des achetés que le titulaire n'a pas encore utilisée. Ils ne montent
 * qu'à un achat, et sont ramenés ici à ce qui reste vraiment avant tout ce qui donne des crédits (un achat, une tranche de
 * l'usage, une montée d'offre, un don, une recharge) : sans cela, une montée d'offre ou un don rendrait remboursables des
 * crédits déjà utilisés. La clôture (magasin.periode) n'en a pas besoin : elle ne fait que baisser les achetés, que ce compte
 * ne dépasse jamais. Le reste d'une tranche de l'usage n'en est jamais. À appeler après m.periode().
 */
export function figerRemboursables(m: Magasin): void {
  const r = nombre(m, "credits_remboursables");
  if (!r) return;
  const pris = Math.max(0, nombre(m, "credits_utilises") - nombre(m, "periode_inclus") - nombre(m, "recharges") - nombre(m, "credits_offerts"));
  const reste = Math.max(0, nombre(m, "credits_achetes") + nombre(m, "usage_credits") - pris);
  m.poser("credits_remboursables", Math.min(r, nombre(m, "credits_achetes"), reste));
}

/**
 * Pour cette facture, `total` crédits doivent avoir quitté les achetés : seul l'écart avec ce qui a déjà été retiré pour elle
 * part (au plus ce qu'il reste d'achetés). Rejoué, il ne retire rien de plus. Rend les crédits retirés.
 */
export function retirer(m: Magasin, facture: string, total: number): number {
  const cle = `retrait_${facture}`;
  const ecart = total - nombre(m, cle);
  if (ecart <= 0) return 0;
  m.periode();
  figerRemboursables(m);
  const achetes = nombre(m, "credits_achetes");
  m.poser("credits_achetes", Math.max(0, achetes - ecart));
  m.poser("credits_remboursables", Math.max(0, nombre(m, "credits_remboursables") - ecart));
  m.poser(cle, total);
  return Math.min(achetes, ecart);
}

/** Un paquet de crédits payé, relu chez Stripe : les montants en centimes, `rendu` par des avoirs. */
export type AchatPaye = { facture: string; credits: number; paye: number; rendu: number };
/**
 * Ce qui est dû sur une facture ; `rendu`, ce qui en était déjà rendu au moment du plan ; `cle` désigne cet avoir et lui seul ;
 * `essai` change la clé d'idempotence après un 5xx.
 */
export type LigneSolde = { facture: string; credits: number; montant: number; rendu: number; cle: string; essai: number };

const lirePlan = (m: Magasin) => JSON.parse(m.reglage("solde_plan") ?? "[]") as LigneSolde[];

/**
 * Le plan du remboursement à la suppression du compte : ce qui reste à rendre, facture par facture, de la plus récente à la plus
 * ancienne (les crédits se prennent des plus anciens aux plus récents). Les crédits quittent l'instance dans le même geste,
 * avant tout appel à Stripe : ni une tâche, ni une seconde suppression, ni une réponse perdue ne les fait servir ou rendre deux
 * fois. Le plan reste jusqu'à ce que chaque avoir soit passé ; rejoué, il ne compte que ce qui est neuf. `achats` : de la plus
 * récente à la plus ancienne ; un achat payé que l'instance n'avait pas encore compté l'est d'abord.
 */
export function planifierSolde(m: Magasin, achats: AchatPaye[]): LigneSolde[] {
  const plan = lirePlan(m);
  const enCours = new Set(plan.map((l) => l.facture));
  const neufs = achats.filter((a) => !enCours.has(a.facture));
  for (const a of neufs) {
    crediter(m, a.facture, a.credits, "achat");
    // Un avoir fait ailleurs (l'équipe, le tableau de bord) que l'instance n'a pas vu.
    if (a.paye > 0) retirer(m, a.facture, Math.min(a.credits, Math.ceil((a.credits * a.rendu) / a.paye)));
  }
  m.periode();
  figerRemboursables(m);
  // Le compte s'en va, ses crédits aussi : l'usage à la tranche ne doit plus prélever la carte si un avoir reste en panne.
  m.poser("usage_actif", 0);
  for (const a of neufs) {
    const deja = nombre(m, `retrait_${a.facture}`);
    const n = Math.min(nombre(m, "credits_remboursables"), a.credits - deja);
    if (n <= 0) continue;
    retirer(m, a.facture, deja + n);
    plan.push({ facture: a.facture, credits: n, montant: Math.max(0, Math.min(a.paye - a.rendu, Math.floor((a.paye * n) / a.credits))), rendu: a.rendu, cle: `solde-${deja + n}`, essai: 0 });
  }
  m.poser("solde_plan", JSON.stringify(plan));
  return plan;
}

/** Un avoir du plan : fini (passé, ou à vérifier à la main), ou tombé sur une erreur de Stripe (une autre clé au prochain essai). */
export function avancerSolde(m: Magasin, cle: string, facture: string, issue: "fini" | "panne"): void {
  const est = (l: LigneSolde) => l.facture === facture && l.cle === cle;
  const plan = lirePlan(m);
  m.poser("solde_plan", JSON.stringify(issue === "fini" ? plan.filter((l) => !est(l)) : plan.map((l) => (est(l) ? { ...l, essai: l.essai + 1 } : l))));
}

/**
 * L'usage (Q3) : les crédits épuisés d'un abonné, l'usage allumé, le clone continue en payant d'avance les tranches de 10
 * crédits qu'il lui faut, avec la carte de l'abonnement, sous le plafond du mois. Rend null si la tâche peut se faire, sinon ce
 * qui la fait attendre (le plafond, ou les crédits : usage éteint, paiement refusé, Stripe en panne).
 */
export async function payerUsage(m: Magasin, cout: number): Promise<Attente | null> {
  const e = etat(m);
  const o = offreDe(m);
  const client = m.reglage("abo_client");
  if (e !== "actif" || !estPayante(o) || m.reglage("usage_actif") !== "1" || !client || refusUsage(m)) return "credits";
  const manque = cout - m.jauge().reste;
  if (manque <= 0) return null;
  // Le plafond du jour atteint : la tâche ne se fera pas, rien n'est payé (le moteur le dit avant d'arriver ici).
  if (m.depenseDuJour().atteint) return "credits";
  const credits = Math.ceil(manque / TRANCHE) * TRANCHE;
  const montant = prixDesCredits(o, credits);
  const plafond = plafondUsage(m);
  if (plafond !== null && nombre(m, "usage_montant") + montant > plafond) {
    await alerter(m, "plafond");
    return "plafond";
  }
  // La clé de la tranche : la période, ce qui en est déjà payé, sa taille et le nombre de refus nets. Une panne (réponse perdue,
  // Stripe en délai) rejoue la même clé, sans payer deux fois ; un refus en prend une neuve (Stripe garde 24 h une réponse).
  const essai = nombre(m, "usage_essai");
  const cle = `clone-usage-${m.titulaire}-${m.reglage("periode")}-${nombre(m, "usage_montant")}-${credits}-${essai}`;
  try {
    const devise = ((m.reglage("abo_devise") as Devise | null) ?? "chf") as Devise;
    const f = await facturer(m.env, { client, moyen: await moyenDeLAbonnement(m), montant, devise, credits, genre: "usage", titulaire: m.titulaire, cle });
    crediter(m, f, credits, "usage", montant);
    m.poser("usage_refuse_le", 0);
    m.poser("usage_panne_le", 0);
    m.compter("tranches_usage");
    return null;
  } catch (x) {
    // Seul un refus de la banque est un refus (l'e-mail, un jour d'attente, une nouvelle clé). Une panne dont on sait que rien
    // n'a été pris prend une nouvelle clé ; une panne à l'issue inconnue garde la clé (rejouée, elle retombe sur le même
    // paiement). Une clé de Stripe refusée (401, 403, 404) est une panne de MEGGA : rien n'est dit au titulaire.
    const genre = x instanceof PaiementRefuse ? "refuse" : x instanceof PanneSansPrelevement ? "panne-sans-prelevement" : x instanceof PanneStripe ? "panne" : "erreur";
    console.log(JSON.stringify({ instance: "usage-non-paye", genre, statut: x instanceof PanneStripe ? x.statut : null }));
    if (genre === "refuse") {
      m.poser("usage_essai", essai + 1);
      m.poser("usage_refuse_le", Date.now());
      await alerter(m, "refus", montant);
    } else {
      if (genre === "panne-sans-prelevement") m.poser("usage_essai", essai + 1);
      m.poser("usage_panne_le", Date.now());
    }
    return "credits";
  }
}

/** La carte de l'abonnement : celle notée à la synchronisation, sinon relue chez Stripe (un abonnement noté avant ce suivi). */
async function moyenDeLAbonnement(m: Magasin): Promise<string | null> {
  const v = m.reglage("abo_moyen");
  if (v) return v;
  const id = m.reglage("abo_id");
  if (!id) return null;
  const { a } = await relireAbonnement(m.env, id).catch(() => ({ a: null }));
  if (a?.moyen) m.poser("abo_moyen", a.moyen);
  return a?.moyen ?? null;
}

/**
 * Ce que l'instance sait d'un abonnement en essai, pour la porte qui l'accorde :
 * - « paye » : elle le tient et il a déjà été payé. Des jours offerts chez Stripe le remettent en essai : ce n'en est pas un.
 * - « tenu » : elle le tient, son essai est déjà accordé.
 * - « premier » : le premier que ce titulaire présente dans ce mode, accordé ou refusé pour sa carte.
 * - « autre » : un second essai (une autre page de paiement ouverte en même temps, par exemple). Un seul par titulaire.
 * Un essai arrêté parce que le mois est plein n'est jamais noté ici. Un essai noté avant cette règle est celui que l'instance
 * tient ou a tenu. `noter` faux : lu seulement.
 */
export type EssaiPresente = "paye" | "tenu" | "premier" | "autre";
export function essaiPresente(m: Magasin, id: string, noter: boolean): EssaiPresente {
  const md = mode(m), cle = `abo_premier_essai_${md}`;
  const courant = m.reglage("abo_mode") === md ? m.reglage("abo_id") : null;
  const premier = m.reglage(cle) || (m.reglage("abo_essai_pris") === md ? courant : null) || id;
  if (noter) m.poser(cle, premier);
  if (courant === id && m.reglage("abo_etat") !== "sans") return m.reglage("abo_paye") === "1" ? "paye" : "tenu";
  return premier === id ? "premier" : "autre";
}

/** Ce que la porte dit avec l'abonnement : la facture refusée (montant, date), l'essai déjà pris (une carte déjà vue). */
export interface Precisions {
  facture?: { montant: number; devise: Devise; le: number };
  essaiPris?: boolean;
}

export type Resultat = { etat: Etat; offre: Offre; id: string | null; accepte: boolean };

/** Un événement déjà appliqué : l'état tel qu'il est, et si cet abonnement est celui que l'instance tient. */
export async function synchroniserDeja(m: Magasin, a: Abonnement): Promise<Resultat> {
  return resultat(m, m.reglage("abo_mode") === a.mode && m.reglage("abo_id") === a.id);
}

const resultat = (m: Magasin, accepte: boolean): Resultat => ({ etat: etat(m), offre: (m.reglage("offre") ?? "aucune") as Offre, id: m.reglage("abo_mode") === mode(m) ? m.reglage("abo_id") : null, accepte });

/**
 * Appliquer l'abonnement relu chez Stripe. Rejouable : seul ce qui change fait quelque chose. Un abonnement d'un autre mode,
 * ou un autre que celui qui vit déjà (un ancien qui finit, un doublon), n'est pas pris (accepte faux : la porte arrête le
 * doublon). L'ancienne période est d'abord close (offerts reportés), puis l'état est écrit, puis la nouvelle période s'ouvre.
 */
export async function synchroniser(m: Magasin, a: Abonnement, p: Precisions = {}): Promise<Resultat> {
  m.titulaire;
  const md = mode(m);
  if (md === "coupe" || a.mode !== md) return resultat(m, false);
  const memeMode = m.reglage("abo_mode") === md;
  const courant = memeMode ? m.reglage("abo_id") : null;
  const maintenant = Date.now();
  if (courant && courant !== a.id) {
    // L'abonnement de Stripe qui vit, accès offert ou non : un autre ne le remplace pas.
    const e = etatStripe(m, maintenant);
    if (e === "essai" || e === "actif" || e === "impaye" || e === "pause") return resultat(m, false);
  }
  // Deux relectures du même abonnement croisées : la plus ancienne ne revient jamais en arrière.
  if (courant === a.id && a.vu < nombre(m, "abo_vu")) return resultat(m, true);
  m.periode();
  if (courant !== a.id) {
    // Un nouvel abonnement : rien de l'ancien ne le suit (son paiement, son impayé, ses rappels, ni l'usage et son plafond,
    // qui se rallument avec une preuve d'identité).
    for (const c of ["abo_paye", "abo_impaye_le", "abo_refus", "abo_arret", "usage_actif", "usage_refuse_le"]) m.poser(c, 0);
    m.poser("usage_plafond", "");
  }
  // Une autre carte : un refus de l'usage n'attend plus.
  if ((a.moyen ?? "") !== (m.reglage("abo_moyen") ?? "")) m.poser("usage_refuse_le", 0);
  m.poser("abo_mode", md);
  m.poser("abo_vu", a.vu);
  m.poser("abo_id", a.id);
  m.poser("abo_client", a.client);
  m.poser("abo_etat", a.etat);
  m.poser("abo_offre", a.offre);
  m.poser("abo_rythme", a.rythme);
  m.poser("abo_devise", a.devise);
  m.poser("abo_debut", a.debut);
  m.poser("abo_fin", a.fin);
  m.poser("abo_fin_essai", a.finEssai ?? 0);
  m.poser("abo_arret", a.arret ?? 0);
  m.poser("abo_moyen", a.moyen ?? "");
  if (a.etat === "essai" || p.essaiPris) m.poser("abo_essai_pris", md);
  // Payé une fois, il le reste (une facture suivante en attente ne l'efface pas) ; « actif » seul n'en est pas la preuve.
  if (a.paye) m.poser("abo_paye", 1);

  // Un paiement refusé : daté au refus ; 14 jours plus tard, la pause. Jamais payé : la pause tout de suite.
  if (a.etat === "impaye") {
    if (!nombre(m, "abo_impaye_le")) {
      const le = p.facture?.le ?? maintenant;
      m.poser("abo_impaye_le", le);
      m.poser("abo_refus", p.facture ? somme(p.facture.montant, p.facture.devise) : offreEtPrix(m).prix);
      if (m.reglage("abo_paye") === "1") {
        await planifierUneFois(m, le + IMPAYE_JOURS * JOUR, { quoi: "pause", le });
        await envoyerService(m, () => courrielRefus(m, le));
      } else await envoyerService(m, () => courrielPause(m, le));
    }
  } else m.poser("abo_impaye_le", 0);

  // La bienvenue, au premier essai du titulaire (une seule fois, quel que soit le mode : un essai de test ne la redonne pas).
  if (a.etat === "essai" && courant !== a.id && m.reglage("bienvenue_envoyee") !== "1") {
    m.poser("bienvenue_envoyee", 1);
    const fin = a.finEssai ?? a.fin;
    await envoyerService(m, async () => ({ id: "n-bienvenue", prenom: (await m.prenom()) || undefined, agent: await agentCourriel(m), finEssai: dateCourriel(m, fin, false), lien: lienConsole(m, "logiciel") }));
  }

  // Les rappels : la fin de l'essai, 3 jours avant ; le renouvellement de l'annuel, 30 jours avant.
  if (a.etat === "essai" && !a.arret && a.finEssai && a.finEssai - RAPPEL_ESSAI_JOURS * JOUR > maintenant) await planifierUneFois(m, a.finEssai - RAPPEL_ESSAI_JOURS * JOUR, { quoi: "essai", fin: a.finEssai });
  if (a.etat === "actif" && a.rythme === "an" && !a.arret && a.fin - 30 * JOUR > maintenant) await planifierUneFois(m, a.fin - 30 * JOUR, { quoi: "renouvellement", fin: a.fin });

  recalculerOffre(m);
  ajusterPlafond(m);
  m.periode();
  noterInclus(m);
  // Plus d'attente : les échéances mises de côté (le point du jour, l'ingestion…) reprennent tout de suite.
  if (!arrete(m)) await reprendreEcheances(m);
  return resultat(m, true);
}

/**
 * L'accès offert par MEGGA (l'équipe, décision D du lot 3) : une offre sans paiement, posée par-dessus l'abonnement de Stripe
 * (qui reste tel quel), ou null pour la retirer ; l'abonnement, s'il y en a un, revaut alors.
 */
export async function offrir(m: Magasin, offre: Payante | null): Promise<Etat> {
  m.titulaire;
  m.periode();
  // L'instant de chaque accès offert ou retiré, quand il change vraiment : l'effacement à douze mois (src/porte/effacement-douze.ts)
  // refuse un compte dont l'accès a changé après la fin de son abonnement, l'annuaire ayant pu ne pas le voir.
  if (m.reglage("abo_offert") === null || m.reglage("abo_offert") !== (offre ?? "")) m.poser("abo_offert_le", Date.now());
  m.poser("abo_offert", offre ?? "");
  recalculerOffre(m);
  ajusterPlafond(m);
  m.periode();
  noterInclus(m);
  if (!arrete(m)) await reprendreEcheances(m);
  return etat(m);
}

/**
 * L'offre que lisent le moteur et l'annuaire (la réflexion approfondie, les tâches à la fois) : l'offerte, ou celle d'un
 * abonnement vivant ; sinon « aucune » (un paiement recoupé ensuite ne rend jamais l'offre d'un essai fini).
 */
function recalculerOffre(m: Magasin): void {
  if (!paiementOuvert(m)) return;
  const e = etat(m);
  m.poser("offre", e === "offert" || e === "essai" || e === "actif" || e === "impaye" ? offreDe(m) : "aucune");
}

/**
 * Les crédits compris de la période, notés pour le report des offerts et des achetés : une montée d'offre dans la même période
 * les relève ; ils ne baissent jamais pendant la période (un abonnement qui finit ne remet pas le compte à zéro).
 */
function noterInclus(m: Magasin): void {
  const i = inclus(m);
  if (i <= nombre(m, "periode_inclus")) return;
  figerRemboursables(m);
  m.poser("periode_inclus", i);
}

async function planifierUneFois(m: Magasin, quand: number, donnees: Record<string, unknown>): Promise<void> {
  const d = JSON.stringify(donnees);
  if (m.sql("SELECT 1 FROM echeances WHERE genre = 'abonnement' AND donnees = ?", d).length) return;
  await m.planifier("abonnement", quand, donnees);
}

export async function reprendreEcheances(m: Magasin): Promise<void> {
  const maintenant = Date.now();
  m.sql("UPDATE echeances SET quand = ?, donnees = json_remove(donnees, '$.attente') WHERE json_extract(donnees, '$.attente') = 1", maintenant);
  const prochaine = m.sql<{ q: number | null }>("SELECT MIN(quand) AS q FROM echeances")[0]?.q;
  const actuelle = await m.ctx.storage.getAlarm();
  if (prochaine && (!actuelle || prochaine < actuelle)) await m.ctx.storage.setAlarm(prochaine);
}

// ---------- Les alertes des crédits (toile, Mail-Credits-20, Mail-Credits-epuises, Mail-Plafond) ----------

/**
 * Prévenir un abonné, une fois par période : à 20 % des crédits restants, quand ils sont épuisés (sans l'usage allumé : il
 * continue), quand le plafond de l'usage est atteint, et quand un paiement de l'usage est refusé. Par e-mail ; l'avis de la
 * conversation dit le reste. Paiement ouvert seulement ; ni l'essai ni l'accès offert (acheter et l'usage leur sont fermés).
 */
export async function alerter(m: Magasin, quoi?: "plafond" | "refus", montant = 0): Promise<void> {
  if (!paiementOuvert(m)) return;
  const e = etat(m);
  if (e !== "actif") return;
  const periode = m.reglage("periode") ?? "";
  const fin = nombre(m, "periode_fin");
  const une = (cle: string) => {
    if (m.reglage(cle) === periode) return false;
    m.poser(cle, periode);
    return true;
  };
  const forfait = lienConsole(m, "forfait");
  const devise = (m.reglage("abo_devise") as Devise | null) ?? "chf";
  if (quoi === "plafond") {
    const p = plafondUsage(m);
    if (p !== null && une("alerte_plafond")) await envoyerService(m, async () => ({ id: "a-plafond", agent: await agentCourriel(m), plafond: somme(p, devise), fin: dateCourriel(m, fin, false), lien: forfait }));
    return;
  }
  if (quoi === "refus") {
    // Le paiement d'une tranche de l'usage refusé, sans la pause, qui ne vient pas d'ici.
    const le = Date.now();
    if (une("alerte_refus_usage")) await envoyerService(m, async () => ({ id: "a-usage", agent: await agentCourriel(m), montant: somme(montant, devise), date: dateCourriel(m, le), lien: forfait }));
    return;
  }
  const j = m.jauge();
  const total = j.inclus + j.recharges + j.offerts + j.achetes + j.usage;
  if (!total) return;
  const usage = m.reglage("usage_actif") === "1";
  if (j.reste <= 0) {
    if (!usage && une("alerte_epuises")) await envoyerService(m, async () => ({ id: "a-epuises", agent: await agentCourriel(m), fin: dateCourriel(m, fin, false), lien: forfait }));
    return;
  }
  // Le seuil sur tout ce qui reste (les achetés et les offerts compris) ; l'usage déjà allumé n'est pas reproposé.
  if (j.reste <= total * SEUIL_RESTE && une("alerte_20"))
    await envoyerService(m, () => ({ id: "a-reste", reste: j.reste, total, lien: forfait }));
}

// ---------- Les e-mails de l'abonnement (gabarit commun, d'après la toile) ----------

/** Un montant comme la maquette : « 199 CHF », « 9 900 CHF », « 0,60 CHF », « 42 € ». */
export function somme(centimes: number, devise: Devise): string {
  const entier = Math.floor(Math.abs(centimes) / 100);
  const reste = Math.abs(centimes) % 100;
  const n = `${centimes < 0 ? "-" : ""}${nombreFr(entier)}${reste ? `,${String(reste).padStart(2, "0")}` : ""}`;
  return devise === "chf" ? `${n} CHF` : `${n} €`;
}

const NOM_OFFRE: Record<Payante, string> = { plus: "Plus", pro: "Pro", ultra: "Ultra" };

function offreEtPrix(m: Magasin): { offre: string; prix: string } {
  const offre = m.reglage("abo_offre");
  const rythme = (m.reglage("abo_rythme") as Rythme | null) ?? "mois";
  const devise = (m.reglage("abo_devise") as Devise | null) ?? "chf";
  if (!estPayante(offre)) return { offre: "", prix: "" };
  return { offre: NOM_OFFRE[offre], prix: somme(PRIX[offre][rythme], devise) };
}

/** Les jours qui restent jusqu'à `fin`, au jour près (le rappel part 3 ou 30 jours avant ; une alarme en retard le dit juste). */
const joursAvant = (fin: number) => Math.max(1, Math.round((fin - Date.now()) / JOUR));

/** Le refus et la pause qu'il annonce, 14 jours plus tard (l'échéance « pause »), comme la toile (Mail-Paiement-refuse). */
const courrielRefus = async (m: Magasin, le: number) =>
  ({
    id: "a-refus",
    agent: await agentCourriel(m),
    montant: m.reglage("abo_refus") || offreEtPrix(m).prix,
    date: dateCourriel(m, le, false),
    datePause: dateCourriel(m, le + IMPAYE_JOURS * JOUR, false),
    lien: lienConsole(m, "forfait"),
  }) as const;

const courrielPause = async (m: Magasin, le: number) =>
  ({ id: "a-pause", agent: await agentCourriel(m), montant: m.reglage("abo_refus") || offreEtPrix(m).prix, date: dateCourriel(m, le, false), lien: lienConsole(m, "forfait") }) as const;

/** Une échéance « abonnement » : chaque rappel vérifie qu'il vaut encore (un paiement, une résiliation, une autre date). */
export async function echeance(m: Magasin, d: Record<string, unknown>): Promise<void> {
  const e = etat(m);
  if (d.quoi === "pause") {
    if (e !== "pause" || nombre(m, "abo_impaye_le") !== Number(d.le)) return;
    // L'annuaire de MEGGA voit la pause (la console de l'équipe) ; une panne n'empêche pas l'e-mail.
    // `sans_le` passe par la même constante que les deux autres écritures de `statut` : une pause veut dire qu'un
    // abonnement court, donc pas de date. Sans cela, une course avec une résiliation laisserait `pause` et une date
    // ensemble, et le moteur d'effacement prendrait pour parti un compte que l'annuaire déclare en pause.
    // Et jamais par-dessus un `sans` : une résiliation passée entre la lecture de l'échéance et cette écriture est plus
    // récente que la pause, et l'écraser perdrait sa date pour toujours.
    await m.env.ANNUAIRE.prepare(`UPDATE titulaires SET statut = 'pause', ${MAJ_SANS_LE} WHERE id = ? AND statut IS NOT 'sans'`)
      .bind(...valeursSansLe("pause", null, Date.now()), m.titulaire)
      .run()
      .catch(() => undefined);
    await envoyerService(m, () => courrielPause(m, Number(d.le)));
  } else if (d.quoi === "essai") {
    const fin = Number(d.fin);
    if (e !== "essai" || nombre(m, "abo_fin_essai") !== fin || nombre(m, "abo_arret")) return;
    // L'offre et son rythme (« Plus, au mois »), comme la toile (Mail-Essai).
    const rythme = (m.reglage("abo_rythme") as Rythme | null) ?? "mois";
    await envoyerService(m, () => ({ id: "a-essai", ...offreEtPrix(m), rythme, date: dateCourriel(m, fin, false), jours: joursAvant(fin), lien: lienConsole(m, "forfait") }));
  } else if (d.quoi === "renouvellement") {
    const fin = Number(d.fin);
    if (e !== "actif" || m.reglage("abo_rythme") !== "an" || nombre(m, "abo_fin") !== fin || nombre(m, "abo_arret")) return;
    // Seul l'annuel a ce rappel : son rythme est « an » (« Plus, à l'année », Mail-Renouvellement).
    await envoyerService(m, () => ({ id: "a-renouvellement", ...offreEtPrix(m), rythme: "an", date: dateCourriel(m, fin), jours: joursAvant(fin), lien: lienConsole(m, "forfait") }));
  }
}
