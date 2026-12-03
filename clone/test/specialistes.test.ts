// La parité de la définition du spécialiste avec le noyau Python (noyau/specialistes.py) : les mêmes cas donnent le même
// verdict et le même gabarit des deux côtés (tests/test_specialistes.py joue le même fichier).

import { describe, expect, it } from "vitest";
import { DefinitionInvalide, definition, gabarit, lireDefinition, specialiste } from "../commun/specialistes";
import cas from "../commun/specialistes.cas.json";

type Attendu = { nom: string; metier: string; categorie: string; garde_fous: string[]; familles_applications: string[]; gabarit_longueur: number; gabarit_empreinte: string };

/** L'empreinte d'un texte, comme le noyau la calcule : le SHA-256 de son UTF-8, en hexadécimal. */
async function empreinte(texte: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte));
  return [...new Uint8Array(h)].map((o) => o.toString(16).padStart(2, "0")).join("");
}

describe("la définition du spécialiste, comme le noyau la lit", () => {
  for (const c of cas.formes as { nom: string; valide: boolean; definition: unknown }[]) {
    it(c.nom, () => {
      if (c.valide) expect(lireDefinition(c.definition)).toEqual({ ...(c.definition as object), version: 1 });
      else expect(() => lireDefinition(c.definition)).toThrow(DefinitionInvalide);
    });
  }

  for (const c of cas.lectures as { nom: string; id: unknown; attendu: Attendu | null }[]) {
    it(c.nom, async () => {
      const d = definition();
      const s = specialiste(d, c.id);
      const g = gabarit(d, c.id);
      if (c.attendu === null) {
        expect([s, g]).toEqual([null, null]);
        return;
      }
      expect({
        nom: s?.nom,
        metier: s?.metier,
        categorie: s?.categorie,
        garde_fous: s?.garde_fous,
        familles_applications: s?.familles_applications,
        gabarit_longueur: [...(g ?? "")].length,
        gabarit_empreinte: await empreinte(g ?? ""),
      }).toEqual(c.attendu);
    });
  }

  it("l'export porte tout le catalogue, et les familles d'applications attendent le lien (sous-lot 26.3)", () => {
    const d = definition();
    expect(d.specialistes).toHaveLength(cas.nombre);
    expect(d.specialistes.every((s) => s.familles_applications.length === 0)).toBe(true);
  });
});
