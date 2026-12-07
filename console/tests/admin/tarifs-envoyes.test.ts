import { describe, expect, it } from "vitest";
import { lignesDesTarifs, modelesEnvoyes } from "@/app/admin/(espace)/argent/tarifs/edition";
import type { Tarifs } from "@/lib/admin/atelier";
import type { Poste } from "@/lib/admin/entreprises";

// Argent › Tarifs, une ligne par poste : ce qu'Enregistrer envoie à l'atelier, qui remplace la grille entière. Le principal
// et le secours raisonnent tous deux, à des prix différents : aucun ne doit prendre le prix de l'autre.

const T = {
  devise: "USD",
  modeles: { principal: { entree: 3, sortie: 15 }, secours: { entree: 0.5, sortie: 2 }, petit: { entree: 0.8, sortie: 4 } },
  voix_par_1000_caracteres: null,
  par_vocal_entendu: null,
} as unknown as Tarifs;
const POSTES: Record<string, Poste> = { principal: "raisonnement", secours: "raisonnement", petit: "rapide", nouveau: "raisonnement" };

describe("les tarifs envoyés par Enregistrer", () => {
  it("sans ligne changée, chaque modèle garde exactement son tarif, même un proposé reste sans tarif", () => {
    const lignes = lignesDesTarifs(T, POSTES);
    expect(lignes.map((l) => [l.poste, l.entree])).toEqual([["raisonnement", "3"], ["rapide", "0.8"]]);
    expect(modelesEnvoyes(T, lignes, ["nouveau"], POSTES)).toEqual(T.modeles);
  });

  it("une ligne changée donne ses valeurs au modèle montré et aux modèles sans tarif de son poste, jamais au secours tarifé", () => {
    const lignes = lignesDesTarifs(T, POSTES).map((l) => (l.poste === "raisonnement" ? { ...l, entree: "4" } : l));
    const r = modelesEnvoyes(T, lignes, ["nouveau"], POSTES);
    expect(r.principal).toMatchObject({ entree: 4, sortie: 15 });
    expect(r.nouveau).toMatchObject({ entree: 4, sortie: 15 });
    expect(r.secours).toEqual(T.modeles.secours);
    expect(r.petit).toEqual(T.modeles.petit);
  });

  it("un poste mal rangé (configurations illisibles, tout en Rapide) : une ligne inchangée n'écrase rien", () => {
    const tout: Record<string, Poste> = {};
    expect(modelesEnvoyes(T, lignesDesTarifs(T, tout), [], tout)).toEqual(T.modeles);
  });
});
