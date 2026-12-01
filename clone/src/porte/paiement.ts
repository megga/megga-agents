// Le paiement du clone, côté porte (lot 3 de l'audit, B2) : l'essai et l'abonnement par Stripe Checkout, le portail de Stripe
// pour la carte, les factures, le changement d'offre et la résiliation, la facture à payer d'un impayé, et les événements de
// Stripe, relus puis appliqués à l'instance du titulaire.
//
// La porte tient seule la clé de Stripe (décision B) ; la console n'a aucun secret de plus. Payer avec la carte enregistrée
// (« Commencer maintenant ») et ouvrir le portail (qui donne la main sur la carte) demandent une preuve d'identité récente,
// comme au plancher (Q6 de l'audit) ; Checkout et la facture à payer se règlent sur la page de Stripe, carte en main.

import { cleDePrix, deviseDuPays, ESSAI, estPayante, estRythme, PRIX, type Payante, type Rythme } from "../../commun/offres";
import type { Env } from "../env";
import type { Titulaire } from "../titulaire/instance";
import { hmac } from "../titulaire/chiffrement";
import { instanceDe } from "./instances";
import * as parrainage from "./parrainage";
import { type Session, preuveRecente } from "./session";
import { type Abonnement, configurationPortail, modePaiement, moisApres, type ObjetAbonnement, PanneStripe, prixDe, relireAbonnement, resteAnnuel, stripe } from "./stripe";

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

type Fiche = { id: string; zone: string; pays: string; empreinte_courriel: string; stripe_client: string | null; abonnement: string | null };

const fiche = (env: Env, titulaire: string) =>
  env.ANNUAIRE.prepare("SELECT id, zone, pays, empreinte_courriel, stripe_client, abonnement FROM titulaires WHERE id = ? AND etat = 'actif'").bind(titulaire).first<Fiche>();

const ficheDuClient = (env: Env, client: string) =>
  env.ANNUAIRE.prepare("SELECT id, zone, pays, empreinte_courriel, stripe_client, abonnement FROM titulaires WHERE stripe_client = ? AND etat = 'actif'").bind(client).first<Fiche>();

const ouvert = (env: Env) => {
  if (modePaiement(env) === "coupe") throw new RefusPaiement("paiement fermé", 409);
};

const console_ = (env: Env) => (env.ADRESSE_CONSOLE ?? "https://app.megga.ai").replace(/\/+$/, "");

/** L'essai encore possible pour cette personne : jamais pris sur cette instance, ni par cette adresse ailleurs. */
async function essaiPossible(env: Env, f: Fiche, essaiPris: boolean): Promise<boolean> {
  if (essaiPris) return false;
  return !(await env.ANNUAIRE.prepare("SELECT 1 FROM essais WHERE empreinte = ? AND titulaire != ?").bind(f.empreinte_courriel, f.id).first());
}

/** Ce que la console montre : l'état, les prix dans la devise du titulaire, l'essai encore possible. */
export async function etat(env: Env, titulaire: string, moi: DurableObjectStub<Titulaire>) {
  const f = await fiche(env, titulaire);
  if (!f) throw new RefusPaiement("titulaire introuvable", 404);
  const ab = await moi.abonnement();
  const devise = deviseDuPays(f.pays);
  return {
    paiement: modePaiement(env),
    ...ab,
    devise: ab.devise ?? devise,
    essaiPossible: modePaiement(env) !== "coupe" && (await essaiPossible(env, f, ab.essaiPris)),
    essai: ESSAI,
    // Le choix « je demande que le service commence tout de suite » (conditions § 10) : dans l'UE et l'EEE, sans essai.
    renonciation: f.pays.toUpperCase() !== "CH",
    prix: Object.fromEntries((Object.keys(PRIX) as Payante[]).map((o) => [o, PRIX[o]])),
  };
}

/** Le client du titulaire chez Stripe, créé une fois (avec son adresse : Stripe y envoie ses reçus et ses factures). */
async function client(env: Env, f: Fiche, moi: DurableObjectStub<Titulaire>): Promise<string> {
  if (f.stripe_client) return f.stripe_client;
  const c = await stripe<{ id: string }>(env, "POST", "/v1/customers", { email: await moi.adressePaiement(), "metadata[titulaire]": f.id, "preferred_locales[0]": "fr" }, `clone-client-${f.id}`);
  await env.ANNUAIRE.prepare("UPDATE titulaires SET stripe_client = ? WHERE id = ? AND stripe_client IS NULL").bind(c.id, f.id).run();
  return (await fiche(env, f.id))?.stripe_client ?? c.id;
}

/**
 * Commencer : la page de paiement de Stripe, avec l'essai de 14 jours s'il est encore possible (rien n'est prélevé pendant
 * l'essai), sinon l'abonnement tout de suite ; dans l'UE, sans essai, la demande de commencer tout de suite est exigée.
 */
export async function commencer(env: Env, titulaire: string, moi: DurableObjectStub<Titulaire>, c: Record<string, unknown>): Promise<{ url: string; essai: boolean }> {
  ouvert(env);
  if (!estPayante(c.offre)) throw new RefusPaiement("offre : plus, pro ou ultra");
  if (!estRythme(c.rythme)) throw new RefusPaiement("rythme : mois ou an");
  const offre: Payante = c.offre, rythme: Rythme = c.rythme;
  const f = await fiche(env, titulaire);
  if (!f) throw new RefusPaiement("titulaire introuvable", 404);
  const ab = await moi.abonnement();
  if (ab.etat !== "sans") throw new RefusPaiement("abonnement déjà en cours", 409);
  const essai = await essaiPossible(env, f, ab.essaiPris);
  const renonciation = c.tout_de_suite === true;
  if (!essai && f.pays.toUpperCase() !== "CH" && !renonciation) throw new RefusPaiement("accord attendu : commencer tout de suite", 400, { champ: "tout_de_suite" });
  const depuis = c.depuis === "forfait" ? "/clone/reglages/forfait" : "/clone/essai";
  const prix = await prixDe(env, cleDePrix(offre, rythme, deviseDuPays(f.pays)));
  const s = await stripe<{ url: string }>(env, "POST", "/v1/checkout/sessions", {
    mode: "subscription",
    customer: await client(env, f, moi),
    client_reference_id: f.id,
    locale: "fr",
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

/**
 * L'abonnement relu chez Stripe, appliqué à l'instance puis recopié dans l'annuaire (offre, statut, client, abonnement).
 * L'essai est noté (l'adresse et la carte) ; une carte qui a déjà servi à l'essai d'un autre titulaire termine celui-ci tout de
 * suite : il paie dès aujourd'hui.
 */
async function appliquer(env: Env, f: Fiche, a: Abonnement, evenement: string, facture?: { montant: number; devise: "chf" | "eur"; le: number }) {
  if (a.etat === "essai") {
    const maintenant = Date.now();
    await env.ANNUAIRE.prepare("INSERT OR IGNORE INTO essais (empreinte, genre, titulaire, le) VALUES (?, 'courriel', ?, ?)").bind(f.empreinte_courriel, f.id, maintenant).run();
    if (a.moyen) {
      const pm = await stripe<{ card?: { fingerprint?: string } }>(env, "GET", `/v1/payment_methods/${encodeURIComponent(a.moyen)}`);
      const empreinte = pm.card?.fingerprint ? await hmac(env.CLE_ANNUAIRE, `carte:${pm.card.fingerprint}`) : null;
      if (empreinte) {
        await env.ANNUAIRE.prepare("INSERT OR IGNORE INTO essais (empreinte, genre, titulaire, le) VALUES (?, 'carte', ?, ?)").bind(empreinte, f.id, maintenant).run();
        const deja = await env.ANNUAIRE.prepare("SELECT titulaire FROM essais WHERE empreinte = ?").bind(empreinte).first<{ titulaire: string }>();
        if (deja && deja.titulaire !== f.id) {
          await stripe(env, "POST", `/v1/subscriptions/${encodeURIComponent(a.id)}`, { trial_end: "now", proration_behavior: "none" }, `clone-essai-repris-${a.id}`);
          const relu = (await relireAbonnement(env, a.id)).a;
          if (relu) a = relu;
        }
      }
    }
  }
  const moi = await instanceDe(env, f.id, f.zone);
  const r = await moi.synchroniserAbonnement(evenement, a, facture);
  await env.ANNUAIRE.prepare("UPDATE titulaires SET offre = ?, statut = ?, stripe_client = COALESCE(stripe_client, ?), abonnement = ? WHERE id = ?")
    .bind(r.offre ?? "aucune", r.etat, a.client, a.id, f.id)
    .run();
  return r;
}

/** Le retour de la page de paiement : l'abonnement relu tout de suite, sans attendre l'événement de Stripe. */
export async function retour(env: Env, titulaire: string, c: Record<string, unknown>) {
  ouvert(env);
  const id = typeof c.session === "string" && /^cs_[\w]{1,200}$/.test(c.session) ? c.session : null;
  if (!id) throw new RefusPaiement("session attendue");
  const s = await stripe<{ client_reference_id?: string | null; subscription?: string | { id: string } | null }>(env, "GET", `/v1/checkout/sessions/${id}`);
  if (s.client_reference_id !== titulaire) throw new RefusPaiement("session introuvable", 404);
  const f = await fiche(env, titulaire);
  if (!f) throw new RefusPaiement("titulaire introuvable", 404);
  const sub = typeof s.subscription === "string" ? s.subscription : s.subscription?.id;
  if (!sub) return { etat: "sans" };
  const { a } = await relireAbonnement(env, sub);
  if (!a) throw new RefusPaiement("abonnement introuvable", 404);
  return appliquer(env, f, a, `relu:${crypto.randomUUID()}`);
}

/** « Commencer maintenant » : l'essai finit, le premier mois se paie avec la carte enregistrée. Preuve d'identité exigée. */
export async function maintenant(env: Env, titulaire: string, session: Session) {
  ouvert(env);
  if (!preuveRecente(session)) throw new RefusPaiement("preuve d'identité attendue", 403, { preuve: true });
  const f = await fiche(env, titulaire);
  if (!f?.abonnement) throw new RefusPaiement("aucun essai en cours", 409);
  const { a } = await relireAbonnement(env, f.abonnement);
  if (!a || a.etat !== "essai") throw new RefusPaiement("aucun essai en cours", 409);
  await stripe(env, "POST", `/v1/subscriptions/${encodeURIComponent(a.id)}`, { trial_end: "now", proration_behavior: "none" }, `clone-maintenant-${a.id}`);
  const relu = (await relireAbonnement(env, a.id)).a;
  if (!relu) throw new RefusPaiement("abonnement introuvable", 404);
  return appliquer(env, f, relu, `relu:${crypto.randomUUID()}`);
}

/**
 * Le portail de Stripe : la carte, les factures, le changement d'offre (une hausse au prorata tout de suite, une baisse et le
 * passage au mensuel au renouvellement, réglés dans la configuration du portail) et la résiliation. Preuve d'identité exigée :
 * le portail donne la main sur la carte.
 */
export async function portail(env: Env, titulaire: string, session: Session, c: Record<string, unknown>): Promise<{ url: string }> {
  ouvert(env);
  if (!preuveRecente(session)) throw new RefusPaiement("preuve d'identité attendue", 403, { preuve: true });
  const f = await fiche(env, titulaire);
  if (!f?.stripe_client) throw new RefusPaiement("aucun abonnement", 409);
  const p: Record<string, string | number> = {
    customer: f.stripe_client,
    configuration: await configurationPortail(env),
    return_url: `${console_(env)}/clone/reglages/forfait`,
    locale: "fr",
  };
  if (c.flux !== undefined) {
    if (!f.abonnement) throw new RefusPaiement("aucun abonnement", 409);
    if (c.flux === "carte") p["flow_data[type]"] = "payment_method_update";
    else if (c.flux === "resilier") {
      p["flow_data[type]"] = "subscription_cancel";
      p["flow_data[subscription_cancel][subscription]"] = f.abonnement;
    } else if (c.flux === "changer") {
      if (!estPayante(c.offre) || !estRythme(c.rythme)) throw new RefusPaiement("offre et rythme attendus");
      const { brut } = await relireAbonnement(env, f.abonnement);
      const ligne = brut.items?.data?.[0]?.id;
      if (!ligne) throw new RefusPaiement("abonnement introuvable", 404);
      const prix = await prixDe(env, cleDePrix(c.offre, c.rythme, deviseDuPays(f.pays)));
      p["flow_data[type]"] = "subscription_update_confirm";
      p["flow_data[subscription_update_confirm][subscription]"] = f.abonnement;
      p["flow_data[subscription_update_confirm][items][0][id]"] = ligne;
      p["flow_data[subscription_update_confirm][items][0][price]"] = prix.id;
      p["flow_data[subscription_update_confirm][items][0][quantity]"] = 1;
    } else throw new RefusPaiement("flux : carte, resilier ou changer");
  }
  return { url: (await stripe<{ url: string }>(env, "POST", "/v1/billing_portal/sessions", p)).url };
}

/** La facture à payer d'un impayé, sur la page de Stripe. */
export async function facture(env: Env, titulaire: string): Promise<{ url: string }> {
  ouvert(env);
  const f = await fiche(env, titulaire);
  if (!f?.abonnement) throw new RefusPaiement("aucune facture à payer", 404);
  const l = await stripe<{ data: { hosted_invoice_url?: string | null }[] }>(env, "GET", "/v1/invoices", { subscription: f.abonnement, status: "open", limit: 1 });
  const url = l.data[0]?.hosted_invoice_url;
  if (!url) throw new RefusPaiement("aucune facture à payer", 404);
  return { url };
}

/**
 * Le remboursement d'un annuel qui s'arrête (conditions § 10, décision F) : un avoir sur la facture de l'année, du montant payé
 * moins les mois commencés au prix mensuel, remboursé sur la carte. Une seule fois par abonnement (clé d'idempotence).
 */
async function rembourserAnnuel(env: Env, a: Abonnement, brut: ObjetAbonnement, arret: number): Promise<number> {
  if (a.rythme !== "an") return 0;
  const id = typeof brut.latest_invoice === "string" ? brut.latest_invoice : brut.latest_invoice?.id;
  if (!id) return 0;
  const f = await stripe<{ id: string; amount_paid: number; status: string }>(env, "GET", `/v1/invoices/${encodeURIComponent(id)}`);
  if (f.status !== "paid") return 0;
  const reste = resteAnnuel(f.amount_paid, PRIX[a.offre].mois, a.debut, arret);
  if (reste <= 0) return 0;
  await stripe(
    env,
    "POST",
    "/v1/credit_notes",
    {
      invoice: f.id,
      "lines[0][type]": "custom_line_item",
      "lines[0][description]": "Mois non commencés",
      "lines[0][quantity]": 1,
      "lines[0][unit_amount]": reste,
      refund_amount: reste,
      "metadata[titulaire]": brut.metadata?.titulaire ?? "",
    },
    `clone-avoir-annuel-${a.id}`,
  );
  return reste;
}

/**
 * Un annuel résilié depuis le portail (à la fin de l'année) s'arrête à la fin du mois commencé, et le reste est rendu à l'arrêt
 * (décision F du lot 3). Rend vrai si l'arrêt a été avancé.
 */
async function arretAnnuel(env: Env, a: Abonnement, brut: ObjetAbonnement): Promise<boolean> {
  if (a.rythme !== "an" || a.etat === "sans" || !brut.cancel_at_period_end || !a.debut) return false;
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
 * par son client ; un client inconnu (les agences de l'atelier, sur le même compte) est ignoré. L'abonnement est relu chez
 * Stripe, puis appliqué ; un paiement réel récompense le parrainage. Une panne lève : Stripe relivre.
 */
export async function evenement(env: Env, evt: { id: string; type: string; data: { object: ObjetEvenement } }): Promise<{ ignore?: true; recu?: true }> {
  if (!SUIVIS.has(evt.type)) return { ignore: true };
  const o = evt.data.object;
  const t = o.metadata?.titulaire ?? o.parent?.subscription_details?.metadata?.titulaire ?? o.subscription_details?.metadata?.titulaire;
  let f = t ? await fiche(env, t) : null;
  if (!f && typeof o.customer === "string") f = await ficheDuClient(env, o.customer);
  if (!f) return { ignore: true };
  const sub = o.object === "subscription" ? o.id : (o.subscription ?? o.parent?.subscription_details?.subscription ?? null);
  if (!sub) return { ignore: true };
  let { a, brut } = await relireAbonnement(env, sub);
  if (!a) return { ignore: true };
  if (await arretAnnuel(env, a, brut)) ({ a, brut } = await relireAbonnement(env, sub));
  if (!a) return { ignore: true };
  if (evt.type === "customer.subscription.deleted" && a.etat === "sans") await rembourserAnnuel(env, a, brut, Date.now());
  const facture =
    evt.type === "invoice.payment_failed" && typeof o.amount_due === "number"
      ? { montant: o.amount_due, devise: (o.currency === "chf" ? "chf" : "eur") as "chf" | "eur", le: (o.created ?? Math.floor(Date.now() / 1000)) * 1000 }
      : undefined;
  const r = await appliquer(env, f, a, evt.id, facture);
  // Le parrainage (docs/parrainage.md) : au premier paiement réel d'un abonnement, jamais pendant l'essai.
  if (evt.type === "invoice.paid" && r.etat === "actif" && parrainage.paiementReel(o)) await parrainage.recompenser(env, f.id);
  return { recu: true };
}

/**
 * L'effacement du compte arrête l'abonnement tout de suite (conditions § 10) ; un annuel est remboursé des mois non commencés.
 * Une panne de Stripe empêche l'effacement (502) : un abonnement ne doit jamais survivre à son titulaire.
 */
export async function arreterPourEffacement(env: Env, titulaire: string): Promise<void> {
  if (modePaiement(env) === "coupe") return;
  const f = await fiche(env, titulaire);
  if (!f?.abonnement) return;
  const { a, brut } = await relireAbonnement(env, f.abonnement);
  if (!a || a.etat === "sans") return;
  await stripe(env, "DELETE", `/v1/subscriptions/${encodeURIComponent(a.id)}`, { prorate: false, invoice_now: false });
  await rembourserAnnuel(env, a, brut, Date.now());
}

export { PanneStripe };
