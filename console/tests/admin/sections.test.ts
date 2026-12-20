import { describe, expect, it } from "vitest";
import { sectionsRail } from "@/lib/admin/acces";
import { adresses, pageDe, sectionDe } from "@/lib/admin/sections";
import { DROITS } from "@/lib/admin/droits";
import { TA } from "@/lib/admin/textes";
import { acces } from "./aides";

// La barre de la console (toile Console MEGGA, K-Rail, 06.12.2026) : deux groupes (Clients : Entreprises, Clones ; MEGGA :
// Vue d'ensemble, Santé, Argent, Journal, Équipe) et les Réglages en bas, chacune bornée aux droits du membre. Santé a sa page
// (06.12.2026).

describe("les sections de la barre", () => {
  it("un superadmin voit les deux groupes et les Réglages, dans l'ordre de la toile, chacune vers sa page", () => {
    const s = sectionsRail(acces({ superadmin: true }));
    expect(s.map((e) => [e.section, e.groupe, e.href, e.texte])).toEqual([
      ["entreprises", "clients", "/admin/entreprises", TA.entreprises],
      ["clones", "clients", "/admin/clones", TA.clones],
      ["vue", "megga", "/admin", TA.vueEnsemble],
      ["sante", "megga", "/admin/sante", TA.sante],
      ["argent", "megga", "/admin/argent", TA.argent],
      ["journal", "megga", "/admin/journal", TA.journal],
      ["equipe", "megga", "/admin/equipe", TA.equipe],
      ["reglages", null, "/admin/reglages", TA.reglages],
    ]);
    for (const e of s) expect(e.pages, e.section).toHaveLength(e.section === "argent" ? 2 : 1);
  });

  it("Argent s'ouvre sur le mois avec couts.voir, sur le parrainage des clones avec clones.voir seul, jamais pour Lecture", () => {
    const argent = (droits: Parameters<typeof acces>[0]) => sectionsRail(acces(droits)).find((e) => e.section === "argent")?.href ?? null;
    expect(argent({ droits: ["clients.voir", "couts.voir", "tarifs.regler", "comptes.voir"] })).toBe("/admin/argent");
    expect(argent({ droits: ["clients.voir", "clones.voir", "clones.gerer"] })).toBe("/admin/argent/parrainage");
    expect(argent({ droits: ["clients.voir", "comptes.voir"] })).toBeNull();
  });

  it("un externe ne voit que ce que ses droits ouvrent, et jamais une section vide", () => {
    const s = sectionsRail(acces({ externe: true, droits: DROITS, perimetre: ["garage-essai"] }));
    expect(s.map((e) => e.section)).toEqual(["entreprises", "vue", "sante", "reglages"]);
    // sans aucun droit : la vue d'ensemble, et les Réglages, où est Mon compte
    expect(sectionsRail(acces({ droits: [] })).map((e) => e.section)).toEqual(["vue", "reglages"]);
  });

  it("chaque adresse s'allume dans sa section", () => {
    const s = sectionsRail(acces({ superadmin: true }));
    const de = (chemin: string) => sectionDe(s, chemin)?.section ?? null;
    expect(de("/admin")).toBe("vue");
    expect(de("/admin/clones")).toBe("clones");
    expect(de("/admin/entreprises")).toBe("entreprises");
    expect(de("/admin/entreprises/garage-essai/versions")).toBe("entreprises");
    expect(de("/admin/argent/tarifs")).toBe("argent");
    expect(de("/admin/sante")).toBe("sante");
    expect(de("/admin/reglages/destinations")).toBe("reglages");
    expect(de("/admin/equipe/roles/r1")).toBe("equipe");
    // les adresses d'avant sont retirées : aucune section ne s'y allume
    for (const h of ["/admin/clients", "/admin/comptes/42", "/admin/couts", "/admin/tarifs", "/admin/alertes", "/admin/compte"]) expect(de(h), h).toBeNull();
    expect(de("/admin/journal")).toBe("journal");
    expect(de("/accueil/garage-essai")).toBeNull();
    const entreprises = s.find((e) => e.section === "entreprises")!;
    expect(pageDe(entreprises, "/admin/entreprises/garage-essai")?.href).toBe("/admin/entreprises");
    const reglages = s.find((e) => e.section === "reglages")!;
    expect(reglages.pages.map((p) => p.href)).toEqual(["/admin/reglages"]);
  });

  it("les adresses des résultats de la recherche", () => {
    expect(adresses.entreprise("garage essai")).toBe("/admin/entreprises/garage%20essai");
    expect(adresses.clone("t_abcd")).toBe("/admin/clones?id=t_abcd");
  });
});
