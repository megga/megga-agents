import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Le repère de la fiche : mesuré et posé dans le même cadre.
 *
 * La fiche d'un agent est placée en absolu (`.ag-zone`, `position:absolute; top: var(--by)`) et son origine verticale est
 * mesurée une seule fois, au clic sur la pastille de la conversation. Au-dessus d'elle, le bandeau « Hors ligne » paraît
 * et s'efface au gré du réseau, et pousse de sa hauteur tout ce qui suit. Si la mesure et le placement ne partent pas du
 * même élément, la pastille descend seule et se pose au milieu de la fiche.
 *
 * Le cadre `data-zone-ecran` de la coquille porte les deux rôles à la fois : il est `relative`, donc bloc conteneur de la
 * fiche, et c'est lui que l'en-tête interroge pour mesurer. Les deux fichiers sont donc liés, et cet essai garde ce lien.
 *
 * Ce qu'il ne prouve pas : les pixels. Il lit du texte, pas une mise en page. Le parcours `e2e/clone-fiche-ancrage.spec.ts`
 * fait la mesure, mais il ne tourne qu'avec `CLONE_DIR`, donc à la main. Celui-ci tourne à chaque fois.
 */
const CADRE = "data-zone-ecran";

describe("l'ancrage de la fiche", () => {
  it("pose la fiche et mesure l'en-tête dans le même cadre", () => {
    const coquille = readFileSync("src/components/clone/coquille.tsx", "utf8");
    const entete = readFileSync("src/components/clone/fil.tsx", "utf8");

    // Le cadre existe, une seule fois, et il est `relative` : sans cela la fiche s'ancrerait ailleurs.
    const lignes = coquille.split("\n").filter((l) => l.includes(CADRE));
    expect(lignes).toHaveLength(1);
    expect(lignes[0]).toContain("relative");
    // La fiche est dedans.
    expect(coquille.indexOf("<FicheAgent")).toBeGreaterThan(coquille.indexOf(CADRE));

    // Et l'en-tête mesure dans ce cadre, sans repli sur un autre élément.
    expect(entete).toContain(`closest("[${CADRE}]")`);
    expect(entete).not.toContain('closest("main")');
  });
});
