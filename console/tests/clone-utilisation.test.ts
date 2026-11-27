import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EcranUtilisation } from "@/app/clone/utilisation/ecran";
import { dateCourte, dateLongue, GRIS_AUTRES, heuresRendues, joursDe, MAX_COULEURS, utilisationDe, vueDe } from "@/lib/clone-utilisation";
import { TC } from "@/lib/textes-clone";

// La page Utilisation (docs/clone-agent/25) : ce que la porte rend (GET /utilisation) relu champ par champ, les jours de la
// période, les dates à la française, le partage des couleurs (au-delà de sept, « Autres »), et l'écran.

/** Une utilisation telle que la porte la rend, avec des champs en trop et des valeurs à écarter. */
const PORTE = {
  offre: "plus",
  periode: { debut: "2026-11-01", fin: "2026-11-30", renouvellement: "2026-12-01", aujourdhui: "2026-11-27" },
  jauge: { inclus: 400, recharges: 0, utilises: 312, reste: 88, alerte: false },
  jours: [
    { jour: "2026-11-24", credits: 7, services: { gmail: 4, conversation: 3, "pas un id !": 2 } },
    { jour: "2026-11-23", credits: 5, services: { "c-notion": 5 } },
    { jour: "2026-12-02", credits: 9, services: { gmail: 9 } },
    { jour: "hier", credits: 1, services: {} },
  ],
  services: [
    { id: "conversation", nom: "Conversations", credits: 3 },
    { id: "gmail", nom: "Gmail", credits: 4 },
    { id: "c-notion", nom: "Notion", credits: 5, logo: "https://logos.composio.dev/api/notion" },
    { id: "google_agenda", nom: "Agenda Google", credits: 0 },
    { id: "x", nom: "Piège", credits: 2, logo: "https://pirate.example/logo.png" },
    { id: "../etc", nom: "Chemin", credits: 3 },
  ],
  agents: [{ id: "clone", nom: "Zéphi", credits: 12 }],
};

describe("ce que la porte rend", () => {
  it("relu champ par champ : jours dans la période, triés ; identifiants, logos et nombres sûrs", () => {
    const u = utilisationDe(PORTE)!;
    expect(u.periode).toEqual(PORTE.periode);
    expect(u.jauge).toEqual({ inclus: 400, recharges: 0, utilises: 312, reste: 88 });
    expect(u.jours).toEqual([
      { jour: "2026-11-23", credits: 5, services: { "c-notion": 5 } },
      { jour: "2026-11-24", credits: 7, services: { gmail: 4, conversation: 3 } },
    ]);
    expect(u.services).toEqual([
      { id: "c-notion", nom: "Notion", credits: 5, logo: "https://logos.composio.dev/api/notion" },
      // Les comptes directs : leur nom de la console, leur logo officiel.
      { id: "gmail", nom: "Gmail", credits: 4, logo: "https://logos.composio.dev/api/gmail" },
      { id: "conversation", nom: "Conversations", credits: 3 },
      // Un logo d'ailleurs n'arrive jamais au navigateur.
      { id: "x", nom: "Piège", credits: 2 },
    ]);
    expect(u.agents).toEqual([{ id: "clone", nom: "Zéphi", credits: 12 }]);
  });

  it("une période illisible : rien ; aujourd'hui ramené dans la période", () => {
    expect(utilisationDe(null)).toBeNull();
    expect(utilisationDe({ ...PORTE, periode: { ...PORTE.periode, fin: "2026-10-01" } })).toBeNull();
    expect(utilisationDe({ ...PORTE, periode: { ...PORTE.periode, debut: "1er novembre" } })).toBeNull();
    expect(utilisationDe({ ...PORTE, periode: { ...PORTE.periode, aujourdhui: "2026-12-03" } })!.periode.aujourdhui).toBe("2026-11-30");
  });
});

describe("les jours et les dates", () => {
  it("les jours de la période, du premier au dernier", () => {
    const l = joursDe("2026-11-01", "2026-11-30");
    expect(l).toHaveLength(30);
    expect([l[0], l[29]]).toEqual(["2026-11-01", "2026-11-30"]);
    expect(joursDe("2026-02-01", "2026-02-28")).toHaveLength(28);
  });

  it("à la française : « 1er déc. », « Lun. 23 nov. » ; un crédit rend trois minutes", () => {
    expect(dateCourte("2026-12-01")).toBe("1er déc.");
    expect(dateCourte("2026-11-16")).toBe("16 nov.");
    expect(dateLongue("2026-11-23")).toBe("Lun. 23 nov.");
    expect(heuresRendues(312)).toBe(16);
    expect(heuresRendues(0)).toBe(0);
  });
});

describe("le partage des couleurs", () => {
  it("chaque application a sa couleur ; au-delà de sept, les plus petites vont ensemble dans « Autres »", () => {
    const services = Array.from({ length: 9 }, (_, i) => ({ id: `c-app${i}`, nom: `App ${i}`, credits: 20 - i }));
    const u = utilisationDe({ ...PORTE, services, jours: [{ jour: "2026-11-02", credits: 30, services: { "c-app0": 20, "c-app8": 10 } }] })!;
    const { jours, lignes, series } = vueDe(u, "applications");
    expect(jours).toHaveLength(30);
    expect(lignes).toHaveLength(9);
    expect(lignes.filter((l) => l.dansAutres).map((l) => l.id)).toEqual(["c-app6", "c-app7", "c-app8"]);
    expect(lignes.filter((l) => l.dansAutres).every((l) => l.couleur === GRIS_AUTRES)).toBe(true);
    expect(series).toHaveLength(MAX_COULEURS + 1);
    expect(series.at(-1)).toMatchObject({ id: "autres", nom: TC.utilisation.autres, credits: 14 + 13 + 12 });
    expect(series[0].parJour[1]).toBe(20);
    expect(series.at(-1)!.parJour[1]).toBe(10);
    // Sept applications tiennent toutes en couleur.
    expect(vueDe({ ...u, services: u.services.slice(0, 7) }, "applications").series.map((s) => s.id)).not.toContain("autres");
  });

  it("les marques connues gardent leur couleur ; un seul agent porte tous les crédits de chaque jour", () => {
    const u = utilisationDe(PORTE)!;
    const { lignes } = vueDe(u, "applications");
    expect(lignes.find((l) => l.id === "gmail")!.couleur).toBe("#EA4335");
    expect(lignes.find((l) => l.id === "conversation")!.couleur).toBe("#14B8A6");
    const agents = vueDe(u, "agents");
    expect(agents.lignes).toHaveLength(1);
    expect(agents.lignes[0].parJour.slice(22, 24)).toEqual([5, 7]);
  });
});

describe("l'écran", () => {
  it("le chiffre du mois, les heures rendues, le renouvellement, les jours et la liste ; pas de choix avec un seul agent", () => {
    const h = renderToStaticMarkup(createElement(EcranUtilisation, { u: utilisationDe(PORTE)! }));
    expect(h).toContain(TC.utilisation.creditsDuMois);
    expect(h).toContain("312");
    expect(h).toContain(TC.utilisation.sur("400"));
    expect(h).toContain(`${TC.utilisation.heures(16)}, ${TC.utilisation.renouvellement("1er déc.")}`);
    expect(h).toContain(TC.utilisation.jauge("312", "400"));
    // Les 27 premiers jours se survolent ; les trois à venir sont des pistes.
    expect(h.match(/aria-label="[^"]+ crédits?"/g) ?? []).toHaveLength(27);
    expect(h).toContain(`aria-label="${dateLongue("2026-11-24")}, ${TC.utilisation.credits("7")}"`);
    expect(h).toContain("Notion");
    expect(h).toContain("https://logos.composio.dev/api/gmail");
    expect(h).not.toContain('role="tablist"');
  });

  it("à partir de deux agents, le choix « Agents | Applications »", () => {
    const u = utilisationDe({ ...PORTE, agents: [...PORTE.agents, { id: "mimo", nom: "Mimo", credits: 4 }] })!;
    const h = renderToStaticMarkup(createElement(EcranUtilisation, { u }));
    expect(h).toContain('role="tablist"');
    expect(h).toContain(TC.utilisation.agents);
    expect(h).toContain(TC.utilisation.applications);
  });
});
