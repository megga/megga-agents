import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type Boite, type Entete, saitLire } from "@/components/clone/premiers-pas/sequences";
import { auChemin, avancer, melanger, partir, paupieres, poitrine, revenir, VAGUE } from "@/components/clone/premiers-pas/vignettes";
import { MASCOTTES, type Mascotte } from "@/lib/clone-premiers-pas";

// La vie de la grille sans l'écran, avec les vraies séquences : la vague tient dans son temps, un geste arrêté n'importe quand
// revient au repos sans saut, et les fichiers restent dans le poids permis.

const DOSSIER = join(__dirname, "../src/components/clone/premiers-pas/grille");
const IMAGE = 1 / 60;
function lire(m: Mascotte): Entete & { flux: Uint8Array } {
  const o = readFileSync(join(DOSSIER, `${m.toLowerCase()}.seq`));
  const long = o.readUInt32LE(0);
  return { ...(JSON.parse(o.subarray(4, 4 + long).toString()) as Entete), flux: o.subarray(4 + long) };
}
const poids = (m: Mascotte) => statSync(join(DOSSIER, `${m.toLowerCase()}.seq`)).size + statSync(join(DOSSIER, `${m.toLowerCase()}-fixe.webp`)).size;
/** Un hasard qui se répète. */
const des = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;

describe.each(MASCOTTES)("la séquence de %s", (m) => {
  const s = lire(m);
  /** Le geste joué, arrêté à `arret` secondes ; ce qu'il montre à chaque image, et sa durée. */
  const jouer = (fin: number, allure: number, retour: number, arret = Infinity, vite?: number) => {
    const g = partir(fin, allure, retour);
    const images = [0];
    for (let t = 0; avancer(g, s, IMAGE); t += IMAGE) {
      if (t >= arret) {
        revenir(g, s, vite);
        arret = Infinity;
      }
      images.push(g.image);
      if (t > 8) throw new Error("sans fin");
    }
    return { images, duree: images.length * IMAGE };
  };

  it("pèse 100 Ko au plus, l'image fixe comprise, et se lit depuis sa première image", () => {
    expect(poids(m)).toBeLessThanOrEqual(100 * 1024);
    expect(s.tailles.reduce((a, b) => a + b, 0)).toBe(s.flux.length);
    expect(s.tailles.length).toBe(1 + s.souffle.n + s.clin.n + s.geste.n);
    expect([s.souffle.de, s.clin.de, s.geste.de]).toEqual([1, 1 + s.souffle.n, 1 + s.souffle.n + s.clin.n]);
    for (const [x, y, l, h] of [s.souffle, s.clin, s.geste].map((p): Boite => p.boite)) {
      expect([x, y, l, h].every((v) => v % 2 === 0)).toBe(true);
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
      expect(Math.max(x + l, y + h)).toBeLessThanOrEqual(s.cote);
    }
  });

  it("a un chemin du repos au bout, et un pont pour ce qui le dépasse", () => {
    expect(s.chemin.length).toBe(s.tour + 1);
    expect([s.chemin[0], s.chemin[s.tour]]).toEqual([0, 1000]);
    expect(s.chemin.every((d, i) => !i || d >= s.chemin[i - 1])).toBe(true);
    expect(s.pont.length).toBe(s.geste.n - s.tour);
    expect(s.pont.every((i) => i > 0 && i <= s.tour)).toBe(true);
    expect(s.pic).toBeLessThanOrEqual(s.tour);
  });

  it("joue son geste en moins de trois secondes et demie, et finit au repos", () => {
    const { images, duree } = jouer(s.geste.n, 1, s.retour);
    // Au bout, des mains qui battent sont déjà revenues sur le chemin.
    expect(Math.max(...images)).toBeGreaterThanOrEqual(s.geste.n - 1);
    expect(duree).toBeLessThan(3.5);
    // La dernière image vue touche au repos : le passage à l'image fixe ne se voit pas.
    expect(s.chemin[Math.round(images[images.length - 1])]).toBeLessThan(30);
  });

  it("revient sans saut d'où qu'on l'arrête, en moins d'une demi-seconde si on l'a choisie", () => {
    for (let arret = 0.05; arret < s.geste.n / 60 + s.retour; arret += 0.07) {
      const { images, duree } = jouer(s.geste.n, 1, s.retour, arret, 0.32);
      expect(duree - Math.min(arret, duree)).toBeLessThan(0.6);
      // Sur le chemin, d'une image à la suivante, jamais plus que 160 millièmes du trajet entier.
      const d = images.filter((i) => i <= s.tour).map((i) => s.chemin[Math.round(i)]);
      const bond = Math.max(...d.slice(1).map((v, i) => Math.abs(v - d[i])));
      expect(bond, `arrêt à ${arret.toFixed(2)} s`).toBeLessThan(160);
    }
  });
});

describe("la grille", () => {
  it("pèse moins de 1 Mo en tout", () => {
    expect(MASCOTTES.reduce((a, m) => a + poids(m), 0)).toBeLessThan(1024 * 1024);
  });

  it("laisse passer la vague en moins de deux secondes et demie, dans l'ordre de lecture, à écarts inégaux", () => {
    const { departs, allure, retour } = VAGUE;
    expect(departs.length).toBe(MASCOTTES.length);
    const ecarts = departs.slice(1).map((d, i) => Math.round((d - departs[i]) * 1000));
    expect(ecarts.every((e) => e > 80)).toBe(true);
    expect(ecarts.every((e, i) => !i || e !== ecarts[i - 1])).toBe(true);
    for (const [i, m] of MASCOTTES.entries()) {
      const s = lire(m);
      const g = partir(s.pic, allure, retour);
      let t = departs[i];
      while (avancer(g, s, IMAGE)) t += IMAGE;
      expect(t, m).toBeLessThan(2.5);
    }
  });

  it("donne à chacune son tour, dans un ordre mélangé, jamais deux fois de suite la même", () => {
    const hasard = des(11);
    let derniere: Mascotte | null = null;
    const ordres = new Set<string>();
    for (let k = 0; k < 200; k++) {
      const l = melanger(MASCOTTES, derniere, hasard);
      expect([...l].sort()).toEqual([...MASCOTTES].sort());
      expect(l[0]).not.toBe(derniere);
      derniere = l[l.length - 1];
      ordres.add(l.join());
    }
    expect(ordres.size).toBeGreaterThan(190);
    expect(melanger(["Nilo"], "Nilo", hasard)).toEqual(["Nilo"]);
  });

  it("respire et cligne en partant du repos, et y revient", () => {
    expect([poitrine(0), poitrine(1)]).toEqual([0, 0]);
    expect(poitrine(0.42)).toBeCloseTo(1);
    expect([paupieres(0, 4), paupieres(0.09, 4), paupieres(1, 4)]).toEqual([0, 4, 0]);
    expect([auChemin([0, 400, 1000], 0), auChemin([0, 400, 1000], 700), auChemin([0, 400, 1000], 2000)]).toEqual([0, 1.5, 2]);
  });

  it("garde les images fixes là où le navigateur ne lit pas les séquences", async () => {
    expect(await saitLire()).toBe(false);
  });
});
