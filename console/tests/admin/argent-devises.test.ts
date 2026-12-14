import { describe, expect, it } from "vitest";
import { moisArgent } from "@/lib/admin/argent";
import {
  deviseDe, deviseDeLecture, deviseProposee, ecrire, lectureParDefaut, montantDevise, prixDe, rentrees, taux, tauxDeLaFacture, tauxDesFactures, tauxEcrit, totalRecu,
  type FactureAtelier,
} from "@/lib/admin/argent-devises";
import { deviseDeLaFiche } from "@/lib/admin/fiche";
import { adresseArgent, adresseLecture, bascule, meilleursClients, revenuParOffre, routeArgent, type VueArgent } from "@/lib/admin/argent-ecran";
import type { LignePayant, VuePayants } from "@/lib/admin/atelier";
import { totauxDe } from "@/lib/admin/payants";
import { acces } from "./aides";

// Argent en plusieurs devises (toile, 07.12.2026), sans réseau : la devise d'une entreprise, les taux réglés par les
// paiements (aucune autre source), les totaux lus dans une devise, les rentrées et le dossier d'une facture.

const NOV = (jour: number, heure = 9) => Date.UTC(2026, 10, jour, heure - 1, 14) / 1000; // heure de Zurich (UTC+1)

const facture = (x: Partial<FactureAtelier> & Pick<FactureAtelier, "id" | "client" | "devise" | "montant" | "quand">): FactureAtelier => ({
  genre: "abonnement", statut: "payee", forfait: "pro", reglement: null, ...x,
});

describe("la devise d'une entreprise", () => {
  it("proposée d'après le pays : CHF en Suisse et au Liechtenstein, EUR en zone euro, USD aux États-Unis, CHF ailleurs", () => {
    expect(["CH", "LI", "fr", "BG", "MC", "US", "GB", null].map(deviseProposee)).toEqual(["CHF", "CHF", "EUR", "EUR", "EUR", "USD", "CHF", "CHF"]);
  });
  it("la fiche, puis la devise du catalogue d'avant si elle se vend, puis le pays ; une valeur inconnue est ignorée", () => {
    expect([deviseDe("USD", "CH", "EUR"), deviseDe(null, "FR", "USD"), deviseDe(null, "FR", "GBP"), deviseDe("GBP", "US", null)])
      .toEqual(["USD", "USD", "EUR", "USD"]);
    expect(deviseDeLaFiche({ devise: null }, "FR", "USD")).toBe("USD");
    expect(deviseDeLaFiche(null, "DE", undefined)).toBe("EUR");
  });
  it("la devise de lecture vient de l'adresse, CHF sinon ; CHF n'écrit rien dans l'adresse", () => {
    expect([deviseDeLecture("EUR"), deviseDeLecture("GBP"), deviseDeLecture(undefined), deviseDeLecture(["USD"])]).toEqual(["EUR", "CHF", "CHF", "CHF"]);
    // Sans ?devise= : celle du catalogue quand on la vend, sinon CHF.
    expect([lectureParDefaut("EUR"), lectureParDefaut("USD"), lectureParDefaut("GBP"), lectureParDefaut(null)]).toEqual(["EUR", "USD", "CHF", "CHF"]);
    expect([adresseLecture("entreprises", "CHF"), adresseLecture("entreprises", "EUR"), adresseLecture("clones", "USD")])
      .toEqual(["/admin/argent", "/admin/argent?devise=EUR", "/admin/argent?qui=clones&devise=USD"]);
  });
  it("la devise choisie suit d'une vue à l'autre : navigation, bascule, renvoi vers une vue ouverte", () => {
    expect([adresseArgent("forfaits", "entreprises", "EUR"), adresseArgent("tarifs", "clones", "USD"), adresseArgent("parrainage", "entreprises", null)])
      .toEqual(["/admin/argent/forfaits?devise=EUR", "/admin/argent/tarifs?qui=clones&devise=USD", "/admin/argent/parrainage"]);
    const ouvertes = { entreprises: ["mois", "forfaits", "tarifs", "parrainage"] as VueArgent[], clones: ["mois", "parrainage"] as VueArgent[] };
    expect(bascule(ouvertes, "tarifs", "EUR").map((b) => b.href)).toEqual(["/admin/argent/tarifs?devise=EUR", "/admin/argent?qui=clones&devise=EUR"]);
    expect(routeArgent(ouvertes, "forfaits", "clones", "USD")).toEqual({ vers: "/admin/argent/forfaits?devise=USD" });
  });
  it("les montants s'écrivent pareil au serveur et au navigateur", () => {
    expect([ecrire(12345.5, 2), ecrire(-0.001, 2), montantDevise(990, "CHF", 2), montantDevise(90, "EUR", 2), montantDevise(1990, "USD")])
      .toEqual(["12'345,50", "0,00", "990,00 CHF", "90,00 €", "1'990 $"]);
  });
});

describe("les taux, seulement ceux que les paiements ont réglés", () => {
  const factures = [
    facture({ id: "in_e1", client: "quai", devise: "EUR", montant: 540, quand: NOV(1), reglement: { devise: "CHF", montant: 507.6, taux: 0.94 } }),
    facture({ id: "in_e2", client: "quai", devise: "EUR", montant: 90, quand: NOV(26), reglement: { devise: "CHF", montant: 85.5, taux: 0.95 } }),
    facture({ id: "in_u1", client: "ny", devise: "USD", montant: 100, quand: NOV(20), reglement: { devise: "CHF", montant: 80, taux: 0.8 } }),
    facture({ id: "in_c1", client: "alpes", devise: "CHF", montant: 990, quand: NOV(24), reglement: { devise: "CHF", montant: 990, taux: 1 } }),
    facture({ id: "in_r1", client: "vertigo", devise: "EUR", montant: 180, quand: NOV(25), statut: "refusee" }),
  ];
  const connus = tauxDesFactures(factures);

  it("un taux par facture payée dans une autre devise que celle du compte ; ni la même devise, ni un refus", () => {
    expect(connus.map((t) => `${t.de}>${t.vers}`)).toEqual(["EUR>CHF", "EUR>CHF", "USD>CHF"]);
  });
  it("le plus proche de l'instant, direct, inverse ou par la devise du compte ; aucun : null", () => {
    expect(taux("EUR", "CHF", NOV(2), connus)).toBe(0.94);
    expect(taux("EUR", "CHF", NOV(25), connus)).toBe(0.95);
    expect(taux("CHF", "EUR", NOV(2), connus)).toBeCloseTo(1 / 0.94, 10);
    expect(taux("EUR", "USD", NOV(21), connus)).toBeCloseTo(0.95 / 0.8, 10);
    expect(taux("EUR", "CHF", NOV(2), [])).toBeNull();
    expect(taux("CHF", "CHF", NOV(2), [])).toBe(1);
  });
  it("une facture se lit au taux de son propre paiement, puis par la devise du compte", () => {
    expect(tauxDeLaFacture(factures[0], "CHF", connus)).toBe(0.94);
    expect(tauxDeLaFacture(factures[0], "USD", connus)).toBeCloseTo(0.94 / 0.8, 10);
    expect(tauxDeLaFacture(factures[3], "CHF", connus)).toBe(1);
  });
  it("le taux s'écrit une fois, à deux décimales", () => {
    expect(tauxEcrit("EUR", "CHF", 0.94)).toBe("1 EUR = 0,94 CHF");
  });

  it("les rentrées du mois : chacune dans sa devise, sa conversion et son taux, un refus sans signe et hors du total", () => {
    const l = rentrees(factures, NOV(1, 0), "CHF", connus, new Map([["quai", "Restaurant Le Quai"]]), new Map([["pro", "Pro"]]));
    expect(l.map((x) => x.id)).toEqual(["in_e2", "in_r1", "in_c1", "in_u1", "in_e1"]);
    const [e2, r1, c1] = l;
    expect(e2).toMatchObject({ nom: "Restaurant Le Quai", date: "26 nov.", le: "26.11.2026, 09:14", genre: "abonnement", texte: "+90,00 €", forfait: "Pro" });
    expect(e2.conversion).toEqual({ montant: "85,50 CHF", taux: "1 EUR = 0,95 CHF" });
    expect(r1).toMatchObject({ genre: "refusee", texte: "180,00 €" });
    expect(c1.conversion).toBeNull();
    expect(totalRecu(l)).toBeCloseTo(85.5 + 990 + 80 + 507.6, 2);
    expect(totalRecu([{ genre: "abonnement", lecture: null }])).toBeNull();
    expect(totalRecu([{ genre: "refusee", lecture: null }, { genre: "recharge", lecture: 10 }])).toBe(10);
  });
});

describe("les prix par devise", () => {
  it("un catalogue d'avant garde son seul prix, dans sa devise, tant que d'autres ne sont pas saisis", () => {
    expect(prixDe({ prix_devises: undefined }, 290, "CHF")).toEqual({ CHF: 290 });
    expect(prixDe({ prix_devises: null }, 290, "GBP")).toEqual({});
    expect(prixDe({ prix_devises: { CHF: 290, EUR: 290 } }, 290, "CHF")).toEqual({ CHF: 290, EUR: 290 });
    expect(prixDe(null, 90, "CHF")).toEqual({});
  });
});

describe("le mois lu dans une devise", () => {
  const ligne = (client: string, devise: string, revenu: number, cout: number, recharges = 0): LignePayant => ({
    client, entreprise: client, devise, abonnement: { forfait: "pro", rythme: "mensuel", statut: "actif", debut: "2026-11-01", seuil_recharge: null },
    forfait_inconnu: false, mois: { debut: "2026-11-01" }, enveloppe: 1000, consommees: 100, reste: 900, proche: false,
    recharges: { nombre: recharges ? 1 : 0, conversations: recharges ? 500 : 0, prix: recharges }, revenu, cout, marge: null,
  });
  const lignes = [ligne("alpes", "CHF", 990, 20), ligne("quai", "EUR", 630, 10, 90)];
  const vue: VuePayants = {
    devise: "CHF", devise_couts: "USD", releve_lisible: true, clients: lignes, totaux: totauxDe(lignes, "CHF", "USD"),
    catalogue: { devise: "CHF", multiplicateur: 5, forfaits: [{
      id: "pro", nom: "Pro", prix_mensuel: 540, prix_devises: { CHF: 540, EUR: 540 }, conversations: 3000, remise_annuelle: 15,
      recharge: { conversations: 500, prix: 90, prix_devises: { CHF: 90, EUR: 90 } },
    }] },
  };
  const factures = [
    facture({ id: "in_e1", client: "quai", devise: "EUR", montant: 540, quand: NOV(1), reglement: { devise: "CHF", montant: 507.6, taux: 0.94 } }),
    facture({ id: "in_u1", client: "x", devise: "USD", montant: 100, quand: NOV(2), reglement: { devise: "CHF", montant: 80, taux: 0.8 } }),
  ];
  const connus = tauxDesFactures(factures);
  const a = acces({ superadmin: true });
  const m = moisArgent(vue, null, a, new Map(), "2026-11-03", "CHF", factures, connus);

  it("chaque entreprise garde sa devise ; les totaux se lisent en CHF au taux réglé ; la marge se calcule", () => {
    const quai = m.lignes.find((l) => l.client === "quai")!;
    expect([quai.devise, quai.revenu, quai.revenuLecture]).toEqual(["EUR", 630, 592.2]);
    expect(m.revenu).toBeCloseTo(990 + 592.2, 2);
    expect(m.cout).toBeCloseTo(30 * 0.8, 4);
    expect(m.marge).toBeCloseTo(990 + 592.2 - 24, 2);
    expect(m.multiple).toBeCloseTo((990 + 592.2) / 24, 0);
    expect([m.devise, m.deviseCouts, m.postesEnLecture]).toEqual(["CHF", "USD", true]);
  });
  it("la recharge proposée au prix de la devise de l'entreprise", () => {
    expect(m.lignes.find((l) => l.client === "quai")!.recharge).toEqual({ conversations: 500, prix: 90 });
  });
  it("lu en EUR, par la devise du compte ; sans taux pour une devise, les totaux se taisent", () => {
    const eur = moisArgent(vue, null, a, new Map(), "2026-11-03", "EUR", factures, connus);
    expect(eur.revenu).toBeCloseTo(990 / 0.94 + 630, 1);
    const sans = moisArgent(vue, null, a, new Map(), "2026-11-03", "CHF", [], []);
    expect([sans.revenu, sans.cout, sans.marge]).toEqual([null, null, null]);
  });
  it("les meilleurs clients rangés dans la devise de lecture, leur revenu dans la leur ; sans taux, pas de part", () => {
    expect(meilleursClients(m.lignes).map((c) => [c.client, c.revenu, c.devise])).toEqual([["alpes", 990, "CHF"], ["quai", 630, "EUR"]]);
    const sans = moisArgent(vue, null, a, new Map(), "2026-11-03", "CHF", [], []);
    expect(meilleursClients(sans.lignes).map((c) => c.part)).toEqual([null, null]);
  });
  it("le revenu par offre compte les montants lus, les recharges à part", () => {
    const lus = new Map(m.lignes.map((l) => [l.client, { revenu: l.revenuLecture, recharges: l.rechargesLecture }]));
    const parts = revenuParOffre(vue, lus);
    const recharges = parts.find((p) => p.nom !== "Pro");
    expect(recharges?.part).toBeGreaterThan(0);
    expect(parts.reduce((n, p) => n + p.part, 0)).toBe(100);
  });
});
