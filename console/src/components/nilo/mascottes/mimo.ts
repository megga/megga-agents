import atlas from "./images/mimo-atlas.avif";
import secours from "./images/mimo-secours.webp";
import type { Pose } from "../moteur.js";
import { type Cote, type Propres, vers } from "../scenes";
import { type Fiche, NOUS } from "./fiche";

const sens = (cote: Cote) => (cote === "droite" ? 1 : -1);
/** Son moteur ramène ses mains sur son cœur ; ici les bras pendent, comme ceux des autres : à dire dans chaque pose. */
const BRAS = { G: "long", D: "long" } as const satisfies Pose;
const COEUR = { G: "coeur", D: "coeur" } as const satisfies Pose;
const attentif = (cote: Cote): Pose => ({ ...vers(cote), ...BRAS, sourire: 0.5, roulis: 0.03 * sens(cote) });
/** Avant de lever un bras et après : le coude d'abord, et un pas de côté, sinon la main passe par le bord du panneau. */
const COUDE = { G: ["oreille", 60, -100], D: "long" } as const satisfies Pose;
const ECART = 0.1;
/** Ses mains modèlent l'air, l'une au-dessus de l'autre : `x`, de -1 (rapprochées) à 1 (écartées). */
const modele = (x: number): Pose => ({ G: ["couvre", 3.5 * x, 8 * x, -5 * x], D: ["porte", -3.5 * x, -8 * x, 5 * x], roulis: 0.03 * x, ouvG: 0.9, ouvD: 0.9 });

// Tendre et lent : ses mains restent près de lui, ses oreilles répondent. Ses tiges sont ses oreilles, dressées au-dessous de zéro.
const JEU: Propres = {
  scenes: {
    // Les deux scènes communes qui lèvent un bras, revues par « Précédent » : les siens sont trop longs pour elles.
    compte: (cote) => {
      const salue: Pose = { ...NOUS, D: "long", va: 1, roulis: -0.055, lacet: -0.03, sourire: 0.85 };
      return {
        jeu: [[0, { ...salue, G: "long" }], [0.4, { ...salue, ...COUDE }], [0.75, { ...salue, G: "coucou" }], [1.85, { ...vers(cote), ...COUDE, sourire: 0.65 }]],
        duree: 2.2,
        repos: { ...attentif(cote), sourire: 0.6 },
        image: 1.2,
        pas: cote === "droite" ? ECART : 0,
      };
    },
    outils: (cote) => ({
      jeu: [[0, { ...vers(cote), G: "conque", D: "conque", sourire: 0.5 }], [1.3, { ...NOUS, G: "conque", D: "conque", sourire: 0.6, cligne: 1 }]],
      duree: 2.3,
      repos: attentif(cote),
      image: 1.1,
    }),
    // Les mains en coupe : posez l'image là.
    avatar: (cote) => ({
      jeu: [
        [0, { ...vers(cote), G: "conque", D: "conque", grand: 0.2, sourire: 0.45, tigeG: -0.2, tigeD: -0.2 }],
        [1.1, { ...NOUS, G: ["conque", -4, -3], D: ["conque", -4, -3], roulis: 0.05 * sens(cote), grand: 0.15, sourire: 0.7, cligne: 1 }],
      ],
      duree: 2.2,
      repos: attentif(cote),
    }),
    // Une main dans l'autre, il lit sagement, puis regarde la personne.
    limites: (cote) => {
      const lit = (h: number): Pose => ({ ...vers(cote), G: "tenues", D: "tenues", sourire: 0.3, ...(cote === "droite" ? { rx: 0.8, ry: h, tangage: 0.05 * h } : { ry: 0.7 + 0.4 * h }) });
      return {
        jeu: [[0, lit(-0.45)], [0.85, lit(0)], [1.45, lit(0.45)], [2.05, { ...NOUS, G: "tenues", D: "tenues", roulis: 0.05, sourire: 0.7, tigeG: -0.22, tigeD: -0.22, cligne: 1 }]],
        duree: 2.8,
        repos: attentif(cote),
      };
    },
    // La main à l'oreille : il écoute, et ne bouge plus.
    portrait: (cote) => {
      const ecoute: Pose = { lacet: -0.04, roulis: -0.05, grand: 0.25, sourire: 0.45, tigeG: -0.2 };
      return {
        jeu: [
          [0, { ...ecoute, ...BRAS, rx: -0.5, ry: -0.05 }],
          [0.4, { ...ecoute, ...COUDE, rx: -0.5, ry: -0.05 }],
          [0.75, { ...NOUS, ...ecoute, G: "oreille", D: "long" }],
          [2.1, { ...vers(cote), ...COUDE, sourire: 0.5, cligne: 1 }],
        ],
        duree: 2.4,
        repos: attentif(cote),
        pas: cote === "droite" ? ECART : 0,
      };
    },
    // Ses mains modèlent l'ouvrage dans l'air ; ensuite il le regarde se faire, les mains sur le cœur.
    construction: (cote) => ({
      jeu: [
        [0, { ...modele(0.9), rx: 0, ry: 0.55, tangage: 0.05, sourire: 0.4 }],
        [0.8, { ...modele(-1), rx: -0.1, ry: 0.5, tangage: 0.05, sourire: 0.45 }],
        [1.55, { ...modele(1.1), ...vers(cote), sourire: 0.6, cligne: 1 }],
      ],
      duree: 2.4,
      repos: { ...attentif(cote), ...COEUR, sourire: 0.45 },
    }),
    // Il a fini : les mains sur le cœur, les yeux à demi fermés, puis tourné vers la carte.
    essai: (cote) => ({
      jeu: [[0, { ...NOUS, ...COEUR, ouvG: 0.45, ouvD: 0.45, tangage: 0.04, roulis: 0.04, sourire: 0.6, tigeG: 0.12, tigeD: 0.12 }], [1.2, { ...vers(cote), ...COEUR, sourire: 0.5 }]],
      duree: 1.8,
      repos: { ...attentif(cote), sourire: 0.4 },
    }),
  },
  gestes: {
    // Il rit des yeux, une oreille bat, puis l'autre.
    oui: () => ({
      jeu: [[0, { ...NOUS, ...BRAS, e: "contente", roulis: 0.06, tangage: 0.03, tigeG: 0.34 }], [0.25, { ...NOUS, ...BRAS, e: "contente", roulis: 0.06, tigeG: -0.2 }], [0.45, { ...NOUS, ...BRAS, e: "contente", roulis: -0.05, tigeD: 0.34 }], [0.7, { ...NOUS, ...BRAS, e: "contente", roulis: -0.05, tigeD: -0.2 }], [1, { ...NOUS, ...BRAS, sourire: 0.8 }]],
      duree: 1.35,
    }),
    // Le départ de l'étape suivante : ses mains s'ouvrent en coupe vers la carte ; puis elles reprennent l'ouvrage.
    etape: (cote, rang) =>
      rang % 2 === 0
        ? { jeu: [[0, { ...vers(cote), G: "conque", D: "conque", roulis: 0.04 * sens(cote), sourire: 0.6, tigeG: -0.24, tigeD: -0.24 }]], duree: 1.3 }
        : { jeu: [[0, { ...vers(cote), ...modele(-0.9), sourire: 0.5 }], [0.75, { ...vers(cote), ...modele(1), sourire: 0.6 }]], duree: 1.45 },
    // Le final : il rit, les mains sur le cœur, une oreille puis l'autre. L'écran part au bout de 1,5 s : il se tient jusque-là.
    trouve: (cote) => {
      const rit: Pose = { ...NOUS, G: ["coeur", 3, -2], D: ["coeur", 2, -2], e: "rire", joie: 1 };
      return {
        jeu: [[0, { ...rit, tangage: -0.03, roulis: 0.05, tigeG: 0.3 }], [0.4, { ...rit, tangage: 0.03, roulis: -0.05, tigeD: 0.3 }]],
        duree: 2,
        repos: { ...attentif(cote), ...COEUR, sourire: 0.75 },
      };
    },
  },
};

export const MIMO: Fiche = {
  nom: "Mimo",
  taille: 0.782,
  axe: 1078,
  pied: 2940,
  hauteur: 2840,
  yeux: 2140,
  touche: (u, y) => (y > 540 && y < 880 && u > 640 && u < 880 ? "tige" : Math.hypot(u - 292, y - 800) < 165 ? "oeil" : y > 100 && y < 2940 && u < 1000 ? "corps" : null),
  // Ému d'être choisi : les mains sur les joues, puis sur le cœur.
  depart: { ...NOUS, ...BRAS, sourire: 0.65 },
  arrivee: {
    jeu: [
      [0, { ...NOUS, G: "joues", D: "joues", grand: 0.4, tangage: -0.02, sourire: 0.8, basG: 0.1, basD: 0.1, tigeG: -0.18, tigeD: -0.18 }],
      [0.95, { ...NOUS, G: ["joues", 0, -3], D: ["joues", 0, 3], e: "contente", roulis: 0.05, tangage: 0.03 }],
      [1.75, { ...NOUS, ...COEUR, roulis: -0.03, sourire: 0.85, basG: 0.16, basD: 0.16 }],
    ],
    duree: 2.6,
  },
  repos: { ...BRAS, sourire: 0.6, roulis: 0.03 },
  jeu: JEU,
  moteur: async () => (await import("./donnees/mimo.js")).Mimo,
  atlas: atlas.src,
  secours: secours.src,
};
