import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// L'onglet du logiciel du clone quand un agent répond ailleurs (src/lib/clone-onglet.ts), sur un document simulé : le
// favicon gris reprend ses couleurs et le titre compte les réponses ; tout revient au retour sur l'onglet.

type Lien = { href: string };

function documentSimule() {
  const liens: Lien[] = [{ href: "http://app/clone/icon-gris.svg" }, { href: "http://app/clone/icon-gris.ico" }];
  let retour: (() => void) | null = null;
  const doc = {
    visibilityState: "hidden" as "hidden" | "visible",
    title: "À valider, MEGGA",
    querySelectorAll: () => liens,
    addEventListener: (_: string, f: () => void) => {
      retour = f;
    },
    revenir() {
      doc.visibilityState = "visible";
      retour?.();
    },
  };
  return { doc, liens };
}

describe("l'onglet du clone, réponse reçue ailleurs", () => {
  let simule: ReturnType<typeof documentSimule>;
  beforeEach(() => {
    vi.resetModules();
    simule = documentSimule();
    vi.stubGlobal("document", simule.doc);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("compte les réponses et met le favicon en couleur, puis revient à la normale", async () => {
    const { signalerReponse } = await import("@/lib/clone-onglet");
    signalerReponse();
    signalerReponse();
    expect(simule.doc.title).toBe("(2) À valider, MEGGA");
    expect(simule.liens.map((l) => l.href)).toEqual(["/icon.svg", "/icon.svg"]);
    simule.doc.revenir();
    expect(simule.doc.title).toBe("À valider, MEGGA");
    expect(simule.liens.map((l) => l.href)).toEqual(["http://app/clone/icon-gris.svg", "http://app/clone/icon-gris.ico"]);
  });

  it("ne change rien quand l'onglet est sous les yeux", async () => {
    simule.doc.visibilityState = "visible";
    const { signalerReponse } = await import("@/lib/clone-onglet");
    signalerReponse();
    expect(simule.doc.title).toBe("À valider, MEGGA");
    expect(simule.liens[0].href).toBe("http://app/clone/icon-gris.svg");
  });
});
