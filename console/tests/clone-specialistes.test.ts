import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CATEGORIES, chercherSpecialistes, lignesSpecialite, nomSpecialiste, plat, SPECIALISTES, specialisteExact } from "@/lib/clone-specialistes";

// Le catalogue des spécialistes en français (la fenêtre « Nouvel agent ») : les mêmes 283 que la porte, et la recherche de
// la toile. Le catalogue de la porte est lu, jamais modifié.

const porte = JSON.parse(readFileSync(new URL("../../clone/commun/specialistes.json", import.meta.url), "utf8")) as { specialistes: { id: string; categorie: string }[] };

describe("la table du catalogue", () => {
  it("a exactement les 283 identifiants de la porte, une fois chacun", () => {
    const ici = SPECIALISTES.map((s) => s.id);
    expect(ici).toHaveLength(283);
    expect(new Set(ici).size).toBe(283);
    expect([...ici].sort()).toEqual(porte.specialistes.map((s) => s.id).sort());
  });

  it("garde la catégorie de la porte, et chaque catégorie a son nom et sa couleur", () => {
    const cat = new Map(porte.specialistes.map((s) => [s.id, s.categorie]));
    for (const s of SPECIALISTES) {
      expect(s.categorie, s.id).toBe(cat.get(s.id));
      expect(CATEGORIES[s.categorie]?.nom, s.id).toBeTruthy();
      expect(CATEGORIES[s.categorie]?.couleur, s.id).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });

  it("donne à chacun un nom, une phrase et une icône, sans doublon de nom ni d'icône", () => {
    for (const s of SPECIALISTES) {
      expect(s.nom.trim(), s.id).toBe(s.nom);
      expect(s.phrase.length, s.id).toBeGreaterThan(0);
      expect(s.icone, s.id).toMatch(/^[a-z0-9-]+$/);
    }
    expect(new Set(SPECIALISTES.map((s) => s.nom)).size).toBe(283);
    expect(new Set(SPECIALISTES.map((s) => s.icone)).size).toBe(283);
  });

  it("a une icône 3D pour chaque spécialiste", () => {
    const carte = readFileSync(new URL("../src/components/clone/icones-specialistes.ts", import.meta.url), "utf8");
    for (const s of SPECIALISTES) expect(carte, s.icone).toContain(`"${s.icone}": `);
  });
});

describe("la recherche de la toile", () => {
  it("propose les six de la toile quand rien n'est tapé", () => {
    expect(chercherSpecialistes("").map((s) => s.nom)).toEqual(["Comptable", "Juriste", "Agent immobilier", "Traducteur", "Coach personnel", "Fiscaliste"]);
  });

  it("trouve sans accents ni majuscules, au début des mots, six au plus", () => {
    expect(plat("Éléonore’s")).toBe("eleonore's");
    const r = chercherSpecialistes("COMPTA");
    expect(r[0].nom).toBe("Comptable");
    expect(r.length).toBeLessThanOrEqual(6);
    // « able » n'ouvre aucun mot de « Comptable ».
    expect(chercherSpecialistes("able").some((s) => s.nom === "Comptable")).toBe(false);
    expect(chercherSpecialistes("x").length).toBeLessThanOrEqual(6);
  });

  it("ajoute vos mots en dernier (« Autre »), sauf s'ils sont déjà un nom proposé", () => {
    const l = lignesSpecialite("Fleuriste de mariage");
    expect(l.at(-1)).toEqual({ libre: true, texte: "Fleuriste de mariage" });
    expect(lignesSpecialite("comptable").some((x) => x.libre)).toBe(false);
    expect(lignesSpecialite("   ").some((x) => x.libre)).toBe(false);
  });

  it("reconnaît un nom tapé en entier sans être choisi", () => {
    expect(specialisteExact("  COMPTABLE ")?.nom).toBe("Comptable");
    expect(specialisteExact("Comptab")).toBeUndefined();
    expect(specialisteExact("")).toBeUndefined();
  });

  it("donne le nom français d'un identifiant", () => {
    const s = SPECIALISTES[0];
    expect(nomSpecialiste(s.id)).toBe(s.nom);
    expect(nomSpecialiste("inconnu")).toBeUndefined();
  });
});
