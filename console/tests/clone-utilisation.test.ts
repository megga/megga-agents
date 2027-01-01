import { existsSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EcranUtilisation } from "@/app/clone/(logiciel)/utilisation/ecran";
import { AUTRES, dateCourte, dateLongue, GRIS_AUTRES, joursDe, LOGOS, MAX_COULEURS, minutesRendues, nb, numeroAgent, utilisationDe, vueDe } from "@/lib/clone-utilisation";
import { prix } from "@/lib/clone-paiement";
import { AgentsContexte } from "@/components/clone/agents";
import { type AgentVu, COULEUR_CLONE } from "@/lib/clone-agents";
import { TC } from "@/lib/textes-clone";

// La page Utilisation (docs/clone-agent/25) : ce que la porte rend (GET /utilisation) relu champ par champ, les jours de la
// période, les dates et les nombres à la française, le partage des couleurs (au-delà de sept, « Autres »), et l'écran.

const U = TC.utilisation;
/** Un contexte d'agents sans gestes, pour rendre l'écran avec sa liste. */
const rien = async () => ({ ok: false as const, erreur: "" });
const AGENTS_VIDE = { agents: null, relire: async () => {}, etatClone: null, direEtatClone: () => {}, versions: {}, fiche: null, ouvrirFiche: () => {}, fermerFiche: () => {}, creation: false, creationSpecialite: null, ouvrirCreation: () => {}, fermerCreation: () => {}, creer: rien, modifier: rien, listeVoix: null, lireVoix: async () => false, reglerVoix: rien, supprimer: rien, supprimes: new Set<number>() };

/** Une utilisation telle que la porte la rend, avec des champs en trop et des valeurs à écarter. */
const PORTE = {
  offre: "plus",
  periode: { debut: "2026-11-01", fin: "2026-11-30", renouvellement: "2026-12-01", aujourdhui: "2026-11-27" },
  jauge: { inclus: 400, recharges: 0, utilises: 312, reste: 88, alerte: false },
  jours: [
    { jour: "2026-11-24", credits: 7, services: { gmail: 4, conversation: 3, "pas un id !": 2 }, agents: { clone: 7 } },
    { jour: "2026-11-23", credits: 5, services: { "c-notion": 5 }, agents: { clone: 5 } },
    { jour: "2026-12-02", credits: 9, services: { gmail: 9 }, agents: { clone: 9 } },
    { jour: "hier", credits: 1, services: {}, agents: {} },
  ],
  services: [
    { id: "conversation", nom: "Conversations", credits: 3 },
    { id: "gmail", nom: "Gmail", credits: 4 },
    { id: "c-notion", nom: "Notion", credits: 5, logo: "/logos/notion.svg" },
    { id: "google_agenda", nom: "Agenda Google", credits: 0 },
    { id: "x", nom: "Piège", credits: 2, logo: "https://pirate.example/logo.png" },
    { id: "c-hubspot", nom: "HubSpot", credits: 1, logo: "https://logos.composio.dev/api/hubspot" },
    { id: "../etc", nom: "Chemin", credits: 3 },
  ],
  agents: [{ id: "clone", nom: "Zephi", credits: 12 }],
};

describe("ce que la porte rend", () => {
  it("relu champ par champ : jours dans la période, triés ; identifiants, logos et nombres sûrs", () => {
    const u = utilisationDe(PORTE)!;
    expect(u).not.toHaveProperty("offre");
    expect(u.periode).toEqual(PORTE.periode);
    expect(u.jauge).toEqual({ inclus: 400, recharges: 0, utilises: 312, reste: 88 });
    expect(u.jours).toEqual([
      { jour: "2026-11-23", credits: 5, services: { "c-notion": 5 }, agents: { clone: 5 } },
      { jour: "2026-11-24", credits: 7, services: { gmail: 4, conversation: 3 }, agents: { clone: 7 } },
    ]);
    expect(u.services).toEqual([
      { id: "c-notion", nom: "Notion", credits: 5, logo: "/logos/notion.svg" },
      // Les comptes directs : leur nom de la console, leur logo officiel.
      { id: "gmail", nom: "Gmail", credits: 4, logo: "/logos/gmail.svg" },
      { id: "conversation", nom: "Conversations", credits: 3 },
      // Un logo d'ailleurs n'arrive jamais au navigateur, l'ancienne adresse du fournisseur non plus (sous-lot 26.1).
      { id: "x", nom: "Piège", credits: 2 },
      { id: "c-hubspot", nom: "HubSpot", credits: 1 },
    ]);
    expect(u.agents).toEqual([{ id: "clone", nom: "Zephi", credits: 12 }]);
  });

  it("une période illisible, à l'envers, impossible ou trop longue : rien ; aujourd'hui ramené dans la période", () => {
    const avec = (p: Partial<typeof PORTE.periode>) => utilisationDe({ ...PORTE, periode: { ...PORTE.periode, ...p } });
    expect(utilisationDe(null)).toBeNull();
    expect(avec({ fin: "2026-10-01" })).toBeNull();
    expect(avec({ debut: "1er novembre" })).toBeNull();
    expect(avec({ debut: "2026-13-01" })).toBeNull();
    expect(avec({ fin: "2026-02-30" })).toBeNull();
    expect(avec({ fin: "2027-01-02" })).toBeNull();
    expect(avec({ fin: "2026-12-31" })!.periode.fin).toBe("2026-12-31");
    expect(avec({ aujourdhui: "2026-12-03" })!.periode.aujourdhui).toBe("2026-11-30");
  });

  it("un identifiant que tout objet hérite (« constructor », « __proto__ ») reste une application comme une autre", () => {
    const services = ["constructor", "toString", "__proto__", "hasOwnProperty"].map((id, i) => ({ id, nom: `App ${i}`, credits: 4 - i }));
    // Tel que la porte l'envoie, en JSON : « __proto__ » y est une clé comme une autre.
    const jours = JSON.parse('[{ "jour": "2026-11-02", "credits": 3, "services": { "constructor": 2, "__proto__": 1 } }]') as unknown;
    const u = utilisationDe({ ...PORTE, services, jours })!;
    expect(u.services.map((s) => [s.id, s.nom])).toEqual([
      ["constructor", "App 0"],
      ["toString", "App 1"],
      ["__proto__", "App 2"],
      ["hasOwnProperty", "App 3"],
    ]);
    const { lignes } = vueDe(u, "applications");
    expect(lignes.map((l) => l.parJour[1])).toEqual([2, 0, 1, 0]);
    expect(lignes.every((l) => /^#[0-9A-F]{6}$/.test(l.couleur))).toBe(true);
  });
});

describe("les logos des comptes directs (sous-lot 26.1)", () => {
  it("copiés dans public/logos, servis depuis notre domaine", () => {
    for (const chemin of Object.values(LOGOS)) {
      expect(chemin).toMatch(/^\/logos\/[a-z0-9_]+\.svg$/);
      expect(existsSync(new URL(`../public${chemin}`, import.meta.url))).toBe(true);
    }
  });
});

describe("les jours, les dates et les nombres", () => {
  it("les jours de la période, du premier au dernier", () => {
    const l = joursDe("2026-11-01", "2026-11-30");
    expect(l).toHaveLength(30);
    expect([l[0], l[29]]).toEqual(["2026-11-01", "2026-11-30"]);
    expect(joursDe("2026-02-01", "2026-02-28")).toHaveLength(28);
  });

  it("à la française, d'un seul tenant : « 1er déc. », « Lun. 23 nov. »", () => {
    expect(dateCourte("2026-12-01")).toBe("1er déc.");
    expect(dateCourte("2026-11-16")).toBe("16 nov.");
    expect(dateLongue("2026-11-23")).toBe("Lun. 23 nov.");
  });

  it("les milliers séparés par une espace fine, la même partout (le serveur et chaque navigateur)", () => {
    expect([nb(0), nb(312), nb(4500), nb(1234567), nb(2.6)]).toEqual(["0", "312", "4 500", "1 234 567", "3"]);
  });

  it("le temps rendu : trois minutes par crédit, en minutes sous une heure, accordé", () => {
    expect(minutesRendues(312)).toBe(936);
    expect(U.rendu(936)).toBe("Environ 16 h rendues");
    expect(U.rendu(60)).toBe("Environ 1 h rendue");
    expect(U.rendu(27)).toBe("Environ 27 min rendues");
    expect(U.rendu(1)).toBe("Environ 1 min rendue");
    expect([U.jauge("1", "400"), U.jauge("0", "400"), U.jauge("312", "400")]).toEqual(["1 crédit sur 400", "0 crédit sur 400", "312 crédits sur 400"]);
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
    expect(series.at(-1)).toMatchObject({ id: AUTRES, nom: U.autres, credits: 14 + 13 + 12 });
    expect(series[0].parJour[1]).toBe(20);
    expect(series.at(-1)!.parJour[1]).toBe(10);
    // Une application qui s'appellerait « autres » ne prend jamais la place de « Autres ».
    const avecAutres = vueDe({ ...u, services: u.services.map((x, i) => (i === 0 ? { ...x, id: "autres" } : x)) }, "applications").series;
    expect(new Set(avecAutres.map((x) => x.id)).size).toBe(avecAutres.length);
    // Sept applications tiennent toutes en couleur.
    expect(vueDe({ ...u, services: u.services.slice(0, 7) }, "applications").series.map((s) => s.id)).not.toContain(AUTRES);
  });

  it("les marques connues gardent leur couleur ; chaque agent porte sa part de chaque jour", () => {
    const u = utilisationDe({
      ...PORTE,
      jours: PORTE.jours.map((j) => (j.jour === "2026-11-24" ? { ...j, agents: { clone: 5, mimo: 2 } } : j)),
      agents: [...PORTE.agents, { id: "mimo", nom: "Mimo", credits: 2 }],
    })!;
    const { lignes } = vueDe(u, "applications");
    expect(lignes.find((l) => l.id === "gmail")!.couleur).toBe("#EA4335");
    expect(lignes.find((l) => l.id === "conversation")!.couleur).toBe("#14B8A6");
    const agents = vueDe(u, "agents");
    expect(agents.lignes.map((l) => [l.id, l.parJour.slice(22, 24)])).toEqual([
      ["clone", [5, 5]],
      ["mimo", [0, 2]],
    ]);
    expect(agents.sansPart.every((n) => n === 0)).toBe(true);
  });

  it("les crédits d'un jour sans application (les tâches d'avant le suivi) restent dans sa colonne, à part", () => {
    const u = utilisationDe({ ...PORTE, jours: [...PORTE.jours, { jour: "2026-11-05", credits: 9, services: { gmail: 4 }, agents: { clone: 9 } }] })!;
    const { sansPart, series } = vueDe(u, "applications");
    expect(sansPart[4]).toBe(5);
    expect(series.reduce((a, s) => a + s.parJour[4], 0)).toBe(4);
    expect(sansPart[23]).toBe(0);
  });
});

describe("l'écran", () => {
  const rendre = (props: Parameters<typeof EcranUtilisation>[0]) => renderToStaticMarkup(createElement(EcranUtilisation, props));
  const sous = (h: string) => /data-testid="sous-chiffre">([^<]*)</.exec(h.replaceAll("<!-- -->", ""))?.[1] ?? null;
  const LE_1ER = dateCourte("2026-12-01");

  it("le chiffre du mois, le temps rendu, le renouvellement, les jours et la liste", () => {
    const h = rendre({ u: utilisationDe(PORTE)! });
    expect(h).toContain(U.creditsDuMois);
    expect(h).toContain("312");
    expect(h).toContain(U.sur("400"));
    expect(sous(h)).toBe(`${U.rendu(936)}, renouvellement le ${LE_1ER}`);
    expect(h).toContain(U.jauge("312", "400"));
    // Les 27 premiers jours se survolent ; les trois à venir sont des pistes.
    expect(h.match(/aria-label="[^"]+, \d+ crédits?"/g) ?? []).toHaveLength(27);
    expect(h).toContain(`aria-label="${dateLongue("2026-11-24")}, ${U.credits("7")}"`);
    expect(h).not.toMatch(/composio/i);
  });

  it("le choix « Agents | Applications » est toujours là, sur « Agents » d'abord, même avec un seul agent", () => {
    const h = rendre({ u: utilisationDe(PORTE)! });
    expect(h).toContain(`role="tablist" aria-label="${U.repartition}"`);
    expect(h).toMatch(new RegExp(`<button[^>]*role="tab"[^>]*aria-selected="true"[^>]*>${U.agents}</button>`));
    expect(h).toMatch(new RegExp(`<button[^>]*role="tab"[^>]*aria-selected="false"[^>]*>${U.applications}</button>`));
    // La liste est celle des agents : le clone, dans un rond ; les applications attendent leur onglet.
    expect(h).toContain("Zephi");
    expect(h).not.toContain("Notion");
    expect(h).not.toContain("/logos/gmail.svg");
  });

  it("avec deux agents, les jours dessinés par agent", () => {
    const u = utilisationDe({ ...PORTE, agents: [...PORTE.agents, { id: "mimo", nom: "Mimo", credits: 4 }] })!;
    const h = rendre({ u });
    expect(h).toContain("Mimo");
    // Les jours ne sont pas vides : 7 crédits le 24.
    expect(h).toContain(`aria-label="${dateLongue("2026-11-24")}, ${U.credits("7")}"`);
    expect(h.match(/class="ut-pile/g) ?? []).toHaveLength(2);
  });

  it("une offre à milliers et un mois sans dépense : les nombres de la même façon partout, le renouvellement seul", () => {
    const u = utilisationDe({ ...PORTE, jauge: { inclus: 4500, recharges: 0, utilises: 0, reste: 4500 }, jours: [], services: [], agents: [] })!;
    const h = rendre({ u });
    expect(h).toContain(U.sur(nb(4500)));
    expect(sous(h)).toBe(`Renouvellement le ${LE_1ER}`);
  });

  it("l'essai : ses crédits et sa fin ; au-delà de l'offre : ce que l'usage a payé, sur sa ligne", () => {
    const u = utilisationDe(PORTE)!;
    const essai = rendre({ u, essai: true });
    expect(essai).toContain("Crédits de l’essai");
    expect(sous(essai)).toBe(`${U.rendu(936)}, fin de l’essai le ${LE_1ER}`);
    const usage = rendre({ u, auDela: { credits: 46, montant: 276, devise: "chf" } });
    expect(sous(usage)).toBe(`${U.rendu(936)}, renouvellement le ${LE_1ER}`);
    expect(usage).toContain(`data-testid="au-dela">${U.auDela("46", prix(276, "chf"))}</p>`);
    expect(essai).not.toContain("au-dela");
    expect(usage).toContain("Au-delà\u00A0: 46\u00A0crédits, ");
  });

  it("résilié : jusqu'où l'accès reste ouvert ; sans abonnement : « Crédits utilisés », sans renouvellement", () => {
    const u = utilisationDe(PORTE)!;
    expect(sous(rendre({ u, arret: "2026-11-30" }))).toBe(`${U.rendu(936)}, accès jusqu’au ${dateCourte("2026-11-30")}`);
    // Seule sur la ligne, la mention prend sa majuscule.
    const rien = utilisationDe({ ...PORTE, jauge: { inclus: 400, recharges: 0, utilises: 0, reste: 400 }, jours: [], services: [], agents: [] })!;
    expect(sous(rendre({ u: rien, arret: "2026-11-30" }))).toBe(`Accès jusqu’au ${dateCourte("2026-11-30")}`);
    const sans = rendre({ u, sansAbonnement: true, arret: "2026-11-30" });
    expect(sans).toContain("Crédits utilisés");
    expect(sans).not.toContain(U.creditsDuMois);
    // Pas de forfait : ni « sur 400 », ni jauge.
    expect(sans).not.toContain(U.sur("400"));
    expect(sans).not.toContain('role="img"');
    expect(sous(sans)).toBe(U.rendu(936));
    // Rien de dépensé, rien à dire : la ligne n'est pas là.
    const vide = utilisationDe({ ...PORTE, jauge: { inclus: 0, recharges: 0, utilises: 0, reste: 0 }, jours: [], services: [], agents: [] })!;
    expect(sous(rendre({ u: vide, sansAbonnement: true }))).toBeNull();
  });
});

describe("la vue des agents", () => {
  it("l'agent d'une ligne : le clone, un agent par son numéro, personne pour les agents supprimés", () => {
    expect(numeroAgent("clone")).toBe(1);
    expect(numeroAgent("agent-7")).toBe(7);
    expect(numeroAgent("agents-supprimes")).toBeNull();
    expect(numeroAgent("agent-0")).toBeNull();
    expect(numeroAgent("agent-7x")).toBeNull();
    expect(numeroAgent("constructor")).toBeNull();
  });

  it("dans l'écran : le visage, le rôle et la couleur de la fiche ; les agents supprimés en gris, sans visage", () => {
    const u = utilisationDe({
      ...PORTE,
      agents: [{ id: "clone", nom: "Zephi", credits: 8 }, { id: "agent-2", nom: "Mimo", credits: 4 }, { id: "agents-supprimes", nom: "Agents supprimés", credits: 2 }],
    })!;
    const agents: AgentVu[] = [
      { id: 1, premier: true, prenom: "Zephi", specialite: null, couleur: null, image: null, pause: false, archive: false, voix: null },
      { id: 2, premier: false, prenom: "Mimo", specialite: { libre: "Comptable" }, couleur: "#22c55e", image: { mascotte: "Mimo" }, pause: false, archive: false, voix: null },
    ];
    const h = renderToStaticMarkup(createElement(AgentsContexte.Provider, { value: { ...AGENTS_VIDE, agents } }, createElement(EcranUtilisation, { u })));
    expect(h).toContain(TC.votreClone);
    expect(h).toContain("Comptable");
    expect(h).toContain(`color-mix(in srgb, ${COULEUR_CLONE} 22%, var(--ut-sous))`);
    expect(h).toContain("color-mix(in srgb, #22c55e 22%, var(--ut-sous))");
    expect(h).toContain(`color-mix(in srgb, ${GRIS_AUTRES} 22%, var(--ut-sous))`);
    // Deux visages (le clone, Mimo) ; les agents supprimés gardent leur initiale.
    expect(h.match(/<img /g) ?? []).toHaveLength(2);
    // Les onglets : chacun mène au panneau, qui porte le nom de l'onglet choisi.
    const panneau = /role="tabpanel" aria-labelledby="([^"]+)"/.exec(h)?.[1];
    expect(h).toMatch(new RegExp(`id="${panneau}"[^>]*role="tab"[^>]*aria-selected="true"[^>]*tabindex="0"`));
    expect(h).toMatch(/aria-selected="false"[^>]*tabindex="-1"/);
  });

  it("la couleur de la fiche d'un agent passe avant la palette ; une application garde la sienne", () => {
    const u = utilisationDe({ ...PORTE, agents: [{ id: "clone", nom: "Zephi", credits: 8 }, { id: "agent-2", nom: "Mimo", credits: 4 }] })!;
    expect(vueDe(u, "agents", { clone: "#22c55e" }).lignes.map((l) => l.couleur)).toEqual(["#22c55e", "#8B5CF6"]);
    expect(vueDe(u, "applications", { gmail: "#000000" }).lignes.find((l) => l.id === "gmail")!.couleur).toBe("#EA4335");
  });
});
