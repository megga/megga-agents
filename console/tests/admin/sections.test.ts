import { describe, expect, it } from "vitest";
import { sectionsRail } from "@/lib/admin/acces";
import { pageDe, sectionDe } from "@/lib/admin/sections";
import { DROITS } from "@/lib/admin/droits";
import { TA } from "@/lib/admin/textes";
import { acces } from "./aides";

// Le rail Dossiers (toile Console MEGGA, 27.11.2026) : cinq sections et les Réglages, chacune bornée aux droits du membre, et
// les pages d'avant rangées dans leur section, toujours atteignables par ses onglets.

describe("les sections du rail Dossiers", () => {
  it("un superadmin voit les six sections, dans l'ordre de la toile, chacune vers sa première page", () => {
    const s = sectionsRail(acces({ superadmin: true }));
    expect(s.map((e) => [e.section, e.href, e.texte])).toEqual([
      ["clients", "/admin/clients", TA.clients],
      ["vue", "/admin", TA.vueEnsemble],
      ["argent", "/admin/argent", TA.argent],
      ["journal", "/admin/journal", TA.journal],
      ["equipe", "/admin/equipe", TA.equipe],
      ["reglages", "/admin/alertes", TA.reglages],
    ]);
    // chaque page de l'admin d'avant garde une place : aucune ne se perd en changeant de rail (Analyses est fondue dans la Vue
    // d'ensemble et dans Coûts, lot D2)
    const pages = s.flatMap((e) => [...e.pages.map((p) => p.href), ...(e.autres ?? [])]);
    expect(pages).not.toContain("/admin/analyses");
    for (const h of ["/admin", "/admin/couts", "/admin/clients", "/admin/alertes", "/admin/installations", "/admin/comptes", "/admin/payants", "/admin/tarifs", "/admin/equipe", "/admin/journal", "/admin/compte"]) {
      expect(pages, h).toContain(h);
    }
  });

  it("un externe ne voit que ce que ses droits ouvrent, et jamais une section vide", () => {
    const s = sectionsRail(acces({ externe: true, droits: DROITS, perimetre: ["garage-essai"] }));
    expect(s.map((e) => e.section)).toEqual(["clients", "vue", "reglages"]);
    expect(s[0].pages.map((p) => p.href)).toEqual(["/admin/clients", "/admin/installations"]);
    // sans aucun droit : la vue d'ensemble seule, et Mon compte par les Réglages
    expect(sectionsRail(acces({ droits: [] })).map((e) => e.section)).toEqual(["vue"]);
  });

  it("chaque adresse s'allume dans sa section, la page la plus longue d'abord", () => {
    const s = sectionsRail(acces({ superadmin: true }));
    const de = (chemin: string) => sectionDe(s, chemin)?.section ?? null;
    expect(de("/admin")).toBe("vue");
    expect(de("/admin/clones")).toBe("vue");
    expect(de("/admin/couts")).toBe("argent");
    expect(de("/admin/clients/garage-essai/versions")).toBe("clients");
    expect(de("/admin/comptes/42")).toBe("clients");
    expect(de("/admin/payants/forfaits")).toBe("argent");
    expect(de("/admin/tarifs")).toBe("argent");
    expect(de("/admin/alertes/regles")).toBe("reglages");
    expect(de("/admin/compte")).toBe("reglages");
    expect(de("/admin/equipe/roles")).toBe("equipe");
    expect(de("/accueil/garage-essai")).toBeNull();
    const clients = s.find((e) => e.section === "clients")!;
    expect(pageDe(clients, "/admin/clients/garage-essai")?.href).toBe("/admin/clients");
    expect(pageDe(clients, "/admin/comptes/42")?.href).toBe("/admin/comptes");
    // Argent en Dossiers (lot D3) : une page, la liste et ses dossiers ; les adresses d'avant y restent rangées
    expect(s.find((e) => e.section === "argent")!.pages.map((p) => p.href)).toEqual(["/admin/argent"]);
    expect(de("/admin/argent/tarifs")).toBe("argent");
    expect(de("/admin/payants/parrainage")).toBe("argent");
    // Mon compte n'est pas dans les onglets des Réglages : il est déjà dans le menu du compte
    expect(s.find((e) => e.section === "reglages")!.pages.map((p) => p.href)).toEqual(["/admin/alertes"]);
  });
});
