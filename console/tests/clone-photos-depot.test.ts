import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VuePhoto } from "@/lib/clone-photos";
import { quitterReact, remettreReact, rendre } from "./react-simule";

// Les photos du plateau, du fichier choisi à leur départ : ce qui se retente et quand, ce qui s'interrompt, ce que le navigateur
// garde, et le tri des fichiers joints. Le navigateur et la porte sont simulés, le temps aussi.

vi.mock("react", async (original) => (await import("./react-simule")).simuler(await original<typeof import("react")>()));
const dessin = vi.hoisted(() => ({ faits: 0 }));
vi.mock("@/lib/vignette-photo", () => ({ petiteImage: async () => (dessin.faits++, new Blob(["petite"])) }));

import { useDepotPhotos, useTri } from "@/app/clone/(logiciel)/depot-photos";

const id = (n: number) => `ph${"bcdfghjklmnpqrstvwxz"[n % 20]}${"b".repeat(23)}`;
const fichier = (nom: string, type = "image/jpeg") => new File(["x"], nom, { type });

const porte = { statuts: [] as number[], recus: [] as number[], n: 0 };
class FauxEnvoi {
  status = 0;
  responseText = "";
  upload = {};
  onload = () => {};
  onabort = () => {};
  open() {}
  setRequestHeader() {}
  abort() {
    this.onabort();
  }
  send() {
    porte.recus.push(Date.now());
    this.status = porte.statuts.shift() ?? 201;
    this.responseText = this.status === 201 ? JSON.stringify({ photo: { id: id(porte.n++), largeur: 1200, hauteur: 900 } satisfies VuePhoto }) : "{}";
    void Promise.resolve().then(() => this.onload());
  }
}

const adresses = { n: 0, rendues: [] as string[] };
beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  Object.assign(porte, { statuts: [], recus: [] });
  Object.assign(adresses, { n: 0, rendues: [] });
  dessin.faits = 0;
  vi.stubGlobal("XMLHttpRequest", FauxEnvoi);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
  const cible = new EventTarget();
  vi.stubGlobal("window", cible);
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${++adresses.n}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((a) => void adresses.rendues.push(a));
});
afterEach(() => {
  remettreReact();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Le crochet, relu après chaque geste. */
function plateau() {
  let vu!: ReturnType<typeof useDepotPhotos>;
  const lire = () => {
    rendre(() => ((vu = useDepotPhotos(1)), createElement("i")), {});
    return vu;
  };
  lire();
  return lire;
}
const passer = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("une photo que la porte ne prend pas", () => {
  it("porte occupée : elle reste en envoi, et repart une dernière fois une minute plus tard", async () => {
    const lire = plateau();
    porte.statuts = [429, 429, 429];
    lire().joindre([fichier("a.jpg")]);
    await passer(8000);
    expect(porte.recus).toEqual([0, 2000, 8000]);
    await passer(59_000);
    expect([lire().photos[0].panne, lire().enCours]).toEqual([false, true]);
    await passer(1000);
    expect(porte.recus).toEqual([0, 2000, 8000, 68_000]);
    expect(lire().photos[0].vue?.id).toMatch(/^ph/);
  });

  it("toujours occupée, elle le dit ; une panne d'une autre sorte le dit sans cette minute", async () => {
    for (const [statut, envois, fin] of [[429, 4, 68_000], [503, 3, 8000]] as const) {
      remettreReact();
      porte.recus = [];
      const debut = Date.now();
      const lire = plateau();
      porte.statuts = Array(9).fill(statut);
      lire().joindre([fichier("a.jpg")]);
      await passer(fin);
      expect(lire().photos[0].panne, String(statut)).toBe(true);
      await passer(120_000);
      expect(porte.recus.map((t) => t - debut), String(statut)).toHaveLength(envois);
    }
  });

  it("retirée pendant l'attente, elle laisse aussitôt la place à la suivante", async () => {
    const lire = plateau();
    porte.statuts = [429, 429, 429];
    lire().joindre([fichier("a.jpg"), fichier("b.jpg")]);
    await passer(10_000);
    expect(porte.recus).toHaveLength(3);
    lire().retirer(lire().photos[0].k);
    await passer(0);
    expect(porte.recus).toEqual([0, 2000, 8000, 10_000]);
    expect(lire().photos.map((p) => [p.nom, !!p.vue])).toEqual([["b.jpg", true]]);
  });
});

describe("ce que le navigateur garde des petites images", () => {
  it("le message parti, plus rien ; les photos perdues par la porte se redessinent et se déposent de nouveau", async () => {
    const lire = plateau();
    lire().joindre([fichier("a.jpg")]);
    await passer(0);
    const prises = lire().prendre();
    expect(prises).toHaveLength(1);
    expect(dessin.faits).toBe(1);
    lire().rendre(prises, true);
    await passer(0);
    expect(dessin.faits).toBe(2);
    expect(porte.recus).toHaveLength(2);
    expect(lire().photos[0].vue).not.toBeNull();
  });

  it("rendues telles quelles, elles ne se déposent pas deux fois", async () => {
    const lire = plateau();
    lire().joindre([fichier("a.jpg")]);
    await passer(0);
    lire().rendre(lire().prendre());
    await passer(0);
    expect([porte.recus.length, dessin.faits, lire().photos.length]).toEqual([1, 1, 1]);
  });

  it("l'écran quitté rend les adresses du plateau, jamais celle d'une photo déposée ; revenu, il les refait", async () => {
    const lire = plateau();
    porte.statuts = [201, 503, 503, 503];
    lire().joindre([fichier("a.jpg"), fichier("b.jpg")]);
    await passer(8000);
    const [deposee, enPanne] = lire().photos.map((p) => p.petite);
    quitterReact();
    expect(adresses.rendues).toEqual([enPanne]);
    lire();
    const apres = lire().photos.map((p) => p.petite);
    expect(apres[0]).toBe(deposee);
    expect(apres[1]).toMatch(/^blob:/);
    expect(apres[1]).not.toBe(enPanne);
  });
});

describe("le tri des fichiers joints", () => {
  /** `connecte` : ce que l'écran sait ; `lecture` : ce que la porte finira par répondre. */
  function tri(connecte: boolean | null) {
    const recus: [string[], boolean][] = [];
    const lectures: ((v: boolean | null) => void)[] = [];
    let vu!: ReturnType<typeof useTri>;
    const lire = () => {
      rendre(() => {
        vu = useTri(connecte, () => new Promise((f) => void lectures.push(f)), (l, photos) => void recus.push([l.map((f) => f.name), photos]));
        return createElement("i");
      }, {});
      return vu;
    };
    lire();
    return { lire, recus, lectures };
  }
  const a = fichier("a.jpg");
  const pdf = fichier("plan.pdf", "application/pdf");

  it("l'état connu, rien n'attend ; inconnu, un document seul non plus", () => {
    for (const [connecte, photos] of [[true, true], [false, false]] as const) {
      const t = tri(connecte);
      t.lire().joindre([a]);
      expect([t.recus, t.lectures.length, t.lire().attend]).toEqual([[[["a.jpg"], photos]], 0, false]);
      remettreReact();
    }
    const t = tri(null);
    t.lire().joindre([pdf]);
    expect([t.recus, t.lectures.length]).toEqual([[[["plan.pdf"], false]], 0]);
  });

  it("inconnu, une image attend la lecture, et ce qui est joint ensuite passe après elle, dans l'ordre", async () => {
    const t = tri(null);
    t.lire().joindre([a]);
    t.lire().joindre([pdf, fichier("b.jpg")]);
    expect([t.recus, t.lectures.length, t.lire().attend]).toEqual([[], 1, true]);
    t.lectures[0](true);
    await passer(0);
    expect([t.recus, t.lire().attend]).toEqual([[[["a.jpg", "plan.pdf", "b.jpg"], true]], false]);
  });

  it("la lecture échouée, ou sans réponse, laisse joindre des pièces", async () => {
    const t = tri(null);
    t.lire().joindre([a]);
    t.lectures[0](null);
    await passer(0);
    expect(t.recus).toEqual([[["a.jpg"], false]]);
    t.lire().joindre([a]);
    await passer(5000);
    expect([t.recus.length, t.recus[1][1], t.lire().attend]).toEqual([2, false, false]);
  });

  it("la conversation quittée ne reçoit rien ; revenue, elle relit puis trie", async () => {
    const t = tri(null);
    t.lire().joindre([a]);
    quitterReact();
    t.lectures[0](true);
    await passer(0);
    expect(t.recus).toEqual([]);
    t.lire();
    t.lectures[1](true);
    await passer(0);
    expect(t.recus).toEqual([[["a.jpg"], true]]);
  });
});
