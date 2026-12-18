import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADRESSE_A_BIENTOT, DUREE_SORTIE, oublierPrenom, partirVersABientot, prenomGarde, retenirPrenom } from "@/components/clone/a-bientot";

// « À bientôt » (toile, Pièces : Deconnexion) : le prénom passe par le stockage de l'onglet, jamais par l'adresse ; le logiciel
// s'efface 0,42 s avant la navigation, sauf mouvement réduit ou hors du logiciel.

function stockage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

let classes: Set<string>;
let replace: ReturnType<typeof vi.fn>;
let reduit = false;

beforeEach(() => {
  vi.useFakeTimers();
  classes = new Set();
  replace = vi.fn();
  reduit = false;
  vi.stubGlobal("sessionStorage", stockage());
  vi.stubGlobal("document", { documentElement: { classList: { contains: (c: string) => classes.has(c), add: (c: string) => void classes.add(c) } } });
  vi.stubGlobal("matchMedia", () => ({ matches: reduit }));
  vi.stubGlobal("window", { location: { replace } });
  retenirPrenom("");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("partir vers « À bientôt »", () => {
  it("garde le prénom dans l'onglet et navigue vers une adresse sans lui", async () => {
    await partirVersABientot("  Camille ");
    expect(prenomGarde()).toBe("Camille");
    expect(replace).toHaveBeenCalledWith(ADRESSE_A_BIENTOT);
    expect(String(replace.mock.calls[0][0])).not.toContain("Camille");
  });

  it("prend le prénom retenu par la coquille quand aucun n'est donné", async () => {
    retenirPrenom("Ondine");
    await partirVersABientot();
    expect(prenomGarde()).toBe("Ondine");
  });

  it("sans prénom, n'en garde aucun (l'écran ira à la connexion)", async () => {
    sessionStorage.setItem("clone-a-bientot", "Ancien");
    await partirVersABientot("   ");
    expect(prenomGarde()).toBeNull();
    expect(replace).toHaveBeenCalledWith(ADRESSE_A_BIENTOT);
  });

  it("dans le logiciel, l'efface 0,42 s avant de partir", async () => {
    classes.add("logiciel-actif");
    const p = partirVersABientot("Camille");
    await vi.advanceTimersByTimeAsync(DUREE_SORTIE - 1);
    expect(classes.has("logiciel-sortie")).toBe(true);
    expect(replace).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(replace).toHaveBeenCalledWith(ADRESSE_A_BIENTOT);
  });

  it("mouvement réduit, ou hors du logiciel : part tout de suite, sans effacement", async () => {
    classes.add("logiciel-actif");
    reduit = true;
    await partirVersABientot("Camille");
    expect(classes.has("logiciel-sortie")).toBe(false);
    expect(replace).toHaveBeenCalledTimes(1);
    classes.clear();
    reduit = false;
    await partirVersABientot("Camille");
    expect(classes.has("logiciel-sortie")).toBe(false);
    expect(replace).toHaveBeenCalledTimes(2);
  });

  it("« Se reconnecter » oublie le prénom ; un stockage refusé ne casse rien", async () => {
    await partirVersABientot("Camille");
    oublierPrenom();
    expect(prenomGarde()).toBeNull();
    const refuse = () => {
      throw new Error("refusé");
    };
    vi.stubGlobal("sessionStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    await partirVersABientot("Camille");
    expect(prenomGarde()).toBeNull();
    expect(() => oublierPrenom()).not.toThrow();
    expect(replace).toHaveBeenCalledTimes(2);
  });

  it("l'écran lit le prénom une fois : il quitte l'onglet et reste le temps de la page", async () => {
    vi.resetModules();
    const m = await import("@/components/clone/a-bientot");
    await m.partirVersABientot("Camille");
    expect(m.prenomDeLaPage()).toBe("Camille");
    expect(m.prenomGarde()).toBeNull();
    expect(m.prenomDeLaPage()).toBe("Camille");
  });
});
