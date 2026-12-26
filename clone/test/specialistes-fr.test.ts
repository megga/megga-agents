// Les noms français des spécialistes (commun/specialistes-fr.json) : la copie conforme de ceux de la console
// (console/src/lib/clone-specialistes.json), qui fait foi. Le Portrait en tire le prénom d'un agent créé à « Continuer ».

import { describe, expect, it } from "vitest";
import console_ from "../../console/src/lib/clone-specialistes.json";
import copie from "../commun/specialistes-fr.json";
import { definition } from "../commun/specialistes";

describe("les noms français du catalogue", () => {
  it("sont ceux de la console, pour chacun des spécialistes du catalogue", () => {
    const attendu = Object.fromEntries((console_ as { specialistes: { id: string; nom: string; phrase: string }[] }).specialistes.map((s) => [s.id, { nom: s.nom, phrase: s.phrase }]));
    expect(copie).toEqual(attendu);
    expect(Object.keys(copie).sort()).toEqual(definition().specialistes.map((s) => s.id).sort());
  });
});
