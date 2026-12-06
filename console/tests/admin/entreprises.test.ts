import { describe, expect, it } from "vitest";
import { adresseEntreprises, dateCourte, depuisQuand, initiales, prochaineFacture } from "@/lib/admin/entreprises";

// Les fonctions pures de l'écran Entreprises (lib/admin/entreprises.ts) : les adresses d'avant, les initiales, les dates.

describe("les adresses d'avant (/admin/clients/…)", () => {
  it("la liste, le dossier et ses onglets gardent leur place sous /admin/entreprises", () => {
    expect(adresseEntreprises([], {})).toBe("/admin/entreprises");
    expect(adresseEntreprises([], { nouveau: "1" })).toBe("/admin/entreprises?nouveau=1");
    expect(adresseEntreprises(["garage-essai"], {})).toBe("/admin/entreprises/garage-essai");
    expect(adresseEntreprises(["garage-essai", "versions"], { v: "3" })).toBe("/admin/entreprises/garage-essai/versions?v=3");
    expect(adresseEntreprises(["garage-essai", "acces"], {})).toBe("/admin/entreprises/garage-essai/acces");
    expect(adresseEntreprises(["garage essai"], {})).toBe("/admin/entreprises/garage%20essai");
  });

  it("l'onglet Alertes, fondu dans le Suivi, mène au Suivi ; un onglet inconnu aussi ; seuls les paramètres connus suivent", () => {
    expect(adresseEntreprises(["garage-essai", "alertes"], { jours: "7" })).toBe("/admin/entreprises/garage-essai?jours=7");
    expect(adresseEntreprises(["garage-essai", "nimporte"], {})).toBe("/admin/entreprises/garage-essai");
    expect(adresseEntreprises([], { autre: "x", jours: ["30", "7"] })).toBe("/admin/entreprises?jours=30");
  });
});

describe("les initiales d'une entreprise", () => {
  it("le premier mot qui compte et le dernier", () => {
    expect(initiales("Boulangerie des Essais")).toBe("BE");
    expect(initiales("Les Mélèzes")).toBe("LM");
    expect(initiales("garage")).toBe("G");
    expect(initiales("  ")).toBe("M");
  });
});

describe("les dates de l'onglet Argent", () => {
  it("une date de l'atelier s'écrit JJ.MM.AAAA ; sinon null", () => {
    expect(dateCourte("2026-09-01")).toBe("01.09.2026");
    expect(dateCourte("2026-09-01T10:00:00Z")).toBe("01.09.2026");
    expect(dateCourte("hier")).toBeNull();
    expect(dateCourte(null)).toBeNull();
  });

  it("la prochaine facture : un mois après le début du mois en cours, ou l'anniversaire suivant à l'annuel", () => {
    expect(prochaineFacture("mensuel", "2026-09-15", "2026-11-15", "2026-11-30")).toBe("2026-12-15");
    expect(prochaineFacture("mensuel", "2026-01-31", "2026-01-31", "2026-02-10")).toBe("2026-02-28"); // mois court : son dernier jour
    expect(prochaineFacture("mensuel", "2026-11-01", "2026-12-01", "2026-12-06")).toBe("2027-01-01");
    expect(prochaineFacture("annuel", "2025-03-10", "2026-11-10", "2026-12-06")).toBe("2027-03-10");
    expect(prochaineFacture("annuel", "2026-03-10", "2026-11-10", "2026-12-06")).toBe("2027-03-10");
    expect(prochaineFacture("annuel", "2024-02-29", "2026-11-29", "2026-12-06")).toBe("2027-02-28");
    expect(prochaineFacture("mensuel", "", "illisible", "2026-12-06")).toBeNull();
  });
});

describe("depuis quand une entreprise est en panne", () => {
  it("lit l'heure du relevé en millisecondes : l'heure aujourd'hui, le jour avant", () => {
    const maintenant = new Date("2026-12-06T19:30:00Z");
    expect(depuisQuand(Date.parse("2026-12-06T13:02:00Z"), maintenant)).toBe("14:02");
    expect(depuisQuand(Date.parse("2026-12-03T10:00:00Z"), maintenant)).toBe("03.12");
  });
});
