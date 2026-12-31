import atlas from "./images/ouma-atlas.avif";
import secours from "./images/ouma-secours.webp";
import type { Pose } from "../moteur.js";
import { type Cote, type Propres, vers } from "../scenes";
import { type Fiche, NOUS } from "./fiche";

const sens = (cote: Cote) => (cote === "droite" ? 1 : -1);
const attentif = (cote: Cote): Pose => ({ ...vers(cote), sourire: 0.5, roulis: 0.02 * sens(cote) });
const VENTRE = { G: "ventre", D: "ventre" } as const satisfies Pose;
/** Il bascule d'un bloc, comme un culbuto : `x`, de -1 à 1. */
const bascule = (x: number): Pose => ({ bassin: 22 * x, torse: 0.042 * x, roulis: 0.055 * x });
/** Les bras un peu écartés, pour l'équilibre. */
const LIBRES = { G: ["long", -14, -8], D: ["long", -14, -8] } as const satisfies Pose;
/** Il tambourine sur son ventre, une main puis l'autre, en basculant. */
const tambour = (x: number): Pose => ({ ...VENTRE, ...bascule(x), bat: "tambour", tangage: 0.02, sourire: 0.8, basG: 0.14, basD: 0.14, tigeG: -0.18, tigeD: -0.18 });

// Une boule joviale : tout part du ventre, il bascule et revient. Ses tiges sont ses sourcils, levés au-dessous de zéro.
const JEU: Propres = {
  scenes: {
    // Il prend du recul, comme devant un tableau, puis s'en approche.
    avatar: (cote) => ({
      jeu: [[0, { ...vers(cote), grand: 0.2, tigeG: -0.32, tigeD: -0.32, sourire: 0.35 }], [0.95, { ...vers(cote), tigeG: 0.04, tigeD: -0.3, sourire: 0.6, cligne: 1 }]],
      corps: [[0, "recule", sens(cote), 1], [0.95, "penche", sens(cote), 1], [1.95]],
      duree: 2.1,
      repos: attentif(cote),
    }),
    // Il lit, puis tend le poing : topé.
    limites: (cote) => {
      const lit = (h: number): Pose => ({ ...vers(cote), sourire: 0.2, tigeG: -0.12, tigeD: -0.12, ...(cote === "droite" ? { rx: 0.8, ry: h, tangage: 0.05 * h } : { ry: 0.7 + 0.4 * h }) });
      return {
        jeu: [
          [0, lit(-0.45)],
          [0.65, lit(0.3)],
          [1.2, { ...NOUS, ...bascule(-0.6), D: ["poing", 20, 26, 8], fronce: 0.2, sourire: 0.5 }],
          [1.6, { ...NOUS, ...bascule(0.8), D: ["poing", -4, -3], sourire: 0.85, basG: 0.16, basD: 0.16, tigeG: -0.24, tigeD: -0.24 }],
        ],
        duree: 2.6,
        repos: attentif(cote),
      };
    },
    // Il cherche avec la personne : il se gratte la tête, puis baisse la main et la regarde.
    portrait: (cote) => ({
      jeu: [
        [0, { G: "gratte", rx: 0.55, ry: -0.6, coin: 0.3, sourire: 0.25, tigeD: -0.26 }],
        [0.45, { G: ["gratte", 0, -1, -3, -6], bat: "gratte", ...bascule(-0.6), rx: 0.55, ry: -0.7, coin: 0.3, sourire: 0.3, tigeD: -0.3 }],
        [1.55, { ...NOUS, sourire: 0.7, roulis: 0.03, cligne: 1, tigeG: -0.14, tigeD: -0.14 }],
      ],
      duree: 2.3,
      repos: attentif(cote),
    }),
    // Il donne le rythme sur son ventre, d'un côté puis de l'autre ; ensuite il suit l'ouvrage, les bras au repos.
    construction: (cote) => ({
      jeu: [
        [0, { ...NOUS, ...VENTRE, ...bascule(0.5), sourire: 0.65, tigeG: -0.24, tigeD: -0.24 }],
        [0.3, { ...NOUS, ...tambour(0.9) }],
        [1.5, { ...vers(cote), ...tambour(-0.9) }],
      ],
      duree: 2.7,
      repos: { ...attentif(cote), sourire: 0.55 },
    }),
    // Il a fini : il se balance de moins en moins, comme un culbuto qui s'arrête.
    essai: (cote) => ({
      jeu: [[0, { ...NOUS, ...LIBRES, ...bascule(1), sourire: 0.7 }], [0.75, { ...NOUS, ...LIBRES, ...bascule(-0.9), sourire: 0.65 }], [1.5, { ...vers(cote), ...bascule(0.5), sourire: 0.5 }], [2.1, { ...vers(cote), ...bascule(-0.2), sourire: 0.45 }]],
      duree: 2.5,
      repos: { ...attentif(cote), sourire: 0.4 },
    }),
  },
  gestes: {
    // Un petit rire du ventre, d'un côté puis de l'autre.
    oui: () => ({
      jeu: [
        [0, { ...NOUS, ...LIBRES, ...bascule(0.8), e: "contente", joie: 0.9, tigeG: -0.2, tigeD: -0.2 }],
        [0.45, { ...NOUS, ...LIBRES, ...bascule(-0.8), e: "contente", joie: 0.9, tigeG: -0.2, tigeD: -0.2 }],
        [0.95, { ...NOUS, sourire: 0.85, basG: 0.14, basD: 0.14 }],
      ],
      duree: 1.35,
    }),
    // Le départ de l'étape suivante : la main en porte-voix, tourné vers la carte ; puis un roulement sur le ventre.
    etape: (cote, rang) =>
      rang % 2 === 0
        ? { jeu: [[0, { ...vers(cote), G: ["voix", 8, 10, 4], sourire: 0.45, tigeG: -0.14, tigeD: -0.14 }], [0.42, { ...vers(cote), ...bascule(0.7), G: "voix", rond: 0.8, tigeG: -0.32, tigeD: -0.32 }], [1.05, { ...vers(cote), G: ["voix", 3, 4], sourire: 0.65, tigeG: -0.2, tigeD: -0.2 }]], duree: 1.35 }
        : { jeu: [[0, { ...vers(cote), ...VENTRE, ...bascule(-0.4), sourire: 0.65 }], [0.25, { ...vers(cote), ...tambour(0.9) }]], duree: 1.5 },
    // Le final : gros bras. L'écran part au bout de 1,5 s : il se tient jusque-là.
    trouve: (cote) => ({
      jeu: [[0, { ...NOUS, G: ["gros", -3, -8, -6], D: ["gros", -3, -8, -6], tangage: -0.04, etend: 0.009, sourire: 0.95, basG: 0.18, basD: 0.18, tigeG: -0.3, tigeD: -0.3 }]],
      duree: 2,
      repos: { ...attentif(cote), sourire: 0.75 },
    }),
  },
};

export const OUMA: Fiche = {
  nom: "Ouma",
  taille: 0.56,
  axe: 1300,
  pied: 3062,
  hauteur: 2770,
  yeux: 2200,
  touche: (u, y) => (y > 430 && y < 690 && u > 130 && u < 545 ? "tige" : Math.hypot(u - 308, y - 862) < 175 ? "oeil" : y > 290 && y < 3080 && u < 1200 ? "corps" : null),
  // Une révérence : une main sur le cœur, l'autre au large.
  depart: { ...NOUS, sourire: 0.65 },
  arrivee: {
    jeu: [
      [0, { ...NOUS, G: "reverence", D: ["presente", -4], tangage: -0.03, sourire: 0.8, tigeG: -0.2, tigeD: -0.2 }],
      [0.5, { ...NOUS, G: ["reverence", 2], D: ["presente", 6], ouvG: 0, ouvD: 0, net: 1, tangage: 0.15, roulis: -0.03, torse: -0.02, bassin: -10, sourire: 0.8, basG: 0.1, basD: 0.1 }],
      [1.45, { ...NOUS, G: "reverence", D: "presente", tangage: 0.02, sourire: 0.9, basG: 0.18, basD: 0.18, tigeG: -0.16, tigeD: -0.16 }],
      [2, { ...NOUS, sourire: 0.75 }],
    ],
    duree: 2.6,
  },
  repos: { sourire: 0.6, roulis: 0.02 },
  jeu: JEU,
  moteur: async () => (await import("./donnees/ouma.js")).Ouma,
  atlas: atlas.src,
  secours: secours.src,
};
