import { describe, expect, it } from "vitest";
import { type Bras, type Esprit, type Etat, type Jeu, Nilo, type Pose } from "@/components/nilo/moteur.js";
import { cadrer, type Cote, detourne, gesteDe, type NomGeste, type NomScene, sceneDe, tenir } from "@/components/nilo/scenes";

// Les scènes de Nilo jouées par le vrai moteur, sans l'écran : elles tiennent dans le temps permis, finissent posées, et ne
// demandent à chaque bras que ce qui est dessiné pour lui.

const SCENES: NomScene[] = ["compte", "accords", "code", "securite", "secret", "metier", "outils", "clone", "avatar", "limites", "portrait", "construction", "essai"];
const GESTES: NomGeste[] = ["oui", "joie", "lit", "surpris", "donnez", "trouve", "desole"];
const COTES: Cote[] = ["droite", "dessous"];

const esprit = (hasard = 0.5): Esprit => {
  const e = Nilo.esprit({ eveil: false, hasard: () => hasard });
  passer(e, 1.5);
  return e;
};
function passer(e: Esprit, s: number): Etat {
  let p = e.avance(0);
  for (let a = 0; a < s; a += 1 / 60) p = e.avance(1 / 60);
  return p;
}
const poses = (jeu: Jeu) => jeu.flatMap(([, p]) => (p ? [p] : []));
const nom = (b?: Bras) => (typeof b === "string" || !b ? b : b[0]);

describe("les scènes de Nilo", () => {
  it.each(COTES)("tiennent en cinq secondes, le retour au calme compris (%s)", (cote) => {
    for (const n of SCENES) {
      const s = sceneDe(n, cote);
      // vivant.ts : 1,15 s pour se poser, 0,7 s de ralenti ; 0,3 s de plus si un clignement tombe à la fin.
      expect(s.duree + 2.15, n).toBeLessThanOrEqual(5);
      expect(s.jeu.every(([t], i) => t < s.duree && (i === 0 ? t === 0 : t > s.jeu[i - 1][0])), n).toBe(true);
      if (s.image !== undefined) expect(s.image, n).toBeLessThan(s.duree);
    }
  });

  it.each(COTES)("ne demandent à chaque bras que ses gestes à lui (%s)", (cote) => {
    const toutes: Pose[] = [detourne(cote), ...SCENES.flatMap((n) => [sceneDe(n, cote).repos, ...poses(sceneDe(n, cote).jeu)]), ...GESTES.flatMap((n) => poses(gesteDe(n, cote).jeu))];
    for (const p of toutes) {
      expect(["presente", "menton"]).not.toContain(nom(p.G));
      expect(nom(p.D)).not.toBe("coucou");
    }
  });

  it("devant le prix et les conditions, il n'approuve pas", () => {
    for (const cote of COTES) for (const n of ["essai", "accords"] as const) expect(poses(sceneDe(n, cote).jeu).some((p) => p.oui)).toBe(false);
  });

  it.each(COTES)("finissent posées : les yeux ouverts, sauf quand il se détourne (%s)", (cote) => {
    for (const n of SCENES)
      for (const hasard of [0.1, 0.5, 0.9]) {
        const e = esprit(hasard);
        const s = sceneDe(n, cote);
        if (s.duree) {
          e.jouer({ jeu: tenir(s.jeu), avant: 0 });
          passer(e, s.duree);
        }
        e.jouer({ jeu: tenir([[0, s.repos]]), avant: 0 });
        passer(e, 1.15);
        const avant = passer(e, 0.3);
        const apres = passer(e, 0.3);
        // Il ne reste que le souffle.
        expect(Math.abs(apres.lacet - avant.lacet), `${n} ${hasard}`).toBeLessThan(0.02);
        expect(Math.max(...apres.brasD.map((q, i) => Math.abs(q - avant.brasD[i]))), n).toBeLessThan(1.5);
        if (n === "secret") expect(apres.ouvG + apres.ouvD).toBeLessThan(0.05);
      }
  });

  it("l'image d'un écran, sans mouvement, a les yeux ouverts", () => {
    for (const cote of COTES)
      for (const n of SCENES.filter((x) => x !== "secret")) {
        const s = sceneDe(n, cote);
        const e = esprit();
        e.jouer({ jeu: tenir(s.image ? s.jeu : [[0, s.repos]]), avant: 0 });
        const p = passer(e, s.image ?? 1.5);
        expect(Math.min(p.ouvG, p.ouvD), `${n} ${cote}`).toBeGreaterThan(0.9);
      }
  });
});

describe("le cadre de Nilo", () => {
  it("est celui choisi à 1440 × 900 : 860 points de haut, coupé par le bas, au plus près de la carte", () => {
    const c = cadrer(1400, 860, false);
    expect(c.haut).toBeCloseTo(860, -0.5);
    expect(c.cx + 20).toBeCloseTo(440, -0.5);
    expect(c.bas + 20).toBeCloseTo(1071, -0.5);
  });
  it("ne passe jamais sous la carte et reste coupé par le bas, à toute taille", () => {
    for (const l of [960, 1024, 1280, 1366, 1440, 1536, 1920, 2560])
      for (const h of [600, 768, 900, 1080, 1440]) {
        const c = cadrer(l - 40, h - 40, false);
        expect(c.haut).toBeGreaterThan(250);
        expect(c.cx + 0.488 * c.haut).toBeLessThanOrEqual(l - 40 - 560 + 0.001);
        expect(c.bas).toBeGreaterThan(h - 40);
        // La tête et ses antennes tiennent dans le panneau.
        expect(c.bas - c.haut).toBeGreaterThan(0);
      }
  });
  it("tient dans la bande d'un téléphone : sous le titre, ou à côté", () => {
    for (const l of [320, 360, 390, 430, 600, 700, 768, 844, 959]) {
      const c = cadrer(l - 20, 270, true);
      expect(c.cote).toBe("dessous");
      expect(c.cx + 0.5 * c.haut).toBeLessThanOrEqual(l - 20);
      // Le titre : des lignes de 34,5 px à 62 px du haut, trois à 320 px, deux ensuite ; sur une seule, large de 594 px au plus.
      const sous = c.bas - c.haut >= 62 + 34.5 * (l < 360 ? 3 : 2) + 8;
      const aCote = c.cx - 0.3 * c.haut > 594 && c.bas - c.haut > 0;
      expect(sous || aCote).toBe(true);
    }
  });
});
