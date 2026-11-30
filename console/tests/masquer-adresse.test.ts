import { describe, expect, it } from "vitest";
import { masquerAdresse } from "@/lib/preuve";

// L'adresse masquée de la fenêtre « Confirmez votre identité » (la toile, `masque`) : la première lettre, des points, la
// dernière au-delà de deux lettres, puis le domaine.

describe("l'adresse masquée de la preuve", () => {
  it("la première et la dernière lettre, le domaine entier", () => {
    expect(masquerAdresse("camille.martin@exemple.ch")).toBe("c•••••n@exemple.ch");
    expect(masquerAdresse("parcours-plancher-17@exemple.fr")).toBe("p•••••7@exemple.fr");
  });

  it("deux lettres ou moins : la première seulement ; sans arobase ou sans nom, telle quelle", () => {
    expect(masquerAdresse("ab@exemple.ch")).toBe("a•••••@exemple.ch");
    expect(masquerAdresse("a@exemple.ch")).toBe("a•••••@exemple.ch");
    expect(masquerAdresse("@exemple.ch")).toBe("@exemple.ch");
    expect(masquerAdresse("sans-arobase")).toBe("sans-arobase");
  });
});
