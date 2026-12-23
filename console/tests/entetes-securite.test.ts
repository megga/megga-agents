import { describe, expect, it } from "vitest";
import config from "../next.config";

describe("les en-têtes de sécurité", () => {
  it("couvrent toute réponse, sans en-tête qui montre la technique", async () => {
    expect(config.poweredByHeader).toBe(false);
    const regles = await config.headers!();
    expect(regles).toHaveLength(3);
    expect(regles[0].source).toBe("/:chemin*");
    const h = Object.fromEntries(regles[0].headers.map((e) => [e.key.toLowerCase(), e.value]));
    // Aucune page dans le cadre d'un autre site : la connexion ne peut pas être piégée.
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["strict-transport-security"]).toMatch(/max-age=\d{8,}; includeSubDomains/);
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["permissions-policy"]).toContain("camera=()");
  });

  it("les logos des applications (sous-lot 26.1) : des images seules, sans script même ouverts à part, jamais dans un cadre", async () => {
    const regles = await config.headers!();
    expect(regles[1].source).toBe("/logos/:fichier");
    const h = Object.fromEntries(regles[1].headers.map((e) => [e.key.toLowerCase(), e.value]));
    expect(h["content-security-policy"]).toBe("default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; sandbox");
  });

  it("le retour d'une page d'accord (sous-lot 26.8) : jamais de référent, jamais en cache", async () => {
    const regles = await config.headers!();
    expect(regles[2].source).toBe("/clone/accord");
    const h = Object.fromEntries(regles[2].headers.map((e) => [e.key.toLowerCase(), e.value]));
    expect(h["referrer-policy"]).toBe("no-referrer");
    expect(h["cache-control"]).toBe("no-store");
  });
});

describe("le corps gardé devant le proxy", () => {
  it("Next en garde 64 Kio au plus, pas ses 10 Mo par défaut", () => {
    expect(config.experimental?.proxyClientMaxBodySize).toBe(65_536);
  });
});
