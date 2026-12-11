import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Le rayon du bandeau d'avis, à travers tout le code des écrans.
 *
 * La toile (`app.css`, .avis) pose un seul bandeau : `border-radius:16px`, sur le fond `--c-souci`. Le thème du logiciel
 * échelonne ses rayons depuis `--radius: 0.75rem`, si bien que `rounded-2xl` vaut `12 × 1,8 = 21,6 px` et non 16. Les
 * deux bandeaux du logiciel, l'avis de l'argent et « Hors ligne », étaient écrits avec `rounded-2xl` : à l'œil, 5,6 px
 * de trop, invisibles en relecture, mesurables dans le navigateur. C'est le même écart que la carte de connexion avait
 * (21,6 au lieu de 16), corrigé en M14.
 *
 * La règle tient parce que `--c-souci` ne sert qu'au bandeau : partout où ce fond paraît, le rayon de la toile est 16.
 * Un futur bandeau écrit avec `rounded-2xl`, ou avec un `rounded-xl` qui vaut 16,8, tombe ici.
 */
const SOUCI = "bg-c-souci";
const RAYON = "rounded-[16px]";

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((n) => {
    const c = join(dossier, n);
    return statSync(c).isDirectory() ? fichiers(c) : /\.tsx?$/.test(n) ? [c] : [];
  });
}

describe("le bandeau d'avis", () => {
  it("porte le rayon de 16 px de la toile, jamais un rayon de l'échelle du thème", () => {
    const fautifs: string[] = [];
    let vus = 0;
    for (const f of fichiers("src")) {
      const lignes = readFileSync(f, "utf8").split("\n");
      lignes.forEach((ligne, i) => {
        if (!ligne.includes(SOUCI)) return;
        vus += 1;
        if (!ligne.includes(RAYON)) fautifs.push(`${f}:${i + 1}`);
      });
    }
    // Les deux bandeaux existent : sans cela l'essai passerait en ne regardant rien.
    expect(vus).toBeGreaterThanOrEqual(2);
    expect(fautifs).toEqual([]);
  });
});
