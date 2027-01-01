import atlas from "./images/brio-atlas.avif";
import secours from "./images/brio-secours.webp";
import type { Pose } from "../moteur.js";
import { type Cote, type Propres, vers } from "../scenes";
import { type Fiche, NOUS } from "./fiche";

const sens = (cote: Cote) => (cote === "droite" ? 1 : -1);
const attentif = (cote: Cote): Pose => ({ ...vers(cote), sourire: 0.45, roulis: 0.015 * sens(cote), tigeG: -0.06, tigeD: -0.06 });
/** La main ouverte vers la carte, un sourcil levé ; au téléphone, la carte est dessous, les paumes suffisent. */
const montre = (cote: Cote): Pose => ({ ...vers(cote), D: cote === "droite" ? "presente" : ["paumes", 2], tigeG: -0.06, tigeD: -0.44, sourire: 0.5 });
/** L'une sur l'autre ; elles se frottent avec `bat`. Sans lui elles se séparent : ne pas les tenir au repos. */
const MAINS = { G: "frottehaut", D: "frottebas" } as const satisfies Pose;

// Lourd et sûr de lui : il change de pied avant d'agir, ses sourcils parlent avant ses mains.
const JEU: Propres = {
  scenes: {
    avatar: (cote) => ({
      jeu: [[0, { ...montre(cote), grand: 0.15, bassin: 10 * sens(cote) }]],
      corps: [[0.1, "penche", sens(cote), 0.6], [1.6]],
      duree: 1.8,
      repos: attentif(cote),
    }),
    // Il lit, sérieux, puis la main sur la poitrine : il s'y tiendra.
    limites: (cote) => {
      const lit = (h: number): Pose => ({ ...vers(cote), fronce: 0.35, sourire: 0.15, coin: 0.1, ...(cote === "droite" ? { rx: 0.8, ry: h, tangage: 0.05 * h } : { ry: 0.7 + 0.4 * h }) });
      return {
        jeu: [[0, lit(-0.45)], [0.65, lit(0.3)], [1.25, { ...NOUS, D: "poitrine", roulis: 0.02, bassin: -8, sourire: 0.6, tigeG: -0.24, tigeD: -0.24 }]],
        duree: 2.75,
        repos: attentif(cote),
      };
    },
    // Il écoute, un sourcil levé, et change de pied ; ses bras ne bougent pas, la personne choisit.
    portrait: (cote) => ({
      jeu: [[0, { ...NOUS, tigeG: -0.08, tigeD: -0.42, grand: 0.12, sourire: 0.4, bassin: -12, torse: -0.014, roulis: -0.03 }], [1.2, { ...vers(cote), tigeG: -0.2, tigeD: -0.2, sourire: 0.5, bassin: 10, torse: 0.012, cligne: 1 }]],
      duree: 2,
      repos: attentif(cote),
    }),
    // Il se frotte les mains, de plus en plus vite ; ensuite il attend, les mains sur le ventre, et donne chaque départ.
    construction: (cote) => ({
      jeu: [
        [0, { ...NOUS, ...MAINS, bat: 1.7, tigeG: -0.34, tigeD: -0.34, sourire: 0.55 }],
        [0.6, { ...vers(cote), ...MAINS, bat: 1.7, fronce: 0.15, tigeG: -0.08, tigeD: -0.36, bassin: -8, sourire: 0.6 }],
        [1.7, { ...NOUS, ...MAINS, bat: 2.3, tigeG: -0.3, tigeD: -0.3, bassin: 8, sourire: 0.7 }],
      ],
      duree: 2.6,
      repos: { ...vers(cote), G: "ventre", D: "ventre", sourire: 0.45, tigeG: -0.08, tigeD: -0.08 },
    }),
    // Il a fini : les mains sur le ventre, il se tourne vers la carte.
    essai: (cote) => ({
      jeu: [[0, { ...NOUS, G: "ventre", D: "ventre", sourire: 0.5, tigeG: -0.18, tigeD: -0.18, bassin: 6 }], [1.2, { ...vers(cote), G: "ventre", D: "ventre", sourire: 0.45, bassin: -4 }]],
      duree: 2.1,
      repos: { ...attentif(cote), sourire: 0.4 },
    }),
  },
  gestes: {
    // Il approuve de toute sa masse.
    oui: () => ({ jeu: [[0, { ...NOUS, oui: 1, bassin: 10, torse: 0.013, sourire: 0.75, tigeG: -0.22, tigeD: -0.22 }]], duree: 1.2 }),
    // Le départ de l'étape suivante, de la main ; puis les mains se frottent.
    etape: (cote, rang) =>
      rang % 2 === 0
        ? { jeu: [[0, { ...montre(cote), bassin: 12, torse: 0.014 }]], duree: 1.45 }
        : { jeu: [[0, { ...vers(cote), ...MAINS, bat: 2.3, bassin: -8, sourire: 0.6, tigeG: -0.2, tigeD: -0.2 }]], duree: 1.1 },
    // Le final : ravi, il se balance, les mains sur le ventre. L'écran part au bout de 1,5 s : il se tient jusque-là.
    trouve: (cote) => {
      const ravi: Pose = { ...NOUS, G: "ventre", D: "ventre", e: "contente", sourire: 0.95, tigeG: -0.34, tigeD: -0.34 };
      return {
        jeu: [[0, { ...ravi, bassin: -14, torse: -0.02, roulis: -0.04 }], [0.4, { ...ravi, bassin: 14, torse: 0.02, roulis: 0.04 }]],
        duree: 2,
        repos: { ...vers(cote), G: "ventre", D: "ventre", sourire: 0.7 },
      };
    },
  },
};

export const BRIO: Fiche = {
  nom: "Brio",
  taille: 0.663,
  axe: 930,
  pied: 2905,
  hauteur: 2633,
  yeux: 1966,
  touche: (u, y) => (y > 530 && y < 765 && u > 110 && u < 560 ? "tige" : Math.hypot(u - 293, y - 939) < 160 ? "oeil" : y > 260 && y < 2910 && u < 800 ? "corps" : null),
  // Le pouce levé, puis le clin d'œil de sa planche. Ses tiges sont ses sourcils : au-dessous de zéro, ils se lèvent.
  depart: { ...NOUS, sourire: 0.6, tigeG: -0.1, tigeD: -0.1 },
  arrivee: {
    jeu: [
      [0, { ...NOUS, D: "pouce", oui: 0.8, torse: -0.014, bassin: -12, tigeG: -0.3, tigeD: -0.3, sourire: 0.8 }],
      [0.75, { ...NOUS, D: ["pouce", -8, -6, 8], e: "clin", net: 1, roulis: -0.035, torse: -0.018, bassin: -14 }],
      [1.6, { ...NOUS, sourire: 0.7, bassin: -4 }],
    ],
    duree: 2.2,
  },
  repos: { sourire: 0.55, roulis: 0.015, tigeG: -0.06, tigeD: -0.06 },
  jeu: JEU,
  moteur: async () => (await import("./donnees/brio.js")).Brio,
  atlas: atlas.src,
  secours: secours.src,
};
