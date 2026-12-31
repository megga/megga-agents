import atlas from "./images/tilo-atlas.avif";
import secours from "./images/tilo-secours.webp";
import type { Pose } from "../moteur.js";
import { type Cote, type Propres, vers } from "../scenes";
import { type Fiche, NOUS } from "./fiche";

const sens = (cote: Cote) => (cote === "droite" ? 1 : -1);
const attentif = (cote: Cote): Pose => ({ ...vers(cote), sourire: 0.45, roulis: 0.015 * sens(cote), tigeD: -0.12 });
/** Les mains dans le dos : il supervise. */
const DOS = { G: "dos", D: "dos" } as const satisfies Pose;
/** Le bout des doigts joints, qui se pressent. */
const JOINT = { G: "joint", D: "joint", bat: 1 } as const satisfies Pose;

// Élégant et sûr de lui : un sourcil d'abord, un seul geste, net, et sa mèche en place. Ses tiges sont ses sourcils, levés
// au-dessous de zéro ; sa boucle est sa mèche. Il présente et réfléchit du bras gauche de l'écran, il salue du droit.
const JEU: Propres = {
  scenes: {
    // Les deux scènes communes qui lèvent un bras demandent l'autre : revues par « Précédent », il les joue du sien.
    compte: (cote) => {
      const salue: Pose = { ...NOUS, D: "coucou", va: 1, roulis: 0.04, lacet: 0.025, sourire: 0.8, tigeD: -0.2 };
      return { jeu: [[0, salue], [1.6, { ...vers(cote), sourire: 0.65 }]], duree: 1.95, repos: { ...attentif(cote), sourire: 0.6 }, image: 1.2 };
    },
    outils: (cote) => ({
      jeu: [[0, { ...vers(cote), D: ["paumes", 6], tigeD: -0.34, sourire: 0.45 }], [1.3, { ...NOUS, D: ["paumes", 6], tigeD: -0.2, sourire: 0.55, cligne: 1 }]],
      duree: 2.3,
      repos: attentif(cote),
      image: 1.1,
    }),
    // Comme devant un miroir : du doigt, il relève la pointe de sa mèche, puis regarde l'image.
    avatar: (cote) => ({
      jeu: [
        [0, { D: "meche", rx: 0.45, ry: -0.95, tangage: -0.045, roulis: -0.035, lacet: 0.03, tigeG: -0.05, tigeD: -0.35, coin: 0.15, sourire: 0.35, boucle: -0.1 }],
        [1, { D: ["meche", 5, -5, 5], rx: 0.45, ry: -0.95, tangage: -0.05, roulis: -0.04, lacet: 0.035, tigeD: -0.35, sourire: 0.45, boucle: -0.26 }],
        [1.6, { ...vers(cote), tigeG: 0.1, tigeD: -0.32, sourire: 0.65, boucle: -0.18, cligne: 1 }],
      ],
      duree: 2.4,
      repos: attentif(cote),
    }),
    // Le bout des doigts joints, un sourcil levé : il lit et pèse chaque ligne.
    limites: (cote) => {
      const lit = (h: number): Pose => ({ ...vers(cote), ...JOINT, tigeG: 0.1, tigeD: -0.34, coin: 0.12, sourire: 0.15, ...(cote === "droite" ? { rx: 0.8, ry: h, tangage: 0.05 * h } : { ry: 0.7 + 0.4 * h }) });
      return {
        jeu: [[0, lit(-0.45)], [0.85, lit(0)], [1.45, lit(0.45)], [2.05, { ...NOUS, ...JOINT, tigeD: -0.2, sourire: 0.6, roulis: -0.02, cligne: 1 }]],
        duree: 2.8,
        repos: attentif(cote),
      };
    },
    // Une main sur la hanche, le poids sur une jambe : il a tout son temps.
    portrait: (cote) => ({
      jeu: [
        [0, { ...NOUS, G: "hanche", bassin: 18, torse: 0.016, roulis: 0.03, tigeD: -0.3, sourire: 0.45 }],
        [1.3, { ...vers(cote), G: "hanche", bassin: 18, torse: 0.016, tigeD: -0.16, sourire: 0.5, cligne: 1 }],
      ],
      duree: 2,
      repos: attentif(cote),
    }),
    // D'un revers de main il fait place nette, puis passe les mains dans son dos et supervise.
    construction: (cote) => ({
      jeu: [
        [0, { ...NOUS, D: ["balaie", -5, 5, 8, 5], rx: 0.3, ry: 0.3, roulis: 0.025, sourire: 0.4, tigeG: 0.08, tigeD: -0.2 }],
        [0.75, { ...vers(cote), D: ["paumes", 12, 2, -12, -10], roulis: -0.03, tangage: -0.02, torse: 0.01, tigeD: -0.34, sourire: 0.5 }],
        [1.4, { ...vers(cote), ...DOS, tangage: -0.03, tigeD: -0.25, sourire: 0.4 }],
      ],
      duree: 2.6,
      repos: { ...vers(cote), ...DOS, tangage: cote === "droite" ? -0.02 : 0.04, tigeD: -0.2, sourire: 0.35 },
    }),
    // Il a fini : les mains s'ouvrent un instant, voilà, et retombent.
    essai: (cote) => ({
      jeu: [[0, { ...NOUS, G: ["paumes", 4], D: ["paumes", 4], tigeG: -0.1, tigeD: -0.3, sourire: 0.6 }], [0.95, { ...vers(cote), sourire: 0.45, tigeD: -0.14 }]],
      duree: 1.7,
      repos: { ...attentif(cote), sourire: 0.4 },
    }),
  },
  gestes: {
    // Le menton haut, un sourcil, un sourire en coin : bien vu. La mèche se redresse.
    oui: () => ({
      jeu: [[0, { ...NOUS, tangage: -0.07, roulis: 0.045, coin: 0.7, sourire: 0.5, tigeG: 0.08, tigeD: -0.5, boucle: -0.7 }], [0.65, { ...NOUS, tangage: 0.03, sourire: 0.8, tigeD: -0.15, boucle: 0.2 }]],
      corps: [[0, "recule", 1, 0.8], [0.6]],
      duree: 1.3,
    }),
    // Le départ de l'étape suivante : d'un signe de tout le corps, les mains dans le dos ; puis d'un revers de main.
    etape: (cote, rang) =>
      rang % 2 === 0
        ? { jeu: [[0, { ...vers(cote), ...DOS, tangage: -0.04, tigeG: -0.1, tigeD: -0.42, coin: 0.25, sourire: 0.45, boucle: -0.4 }], [0.5, { ...vers(cote), ...DOS, oui: 1.2, tigeD: -0.2, sourire: 0.55, boucle: 0.1 }]], corps: [[0, "penche", sens(cote), 0.9], [0.9]], duree: 1.4 }
        : { jeu: [[0, { ...vers(cote), D: ["balaie", -5, 5, 8, 5], G: "dos", roulis: 0.02, sourire: 0.45, tigeD: -0.2 }], [0.95, { ...vers(cote), D: ["paumes", 12, 2, -12, -10], G: "dos", torse: 0.01, roulis: -0.02, sourire: 0.55, tigeD: -0.34 }]], duree: 1.6 },
    // Le final : un clin d'œil, la mèche tressaute, les mains restent dans le dos. L'écran part au bout de 1,5 s : il se tient jusque-là.
    trouve: (cote) => ({
      jeu: [[0, { ...NOUS, ...DOS, e: "clin", net: 1, lacet: -0.045, roulis: -0.05, torse: -0.014, boucle: -0.5 }], [0.8, { ...NOUS, ...DOS, sourire: 0.85, basG: 0.14, basD: 0.14, boucle: 0.1 }]],
      duree: 2,
      repos: { ...attentif(cote), sourire: 0.7 },
    }),
  },
};

export const TILO: Fiche = {
  nom: "Tilo",
  taille: 0.683,
  axe: 930,
  pied: 2890,
  hauteur: 2640,
  yeux: 1918,
  touche: (u, y) => (y > 225 && y < 640 && u < 480 ? "tige" : Math.hypot(u - 267, y - 972) < 135 ? "oeil" : y > 380 && y < 2900 && u < 800 ? "corps" : null),
  // La vague : elle part d'une main, passe par les épaules et sort par l'autre.
  depart: { ...NOUS, sourire: 0.6, tigeD: -0.2 },
  arrivee: {
    jeu: [
      [0, { ...NOUS, G: ["demi", -6, 8], D: ["T", 8, 6], bassin: 16, torse: 0.012, roulis: 0.035, sourire: 0.8, tigeG: -0.2, tigeD: -0.2 }],
      [0.42, { ...NOUS, G: ["leves", 10, -6], D: ["T", -6, -8, 10], bassin: 8, torse: 0.014, roulis: 0.04, e: "contente", joie: 0.7 }],
      [0.84, { ...NOUS, G: ["T", 4, 6], D: ["T", -10, 12, -8], bassin: -4, torse: -0.004, e: "contente", joie: 0.75 }],
      [1.2, { ...NOUS, G: ["demi", 6, -8], D: "vague", bassin: -16, torse: -0.014, roulis: -0.045, e: "contente", joie: 0.8, boucle: -0.2 }],
      [1.95, { ...NOUS, sourire: 0.8, tigeD: -0.2 }],
    ],
    duree: 2.6,
  },
  repos: { sourire: 0.55, roulis: 0.015, tigeD: -0.1 },
  jeu: JEU,
  moteur: async () => (await import("./donnees/tilo.js")).Tilo,
  atlas: atlas.src,
  secours: secours.src,
};
