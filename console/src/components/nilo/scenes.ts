import type { Corps, Jeu, Pose } from "./moteur.js";

// Les scènes communes, écrites pour Nilo ; une autre mascotte joue les siennes à la place (`Propres`, mascottes/).
// Ce que Nilo joue dans l'onboarding (Julien, 29.12.2026) : à l'arrivée sur un écran, une courte scène ou une simple pose, puis
// des gestes qui répondent à la personne. L'arrivée tient en 5 secondes, retour au calme compris ; ensuite il ne bouge plus
// (WCAG 2.2.2), sauf au choix du clone, où celle qu'on a choisie reste vivante (vivant.ts). Devant le prix, les conditions et
// le choix du clone (il est l'un des huit), il n'approuve rien ; devant les propositions du Portrait, il laisse lire.

export type NomScene = "compte" | "accords" | "code" | "securite" | "secret" | "presentation" | "metier" | "outils" | "clone" | "avatar" | "limites" | "portrait" | "construction" | "essai";
/** « etape » : une étape de la construction commence. */
export type NomGeste = "oui" | "lit" | "trouve" | "desole" | "etape";

/** Où est la carte, vue de Nilo : à droite sur un ordinateur, au-dessous sur un téléphone. */
export type Cote = "droite" | "dessous";

/** Des gestes et leur durée, avec les postures du corps s'il y en a ; après, la pose de repos de l'écran, ou la leur. */
export type Gestes = { jeu: readonly (readonly [number, Pose])[]; corps?: Corps; duree: number; repos?: Pose };
export type Scene = Gestes & {
  repos: Pose;
  /** L'instant montré quand la personne préfère moins de mouvement ; sans lui, la pose de repos. */
  image?: number;
  /** Un pas de côté pour laisser sa place à un bras, en parts de sa hauteur. */
  pas?: number;
};

/** Le jeu d'une mascotte : ses scènes et ses gestes ; `rang` compte ses réponses sur l'écran, pour varier. Ce qui manque reste commun. */
export type Propres = {
  scenes?: Partial<Record<NomScene, (cote: Cote) => Scene>>;
  gestes?: Partial<Record<NomGeste, (cote: Cote, rang: number) => Gestes>>;
};

const VERS: Record<Cote, Pose> = {
  droite: { lacet: 0.15, rx: 0.7, ry: 0.05 },
  dessous: { lacet: -0.1, tangage: 0.06, rx: -0.3, ry: 0.75 },
};
/** Il regarde la personne. */
const NOUS: Pose = { lacet: 0.02, rx: 0, ry: 0 };
/** Il se détourne, les yeux fermés : un mot de passe se tape, des codes se lisent. */
const DETOURNE: Record<Cote, Pose> = {
  droite: { lacet: -0.22, tangage: 0.02, roulis: -0.04, rx: -0.6, ry: -0.2, ouvG: 0, ouvD: 0, sourire: 0.75, tigeG: 0.1, tigeD: 0.1 },
  dessous: { lacet: 0.2, tangage: -0.05, roulis: 0.04, rx: 0.5, ry: -0.5, ouvG: 0, ouvD: 0, sourire: 0.75, tigeG: 0.1, tigeD: 0.1 },
};
/** Avant de lever un bras et après : le coude d'abord, sinon la main passe par le bord du panneau. */
const MONTE = ["coucou", 40, -40] as const;
const DESCEND = ["paumes", 20, -20] as const;
/** Au garde-à-vous. */
const DROIT: Pose = { G: "long", D: "long", etend: 0.013, tigeG: -0.2, tigeD: -0.2 };

export const detourne = (cote: Cote): Pose => DETOURNE[cote];
/** Tourné vers la carte. */
export const vers = (cote: Cote): Pose => VERS[cote];

/** Le regard sur le champ actif : `h`, sa hauteur dans la page vue de ses yeux, de -1 (au-dessus) à 1 (au-dessous). */
export const regarder = (repos: Pose, cote: Cote, h: number): Pose => (cote === "droite" ? { ...repos, ry: 0.8 * h, tangage: (repos.tangage ?? 0) + 0.05 * h } : repos);

export function sceneDe(nom: NomScene, cote: Cote, propres?: Propres): Scene {
  // « Votre clone » : Nilo y dit la bulle ; une autre, déjà choisie, s'y montre comme à « Vos outils », avec ses bras à elle.
  if (nom === "presentation" && propres) return sceneDe("outils", cote, propres);
  const sienne = propres?.scenes?.[nom];
  if (sienne) return sienne(cote);
  const vers = VERS[cote];
  const sens = cote === "droite" ? 1 : -1;
  const attentif: Pose = { ...vers, sourire: 0.5, roulis: 0.02 * sens };
  switch (nom) {
    // Il salue, puis regarde la carte.
    case "compte": {
      const salue: Pose = { va: 1, roulis: -0.05, lacet: -0.04, sourire: 0.8, tigeG: 0.12, tigeD: -0.08 };
      return { jeu: [[0, { ...salue, G: MONTE }], [0.3, { ...salue, G: "coucou" }], [1.6, { ...vers, G: DESCEND, sourire: 0.7 }]], duree: 1.95, repos: { ...attentif, sourire: 0.6 }, image: 0.85, pas: 0.007 };
    }
    // La tête penchée, il attend.
    case "accords":
      return { jeu: [[0, { ...vers, roulis: 0.09 * sens, grand: 0.2, sourire: 0.45, tigeG: -0.16, tigeD: 0.12 }], [1.5, { ...NOUS, roulis: -0.04, sourire: 0.65, cligne: 1 }]], duree: 2.5, repos: attentif };
    // Il se penche vers le code et y reste.
    case "code":
      return { jeu: [], duree: 0, repos: { ...vers, lacet: 0.2 * sens, roulis: 0.1 * sens, grand: 0.4, G: "long", D: "long", tigeG: -0.16, tigeD: 0.1, sourire: 0.3 } };
    // Il monte la garde : un regard de chaque côté.
    case "securite":
      return {
        jeu: [[0, { ...DROIT, lacet: -0.2, rx: -0.85, ry: -0.05, sourire: 0.2 }], [0.95, { ...DROIT, lacet: 0.2, rx: 0.9, ry: -0.05, sourire: 0.25 }], [1.9, { ...DROIT, ...NOUS, sourire: 0.65, roulis: 0.03 }]],
        duree: 2.8,
        repos: attentif,
        image: 2.7,
      };
    case "secret":
      return { jeu: [], duree: 0, repos: DETOURNE[cote] };
    // Il écoute.
    case "metier":
      return { jeu: [[0, { ...NOUS, roulis: 0.08, grand: 0.25, sourire: 0.6, tigeG: -0.1, tigeD: 0.12 }]], duree: 1.5, repos: { ...vers, roulis: 0.05 * sens, sourire: 0.4 } };
    // C'est lui qui parle : il regarde la personne, sourit, cligne, puis regarde sa bulle. Les bras au repos : sa main
    // prendrait la place de la pointe.
    case "presentation":
      return { jeu: [[0, { ...NOUS, roulis: 0.05, grand: 0.2, sourire: 0.6, tigeG: -0.12, tigeD: 0.1 }], [1.1, { ...NOUS, roulis: 0.02, sourire: 0.75, cligne: 1 }]], duree: 2.2, repos: { ...attentif, sourire: 0.6 } };
    // Il montre la carte.
    case "outils": {
      const montre: Pose = cote === "droite" ? { D: ["presente", -14, -8] } : { G: ["paumes", 4, -3] };
      return {
        jeu: [[0, { ...vers, ...montre, sourire: 0.45 }], [1.3, { ...NOUS, ...montre, sourire: 0.55, cligne: 1 }], [2.1, { ...vers, ...montre, sourire: 0.5 }]],
        duree: 2.8,
        repos: attentif,
        image: 1.25,
        pas: cote === "droite" ? -0.044 : 0,
      };
    }
    // Il se redresse : lequel ?
    case "clone":
      return { jeu: [[0, { ...NOUS, etend: 0.01, grand: 0.3, sourire: 0.7, roulis: 0.05, tigeG: -0.16, tigeD: -0.16 }]], duree: 1.5, repos: { ...attentif, sourire: 0.6 } };
    // Il se hausse pour voir l'image.
    case "avatar":
      return { jeu: [[0, { ...vers, ...DROIT, grand: 0.35, sourire: 0.4 }]], duree: 1.7, repos: attentif };
    // Au garde-à-vous, il lit les limites de haut en bas, puis acquiesce : compris.
    case "limites": {
      const lit = (ry: number, moue: number): Pose => ({ ...vers, ...DROIT, moue, ry: cote === "droite" ? ry : 0.7 + 0.4 * ry, rx: cote === "droite" ? 0.8 : -0.3 });
      return {
        jeu: [[0, { ...lit(-0.45, 0.5), tangage: -0.03 }], [0.8, { ...lit(0, 0.5), tangage: -0.01 }], [1.45, { ...lit(0.45, 0.45), tangage: 0.02 }], [2.1, { ...NOUS, ...DROIT, moue: 0.1, sourire: 0.35, oui: 1.1 }]],
        duree: 2.8,
        repos: attentif,
        image: 0.7,
      };
    }
    case "portrait":
      return { jeu: [], duree: 0, repos: { ...attentif, grand: 0.15 } };
    // Il réfléchit, un regard d'un côté puis de l'autre, et garde la main au menton jusqu'à la fin.
    case "construction":
      return {
        jeu: [[0, { D: "menton", lacet: 0.11, tangage: -0.05, rx: 0.6, ry: -0.75, coin: 0.35, roulis: 0.04 }], [1.5, { D: "menton", lacet: -0.11, tangage: -0.06, rx: -0.65, ry: -0.75, coin: 0.35, roulis: -0.02, cligne: 1 }]],
        duree: 2.8,
        repos: { ...vers, D: "menton", coin: 0.25, roulis: 0.03 },
      };
    // Tourné vers les offres, immobile.
    case "essai":
      return { jeu: [], duree: 0, repos: { ...vers, G: "long", D: "long", sourire: 0.4, roulis: 0.02 * sens } };
  }
}

/** Un geste, le sien ou le commun ; aucun si elle ne répond pas à ce moment. */
export function gesteDe(nom: NomGeste, cote: Cote, propres?: Propres, rang = 0): Gestes | null {
  const sien = propres?.gestes?.[nom];
  if (sien) return sien(cote, rang);
  const vers = VERS[cote];
  switch (nom) {
    case "oui":
      return { jeu: [[0, { ...NOUS, oui: 1, sourire: 0.8, roulis: 0.03 }]], duree: 1.2 };
    // D'un bout de la ligne à l'autre, deux fois.
    case "lit": {
      const ligne = (de: number, y: number): Pose => (cote === "droite" ? { lacet: 0.12 + 0.05 * de, rx: 0.35 + 0.6 * de, ry: y - 0.05 } : { ...vers, rx: -0.55 + 0.6 * de, ry: 0.7 + y });
      return { jeu: [[0, { ...ligne(0, 0), roulis: 0.05, sourire: 0.4 }], [0.6, { ...ligne(1, 0), roulis: 0.06, sourire: 0.4 }], [1.3, { ...ligne(0, 0.15), roulis: 0.06, sourire: 0.45 }], [1.9, { ...ligne(1, 0.15), roulis: 0.04, sourire: 0.5 }]], duree: 2.7 };
    }
    case "trouve":
      return { jeu: [[0, { ...NOUS, tangage: -0.05, grand: 0.8, sourire: 0.9, tigeG: -0.26, tigeD: -0.26, etend: 0.01 }]], duree: 2, repos: { ...vers, sourire: 0.7, roulis: 0.03 } };
    case "desole":
      return { jeu: [[0, { ...vers, ry: 0.35, tangage: 0.07, roulis: 0.08, moue: 0.35, basG: 0.2, basD: 0.2, tigeG: 0.24, tigeD: 0.24, G: "long", D: "long" }]], duree: 1.5 };
    case "etape":
      return null;
  }
}

/** La fin d'un jeu tenu : il garde sa dernière pose jusqu'au geste suivant. */
const TENU = 1e6;
export const tenir = (g: Gestes["jeu"]): Jeu => [...g, [TENU]];

/** Sa place dans le panneau : son axe, ses pieds et sa hauteur, en points. */
export type Cadre = { cx: number; bas: number; haut: number; cote: Cote };

/**
 * Le cadrage choisi par Julien : à 1440 × 900, 860 px de haut, coupé par le bas du panneau, au plus près de la carte (large de
 * 520 px, à 60 px du bord). Sur un téléphone, en bas à droite de la bande : ses tiges passent sous un titre de deux lignes, de
 * trois sous 360 px de large ; dans une bande large, il grandit à côté du titre (604 px au plus, d'une ligne).
 * `presentation` : sur un téléphone, au milieu, au-dessus de la pointe de sa bulle ; il prend la hauteur sous le titre, d'une
 * ligne, et la largeur tant qu'un bras tendu y tient (Kumo, le plus large : 0,46 de cette hauteur de chaque côté).
 */
export function cadrer(l: number, h: number, telephone: boolean, presentation = false): Cadre {
  if (telephone && presentation) {
    const haut = Math.max(40, Math.min((h - 104) / 0.8, 1.02 * l));
    return { cx: 0.5 * l, bas: h + 0.2 * haut, haut, cote: "dessous" };
  }
  if (telephone) {
    const haut = Math.max(40, Math.min(0.6 * h, 162, 1.2 * l - 246), Math.min(0.95 * h, l - 590));
    return { cx: l - 0.58 * haut, bas: h + 0.2 * haut, haut, cote: "dessous" };
  }
  const haut = Math.max(0, Math.min(0.955 * (h + 40), (l - 592) / 0.925));
  return { cx: l - 560 - 0.488 * haut, bas: h + 0.222 * haut, haut, cote: "droite" };
}
