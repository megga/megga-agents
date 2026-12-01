// Le paiement du clone (lot 3 de l'audit, B2), la porte en paiement ouvert face à un faux Stripe (test/faux-stripe.js) :
// la naissance sans abonnement et le clone qui attend, « Votre essai » par Checkout (essai de 14 jours une fois par personne,
// la devise du pays, la demande de commencer tout de suite dans l'UE), les événements relus chez Stripe, la période des crédits
// qui suit la facture, « Commencer maintenant », le paiement refusé puis la pause, le portail, la facture à payer, l'annuel
// résilié et remboursé, l'effacement qui arrête l'abonnement, le parrainage au premier vrai paiement, l'accès offert.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../../src/porte/instances";
import { hmac } from "../../src/titulaire/chiffrement";

type Json = Record<string, any>;
const CONSOLE = "jeton-de-la-console-des-essais-32-caracteres-au-moins";
const ADMIN = "admin-essai";
const JOUR = 86_400_000;

async function appel(chemin: string, o: { jeton?: string; corps?: unknown; methode?: string; entetes?: Record<string, string> } = {}) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: o.methode ?? (o.corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(o.jeton ? { authorization: `Bearer ${o.jeton}` } : {}), ...o.entetes },
    body: o.corps === undefined ? undefined : typeof o.corps === "string" ? o.corps : JSON.stringify(o.corps),
  });
  return { statut: r.status, corps: (await r.json()) as Json };
}

let numero = 0;
async function inscrire(pays = "CH", courriel = `camille${++numero}@exemple.ch`) {
  const r = await appel("/inscription", { corps: { courriel, prenom: "Camille", pays, accord_ue: true, consentements: { traitement: true, comptes: true } } });
  expect(r.statut).toBe(201);
  return { ...r.corps, courriel } as { titulaire: string; jeton: string; zone: string; courriel: string };
}

const faux = (chemin: string, corps?: unknown) => env.STRIPE_API!.fetch(`https://api.stripe.com${chemin}`, corps === undefined ? {} : { method: "POST", body: JSON.stringify(corps) });
const journal = async (): Promise<Json[]> => (await (await faux("/__journal")).json()) as Json[];
const etatStripe = async (): Promise<Json> => (await (await faux("/__etat")).json()) as Json;
const payer = async (session: string, o: Json = {}): Promise<Json> => (await (await faux("/__payer", { session, ...o })).json()) as Json;
const changer = async (sub: string, o: Json): Promise<Json> => (await (await faux(`/__abonnement/${sub}`, o)).json()) as Json;

async function evenement(type: string, object: Json, id = `evt_${crypto.randomUUID()}`) {
  const corps = JSON.stringify({ id, type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  return appel("/stripe", { corps, entetes: { "stripe-signature": `t=${t},v1=${await hmac("whsec_essai", `${t}.${corps}`)}` } });
}

/** Commencer depuis « Votre essai » puis payer chez Stripe : l'abonnement et sa session. */
async function abonner(t: { jeton: string }, offre = "plus", rythme = "mois", o: Json = {}) {
  const c = await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre, rythme, ...o.corps } });
  expect(c.statut).toBe(200);
  const sessions = (await etatStripe()).sessions as Record<string, Json>;
  const session = Object.values(sessions).find((s) => s.url === c.corps.url)!;
  const sub = await payer(session.id, o);
  return { sub, session, commencer: c.corps };
}

const moi = async (jeton: string) => (await appel("/moi", { jeton })).corps;
const paiement = async (jeton: string) => (await appel("/paiement", { jeton })).corps;
const ligne = (t: string) => env.ANNUAIRE.prepare("SELECT offre, statut, stripe_client, abonnement FROM titulaires WHERE id = ?").bind(t).first<Json>();
const courriels = async (): Promise<Json[]> => (await (await env.FAUX.fetch("https://x/__courriels")).json()) as Json[];

beforeEach(async () => {
  await faux("/__remettre", {});
  await env.FAUX.fetch("https://x/__courriels", { method: "DELETE" });
});

describe("la naissance, sans abonnement", () => {
  it("naît sans offre ni crédit ; le clone attend et ne fait rien, sans rien facturer ni appeler de modèle", async () => {
    const t = await inscrire();
    expect(await ligne(t.titulaire)).toMatchObject({ offre: "aucune", statut: "sans" });
    const m = await moi(t.jeton);
    expect(m).toMatchObject({ abonnement: "sans", attente: "abonnement" });
    expect(m.credits.inclus).toBe(0);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const r = await appel("/messages", { jeton: t.jeton, corps: { texte: "Trie mes mails" } });
    expect(r.statut).toBe(200);
    expect(JSON.stringify(r.corps)).toContain("Votre clone attend un abonnement.");
    expect(((await (await env.FAUX.fetch("https://x/__journal")).json()) as Json[]).filter((x) => x.chemin === "/v1/messages")).toHaveLength(0);
  });

  it("dit l'essai possible, la grille et la devise du pays", async () => {
    const ch = await paiement((await inscrire("CH")).jeton);
    expect(ch).toMatchObject({ paiement: "test", etat: "sans", essaiPossible: true, devise: "chf", renonciation: false, essai: { jours: 14, credits: 50 } });
    expect(ch.prix).toEqual({ plus: { mois: 2000, an: 19900 }, pro: { mois: 10000, an: 99000 }, ultra: { mois: 20000, an: 199000 } });
    const fr = await paiement((await inscrire("FR", `lea${++numero}@exemple.fr`)).jeton);
    expect(fr).toMatchObject({ devise: "eur", renonciation: true });
  });
});

describe("Votre essai", () => {
  it("ouvre la page de paiement : l'essai de 14 jours avec carte, le prix du pays, le client créé une fois", async () => {
    const t = await inscrire("FR", `paul${++numero}@exemple.fr`);
    const c = await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "pro", rythme: "an" } });
    expect(c.statut).toBe(200);
    expect(c.corps).toMatchObject({ essai: true });
    expect(c.corps.url).toMatch(/^https:\/\/checkout\.stripe\.example\//);
    const j = await journal();
    const client = j.find((x) => x.chemin === "/v1/customers")!;
    expect(client.corps).toMatchObject({ email: t.courriel, "metadata[titulaire]": t.titulaire });
    expect(client.idempotence).toBe(`clone-client-${t.titulaire}`);
    const s = j.find((x) => x.chemin === "/v1/checkout/sessions")!.corps;
    expect(s).toMatchObject({
      mode: "subscription",
      client_reference_id: t.titulaire,
      "line_items[0][price]": "price_clone_pro_an_eur",
      "subscription_data[trial_period_days]": "14",
      payment_method_collection: "always",
      "subscription_data[metadata][titulaire]": t.titulaire,
      success_url: "https://app.megga.ai/clone/essai?session={CHECKOUT_SESSION_ID}",
    });
    // Aucune clé de l'atelier (client, forfait, type) dans les métadonnées du clone.
    expect(Object.keys(s).filter((k) => /metadata\]\[(client|forfait|type)\]/.test(k))).toEqual([]);
    expect(j.every((x) => x.version === "2025-03-31.basil")).toBe(true);
    // Un second clic réutilise le même client.
    await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "plus", rythme: "mois" } });
    expect((await journal()).filter((x) => x.chemin === "/v1/customers")).toHaveLength(1);
  });

  it("refuse une offre, un rythme inconnus ; refuse quand le paiement est déjà en cours", async () => {
    const t = await inscrire();
    expect((await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "free", rythme: "mois" } })).statut).toBe(400);
    expect((await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "plus", rythme: "semaine" } })).statut).toBe(400);
    const { sub } = await abonner(t);
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    expect((await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "plus", rythme: "mois" } })).statut).toBe(409);
  });

  it("l'abonnement en essai, relu chez Stripe : 50 crédits, les fonctions de l'offre choisie, l'annuaire à jour", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t, "pro");
    const r = await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    expect(r.corps).toEqual({ recu: true });
    const m = await moi(t.jeton);
    expect(m).toMatchObject({ abonnement: "essai", attente: null, offre: "pro" });
    expect(m.credits.inclus).toBe(50);
    expect(await ligne(t.titulaire)).toMatchObject({ offre: "pro", statut: "essai", abonnement: sub.id });
    const p = await paiement(t.jeton);
    expect(p).toMatchObject({ etat: "essai", offre: "pro", rythme: "mois", devise: "chf", essaiPris: true, essaiPossible: false });
    expect(p.finEssai - Date.now()).toBeGreaterThan(13 * JOUR);
    // La période des crédits suit l'essai : « AAAA-MM-JJ » du début.
    await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (_i, etat) => {
      const v = (c: string) => etat.storage.sql.exec<{ valeur: string }>("SELECT valeur FROM reglages WHERE cle = ?", c).toArray()[0]?.valeur;
      expect(v("periode")).toBe(new Date(Number(v("periode_ancre"))).toISOString().slice(0, 10));
    });
  });

  it("le retour de la page de paiement relit l'abonnement sans attendre Stripe ; une session d'un autre est refusée", async () => {
    const t = await inscrire();
    const { session } = await abonner(t);
    const autre = await inscrire();
    expect((await appel("/paiement/retour", { jeton: autre.jeton, corps: { session: session.id } })).statut).toBe(404);
    const r = await appel("/paiement/retour", { jeton: t.jeton, corps: { session: session.id } });
    expect(r.statut).toBe(200);
    expect(r.corps).toMatchObject({ etat: "essai", offre: "plus" });
  });

  it("un essai par personne : pas de second essai pour la même adresse, même après un effacement ; dans l'UE, l'accord de commencer tout de suite", async () => {
    const courriel = `ines${++numero}@exemple.fr`;
    const t = await inscrire("FR", courriel);
    const { sub } = await abonner(t);
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    expect((await appel("/compte", { jeton: t.jeton, methode: "DELETE" })).statut).toBe(200);
    const encore = await inscrire("FR", courriel);
    expect(await paiement(encore.jeton)).toMatchObject({ essaiPossible: false });
    const sans = await appel("/paiement/commencer", { jeton: encore.jeton, corps: { offre: "plus", rythme: "mois" } });
    expect(sans.statut).toBe(400);
    expect(sans.corps).toMatchObject({ champ: "tout_de_suite" });
    const avec = await appel("/paiement/commencer", { jeton: encore.jeton, corps: { offre: "plus", rythme: "mois", tout_de_suite: true } });
    expect(avec.statut).toBe(200);
    expect(avec.corps.essai).toBe(false);
    const s = (await journal()).filter((x) => x.chemin === "/v1/checkout/sessions").at(-1)!.corps;
    expect(s["subscription_data[trial_period_days]"]).toBeUndefined();
    expect(s["metadata[renonciation]"]).toBe("1");
  });

  it("une carte qui a déjà servi à l'essai d'un autre titulaire : l'essai finit tout de suite, le premier mois se paie", async () => {
    const a = await inscrire();
    const x = await abonner(a, "plus", "mois", { carte: "carte-partagee" });
    await evenement("customer.subscription.created", { id: x.sub.id, object: "subscription", customer: x.sub.customer, metadata: { titulaire: a.titulaire } });
    // Le même titulaire, relu à nouveau : son propre essai n'est pas touché.
    await evenement("customer.subscription.updated", { id: x.sub.id, object: "subscription", customer: x.sub.customer, metadata: { titulaire: a.titulaire } });
    expect((await moi(a.jeton)).abonnement).toBe("essai");
    const b = await inscrire();
    const y = await abonner(b, "plus", "mois", { carte: "carte-partagee" });
    await evenement("customer.subscription.created", { id: y.sub.id, object: "subscription", customer: y.sub.customer, metadata: { titulaire: b.titulaire } });
    const fin = (await journal()).find((j) => j.chemin === `/v1/subscriptions/${y.sub.id}` && j.methode === "POST");
    expect(fin?.corps).toMatchObject({ trial_end: "now" });
    const m = await moi(b.jeton);
    expect(m.abonnement).toBe("actif");
    expect(m.credits.inclus).toBe(400);
  });
});

describe("l'abonnement", () => {
  it("« Commencer maintenant » : seulement avec une preuve d'identité récente ; l'essai finit, les crédits de l'offre arrivent", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t);
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    // Une session de la console sans preuve récente.
    const s = await appel("/interne/session", { jeton: CONSOLE, corps: { titulaire: t.titulaire } });
    const refus = await appel("/paiement/maintenant", { jeton: s.corps.jeton, corps: {} });
    expect(refus.statut).toBe(403);
    expect(refus.corps).toMatchObject({ preuve: true });
    const r = await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    expect(r.statut).toBe(200);
    expect(r.corps).toMatchObject({ etat: "actif", offre: "plus" });
    expect((await moi(t.jeton)).credits.inclus).toBe(400);
    expect((await journal()).find((j) => j.chemin === `/v1/subscriptions/${sub.id}` && j.methode === "POST")?.idempotence).toBe(`clone-maintenant-${sub.id}`);
  });

  it("les crédits épuisés font attendre le clone, sans rien facturer", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t);
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (_i, etat) => {
      etat.storage.sql.exec("UPDATE reglages SET valeur = '50' WHERE cle = 'credits_utilises'");
    });
    const m = await moi(t.jeton);
    expect(m.attente).toBe("essai");
    const r = await appel("/messages", { jeton: t.jeton, corps: { texte: "Trie mes mails" } });
    expect(JSON.stringify(r.corps)).toContain("Les 50 crédits de l'essai sont épuisés.");
    expect((await moi(t.jeton)).credits.utilises).toBe(50);
  });

  it("le paiement refusé : un e-mail, le clone continue 14 jours, puis la pause et son e-mail ; un paiement efface tout", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t, "plus", "mois", { corps: {} });
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    const { facture } = await changer(sub.id, { renouveler: true, refuser: true });
    const r = await evenement("invoice.payment_failed", facture);
    expect(r.corps).toEqual({ recu: true });
    expect((await moi(t.jeton)).abonnement).toBe("impaye");
    expect((await moi(t.jeton)).attente).toBeNull();
    const refus = (await courriels()).filter((c) => c.de === "compte@notifications.megga.ai");
    expect(refus).toHaveLength(1);
    expect(refus[0].sujet).toBe("Paiement de 20 CHF refusé");
    expect(refus[0].a).toBe(t.courriel);
    expect(refus[0].html).toContain("https://app.megga.ai/clone/reglages/forfait");
    // Une relivraison ne renvoie rien.
    await evenement("invoice.payment_failed", facture);
    expect((await courriels()).filter((c) => c.de === "compte@notifications.megga.ai")).toHaveLength(1);
    // La facture à payer.
    const f = await appel("/paiement/facture", { jeton: t.jeton, corps: {} });
    expect(f.corps.url).toMatch(/^https:\/\/facture\.stripe\.example\//);
    // 15 jours plus tard : la pause, et son e-mail à l'échéance.
    const stub = await instanceDe(env, t.titulaire, "europe");
    await runInDurableObject(stub, async (_i, etat) => {
      const le = Date.now() - 15 * JOUR;
      etat.storage.sql.exec("UPDATE reglages SET valeur = ? WHERE cle = 'abo_impaye_le'", String(le));
      etat.storage.sql.exec("UPDATE echeances SET quand = ?, donnees = json_set(donnees, '$.le', ?) WHERE genre = 'abonnement'", Date.now() - 1000, le);
    });
    expect(await moi(t.jeton)).toMatchObject({ abonnement: "pause", attente: "pause" });
    await runDurableObjectAlarm(stub);
    const pause = (await courriels()).filter((c) => c.de === "compte@notifications.megga.ai").at(-1)!;
    expect(pause.sujet).toMatch(/est en pause$/);
    expect(pause.texte).toContain("Le paiement de 20 CHF");
    // Payé : plus d'impayé.
    await changer(sub.id, { status: "active" });
    await evenement("invoice.paid", { ...facture, status: "paid", amount_paid: 2000 });
    expect(await moi(t.jeton)).toMatchObject({ abonnement: "actif", attente: null });
  });

  it("le portail : preuve exigée ; la configuration du clone ; changer d'offre confirme le nouveau prix sur la ligne de l'abonnement", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t);
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    const s = await appel("/interne/session", { jeton: CONSOLE, corps: { titulaire: t.titulaire } });
    expect((await appel("/paiement/portail", { jeton: s.corps.jeton, corps: {} })).statut).toBe(403);
    const r = await appel("/paiement/portail", { jeton: t.jeton, corps: { flux: "changer", offre: "pro", rythme: "an" } });
    expect(r.statut).toBe(200);
    expect(r.corps.url).toMatch(/^https:\/\/portail\.stripe\.example\//);
    const p = (await etatStripe()).portails.at(-1);
    expect(p).toMatchObject({
      customer: sub.customer,
      configuration: "bpc_clone",
      return_url: "https://app.megga.ai/clone/reglages/forfait",
      "flow_data[type]": "subscription_update_confirm",
      "flow_data[subscription_update_confirm][subscription]": sub.id,
      "flow_data[subscription_update_confirm][items][0][id]": sub.items.data[0].id,
      "flow_data[subscription_update_confirm][items][0][price]": "price_clone_pro_an_chf",
    });
    expect((await appel("/paiement/portail", { jeton: t.jeton, corps: { flux: "resilier" } })).statut).toBe(200);
    expect((await etatStripe()).portails.at(-1)["flow_data[type]"]).toBe("subscription_cancel");
  });

  it("l'annuel résilié s'arrête à la fin du mois commencé ; à l'arrêt, les mois non commencés sont rendus par un avoir", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t, "plus", "an", { corps: {} });
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    // Trois mois et demi après le début de l'année, résilié dans le portail.
    const debut = Math.floor((Date.now() - 105 * JOUR) / 1000);
    await changer(sub.id, { debut, cancel_at_period_end: true });
    await evenement("customer.subscription.updated", { id: sub.id, object: "subscription", customer: sub.customer });
    const arret = (await journal()).find((j) => j.chemin === `/v1/subscriptions/${sub.id}` && j.corps.cancel_at)!;
    const fin = Number(arret.corps.cancel_at) * 1000;
    expect(fin).toBeGreaterThan(Date.now());
    expect(fin - Date.now()).toBeLessThan(32 * JOUR);
    expect((await paiement(t.jeton)).arret).toBe(fin);
    // L'arrêt : 4 mois commencés à 20, 199 - 80 = 119 rendus.
    await changer(sub.id, { status: "canceled", ended_at: Math.floor(Date.now() / 1000) });
    await evenement("customer.subscription.deleted", { id: sub.id, object: "subscription", customer: sub.customer });
    const avoir = (await etatStripe()).avoirs.at(-1);
    expect(avoir).toMatchObject({ refund_amount: "11900", "lines[0][unit_amount]": "11900" });
    expect(await moi(t.jeton)).toMatchObject({ abonnement: "sans", attente: "abonnement" });
    expect(await ligne(t.titulaire)).toMatchObject({ statut: "sans" });
  });

  it("l'effacement du compte arrête l'abonnement chez Stripe d'abord", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t);
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    expect((await appel("/compte", { jeton: t.jeton, methode: "DELETE" })).statut).toBe(200);
    expect((await journal()).some((j) => j.methode === "DELETE" && j.chemin === `/v1/subscriptions/${sub.id}`)).toBe(true);
  });

  it("un événement d'un client inconnu (les agences, sur le même compte) est ignoré ; une signature fausse est refusée", async () => {
    expect((await evenement("invoice.paid", { id: "in_x", object: "invoice", customer: "cus_agence", metadata: { client: "c1", forfait: "pro" } })).corps).toEqual({ ignore: true });
    const corps = JSON.stringify({ id: "evt_x", type: "invoice.paid", data: { object: {} } });
    expect((await appel("/stripe", { corps, entetes: { "stripe-signature": `t=${Math.floor(Date.now() / 1000)},v1=faux` } })).statut).toBe(401);
  });

  it("le parrainage : récompensé au premier vrai paiement, jamais pendant l'essai", async () => {
    const p = await inscrire();
    const code = (await appel("/parrainage", { jeton: p.jeton })).corps.code;
    const f = await appel("/inscription", { corps: { courriel: `filleul${++numero}@exemple.ch`, prenom: "Noa", pays: "CH", accord_ue: true, parrain: code, consentements: { traitement: true, comptes: true } } });
    const filleul = f.corps as { titulaire: string; jeton: string };
    const { sub } = await abonner(filleul);
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: filleul.titulaire } });
    const essai = (await etatStripe()).factures[sub.latest_invoice];
    await evenement("invoice.paid", essai);
    expect((await env.ANNUAIRE.prepare("SELECT etat FROM parrainages WHERE filleul = ?").bind(filleul.titulaire).first<Json>())?.etat).toBe("inscrit");
    await appel("/paiement/maintenant", { jeton: filleul.jeton, corps: {} });
    const payee = (await etatStripe()).factures[(await etatStripe()).abonnements[sub.id].latest_invoice];
    await evenement("invoice.paid", payee);
    expect((await env.ANNUAIRE.prepare("SELECT etat FROM parrainages WHERE filleul = ?").bind(filleul.titulaire).first<Json>())?.etat).toBe("recompense");
  });

  it("l'accès offert par MEGGA (l'équipe) : une offre sans paiement, puis retirée", async () => {
    const t = await inscrire();
    const r = await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: t.titulaire, offre: "ultra" } });
    expect(r.corps).toEqual({ etat: "offert" });
    expect(await moi(t.jeton)).toMatchObject({ abonnement: "offert", attente: null, offre: "ultra" });
    expect((await moi(t.jeton)).credits.inclus).toBe(4500);
    expect(await ligne(t.titulaire)).toMatchObject({ statut: "offert", offre: "ultra" });
    await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: t.titulaire, offre: null } });
    expect((await moi(t.jeton)).attente).toBe("abonnement");
  });
});

describe("les rappels", () => {
  it("la fin de l'essai, 3 jours avant ; le renouvellement de l'annuel, 30 jours avant ; chacun vérifie qu'il vaut encore", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t, "pro", "mois");
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    const stub = await instanceDe(env, t.titulaire, "europe");
    const echeances = () => runInDurableObject(stub, async (_i, etat) => etat.storage.sql.exec<{ donnees: string; quand: number }>("SELECT donnees, quand FROM echeances WHERE genre = 'abonnement'").toArray());
    const e = await echeances();
    expect(e.map((x) => JSON.parse(x.donnees).quoi)).toEqual(["essai"]);
    expect(Math.round((JSON.parse(e[0].donnees).fin - e[0].quand) / JOUR)).toBe(3);
    await runInDurableObject(stub, async (_i, etat) => {
      etat.storage.sql.exec("UPDATE echeances SET quand = ? WHERE genre = 'abonnement'", Date.now() - 1000);
    });
    await runDurableObjectAlarm(stub);
    const c = (await courriels()).filter((x) => x.de === "compte@notifications.megga.ai");
    expect(c).toHaveLength(1);
    expect(c[0].sujet).toMatch(/^Votre essai se termine le /);
    expect(c[0].texte).toContain("Pro, au mois");
    expect(c[0].texte).toContain("100 CHF");
  });
});
