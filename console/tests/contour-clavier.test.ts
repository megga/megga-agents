import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Le contour au clavier, à travers tout le code des écrans.
 *
 * Tailwind 4 rend `outline-2` en `outline-style: var(--tw-outline-style)` et `outline-width: 2px`. La propriété part de
 * `solid`, mais `outline-none` l'écrit à `none` pour l'élément entier, variantes comprises. Un élément qui porte à la fois
 * `outline-none` et `focus-visible:outline-2` n'a donc aucun contour visible au clavier : la largeur est posée, le style
 * reste `none`. Il lui faut `focus-visible:outline-solid`, ce que la constante `CONTOUR_BOUTON` des écrans d'entrée dit
 * déjà dans son commentaire.
 *
 * L'essai lit ligne à ligne, parce que le dépôt écrit un `className` par ligne. Il ne voit donc pas une composition par
 * variables (`${CHAMP} focus-visible:outline-2`, où le `outline-none` vient de la constante) : il garde la forme écrite à
 * la main, celle par laquelle les sept cas de l'onboarding sont arrivés. Une largeur de zéro
 * (`focus-visible:outline-0`) ne compte pas : elle ne demande aucun contour.
 */
const LARGEUR = /(?:focus-visible|group-focus-visible|peer-focus-visible|focus-within):outline-(?:\[|[1-9])/;

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((n) => {
    const c = join(dossier, n);
    return statSync(c).isDirectory() ? fichiers(c) : /\.tsx?$/.test(n) ? [c] : [];
  });
}

describe("le contour au clavier", () => {
  it("porte son style partout où le contour est retiré au repos", () => {
    for (const f of fichiers(join(__dirname, "../src"))) {
      const lignes = readFileSync(f, "utf8").split("\n");
      lignes.forEach((l, i) => {
        if (!l.includes("outline-none") || !LARGEUR.test(l)) return;
        expect(l, `${f}:${i + 1}`).toMatch(/outline-solid/);
      });
    }
  });
});
