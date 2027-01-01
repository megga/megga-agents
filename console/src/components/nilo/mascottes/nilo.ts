import atlas from "./images/nilo-atlas.avif";
import secours from "./images/nilo-secours.webp";
import { type Fiche, NOUS } from "./fiche";

export const NILO: Fiche = {
  nom: "Nilo",
  taille: 1,
  axe: 852,
  pied: 2905,
  hauteur: 2900,
  yeux: 2083,
  touche: (u, y) => (y > 40 && y < 400 && u > 130 && u < 600 ? "tige" : Math.hypot(u - 250, y - 822) < 145 ? "oeil" : y > 330 && y < 2800 && u < 700 ? "corps" : null),
  // Il ouvre les mains, les antennes dressées : me voilà.
  depart: { ...NOUS, sourire: 0.5 },
  arrivee: {
    jeu: [
      [0, { ...NOUS, G: ["paumes", 2, -2], D: ["paumes", 0, 0], oui: 0.8, grand: 0.25, sourire: 0.8, tigeG: -0.24, tigeD: -0.24 }],
      [0.6, { ...NOUS, G: ["paumes", 5, -5], D: ["paumes", 3, -3], roulis: 0.045, sourire: 0.85, basG: 0.12, basD: 0.12, tigeG: -0.12, tigeD: -0.16 }],
      [1.35, { ...NOUS, sourire: 0.7, roulis: 0.02 }],
    ],
    duree: 2,
  },
  repos: { sourire: 0.6, roulis: 0.02 },
  moteur: async () => (await import("./donnees/nilo.js")).Nilo,
  atlas: atlas.src,
  secours: secours.src,
};
