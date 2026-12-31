import atlas from "./images/kumo-atlas.avif";
import secours from "./images/kumo-secours.webp";
import type { Pose } from "../moteur.js";
import { type Cote, type Propres, vers } from "../scenes";
import { type Fiche, NOUS } from "./fiche";

/** Ses bras pendent : il attend, il laisse lire. */
const BRAS = { G: ["long", -8], D: ["long", -8] } as const satisfies Pose;
const sens = (cote: Cote) => (cote === "droite" ? 1 : -1);
const attentif = (cote: Cote): Pose => ({ ...vers(cote), ...BRAS, sourire: 0.5, roulis: 0.02 * sens(cote) });
/** Les paumes vers le bas : il tient l'ensemble. */
const tient = (de = 0): Pose => ({ G: ["paumesbas", de], D: ["paumesbas", de] });

/** Le départ, d'une main : vers la carte si elle est à côté, levée si elle est dessous. */
const depart = (cote: Cote): Pose => ({ ...vers(cote), G: ["paumesbas", 3], D: cote === "droite" ? "presente" : ["ouvert", -4], torse: 0.03, roulis: 0.02, sourire: 0.6 });

// Un nuage qui dirige : il plane, tout part de ses paumes. La tête ne monte jamais.
const JEU: Propres = {
  scenes: {
    // Il se penche de tout le corps, une paume ouverte : montrez-moi.
    avatar: (cote) => ({
      jeu: [[0, { ...vers(cote), G: ["long", -8], D: ["paumes", 4], grand: 0.3, sourire: 0.5, roulis: 0.05 * sens(cote), tigeG: 0.1 }]],
      corps: [[0, "penche", sens(cote), 0.8], [1.7]],
      duree: 1.8,
      repos: attentif(cote),
    }),
    // Il lit avec la personne, de haut en bas, la paume ouverte, et lui rend la main.
    limites: (cote) => {
      const lit = (h: number): Pose => ({ ...vers(cote), D: ["paumes", 5], sourire: 0.3, ...(cote === "droite" ? { rx: 0.8, ry: h, tangage: 0.05 * h } : { ry: 0.7 + 0.4 * h }) });
      return {
        jeu: [[0, { ...lit(-0.45), G: BRAS.G }], [0.8, { ...lit(0), G: BRAS.G }], [1.45, { ...lit(0.45), G: BRAS.G }], [2.1, { ...NOUS, G: BRAS.G, D: ["paumes", 2, -3], sourire: 0.6, roulis: -0.03, cligne: 1 }]],
        corps: [[0.1, "penche", sens(cote), 0.55], [2.1]],
        duree: 2.8,
        repos: attentif(cote),
      };
    },
    // Les mains sous le menton, il écoute.
    portrait: (cote) => ({
      jeu: [[0, { ...NOUS, G: "sousmenton", D: "sousmenton", sourire: 0.55, roulis: 0.045 }], [1.5, { ...vers(cote), G: "sousmenton", D: "sousmenton", sourire: 0.55, roulis: 0.03, cligne: 1 }]],
      duree: 2.3,
      repos: attentif(cote),
    }),
    // Il lève les bras, pose le premier temps, appelle d'une main, et donne le départ de l'autre ; puis il tient l'ensemble, les paumes vers le bas.
    construction: (cote) => ({
      jeu: [
        [0, { ...NOUS, G: ["ouvert", -6], D: ["ouvert", -6], grand: 0.25, sourire: 0.5, tigeG: 0.1, tigeD: 0.1 }],
        [0.6, { ...vers(cote), ...tient(-4), torse: 0.03, roulis: 0.03, sourire: 0.45 }],
        [1.3, { G: ["ouvert", -4], D: ["paumesbas", 4], rx: -0.6, ry: 0, lacet: -0.08, torse: -0.03, roulis: -0.03, sourire: 0.5 }],
        [2, depart(cote)],
      ],
      duree: 2.85,
      repos: { ...vers(cote), ...tient(2), sourire: 0.45, roulis: 0.02 * sens(cote) },
    }),
    // Il a fini : il baisse les bras et souffle, tourné vers la carte.
    essai: (cote) => ({
      jeu: [[0, { ...NOUS, G: ["ouvert", -2], D: ["ouvert", -2], sourire: 0.5 }], [0.5, { ...vers(cote), G: ["long", -14, -6], D: ["long", -14, -6], ouvG: 0.8, ouvD: 0.8, tangage: 0.03, sourire: 0.45, tigeG: 0.08, tigeD: 0.08 }]],
      corps: [[0.5, "affaisse", 1, 0.25], [1.7]],
      duree: 1.9,
      repos: { ...attentif(cote), sourire: 0.4 },
    }),
  },
  gestes: {
    // Il se balance au lieu de hocher la tête.
    oui: () => ({ jeu: [[0, { ...NOUS, ...BRAS, e: "contente", roulis: 0.045, torse: 0.022, tangage: 0.03 }], [0.65, { ...NOUS, ...BRAS, roulis: -0.02, sourire: 0.75 }]], duree: 1.2 }),
    // Le départ de l'étape suivante, d'une main puis de l'autre ; l'arrivée a fini par la droite, il reprend par la gauche.
    etape: (cote, rang) =>
      rang % 2 === 0
        ? { jeu: [[0, { ...NOUS, G: ["ouvert", -4], D: ["paumesbas", 4], torse: -0.026, roulis: -0.03, sourire: 0.6, tigeG: 0.1 }]], duree: 1.2 }
        : { jeu: [[0, { ...depart(cote), cligne: 1 }]], duree: 1.2 },
    // Le final : il plane, les bras en ailes. L'écran part au bout de 1,5 s : il se tient jusque-là.
    trouve: (cote) => ({ jeu: [[0, { ...NOUS, G: ["T", -8], D: ["T", 0], e: "contente", torse: 0.035, roulis: 0.04, tigeG: 0.12, tigeD: 0.12 }]], duree: 2, repos: { ...vers(cote), ...BRAS, sourire: 0.7, roulis: 0.03 } }),
  },
};

export const KUMO: Fiche = {
  nom: "Kumo",
  taille: 0.805,
  axe: 927,
  pied: 2761,
  hauteur: 2685,
  yeux: 1849,
  touche: (u, y) => (y > 60 && y < 560 && u < 620 ? "tige" : Math.hypot(u - 260, (y - 912) * 1.4) < 150 ? "oeil" : y > 300 && y < 2790 && u < 850 ? "corps" : null),
  // Il se serre dans ses bras et se balance.
  depart: { ...NOUS, G: ["long", -8], D: ["long", -8], sourire: 0.6 },
  arrivee: {
    jeu: [
      [0, { ...NOUS, G: ["long", -8], D: ["long", -8], grand: 0.2, sourire: 0.8, tigeG: 0.1, tigeD: 0.1 }],
      [0.12, { G: "serre", D: "serre", e: "contente", roulis: 0.045, torse: 0.026, tangage: 0.03 }],
      [1.05, { G: "serre", D: "serre", e: "contente", roulis: -0.045, torse: -0.026, tangage: 0.03 }],
      [1.85, { ...NOUS, sourire: 0.75, roulis: 0.02 }],
    ],
    duree: 2.4,
  },
  repos: { sourire: 0.55, roulis: 0.02 },
  jeu: JEU,
  moteur: async () => (await import("./donnees/kumo.js")).Kumo,
  atlas: atlas.src,
  secours: secours.src,
};
