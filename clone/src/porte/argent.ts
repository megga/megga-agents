// L'argent d'un titulaire vu de l'équipe de MEGGA (lot 3 de l'audit, 3.6 ; toile v282, C-Clients, onglet Argent). La console
// de l'équipe appelle ces gestes avec la clé d'administration (routes /interne/admin/…, index.ts) ; elle décide qui peut les
// faire, garde le motif et l'accord de Thomas au-delà de 50, et note chaque geste à son journal. Ici :
//  - lire : l'abonnement et les crédits de l'instance, les factures de Stripe et leurs avoirs (en lecture, des nombres : ni
//    l'adresse publique d'une facture, ni rien de ce que la page de Stripe montre du titulaire) ;
//  - rembourser : un avoir de Stripe sur une facture payée, jamais au-delà de ce qui reste payé, une fois par clé (la clé est
//    gardée sur l'avoir : Stripe oublie la sienne après 24 heures) ; rembourser un achat de crédits retire ces crédits ;
//  - offrir des crédits : le geste commercial, des crédits qui ne périment pas, une fois par clé ;
//  - le portail : une session du portail de Stripe du titulaire, que l'équipe ouvre tout de suite (une session courte : elle
//    ne s'envoie pas).
// Jamais de prix changé, de facture effacée ni de TVA touchée (Q2).

import { ESSAI, OFFRES, PAQUETS, PAYANTES, PRIX, PRIX_CREDIT_MILLIEMES } from "../../commun/offres";
import type { Env } from "../env";
import { instanceDe } from "./instances";
import { console_, fiche, idsDe, RefusPaiement } from "./paiement";
import { configurationPortail, modePaiement, ouAbsent, PanneStripe, stripe } from "./stripe";

/** Les crédits que l'équipe peut offrir d'un geste (toile : 50, 100 ou 500). */
export const CREDITS_OFFERTS = [50, 100, 500] as const;

/** Les avoirs que fait le clone : leur libellé est le sien. */
const AVOIRS_DU_CLONE = new Set(["clone-annuel", "clone-doublon", "clone-remboursement", "clone-solde"]);

/** Les motifs de la toile qui peuvent se lire sur l'avoir du titulaire ; un autre motif reste à MEGGA. */
const MOTIFS_LISIBLES = new Set(["Double prélèvement", "Erreur de notre part", "Rétractation"]);

/** Un avoir de Stripe sur une facture : son montant, sa date, son motif (celui de l'équipe, ou celui du remboursement automatique). */
export type Avoir = { id: string; montant: number; le: number; motif: string | null };

/** Une facture du titulaire, telle que l'équipe la lit : payée, ou refusée par la banque. */
export type Facture = {
  id: string;
  numero: string | null;
  /** En centimes : ce qui a été payé, ou ce qui était dû pour une facture refusée. */
  montant: number;
  devise: "chf" | "eur";
  etat: "payee" | "refusee";
  /** Le paiement, ou la facture refusée, en millisecondes. */
  le: number;
  /** Des crédits achetés (un paquet), sinon null (l'abonnement). */
  credits: number | null;
  /** Ce qui a déjà été rendu, en centimes. */
  rembourse: number;
  avoirs: Avoir[];
};

type ObjetFacture = {
  id: string;
  number?: string | null;
  status?: string;
  amount_paid?: number;
  amount_due?: number;
  post_payment_credit_notes_amount?: number;
  currency?: string;
  created?: number;
  attempt_count?: number;
  status_transitions?: { paid_at?: number | null };
  metadata?: Record<string, string>;
  customer?: string | null;
};

type ObjetAvoir = {
  id: string;
  invoice?: string | { id: string } | null;
  amount?: number;
  created?: number;
  status?: string;
  metadata?: Record<string, string>;
  lines?: { data?: { description?: string | null }[] };
};

const ms = (x: number | null | undefined) => (typeof x === "number" && x > 0 ? x * 1000 : 0);

/**
 * Les factures lisibles par l'équipe : payées (un montant), ou refusées par la banque (une tentative au moins), les 24 plus
 * récentes. Les brouillons, les factures annulées (un achat de crédits refusé), celles à zéro (l'essai) et les tranches de
 * l'usage (10 crédits chacune, des dizaines par mois : elles cacheraient l'abonnement) ne s'affichent pas.
 */
export function lireFactures(factures: ObjetFacture[], avoirs: ObjetAvoir[]): Facture[] {
  const parFacture = new Map<string, Avoir[]>();
  for (const a of avoirs) {
    const f = typeof a.invoice === "string" ? a.invoice : a.invoice?.id;
    if (!f || a.status === "void") continue;
    // Le motif de l'équipe, sinon le libellé d'un avoir du clone (« Mois non commencés ») ; jamais un texte libre écrit dans le
    // tableau de bord de Stripe (le mémo, le libellé d'un avoir fait à la main).
    const motif = a.metadata?.motif || (AVOIRS_DU_CLONE.has(a.metadata?.usage ?? "") ? a.lines?.data?.[0]?.description : null) || null;
    parFacture.set(f, [...(parFacture.get(f) ?? []), { id: a.id, montant: a.amount ?? 0, le: ms(a.created), motif }]);
  }
  const l: Facture[] = [];
  for (const f of factures) {
    const devise = f.currency === "chf" ? "chf" : f.currency === "eur" ? "eur" : null;
    if (!devise) continue;
    const payee = f.status === "paid" && (f.amount_paid ?? 0) > 0;
    const refusee = (f.status === "open" || f.status === "uncollectible") && (f.attempt_count ?? 0) > 0 && (f.amount_due ?? 0) > 0;
    if (!payee && !refusee) continue;
    if (f.metadata?.usage === "clone-credits" && f.metadata.genre === "usage") continue;
    const credits = f.metadata?.usage === "clone-credits" ? Number(f.metadata.credits) : NaN;
    l.push({
      id: f.id,
      numero: f.number ?? null,
      montant: payee ? f.amount_paid! : f.amount_due!,
      devise,
      etat: payee ? "payee" : "refusee",
      le: (payee ? ms(f.status_transitions?.paid_at) : 0) || ms(f.created),
      credits: Number.isInteger(credits) && credits > 0 ? credits : null,
      rembourse: f.post_payment_credit_notes_amount ?? 0,
      avoirs: (parFacture.get(f.id) ?? []).sort((x, y) => x.le - y.le),
    });
  }
  return l.sort((x, y) => y.le - x.le).slice(0, 24);
}

/** Une liste de Stripe, les plus récents d'abord : trois pages de cent au plus. */
async function pages<T extends { id: string }>(env: Env, chemin: string, filtre: Record<string, string>, max = 3): Promise<T[]> {
  const tout: T[] = [];
  let apres: string | undefined;
  for (let i = 0; i < max; i++) {
    const p = await stripe<{ data: T[]; has_more?: boolean }>(env, "GET", chemin, { ...filtre, limit: 100, starting_after: apres });
    tout.push(...p.data);
    if (!p.has_more || !p.data.length) break;
    apres = p.data[p.data.length - 1].id;
  }
  return tout;
}

/**
 * L'argent d'un titulaire : le mode du paiement, l'abonnement et les crédits de l'instance (sa jauge), et ses factures chez
 * Stripe (les 24 dernières qu'il lit, avec leurs avoirs). null : titulaire introuvable. Les factures valent null quand Stripe ne répond
 * pas (le reste se lit quand même), une liste vide sans client de Stripe dans le mode du titulaire.
 */
export async function lire(env: Env, titulaire: string) {
  const f = await fiche(env, titulaire);
  if (!f) return null;
  const mode = modePaiement(env, f.id);
  const moi = await instanceDe(env, f.id, f.zone);
  const abonnement = await moi.abonnement();
  const { client, abonnement: sub } = idsDe(env, f);
  let factures: Facture[] | null = [];
  if (mode !== "coupe" && client) {
    try {
      // Les factures de l'abonnement en cours et les paquets achetés, lus à part : des centaines de tranches de l'usage ne les
      // cachent jamais. La recherche des paquets (index de Stripe, en retard d'une minute au plus) complète la liste du client.
      const [fs, as, ab, paquets] = await Promise.all([
        pages<ObjetFacture>(env, "/v1/invoices", { customer: client }),
        pages<ObjetAvoir>(env, "/v1/credit_notes", { customer: client }),
        sub ? pages<ObjetFacture>(env, "/v1/invoices", { subscription: sub }, 1) : Promise.resolve([]),
        stripe<{ data: ObjetFacture[] }>(env, "GET", "/v1/invoices/search", { query: `customer:"${client}" AND metadata["genre"]:"achat"`, limit: 100 }).then(
          (r) => r.data,
          (e) => {
            if (!(e instanceof PanneStripe)) throw e;
            console.log(JSON.stringify({ porte: "argent-recherche-en-panne", statut: e.statut }));
            return [] as ObjetFacture[];
          },
        ),
      ]);
      const vues = new Set<string>();
      const toutes = [...fs, ...ab, ...paquets].filter((x) => (vues.has(x.id) ? false : (vues.add(x.id), true)));
      factures = lireFactures(toutes, as);
    } catch (e) {
      if (!(e instanceof PanneStripe)) throw e;
      console.log(JSON.stringify({ porte: "argent-factures-en-panne", statut: e.statut }));
      factures = null;
    }
  }
  return { titulaire: f.id, pays: f.pays, paiement: mode, stripe: mode !== "coupe" && !!client, abonnement, factures };
}

const FACTURE = /^in_\w{1,200}$/;
const CLE = /^[\w-]{16,80}$/;

/**
 * Rembourser une facture payée (Q2 : toujours par un avoir de Stripe, motif obligatoire). Le montant en centimes, jamais
 * au-delà de ce qui reste payé ; la clé du geste (une par demande de la console) fait d'un geste rejoué le même avoir. Le motif
 * de l'équipe est gardé dans les métadonnées ; l'avoir du titulaire ne lit qu'un des motifs de la toile, sinon
 * « Remboursement ». L'accord de Thomas au-delà de 50 est vérifié par la console, avant.
 */
export async function rembourser(env: Env, c: Record<string, unknown>) {
  const titulaire = typeof c.titulaire === "string" ? c.titulaire.trim().slice(0, 64) : "";
  const facture = typeof c.facture === "string" && FACTURE.test(c.facture) ? c.facture : null;
  const montant = c.montant;
  const motif = typeof c.motif === "string" ? c.motif.trim() : "";
  if (!titulaire) throw new RefusPaiement("titulaire attendu");
  if (!facture) throw new RefusPaiement("facture attendue");
  if (typeof montant !== "number" || !Number.isInteger(montant) || montant <= 0 || montant > 100_000_000) throw new RefusPaiement("montant : des centimes");
  if (!motif || motif.length > 200) throw new RefusPaiement("motif attendu");
  if (typeof c.cle !== "string" || !CLE.test(c.cle)) throw new RefusPaiement("cle : la clé du remboursement", 400, { champ: "cle" });
  const f = await fiche(env, titulaire);
  if (!f) throw new RefusPaiement("titulaire introuvable", 404);
  if (modePaiement(env, f.id) === "coupe") throw new RefusPaiement("paiement fermé", 409);
  const { client } = idsDe(env, f);
  const lue = client ? await ouAbsent(() => stripe<ObjetFacture>(env, "GET", `/v1/invoices/${encodeURIComponent(facture)}`)) : null;
  // Une facture d'un autre client (d'un autre titulaire, ou d'une agence sur le même compte) n'existe pas ici.
  if (!lue || lue.customer !== client) throw new RefusPaiement("facture introuvable", 404);
  const devise = lue.currency === "chf" ? "chf" : "eur";
  // La même demande rejouée (une réponse perdue, une demande accordée le lendemain) : l'avoir déjà fait sous cette clé, gardée
  // sur l'avoir, et non un second (la clé d'idempotence de Stripe ne vit que 24 heures).
  const parCle = async () => (await stripe<{ data: ObjetAvoir[] }>(env, "GET", "/v1/credit_notes", { invoice: facture, limit: 100 })).data.find((n) => n.status !== "void" && n.metadata?.cle === c.cle);
  const deja = await parCle();
  if (deja) {
    await retirerCredits(env, f, lue, Math.max(lue.post_payment_credit_notes_amount ?? 0, deja.amount ?? 0));
    return { avoir: deja.id, montant: deja.amount ?? montant, devise, le: ms(deja.created) || Date.now() };
  }
  if (lue.status !== "paid") throw new RefusPaiement("facture non payée", 409);
  const libre = (lue.amount_paid ?? 0) - (lue.post_payment_credit_notes_amount ?? 0);
  if (montant > libre) throw new RefusPaiement("montant au-delà du payé", 409, { reste: Math.max(0, libre) });
  let avoir: { id: string; created?: number };
  try {
    avoir = await stripe<{ id: string; created?: number }>(
      env,
      "POST",
      "/v1/credit_notes",
      {
        invoice: facture,
        "lines[0][type]": "custom_line_item",
        "lines[0][description]": MOTIFS_LISIBLES.has(motif) ? motif : "Remboursement",
        "lines[0][quantity]": 1,
        "lines[0][unit_amount]": montant,
        refund_amount: montant,
        ...(motif === "Double prélèvement" ? { reason: "duplicate" } : {}),
        "metadata[usage]": "clone-remboursement",
        "metadata[motif]": motif,
        "metadata[cle]": c.cle,
      },
      `clone-avoir-equipe-${c.cle}`,
    );
  } catch (e) {
    if (!(e instanceof PanneStripe)) throw e;
    // 409 : la même clé encore en cours chez Stripe (un double envoi) : l'avoir fait sous cette clé, s'il est là ; sinon une
    // panne à refaire (502), jamais un refus qui ferait recommencer avec une autre clé.
    if (e.statut === 409) {
      const fait = await parCle();
      if (!fait) throw e;
      await retirerCredits(env, f, lue, await renduApres(env, lue, fait.amount ?? montant));
      return { avoir: fait.id, montant: fait.amount ?? montant, devise, le: ms(fait.created) || Date.now() };
    }
    // Stripe refuse l'avoir (un remboursement fait ailleurs, un litige, une autre demande juste avant) : un refus, pas une panne.
    if (e.statut >= 400 && e.statut < 500 && ![401, 403, 429].includes(e.statut)) throw new RefusPaiement("remboursement refusé par Stripe", 409);
    throw e;
  }
  await retirerCredits(env, f, lue, await renduApres(env, lue, montant));
  return { avoir: avoir.id, montant, devise, le: ms(avoir.created) || Date.now() };
}

/**
 * Tout ce qui a été rendu d'une facture après un nouvel avoir : la facture relue (deux remboursements au même instant, l'une des
 * deux relectures voit les deux avoirs), au moins ce qu'on savait avant plus cet avoir. Pour une facture de crédits seulement.
 */
async function renduApres(env: Env, lue: ObjetFacture, montant: number): Promise<number> {
  const avant = (lue.post_payment_credit_notes_amount ?? 0) + montant;
  if (lue.metadata?.usage !== "clone-credits" || lue.metadata.genre === "usage") return avant;
  const relue = await ouAbsent(() => stripe<ObjetFacture>(env, "GET", `/v1/invoices/${encodeURIComponent(lue.id)}`)).catch(() => {
    // Le remboursement est fait : le retrait se fait sur ce qu'on sait ; la même demande rejouée le recompte sur la facture lue.
    console.log(JSON.stringify({ porte: "argent-relecture-en-panne" }));
    return null;
  });
  return Math.max(avant, relue?.post_payment_credit_notes_amount ?? 0);
}

/**
 * Un achat de crédits remboursé : la part remboursée de ces crédits quitte les achetés (au plus ce qu'il en reste). La part se
 * compte sur tout ce qui a été rendu de la facture (`rendu`, en centimes), arrondie une seule fois ; l'instance ne retire que
 * l'écart avec ce qu'elle a déjà retiré pour cette facture. Les crédits de l'abonnement et ceux de l'usage ne se retirent pas.
 */
async function retirerCredits(env: Env, f: { id: string; zone: string }, lue: ObjetFacture, rendu: number): Promise<void> {
  if (lue.metadata?.usage !== "clone-credits" || lue.metadata.genre === "usage") return;
  const credits = Number(lue.metadata.credits);
  const paye = lue.amount_paid ?? 0;
  if (!Number.isInteger(credits) || credits <= 0 || paye <= 0) return;
  await (await instanceDe(env, f.id, f.zone)).retirerAchetes(lue.id, Math.min(credits, Math.ceil((credits * Math.min(rendu, paye)) / paye)));
}

/**
 * Offrir des crédits (le geste commercial de la toile) : 50, 100 ou 500, qui ne périment pas et servent après ceux du mois ;
 * une fois par clé (une par fenêtre de la console). Rend la jauge relue et si le don est nouveau.
 */
export async function offrir(env: Env, c: Record<string, unknown>) {
  const titulaire = typeof c.titulaire === "string" ? c.titulaire.trim().slice(0, 64) : "";
  if (!titulaire) throw new RefusPaiement("titulaire attendu");
  const credits = c.credits;
  if (!CREDITS_OFFERTS.includes(credits as (typeof CREDITS_OFFERTS)[number])) throw new RefusPaiement("crédits : 50, 100 ou 500");
  if (typeof c.cle !== "string" || !CLE.test(c.cle)) throw new RefusPaiement("cle : la clé du don", 400, { champ: "cle" });
  const f = await fiche(env, titulaire);
  if (!f) throw new RefusPaiement("titulaire introuvable", 404);
  return (await instanceDe(env, f.id, f.zone)).offrirCreditsEquipe(c.cle, credits as number);
}

/** Une session du portail de Stripe du titulaire (sa carte, ses factures, son offre), que l'équipe ouvre tout de suite. */
export async function portail(env: Env, titulaire: string): Promise<{ url: string }> {
  const f = await fiche(env, titulaire);
  if (!f) throw new RefusPaiement("titulaire introuvable", 404);
  if (modePaiement(env, f.id) === "coupe") throw new RefusPaiement("paiement fermé", 409);
  const { client } = idsDe(env, f);
  if (!client) throw new RefusPaiement("aucun abonnement", 409);
  const s = await stripe<{ url: string }>(env, "POST", "/v1/billing_portal/sessions", {
    customer: client,
    configuration: await configurationPortail(env),
    return_url: `${console_(env)}/clone/reglages/forfait`,
    locale: "fr",
  });
  return { url: s.url };
}

/** La grille des clones pour la page Argent de la console (Forfaits) : la source unique reste commun/offres.ts. */
export function grille() {
  return {
    prix: PRIX,
    credits: Object.fromEntries(PAYANTES.map((o) => [o, OFFRES[o].credits])),
    essai: { jours: ESSAI.jours, credits: ESSAI.credits },
    prixCredit: PRIX_CREDIT_MILLIEMES,
    paquets: [...PAQUETS],
  };
}
