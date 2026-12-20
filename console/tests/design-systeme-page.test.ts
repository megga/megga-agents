import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FAMILLES, LISTE_K, MASC, OFFRES, OUTILS, PAYS, REGLES, SURES, T } from "../src/app/interne/design-systeme/textes";
import { DS } from "../src/app/interne/design-systeme/textes-page";
import { MV } from "../src/app/interne/design-systeme/textes-mouvement";
import { nomsConstruits } from "../src/app/interne/design-systeme/noms";
import LISTE from "../src/design/mouvement.json";

/**
 * La page interne du design système (src/app/interne/design-systeme) : ses règles de code, et ses textes repris de la
 * pré-production de l'onboarding quand celle-ci est sur la machine (dossier de notes, hors dépôt ; sautés en CI).
 */
const DOSSIER = new URL("../src/app/interne/design-systeme/", import.meta.url);
const fichiers = readdirSync(DOSSIER).filter((f) => /\.(tsx|ts|css)$/.test(f));
const lire = (f: string) => readFileSync(new URL(f, DOSSIER), "utf8");

describe("la page du design système", () => {
  it("n'a aucune liste déroulante du système", () => {
    for (const f of fichiers) expect(lire(f), f).not.toMatch(/<select|role="listbox"[^>]*multiple/);
  });

  it("n'écrit aucune couleur dans les composants : les couleurs sont des variables", () => {
    for (const f of fichiers.filter((x) => x.endsWith(".tsx"))) expect(lire(f), f).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(lire("ds.css")).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });

  it("chaque nom de variable que la page construit (couleurs, agents, espaces, rayons, icônes, barres) existe", () => {
    const css = readFileSync(new URL("../src/design/variables.css", import.meta.url), "utf8");
    const definis = new Set([...css.matchAll(/^\s*(--ds-[\w-]+):/gm)].map((m) => m[1]));
    const noms = nomsConstruits();
    expect(noms.length).toBeGreaterThan(80);
    for (const n of noms) expect(definis.has(n), n).toBe(true);
  });

  it("ne dessine d'ombre qu'en trait intérieur de 1 px", () => {
    const ombres = [...lire("ds.css").matchAll(/box-shadow:\s*([^;]+);/g)].map((m) => m[1].trim());
    for (const o of ombres) expect(o).toMatch(/^(none|inset 0 0 0 var\(--ds-l-trait\) var\(--ds-[\w-]+\))$/);
  });

  it("n'emploie que des variables définies", () => {
    const vars = readFileSync(new URL("../src/design/variables.css", import.meta.url), "utf8") + lire("ds.css");
    const definies = new Set([...vars.matchAll(/(--ds-[\w-]+)\s*:/g)].map((m) => m[1]));
    for (const f of fichiers) for (const m of lire(f).matchAll(/var\((--ds-[\w-]+)(?![\w$-])/g)) expect(definies.has(m[1]), `${f} : ${m[1]}`).toBe(true);
  });

  it("montre douze règles", () => expect(DS.regles).toHaveLength(12));

  it("montre chaque mécanique du mouvement une fois, avec les jetons du générateur ; seul le logiciel est proposé", () => {
    const liste = LISTE as Record<string, string[]>;
    const groupes = MV.profils.flatMap((p) => p.fiches.flatMap((f) => (f.g ? [f.g] : [])));
    expect(new Set(groupes).size).toBe(groupes.length);
    for (const g of groupes) expect(liste[g], g).toBeDefined();
    expect(Object.keys(liste).filter((g) => !groupes.includes(g))).toEqual([]);
    expect(MV.profils.map((p) => [p.id, !!p.propose])).toEqual([["mv-commun", false], ["mv-onboarding", false], ["mv-site", false], ["mv-logiciel", true]]);
  });
});

// Le fichier de la pré-production n'est pas dans le dépôt : MEGGA_PP_ONBOARDING donne son chemin sur la machine.
const PP = process.env.MEGGA_PP_ONBOARDING ?? "";

const AVEC_PP = PP !== "" && existsSync(PP);

describe.skipIf(!AVEC_PP)("les textes repris de la pré-production", () => {
  // Les constantes de la PP, évaluées telles qu'elles sont écrites dans son script.
  // Le corps se lit même quand la suite est sautée : sans la PP, il ne lit rien.
  const src = AVEC_PP ? readFileSync(PP, "utf8") : "";
  const debut = src.indexOf("const AF = ");
  const fin = src.indexOf("const LISTE_R");
  const pp = (AVEC_PP ? new Function(`${src.slice(debut, fin)}; return { T, OUTILS, FAMILLES, REGLES, SURES, MASC, OFFRES, PAYS, LISTE_K };`)() : {}) as Record<string, unknown>;

  it("égalent les constantes de la PP", () => {
    const ppT = pp.T as Record<string, unknown>;
    for (const [k, v] of Object.entries(T)) {
      if (typeof v === "function") expect((v as (s: string) => string)("Pro"), k).toBe((ppT[k] as (s: string) => string)("Pro"));
      else expect(v, k).toBe(ppT[k]);
    }
    expect(OUTILS).toEqual(pp.OUTILS);
    expect(FAMILLES).toEqual(pp.FAMILLES);
    expect(REGLES).toEqual(pp.REGLES);
    expect(SURES).toBe(pp.SURES);
    expect(MASC).toEqual(pp.MASC);
    expect(OFFRES).toEqual(pp.OFFRES);
    expect(PAYS).toEqual(pp.PAYS);
    expect(LISTE_K).toEqual(pp.LISTE_K);
  });
});
