import atlas from "./images/lumo-atlas.avif";
import secours from "./images/lumo-secours.webp";
import type { Pose } from "../moteur.js";
import { type Cote, type Propres, vers } from "../scenes";
import { type Fiche, NOUS } from "./fiche";

const sens = (cote: Cote) => (cote === "droite" ? 1 : -1);
const attentif = (cote: Cote): Pose => ({ ...vers(cote), sourire: 0.5, roulis: 0.02 * sens(cote) });
const CROISE = { G: "croise", D: "croise" } as const satisfies Pose;
const HANCHES = { G: "hanches", D: "hanches" } as const satisfies Pose;
/** Les bras croisés, il suit l'ouvrage des yeux. */
const concentre = (cote: Cote): Pose => ({ ...vers(cote), ...CROISE, fronce: 0.8, sourire: 0.05, tangage: 0.02 });

// Posé et curieux : il regarde d'abord, se penche ensuite, ne lève un bras que pour quelque chose. Sa boucle dit le reste :
// au-dessous de zéro elle se dresse, une idée ; au-dessus elle retombe. Ses tiges sont ses bourrelets, levés au-dessous de zéro.
const JEU: Propres = {
  scenes: {
    // Curieux de l'image : la tête d'un côté, puis de l'autre, la boucle dressée. Les bras pendent.
    avatar: (cote) => ({
      jeu: [
        [0, { ...vers(cote), grand: 0.25, roulis: 0.075 * sens(cote), torse: 0.024 * sens(cote), tigeG: 0.06, tigeD: -0.3, sourire: 0.3, boucle: -0.45 }],
        [1.1, { ...vers(cote), grand: 0.15, roulis: -0.035 * sens(cote), tigeG: -0.26, tigeD: 0.04, sourire: 0.5, cligne: 1, boucle: -0.2 }],
      ],
      corps: [[0.15, "penche", sens(cote), 0.55], [1.1]],
      duree: 1.9,
      repos: attentif(cote),
    }),
    // La main au menton, il lit de haut en bas ; puis il la baisse et regarde la personne.
    limites: (cote) => {
      const lit = (h: number): Pose => ({ ...vers(cote), D: "menton", fronce: 0.35, sourire: 0.15, boucle: 0.15, ...(cote === "droite" ? { rx: 0.8, ry: h, tangage: 0.04 * h } : { ry: 0.7 + 0.4 * h }) });
      return {
        jeu: [[0, lit(-0.45)], [1, lit(0)], [1.55, lit(0.45)], [2.1, { ...NOUS, sourire: 0.6, roulis: 0.03, tigeG: -0.2, tigeD: -0.2, oui: 0.6, boucle: -0.35 }]],
        duree: 2.8,
        repos: attentif(cote),
      };
    },
    // Il lève les yeux vers sa boucle, qui se balance, puis revient : il écoute, les bras au repos.
    portrait: (cote) => {
      const boucle = (rx: number, b: number): Pose => ({ rx, ry: -1, tangage: -0.06, tigeG: -0.26, tigeD: -0.26, sourire: 0.4, boucle: b });
      return {
        jeu: [[0, boucle(0.3, 0.5)], [0.7, boucle(0.1, -0.45)], [1.4, boucle(0.25, 0.3)], [1.95, { ...NOUS, cligne: 1, roulis: 0.045, sourire: 0.6 }]],
        duree: 2.6,
        repos: attentif(cote),
      };
    },
    // Il ouvre les mains, le premier temps, puis croise les bras : de là, concentré, il mène les étapes.
    construction: (cote) => ({
      jeu: [
        [0, { ...NOUS, G: ["paumes", 0, -4], D: ["paumes", 0, -4], grand: 0.2, tigeG: -0.26, tigeD: -0.26, sourire: 0.5, boucle: -0.45 }],
        [0.75, { ...concentre(cote), boucle: 0.1 }],
        [2, { ...NOUS, ...CROISE, roulis: -0.03, fronce: 0.15, sourire: 0.45, cligne: 1, boucle: -0.2 }],
      ],
      duree: 2.8,
      repos: { ...concentre(cote), fronce: 0.6, sourire: 0.15 },
    }),
    // Il a fini : les mains sur les hanches, puis les bras le long du corps, tourné vers la carte.
    essai: (cote) => ({
      jeu: [[0, { ...NOUS, ...HANCHES, roulis: -0.03, sourire: 0.6, boucle: -0.4 }], [1.3, { ...vers(cote), ...HANCHES, roulis: 0.02 * sens(cote), sourire: 0.5, boucle: -0.1 }]],
      duree: 2.1,
      repos: { ...attentif(cote), sourire: 0.4 },
    }),
  },
  gestes: {
    // Les yeux rient, la boucle rebondit d'un côté puis de l'autre ; les bras ne bougent pas.
    oui: () => ({ jeu: [[0, { ...NOUS, e: "contente", tangage: 0.03, roulis: 0.035, boucle: -0.45 }], [0.6, { ...NOUS, roulis: -0.015, sourire: 0.75, boucle: 0.2 }]], duree: 1.2 }),
    // Le départ de l'étape suivante : de tout le corps, penché vers la carte, les bras croisés ; puis de la main.
    etape: (cote, rang) =>
      rang % 2 === 0
        ? { jeu: [[0, { ...vers(cote), ...CROISE, tigeG: -0.24, tigeD: -0.24, sourire: 0.55, boucle: -0.8 }], [0.45, { ...vers(cote), ...CROISE, oui: 1.2, sourire: 0.5, boucle: -0.5 }]], corps: [[0, "penche", sens(cote), 1], [0.85]], duree: 1.4 }
        : { jeu: [[0, { ...vers(cote), D: cote === "droite" ? "presente" : ["paumes", 2], torse: 0.014, roulis: 0.02, tigeG: -0.1, tigeD: -0.26, sourire: 0.55, boucle: -0.5 }]], duree: 1.2 },
    // Le final : les bras restent croisés, il rit des yeux, la boucle toute droite. L'écran part au bout de 1,5 s : il se tient jusque-là.
    trouve: (cote) => ({
      jeu: [[0, { ...NOUS, ...CROISE, e: "contente", joie: 0.8, roulis: 0.04, torse: 0.014, boucle: -0.6 }], [0.55, { ...NOUS, ...CROISE, e: "contente", joie: 0.8, roulis: -0.035, torse: -0.014, boucle: -0.3 }]],
      duree: 2,
      repos: { ...vers(cote), ...CROISE, sourire: 0.7 },
    }),
  },
};

export const LUMO: Fiche = {
  nom: "Lumo",
  taille: 0.722,
  axe: 930,
  pied: 2985,
  hauteur: 2860,
  yeux: 2018,
  touche: (u, y) => (y > 100 && y < 400 && u < 260 ? "tige" : Math.hypot(u - 306, y - 967) < 150 ? "oeil" : y > 340 && y < 2990 && u < 1000 ? "corps" : null),
  // Il lève les bras, les yeux rieurs, et se balance ; la boucle suit.
  depart: { ...NOUS, sourire: 0.6, boucle: -0.2 },
  arrivee: {
    jeu: [
      [0, { ...NOUS, grand: 0.3, tigeG: -0.3, tigeD: -0.3, sourire: 0.8, boucle: -0.6 }],
      [0.2, { G: ["leves", 2], D: ["leves", 2], e: "contente", joie: 0.9, roulis: 0.03, boucle: -0.5 }],
      [1.05, { G: ["leves", -3, 5], D: ["leves", -3, 5], e: "contente", joie: 0.9, roulis: -0.035, torse: -0.014, boucle: -0.3 }],
      [1.7, { ...NOUS, sourire: 0.75, roulis: 0.02 }],
    ],
    duree: 2.3,
  },
  repos: { sourire: 0.55, roulis: 0.02 },
  jeu: JEU,
  moteur: async () => (await import("./donnees/lumo.js")).Lumo,
  atlas: atlas.src,
  secours: secours.src,
};
