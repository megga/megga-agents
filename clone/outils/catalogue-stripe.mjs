#!/usr/bin/env node
// Le catalogue du clone chez Stripe (lot 3 de l'audit) : les trois offres, leurs prix au mois et à l'année en francs et en
// euros (taxes comprises), la configuration du portail du clone et le point d'arrivée des événements. Rejouable : ce qui
// existe déjà (même clé de recherche, même métadonnée) est gardé tel quel, rien n'est créé deux fois.
//
// À lancer par Julien, avec une clé secrète du mode voulu (test d'abord) dans STRIPE_CLE_CATALOGUE, jamais écrite ailleurs :
//   STRIPE_CLE_CATALOGUE=sk_test_… node outils/catalogue-stripe.mjs
// Avec --poser-secret, le secret du point d'arrivée part directement dans les secrets de la porte (wrangler secret put
// STRIPE_SIGNATURE), sans jamais s'afficher. La clé restreinte du clone (STRIPE_CLE) se crée dans le tableau de bord de Stripe.
//
// La grille est celle de commun/offres.ts (PRIX) ; un essai la compare (outils/catalogue-stripe.test.mjs).

import { spawnSync } from "node:child_process";

export const PRIX = { plus: { mois: 2000, an: 19900 }, pro: { mois: 10000, an: 99000 }, ultra: { mois: 20000, an: 199000 } };
const NOMS = { plus: "MEGGA Plus", pro: "MEGGA Pro", ultra: "MEGGA Ultra" };
export const EVENEMENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.paid",
  "invoice.payment_failed",
];
const CONSOLE = "https://app.megga.ai";
const PORTE = "https://clone.megga.ai/stripe";

/** Ce qui doit exister : un produit par offre, et ses quatre prix. */
export function plan() {
  return Object.entries(PRIX).map(([offre, p]) => ({
    offre,
    nom: NOMS[offre],
    prix: ["mois", "an"].flatMap((rythme) =>
      ["chf", "eur"].map((devise) => ({ cle: `clone_${offre}_${rythme}_${devise}`, montant: p[rythme], devise, intervalle: rythme === "an" ? "year" : "month" })),
    ),
  }));
}

/** La configuration du portail : la carte, les factures, le changement d'offre (une baisse au renouvellement), la résiliation. */
export function configurationPortail(produits) {
  const c = {
    "metadata[usage]": "clone",
    default_return_url: `${CONSOLE}/clone/reglages/forfait`,
    "business_profile[privacy_policy_url]": "https://megga.ai/confidentialite/",
    "business_profile[terms_of_service_url]": "https://megga.ai/conditions/",
    "features[customer_update][enabled]": "false",
    "features[invoice_history][enabled]": "true",
    "features[payment_method_update][enabled]": "true",
    "features[subscription_cancel][enabled]": "true",
    "features[subscription_cancel][mode]": "at_period_end",
    "features[subscription_cancel][proration_behavior]": "none",
    "features[subscription_update][enabled]": "true",
    "features[subscription_update][default_allowed_updates][0]": "price",
    // Une hausse se paie tout de suite au prorata ; une baisse et le passage au mensuel attendent le renouvellement.
    "features[subscription_update][proration_behavior]": "always_invoice",
    "features[subscription_update][schedule_at_period_end][conditions][0][type]": "decreasing_item_amount",
    "features[subscription_update][schedule_at_period_end][conditions][1][type]": "shortening_interval",
  };
  produits.forEach((p, i) => {
    c[`features[subscription_update][products][${i}][product]`] = p.id;
    p.prix.forEach((x, j) => (c[`features[subscription_update][products][${i}][prices][${j}]`] = x));
  });
  return c;
}

async function stripe(cle, methode, chemin, p = {}) {
  const f = new URLSearchParams(Object.entries(p).map(([k, v]) => [k, String(v)])).toString();
  const r = await fetch(`https://api.stripe.com${chemin}${methode === "GET" && f ? `?${f}` : ""}`, {
    method: methode,
    headers: { authorization: `Bearer ${cle}`, "stripe-version": "2025-03-31.basil", ...(methode === "GET" ? {} : { "content-type": "application/x-www-form-urlencoded" }) },
    body: methode === "GET" ? undefined : f,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Stripe a refusé ${methode} ${chemin} : ${j.error?.code ?? r.status}`);
  return j;
}

async function principal() {
  const cle = process.env.STRIPE_CLE_CATALOGUE ?? "";
  if (!/^sk_(test|live)_/.test(cle)) throw new Error("STRIPE_CLE_CATALOGUE : une clé secrète de Stripe (sk_test_… d'abord)");
  const mode = cle.startsWith("sk_live_") ? "réel" : "test";
  console.log(`Catalogue du clone, mode ${mode}.`);
  const existants = (await stripe(cle, "GET", "/v1/products", { limit: 100, active: true })).data;
  const produits = [];
  for (const o of plan()) {
    let produit = existants.find((p) => p.metadata?.cle === `clone_${o.offre}`);
    if (!produit) {
      produit = await stripe(cle, "POST", "/v1/products", { name: o.nom, "metadata[cle]": `clone_${o.offre}`, "metadata[usage]": "clone" });
      console.log(`Produit créé : ${o.nom}`);
    }
    const ids = [];
    for (const x of o.prix) {
      let prix = (await stripe(cle, "GET", "/v1/prices", { "lookup_keys[0]": x.cle, active: true, limit: 1 })).data[0];
      if (prix && (prix.unit_amount !== x.montant || prix.currency !== x.devise)) throw new Error(`Le prix ${x.cle} existe avec un autre montant : à corriger à la main`);
      if (!prix) {
        prix = await stripe(cle, "POST", "/v1/prices", {
          product: produit.id,
          unit_amount: x.montant,
          currency: x.devise,
          "recurring[interval]": x.intervalle,
          lookup_key: x.cle,
          tax_behavior: "inclusive",
          "metadata[usage]": "clone",
        });
        console.log(`Prix créé : ${x.cle}`);
      }
      ids.push(prix.id);
    }
    produits.push({ id: produit.id, prix: ids });
  }
  const configurations = (await stripe(cle, "GET", "/v1/billing_portal/configurations", { limit: 100, active: true })).data;
  const portail = configurations.find((c) => c.metadata?.usage === "clone");
  if (portail) await stripe(cle, "POST", `/v1/billing_portal/configurations/${portail.id}`, configurationPortail(produits));
  else await stripe(cle, "POST", "/v1/billing_portal/configurations", configurationPortail(produits));
  console.log(portail ? "Portail du clone mis à jour." : "Portail du clone créé.");
  const points = (await stripe(cle, "GET", "/v1/webhook_endpoints", { limit: 100 })).data;
  if (points.some((p) => p.url === PORTE)) console.log("Point d'arrivée déjà là : son secret ne se relit pas (le changer dans le tableau de bord s'il faut le reposer).");
  else {
    const p = { url: PORTE, "metadata[usage]": "clone" };
    EVENEMENTS.forEach((e, i) => (p[`enabled_events[${i}]`] = e));
    const point = await stripe(cle, "POST", "/v1/webhook_endpoints", p);
    console.log("Point d'arrivée créé.");
    if (process.argv.includes("--poser-secret")) {
      const r = spawnSync("npx", ["wrangler", "secret", "put", "STRIPE_SIGNATURE", "-c", "wrangler.jsonc"], { input: point.secret, stdio: ["pipe", "inherit", "inherit"] });
      if (r.status !== 0) throw new Error("wrangler n'a pas posé STRIPE_SIGNATURE");
      console.log("STRIPE_SIGNATURE posé dans la porte.");
    } else console.log("Son secret n'est pas affiché : relancer avec --poser-secret pour le poser dans la porte, ou le copier depuis le tableau de bord.");
  }
}

if (import.meta.url === `file://${process.argv[1]}`)
  principal().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
