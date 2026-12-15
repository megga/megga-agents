import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Deux liens entre fichiers que la fiche du clone suppose, et que rien d'autre ne garde.
 *
 * 1. Le repère. La fiche est placée en absolu (`.ag-zone`, `top: var(--by)`) et son origine verticale est mesurée une
 *    seule fois, au clic sur la pastille. Le bandeau « Hors ligne » paraît au gré du réseau et pousse ce qui suit : si
 *    la mesure et le placement ne partent pas du même élément, la pastille descend seule et se pose au milieu de la
 *    fiche. Le cadre `data-zone-ecran` porte les deux rôles, et la fiche doit vivre dedans.
 *
 * 2. Le nom. La fiche du clone n'écrit pas son nom là où la pastille de l'en-tête le porte déjà. Elle ne le sait pas par
 *    l'adresse (voir `pastille-conv.ts`) mais parce que l'en-tête se signale : si l'un des deux bouts manque, la fiche
 *    écrit un nom en double, ou aucun.
 *
 * Ce que cet essai ne prouve pas : les pixels, ni le rendu. Il lit du texte. C'est `e2e/clone-fiche-ancrage.spec.ts` qui
 * mesure et qui ouvre vraiment la fiche, mais il ne tourne qu'avec `CLONE_DIR`, donc à la main.
 */
const CADRE = "data-zone-ecran";
const lire = (c: string) => readFileSync(`src/components/clone/${c}`, "utf8");
const retrait = (l: string) => l.length - l.trimStart().length;

describe("la fiche du clone", () => {
  it("est posée dans le cadre où l'en-tête prend sa mesure", () => {
    const coquille = lire("coquille.tsx").split("\n");
    // La mesure de la pastille est dans pastille-conv.ts (departDePastille), que l'en-tête et le menu de la barre appellent.
    const entete = lire("fil.tsx") + lire("pastille-conv.ts");

    // Le cadre existe une seule fois et il est `relative` : sans cela la fiche s'ancrerait ailleurs.
    const iCadre = coquille.findIndex((l) => l.includes(CADRE));
    expect(coquille.filter((l) => l.includes(CADRE))).toHaveLength(1);
    expect(coquille[iCadre]).toContain("relative");

    // La fiche est dedans, pas seulement écrite plus bas : elle est plus en retrait que le cadre, et avant sa fermeture.
    const iFiche = coquille.findIndex((l) => l.includes("<FicheAgent"));
    expect(iFiche).toBeGreaterThan(iCadre);
    expect(retrait(coquille[iFiche])).toBeGreaterThan(retrait(coquille[iCadre]));
    const iFin = coquille.findIndex((l, n) => n > iCadre && retrait(l) === retrait(coquille[iCadre]) && l.trim() === "</div>");
    expect(iFin).toBeGreaterThan(iFiche);

    // Et l'en-tête mesure dans ce cadre, sans repli sur un autre élément.
    expect(entete).toContain(`closest("[${CADRE}]")`);
    expect(entete).not.toContain('closest("main")');
    expect(lire("fil.tsx")).toContain("departDePastille(e.currentTarget)");
  });

  it("sait par l'en-tête, et non par ce qu'on lui dit du dehors, si une pastille porte déjà son nom", () => {
    const coquille = lire("coquille.tsx");
    const fiche = lire("fiche-agent.tsx");

    // Les deux bouts du signal.
    expect(lire("fil.tsx")).toContain("useDirePastille()");
    expect(fiche).toContain("usePastilleConv()");
    // Et les deux fournisseurs POSÉS, pas seulement importés : sans eux la fiche lirait la valeur par défaut, donc zéro,
    // et écrirait son nom sous la pastille sans que rien ne tombe (TypeScript ne voit pas un import devenu inutile).
    expect(coquille).toContain("<CompterFournisseur ");
    expect(coquille).toContain("<NombreFournisseur ");

    // La fiche ne reçoit rien du dehors : la régression d'avant lui passait l'adresse par une propriété.
    expect(fiche).toMatch(/export function FicheAgent\(\)/);
    expect(fiche).not.toContain("usePathname");
  });
});
