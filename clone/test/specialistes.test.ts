// La parité de la définition du spécialiste avec le noyau Python (noyau/specialistes.py) : les mêmes cas donnent le même
// verdict et le même gabarit des deux côtés (tests/test_specialistes.py joue le même fichier).

import { describe, expect, it } from "vitest";
import { applicationsDe, DefinitionInvalide, definition, gabarit, lireDefinition, specialiste, VERSION } from "../commun/specialistes";
import cas from "../commun/specialistes.cas.json";

type Attendu = { nom: string; metiers: string[]; categorie: string; garde_fous: string[]; familles_applications: string[]; gabarit_longueur: number; gabarit_empreinte: string };

/** L'empreinte d'un texte, comme le noyau la calcule : le SHA-256 de son UTF-8, en hexadécimal. */
async function empreinte(texte: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte));
  return [...new Uint8Array(h)].map((o) => o.toString(16).padStart(2, "0")).join("");
}

describe("la définition du spécialiste, comme le noyau la lit", () => {
  for (const c of cas.formes as { nom: string; valide: boolean; definition: unknown }[]) {
    it(c.nom, () => {
      if (c.valide) expect(lireDefinition(c.definition)).toEqual({ ...(c.definition as object), version: VERSION });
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
        metiers: s?.metiers,
        categorie: s?.categorie,
        garde_fous: s?.garde_fous,
        familles_applications: s?.familles_applications,
        gabarit_longueur: [...(g ?? "")].length,
        gabarit_empreinte: await empreinte(g ?? ""),
      }).toEqual(c.attendu);
    });
  }

  it("l'export porte tout le catalogue, chaque spécialiste avec des familles connues (sous-lot 26.3)", () => {
    const d = definition();
    expect(d.specialistes).toHaveLength(cas.nombre);
    expect(d.specialistes.every((s) => s.familles_applications.every((f) => Object.hasOwn(d.familles, f)))).toBe(true);
  });

  it("les applications d'un spécialiste : celles de ses familles, sans doublon", () => {
    const d = definition();
    const comptable = applicationsDe(d, "finance-bookkeeper-controller");
    expect(comptable).toEqual([...new Set(["comptabilite", "facturation_paiement", "tableurs_bases"].flatMap((f) => d.familles[f]))]);
    expect(comptable).toContain("stripe");
    expect(comptable).not.toContain("linear");
    expect(applicationsDe(d, "game-designer")).toEqual([]);
    expect(applicationsDe(d, "comptable")).toEqual([]);
    // Une application dans deux familles (atlassian) n'y est qu'une fois.
    const pm = applicationsDe(d, "project-management-studio-producer");
    expect(pm.filter((a) => a === "atlassian")).toHaveLength(1);
  });
});
