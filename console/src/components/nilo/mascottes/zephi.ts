import atlas from "./images/zephi-atlas.avif";
import secours from "./images/zephi-secours.webp";
import type { Pose } from "../moteur.js";
import { type Cote, type Propres, vers } from "../scenes";
import { type Fiche, NOUS } from "./fiche";

const sens = (cote: Cote) => (cote === "droite" ? 1 : -1);
/** Ses bras pendent. */
const BRAS = { G: ["long", -5], D: ["long", -5] } as const satisfies Pose;
const attentif = (cote: Cote): Pose => ({ ...vers(cote), ...BRAS, sourire: 0.45, roulis: 0.02 * sens(cote), tigeG: -0.08, tigeD: -0.08 });
/** Il se laisse porter, les bras ballants. */
const flotte = (k = 0): Pose => ({ G: ["ballants", -3 * k, 4 * k], D: ["ballants", 3 * k, -4 * k], onde: 1.3 });
/** Les mains à plat sur les côtés : il mène l'ouvrage, sa queue bat la mesure. */
const MENE = { G: "hanches", D: "hanches" } as const satisfies Pose;

// Doux et tranquille : il flotte, chaque geste part du corps et finit au bout de la queue. Elle part vers la gauche de l'écran
// au-dessous de zéro (`queue`) ; sa pointe se referme au-dessus (`enroule`). Ses tiges sont ses sourcils, levés au-dessous de
// zéro. Il salue et fait signe d'approcher du bras droit de l'écran, il présente et réfléchit du gauche.
const JEU: Propres = {
  scenes: {
    // Les deux scènes communes qui lèvent un bras demandent l'autre : revues par « Précédent », il les joue du sien.
    compte: (cote) => ({
      jeu: [[0, { ...NOUS, G: BRAS.G, D: "coucou", va: 1, roulis: 0.04, lacet: 0.025, sourire: 0.8, enroule: 0.2 }], [1.6, { ...vers(cote), ...BRAS, sourire: 0.65 }]],
      duree: 1.95,
      repos: { ...attentif(cote), sourire: 0.6 },
      image: 1.2,
    }),
    outils: (cote) => ({
      jeu: [[0, { ...vers(cote), G: BRAS.G, D: ["paumes", 4], sourire: 0.45 }], [1.3, { ...NOUS, G: BRAS.G, D: ["paumes", 4], sourire: 0.55, cligne: 1, enroule: 0.2 }]],
      duree: 2.3,
      repos: attentif(cote),
      image: 1.1,
    }),
    // Il regarde l'image, puis sa queue, qui s'enroule, puis l'image encore : ressemblant ?
    avatar: (cote) => ({
      jeu: [
        [0, { ...vers(cote), ...BRAS, grand: 0.15, roulis: 0.04 * sens(cote), sourire: 0.35, tigeG: -0.18, tigeD: -0.18, onde: 1.4 }],
        [0.65, { ...BRAS, rx: -0.5, ry: 1, lacet: -0.09, tangage: 0.07, roulis: -0.03, sourire: 0.45, queue: -0.2, enroule: 0.85 }],
        [1.75, { ...vers(cote), ...BRAS, sourire: 0.65, roulis: 0.03 * sens(cote), enroule: 0.1, cligne: 1 }],
      ],
      duree: 2.45,
      repos: attentif(cote),
    }),
    // Il descend avec les lignes, les bras ballants, puis remonte vers la personne.
    limites: (cote) => {
      const lit = (h: number): Pose => ({ ...vers(cote), ...flotte(h), fronce: 0.25, sourire: 0.2, ...(cote === "droite" ? { rx: 0.8, ry: h, tangage: 0.05 * h } : { ry: 0.7 + 0.4 * h }) });
      return {
        jeu: [[0, lit(-0.45)], [0.8, lit(0)], [1.45, lit(0.45)], [2.05, { ...NOUS, ...BRAS, sourire: 0.6, roulis: -0.025, tigeG: -0.12, tigeD: -0.12, enroule: 0.2, cligne: 1 }]],
        corps: [[0.3, "affaisse", 1, 0.3], [1.95]],
        duree: 2.85,
        repos: attentif(cote),
      };
    },
    // Les mains derrière la tête, tranquille : il a tout son temps.
    portrait: (cote) => ({
      jeu: [
        [0, { ...NOUS, G: "nuque", D: "nuque", tangage: -0.03, roulis: 0.025, sourire: 0.45, tigeG: -0.12, tigeD: -0.12, enroule: 0.2 }],
        [1.4, { ...vers(cote), G: "nuque", D: "nuque", sourire: 0.55, cligne: 1 }],
      ],
      duree: 2.2,
      repos: attentif(cote),
    }),
    // Les mains à plat sur les côtés : sa queue bat la mesure, d'un côté puis de l'autre, et l'ouvrage démarre.
    construction: (cote) => ({
      jeu: [
        [0, { ...NOUS, ...MENE, sourire: 0.5, tigeG: -0.16, tigeD: -0.16, queue: -0.4, enroule: 0.5, roulis: -0.025 }],
        [0.8, { ...vers(cote), ...MENE, fronce: 0.2, sourire: 0.4, queue: 0.45, enroule: -0.1, roulis: 0.025 }],
        [1.6, { ...vers(cote), ...MENE, fronce: 0.2, sourire: 0.4, queue: -0.4, enroule: 0.5, roulis: -0.025 }],
        [2.3, { ...vers(cote), ...MENE, sourire: 0.5, queue: -0.05, enroule: 0.15, cligne: 1 }],
      ],
      duree: 2.8,
      repos: { ...vers(cote), ...MENE, fronce: 0.15, sourire: 0.4 },
    }),
    // Il a fini : il se laisse flotter vers la carte, les bras ballants, et se pose.
    essai: (cote) => ({
      jeu: [[0, { ...NOUS, ...flotte(1), roulis: -0.03, torse: -0.012, sourire: 0.55, enroule: 0.2 }], [0.95, { ...vers(cote), ...flotte(-1), roulis: 0.03 * sens(cote), torse: 0.012, sourire: 0.45 }]],
      corps: [[0.1, "flotte", sens(cote), 0.9], [1.5]],
      duree: 1.9,
      repos: { ...attentif(cote), sourire: 0.4 },
    }),
  },
  gestes: {
    // Sa queue se referme et se déroule ; tout le corps s'incline un peu avec elle.
    oui: () => ({ jeu: [[0, { ...NOUS, sourire: 0.75, basG: 0.12, basD: 0.12, tigeG: -0.18, tigeD: -0.18, roulis: 0.05, tangage: 0.05, queue: -0.35, enroule: 1 }], [0.65, { ...NOUS, sourire: 0.75, basG: 0.1, basD: 0.1, roulis: -0.03, queue: 0.3, enroule: -0.1 }]], corps: [[0, "incline", 1, 0.8], [0.55]], duree: 1.35 }),
    // Le départ de l'étape suivante : il lui fait signe d'approcher ; puis sa queue la lance.
    etape: (cote, rang) =>
      rang % 2 === 0
        ? { jeu: [[0, { ...vers(cote), G: MENE.G, D: "approche", tangage: 0.02, tigeD: -0.2, sourire: 0.55 }], [0.7, { ...vers(cote), G: MENE.G, D: ["approche", 3, -10, -16, -14], tangage: 0.04, tigeD: -0.2, sourire: 0.6 }], [1, { ...vers(cote), G: MENE.G, D: ["approche", 0, 5, 10, 8], sourire: 0.6 }]], duree: 1.45 }
        : { jeu: [[0, { ...vers(cote), ...MENE, queue: -0.45, enroule: 0.7, sourire: 0.45, roulis: -0.03 }], [0.55, { ...vers(cote), ...MENE, queue: 0.5, enroule: -0.2, sourire: 0.6, tigeG: -0.2, tigeD: -0.2, roulis: 0.03 }]], corps: [[0.45, "penche", sens(cote), 0.9], [1.1]], duree: 1.5 },
    // Le final : les paumes s'ouvrent, il rit des yeux et se balance, la queue enroulée. L'écran part au bout de 1,5 s : il se tient jusque-là.
    trouve: (cote) => ({
      jeu: [
        [0, { ...NOUS, G: ["paumes", -8, 4], D: ["paumes", 2, -4], e: "contente", joie: 0.8, torse: 0.02, roulis: 0.035, queue: -0.1, enroule: 0.9 }],
        [0.6, { ...NOUS, G: ["paumes", 2, -4], D: ["paumes", -8, 4], e: "contente", joie: 0.8, torse: -0.02, roulis: -0.035, queue: 0.1, enroule: 0.7 }],
      ],
      duree: 2,
      repos: { ...attentif(cote), sourire: 0.7 },
    }),
  },
};

export const ZEPHI: Fiche = {
  nom: "Zephi",
  // Sur la photo de famille il fait 0,97, queue comprise. Ici il flotte, la queue entière : à cette taille sa tête dépasserait les autres.
  taille: 0.79,
  coupe: -0.1,
  axe: 930,
  pied: 3078,
  hauteur: 2943,
  yeux: 2506,
  touche: (u, y) => (Math.hypot(u - 219, y - 562) < 130 ? "oeil" : y > 1980 && y < 3080 && u < 720 ? "queue" : y > 140 && y <= 1980 && u < 580 ? "corps" : null),
  // Poing contre poing : ensemble. Sa queue s'enroule.
  depart: { ...NOUS, ...BRAS, sourire: 0.6, enroule: 0.1 },
  arrivee: {
    jeu: [
      [0, { ...NOUS, G: ["demi", 6], D: ["demi", 6], tigeG: -0.14, tigeD: -0.14, sourire: 0.65 }],
      [0.2, { ...NOUS, G: ["poings", -5, -3], D: ["poings", -5, -3], sourire: 0.75, basG: 0.1, basD: 0.1 }],
      [0.85, { ...NOUS, G: "poings", D: "poings", e: "contente", joie: 0.5, tangage: 0.03, roulis: 0.02, enroule: 0.6 }],
      [1.7, { ...NOUS, ...BRAS, sourire: 0.8, basG: 0.12, basD: 0.12, roulis: -0.02, enroule: 0.2 }],
    ],
    duree: 2.4,
  },
  repos: { ...BRAS, sourire: 0.55, roulis: 0.02 },
  jeu: JEU,
  moteur: async () => (await import("./donnees/zephi.js")).Zephi,
  atlas: atlas.src,
  secours: secours.src,
};
