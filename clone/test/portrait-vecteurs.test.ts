// Le fichier des vecteurs du catalogue (commun/specialistes-vecteurs.json, lot O5b) suit le catalogue : exactement les mêmes
// spécialistes, la même VERSION, des vecteurs lisibles de la bonne taille, des témoins. Tant que le fichier n'est pas
// calculé, cet essai échoue et dit quoi lancer.

import { describe, expect, it } from "vitest";
import { definition, VERSION } from "../commun/specialistes";
import { decoderVecteur, FICHIER, vecteursCatalogue } from "../commun/specialistes-vecteurs";
import { VERSION_CATALOGUE } from "../src/titulaire/portrait/calcul";

const LANCER =
  "les vecteurs du catalogue sont à calculer : node --env-file=$HOME/.config/megga/cloudflare-ai.env clone/outils/vecteurs-catalogue.mjs (jeton Workers AI, voir l'en-tête du script)";

describe("les vecteurs du catalogue", () => {
  it("sont calculés pour la VERSION du catalogue", () => {
    expect(FICHIER.statut, LANCER).toBe("calcule");
    expect(FICHIER.catalogue, `catalogue ${FICHIER.catalogue} au lieu de ${VERSION} : ${LANCER}`).toBe(VERSION);
    expect(FICHIER.modele).toBe("@cf/baai/bge-m3");
  });

  it("la clé d'un Portrait garde la version 2 du catalogue pour la version 3 ; une version suivante se décide ici", () => {
    expect([VERSION, VERSION_CATALOGUE], "un nom, une description, une catégorie ou une famille a changé : VERSION_CATALOGUE suit VERSION (portrait/calcul.ts)").toEqual([3, 2]);
  });

  it("couvrent exactement les spécialistes du catalogue", () => {
    const attendus = definition().specialistes.map((s) => s.id).sort();
    expect(Object.keys(FICHIER.specialistes).sort(), LANCER).toEqual(attendus);
  });

  it("se décodent en vecteurs normés de la bonne taille, avec des témoins", () => {
    expect(FICHIER.temoins.length, LANCER).toBeGreaterThanOrEqual(3);
    const v = vecteursCatalogue();
    expect(v, LANCER).not.toBeNull();
    for (const x of v?.values() ?? []) {
      expect(x.length).toBe(FICHIER.dimensions);
      expect(Math.abs(Math.hypot(...x) - 1)).toBeLessThan(1e-3);
    }
    for (const t of FICHIER.temoins) expect(decoderVecteur(t.vecteur).length).toBe(FICHIER.dimensions);
  });
});
