import { describe, expect, it } from "vitest";
import { actifSi, suivant } from "@/components/admin/lien-en-route";

// Le retour du clic : quelle entrée une barre montre en route, d'après les signaux de ses liens (useLinkStatus).

describe("l'entrée en route d'une barre", () => {
  it("le lien qui part devient l'entrée en route ; à l'arrivée, elle se retire", () => {
    expect(suivant(null, "argent", true)).toBe("argent");
    expect(suivant("argent", "argent", false)).toBeNull();
  });

  it("deux clics rapprochés : le dernier l'emporte, quel que soit l'ordre des signaux", () => {
    // L'ancien lien finit après que le nouveau est parti : il ne retire pas celui-ci.
    expect(suivant(suivant("argent", "journal", true), "argent", false)).toBe("journal");
    // Ou avant : même résultat.
    expect(suivant(suivant("argent", "argent", false), "journal", true)).toBe("journal");
  });

  it("data-actif : présent ou absent, jamais « false »", () => {
    expect(actifSi(true)).toBe("");
    expect(actifSi(false)).toBeUndefined();
  });
});
