// Le learning score : à quel point le clone ressemble au titulaire (docs/clone-agent/20-learning.md).
//
// Une fonction pure, sans base ni réseau : l'instance lui donne ce que le clone a appris (des nombres) et le temps passé à
// apprendre ; elle rend le score, de 1 % à la naissance jusqu'à un plafond de 99 % jamais atteint. Le même calcul sert à
// l'étude (outils/etude-apprentissage.mjs), aux essais et à l'instance.

/**
 * Ce que le clone a appris, en nombres seulement (aucun contenu) : seulement ce qu'il peut servir dans ses réponses, ce que
 * ses consignes et le dossier du tour peuvent prendre (choix de Julien du 21.12.2026).
 */
export interface Acquis {
  /** Les styles d'écriture connus, un par contexte (langue, registre). */
  styles: number;
  /** Les vrais extraits du titulaire, gardés comme exemples. */
  exemples: number;
  /** Les décisions que le dossier prend (vues trois fois au moins, ou dites par lui), et parmi elles les sûres (dites par lui, ou d'une certitude d'au moins 0,8). */
  decisions: number;
  decisionsSures: number;
  /** Les faits dits ou confirmés par le titulaire, non sensibles, encore vrais (une réponse du moment, jusqu'à la fin de sa période). */
  faitsConfirmes: number;
  /** Les personnes confirmées ; la somme des certitudes des personnes déduites que le dossier peut nommer. */
  personnesConfirmees: number;
  personnesDeduites: number;
  /** Les règles et préférences actives que les consignes portent, les missions acceptées, les habitudes confirmées, les événements d'agenda lus. */
  regles: number;
  missions: number;
  habitudes: number;
  evenements: number;
  /** Le jeu « Qui a écrit ça ? » des 30 jours qui finissent à la dernière partie jouée : les tours joués, et ceux où le titulaire a pris le texte du clone pour le sien. */
  jeuTours: number;
  jeuTrompes: number;
  /** Les propositions tranchées une à une dans les 30 jours qui finissent à la plus récente (validées, retouchées ; ni en lot, ni annulées), et parmi elles celles validées sans retouche. */
  validations: number;
  sansRetouche: number;
}

export interface Temps {
  /** Les jours où le clone a appris en mode Learning. */
  joursApprentissage: number;
  /** Les jours écoulés depuis le dernier apprentissage en mode Learning (null : jamais). */
  joursSansApprendre: number | null;
}

export const DIMENSIONS = ["ecriture", "decisions", "connaissances", "habitudes", "fidelite"] as const;
export type Dimension = (typeof DIMENSIONS)[number];

/** Le poids de chaque dimension dans le score (leur somme vaut 1). */
export const POIDS: Record<Dimension, number> = { ecriture: 0.25, decisions: 0.2, connaissances: 0.2, habitudes: 0.15, fidelite: 0.2 };

/** Le score à la naissance, et le plafond qu'il approche sans jamais l'atteindre. */
export const DEPART = 1;
export const PLAFOND = 99;
/** Le plus haut score affiché : l'arrondi ne montre jamais le plafond. */
export const AFFICHE_MAX = 98.9;

/** La part du score ouverte sans aucun jour d'apprentissage : le reste s'ouvre avec le temps passé en mode Learning. */
export const PART_SANS_TEMPS = 0.35;
/** La constante de temps de la maturité, en jours d'apprentissage (63 % au bout de 30 jours, 95 % au bout de 90). */
export const TAU_JOURS = 30;

/** L'érosion : après tant de jours sans apprendre, tant de points par semaine, jamais plus de cette part du score acquis. */
export const EROSION_DELAI = 14;
export const EROSION_PAR_SEMAINE = 0.4;
export const EROSION_MAX = 0.15;

const couvrir = (e: number, k: number) => 1 - Math.exp(-Math.max(0, e) / k);
/** La confiance d'une mesure faite sur n essais : 0 sans essai, 1/2 à n = moitie. */
const confiance = (n: number, moitie: number) => (n > 0 ? n / (n + moitie) : 0);

/** La couverture de chaque dimension, de 0 à 1 : ce que le clone sait déjà, à rendements décroissants. */
export function dimensions(a: Acquis): Record<Dimension, number> {
  // La fidélité se mesure : le jeu (pris pour le titulaire une fois sur deux, c'est indiscernable) et les propositions
  // validées sans retouche ; chacune vaut d'autant plus qu'elle repose sur beaucoup d'essais.
  const jeu = a.jeuTours ? Math.min(1, a.jeuTrompes / a.jeuTours / 0.5) : 0;
  const validations = a.validations ? Math.min(1, a.sansRetouche / a.validations) : 0;
  return {
    ecriture: couvrir(4 * a.styles + a.exemples, 30),
    decisions: couvrir(2 * a.decisionsSures + 0.5 * Math.max(0, a.decisions - a.decisionsSures), 25),
    connaissances: couvrir(2 * a.faitsConfirmes + 1.5 * a.personnesConfirmees + 0.5 * a.personnesDeduites, 60),
    habitudes: couvrir(3 * a.regles + 3 * a.missions + 2 * a.habitudes + Math.min(a.evenements, 300) / 15, 25),
    fidelite: (confiance(a.jeuTours, 10) * jeu + confiance(a.validations, 20) * validations) / 2,
  };
}

/** La maturité, de 0 à 1 : le temps passé à apprendre, que rien ne remplace (une boîte mail lue d'un coup n'est pas un mois). */
export function maturite(joursApprentissage: number): number {
  return 1 - Math.exp(-Math.max(0, joursApprentissage) / TAU_JOURS);
}

export interface Score {
  /** Le score, en pour cent, à une décimale. */
  score: number;
  /** Le score avant l'érosion. */
  brut: number;
  /** Les points perdus faute d'apprendre (0 : aucun). */
  erosion: number;
  /** Chaque dimension, en pour cent entiers. */
  dimensions: Record<Dimension, number>;
  /** La maturité, en pour cent entiers. */
  maturite: number;
  /** La dimension où apprendre rapporte le plus maintenant. */
  prochaine: Dimension;
}

const unDecimal = (x: number) => Math.round(x * 10) / 10;

export function calculer(a: Acquis, t: Temps): Score {
  const d = dimensions(a);
  const q = DIMENSIONS.reduce((s, k) => s + POIDS[k] * d[k], 0);
  const m = maturite(t.joursApprentissage);
  const brut = DEPART + (PLAFOND - DEPART) * q * (PART_SANS_TEMPS + (1 - PART_SANS_TEMPS) * m);
  // L'érosion : la personne change, le clone qui n'apprend plus prend du retard. Lente, plafonnée, et effacée dès qu'il
  // réapprend (le temps sans apprendre repart de zéro).
  const semaines = t.joursSansApprendre === null ? 0 : Math.max(0, t.joursSansApprendre - EROSION_DELAI) / 7;
  const erosion = Math.min(EROSION_MAX * (brut - DEPART), EROSION_PAR_SEMAINE * semaines);
  // Le gain en score d'une même petite avance dans chaque dimension : là où il reste le plus à apprendre, pondéré.
  const prochaine = DIMENSIONS.reduce((best, k) => (POIDS[k] * (1 - d[k]) > POIDS[best] * (1 - d[best]) ? k : best), DIMENSIONS[0]);
  return {
    score: Math.min(AFFICHE_MAX, Math.max(DEPART, unDecimal(brut - erosion))),
    brut: Math.min(AFFICHE_MAX, unDecimal(brut)),
    erosion: unDecimal(erosion),
    dimensions: Object.fromEntries(DIMENSIONS.map((k) => [k, Math.round(100 * d[k])])) as Record<Dimension, number>,
    maturite: Math.round(100 * m),
    prochaine,
  };
}

/** Rien d'appris, aucun jour : le score de naissance. */
export const RIEN: Acquis = {
  styles: 0,
  exemples: 0,
  decisions: 0,
  decisionsSures: 0,
  faitsConfirmes: 0,
  personnesConfirmees: 0,
  personnesDeduites: 0,
  regles: 0,
  missions: 0,
  habitudes: 0,
  evenements: 0,
  jeuTours: 0,
  jeuTrompes: 0,
  validations: 0,
  sansRetouche: 0,
};
