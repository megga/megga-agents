// Les familles des applications à clé (plan 29, S8) : un Worker par famille de FAMILLES (commun/applications.ts). Le code
// TypeScript la déduit de FAMILLES (le relais, vitest.config.ts) ; la CI la déduit des fichiers applications/<famille>.jsonc.
// Ce qui reste écrit à la main est gardé ici : chaque endroit porte chaque famille de FAMILLES, et aucune autre.

import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { FAMILLES, liaisonApplications, workerApplications, type ApplicationsRpc, type FamilleApplications } from "../commun/applications";
import paquet from "../package.json";

const familles = [...FAMILLES].sort();
const nomDe = (chemin: string) => chemin.split("/").at(-1)!.replace(/\.[^.]+$/, "");
/** Les familles nommées dans un texte, d'après un motif dont le premier groupe est la famille. */
const nommees = (texte: string, motif: RegExp) => [...new Set([...texte.matchAll(motif)].map((x) => x[1].toLowerCase()))].sort();
const brut = (dossier: Record<string, unknown>) => Object.fromEntries(Object.entries(dossier).map(([c, v]) => [c, String(v)]));

// @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
const CONFIGS = brut(import.meta.glob("../applications/*.jsonc", { eager: true, query: "?raw", import: "default" }));
// @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
const ENTREES = brut(import.meta.glob("../applications/familles/*.ts", { eager: true, query: "?raw", import: "default" }));
// @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
const RELAIS = Object.values(brut(import.meta.glob("../relais/wrangler.jsonc", { eager: true, query: "?raw", import: "default" })))[0];
// @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
const CI = brut(import.meta.glob(["../../.github/workflows/deployer-clone.yml", "../../.github/workflows/tests.yml"], { eager: true, query: "?raw", import: "default" }));
// @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
const OUTILS = brut(import.meta.glob(["../outils/licences-applications.mjs", "../outils/sorties-directes.mjs"], { eager: true, query: "?raw", import: "default" }));
// @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
const SORTIE = Object.values(brut(import.meta.glob("../test/applications-sortie.ts", { eager: true, query: "?raw", import: "default" })))[0];

const champ = (texte: string, nom: string) => texte.match(new RegExp(`"${nom}":\\s*"([^"]+)"`))?.[1];

describe("une famille d'applications à clé, partout où elle doit être", () => {
  it("un fichier de configuration par famille, à son nom de Worker et à son entrée", () => {
    expect(Object.keys(CONFIGS).map(nomDe).sort()).toEqual(familles);
    for (const [chemin, texte] of Object.entries(CONFIGS)) {
      const f = nomDe(chemin) as FamilleApplications;
      expect(champ(texte, "name"), chemin).toBe(workerApplications(f));
      expect(champ(texte, "main"), chemin).toBe(`familles/${f}.ts`);
    }
  });

  it("une entrée par famille, qui bâtit sa propre famille", () => {
    expect(Object.keys(ENTREES).map(nomDe).sort()).toEqual(familles);
    for (const [chemin, texte] of Object.entries(ENTREES)) expect(nommees(texte, /creerApplications\("([^"]+)"/g), chemin).toEqual([nomDe(chemin)]);
  });

  it("le relais : une liaison APPLICATIONS_<FAMILLE> par famille, vers son Worker, et aucune autre", () => {
    const services = [...RELAIS.matchAll(/\{\s*"binding":\s*"([^"]+)",\s*"service":\s*"([^"]+)",\s*"entrypoint":\s*"([^"]+)"\s*\}/g)].map((x) => x.slice(1));
    const attendues = FAMILLES.map((f) => [liaisonApplications(f), workerApplications(f), "Applications"]);
    expect(services.filter(([l]) => l.startsWith("APPLICATIONS_")).sort()).toEqual(attendues.sort());
    // Aucune liaison vers un Worker d'applications écrite autrement.
    expect(nommees(RELAIS, /megga-clone-applications-([a-z0-9]+)/g)).toEqual(familles);
    expect(RELAIS.match(/APPLICATIONS_/g)).toHaveLength(FAMILLES.length);
  });

  it("package.json : chaque famille construite dans .essai/ et servie par `npm run dev`, aucune autre", () => {
    const { scripts } = paquet as { scripts: Record<string, string> };
    for (const nom of ["construire-applications", "dev"]) expect(nommees(scripts[nom], /applications\/([a-z0-9]+)\.jsonc/g), nom).toEqual(familles);
    for (const f of FAMILLES) {
      expect(scripts["construire-applications"]).toContain(`-c applications/${f}.jsonc --outdir "$PWD/.essai/applications-${f}"`);
      expect(scripts.dev).toContain(`-c applications/${f}.jsonc`);
    }
  });

  it("la CI déploie et construit chaque fichier applications/<famille>.jsonc, sans en nommer aucun", () => {
    expect(Object.keys(CI).map(nomDe).sort()).toEqual(["deployer-clone", "tests"]);
    for (const [chemin, texte] of Object.entries(CI)) {
      expect(texte, chemin).toContain("for c in applications/*.jsonc; do");
      expect(nommees(texte, /applications\/([a-z0-9]+)\.jsonc/g), chemin).toEqual([]);
    }
  });

  it("les outils (licences, sorties directes) ont la même liste FAMILLES", () => {
    expect(Object.keys(OUTILS)).toHaveLength(2);
    for (const [chemin, texte] of Object.entries(OUTILS)) {
      const liste = texte.match(/const FAMILLES = \[([^\]]*)\];/)?.[1];
      expect(liste, chemin).toBeDefined();
      expect(nommees(liste!, /"([^"]+)"/g), chemin).toEqual(familles);
    }
  });

  it("chaque famille a son Worker d'essai de la sortie filtrée", () => {
    expect(nommees(SORTIE, /creerApplications\("([^"]+)"/g)).toEqual(familles);
  });

  it("les essais joignent le Worker de chaque famille en direct (vitest.config.ts)", async () => {
    const e = env as unknown as Record<string, ApplicationsRpc | undefined>;
    for (const f of FAMILLES) {
      const w = e[f === "a" ? "APPLICATIONS_ESSAI" : `APPLICATIONS_ESSAI_${f.toUpperCase()}`];
      expect(w, f).toBeDefined();
      expect(typeof (await w!.licences()), f).toBe("string");
    }
  });
});
