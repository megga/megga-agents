import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Boite, Entete, Image, Sequence } from "@/components/clone/premiers-pas/sequences";
import { MASCOTTES, type Mascotte } from "@/lib/clone-premiers-pas";

// La boucle de la grille (`animer`) devant un décodeur imité, avec les vrais en-têtes : la vague, les tours, ce que la personne
// interrompt, et la mémoire des gestes. Les fonctions qu'elle appelle sont essayées dans vignettes.test.ts.

type Ouverte = { nom: Mascotte; i: number };
/** Le temps d'une ouverture (ms), un décodeur qui refuse, les images de geste gardées ouvertes, les demandes, et la dernière image peinte. */
const monde = vi.hoisted(() => ({ delai: 20, refuse: false, gestes: new Set<unknown>(), demandes: [] as string[], peinte: null as unknown }));

vi.mock("@/components/clone/premiers-pas/sequences", () => ({
  saitLire: async () => true,
  charger: async (m: Mascotte) => entete(m),
  ouvrir: async (s: Sequence & { nom: Mascotte }, derniere: number, cadre: (i: number) => Boite | null, signal: AbortSignal) => {
    if (!cadre(0)) monde.demandes.push(s.nom);
    await new Promise((ok) => setTimeout(ok, monde.delai));
    signal.throwIfAborted();
    if (monde.refuse) throw new Error("décodeur");
    const images = new Map<number, Image>();
    for (let i = 0; i <= derniere; i++) {
      if (!cadre(i)) continue;
      const im = { nom: s.nom, i };
      images.set(i, im as unknown as Image);
      if (i >= s.geste.de) monde.gestes.add(im);
    }
    return images;
  },
  peindre: (_: unknown, im: unknown) => void (monde.peinte = im),
  rendre: (images: Iterable<unknown>) => {
    for (const im of images) monde.gestes.delete(im);
  },
  vider() {},
}));
function entete(nom: Mascotte): Entete & { nom: Mascotte } {
  const o = readFileSync(join(__dirname, `../src/components/clone/premiers-pas/grille/${nom.toLowerCase()}.seq`));
  return { ...(JSON.parse(o.subarray(4, 4 + o.readUInt32LE(0)).toString()) as Entete), nom };
}
const ENTETES = Object.fromEntries(MASCOTTES.map((m) => [m, entete(m)])) as unknown as Record<Mascotte, Entete>;

type Vie = import("@/components/clone/premiers-pas/vignettes").Vie;
const passer = (n: number) => vi.advanceTimersByTimeAsync(n);
/** Ce que chaque vignette a montré : l'instant (ms) et l'image du geste, 0 au repos. */
let vues: Record<Mascotte, { a: number; image: number }[]>;
let vie: Vie;
let page: { hidden: boolean };
let ecoute: Record<string, () => void>;

/** Celles qui ont fait leur geste depuis cet instant. */
const jouees = (depuis = 0) => MASCOTTES.filter((m) => vues[m].some((v) => v.a >= depuis && v.image));
const maintenant = () => performance.now();
/** Le plus grand saut d'une image à la suivante, en millièmes du geste entier. */
const saut = (m: Mascotte) => {
  const { chemin, tour } = ENTETES[m];
  const d = vues[m].filter((v) => v.image <= tour).map((v) => chemin[v.image]);
  return Math.max(0, ...d.slice(1).map((v, i) => Math.abs(v - d[i])));
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] });
  let graine = 11;
  vi.spyOn(Math, "random").mockImplementation(() => (graine = (graine * 16807) % 2147483647) / 2147483647);
  Object.assign(monde, { delai: 20, refuse: false, peinte: null });
  monde.gestes.clear();
  monde.demandes.length = 0;
  vues = Object.fromEntries(MASCOTTES.map((m) => [m, []])) as unknown as typeof vues;
  ecoute = {};
  page = { hidden: false };
  vi.stubGlobal("requestAnimationFrame", (f: (n: number) => void) => setTimeout(() => f(performance.now()), 16));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("window", { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), devicePixelRatio: 2 });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  Object.assign(page, { addEventListener: (n: string, f: () => void) => void (ecoute[n] = f), removeEventListener() {}, createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) });
  vi.stubGlobal("document", page);
  const noeuds = Object.fromEntries(
    MASCOTTES.map((m) => {
      const montrer = () => {
        const { nom, i } = monde.peinte as Ouverte;
        if (nom === m) vues[m].push({ a: maintenant(), image: Math.max(0, i - ENTETES[m].geste.de + 1) });
      };
      return [m, { width: 0, height: 0, clientWidth: 80, parentElement: { dataset: {} }, getContext: () => ({ clearRect() {}, drawImage: montrer }) }];
    }),
  );
  vi.resetModules();
  const { animer } = await import("@/components/clone/premiers-pas/vignettes");
  vie = animer({ querySelector: (q: string) => noeuds[/="(\w+)"/.exec(q)![1]] } as unknown as HTMLElement);
});
afterEach(() => {
  vie.fermer();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** L'ouverture passée : les huit ont fait leur vague, et aucune n'a encore son tour. */
const apresLaVague = async () => {
  await passer(4000);
  expect(jouees()).toEqual(MASCOTTES);
};

describe("la vie de la grille", () => {
  it("ouvre par une vague dans l'ordre de lecture, puis rend ses images", async () => {
    await apresLaVague();
    const departs = MASCOTTES.map((m) => vues[m].find((v) => v.image)!.a);
    expect([...departs].sort((a, b) => a - b)).toEqual(departs);
    for (const m of MASCOTTES) expect(Math.max(...vues[m].map((v) => v.image)), m).toBe(ENTETES[m].pic);
    expect(monde.gestes.size).toBe(0);
  });

  it("puis une seule à la fois, en entier, sans saut, et jamais plus d'un geste en mémoire", async () => {
    await apresLaVague();
    const debut = maintenant();
    let plus = 0;
    for (let k = 0; k < 600; k++) {
      await passer(100);
      plus = Math.max(plus, monde.gestes.size);
    }
    expect(jouees(debut)).toEqual(MASCOTTES);
    expect(plus).toBeLessThanOrEqual(Math.max(...MASCOTTES.map((m) => ENTETES[m].geste.n)));
    const tours = MASCOTTES.flatMap((m) => vues[m].filter((v) => v.a >= debut && v.image).map((v) => ({ m, a: v.a }))).sort((x, y) => x.a - y.a);
    // D'une mascotte à l'autre, la grille se tait au moins une seconde.
    for (const [i, x] of tours.entries()) if (i && x.m !== tours[i - 1].m) expect(x.a - tours[i - 1].a).toBeGreaterThan(1000);
    for (const m of MASCOTTES) expect(saut(m), m).toBeLessThan(200);
  });

  it("choisir pendant que la vague se prépare : ses gestes sont rendus, et le premier tour ne saute pas", async () => {
    while (monde.gestes.size === 0) await passer(5);
    monde.delai = 900;
    vie.choisir("Kumo");
    await passer(1500);
    expect([jouees(), monde.gestes.size]).toEqual([[], 0]);
    await passer(60_000);
    expect(jouees()).toEqual(MASCOTTES.filter((m) => m !== "Kumo"));
    for (const m of MASCOTTES) expect(saut(m), m).toBeLessThan(200);
  });

  it("choisir ou écrire pendant un geste : il revient sans saut, et la grille se tait", async () => {
    await apresLaVague();
    const debut = maintenant();
    while (!jouees(debut).length) await passer(16);
    await passer(200);
    vie.taire();
    await passer(1000);
    const calme = maintenant();
    expect(monde.gestes.size).toBe(0);
    await passer(3500);
    expect(jouees(calme)).toEqual([]);
    for (const m of MASCOTTES) expect(saut(m), m).toBeLessThan(200);
  });

  it("un décodeur qui refuse : un essai par silence, et les gestes reprennent quand il revient", async () => {
    await apresLaVague();
    monde.refuse = true;
    monde.demandes.length = 0;
    await passer(30_000);
    expect(monde.demandes.length).toBeGreaterThan(3);
    expect(monde.demandes.length).toBeLessThan(20);
    monde.refuse = false;
    const debut = maintenant();
    await passer(60_000);
    expect(jouees(debut)).toEqual(MASCOTTES);
  });

  it("l'onglet caché : tout est au repos et rendu ; au retour, la vie reprend", async () => {
    await apresLaVague();
    const debut = maintenant();
    while (!jouees(debut).length) await passer(16);
    page.hidden = true;
    ecoute.visibilitychange();
    expect(monde.gestes.size).toBe(0);
    for (const m of MASCOTTES) expect(vues[m].at(-1)!.image, m).toBe(0);
    const cachee = maintenant();
    await passer(20_000);
    expect(MASCOTTES.every((m) => vues[m].every((v) => v.a <= cachee))).toBe(true);
    page.hidden = false;
    ecoute.visibilitychange();
    await passer(20_000);
    expect(jouees(cachee + 1).length).toBeGreaterThan(1);
  });
});
