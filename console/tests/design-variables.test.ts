import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cible, cibleTypee, estAlias, genererCss, genererMouvement, genererPropositions, jetons, nomCss, propose, resoudre, SUPPORTS_LINEAR } from "../../design/generer.mjs";

/**
 * Les variables du design système (design/tokens.json) et leur CSS généré (src/design/variables.css).
 *
 * Le CSS se refait par `node design/generer.mjs` : s'il diffère de ce que donne le générateur, quelqu'un l'a modifié à la
 * main ou a oublié de le refaire. Les autres essais tiennent les jetons eux-mêmes : alias résolus, deux modes par rôle,
 * aucune transparence, contrastes de la spec du design système (1.2).
 */
type Jeton = { $type: string; $value: unknown; $extensions?: Record<string, unknown> };
type Arbre = Record<string, unknown>;

const arbre = JSON.parse(readFileSync(new URL("../../design/tokens.json", import.meta.url), "utf8")) as Arbre;
const tous = jetons(arbre) as { chemin: string[]; jeton: Jeton }[];
const MODES = ["clair", "graphite"] as const;

const role = (chemin: string) => {
  const j = tous.find((t) => t.chemin.join("/") === `roles/${chemin}`);
  if (!j) throw new Error(`Rôle absent : ${chemin}`);
  return j.jeton;
};

// Le contraste des WCAG 2.1, entre deux couleurs #RRGGBB.
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
const couleur = (chemin: string, mode: (typeof MODES)[number]) => resoudre(arbre, role(chemin), mode) as string;

describe("design système : variables", () => {
  it("le CSS généré est à jour", () => {
    const ecrit = readFileSync(new URL("../src/design/variables.css", import.meta.url), "utf8");
    expect(ecrit, "variables.css diffère de design/tokens.json : lancer node design/generer.mjs").toBe(genererCss(arbre));
    const liste = readFileSync(new URL("../src/design/mouvement.json", import.meta.url), "utf8");
    expect(liste, "mouvement.json diffère de design/tokens.json : lancer node design/generer.mjs").toBe(genererMouvement(arbre));
    const props = readFileSync(new URL("../src/design/propositions.json", import.meta.url), "utf8");
    expect(props, "propositions.json diffère de design/tokens.json : lancer node design/generer.mjs").toBe(genererPropositions(arbre));
  });

  it("propositions.json donne, par variable CSS, exactement les modes où propose() le dit", () => {
    const liste = JSON.parse(genererPropositions(arbre)) as Record<string, string[]>;
    for (const j of tous) {
      if (j.chemin[0] === "styles" && j.jeton.$type === "typography") continue;
      const attendu = MODES.filter((m) => propose(j.jeton, m));
      expect(liste[nomCss(j)] ?? [], j.chemin.join("/")).toEqual(attendu);
    }
    // Ce que la page de référence affiche : le voile dans les deux modes, la sélection et le lien d'action en Graphite,
    // les 24 teintes d'agent dans les deux modes.
    expect(liste["--ds-voile"]).toEqual(["clair", "graphite"]);
    expect(liste["--ds-choisi"]).toEqual(["graphite"]);
    expect(liste["--ds-bouton-texte"]).toEqual(["graphite"]);
    expect(Object.keys(liste).filter((n) => /^--ds-agent-/.test(n) && liste[n].length === 2)).toHaveLength(24);
  });

  it("un alias hors des primitives, qui traverse une valeur ou d'un autre type est refusé par un message", () => {
    expect(() => cible(arbre, "{roles.fond.page}")).toThrow("Alias hors des primitives");
    expect(() => cible(arbre, "{primitives.gris.F1F1F1.$value}")).toThrow("Alias qui traverse une valeur");
    expect(() => cible(arbre, "{primitives.gris.F1F1F1.x.y}")).toThrow("Alias qui traverse une valeur");
    expect(() => cible(arbre, "{primitives.gris.inconnu}")).toThrow("Alias sans cible");
    expect(() => cible(arbre, "{primitives.gris}")).toThrow("Alias vers un groupe");
    expect(() => cibleTypee(arbre, "{primitives.gris.F1F1F1}", "dimension")).toThrow("Alias de type color là où dimension est attendu");
  });

  it("les trois niveaux de Figma, aux comptes du fichier et des ajouts proposés", () => {
    const compte = (niveau: string) => tous.filter((t) => t.chemin[0] === niveau).length;
    const proposes = (niveau: string, mode?: string) =>
      tous.filter((t) => t.chemin[0] === niveau && propose(t.jeton, mode)).length;
    // Figma : Primitives 94, Rôles 25, Composants 35 (etat.json). En plus, proposés : 48 teintes d'agent, le bleu #4D8DFF
    // et les deux voiles pleins en primitives, 24 rôles d'agent et le voile ; ajouté sans être proposé : texte/sur-degrade.
    // Déjà dans Figma mais proposé en Graphite seulement : fond/selection et texte/lien-action ; graphite/34363B aussi.
    // Le mouvement (design-systeme/mouvement.md, 7) : 25 durées et 8 courbes en primitives, 163 jetons en composants,
    // dont les 35 du profil logiciel, proposés.
    expect([compte("primitives"), compte("roles"), compte("composants")]).toEqual([94 + 51 + 33, 25 + 26, 35 + 163]);
    expect([proposes("primitives"), proposes("roles"), proposes("composants")]).toEqual([52, 25, 35]);
    expect([proposes("roles", "clair"), proposes("roles", "graphite")]).toEqual([25, 27]);
    expect(tous.filter((t) => t.jeton.$type === "typography")).toHaveLength(14);
    expect(tous.filter((t) => t.jeton.$type === "gradient")).toHaveLength(3);
  });

  it("le statut « proposé » se pose par mode, et le CSS ne le marque que là", () => {
    const css = genererCss(arbre);
    const bloc = (mode: string) => css.slice(css.indexOf(`[data-ds="${mode}"] {`)).split("\n}")[0];
    for (const nom of ["--ds-choisi", "--ds-bouton-texte"]) {
      expect(bloc("clair"), nom).toMatch(new RegExp(`${nom}: var\\([^)]+\\);\\n`));
      expect(bloc("graphite"), nom).toMatch(new RegExp(`${nom}: var\\([^)]+\\); /\\* proposé \\*/`));
    }
    expect(bloc("clair")).toMatch(/--ds-voile: var\([^)]+\); \/\* proposé \*\//);
    expect(bloc("clair")).toMatch(/--ds-sur-degrade: var\(--ds-p-encre-010714\);\n/);
    expect(propose(role("fond/selection"))).toBe(false);
    expect(propose(role("fond/selection"), "graphite")).toBe(true);
  });

  it("le mouvement : trois profils, le logiciel proposé jeton par jeton, les autres jamais", () => {
    const mouvement = tous.filter((t) => t.chemin[0] === "composants" && t.chemin[1] === "mouvement");
    const profil = (p: string) => mouvement.filter((t) => t.chemin[2] === p);
    expect(["commun", "onboarding", "site", "logiciel"].map((p) => profil(p).length)).toEqual([6, 28, 94, 35]);
    for (const { chemin, jeton } of profil("logiciel")) {
      expect(jeton.$extensions?.["com.megga.statut"], chemin.join("/")).toBe("proposé");
    }
    for (const { chemin, jeton } of mouvement.filter((t) => t.chemin[2] !== "logiciel")) {
      expect(propose(jeton), chemin.join("/")).toBe(false);
    }
    const css = genererCss(arbre);
    for (const { jeton } of profil("logiciel")) {
      const nom = `--ds-${tous.find((t) => t.jeton === jeton)!.chemin.slice(1).join("-")}`;
      expect(css, nom).toMatch(new RegExp(`\\n  ${nom}: [^;]+; /\\* proposé \\*/`));
    }
    // Le focus d'un point partout, décidé le 20.12.2026.
    expect(css).toMatch(/--ds-mouvement-commun-focus-epaisseur: 1px;\n/);
  });

  it("le ressort et la courbe douce sortent en linear(), le cubic-bezier en repli", () => {
    const css = genererCss(arbre);
    const repli = css.slice(0, css.indexOf(SUPPORTS_LINEAR));
    const supports = css.slice(css.indexOf(SUPPORTS_LINEAR)).split("\n}\n")[0];
    expect(repli).toMatch(/--ds-ease-ressort: cubic-bezier\(0\.19, 1, 0\.22, 1\);/);
    expect(repli).toMatch(/--ds-ease-douce: cubic-bezier\(0\.455, 0\.03, 0\.515, 0\.955\);/);
    expect(supports).toMatch(/\[data-ds\] \{\n {4}--ds-ease-ressort: linear\(0 0%,[^)]+,1 100%\);/);
    expect(supports).toMatch(/--ds-ease-douce: linear\(0 0%,[^)]+,1 100%\);/);
    expect(supports.match(/linear\(/g)).toHaveLength(3); // celui de la condition et les deux courbes
    // Une durée à courbe fixe reçoit sa courbe sœur ; une variable locale est notée, jamais déclarée.
    expect(css).toMatch(/--ds-mouvement-site-caret-courbe: steps\(1\);/);
    expect(css).toMatch(/--ds-mouvement-onboarding-egaliseur-barre-1: var\(--ds-duree-240\); \/\* pose --d \*\//);
    expect(css).not.toMatch(/^\s*--d:/m);
  });

  it("tout alias se résout", () => {
    const alias: string[] = [];
    const ramasser = (v: unknown) => {
      if (estAlias(v)) alias.push(v as string);
      else if (Array.isArray(v)) v.forEach(ramasser);
      else if (v && typeof v === "object") Object.values(v).forEach(ramasser);
    };
    for (const { jeton } of tous) {
      ramasser(jeton.$value);
      ramasser(jeton.$extensions?.["com.megga.modes"]);
    }
    expect(alias.length).toBeGreaterThan(100);
    for (const a of alias) expect(() => cible(arbre, a), a).not.toThrow();
    // Les rôles et les composants sont des alias, jamais une valeur recopiée. Dans le mouvement, les durées et les courbes
    // le sont aussi ; distances, échelles et seuils n'ont pas de primitive, et le décalage nul du flottement non plus.
    const brut = (t: { chemin: string[]; jeton: Jeton }) =>
      t.chemin[1] === "mouvement" &&
      (["dimension", "number"].includes(t.jeton.$type) || t.jeton.$value === "0ms");
    for (const t of tous.filter((t) => (t.chemin[0] === "roles" || t.chemin[0] === "composants") && !brut(t))) {
      expect(estAlias(t.jeton.$value), t.chemin.join("/")).toBe(true);
    }
  });

  it("chaque rôle a ses deux modes, et $value est le clair", () => {
    for (const { chemin, jeton } of tous.filter((t) => t.chemin[0] === "roles")) {
      const modes = jeton.$extensions?.["com.megga.modes"] as Record<string, string> | undefined;
      expect(Object.keys(modes ?? {}).sort(), chemin.join("/")).toEqual(["clair", "graphite"]);
      expect(jeton.$value, chemin.join("/")).toBe(modes?.clair);
    }
  });

  it("aucune couleur n'a de transparence", () => {
    const couleurs = tous.filter((t) => t.jeton.$type === "color");
    expect(couleurs.length).toBeGreaterThan(100);
    for (const { chemin, jeton } of couleurs) {
      for (const mode of MODES) expect(resoudre(arbre, jeton, mode), chemin.join("/")).toMatch(/^#[0-9A-F]{6}$/);
    }
    expect(genererCss(arbre)).not.toMatch(/rgba|hsla|transparent|#[0-9a-f]{8}\b/i);
  });

  it("les textes de la spec tiennent 4,5:1 dans chaque mode", () => {
    for (const mode of MODES) {
      const carte = couleur("fond/carte", mode);
      for (const texte of ["texte/encre", "texte/secondaire", "texte/erreur", "texte/lien-action"]) {
        expect(contraste(couleur(texte, mode), carte), `${texte} sur fond/carte, ${mode}`).toBeGreaterThanOrEqual(4.5);
      }
      const eteint = contraste(couleur("texte/eteint", mode), couleur("fond/eteint", mode));
      expect(eteint, `texte/eteint sur fond/eteint, ${mode}`).toBeGreaterThanOrEqual(4.5);
    }
    // Le bleu du texte en Graphite tient aussi sur le fond de la page.
    const fond = couleur("fond/page", "graphite");
    expect(contraste(couleur("texte/lien-action", "graphite"), fond)).toBeGreaterThanOrEqual(4.5);
  });

  it("en Graphite, le prénom et l'encre se lisent sur la bulle de chaque agent", () => {
    for (const teinte of ["bleu", "violet", "vert", "orange", "turquoise", "rose"]) {
      const bulle = couleur(`agent/${teinte}/bulle`, "graphite");
      expect(contraste(couleur(`agent/${teinte}/nom`, "graphite"), bulle), teinte).toBeGreaterThanOrEqual(4.5);
      expect(contraste(couleur("texte/encre", "graphite"), bulle), teinte).toBeGreaterThanOrEqual(4.5);
    }
  });
});
