// Les règles pures du paiement (lot 3 de l'audit) : le mode (une clé d'un autre mode coupe tout), le mois de Stripe, le
// remboursement de l'annuel, la lecture d'un abonnement de Stripe, la grille.

import { describe, expect, it } from "vitest";
import { cleDePrix, deviseDuPays, lirePrix, PRIX } from "../../commun/offres";
import type { Env } from "../../src/env";
import { cleEnOrdre, lireAbonnement, modePaiement, moisApres, resteAnnuel } from "../../src/porte/stripe";

const env = (x: Partial<Env>) => ({ STRIPE_SIGNATURE: "whsec_x", ...x }) as Env;

describe("le mode du paiement", () => {
  it("coupé par défaut ; « test » seulement pour les titulaires désignés ; « reel » pour tous", () => {
    expect(modePaiement(env({}))).toBe("coupe");
    expect(modePaiement(env({}), "t_1")).toBe("coupe");
    const test = env({ PAIEMENT: "test", STRIPE_CLE: "rk_test_a", PAIEMENT_TEST_TITULAIRES: " t_1, t_2 " });
    expect(modePaiement(test, "t_1")).toBe("test");
    expect(modePaiement(test, "t_3")).toBe("coupe");
    expect(modePaiement(test)).toBe("test");
    expect(modePaiement(env({ PAIEMENT: "reel", STRIPE_CLE: "rk_live_a" }), "t_3")).toBe("reel");
  });

  it("une clé d'un autre mode, ou sans secret : chaque appel échoue, jamais un repli sur le gratuit", () => {
    expect(cleEnOrdre(env({ PAIEMENT: "test", STRIPE_CLE: "rk_test_a" }))).toBe(true);
    expect(cleEnOrdre(env({ PAIEMENT: "test", STRIPE_CLE: "rk_live_a" }))).toBe(false);
    expect(cleEnOrdre(env({ PAIEMENT: "reel", STRIPE_CLE: "rk_test_a" }))).toBe(false);
    expect(cleEnOrdre(env({ PAIEMENT: "reel", STRIPE_CLE: "rk_live_a" }))).toBe(true);
    expect(cleEnOrdre(env({ PAIEMENT: "reel", STRIPE_CLE: "rk_live_a", STRIPE_SIGNATURE: "" }))).toBe(false);
    expect(modePaiement(env({ PAIEMENT: "reel", STRIPE_CLE: "" }), "t_1")).toBe("reel");
  });
});

describe("la grille", () => {
  it("20, 100, 200 par mois ; 199, 990, 1 990 à l'année ; le franc en Suisse et au Liechtenstein", () => {
    expect(PRIX).toEqual({ plus: { mois: 2000, an: 19900 }, pro: { mois: 10000, an: 99000 }, ultra: { mois: 20000, an: 199000 } });
    expect(deviseDuPays("ch")).toBe("chf");
    expect(deviseDuPays("LI")).toBe("chf");
    expect(deviseDuPays("FR")).toBe("eur");
    expect(lirePrix(cleDePrix("pro", "an", "eur"))).toEqual({ offre: "pro", rythme: "an", devise: "eur" });
    expect(lirePrix("agence_pro")).toBeNull();
  });
});

describe("le mois et le remboursement de l'annuel", () => {
  it("un mois après le 31 janvier est le 28 février, à la même heure", () => {
    expect(new Date(moisApres(Date.UTC(2027, 0, 31, 10))).toISOString()).toBe("2027-02-28T10:00:00.000Z");
    expect(new Date(moisApres(Date.UTC(2026, 11, 1), 12)).toISOString()).toBe("2027-12-01T00:00:00.000Z");
  });

  it("les mois commencés au prix mensuel, le reste rendu ; rien pour l'année entière", () => {
    const debut = Date.UTC(2026, 11, 1);
    expect(resteAnnuel(19_900, 2_000, debut, Date.UTC(2027, 2, 1))).toBe(19_900 - 3 * 2_000);
    expect(resteAnnuel(19_900, 2_000, debut, Date.UTC(2027, 2, 2))).toBe(19_900 - 4 * 2_000);
    expect(resteAnnuel(19_900, 2_000, debut, Date.UTC(2027, 11, 1))).toBe(0);
    expect(resteAnnuel(0, 2_000, debut, Date.UTC(2027, 2, 1))).toBe(0);
  });
});

describe("un abonnement de Stripe lu par le clone", () => {
  const base = { id: "sub_1", customer: "cus_1", items: { data: [{ id: "si_1", current_period_start: 100, current_period_end: 200, price: { id: "p", lookup_key: "clone_plus_mois_chf" } }] } };
  it("l'état, les dates en millisecondes, la résiliation", () => {
    expect(lireAbonnement({ ...base, status: "trialing", trial_end: 200 })).toMatchObject({ etat: "essai", offre: "plus", rythme: "mois", devise: "chf", debut: 100_000, fin: 200_000, finEssai: 200_000, arret: null });
    expect(lireAbonnement({ ...base, status: "active", cancel_at_period_end: true })).toMatchObject({ etat: "actif", arret: 200_000 });
    expect(lireAbonnement({ ...base, status: "past_due" })?.etat).toBe("impaye");
    // Un premier paiement jamais passé n'ouvre pas un impayé (ni ses 14 jours) : sans abonnement.
    expect(lireAbonnement({ ...base, status: "incomplete" })?.etat).toBe("sans");
    expect(lireAbonnement({ ...base, status: "active", livemode: true })?.mode).toBe("reel");
    expect(lireAbonnement({ ...base, status: "active" })?.mode).toBe("test");
    expect(lireAbonnement({ ...base, status: "canceled" })).toMatchObject({ etat: "sans", arret: null });
    expect(lireAbonnement({ ...base, status: "active", items: { data: [{ id: "si", price: { id: "p", lookup_key: "agence_pro" } }] } })).toBeNull();
  });

  it("payé : la dernière facture, entière, payée et d'un montant non nul", () => {
    const paye = (latest_invoice: Parameters<typeof lireAbonnement>[0]["latest_invoice"]) => lireAbonnement({ ...base, status: "active", latest_invoice })?.paye;
    expect(paye({ id: "in_1", status: "paid", amount_paid: 2_000 })).toBe(true);
    expect(paye({ id: "in_1", status: "paid", amount_paid: 0 })).toBe(false);
    expect(paye({ id: "in_1", status: "open", amount_paid: 500 })).toBe(false);
    for (const status of ["draft", "open"]) expect(paye({ id: "in_1", status, amount_paid: 0 })).toBe(false);
    for (const rien of ["in_1", null, undefined]) expect(paye(rien)).toBe(false);
  });
});
