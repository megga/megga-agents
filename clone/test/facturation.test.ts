// Le paiement couvre les frais, à tout instant (docs/clone-agent/22) : les événements de Stripe qui montent et descendent
// l'offre, le plafond de dépense du mois de chaque offre, et la trésorerie (la recette des payants contre la dépense du jour).

import { createExecutionContext, createScheduledController, env, runInDurableObject, SELF, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { OFFRES, type Offre, PART_PLAFOND_PAYE, PLAFOND_PAR_RECHARGE, PRIX_CREDIT_USAGE, RECHARGE, TRANCHE } from "../commun/offres";
import porte from "../src/index";
import { lire, metadonnees } from "../src/porte/facturation";
import { instanceDe } from "../src/porte/instances";
import { hmac } from "../src/titulaire/chiffrement";
import { debutDePeriode, type Magasin } from "../src/titulaire/magasin";

type Json = Record<string, any>;

async function appel(chemin: string, o: { jeton?: string; corps?: unknown; entetes?: Record<string, string> } = {}) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: o.corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(o.jeton ? { authorization: `Bearer ${o.jeton}` } : {}), ...o.entetes },
    body: o.corps === undefined ? undefined : JSON.stringify(o.corps),
  });
  return { statut: r.status, corps: (await r.json()) as Json };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", { corps: { courriel, prenom: "Ana", pays: "FR", consentements: { traitement: true, comptes: true } } })).corps as { jeton: string; titulaire: string };

let n = 0;
/** Un événement de Stripe signé ; `il_y_a` : né il y a tant de secondes chez Stripe. */
async function stripe(type: string, objet: Json, il_y_a = 0) {
  const t = Math.floor(Date.now() / 1000);
  const corps = JSON.stringify({ id: `evt_fact_${++n}`, type, created: t - il_y_a, data: { object: objet } });
  return appel("/stripe", { corps: JSON.parse(corps), entetes: { "stripe-signature": `t=${t},v1=${await hmac("whsec_essai", `${t}.${corps}`)}` } });
}

const offreAnnuaire = (titulaire: string) => env.ANNUAIRE.prepare("SELECT offre FROM titulaires WHERE id = ?").bind(titulaire).first<string>("offre");
const magasin = <T>(titulaire: string, f: (m: Magasin, ctx: DurableObjectState) => T | Promise<T>) =>
  instanceDe(env, titulaire, "europe").then((stub) => runInDurableObject(stub, (o, ctx) => f((o as unknown as { m: Magasin }).m, ctx)));

describe("les offres tiennent la marge", () => {
  // Le coût d'un crédit au lancement (docs/clone-agent/10 : 2,3 centimes) et le tri de 1 500 jetons au modèle maison petit.
  const COUT_CREDIT = 0.023;
  const COUT_MAIL = 0.0004;

  it("le plafond du mois ne dépasse jamais 85 % de la plus petite recette, et ne coupe jamais ce qui est promis", () => {
    for (const [nom, o] of Object.entries(OFFRES) as [Offre, (typeof OFFRES)[Offre]][]) {
      const recette = Math.min(o.recetteMois.europe, o.recetteMois["etats-unis"]);
      if (nom === "free") expect(recette).toBe(0);
      else expect(o.plafondMois, nom).toBeLessThanOrEqual(0.85 * recette);
      const tri = nom === "local" ? 0 : o.mailsTries * COUT_MAIL;
      expect(o.plafondMois, nom).toBeGreaterThanOrEqual(o.credits * COUT_CREDIT + tri);
      // Le plafond du jour ne laisse jamais un seul jour dépasser le mois entier d'un payant.
      if (nom !== "free") expect(o.plafondJour, nom).toBeLessThan(o.plafondMois);
    }
    // Une recharge : 100 crédits à 2,3 centimes tiennent dans ce qu'elle ajoute, qui tient dans sa recette nette (3,72 $).
    expect(RECHARGE * COUT_CREDIT).toBeLessThanOrEqual(PLAFOND_PAR_RECHARGE);
    expect(PLAFOND_PAR_RECHARGE).toBeLessThanOrEqual(0.85 * 3.72);
  });
});

describe("lire un événement de Stripe", () => {
  it("trouve les métadonnées d'un renouvellement là où Stripe les met", () => {
    expect(metadonnees({ parent: { subscription_details: { metadata: { titulaire: "t_1", offre: "plus" } } } })).toEqual({ titulaire: "t_1", offre: "plus" });
    expect(metadonnees({ subscription_details: { metadata: { offre: "pro" } }, metadata: { titulaire: "t_2" } })).toEqual({ offre: "pro", titulaire: "t_2" });
    expect(metadonnees({ lines: { data: [{ metadata: { offre: "ultra", titulaire: "t_3" } }] } })).toEqual({ offre: "ultra", titulaire: "t_3" });
    expect(metadonnees({ metadata: { titulaire: 4 } })).toEqual({});
  });

  it("ne monte qu'après un paiement, descend dès un refus ou une fin", () => {
    const evt = (type: string, object: Json) => lire({ id: "evt_x", type, created: 1_700_000_000, data: { object } })?.geste;
    expect(evt("checkout.session.completed", { payment_status: "paid", metadata: { offre: "plus" } })).toEqual({ genre: "payee", offre: "plus" });
    // Un prélèvement pas encore passé : il arrivera par invoice.paid.
    expect(evt("checkout.session.completed", { payment_status: "unpaid", metadata: { offre: "plus" } })).toBeNull();
    expect(evt("invoice.paid", { parent: { subscription_details: { metadata: { offre: "pro" } } } })).toEqual({ genre: "payee", offre: "pro" });
    expect(evt("invoice.paid", { amount_paid: 0, metadata: { recharge: "1" } })).toBeNull();
    expect(evt("invoice.payment_failed", { subscription: "sub_1" })).toEqual({ genre: "impaye" });
    expect(evt("invoice.payment_failed", { metadata: { recharge: "1" } })).toBeNull();
    // Une facture d'un autre produit (ni offre, ni abonnement) ne touche pas l'offre.
    expect(evt("invoice.payment_failed", {})).toBeNull();
    expect(evt("customer.subscription.updated", { status: "past_due" })).toEqual({ genre: "impaye" });
    expect(evt("customer.subscription.updated", { status: "unpaid" })).toEqual({ genre: "impaye" });
    expect(evt("customer.subscription.updated", { status: "canceled" })).toEqual({ genre: "fin" });
    expect(evt("customer.subscription.updated", { status: "active", metadata: { offre: "plus" } })).toEqual({ genre: "changee", offre: "plus" });
    expect(evt("customer.subscription.deleted", {})).toEqual({ genre: "fin" });
    expect(evt("charge.succeeded", { metadata: { offre: "ultra" } })).toBeNull();
    expect(lire({ id: "evt_x", type: "invoice.paid", created: 1_700_000_000, data: { object: {} } })?.quand).toBe(1_700_000_000_000);
    expect(lire({ type: "invoice.paid" })).toBeNull();
  });
});

describe("le paiement et l'offre", () => {
  it("un renouvellement refusé suspend l'offre sans rien perdre ; le paiement la rend", async () => {
    const { jeton, titulaire } = await inscrire("impaye@exemple.fr");
    await stripe("checkout.session.completed", { customer: "cus_impaye", payment_status: "paid", metadata: { titulaire, offre: "plus" } });
    expect(await offreAnnuaire(titulaire)).toBe("plus");

    // Le renouvellement ne porte ni le titulaire ni l'offre sur la facture : le client Stripe suffit.
    await stripe("invoice.payment_failed", { customer: "cus_impaye", parent: { subscription_details: { subscription: "sub_1", metadata: { offre: "plus" } } } });
    let moi = (await appel("/moi", { jeton })).corps;
    expect(moi).toMatchObject({ offre: "free", impaye: true });
    expect(moi.credits.inclus).toBe(OFFRES.free.credits);
    expect(await offreAnnuaire(titulaire)).toBe("free");
    // Le même refus redit par l'abonnement (past_due) ne change rien de plus, et ne prévient qu'une fois.
    await stripe("customer.subscription.updated", { customer: "cus_impaye", status: "past_due", metadata: { titulaire, offre: "plus" } });
    const notes = ((await appel("/notifications", { jeton })).corps as unknown as { texte: string }[]).map((x) => x.texte);
    expect(notes.filter((t) => /paiement n'est pas passé/.test(t))).toHaveLength(1);
    expect((await appel("/interne/releves", { entetes: { authorization: "Bearer admin-essai" } })).corps.find((r: Json) => r.titulaire === titulaire)?.releve.impaye).toBe(1);

    await stripe("invoice.paid", { customer: "cus_impaye", parent: { subscription_details: { metadata: { titulaire, offre: "plus" } } } });
    moi = (await appel("/moi", { jeton })).corps;
    expect(moi).toMatchObject({ offre: "plus", impaye: false });
    expect(await offreAnnuaire(titulaire)).toBe("plus");
  });

  it("une montée attend son paiement, une descente s'applique tout de suite, même pendant un impayé", async () => {
    const { jeton, titulaire } = await inscrire("changer@exemple.fr");
    await stripe("checkout.session.completed", { customer: "cus_changer", metadata: { titulaire, offre: "pro" } });
    // Passer à Ultra chez Stripe ne donne rien avant la facture payée.
    await stripe("customer.subscription.updated", { customer: "cus_changer", status: "active", metadata: { titulaire, offre: "ultra" } });
    expect((await appel("/moi", { jeton })).corps.offre).toBe("pro");
    await stripe("customer.subscription.updated", { customer: "cus_changer", status: "active", metadata: { titulaire, offre: "plus" } });
    expect((await appel("/moi", { jeton })).corps.offre).toBe("plus");
    // Un impayé, puis une descente : le clone reste au gratuit, et reprend l'offre descendue au paiement.
    await stripe("invoice.payment_failed", { customer: "cus_changer", subscription: "sub_2" });
    await stripe("customer.subscription.updated", { customer: "cus_changer", status: "past_due", metadata: { titulaire, offre: "local" } });
    await stripe("customer.subscription.updated", { customer: "cus_changer", status: "active", metadata: { titulaire, offre: "local" } });
    expect((await appel("/moi", { jeton })).corps).toMatchObject({ offre: "free", impaye: true });
    expect(await magasin(titulaire, (m) => m.reglage("offre_payee"))).toBe("local");
  });

  it("la fin d'un abonnement passe au gratuit ; un paiement plus ancien arrivé après ne le rend pas", async () => {
    const { jeton, titulaire } = await inscrire("fin@exemple.fr");
    await stripe("checkout.session.completed", { customer: "cus_fin", metadata: { titulaire, offre: "ultra" } }, 120);
    await stripe("customer.subscription.updated", { customer: "cus_fin", status: "canceled", metadata: { titulaire } }, 10);
    expect(await offreAnnuaire(titulaire)).toBe("free");
    // Stripe ne garantit pas l'ordre : une facture payée née avant la fin arrive après elle.
    await stripe("invoice.paid", { customer: "cus_fin", metadata: { titulaire, offre: "ultra" } }, 60);
    expect((await appel("/moi", { jeton })).corps.offre).toBe("free");
    expect(await offreAnnuaire(titulaire)).toBe("free");
    // Une recharge payée compte quel que soit son ordre : elle a été payée.
    await stripe("invoice.paid", { customer: "cus_fin", metadata: { titulaire, recharge: "1" } }, 90);
    expect((await appel("/moi", { jeton })).corps.credits.recharges).toBe(RECHARGE);
    // Un nouvel abonnement, plus tard, repart.
    await stripe("checkout.session.completed", { customer: "cus_fin", metadata: { titulaire, offre: "plus" } });
    expect((await appel("/moi", { jeton })).corps.offre).toBe("plus");
  });

  it("une montée pas encore payée, arrivée avant le paiement né juste avant elle, ne le fait pas écarter", async () => {
    const { jeton, titulaire } = await inscrire("avant-paiement@exemple.fr");
    await stripe("customer.subscription.updated", { customer: "cus_avant", status: "active", metadata: { titulaire, offre: "plus" } }, 0);
    expect((await appel("/moi", { jeton })).corps.offre).toBe("free");
    await stripe("checkout.session.completed", { customer: "cus_avant", payment_status: "paid", metadata: { titulaire, offre: "plus" } }, 2);
    expect((await appel("/moi", { jeton })).corps.offre).toBe("plus");
  });

  it("un événement sans titulaire connu est reçu et ignoré ; un corps illisible est refusé", async () => {
    expect((await stripe("invoice.payment_failed", { customer: "cus_inconnu", subscription: "sub_x" })).corps).toEqual({ ignore: true });
    expect((await stripe("customer.created", { customer: "cus_inconnu" })).corps).toEqual({ recu: true });
    const t = Math.floor(Date.now() / 1000);
    const r = await SELF.fetch("https://clone.megga.ai/stripe", { method: "POST", headers: { "stripe-signature": `t=${t},v1=${await hmac("whsec_essai", `${t}.pas du json`)}` }, body: "pas du json" });
    expect(r.status).toBe(400);
  });
});

describe("la période des crédits d'un abonné", () => {
  it("court d'une date anniversaire à la suivante, comme sa facture ; le 31 tombe au dernier jour d'un mois plus court", () => {
    const debut = Date.UTC(2026, 0, 31, 10);
    expect(debutDePeriode(debut, Date.UTC(2026, 0, 31, 9))).toBe("2026-01-31");
    expect(debutDePeriode(debut, Date.UTC(2026, 1, 28, 9))).toBe("2026-01-31");
    expect(debutDePeriode(debut, Date.UTC(2026, 1, 28, 11))).toBe("2026-02-28");
    expect(debutDePeriode(debut, Date.UTC(2026, 2, 30))).toBe("2026-02-28");
    expect(debutDePeriode(debut, Date.UTC(2026, 2, 31, 10))).toBe("2026-03-31");
    expect(debutDePeriode(debut, Date.UTC(2027, 0, 5))).toBe("2026-12-31");
  });

  it("un premier paiement ouvre une période pleine ; un renouvellement la garde ; la fin revient au mois calendaire", async () => {
    const { jeton, titulaire } = await inscrire("periode@exemple.fr");
    await magasin(titulaire, (m) => m.poser("credits_utilises", 25));
    await stripe("checkout.session.completed", { customer: "cus_periode", metadata: { titulaire, offre: "plus" } });
    const aujourdhui = new Date().toISOString().slice(0, 10);
    expect(await magasin(titulaire, (m) => m.reglage("periode"))).toBe(aujourdhui);
    expect((await appel("/moi", { jeton })).corps.credits).toMatchObject({ inclus: OFFRES.plus.credits, utilises: 0 });
    await magasin(titulaire, (m) => m.poser("credits_utilises", 100));
    await stripe("invoice.paid", { customer: "cus_periode", parent: { subscription_details: { metadata: { titulaire, offre: "pro" } } } });
    expect((await appel("/moi", { jeton })).corps.credits).toMatchObject({ inclus: OFFRES.pro.credits, utilises: 100 });
    await stripe("customer.subscription.deleted", { customer: "cus_periode", metadata: { titulaire } });
    expect((await appel("/moi", { jeton })).corps.offre).toBe("free");
    expect(await magasin(titulaire, (m) => m.reglage("periode"))).toBe(aujourdhui.slice(0, 7));
  });
});

describe("le plafond du mois", () => {
  it("un titulaire au plafond de son mois n'appelle plus aucun modèle ; une recharge le relève", async () => {
    const { jeton, titulaire } = await inscrire("plafond-mois@exemple.fr");
    await stripe("checkout.session.completed", { customer: "cus_mois", metadata: { titulaire, offre: "plus" } });
    const mois = await magasin(titulaire, (m) => m.clePeriode());
    await magasin(titulaire, (_m, ctx) => {
      ctx.storage.sql.exec("INSERT INTO reglages (cle, valeur) VALUES ('depense_mois', ?), ('depense_mois_micro', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", mois, OFFRES.plus.plafondMois * 1_000_000);
    });
    expect(await magasin(titulaire, (m) => m.depenseDuJour())).toMatchObject({ depense: 0, atteint: true, plafondMois: OFFRES.plus.plafondMois * 1_000_000 });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const r = (await appel("/messages", { jeton, corps: { texte: "Bonjour." } })).corps;
    expect(r.credits).toBe(0);
    expect(await (await env.FAUX.fetch("https://x/__journal")).json()).toHaveLength(0);

    await stripe("invoice.paid", { customer: "cus_mois", metadata: { titulaire, recharge: "1" } });
    expect(await magasin(titulaire, (m) => m.depenseDuJour())).toMatchObject({ atteint: false, plafondMois: (OFFRES.plus.plafondMois + PLAFOND_PAR_RECHARGE) * 1_000_000 });
    // Le relevé chiffré montre la dépense du mois et son plafond.
    const releve = (await appel("/interne/releves", { entetes: { authorization: "Bearer admin-essai" } })).corps.find((x: Json) => x.titulaire === titulaire)?.releve;
    expect(releve).toMatchObject({ depense_mois: OFFRES.plus.plafondMois * 1_000_000, plafond_mois: (OFFRES.plus.plafondMois + PLAFOND_PAR_RECHARGE) * 1_000_000 });
  });

  it("la dépense compte au mois comme au jour, et repart à zéro au mois suivant", async () => {
    const { titulaire } = await inscrire("compte-mois@exemple.fr");
    await magasin(titulaire, (m) => {
      m.poser("depense_mois", "2000-01");
      m.poser("depense_mois_micro", 99_000_000);
      m.depenser(1234);
    });
    expect(await magasin(titulaire, (m) => m.depenseDuJour())).toMatchObject({ depense: 1234, mois: 1234, atteint: false });
  });
});

describe("la trésorerie", () => {
  const admin = { authorization: "Bearer admin-essai" };
  const caisse = (f: string) => env.TRESORERIE_ESSAI.get(env.TRESORERIE_ESSAI.idFromName(f));

  it("compte la recette des payants, retire la part des gratuits, et alerte quand la dépense la dépasse", async () => {
    // Les titulaires et les caisses des essais d'avant, dans ce fichier, restent : tout se compte par différence.
    const avant = (await appel("/interne/admin/tresorerie", { entetes: admin })).corps;
    const payants = await Promise.all(["t1", "t2", "t3"].map((x) => inscrire(`tresorerie-${x}@exemple.fr`)));
    for (const [i, p] of payants.entries())
      await stripe("checkout.session.completed", { customer: `cus_tres_${i}`, metadata: { titulaire: p.titulaire, offre: i ? "plus" : "pro" } });
    const recetteJour = (OFFRES.pro.recetteMois.europe + 2 * OFFRES.plus.recetteMois.europe) / 30;
    let b = (await appel("/interne/admin/tresorerie", { entetes: admin })).corps;
    expect(b.payants - avant.payants).toBe(3);
    expect(b.recette_jour - avant.recette_jour).toBeCloseTo(recetteJour, 1);
    expect(b).toMatchObject({ alerte: false, depense_jour: avant.depense_jour });

    // Les gratuits ne comptent pas contre la recette ; les payants, si.
    await caisse("anthropic").regler(null, 5_000_000);
    await caisse("anthropic:gratuit").regler(null, 5_000_000);
    b = (await appel("/interne/admin/tresorerie", { entetes: admin })).corps;
    expect(b).toMatchObject({ depense_jour: avant.depense_jour, depense_gratuits: avant.depense_gratuits + 5, alerte: false });
    // Le bilan arrondit au centime : un centime de plus que la recette affichée la dépasse toujours.
    await caisse("maison").regler(null, Math.ceil((b.recette_jour + 0.01) * 1_000_000));
    b = (await appel("/interne/admin/tresorerie", { entetes: admin })).corps;
    expect(b.alerte).toBe(true);
    expect(b.part).toBeGreaterThanOrEqual(100);
    expect((await appel("/interne/admin/tresorerie")).statut).toBe(401);
  });

  it("chaque heure, la porte pose la recette ; le plafond de la passerelle en suit une part, jamais sous son plancher", async () => {
    const p = await inscrire("recette@exemple.fr");
    await stripe("checkout.session.completed", { customer: "cus_recette", metadata: { titulaire: p.titulaire, offre: "ultra" } });
    const ctl = createScheduledController({ cron: "7 * * * *", scheduledTime: Date.now() });
    const ctx = createExecutionContext();
    await porte.scheduled(ctl, env, ctx);
    await waitOnExecutionContext(ctx);
    // Une seule offre Ultra : la part de sa recette reste sous le plancher de 50 $.
    expect((await caisse("anthropic").etat(50_000_000, 0.5)).plafond).toBe(50_000_000);
    expect((await caisse("anthropic").etat(50_000_000, 0.5)).recette).toBeGreaterThan(0);

    // Une recette de 1 000 $ par jour : la moitié pour Claude, au-dessus du plancher.
    await caisse("anthropic").poserRecette(1_000_000_000);
    expect((await caisse("anthropic").etat(50_000_000, 0.5)).plafond).toBe(500_000_000);
    expect(await caisse("anthropic").reserver(400_000_000, 50_000_000, 0.5)).toBeTruthy();
    // Sans part réglée, le plafond reste fixe.
    expect(await caisse("anthropic").reserver(1, 50_000_000)).toBeNull();
    const plafonds = (await appel("/interne/admin/tresorerie", { entetes: admin })).corps.plafonds;
    expect(plafonds.anthropic).toBe(500);
    // Chaque fournisseur a sa part : celle des modèles maison reste sous son plancher de 20 $.
    expect(plafonds.maison).toBe(20);
  });
});

describe("le dépassement, payé d'avance par tranches", () => {
  const CONSOLE = { authorization: "Bearer jeton-de-la-console-des-essais-32-caracteres-au-moins" };
  const regler = (jeton: string, corps: Json) =>
    SELF.fetch("https://clone.megga.ai/depassement", { method: "PUT", headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` }, body: JSON.stringify(corps) }).then(async (r) => ({ statut: r.status, corps: (await r.json()) as Json }));
  const aPrelever = async () => (await appel("/interne/tranches", { entetes: CONSOLE })).corps as unknown as Json[];
  const tranche = (titulaire: string, client: string, centimes = TRANCHE * 100) => stripe("invoice.paid", { customer: client, amount_paid: centimes, metadata: { titulaire, tranche: "1" } });

  it("chaque crédit au-delà coûte plus que le compris, moins que l'offre du dessous et que l'usage seul ; une tranche tient dans ce qu'elle ajoute au plafond", () => {
    const ordre: Offre[] = ["plus", "pro", "ultra"];
    let dessous = PRIX_CREDIT_USAGE;
    for (const nom of ordre) {
      const o = OFFRES[nom];
      expect(o.prixCreditDepassement, nom).not.toBeNull();
      expect(o.prixMois / o.credits, nom).toBeLessThanOrEqual(o.prixCreditDepassement as number);
      expect(o.prixCreditDepassement as number, nom).toBeLessThan(dessous);
      dessous = o.prixCreditDepassement as number;
      // Les crédits d'une tranche, à 2,3 centimes, tiennent dans les 60 % qu'elle ajoute au plafond du mois.
      expect(Math.floor(TRANCHE / (o.prixCreditDepassement as number)) * 0.023, nom).toBeLessThanOrEqual(TRANCHE * PART_PLAFOND_PAYE);
    }
    expect(Math.floor(TRANCHE / PRIX_CREDIT_USAGE) * 0.023).toBeLessThanOrEqual(TRANCHE * PART_PLAFOND_PAYE);
  });

  it("la tranche se demande avant la fin des crédits, se prélève par la console, et n'arrive qu'une fois payée", async () => {
    const { jeton, titulaire } = await inscrire("depassement@exemple.fr");
    expect((await regler(jeton, { actif: true })).statut).toBe(400);
    await stripe("checkout.session.completed", { customer: "cus_dep", metadata: { titulaire, offre: "plus" } });
    const parTranche = Math.floor(TRANCHE / (OFFRES.plus.prixCreditDepassement as number));
    // Activé avec assez de crédits : rien à prélever ; le plafond est le prix de l'abonnement.
    let d = (await regler(jeton, { actif: true })).corps;
    expect(d).toMatchObject({ actif: true, plafond: OFFRES.plus.prixMois, credits_par_tranche: parTranche, demandee: false });
    expect((await aPrelever()).some((x) => x.titulaire === titulaire)).toBe(false);
    // Plus qu'un cinquième d'une tranche : la tranche suivante est demandée, une seule fois.
    await magasin(titulaire, (m) => m.poser("credits_utilises", OFFRES.plus.credits - Math.ceil(parTranche / 5)));
    d = (await regler(jeton, { actif: true })).corps;
    expect(d.demandee).toBe(true);
    await regler(jeton, { actif: true });
    expect((await aPrelever()).filter((x) => x.titulaire === titulaire)).toEqual([expect.objectContaining({ titulaire, client: "cus_dep", montant: TRANCHE })]);
    expect((await appel("/interne/tranches")).statut).toBe(401);
    // Rien n'arrive avant le paiement.
    expect((await appel("/moi", { jeton })).corps.credits.recharges).toBe(0);
    const avant = await magasin(titulaire, (m) => m.depenseDuJour().plafondMois);
    await tranche(titulaire, "cus_dep");
    const moi = (await appel("/moi", { jeton })).corps;
    expect(moi.credits.recharges).toBe(parTranche);
    expect(moi.depassement).toMatchObject({ paye_mois: TRANCHE, demandee: false });
    expect(await magasin(titulaire, (m) => m.depenseDuJour().plafondMois)).toBe(avant + TRANCHE * PART_PLAFOND_PAYE * 1_000_000);
    expect((await aPrelever()).some((x) => x.titulaire === titulaire)).toBe(false);
  });

  it("le plafond choisi arrête les tranches et prévient à 80 % ; sans plafond, elles continuent", async () => {
    const { jeton, titulaire } = await inscrire("plafond-dep@exemple.fr");
    await stripe("checkout.session.completed", { customer: "cus_plaf", metadata: { titulaire, offre: "pro" } });
    expect((await regler(jeton, { actif: true, plafond: 5 })).statut).toBe(400);
    await regler(jeton, { actif: true, plafond: TRANCHE });
    await tranche(titulaire, "cus_plaf");
    await magasin(titulaire, (m) => m.poser("credits_utilises", m.jauge().inclus + m.jauge().recharges));
    expect((await regler(jeton, { actif: true })).corps).toMatchObject({ plafond: TRANCHE, demandee: false });
    expect(await magasin(titulaire, (m) => m.demanderTranche())).toBe(false);
    const notes = ((await appel("/notifications", { jeton })).corps as unknown as { texte: string }[]).map((x) => x.texte);
    expect(notes.filter((t) => /plafond que vous avez choisi/.test(t))).toHaveLength(1);
    // Sans limite (le choix du titulaire) : la tranche suivante est demandée.
    expect((await regler(jeton, { actif: true, plafond: null })).corps).toMatchObject({ plafond: null, demandee: true });
  });

  it("un prélèvement refusé arrête les tranches de la période ; le titulaire relance en réglant de nouveau", async () => {
    const { jeton, titulaire } = await inscrire("refus-dep@exemple.fr");
    await stripe("checkout.session.completed", { customer: "cus_refus", metadata: { titulaire, offre: "ultra" } });
    await magasin(titulaire, (m) => m.poser("credits_utilises", OFFRES.ultra.credits));
    expect((await regler(jeton, { actif: true, plafond: null })).corps.demandee).toBe(true);
    await stripe("invoice.payment_failed", { customer: "cus_refus", metadata: { titulaire, tranche: "1" } });
    expect((await appel("/moi", { jeton })).corps).toMatchObject({ offre: "ultra", impaye: false, depassement: { refuse: true, demandee: false } });
    expect((await aPrelever()).some((x) => x.titulaire === titulaire)).toBe(false);
    expect(await magasin(titulaire, (m) => m.demanderTranche())).toBe(false);
    expect((await regler(jeton, { actif: true, plafond: null })).corps).toMatchObject({ refuse: false, demandee: true });
  });

  it("les crédits de tranches pas utilisés passent à la période suivante, avec leur part du plafond", async () => {
    const { titulaire } = await inscrire("report-dep@exemple.fr");
    await stripe("checkout.session.completed", { customer: "cus_report", metadata: { titulaire, offre: "plus" } });
    await tranche(titulaire, "cus_report");
    const parTranche = Math.floor(TRANCHE / (OFFRES.plus.prixCreditDepassement as number));
    const r = await magasin(titulaire, (m) => {
      // Les compris et la moitié de la tranche utilisés ; puis la période change.
      m.poser("credits_utilises", OFFRES.plus.credits + parTranche / 2);
      m.poser("periode", "periode-passee");
      return { jauge: m.jauge(), paye: Number(m.reglage("tranches_paye")), mois: Number(m.reglage("tranches_mois")) };
    });
    expect(r.jauge).toMatchObject({ utilises: 0, recharges: parTranche / 2 });
    expect(r.paye).toBeCloseTo(TRANCHE / 2, 2);
    // Le plafond choisi par le titulaire repart de zéro : la tranche a été payée la période d'avant.
    expect(r.mois).toBe(0);
  });

  it("une tranche payée quand l'offre n'a plus de dépassement donne quand même ses crédits, au prix de l'usage seul", async () => {
    const { jeton, titulaire } = await inscrire("tranche-free@exemple.fr");
    await tranche(titulaire, "cus_free");
    expect((await appel("/moi", { jeton })).corps.credits.recharges).toBe(Math.floor(TRANCHE / PRIX_CREDIT_USAGE));
  });
});
