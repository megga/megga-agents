// Le paiement du clone (lot 3 de l'audit, B2), la porte en paiement ouvert face à un faux Stripe (test/faux-stripe.js) :
// la naissance sans abonnement et le clone qui attend, « Votre essai » par Checkout (essai de 14 jours une fois par personne,
// la devise du pays, la demande de commencer tout de suite dans l'UE), les événements relus chez Stripe, la période des crédits
// qui suit la facture, « Commencer maintenant », le paiement refusé puis la pause, le portail, la facture à payer, l'annuel
// résilié et remboursé, l'effacement qui arrête l'abonnement, le parrainage au premier vrai paiement, l'accès offert.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dateFr, lier } from "../../commun/courriels";
import { ESSAI, POIDS, RAPPEL_ESSAI_JOURS } from "../../commun/offres";
import { instanceDe } from "../../src/porte/instances";
import { arreterPourEffacement } from "../../src/porte/paiement";
import { hmac } from "../../src/titulaire/chiffrement";
import type { Magasin } from "../../src/titulaire/magasin";
import { poserProfil } from "../../src/titulaire/onboarding";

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
// La date de fin d'abonnement (migrations/0008_veille.sql), relue par les vrais chemins d'écriture et non par une copie de la requête.
const sansLe = async (t: string) => (await env.ANNUAIRE.prepare("SELECT sans_le FROM titulaires WHERE id = ?").bind(t).first<{ sans_le: number | null }>())?.sans_le;
const courriels = async (): Promise<Json[]> => (await (await env.FAUX.fetch("https://x/__courriels")).json()) as Json[];
const COMPTE = "compte@notifications.megga.ai";
const BIENVENUE = "Bienvenue chez MEGGA";
/** Les e-mails du service, sans celui de la bienvenue (parti au début de l'essai, essayé à part). */
const duService = async () => (await courriels()).filter((c) => c.de === COMPTE && c.sujet !== BIENVENUE);

beforeEach(async () => {
  await faux("/__remettre", {});
  await env.FAUX.fetch("https://x/__courriels", { method: "DELETE" });
});


describe("les crédits en plus (Q3)", () => {
  /** Un abonné Plus au mois, payé. */
  async function abonne(o: Json = {}) {
    const t = await inscrire();
    const { sub } = await abonner(t, "plus", "mois", o);
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    return { t, sub };
  }
  const reglage = async (t: string, cle: string, valeur: string) =>
    runInDurableObject(await instanceDe(env, t, "europe"), async (_i, etat) => {
      etat.storage.sql.exec("INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", cle, valeur);
    });

  it("acheter 500 crédits : la preuve d'identité, une facture à part payée avec la carte, des crédits qui ne périment pas", async () => {
    const { t } = await abonne();
    const s = await appel("/interne/session", { jeton: CONSOLE, corps: { titulaire: t.titulaire } });
    const cle = `achat-${crypto.randomUUID()}`;
    expect((await appel("/paiement/credits", { jeton: s.corps.jeton, corps: { credits: 500, cle } })).statut).toBe(403);
    expect((await appel("/paiement/credits", { jeton: t.jeton, corps: { credits: 300, cle } })).statut).toBe(400);
    expect((await appel("/paiement/credits", { jeton: t.jeton, corps: { credits: 500 } })).corps).toMatchObject({ champ: "cle" });
    const r = await appel("/paiement/credits", { jeton: t.jeton, corps: { credits: 500, cle } });
    expect(r.statut).toBe(200);
    expect(r.corps.achetes).toBe(500);
    expect(r.corps.credits).toMatchObject({ inclus: 400, achetes: 500, reste: 900 });
    expect((await paiement(t.jeton)).periodeFin).toBeGreaterThan(Date.now());
    const ligne = (await journal()).find((j) => j.chemin === "/v1/invoiceitems")!;
    // 500 crédits à 6 centimes (Plus) : 30 CHF.
    expect(ligne.corps).toMatchObject({ amount: "3000", currency: "chf", "metadata[credits]": "500", "metadata[genre]": "achat", "metadata[usage]": "clone-credits" });
    // L'événement du même paiement ne donne rien de plus.
    const facture = Object.values((await etatStripe()).factures as Record<string, Json>).find((f) => f.metadata?.genre === "achat")!;
    await evenement("invoice.paid", { ...facture, metadata: facture.metadata, object: "invoice" });
    expect((await paiement(t.jeton)).achetes).toBe(500);
    // Un double clic, ou un nouvel essai après une réponse perdue : la même clé, la même facture, rien de plus.
    const encore = await appel("/paiement/credits", { jeton: t.jeton, corps: { credits: 500, cle } });
    expect(encore.corps.achetes).toBe(500);
    expect(Object.values((await etatStripe()).factures as Record<string, Json>).filter((f) => f.metadata?.genre === "achat")).toHaveLength(1);
  });

  it("ni pendant l'essai, ni sans abonnement ; une carte refusée ne donne rien et annule la facture", async () => {
    const essai = await inscrire();
    const { sub } = await abonner(essai);
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: essai.titulaire } });
    expect((await appel("/paiement/credits", { jeton: essai.jeton, corps: { credits: 100, cle: `achat-${crypto.randomUUID()}` } })).statut).toBe(409);
    const { t, sub: s2 } = await abonne();
    // La carte refusée désormais.
    const moyen = (await etatStripe()).abonnements[s2.id].default_payment_method;
    await faux(`/__moyen/${moyen}`, { refusee: true });
    const r = await appel("/paiement/credits", { jeton: t.jeton, corps: { credits: 100, cle: `achat-${crypto.randomUUID()}` } });
    expect(r.statut).toBe(402);
    expect((await paiement(t.jeton)).achetes).toBe(0);
    expect((await journal()).some((j) => j.chemin.endsWith("/void"))).toBe(true);
  });

  it("continuer à l'usage : allumé avec la preuve ; les crédits épuisés, le clone paie une tranche de 10 et continue", async () => {
    const { t } = await abonne();
    const s = await appel("/interne/session", { jeton: CONSOLE, corps: { titulaire: t.titulaire } });
    expect((await appel("/paiement/usage", { jeton: s.corps.jeton, methode: "PUT", corps: { actif: true } })).statut).toBe(403);
    const u = await appel("/paiement/usage", { jeton: t.jeton, methode: "PUT", corps: { actif: true, plafond: 50 } });
    expect(u.corps.usage).toEqual({ actif: true, plafond: 5000, credits: 0, montant: 0 });
    expect((await appel("/paiement/usage", { jeton: t.jeton, methode: "PUT", corps: { plafond: 70 } })).statut).toBe(409);
    await reglage(t.titulaire, "credits_utilises", "400");
    expect((await moi(t.jeton)).attente).toBeNull();
    const r = await appel("/messages", { jeton: t.jeton, corps: { texte: "Bonjour" } });
    expect(JSON.stringify(r.corps)).not.toContain("épuisés");
    const p = await paiement(t.jeton);
    expect(p.usage).toMatchObject({ credits: 10, montant: 60 });
    expect((await journal()).find((j) => j.chemin === "/v1/invoiceitems")?.corps).toMatchObject({ amount: "60", "metadata[genre]": "usage" });
  });

  it("le plafond du mois atteint : le clone attend, et l'e-mail du plafond part une fois", async () => {
    const { t } = await abonne();
    await appel("/paiement/usage", { jeton: t.jeton, methode: "PUT", corps: { actif: true, plafond: 20 } });
    await reglage(t.titulaire, "credits_utilises", "400");
    await reglage(t.titulaire, "usage_montant", "1980");
    const r = await appel("/messages", { jeton: t.jeton, corps: { texte: "Bonjour" } });
    expect(JSON.stringify(r.corps)).toContain("Plafond du mois atteint.");
    await appel("/messages", { jeton: t.jeton, corps: { texte: "Encore" } });
    const c = (await courriels()).filter((x) => x.sujet === "Plafond du mois atteint");
    expect(c).toHaveLength(1);
    expect(c[0].texte).toContain("Plafond du mois atteint\u00A0: 20\u00A0CHF");
    // L'attente finit avec la période des crédits, où l'usage repart de zéro : sa date, pas « le mois prochain ».
    const fin = dateFr(new Date((await paiement(t.jeton)).periodeFin), "Europe/Zurich", false);
    expect(c[0].texte.replace(/\u00A0/g, " ")).toContain(`met ses tâches en attente jusqu'au ${fin}.`);
    expect(c[0].texte).not.toMatch(/mois prochain|avez fixé/);
    expect(c[0].html).toContain("https://app.megga.ai/clone/reglages/forfait");
  });

  it("relever ou retirer le plafond demande la preuve ; le baisser, non", async () => {
    const { t } = await abonne();
    await appel("/paiement/usage", { jeton: t.jeton, methode: "PUT", corps: { actif: true, plafond: 50 } });
    const s = (await appel("/interne/session", { jeton: CONSOLE, corps: { titulaire: t.titulaire } })).corps.jeton;
    expect((await appel("/paiement/usage", { jeton: s, methode: "PUT", corps: { plafond: null } })).statut).toBe(403);
    expect((await appel("/paiement/usage", { jeton: s, methode: "PUT", corps: { plafond: 100 } })).statut).toBe(403);
    expect((await appel("/paiement/usage", { jeton: s, methode: "PUT", corps: { plafond: 20 } })).corps.usage).toMatchObject({ plafond: 2000 });
    expect((await appel("/paiement/usage", { jeton: s, methode: "PUT", corps: { actif: false } })).corps.usage).toMatchObject({ actif: false });
  });

  it("la clôture de la période : le reste payé d'une tranche et les achetés passent à la suivante, les offerts pris en sont retirés", async () => {
    const { t, sub } = await abonne();
    // 400 compris, 5 offerts et 100 achetés tous pris, puis une tranche de 10 dont 1 seul crédit pris : 9 restent payés.
    for (const [k, v] of [["credits_offerts", "5"], ["credits_achetes", "100"], ["credits_utilises", "506"], ["usage_credits", "10"], ["usage_montant", "60"]]) await reglage(t.titulaire, k, v);
    await faux(`/__abonnement/${sub.id}`, { renouveler: true });
    await evenement("customer.subscription.updated", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    const p = await paiement(t.jeton);
    expect(p.achetes).toBe(9);
    expect(p.credits).toMatchObject({ offerts: 0, achetes: 9, usage: 0, utilises: 0 });
  });

  it("une montée d'offre dans la période garde les crédits achetés", async () => {
    const { t, sub } = await abonne();
    await appel("/paiement/credits", { jeton: t.jeton, corps: { credits: 500, cle: `achat-${crypto.randomUUID()}` } });
    await faux(`/__abonnement/${sub.id}`, { prix: "price_clone_pro_mois_chf" });
    await evenement("customer.subscription.updated", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    // 1 500 pris : tout dans les 2 000 du Pro.
    await reglage(t.titulaire, "credits_utilises", "1500");
    await faux(`/__abonnement/${sub.id}`, { renouveler: true });
    await evenement("customer.subscription.updated", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    expect((await paiement(t.jeton)).achetes).toBe(500);
  });

  it("un nouvel abonnement n'hérite pas de l'usage allumé de l'ancien", async () => {
    const { t, sub } = await abonne();
    await appel("/paiement/usage", { jeton: t.jeton, methode: "PUT", corps: { actif: true, plafond: null } });
    await faux(`/__abonnement/${sub.id}`, { status: "canceled", ended_at: Math.floor(Date.now() / 1000) });
    await evenement("customer.subscription.deleted", { id: sub.id, object: "subscription", customer: sub.customer });
    expect((await paiement(t.jeton)).usage).toMatchObject({ actif: false });
    const { sub: neuf } = await abonner(t, "plus", "mois", { corps: {} });
    await evenement("customer.subscription.created", { id: neuf.id, object: "subscription", customer: neuf.customer, metadata: { titulaire: t.titulaire } });
    expect((await paiement(t.jeton)).usage).toMatchObject({ actif: false, plafond: 2000 });
  });

  it("un paiement de l'usage refusé : le clone attend, un e-mail une fois, une nouvelle clé au prochain essai", async () => {
    const { t, sub } = await abonne();
    await appel("/paiement/usage", { jeton: t.jeton, methode: "PUT", corps: { actif: true } });
    await reglage(t.titulaire, "credits_utilises", "400");
    const moyen = (await etatStripe()).abonnements[sub.id].default_payment_method;
    await faux(`/__moyen/${moyen}`, { refusee: true });
    await appel("/messages", { jeton: t.jeton, corps: { texte: "Bonjour" } });
    expect((await moi(t.jeton)).attente).toBe("credits");
    await appel("/messages", { jeton: t.jeton, corps: { texte: "Encore" } });
    expect((await courriels()).filter((x) => x.sujet === "Paiement de l'usage refusé, 0,60\u00A0CHF")).toHaveLength(1);
    // La carte réparée, l'usage rallumé : une clé neuve, la tranche passe.
    await faux(`/__moyen/${moyen}`, { refusee: false });
    await appel("/paiement/usage", { jeton: t.jeton, methode: "PUT", corps: { actif: true } });
    await appel("/messages", { jeton: t.jeton, corps: { texte: "Et maintenant" } });
    expect((await paiement(t.jeton)).usage).toMatchObject({ credits: 10, montant: 60 });
    const cles = (await journal()).filter((j) => j.chemin === "/v1/invoices" && j.methode === "POST").map((j) => j.idempotence);
    expect(new Set(cles).size).toBe(2);
  });

  it("une panne de Stripe au paiement d'une tranche : rien de pris (la facture annulée), aucun e-mail, une nouvelle clé ensuite", async () => {
    const { t } = await abonne();
    await appel("/paiement/usage", { jeton: t.jeton, methode: "PUT", corps: { actif: true } });
    await reglage(t.titulaire, "credits_utilises", "400");
    await faux("/__panne", { methode: "POST", fin: "/pay", statut: 500 });
    await appel("/messages", { jeton: t.jeton, corps: { texte: "Bonjour" } });
    expect((await moi(t.jeton)).attente).toBe("credits");
    expect((await courriels()).filter((x) => x.sujet.startsWith("Paiement de"))).toHaveLength(0);
    expect((await journal()).some((j) => j.chemin.endsWith("/void"))).toBe(true);
    // Cinq minutes plus tard : une autre clé, la tranche passe.
    await reglage(t.titulaire, "usage_panne_le", "0");
    await appel("/messages", { jeton: t.jeton, corps: { texte: "Encore" } });
    expect((await paiement(t.jeton)).usage).toMatchObject({ credits: 10, montant: 60 });
    const cles = (await journal()).filter((j) => j.chemin === "/v1/invoices" && j.methode === "POST" && !j.rejouee).map((j) => j.idempotence);
    expect(new Set(cles).size).toBe(2);
  });

  it("une clé de Stripe refusée (401) : une panne de MEGGA, rien n'est dit au titulaire", async () => {
    const { t } = await abonne();
    await appel("/paiement/usage", { jeton: t.jeton, methode: "PUT", corps: { actif: true } });
    await reglage(t.titulaire, "credits_utilises", "400");
    await faux("/__panne", { methode: "POST", fin: "/v1/invoices", statut: 401 });
    await appel("/messages", { jeton: t.jeton, corps: { texte: "Bonjour" } });
    expect((await courriels()).filter((x) => x.sujet.startsWith("Paiement de"))).toHaveLength(0);
    expect((await paiement(t.jeton)).usage).toMatchObject({ credits: 0, montant: 0 });
  });

  it("une tâche qui prend les derniers crédits d'une tranche, la suivante au-delà du plafond : l'e-mail du plafond part tout de suite", async () => {
    const { t } = await abonne();
    await appel("/paiement/usage", { jeton: t.jeton, methode: "PUT", corps: { actif: true, plafond: 20 } });
    // Une tranche de 10 payée (1 960 sur 2 000), dont il reste juste de quoi faire une tâche.
    for (const [k, v] of [["usage_credits", "10"], ["usage_montant", "1960"], ["credits_utilises", String(410 - POIDS.tache)]]) await reglage(t.titulaire, k, v);
    await appel("/messages", { jeton: t.jeton, corps: { texte: "Bonjour" } });
    expect((await moi(t.jeton)).attente).toBe("plafond");
    expect((await courriels()).filter((x) => x.sujet === "Plafond du mois atteint")).toHaveLength(1);
  });

  it("un changement d'offre ne relève jamais le plafond : le plus haut de la nouvelle liste sous l'ancien, sinon l'usage s'éteint", async () => {
    const { t, sub } = await abonne();
    await appel("/paiement/usage", { jeton: t.jeton, methode: "PUT", corps: { actif: true, plafond: 50 } });
    await faux(`/__abonnement/${sub.id}`, { prix: "price_clone_pro_mois_chf" });
    await evenement("customer.subscription.updated", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    expect((await paiement(t.jeton)).usage).toMatchObject({ actif: false, plafond: 10000 });
  });

  it("une descente d'offre dans la période garde les crédits compris jusqu'au renouvellement", async () => {
    const { t, sub } = await abonne();
    await faux(`/__abonnement/${sub.id}`, { prix: "price_clone_pro_mois_chf" });
    await evenement("customer.subscription.updated", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await faux(`/__abonnement/${sub.id}`, { prix: "price_clone_plus_mois_chf" });
    await evenement("customer.subscription.updated", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } }, "evt_descente");
    expect((await paiement(t.jeton)).credits).toMatchObject({ inclus: 2000 });
  });

  it("les alertes : 20 % restants, puis épuisés (sans l'usage), une fois par période", async () => {
    const { t } = await abonne();
    await reglage(t.titulaire, "credits_utilises", "319");
    await appel("/messages", { jeton: t.jeton, corps: { texte: "Bonjour" } });
    await appel("/messages", { jeton: t.jeton, corps: { texte: "Bonjour" } });
    expect((await courriels()).filter((x) => x.sujet.startsWith("Il vous reste "))).toHaveLength(1);
    await reglage(t.titulaire, "credits_utilises", "399");
    await appel("/messages", { jeton: t.jeton, corps: { texte: "Bonjour" } });
    await appel("/messages", { jeton: t.jeton, corps: { texte: "Bonjour" } });
    expect((await courriels()).filter((x) => x.sujet === "Vos crédits du mois sont épuisés")).toHaveLength(1);
  });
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
    expect(((await (await env.FAUX.fetch("https://x/__journal")).json()) as Json[]).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/embeddings"))).toHaveLength(0);
  });

  it("dit l'essai possible, la grille et la devise du pays", async () => {
    const ch = await paiement((await inscrire("CH")).jeton);
    expect(ch).toMatchObject({ paiement: "reel", etat: "sans", essaiPossible: true, devise: "chf", renonciation: false, essai: { jours: 14, credits: 50 } });
    expect(ch.prix).toEqual({ plus: { mois: 2000, an: 19900 }, pro: { mois: 10000, an: 99000 }, ultra: { mois: 20000, an: 199000 } });
    const fr = await paiement((await inscrire("FR", `lea${++numero}@exemple.fr`)).jeton);
    expect(fr).toMatchObject({ devise: "eur", renonciation: true });
  });

  describe("la date du premier prélèvement", () => {
    afterEach(() => vi.useRealTimers());

    it("un essai commencé maintenant : sa fin à 14 jours, comme trial_period_days chez Stripe, et le rappel 3 jours avant", async () => {
      const t = await inscrire();
      const instant = Date.UTC(2026, 11, 20, 9, 30);
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(instant);
      const p = await paiement(t.jeton);
      vi.useRealTimers();
      expect(p.essaiPossible).toBe(true);
      expect(p.essai).toEqual({ jours: 14, credits: 50, fin: instant + 14 * JOUR, rappel: instant + 11 * JOUR });
      expect(p.essai.fin).toBe(instant + ESSAI.jours * JOUR);
      expect(p.essai.fin - p.essai.rappel).toBe(RAPPEL_ESSAI_JOURS * JOUR);
      // La même durée que la page de Checkout demande à Stripe.
      const c = await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "plus", rythme: "mois" } });
      expect(c.statut).toBe(200);
      const session = (await journal()).filter((x) => x.chemin === "/v1/checkout/sessions" && x.methode === "POST").at(-1);
      expect(Number(session?.corps["subscription_data[trial_period_days]"])).toBe(ESSAI.jours);
    });

    it("sans essai possible, ni fin ni rappel", async () => {
      const t = await inscrire();
      const { sub } = await abonner(t);
      await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
      const p = await paiement(t.jeton);
      expect(p).toMatchObject({ etat: "essai", essaiPossible: false });
      expect(p.essai).toEqual({ jours: 14, credits: 50 });
    });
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
    expect(client.idempotence).toBe(`clone-client-reel-${t.titulaire}`);
    const s = j.find((x) => x.chemin === "/v1/checkout/sessions" && x.methode === "POST")!.corps;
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
    // La période des crédits est l'essai lui-même.
    await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (_i, etat) => {
      const v = (c: string) => etat.storage.sql.exec<{ valeur: string }>("SELECT valeur FROM reglages WHERE cle = ?", c).toArray()[0]?.valeur;
      expect(v("periode")).toBe(`p:essai:${v("abo_debut")}`);
      expect(Number(v("periode_fin")) - Number(v("periode_debut"))).toBe(14 * JOUR);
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
    const s = (await journal()).filter((x) => x.chemin === "/v1/checkout/sessions" && x.methode === "POST").at(-1)!.corps;
    expect(s["subscription_data[trial_period_days]"]).toBeUndefined();
    expect(s["metadata[renonciation]"]).toBe("1");
  });

  it("une carte qui a déjà servi à l'essai d'un autre titulaire : cet essai est arrêté sans rien prélever, et « Votre offre » revient sans essai", async () => {
    const a = await inscrire();
    const x = await abonner(a, "plus", "mois", { carte: "carte-partagee" });
    await evenement("customer.subscription.created", { id: x.sub.id, object: "subscription", customer: x.sub.customer, metadata: { titulaire: a.titulaire } });
    // Le même titulaire, relu à nouveau : son propre essai n'est pas touché.
    await evenement("customer.subscription.updated", { id: x.sub.id, object: "subscription", customer: x.sub.customer, metadata: { titulaire: a.titulaire } });
    expect((await moi(a.jeton)).abonnement).toBe("essai");
    const b = await inscrire();
    const y = await abonner(b, "plus", "mois", { carte: "carte-partagee" });
    await evenement("customer.subscription.created", { id: y.sub.id, object: "subscription", customer: y.sub.customer, metadata: { titulaire: b.titulaire } });
    expect((await journal()).some((j) => j.chemin === `/v1/subscriptions/${y.sub.id}` && j.methode === "DELETE")).toBe(true);
    expect((await journal()).some((j) => j.chemin === `/v1/subscriptions/${y.sub.id}` && j.methode === "POST")).toBe(false);
    expect(await moi(b.jeton)).toMatchObject({ abonnement: "sans", attente: "abonnement" });
    expect(await paiement(b.jeton)).toMatchObject({ essaiPris: true, essaiPossible: false });
    // La page de paiement, sans essai, est aussi limitée à la carte (son empreinte borne l'essai).
    expect((await journal()).filter((j) => j.chemin === "/v1/checkout/sessions" && j.methode === "POST").at(-1)?.corps["payment_method_types[0]"]).toBe("card");
  });
});

describe("les places d'essai du mois", () => {
  const PLACES = Number(env.PLACES_GRATUITES);
  const debut = () => Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1);
  const prises = async () =>
    (await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM essais WHERE mode = 'reel' AND genre = 'place' AND le >= ?").bind(debut()).first<{ n: number }>())!.n;
  /** Ne laisser que `libres` places dans le mois. */
  const laisser = async (libres: number) => {
    const n = PLACES - libres - (await prises());
    for (let i = 0; i < n; i++) await env.ANNUAIRE.prepare("INSERT INTO essais (empreinte, genre, titulaire, mode, le) VALUES (?, 'place', ?, 'reel', ?)").bind(`place-${crypto.randomUUID()}`, `t_${crypto.randomUUID()}`, Date.now()).run();
  };
  // Le mois repart de zéro, avant et après : ces essais ne comptent pas ceux du reste du fichier, et ne leur prennent rien.
  const vider = () => env.ANNUAIRE.prepare("DELETE FROM essais").run();
  beforeEach(vider);
  afterEach(vider);
  const relire = (sub: Json, t: { titulaire: string }, type = "created") =>
    evenement(`customer.subscription.${type}`, { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });

  it("un essai refusé pour sa carte ne prend pas de place ; son adresse, elle, n'a plus d'essai, même après un effacement", async () => {
    const carte = `carte-${crypto.randomUUID()}`;
    const a = await inscrire();
    await relire((await abonner(a, "plus", "mois", { carte })).sub, a);
    await laisser(1);
    const b = await inscrire();
    const { sub } = await abonner(b, "plus", "mois", { carte });
    await relire(sub, b);
    expect(await moi(b.jeton)).toMatchObject({ abonnement: "sans", attente: "abonnement" });
    // La dernière place du mois est encore là pour quelqu'un d'autre.
    expect(await prises()).toBe(PLACES - 1);
    const c = await inscrire();
    expect((await paiement(c.jeton)).essaiPossible).toBe(true);
    // Le même événement relivré ne change rien.
    await relire(sub, b, "updated");
    expect(await prises()).toBe(PLACES - 1);
    expect((await paiement(b.jeton)).essaiPossible).toBe(false);
    expect((await appel("/compte", { jeton: b.jeton, methode: "DELETE" })).statut).toBe(200);
    expect((await paiement((await inscrire("CH", b.courriel)).jeton)).essaiPossible).toBe(false);
  });

  it("un essai accordé garde sa place : à la dernière, l'essai ferme pour les suivants", async () => {
    await laisser(1);
    const a = await inscrire();
    await relire((await abonner(a)).sub, a);
    expect(await prises()).toBe(PLACES);
    expect((await paiement((await inscrire()).jeton)).essaiPossible).toBe(false);
  });

  it("un refus dont l'instance n'a rien su (une panne après l'arrêt chez Stripe) : pas de second essai pour autant", async () => {
    const carte = `carte-${crypto.randomUUID()}`;
    const a = await inscrire();
    await relire((await abonner(a, "plus", "mois", { carte })).sub, a);
    const b = await inscrire();
    await relire((await abonner(b, "plus", "mois", { carte })).sub, b);
    await runInDurableObject(await instanceDe(env, b.titulaire, "europe"), async (_i, etat) => {
      etat.storage.sql.exec("DELETE FROM reglages WHERE cle = 'abo_essai_pris'");
    });
    expect(await paiement(b.jeton)).toMatchObject({ essaiPris: false, essaiPossible: false });
    expect(await prises()).toBe(1);
  });

  /** Ouvrir `n` pages de paiement à la fois : leurs sessions chez Stripe. */
  const ouvrir = async (t: { jeton: string }, n: number) => {
    // Le client de Stripe d'abord : les pages partent ensuite ensemble.
    await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "plus", rythme: "mois" } });
    const pages = await Promise.all(Array.from({ length: n }, () => appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "plus", rythme: "mois" } })));
    const sessions = Object.values((await etatStripe()).sessions as Record<string, Json>);
    return pages.map((p) => {
      expect(p.corps.essai).toBe(true);
      return sessions.find((s) => s.url === p.corps.url)!;
    });
  };
  const arretes = async (sub: Json) => (await journal()).filter((x) => x.methode === "DELETE" && x.chemin === `/v1/subscriptions/${sub.id}`).length;

  it("deux pages ouvertes à la fois : après un refus, la seconde ne donne pas d'essai, même avec une carte neuve", async () => {
    const carte = `carte-${crypto.randomUUID()}`;
    const a = await inscrire();
    await relire((await abonner(a, "plus", "mois", { carte })).sub, a);
    const b = await inscrire();
    const [une, deux] = await ouvrir(b, 2);
    await relire(await payer(une.id, { carte }), b);
    const second = await payer(deux.id);
    await relire(second, b);
    expect(await moi(b.jeton)).toMatchObject({ abonnement: "sans", attente: "abonnement" });
    expect(await arretes(second)).toBe(1);
    expect(await prises()).toBe(1);
  });

  it("deux pages ouvertes à la fois, le refus de la première perdu par l'instance (une panne) : la seconde ne donne pas d'essai", async () => {
    const carte = `carte-${crypto.randomUUID()}`;
    const a = await inscrire();
    await relire((await abonner(a, "plus", "mois", { carte })).sub, a);
    const b = await inscrire();
    const [une, deux] = await ouvrir(b, 2);
    await relire(await payer(une.id, { carte }), b);
    await runInDurableObject(await instanceDe(env, b.titulaire, "europe"), async (_i, etat) => {
      etat.storage.sql.exec("DELETE FROM reglages WHERE cle = 'abo_essai_pris'");
    });
    await relire(await payer(deux.id), b);
    expect((await moi(b.jeton)).abonnement).toBe("sans");
    expect(await prises()).toBe(1);
  });

  it("plusieurs pages ouvertes à la fois : un seul essai, même quand le premier s'arrête en route", async () => {
    const carte = `carte-${crypto.randomUUID()}`;
    const a = await inscrire();
    await relire((await abonner(a, "plus", "mois", { carte })).sub, a);
    const b = await inscrire();
    const [une, deux, trois] = await ouvrir(b, 3);
    const premier = await payer(une.id, { carte: "carte-de-b" });
    await relire(premier, b);
    // Une page payée pendant l'essai : elle est arrêtée, l'essai en cours reste.
    const second = await payer(deux.id, { carte: "carte-de-b" });
    await relire(second, b);
    expect(await arretes(second)).toBe(1);
    expect(await ligne(b.titulaire)).toMatchObject({ statut: "essai", abonnement: premier.id });
    // Le premier relu encore : toujours le sien.
    await relire(premier, b, "updated");
    expect((await moi(b.jeton)).abonnement).toBe("essai");
    // Il s'arrête (une carte d'un autre), puis la dernière page est payée avec la première carte.
    const moyen = (await etatStripe()).abonnements[premier.id].default_payment_method;
    await faux(`/__moyen/${moyen}`, { card: { fingerprint: carte } });
    await relire(premier, b, "updated");
    const troisieme = await payer(trois.id, { carte: "carte-de-b" });
    await relire(troisieme, b);
    expect((await moi(b.jeton)).abonnement).toBe("sans");
    expect(await arretes(troisieme)).toBe(1);
    expect(await prises()).toBe(2);
  });

  it("le mois plein entre la page et son paiement : l'essai est arrêté, rien n'est noté, et la personne en garde le droit", async () => {
    await laisser(1);
    const a = await inscrire();
    const b = await inscrire();
    const [pa] = await ouvrir(a, 1);
    const [pb] = await ouvrir(b, 1);
    const sa = await payer(pa.id);
    await relire(sa, a);
    const sb = await payer(pb.id, { carte: "carte-de-b" });
    await relire(sb, b);
    expect(await prises()).toBe(PLACES);
    expect(await arretes(sb)).toBe(1);
    expect(await moi(b.jeton)).toMatchObject({ abonnement: "sans", attente: "abonnement" });
    // L'essai déjà accordé ne souffre pas du mois plein.
    await relire(sa, a, "updated");
    expect((await moi(a.jeton)).abonnement).toBe("essai");
    // Le mois d'après (les places parties sont du mois passé) : l'essai s'ouvre, avec la même carte.
    await env.ANNUAIRE.prepare("UPDATE essais SET le = ?").bind(debut() - JOUR).run();
    expect(await paiement(b.jeton)).toMatchObject({ essaiPris: false, essaiPossible: true });
    await relire((await abonner(b, "plus", "mois", { carte: "carte-de-b" })).sub, b);
    expect((await moi(b.jeton)).abonnement).toBe("essai");
  });

  it("des pages payées au même instant ne dépassent pas les places du mois", async () => {
    await laisser(2);
    const gens = [];
    for (let i = 0; i < 6; i++) {
      const t = await inscrire();
      gens.push({ t, page: (await ouvrir(t, 1))[0] });
    }
    const subs: Json[] = [];
    for (const g of gens) subs.push(await payer(g.page.id));
    await Promise.all(gens.map((g, i) => relire(subs[i], g.t)));
    expect(await prises()).toBe(PLACES);
    const etats = await Promise.all(gens.map(async (g) => (await moi(g.t.jeton)).abonnement));
    expect(etats.filter((e) => e === "essai")).toHaveLength(2);
    // Ceux qui arrivent trop tard gardent leur droit : le mois d'après, l'essai leur est ouvert, et accordé avec une carte.
    await env.ANNUAIRE.prepare("UPDATE essais SET le = ?").bind(debut() - JOUR).run();
    const perdants = gens.filter((_g, i) => etats[i] !== "essai");
    for (const g of perdants) expect(await paiement(g.t.jeton)).toMatchObject({ essaiPris: false, essaiPossible: true });
    await relire((await abonner(perdants[0].t)).sub, perdants[0].t);
    expect((await moi(perdants[0].t.jeton)).abonnement).toBe("essai");
  });

  it("la carte illisible (une panne de Stripe), puis le mois plein : rien n'est noté, la personne garde son droit", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t);
    await faux("/__panne", { methode: "GET", fin: `/v1/payment_methods/${sub.default_payment_method}`, statut: 500 });
    expect((await relire(sub, t)).statut).toBe(503);
    expect((await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM essais WHERE titulaire = ?").bind(t.titulaire).first<{ n: number }>())!.n).toBe(0);
    await laisser(0);
    await relire(sub, t);
    expect(await arretes(sub)).toBe(1);
    await env.ANNUAIRE.prepare("UPDATE essais SET le = ?").bind(debut() - JOUR).run();
    expect(await paiement(t.jeton)).toMatchObject({ essaiPris: false, essaiPossible: true });
  });

  /** Des jours offerts par l'équipe chez Stripe : un abonnement déjà payé repasse en essai, relu deux fois. */
  const offrirDesJours = async (sub: Json, t: { titulaire: string }) => {
    await changer(sub.id, { status: "trialing", trial_end: Math.floor(Date.now() / 1000) + 7 * 86_400 });
    await relire(sub, t, "updated");
    await relire(sub, t, "updated");
  };
  const payerSansEssai = async (sub: Json, t: { jeton: string; titulaire: string }) => {
    await changer(sub.id, { status: "active", trial_end: null });
    await relire(sub, t);
    expect((await moi(t.jeton)).abonnement).toBe("actif");
  };

  it("un abonnement payé après un premier essai, remis en essai chez Stripe : gardé, même avec la carte d'un autre essai", async () => {
    const carte = `carte-${crypto.randomUUID()}`;
    const a = await inscrire();
    await relire((await abonner(a, "plus", "mois", { carte })).sub, a);
    const b = await inscrire();
    const premier = (await abonner(b)).sub;
    await relire(premier, b);
    await changer(premier.id, { status: "canceled", ended_at: Math.floor(Date.now() / 1000) });
    await relire(premier, b, "deleted");
    expect((await moi(b.jeton)).abonnement).toBe("sans");
    const { sub } = await abonner(b, "plus", "mois", { carte });
    await payerSansEssai(sub, b);
    await offrirDesJours(sub, b);
    expect((await moi(b.jeton)).abonnement).toBe("essai");
    expect(await arretes(sub)).toBe(0);
  });

  it("un abonnement payé sans essai, remis en essai chez Stripe quand le mois est plein : gardé, sans prendre de place", async () => {
    await laisser(0);
    const t = await inscrire();
    const { sub } = await abonner(t);
    await payerSansEssai(sub, t);
    await offrirDesJours(sub, t);
    expect((await moi(t.jeton)).abonnement).toBe("essai");
    expect(await arretes(sub)).toBe(0);
    expect(await prises()).toBe(PLACES);
  });

  it("un essai déjà tenu mais sans place notée (commencé avant le compte des places) : gardé quand le mois est plein", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t);
    await relire(sub, t);
    await env.ANNUAIRE.prepare("DELETE FROM essais WHERE genre = 'place'").run();
    await laisser(0);
    await relire(sub, t, "updated");
    expect((await moi(t.jeton)).abonnement).toBe("essai");
    expect(await arretes(sub)).toBe(0);
  });

  it("« Commencer maintenant » payé pendant qu'une relecture de l'essai lit une carte déjà servie : l'abonnement est gardé", async () => {
    const carte = `carte-${crypto.randomUUID()}`;
    const a = await inscrire();
    await relire((await abonner(a, "plus", "mois", { carte })).sub, a);
    const b = await inscrire();
    const { sub } = await abonner(b);
    await relire(sub, b);
    const moyen = (await etatStripe()).abonnements[sub.id].default_payment_method;
    await faux(`/__moyen/${moyen}`, { card: { fingerprint: carte } });
    await faux("/__retenir", { methode: "GET", fin: `/v1/payment_methods/${moyen}` });
    const relecture = relire(sub, b, "updated");
    await vi.waitFor(async () => expect(((await (await faux("/__retenues")).json()) as Json).prises).toBe(1), { timeout: 10_000, interval: 20 });
    expect((await appel("/paiement/maintenant", { jeton: b.jeton, corps: {} })).statut).toBe(200);
    await faux("/__lacher", {});
    await relecture;
    expect((await moi(b.jeton)).abonnement).toBe("actif");
    expect(await arretes(sub)).toBe(0);
  });

  /** Un essai en cours dont la carte est devenue celle d'un autre : sa prochaine relecture l'arrête. */
  const essaiAArreter = async (rythme: "mois" | "an" = "mois") => {
    const carte = `carte-${crypto.randomUUID()}`;
    const a = await inscrire();
    await relire((await abonner(a, "plus", "mois", { carte })).sub, a);
    const b = await inscrire();
    const { sub } = await abonner(b, "plus", rythme);
    await relire(sub, b);
    const moyen = (await etatStripe()).abonnements[sub.id].default_payment_method as string;
    await faux(`/__moyen/${moyen}`, { card: { fingerprint: carte } });
    return { b, sub, moyen };
  };
  const retenue = () => vi.waitFor(async () => expect(((await (await faux("/__retenues")).json()) as Json).prises).toBe(1), { timeout: 10_000, interval: 20 });
  const rendu = async (sub: Json) => ((await etatStripe()).avoirs as Json[]).filter((x) => x.invoice === sub.latest_invoice);
  const maintenantPaye = async (t: { jeton: string }) => expect((await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} })).statut).toBe(200);

  it("un essai à arrêter, payé chez Stripe sans que l'instance le sache encore : relu avant l'arrêt, il est gardé", async () => {
    const { b, sub, moyen } = await essaiAArreter();
    await faux("/__retenir", { methode: "GET", fin: `/v1/payment_methods/${moyen}` });
    const relecture = relire(sub, b, "updated");
    await retenue();
    await changer(sub.id, { status: "active", trial_end: null });
    await faux("/__lacher", {});
    expect((await relecture).statut).toBe(200);
    expect((await moi(b.jeton)).abonnement).toBe("actif");
    expect(await arretes(sub)).toBe(0);
  });

  it.each(["mois", "an"] as const)("un essai payé juste pendant son arrêt (%s) : arrêté, et remboursé en entier, une fois", async (rythme) => {
    const { b, sub } = await essaiAArreter(rythme);
    await faux("/__retenir", { methode: "DELETE", fin: `/v1/subscriptions/${sub.id}` });
    const relecture = relire(sub, b, "updated");
    await retenue();
    await maintenantPaye(b);
    await faux("/__lacher", {});
    await relecture;
    expect((await moi(b.jeton)).abonnement).toBe("sans");
    await relire(sub, b, "deleted");
    const s = (await etatStripe()).abonnements[sub.id];
    const f = (await etatStripe()).factures[s.latest_invoice];
    expect(f.amount_paid).toBeGreaterThan(0);
    expect(f.post_payment_credit_notes_amount).toBe(f.amount_paid);
    expect(await rendu(s)).toHaveLength(1);
  });

  it("un essai arrêté sans avoir été payé : aucun avoir, et un remboursement impossible ne bloque pas l'arrêt", async () => {
    const { b, sub } = await essaiAArreter();
    await faux("/__panne", { methode: "GET", fin: "/v1/invoices", statut: 500 });
    expect((await relire(sub, b, "updated")).statut).toBe(200);
    expect((await moi(b.jeton)).abonnement).toBe("sans");
    expect(await arretes(sub)).toBe(1);
    expect((await etatStripe()).avoirs).toHaveLength(0);
  });

  it("un arrêt ou un remboursement en panne : dit au journal, avec l'abonnement", async () => {
    const dit = vi.spyOn(console, "log");
    try {
      const lignes = (sub: Json) => dit.mock.calls.filter(([x]) => typeof x === "string" && x.includes("essai-arrete-remboursement-a-verifier") && x.includes(sub.id)).length;
      const un = await essaiAArreter();
      await faux("/__panne", { methode: "DELETE", fin: `/v1/subscriptions/${un.sub.id}`, statut: 500 });
      expect((await relire(un.sub, un.b, "updated")).statut).toBe(503);
      expect(lignes(un.sub)).toBe(1);
      const deux = await essaiAArreter();
      await faux("/__panne", { methode: "GET", fin: "/v1/invoices", statut: 500 });
      expect((await relire(deux.sub, deux.b, "updated")).statut).toBe(200);
      expect(lignes(deux.sub)).toBe(1);
    } finally {
      dit.mockRestore();
    }
  });

  it("une réponse de Stripe partie avant le paiement et arrivée après ne ramène pas l'abonné à l'essai", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t);
    await relire(sub, t);
    await faux("/__retenir", { methode: "GET", fin: `/v1/subscriptions/${sub.id}`, apres: true });
    const relecture = relire(sub, t, "updated");
    await retenue();
    await maintenantPaye(t);
    await faux("/__lacher", {});
    await relecture;
    expect((await moi(t.jeton)).abonnement).toBe("actif");
    expect(await ligne(t.titulaire)).toMatchObject({ statut: "actif", abonnement: sub.id });
  });

  it("à la dernière place, le même abonnement lu plusieurs fois à la fois garde son essai", async () => {
    await laisser(1);
    const t = await inscrire();
    const { sub } = await abonner(t);
    await Promise.all([1, 2, 3, 4].map(() => relire(sub, t, "updated")));
    expect((await moi(t.jeton)).abonnement).toBe("essai");
    expect(await arretes(sub)).toBe(0);
    expect(await prises()).toBe(PLACES);
  });

  it("une adresse changée pendant l'essai ne prend pas une seconde place, ni ce mois-ci ni le suivant", async () => {
    const a = await inscrire();
    const { sub } = await abonner(a);
    await relire(sub, a);
    expect(await prises()).toBe(1);
    // L'essai a commencé le mois passé : l'événement qui suit ne le compte pas dans celui-ci.
    await env.ANNUAIRE.prepare("UPDATE essais SET le = ? WHERE titulaire = ?").bind(debut() - JOUR, a.titulaire).run();
    await env.ANNUAIRE.prepare("UPDATE titulaires SET empreinte_courriel = ? WHERE id = ?").bind(`autre-${a.titulaire}`, a.titulaire).run();
    await relire(sub, a, "updated");
    expect(await prises()).toBe(0);
  });

  it("un essai accordé est compté même si l'adresse, changée avant de payer, était déjà notée pour un autre", async () => {
    const a = await inscrire();
    await relire((await abonner(a)).sub, a);
    const b = await inscrire();
    const corps = { offre: "plus", rythme: "mois" };
    const page = await appel("/paiement/commencer", { jeton: b.jeton, corps });
    const session = Object.values((await etatStripe()).sessions as Record<string, Json>).find((s) => s.url === page.corps.url)!;
    const notee = (await env.ANNUAIRE.prepare("SELECT empreinte_courriel AS e FROM titulaires WHERE id = ?").bind(a.titulaire).first<{ e: string }>())!.e;
    await env.ANNUAIRE.prepare("UPDATE titulaires SET empreinte_courriel = ? WHERE id = ?").bind(`libre-${a.titulaire}`, a.titulaire).run();
    await env.ANNUAIRE.prepare("UPDATE titulaires SET empreinte_courriel = ? WHERE id = ?").bind(notee, b.titulaire).run();
    await relire(await payer(session.id), b);
    expect((await moi(b.jeton)).abonnement).toBe("essai");
    expect(await prises()).toBe(2);
  });

  it("hors de Suisse, un essai payé que la porte n'a pas pu appliquer se reprend par « Commencer », sans autre accord", async () => {
    const t = await inscrire("FR", `reprise${++numero}@exemple.fr`);
    const { sub } = await abonner(t);
    await faux("/__panne", { methode: "GET", fin: `/v1/payment_methods/${sub.default_payment_method}`, statut: 500 });
    expect((await relire(sub, t)).statut).toBe(503);
    expect((await moi(t.jeton)).abonnement).toBe("sans");
    expect((await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "plus", rythme: "mois" } })).statut).toBe(409);
    expect((await moi(t.jeton)).abonnement).toBe("essai");
    expect(await prises()).toBe(1);
  });

  it("un essai déjà accordé, arrêté pour une carte changée en route, ne rend pas sa place : ses crédits ont été donnés", async () => {
    const carte = `carte-${crypto.randomUUID()}`;
    const a = await inscrire();
    await relire((await abonner(a, "plus", "mois", { carte })).sub, a);
    const b = await inscrire();
    const { sub } = await abonner(b);
    await relire(sub, b);
    expect((await moi(b.jeton)).abonnement).toBe("essai");
    const avant = await prises();
    const moyen = (await etatStripe()).abonnements[sub.id].default_payment_method;
    await faux(`/__moyen/${moyen}`, { card: { fingerprint: carte } });
    await relire(sub, b, "updated");
    expect((await moi(b.jeton)).abonnement).toBe("sans");
    expect(await prises()).toBe(avant);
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
    const refus = await duService();
    expect(refus).toHaveLength(1);
    expect(refus[0].sujet).toBe("Paiement de 20\u00A0CHF refusé");
    expect(refus[0].a).toBe(t.courriel);
    // Comme la toile (Mail-Paiement-refuse) : le montant et la date du refus au titre, puis la pause du clone 14 jours
    // après, les deux dans le fuseau du titulaire (dateCourriel).
    const [le, fuseau] = await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (o) => {
      const m = (o as unknown as { m: Magasin }).m;
      return [Number(m.reglage("abo_impaye_le")), m.config().fuseau] as const;
    });
    expect(le).toBeGreaterThan(0);
    const jour = (quand: number) => dateFr(new Date(quand), fuseau, false).replace(" ", "\u00A0");
    expect(refus[0].texte.split("\n")[0]).toBe(`Le paiement de 20\u00A0CHF du\u00A0${jour(le)} a été refusé`);
    expect(refus[0].texte).toContain(`Sans paiement, Zephi se met en pause le\u00A0${jour(le + 14 * JOUR)}.`);
    // Le bandeau : le montant en grand, la date dessous. On le lit sans balises ni insécables.
    const titre = refus[0].html.match(/<h1[^>]*>(.*?)<\/h1>/)![1].replace(/<[^>]*>/g, " ").replace(/[\s\u00A0]+/g, " ").trim();
    expect(titre).toBe(`Paiement de 20 CHF refusé le ${jour(le).replace(/\u00A0/g, " ")}`);
    expect(refus[0].html).toContain("https://app.megga.ai/clone/reglages/forfait");
    // Une relivraison ne renvoie rien.
    await evenement("invoice.payment_failed", facture);
    expect(await duService()).toHaveLength(1);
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
    const pause = (await duService()).at(-1)!;
    expect(pause.sujet).toBe("Zephi est en pause");
    expect(pause.texte).toContain("Le paiement de 20\u00A0CHF");
    // Le prénom du clone (Zephi, celui d'avant l'onboarding), dans le thème clair, et sa mascotte sous la couverture.
    expect(pause.html).toContain('name="supported-color-schemes" content="light only"');
    expect(pause.html.match(/<img [^>]*>/g)).toEqual([expect.stringContaining("/courriels/logo-bandeau.png"), expect.stringContaining("/courriels/bandeau-pause-zephi.png")]);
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
    // L'arrêt, à la date de Stripe (l'événement arrive après) : 4 mois commencés à 20, 199 - 80 = 119 rendus.
    expect(await sansLe(t.titulaire)).toBeNull();
    await changer(sub.id, { status: "canceled", ended_at: fin / 1000 });
    const avant = Date.now();
    await evenement("customer.subscription.deleted", { id: sub.id, object: "subscription", customer: sub.customer });
    const date = await sansLe(t.titulaire);
    expect(date).toBeGreaterThanOrEqual(avant);
    const avoirs = (await etatStripe()).avoirs;
    expect(avoirs).toHaveLength(1);
    expect(avoirs[0]).toMatchObject({ refund_amount: "11900", "lines[0][unit_amount]": "11900", "metadata[usage]": "clone-annuel" });
    // Relivré plus tard (une autre clé d'idempotence n'y change rien) : aucun second avoir.
    await evenement("customer.subscription.deleted", { id: sub.id, object: "subscription", customer: sub.customer });
    expect((await etatStripe()).avoirs).toHaveLength(1);
    expect(await moi(t.jeton)).toMatchObject({ abonnement: "sans", attente: "abonnement" });
    expect(await ligne(t.titulaire)).toMatchObject({ statut: "sans" });
    // La relivraison ne déplace pas la date.
    expect(await sansLe(t.titulaire)).toBe(date);
  });

  it("l'effacement du compte arrête chaque abonnement vivant, rembourse l'annuel, ferme les pages ouvertes et efface le client chez Stripe", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t, "pro", "an", { corps: {} });
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    // L'année commencée il y a dix jours.
    await changer(sub.id, { debut: Math.floor((Date.now() - 10 * JOUR) / 1000) });
    expect((await appel("/compte", { jeton: t.jeton, methode: "DELETE" })).statut).toBe(200);
    const j = await journal();
    expect(j.some((x) => x.methode === "DELETE" && x.chemin === `/v1/subscriptions/${sub.id}`)).toBe(true);
    expect(j.some((x) => x.methode === "DELETE" && x.chemin === `/v1/customers/${sub.customer}`)).toBe(true);
    // Le premier mois commencé à 100, le reste des 990 rendu.
    expect((await etatStripe()).avoirs).toMatchObject([{ refund_amount: "89000", "metadata[usage]": "clone-annuel" }]);
  });

  describe("la suppression du compte rend le solde des crédits achetés (conditions § 10)", () => {
    const poser = async (t: string, cle: string, valeur: string) =>
      runInDurableObject(await instanceDe(env, t, "europe"), async (_i, etat) => {
        etat.storage.sql.exec("INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", cle, valeur);
      });
    /** Un abonné Plus au mois (400 crédits compris) qui a acheté ces paquets, dans cet ordre ; rend leurs factures. */
    async function acheteur(...paquets: number[]) {
      const t = await inscrire();
      const { sub } = await abonner(t);
      await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
      await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
      // Un fichier d'essais n'a que cinquante essais au mois (PLACES_GRATUITES, vitest.config.ts) : celui-ci rend sa place.
      await env.ANNUAIRE.prepare("UPDATE essais SET le = 0 WHERE titulaire = ?").bind(t.titulaire).run();
      for (const credits of paquets) expect((await appel("/paiement/credits", { jeton: t.jeton, corps: { credits, cle: `achat-${crypto.randomUUID()}` } })).statut).toBe(200);
      const achats = Object.values((await etatStripe()).factures as Record<string, Json>).filter((f) => f.metadata?.genre === "achat" && f.customer === sub.customer);
      return { t, sub, achats };
    }
    /** Un geste fait chez Stripe hors du clone (le tableau de bord), qui doit réussir. */
    async function chezStripe(chemin: string, corps: Record<string, string>): Promise<Json> {
      const r = await env.STRIPE_API!.fetch(`https://api.stripe.com${chemin}`, { method: "POST", headers: { authorization: "Bearer rk_live_cle-des-essais" }, body: new URLSearchParams(corps).toString() });
      expect(r.status).toBe(200);
      return (await r.json()) as Json;
    }
    const supprimer = (t: { jeton: string }) => appel("/compte", { jeton: t.jeton, methode: "DELETE" });
    const avoirs = async () => ((await etatStripe()).avoirs as Json[]).map((a) => [a.invoice, a.refund_amount, a["metadata[usage]"]]);

    it("rien d'utilisé : tout est rendu, avant l'effacement du client chez Stripe", async () => {
      const { t, sub, achats } = await acheteur(100);
      expect((await supprimer(t)).statut).toBe(200);
      expect(await avoirs()).toEqual([[achats[0].id, "600", "clone-solde"]]);
      const j = await journal();
      expect(j.findIndex((x) => x.chemin === "/v1/credit_notes" && x.methode === "POST")).toBeLessThan(j.findIndex((x) => x.methode === "DELETE" && x.chemin === `/v1/customers/${sub.customer}`));
    });

    it("les crédits utilisés ne se rendent pas : les plus anciens sont pris d'abord, les compris et les offerts avant eux", async () => {
      const { t, achats } = await acheteur(100, 500);
      await poser(t.titulaire, "credits_offerts", "20");
      // 400 compris, 20 offerts, puis 130 achetés : le premier paquet et 30 du second.
      await poser(t.titulaire, "credits_utilises", "550");
      expect((await supprimer(t)).statut).toBe(200);
      expect(await avoirs()).toEqual([[achats[1].id, "2820", "clone-solde"]]);
    });

    it("sur deux paquets : le dernier en entier, puis ce qui reste du premier", async () => {
      const { t, achats } = await acheteur(500, 100);
      await poser(t.titulaire, "credits_utilises", "450");
      expect((await supprimer(t)).statut).toBe(200);
      expect(await avoirs()).toEqual([[achats[1].id, "600", "clone-solde"], [achats[0].id, "2700", "clone-solde"]]);
    });

    /** Une tranche de l'usage payée, vue par son événement. */
    const tranche = (sub: Json, credits: number) => evenement("invoice.paid", { id: `in_${crypto.randomUUID()}`, object: "invoice", customer: sub.customer, amount_paid: credits * 6, metadata: { usage: "clone-credits", credits: String(credits), genre: "usage" } });

    it("tout utilisé, puis une tranche de l'usage : rien n'est rendu, ni son reste reporté à la période suivante", async () => {
      const { t, sub } = await acheteur(100);
      await poser(t.titulaire, "credits_utilises", "500");
      await tranche(sub, 10);
      await poser(t.titulaire, "credits_utilises", "505");
      // La période se ferme : les 5 crédits qui restent de la tranche rejoignent les achetés.
      await poser(t.titulaire, "periode", "ancienne");
      expect((await paiement(t.jeton)).achetes).toBe(5);
      expect((await supprimer(t)).statut).toBe(200);
      expect(await avoirs()).toEqual([]);
    });

    it("une période fermée : ce qu'elle a pris sur les achetés ne se rend pas", async () => {
      const { t, achats } = await acheteur(100);
      await poser(t.titulaire, "credits_utilises", "430");
      await poser(t.titulaire, "periode", "ancienne");
      expect((await paiement(t.jeton)).achetes).toBe(70);
      expect((await supprimer(t)).statut).toBe(200);
      expect(await avoirs()).toEqual([[achats[0].id, "420", "clone-solde"]]);
    });

    it("l'usage d'abord, un paquet ensuite : le paquet intact est rendu en entier", async () => {
      const { t, sub } = await acheteur();
      await poser(t.titulaire, "credits_utilises", "400");
      await tranche(sub, 300);
      await poser(t.titulaire, "credits_utilises", "700");
      expect((await appel("/paiement/credits", { jeton: t.jeton, corps: { credits: 500, cle: `achat-${crypto.randomUUID()}` } })).statut).toBe(200);
      expect((await supprimer(t)).statut).toBe(200);
      expect((await avoirs()).map((a) => a[1])).toEqual(["3000"]);
    });

    it("tout utilisé, puis une montée d'offre ou des crédits offerts : rien d'utilisé ne redevient remboursable", async () => {
      const a = await acheteur(100);
      await poser(a.t.titulaire, "credits_utilises", "500");
      await changer(a.sub.id, { prix: "price_clone_ultra_mois_chf" });
      await evenement("customer.subscription.updated", { id: a.sub.id, object: "subscription", customer: a.sub.customer });
      expect((await moi(a.t.jeton)).credits.inclus).toBe(4500);
      expect((await supprimer(a.t)).statut).toBe(200);
      const b = await acheteur(100);
      await poser(b.t.titulaire, "credits_utilises", "500");
      expect((await appel("/interne/admin/credits", { jeton: ADMIN, corps: { titulaire: b.t.titulaire, credits: 100, cle: `don-${crypto.randomUUID()}` } })).statut).toBe(200);
      expect((await supprimer(b.t)).statut).toBe(200);
      const c = await acheteur(100);
      await poser(c.t.titulaire, "credits_utilises", "500");
      await runInDurableObject(await instanceDe(env, c.t.titulaire, "europe"), async (o) => void (await o.offrirCredits(`parrainage:${crypto.randomUUID()}:parrain`, 100, "parrain")));
      expect((await supprimer(c.t)).statut).toBe(200);
      expect(await avoirs()).toEqual([]);
    });

    it("un paquet payé que l'instance n'avait pas encore compté est rendu", async () => {
      const { t, achats } = await acheteur(100);
      await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (_i, etat) => {
        etat.storage.sql.exec("DELETE FROM credits_vus WHERE cle = ?", `facture:${achats[0].id}`);
      });
      await poser(t.titulaire, "credits_achetes", "0");
      await poser(t.titulaire, "credits_remboursables", "0");
      expect((await supprimer(t)).statut).toBe(200);
      expect(await avoirs()).toEqual([[achats[0].id, "600", "clone-solde"]]);
    });

    it("un avoir fait dans le tableau de bord de Stripe : sa part quitte le solde", async () => {
      const { t, achats } = await acheteur(500);
      await poser(t.titulaire, "credits_utilises", "500");
      // 100 crédits utilisés, 100 rendus au tableau de bord : il en reste 300.
      await chezStripe("/v1/credit_notes", { invoice: achats[0].id, refund_amount: "600" });
      expect((await supprimer(t)).statut).toBe(200);
      expect((await avoirs()).map((a) => a[1])).toEqual(["600", "1800"]);
    });

    it("plus de cent factures : l'achat de la seconde page est vu", async () => {
      const { t, sub, achats } = await acheteur(100);
      await Promise.all(
        Array.from({ length: 101 }, async () => {
          const f = await chezStripe("/v1/invoices", { customer: sub.customer, currency: "chf", "metadata[usage]": "clone-credits", "metadata[genre]": "usage", "metadata[credits]": "10" });
          await faux(`/__facture/${f.id}`, { status: "paid", amount_paid: 60 });
        }),
      );
      expect((await supprimer(t)).statut).toBe(200);
      expect(await avoirs()).toEqual([[achats[0].id, "600", "clone-solde"]]);
      expect((await journal()).filter((x) => x.methode === "GET" && x.chemin === "/v1/invoices" && x.corps?.starting_after)).not.toHaveLength(0);
    });

    it("l'abonnement déjà fini : les crédits compris du mois ne se reprennent pas sur les achetés", async () => {
      const { t, sub, achats } = await acheteur(100);
      await poser(t.titulaire, "credits_utilises", "400");
      await changer(sub.id, { status: "canceled", ended_at: Math.floor(Date.now() / 1000) });
      await evenement("customer.subscription.deleted", { id: sub.id, object: "subscription", customer: sub.customer });
      expect((await supprimer(t)).statut).toBe(200);
      expect(await avoirs()).toEqual([[achats[0].id, "600", "clone-solde"]]);
    });

    it("l'équipe avait déjà rendu une part : seul le reste l'est", async () => {
      const { t, achats } = await acheteur(100);
      const r = await appel("/interne/admin/rembourser", { jeton: ADMIN, corps: { titulaire: t.titulaire, facture: achats[0].id, montant: 150, motif: "Rétractation", cle: `remb-${crypto.randomUUID()}` } });
      expect(r.statut).toBe(200);
      expect((await supprimer(t)).statut).toBe(200);
      expect((await avoirs()).map((a) => a[1])).toEqual(["150", "450"]);
    });

    it("une panne de Stripe arrête l'effacement, et le nouvel essai ne rend rien deux fois", async () => {
      const { t, achats } = await acheteur(500, 100);
      // Le premier avoir passe ; l'effacement du client tombe : tout est à refaire, les avoirs non.
      await faux("/__panne", { methode: "DELETE", fin: `/v1/customers/${achats[0].customer}`, statut: 500 });
      expect((await supprimer(t)).statut).toBe(502);
      expect((await supprimer(t)).statut).toBe(200);
      expect((await avoirs()).map((a) => a[1])).toEqual(["600", "3000"]);
    });

    it("un avoir en panne : le compte reste, les crédits sont déjà retirés ; le nouvel essai prend une autre clé et rend", async () => {
      const { t } = await acheteur(100);
      await faux("/__panne", { methode: "POST", fin: "/v1/credit_notes", statut: 500 });
      expect((await supprimer(t)).statut).toBe(502);
      expect(await ligne(t.titulaire)).not.toBeNull();
      expect((await paiement(t.jeton)).achetes).toBe(0);
      expect((await supprimer(t)).statut).toBe(200);
      expect((await avoirs()).map((a) => a[1])).toEqual(["600"]);
    });

    it("un avoir en panne : l'usage à la tranche s'éteint, la carte n'est plus prélevée", async () => {
      const { t } = await acheteur(100);
      expect((await appel("/paiement/usage", { jeton: t.jeton, methode: "PUT", corps: { actif: true } })).corps.usage).toMatchObject({ actif: true });
      await poser(t.titulaire, "credits_utilises", "400");
      await faux("/__panne", { methode: "POST", fin: "/v1/credit_notes", statut: 500 });
      expect((await supprimer(t)).statut).toBe(502);
      expect((await paiement(t.jeton)).usage).toMatchObject({ actif: false });
      expect((await supprimer(t)).statut).toBe(200);
      expect((await avoirs()).map((a) => a[1])).toEqual(["600"]);
    });

    it("l'avoir passé, sa réponse perdue : le nouvel essai le retrouve et n'en refait pas, même après l'oubli des clés", async () => {
      const { t } = await acheteur(500);
      // 100 crédits restent : un second avoir tiendrait encore sur la facture.
      await poser(t.titulaire, "credits_utilises", "800");
      await faux("/__panne", { methode: "POST", fin: "/v1/credit_notes", statut: 500, apres: true });
      expect((await supprimer(t)).statut).toBe(502);
      await faux("/__oublier", {});
      const espion = vi.spyOn(console, "log");
      try {
        expect((await supprimer(t)).statut).toBe(200);
        // Retrouvé, et non pris pour un remboursement de l'équipe.
        expect(espion.mock.calls.flat().join()).not.toContain("solde-a-verifier");
      } finally {
        espion.mockRestore();
      }
      expect((await avoirs()).map((a) => a[1])).toEqual(["600"]);
    });

    it("remboursé par l'équipe pendant que le plan attend : ce montant se déduit", async () => {
      for (const [rendu, attendu] of [[600, ["600"]], [200, ["200", "400"]]] as const) {
        const { t, achats } = await acheteur(500);
        await poser(t.titulaire, "credits_utilises", "800");
        await faux("/__panne", { methode: "POST", fin: "/v1/credit_notes", statut: 500 });
        expect((await supprimer(t)).statut).toBe(502);
        expect((await appel("/interne/admin/rembourser", { jeton: ADMIN, corps: { titulaire: t.titulaire, facture: achats[0].id, montant: rendu, motif: "Geste", cle: `remb-${crypto.randomUUID()}` } })).statut).toBe(200);
        expect((await supprimer(t)).statut).toBe(200);
        expect((await avoirs()).filter((a) => a[0] === achats[0].id).map((a) => a[1])).toEqual(attendu);
      }
    });

    it("le journal dit ce qui reste dû, déduction faite, et ne donne pas à vérifier un avoir passé", async () => {
      const { t, achats } = await acheteur(500);
      const lignes: Json[] = [];
      const espion = vi.spyOn(console, "log").mockImplementation((x) => void (String(x).includes('"solde-') && lignes.push(JSON.parse(String(x)))));
      try {
        await faux("/__panne", { methode: "POST", fin: "/v1/credit_notes", statut: 500 });
        expect((await supprimer(t)).statut).toBe(502);
        await chezStripe("/v1/credit_notes", { invoice: achats[0].id, refund_amount: "1000" });
        await faux("/__panne", { methode: "POST", fin: "/v1/credit_notes", statut: 500 });
        expect((await supprimer(t)).statut).toBe(502);
        expect((await supprimer(t)).statut).toBe(200);
      } finally {
        espion.mockRestore();
      }
      expect(lignes.map((l) => [l.porte, l.montant])).toEqual([["solde-en-attente", 3000], ["solde-en-attente", 2000], ["solde-reduit", 2000]]);
      expect((await avoirs()).map((a) => a[1])).toEqual(["1000", "2000"]);
    });

    it("l'effacement à douze mois passe un plan resté en attente, sans en faire de nouveau", async () => {
      const a = await acheteur(100);
      await faux("/__panne", { methode: "POST", fin: "/v1/credit_notes", statut: 500 });
      expect((await supprimer(a.t)).statut).toBe(502);
      const effacer = async (id: string) => {
        await env.ANNUAIRE.prepare("UPDATE titulaires SET etat = 'efface', efface_etape = 'decidee' WHERE id = ?").bind(id).run();
        await arreterPourEffacement(env, id, "efface");
      };
      await effacer(a.t.titulaire);
      expect((await avoirs()).map((x) => x[1])).toEqual(["600"]);
      const b = await acheteur(100);
      await effacer(b.t.titulaire);
      expect(await avoirs()).toHaveLength(1);
    });

    it("deux suppressions en même temps, une dépense entre elles : un seul avoir par facture", async () => {
      const { t, achats } = await acheteur(100);
      const s = await instanceDe(env, t.titulaire, "europe");
      const lu = [{ facture: achats[0].id, credits: 100, paye: 600, rendu: 0 }];
      const un = await s.planifierSolde(lu);
      await poser(t.titulaire, "credits_utilises", "410");
      expect(await s.planifierSolde(lu)).toEqual(un);
      expect(un).toMatchObject([{ credits: 100, montant: 600 }]);
      expect((await Promise.all([supprimer(t), supprimer(t)])).map((x) => x.statut)).toContain(200);
      const cles = (await journal()).filter((x) => x.chemin === "/v1/credit_notes" && x.methode === "POST").map((x) => x.idempotence);
      expect(new Set(cles).size).toBe(1);
      expect(new Set((await avoirs()).map((a) => a[1]))).toEqual(new Set(["600"]));
    });

    it("un avoir refusé pour de bon par Stripe : le compte s'efface, le journal nomme la facture, un autre paquet n'est pas rendu pour lui", async () => {
      const { t, achats } = await acheteur(500, 100);
      // Du premier paquet, 50 crédits rendus par l'équipe et 200 utilisés : il en reste 250, et les 100 du second.
      expect((await appel("/interne/admin/rembourser", { jeton: ADMIN, corps: { titulaire: t.titulaire, facture: achats[0].id, montant: 300, motif: "Geste", cle: `remb-${crypto.randomUUID()}` } })).statut).toBe(200);
      await poser(t.titulaire, "credits_utilises", "600");
      const lignes: string[] = [];
      const espion = vi.spyOn(console, "log").mockImplementation((x) => void lignes.push(String(x)));
      try {
        await faux("/__panne", { methode: "POST", fin: "/v1/credit_notes", statut: 400 });
        expect((await supprimer(t)).statut).toBe(200);
      } finally {
        espion.mockRestore();
      }
      expect(lignes).toContain(JSON.stringify({ porte: "solde-a-verifier", facture: achats[1].id, montant: 600, statut: 400, code: "panne" }));
      expect((await avoirs()).map((a) => [a[0], a[1]])).toEqual([[achats[0].id, "300"], [achats[0].id, "1500"]]);
      expect(await ligne(t.titulaire)).toBeNull();
    });
  });

  it("un abonnement en double (deux pages payées) : l'instance garde le premier, le second est arrêté et remboursé", async () => {
    const t = await inscrire();
    const a = await abonner(t, "plus", "mois", { corps: {} });
    await evenement("customer.subscription.created", { id: a.sub.id, object: "subscription", customer: a.sub.customer, metadata: { titulaire: t.titulaire } });
    // La même page payée une seconde fois (deux onglets, avant que la première ne revienne).
    const autre = await payer(a.session.id);
    await evenement("customer.subscription.created", { id: autre.id, object: "subscription", customer: autre.customer, metadata: { titulaire: t.titulaire } });
    expect((await journal()).some((x) => x.methode === "DELETE" && x.chemin === `/v1/subscriptions/${autre.id}`)).toBe(true);
    expect(await ligne(t.titulaire)).toMatchObject({ abonnement: a.sub.id, statut: "essai" });
    expect((await paiement(t.jeton)).etat).toBe("essai");
    // L'ancien qui finit plus tard (un événement relivré) n'efface pas l'abonnement vivant.
    await changer(autre.id, { status: "canceled", ended_at: Math.floor(Date.now() / 1000) });
    await evenement("customer.subscription.deleted", { id: autre.id, object: "subscription", customer: autre.customer });
    expect((await paiement(t.jeton)).etat).toBe("essai");
  });

  it("une seconde page de paiement ferme la première ; un abonnement déjà vivant chez Stripe est repris au lieu d'en ouvrir un autre", async () => {
    const t = await inscrire();
    const c1 = await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "plus", rythme: "mois" } });
    await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "pro", rythme: "mois" } });
    const premiere = Object.values((await etatStripe()).sessions as Record<string, Json>).find((x) => x.url === c1.corps.url)!;
    expect(premiere.status).toBe("expired");
    // Payée quand même (le retour perdu, l'événement en retard) : « commencer » reprend l'abonnement au lieu d'en ouvrir un.
    await payer(premiere.id);
    const r = await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "ultra", rythme: "mois" } });
    expect(r.statut).toBe(409);
    expect((await paiement(t.jeton)).etat).toBe("essai");
  });

  it("jamais payé (la fin de l'essai refusée) : la pause tout de suite, sans les crédits de l'offre, et l'e-mail de la pause", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t, "ultra", "mois", { refusee: true });
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    const m = await moi(t.jeton);
    expect(m).toMatchObject({ abonnement: "pause", attente: "pause" });
    expect(m.credits.inclus).toBe(0);
    const c = await duService();
    expect(c.map((x) => x.sujet)).toEqual([expect.stringMatching(/est en pause$/)]);
    expect(c[0].texte).toContain("200\u00A0CHF");
  });

  describe("la fin naturelle d'un essai : Stripe le rend actif avant de tenter le prélèvement", () => {
    const finir = async () => {
      const t = await inscrire();
      const { sub } = await abonner(t);
      const relire = (type = "updated") => evenement(`customer.subscription.${type}`, { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
      await relire("created");
      const { facture } = await changer(sub.id, { finEssai: true });
      await relire();
      expect((await moi(t.jeton)).abonnement).toBe("actif");
      return { t, sub, facture, relire };
    };
    const regler = async (id: string, x: Json) => (await faux(`/__facture/${id}`, x)).json() as Promise<Json>;

    it("refusé : la pause tout de suite, sans les crédits de l'offre ni ses 14 jours ; payé ensuite, il reprend", async () => {
      const { t, sub, facture, relire } = await finir();
      await changer(sub.id, { status: "past_due" });
      expect((await evenement("invoice.payment_failed", await regler(facture.id, { status: "open" }))).statut).toBe(200);
      const m = await moi(t.jeton);
      expect(m).toMatchObject({ abonnement: "pause", attente: "pause" });
      expect(m.credits.inclus).toBe(0);
      expect((await duService()).map((x) => x.sujet)).toEqual([expect.stringMatching(/est en pause$/)]);
      await changer(sub.id, { status: "active" });
      await evenement("invoice.paid", await regler(facture.id, { status: "paid", amount_paid: 2000 }));
      await relire();
      expect(await moi(t.jeton)).toMatchObject({ abonnement: "actif", attente: null });
    });

    it("payé, puis un renouvellement en attente et refusé : les 14 jours d'un impayé", async () => {
      const { t, sub, facture, relire } = await finir();
      await evenement("invoice.paid", await regler(facture.id, { status: "paid", amount_paid: 2000 }));
      const suite = (await changer(sub.id, { finEssai: true })).facture;
      await relire();
      await changer(sub.id, { status: "past_due" });
      await evenement("invoice.payment_failed", await regler(suite.id, { status: "open" }));
      const m = await moi(t.jeton);
      expect(m).toMatchObject({ abonnement: "impaye", attente: null });
      expect(m.credits.inclus).toBe(400);
    });

    it("payé sans que l'événement arrive, puis un renouvellement refusé : les 14 jours quand même", async () => {
      const { t, sub, facture } = await finir();
      await regler(facture.id, { status: "paid", amount_paid: 2000 });
      const suite = await changer(sub.id, { renouveler: true, refuser: true });
      await evenement("invoice.payment_failed", suite.facture);
      expect(await moi(t.jeton)).toMatchObject({ abonnement: "impaye", attente: null });
    });

    it("un abonnement déjà payé, repris par « Commencer » (la liste de Stripe) : payé aussi", async () => {
      const t = await inscrire();
      const { sub } = await abonner(t);
      await changer(sub.id, { renouveler: true });
      expect((await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "plus", rythme: "mois", tout_de_suite: true } })).statut).toBe(409);
      const { facture } = await changer(sub.id, { renouveler: true, refuser: true });
      await evenement("invoice.payment_failed", facture);
      expect((await moi(t.jeton)).abonnement).toBe("impaye");
    });
  });

  it("la période des crédits suit la facture : « Commencer maintenant » le jour même de l'essai ouvre un mois neuf", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t);
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (_i, etat) => {
      etat.storage.sql.exec("UPDATE reglages SET valeur = '30' WHERE cle = 'credits_utilises'");
    });
    await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    expect((await moi(t.jeton)).credits).toMatchObject({ inclus: 400, utilises: 0, reste: 400 });
    // Sans renouvellement reçu, le mois ne se rouvre pas tout seul ; trois jours après sa fin, l'abonnement ne vaut plus.
    await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (_i, etat) => {
      etat.storage.sql.exec("UPDATE reglages SET valeur = ? WHERE cle = 'abo_fin'", String(Date.now() - 4 * JOUR));
    });
    expect((await moi(t.jeton)).abonnement).toBe("sans");
  });

  it("un événement d'un autre mode (de test, en réel) est ignoré ; un abonnement d'un autre mode ne vaut rien", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t);
    const corps = JSON.stringify({ id: "evt_test", type: "customer.subscription.created", livemode: false, data: { object: { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } } } });
    const ts = Math.floor(Date.now() / 1000);
    const r = await appel("/stripe", { corps, entetes: { "stripe-signature": `t=${ts},v1=${await hmac("whsec_essai", `${ts}.${corps}`)}` } });
    expect(r.corps).toEqual({ ignore: true });
    expect((await moi(t.jeton)).abonnement).toBe("sans");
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

  it("l'accès offert par MEGGA (l'équipe) : par-dessus l'abonnement, qui revaut quand l'accès est retiré", async () => {
    const abonne = await inscrire();
    const { sub } = await abonner(abonne);
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: abonne.titulaire } });
    await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: abonne.titulaire, offre: "ultra" } });
    expect((await moi(abonne.jeton)).abonnement).toBe("offert");
    await evenement("customer.subscription.updated", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: abonne.titulaire } });
    expect((await moi(abonne.jeton)).abonnement).toBe("offert");
    await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: abonne.titulaire, offre: null } });
    expect(await moi(abonne.jeton)).toMatchObject({ abonnement: "essai", offre: "plus" });
    expect(await sansLe(abonne.titulaire)).toBeNull();
    // Une résiliation PENDANT l'accès offert : le statut reste `offert`, et c'est au retrait que la date se pose.
    const fini = await inscrire();
    const f = await abonner(fini);
    await evenement("customer.subscription.created", { id: f.sub.id, object: "subscription", customer: f.sub.customer, metadata: { titulaire: fini.titulaire } });
    await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: fini.titulaire, offre: "ultra" } });
    await changer(f.sub.id, { status: "canceled", ended_at: Math.floor(Date.now() / 1000) });
    await evenement("customer.subscription.deleted", { id: f.sub.id, object: "subscription", customer: f.sub.customer, metadata: { titulaire: fini.titulaire } });
    expect(await ligne(fini.titulaire)).toMatchObject({ statut: "offert" });
    expect(await sansLe(fini.titulaire)).toBeNull();
    const retrait = Date.now();
    await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: fini.titulaire, offre: null } });
    expect(await ligne(fini.titulaire)).toMatchObject({ statut: "sans" });
    expect(await sansLe(fini.titulaire)).toBeGreaterThanOrEqual(retrait);
    const t = await inscrire();
    const r = await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: t.titulaire, offre: "ultra" } });
    expect(r.corps).toEqual({ etat: "offert" });
    expect(await moi(t.jeton)).toMatchObject({ abonnement: "offert", attente: null, offre: "ultra" });
    expect((await moi(t.jeton)).credits.inclus).toBe(4500);
    expect(await ligne(t.titulaire)).toMatchObject({ statut: "offert", offre: "ultra" });
    await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: t.titulaire, offre: null } });
    expect((await moi(t.jeton)).attente).toBe("abonnement");
    // Retirer un accès offert à qui n'a jamais été abonné n'est pas une résiliation : pas de date.
    expect(await ligne(t.titulaire)).toMatchObject({ statut: "sans" });
    expect(await sansLe(t.titulaire)).toBeNull();
  });
});

describe("la vérification des corrections", () => {
  const regler = async (t: string, cle: string, valeur: string) =>
    runInDurableObject(await instanceDe(env, t, "europe"), async (_i, etat) => {
      etat.storage.sql.exec("INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", cle, valeur);
    });
  const lireReglage = async (t: string, cle: string) =>
    runInDurableObject(await instanceDe(env, t, "europe"), async (_i, etat) => etat.storage.sql.exec<{ valeur: string }>("SELECT valeur FROM reglages WHERE cle = ?", cle).toArray()[0]?.valeur);

  it("avec un accès offert, un ancien abonnement qui finit en retard ne remplace pas celui qui vit", async () => {
    const t = await inscrire();
    const vieux = await abonner(t);
    await evenement("customer.subscription.created", { id: vieux.sub.id, object: "subscription", customer: vieux.sub.customer, metadata: { titulaire: t.titulaire } });
    await changer(vieux.sub.id, { status: "canceled", ended_at: Math.floor(Date.now() / 1000) });
    await evenement("customer.subscription.updated", { id: vieux.sub.id, object: "subscription", customer: vieux.sub.customer, metadata: { titulaire: t.titulaire } });
    const neuf = await abonner(t);
    await evenement("customer.subscription.created", { id: neuf.sub.id, object: "subscription", customer: neuf.sub.customer, metadata: { titulaire: t.titulaire } });
    await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: t.titulaire, offre: "ultra" } });
    await evenement("customer.subscription.deleted", { id: vieux.sub.id, object: "subscription", customer: vieux.sub.customer, metadata: { titulaire: t.titulaire } }, "evt_vieux_en_retard");
    await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: t.titulaire, offre: null } });
    // L'essai déjà pris par le premier, le second se paie tout de suite : il vit encore.
    expect((await paiement(t.jeton)).etat).toBe("actif");
    expect(await ligne(t.titulaire)).toMatchObject({ abonnement: neuf.sub.id });
  });

  it("un doublon est remboursé avant d'être arrêté", async () => {
    const t = await inscrire();
    const a = await abonner(t, "plus", "mois", { corps: {} });
    await evenement("customer.subscription.created", { id: a.sub.id, object: "subscription", customer: a.sub.customer, metadata: { titulaire: t.titulaire } });
    await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    const sessions = await etatStripe();
    const s2 = Object.values(sessions.sessions as Record<string, Json>)[0];
    const autre = await payer(s2.id);
    await changer(autre.id, { status: "active", trial_end: null });
    await faux(`/__facture/${autre.latest_invoice}`, { status: "paid", amount_paid: 2000, amount_due: 2000 });
    await evenement("customer.subscription.created", { id: autre.id, object: "subscription", customer: autre.customer, metadata: { titulaire: t.titulaire } });
    const j = await journal();
    const avoir = j.findIndex((x) => x.chemin === "/v1/credit_notes" && x.methode === "POST");
    const arret = j.findIndex((x) => x.methode === "DELETE" && x.chemin === `/v1/subscriptions/${autre.id}`);
    expect(avoir).toBeGreaterThanOrEqual(0);
    expect(arret).toBeGreaterThan(avoir);
  });

  it("l'annuel sur deux factures : ce qui a déjà été rendu est déduit, le reste est rendu", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t, "plus", "an", { corps: {} });
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    const debut = Math.floor((Date.now() - 20 * JOUR) / 1000);
    await changer(sub.id, { debut });
    const factures = Object.values((await etatStripe()).factures as Record<string, Json>).filter((f) => f.status === "paid" && f.amount_paid > 0);
    // Un premier avoir de 5 000 déjà fait avant une panne.
    await env.STRIPE_API!.fetch("https://api.stripe.com/v1/credit_notes", {
      method: "POST",
      headers: { authorization: "Bearer rk_live_x", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ invoice: factures[0].id, refund_amount: "5000", "metadata[usage]": "clone-annuel" }).toString(),
    });
    await changer(sub.id, { status: "canceled", ended_at: Math.floor(Date.now() / 1000) });
    await evenement("customer.subscription.deleted", { id: sub.id, object: "subscription", customer: sub.customer });
    const total = ((await etatStripe()).avoirs as Json[]).filter((x) => x["metadata[usage]"] === "clone-annuel").reduce((s, x) => s + Number(x.refund_amount), 0);
    // 199 - 1 mois commencé à 20 = 179 rendus en tout.
    expect(total).toBe(17900);
  });

  it("une montée d'offre dans la période relève les crédits compris notés : les offerts ne sont pas retirés à tort", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t, "plus", "mois", { corps: {} });
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    await changer(sub.id, { prix: "price_clone_pro_mois_chf" });
    await evenement("customer.subscription.updated", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    expect(await lireReglage(t.titulaire, "periode_inclus")).toBe("2000");
  });

  it("trois jours sans nouvelles après la période : « sans », et GET /paiement relit l'abonnement chez Stripe", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t);
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await regler(t.titulaire, "abo_fin", String(Date.now() - 4 * JOUR));
    expect((await moi(t.jeton)).abonnement).toBe("sans");
    expect((await paiement(t.jeton)).etat).toBe("essai");
  });

  it("un abonnement fini laisse l'offre « aucune » (un paiement recoupé ensuite ne la rend pas)", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t, "ultra");
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await changer(sub.id, { status: "canceled", ended_at: Math.floor(Date.now() / 1000) });
    await evenement("customer.subscription.deleted", { id: sub.id, object: "subscription", customer: sub.customer });
    expect(await lireReglage(t.titulaire, "offre")).toBe("aucune");
    expect(await ligne(t.titulaire)).toMatchObject({ offre: "aucune", statut: "sans" });
  });
});

describe("les e-mails, au gabarit commun (la toile)", () => {
  /** Le clone choisi à l'onboarding (une mascotte), posé dans l'instance : l'e-mail en prend le prénom. */
  const choisir = async (titulaire: string, mascotte: "Kumo" | "Nilo") =>
    runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => poserProfil((o as unknown as { m: Magasin }).m, { mascotte }));

  it("la bienvenue au début de l'essai, une fois ; la pause d'un essai jamais payé, dans le thème posé (Graphite) avec le prénom du clone", async () => {
    const t = await inscrire();
    await choisir(t.titulaire, "Kumo");
    expect((await appel("/reglages/theme", { jeton: t.jeton, methode: "PUT", corps: { theme: "sombre" } })).statut).toBe(200);
    const { sub } = await abonner(t, "ultra", "mois", { refusee: true });
    const cree = { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } };
    await evenement("customer.subscription.created", cree, "evt_bienvenue");
    // Relivré, puis relu par un autre événement du même abonnement : pas de seconde bienvenue.
    await evenement("customer.subscription.created", cree, "evt_bienvenue");
    await evenement("customer.subscription.updated", cree);
    const bienvenue = (await courriels()).filter((c) => c.sujet === BIENVENUE);
    expect(bienvenue).toHaveLength(1);
    expect(bienvenue[0]).toMatchObject({ a: t.courriel, de: COMPTE });
    expect(bienvenue[0].texte).toContain("Bienvenue, Camille");
    // Lot 1 (20.12.2026) : le prénom du clone dans le récapitulatif, le bouton « Commencer ».
    expect(bienvenue[0].texte).toContain("Votre clone\u00A0: Kumo");
    expect(bienvenue[0].texte).toContain("Commencer\u00A0: https://app.megga.ai/clone");
    expect(bienvenue[0].html.match(/<img [^>]*>/g)).toEqual([expect.stringContaining("/courriels/logo-bandeau.png"), expect.stringContaining("/courriels/bandeau-bienvenue-kumo.png")]);
    expect(bienvenue[0].html).toContain('href="https://app.megga.ai/clone"');

    await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    expect(await moi(t.jeton)).toMatchObject({ abonnement: "pause" });
    const [pause] = await duService();
    expect(pause.sujet).toBe("Kumo est en pause");
    expect(pause.html).toContain('content="dark only"');
    expect(pause.html).toContain("#121416");
    expect(pause.html.match(/<img [^>]*>/g)).toEqual([expect.stringContaining("/courriels/logo-bandeau.png"), expect.stringContaining("/courriels/bandeau-pause-kumo.png")]);
    expect(pause.html).toContain('href="https://app.megga.ai/clone/reglages/forfait"');
    for (const c of await courriels()) expect(`${c.texte}${c.html}`).not.toMatch(/megga\.ch/);
  });

  it("le clone Nilo : son prénom dans la pause, dans le thème clair", async () => {
    const t = await inscrire();
    await choisir(t.titulaire, "Nilo");
    const { sub } = await abonner(t, "ultra", "mois", { refusee: true });
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    const [pause] = await duService();
    expect(pause.sujet).toBe("Nilo est en pause");
    expect(pause.html.match(/<h1[^>]*>(.*?)<\/h1>/)![1].replace(/<[^>]*>/g, " ").replace(/[\s\u00A0]+/g, " ").trim()).toBe("Nilo est en pause");
    expect(pause.html).toContain("/courriels/bandeau-pause-nilo.png");
    expect(pause.html).toContain('name="supported-color-schemes" content="light only"');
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
    // Le rappel à son heure : la fin de l'essai dans 3 jours (l'échéance et l'abonnement disent la même fin).
    await runInDurableObject(stub, async (_i, etat) => {
      const fin = Date.now() + 3 * JOUR;
      etat.storage.sql.exec("UPDATE reglages SET valeur = ? WHERE cle = 'abo_fin_essai'", String(fin));
      etat.storage.sql.exec("UPDATE echeances SET quand = ?, donnees = json_set(donnees, '$.fin', ?) WHERE genre = 'abonnement'", Date.now() - 1000, fin);
    });
    await runDurableObjectAlarm(stub);
    const c = await duService();
    expect(c).toHaveLength(1);
    expect(c[0].sujet).toMatch(/^Votre essai se termine le\u00A0\d/);
    expect(c[0].texte).toContain("Votre essai se termine dans 3\u00A0jours");
    expect(c[0].texte).toContain("Offre\u00A0: Pro, au mois");
    expect(c[0].texte).toMatch(/Premier paiement le\u00A0\d/);
    expect(c[0].texte).toContain("Vous pouvez résilier avant cette date.");
    expect(c[0].texte).toContain("100\u00A0CHF");
  });
});

describe("l'argent d'un titulaire pour l'équipe (lot 3 de l'audit, 3.6)", () => {
  /** Un abonné Plus au mois, payé, qui a acheté 100 crédits. */
  async function abonneAvecAchat() {
    const t = await inscrire();
    const { sub } = await abonner(t, "plus", "mois");
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    expect((await appel("/paiement/credits", { jeton: t.jeton, corps: { credits: 100, cle: `achat-${crypto.randomUUID()}` } })).statut).toBe(200);
    return { t, sub };
  }
  const argent = async (t: string) => (await appel(`/interne/admin/argent?id=${t}`, { jeton: ADMIN })).corps;
  const rembourser = (corps: Json) => appel("/interne/admin/rembourser", { jeton: ADMIN, corps: { cle: `remb-${crypto.randomUUID()}`, ...corps } });

  it("lire : l'abonnement, la jauge et les factures payées (l'essai à zéro n'y est pas), les plus récentes d'abord", async () => {
    const { t } = await abonneAvecAchat();
    const a = await argent(t.titulaire);
    expect(a).toMatchObject({ paiement: "reel", stripe: true, pays: "CH", abonnement: { etat: "actif", offre: "plus", rythme: "mois", devise: "chf", achetes: 100 } });
    expect(a.abonnement.credits).toMatchObject({ inclus: 400, achetes: 100 });
    expect(a.factures).toHaveLength(2);
    expect(a.factures.map((f: Json) => [f.etat, f.montant, f.devise, f.credits])).toEqual(
      expect.arrayContaining([["payee", 2000, "chf", null], ["payee", 600, "chf", 100]]),
    );
    expect(a.factures[0].le).toBeGreaterThanOrEqual(a.factures[1].le);
    expect(a.factures.every((f: Json) => f.rembourse === 0 && f.avoirs.length === 0 && !("url" in f))).toBe(true);
    // Des nombres : ni l'adresse publique d'une facture, ni l'adresse du titulaire.
    expect(JSON.stringify(a)).not.toMatch(/@|https:/);
    expect((await appel(`/interne/admin/argent?id=${t.titulaire}`, { jeton: CONSOLE })).statut).toBe(401);
  });

  it("une facture refusée par la banque se lit « refusee », avec ce qui était dû", async () => {
    const { t, sub } = await abonneAvecAchat();
    await changer(sub.id, { renouveler: true, refuser: true });
    const refusee = (await argent(t.titulaire)).factures.find((f: Json) => f.etat === "refusee");
    expect(refusee).toMatchObject({ montant: 2000, devise: "chf", credits: null });
  });

  it("rembourser : un avoir de Stripe avec le motif, jamais au-delà du payé, une fois par clé", async () => {
    const { t } = await abonneAvecAchat();
    const facture = (await argent(t.titulaire)).factures.find((f: Json) => f.credits === null);
    const cle = `remb-${crypto.randomUUID()}`;
    const r = await rembourser({ titulaire: t.titulaire, facture: facture.id, montant: 500, motif: "Double prélèvement", cle });
    expect(r.statut).toBe(200);
    expect(r.corps).toMatchObject({ montant: 500, devise: "chf" });
    expect(r.corps.avoir).toMatch(/^cn_/);
    const note = (await journal()).find((j) => j.chemin === "/v1/credit_notes" && j.methode === "POST")!;
    expect(note.corps).toMatchObject({ invoice: facture.id, refund_amount: "500", reason: "duplicate", "lines[0][description]": "Double prélèvement", "metadata[usage]": "clone-remboursement", "metadata[motif]": "Double prélèvement" });
    expect(note.idempotence).toBe(`clone-avoir-equipe-${cle}`);
    // Rejoué avec la même clé : le même avoir, rien de rendu deux fois.
    expect((await rembourser({ titulaire: t.titulaire, facture: facture.id, montant: 500, motif: "Double prélèvement", cle })).corps.avoir).toBe(r.corps.avoir);
    const lue = (await argent(t.titulaire)).factures.find((f: Json) => f.id === facture.id);
    expect(lue).toMatchObject({ rembourse: 500, avoirs: [{ id: r.corps.avoir, montant: 500, motif: "Double prélèvement" }] });
    // Au-delà de ce qui reste payé (15 CHF) : refusé, le reste dit.
    const trop = await rembourser({ titulaire: t.titulaire, facture: facture.id, montant: 1600, motif: "Erreur de notre part" });
    expect(trop.statut).toBe(409);
    expect(trop.corps.reste).toBe(1500);
    // Un motif libre reste à MEGGA : l'avoir du titulaire dit « Remboursement ».
    await rembourser({ titulaire: t.titulaire, facture: facture.id, montant: 1500, motif: "Geste après une panne" });
    const libre = (await journal()).filter((j) => j.chemin === "/v1/credit_notes" && j.methode === "POST").at(-1)!;
    expect(libre.corps).toMatchObject({ "lines[0][description]": "Remboursement", "metadata[motif]": "Geste après une panne" });
    expect(libre.corps.reason).toBeUndefined();
    expect((await argent(t.titulaire)).factures.find((f: Json) => f.id === facture.id).rembourse).toBe(2000);
  });

  it("rembourser : refusé sans motif, sans clé, pour la facture d'un autre titulaire ou une facture non payée", async () => {
    const { t } = await abonneAvecAchat();
    const autre = await abonneAvecAchat();
    const facture = (await argent(t.titulaire)).factures[0];
    expect((await rembourser({ titulaire: t.titulaire, facture: facture.id, montant: 100, motif: " " })).statut).toBe(400);
    expect((await rembourser({ titulaire: t.titulaire, facture: facture.id, montant: 1.5, motif: "Rétractation" })).statut).toBe(400);
    expect((await rembourser({ titulaire: t.titulaire, facture: facture.id, montant: 100, motif: "Rétractation", cle: "courte" })).corps).toMatchObject({ champ: "cle" });
    expect((await rembourser({ titulaire: autre.t.titulaire, facture: facture.id, montant: 100, motif: "Rétractation" })).statut).toBe(404);
    expect((await rembourser({ titulaire: t.titulaire, facture: "in_inconnue", montant: 100, motif: "Rétractation" })).statut).toBe(404);
    await changer(autre.sub.id, { renouveler: true, refuser: true });
    const refusee = (await argent(autre.t.titulaire)).factures.find((f: Json) => f.etat === "refusee");
    expect((await rembourser({ titulaire: autre.t.titulaire, facture: refusee.id, montant: 100, motif: "Rétractation" })).statut).toBe(409);
    expect((await journal()).some((j) => j.chemin === "/v1/credit_notes" && j.methode === "POST")).toBe(false);
  });

  it("offrir des crédits à un abonné à court : il reprend tout de suite", async () => {
    const { t } = await abonneAvecAchat();
    await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (_i, etat) => {
      etat.storage.sql.exec("INSERT INTO reglages (cle, valeur) VALUES ('credits_utilises', '500') ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur");
    });
    expect((await moi(t.jeton)).attente).toBe("credits");
    const cle = `don-${crypto.randomUUID()}`;
    const r = await appel("/interne/admin/credits", { jeton: ADMIN, corps: { titulaire: t.titulaire, credits: 50, cle } });
    expect(r.corps).toMatchObject({ nouveau: true, credits: { offerts: 50, reste: 50 }, attente: null });
    expect((await moi(t.jeton)).attente).toBeNull();
    // L'e-mail des crédits offerts, une fois : le même don rejoué n'en renvoie pas.
    const offerts = async () => (await courriels()).filter((c) => c.de === COMPTE && c.sujet === "50\u00A0crédits offerts par MEGGA");
    const [o] = await offerts();
    expect(o).toMatchObject({ a: t.courriel });
    expect(o.html).toContain('href="https://app.megga.ai/clone"');
    expect((await appel("/interne/admin/credits", { jeton: ADMIN, corps: { titulaire: t.titulaire, credits: 50, cle } })).corps).toMatchObject({ nouveau: false });
    expect(await offerts()).toHaveLength(1);
    // Aucun appel à Stripe pour un don.
    expect((await journal()).filter((j) => j.chemin === "/v1/invoices" && j.methode === "POST")).toHaveLength(1);
  });

  it("le portail : le lien du portail de Stripe du titulaire, avec la configuration du clone ; sans client, refusé", async () => {
    const { t } = await abonneAvecAchat();
    const r = await appel("/interne/admin/portail", { jeton: ADMIN, corps: { titulaire: t.titulaire } });
    expect(r.statut).toBe(200);
    expect(r.corps.url).toMatch(/^https:\/\/portail\.stripe\.example\//);
    expect((await etatStripe()).portails.at(-1)).toMatchObject({ configuration: "bpc_clone", return_url: "https://app.megga.ai/clone/reglages/forfait" });
    const sans = await inscrire();
    expect((await appel("/interne/admin/portail", { jeton: ADMIN, corps: { titulaire: sans.titulaire } })).statut).toBe(409);
    expect((await argent(sans.titulaire))).toMatchObject({ stripe: false, factures: [], abonnement: { etat: "sans" } });
  });

  it("la même demande rejouée après que Stripe a oublié sa clé (24 heures) : le même avoir, jamais un second", async () => {
    const { t } = await abonneAvecAchat();
    const facture = (await argent(t.titulaire)).factures.find((f: Json) => f.credits === null);
    const cle = `remb-${crypto.randomUUID()}`;
    const r = await rembourser({ titulaire: t.titulaire, facture: facture.id, montant: 2000, motif: "Rétractation", cle });
    expect(r.statut).toBe(200);
    expect((await journal()).find((j) => j.chemin === "/v1/credit_notes" && j.methode === "POST")!.corps["metadata[cle]"]).toBe(cle);
    await faux("/__oublier", {});
    const encore = await rembourser({ titulaire: t.titulaire, facture: facture.id, montant: 2000, motif: "Rétractation", cle });
    expect(encore.statut).toBe(200);
    expect(encore.corps.avoir).toBe(r.corps.avoir);
    expect((await journal()).filter((j) => j.chemin === "/v1/credit_notes" && j.methode === "POST")).toHaveLength(1);
  });

  it("Stripe refuse l'avoir (un remboursement fait ailleurs) : un refus 409, pas une panne", async () => {
    const { t } = await abonneAvecAchat();
    const facture = (await argent(t.titulaire)).factures.find((f: Json) => f.credits === null);
    await faux("/__panne", { methode: "POST", fin: "/v1/credit_notes", statut: 400 });
    const r = await rembourser({ titulaire: t.titulaire, facture: facture.id, montant: 500, motif: "Rétractation" });
    expect([r.statut, r.corps.erreur]).toEqual([409, "remboursement refusé par Stripe"]);
  });

  it("rembourser un achat de crédits retire ces crédits des achetés, une fois", async () => {
    const { t } = await abonneAvecAchat();
    const achat = (await argent(t.titulaire)).factures.find((f: Json) => f.credits === 100);
    const cle = `remb-${crypto.randomUUID()}`;
    // La moitié des 6 CHF : la moitié des 100 crédits.
    expect((await rembourser({ titulaire: t.titulaire, facture: achat.id, montant: 300, motif: "Rétractation", cle })).statut).toBe(200);
    expect((await argent(t.titulaire)).abonnement.achetes).toBe(50);
    await rembourser({ titulaire: t.titulaire, facture: achat.id, montant: 300, motif: "Rétractation", cle });
    expect((await argent(t.titulaire)).abonnement.achetes).toBe(50);
    // Le reste : plus rien d'acheté.
    await rembourser({ titulaire: t.titulaire, facture: achat.id, montant: 300, motif: "Rétractation" });
    expect((await argent(t.titulaire)).abonnement).toMatchObject({ achetes: 0, credits: { achetes: 0 } });
  });

  it("des remboursements en plusieurs fois retirent la part des crédits arrondie une seule fois, jamais ceux d'un autre paquet", async () => {
    const { t } = await abonneAvecAchat();
    expect((await appel("/paiement/credits", { jeton: t.jeton, corps: { credits: 100, cle: `achat-${crypto.randomUUID()}` } })).statut).toBe(200);
    expect((await argent(t.titulaire)).abonnement.achetes).toBe(200);
    const achat = (await argent(t.titulaire)).factures.find((f: Json) => f.credits === 100);
    for (const montant of [200, 200, 200]) expect((await rembourser({ titulaire: t.titulaire, facture: achat.id, montant, motif: "Rétractation" })).statut).toBe(200);
    expect((await argent(t.titulaire)).abonnement.achetes).toBe(100);
  });

  it("deux remboursements du même paquet au même instant retirent toute leur part des crédits", async () => {
    const { t } = await abonneAvecAchat();
    const achat = (await argent(t.titulaire)).factures.find((f: Json) => f.credits === 100);
    const [x, y] = await Promise.all([300, 300].map((montant) => rembourser({ titulaire: t.titulaire, facture: achat.id, montant, motif: "Rétractation" })));
    expect([x.statut, y.statut]).toEqual([200, 200]);
    expect((await argent(t.titulaire)).abonnement.achetes).toBe(0);
  });

  it("Stripe qui répond 409 (la même clé encore en cours) sans avoir fait : une panne à refaire, pas un refus", async () => {
    const { t } = await abonneAvecAchat();
    const facture = (await argent(t.titulaire)).factures.find((f: Json) => f.credits === null);
    await faux("/__panne", { methode: "POST", fin: "/v1/credit_notes", statut: 409 });
    expect((await rembourser({ titulaire: t.titulaire, facture: facture.id, montant: 500, motif: "Rétractation" })).statut).toBe(502);
  });

  it("le libellé d'un avoir fait à la main dans le tableau de bord ne sort pas", async () => {
    const { t } = await abonneAvecAchat();
    const facture = (await argent(t.titulaire)).factures.find((f: Json) => f.credits === null);
    await env.STRIPE_API!.fetch("https://api.stripe.com/v1/credit_notes", {
      method: "POST",
      headers: { authorization: "Bearer rk_live_x", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ invoice: facture.id, refund_amount: "100", "lines[0][description]": "Geste pour camille@exemple.ch" }).toString(),
    });
    const lue = (await argent(t.titulaire)).factures.find((f: Json) => f.id === facture.id);
    expect(lue.avoirs).toEqual([expect.objectContaining({ montant: 100, motif: null })]);
  });

  it("trois cents tranches de l'usage ne cachent ni l'abonnement ni le paquet", async () => {
    const { t, sub } = await abonneAvecAchat();
    for (let i = 0; i < 300; i++) {
      const r = await env.STRIPE_API!.fetch("https://api.stripe.com/v1/invoices", {
        method: "POST",
        headers: { authorization: "Bearer rk_live_x", "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ customer: sub.customer, currency: "chf", "metadata[usage]": "clone-credits", "metadata[genre]": "usage", "metadata[credits]": "10" }).toString(),
      });
      const f = (await r.json()) as Json;
      await faux(`/__facture/${f.id}`, { status: "paid", amount_paid: 60, attempt_count: 1 });
    }
    const l = (await argent(t.titulaire)).factures;
    expect(l.map((f: Json) => f.credits).sort()).toEqual([100, null]);
  });

  it("les tranches de l'usage ne chassent pas l'abonnement de la liste", async () => {
    const { t } = await abonneAvecAchat();
    const achat = (await argent(t.titulaire)).factures.find((f: Json) => f.credits === 100);
    await faux(`/__facture/${achat.id}`, { metadata: { usage: "clone-credits", genre: "usage", credits: "10" } });
    const l = (await argent(t.titulaire)).factures;
    expect(l).toHaveLength(1);
    expect(l[0].credits).toBeNull();
  });

  it("l'annuel résilié après un remboursement de l'équipe : jamais plus que les mois non commencés en tout", async () => {
    const t = await inscrire();
    const { sub } = await abonner(t, "plus", "an", { corps: {} });
    await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
    await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
    const facture = (await argent(t.titulaire)).factures[0];
    expect((await rembourser({ titulaire: t.titulaire, facture: facture.id, montant: 5000, motif: "Erreur de notre part" })).statut).toBe(200);
    const debut = Math.floor((Date.now() - 105 * JOUR) / 1000);
    await changer(sub.id, { debut, status: "canceled", ended_at: Math.floor(Date.now() / 1000) });
    await evenement("customer.subscription.deleted", { id: sub.id, object: "subscription", customer: sub.customer });
    const avoirs = (await etatStripe()).avoirs as Json[];
    // 199 payés, 4 mois commencés à 20 : 119 rendus en tout, dont les 50 de l'équipe.
    expect(avoirs.reduce((x, a) => x + Number(a.refund_amount), 0)).toBe(11900);
    expect(avoirs.find((a) => a["metadata[usage]"] === "clone-annuel")!.refund_amount).toBe("6900");
  });

  it("Stripe en panne : l'abonnement et la jauge se lisent, les factures valent null", async () => {
    const { t } = await abonneAvecAchat();
    await faux("/__panne", { methode: "GET", fin: "/v1/credit_notes", statut: 500 });
    const a = await argent(t.titulaire);
    expect(a.factures).toBeNull();
    expect(a.abonnement).toMatchObject({ etat: "actif", offre: "plus" });
    expect((await argent(t.titulaire)).factures).toHaveLength(2);
  });
});
