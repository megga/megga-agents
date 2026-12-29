// Le contrat de moteur.js : ce que la console en utilise.

/** Les bras dessinés ; « presente » et « menton » : le bras à droite de l'écran seulement, « coucou » : celui de gauche. */
export type NomBras = "ventre" | "long" | "leves" | "paumes" | "coucou" | "presente" | "menton";
/** Une pose de bras, seule ou décalée de quelques degrés (épaule, coude, main, doigts). */
export type Bras = NomBras | readonly [NomBras, ...number[]];

/**
 * Un temps du jeu : ce qui change, le reste revient au repos. Les angles en radians (lacet : vers la droite de l'écran ;
 * tangage : vers le bas), le regard (rx, ry) et les parts du visage de 0 à 1.
 */
export type Pose = {
  readonly G?: Bras;
  readonly D?: Bras;
  /** La main levée salue. */
  readonly va?: 1;
  readonly lacet?: number;
  readonly tangage?: number;
  readonly roulis?: number;
  readonly rx?: number;
  readonly ry?: number;
  readonly sourire?: number;
  readonly coin?: number;
  readonly moue?: number;
  readonly grand?: number;
  readonly joie?: number;
  readonly basG?: number;
  readonly basD?: number;
  readonly ouvG?: number;
  readonly ouvD?: number;
  readonly tigeG?: number;
  readonly tigeD?: number;
  readonly etend?: number;
  readonly e?: "contente" | "surprise";
  /** Un clignement, un hochement (sa force), au début du temps. */
  readonly cligne?: 1;
  readonly oui?: number;
};
/** Des poses datées en secondes ; le dernier instant, seul, est la fin. */
export type Jeu = readonly (readonly [number, Pose] | readonly [number])[];

/** Le visage et le corps à un instant ; les yeux de 0 (fermés) à 1. */
export type Etat = { ouvG: number; ouvD: number; lacet: number; tangage: number; roulis: number; brasG: readonly number[]; brasD: readonly number[] };
/** Le cadre dans l'unité du dessin : son coin et sa largeur. */
export type Vue = { x: number; y: number; l: number };

export type Esprit = {
  /** Jouer des gestes, depuis la position du moment. */
  jouer(o: { jeu: Jeu; avant?: number }): void;
  /** On le touche : l'antenne recule, l'œil se ferme, sinon il hoche la tête ; `cote` : -1 à gauche de l'écran, 1 à droite. */
  toucher(ou?: "tige" | "oeil", cote?: -1 | 1): void;
  avance(dt: number): Etat;
};

export const Nilo: {
  charger(src: string): Promise<void>;
  /** Vrai quand la carte graphique peut le dessiner ; faux : l'image fixe (`secours`). */
  preparer(): Promise<boolean>;
  fermer(): void;
  dessiner(ctx: CanvasRenderingContext2D, etat: Etat, l: number, h: number, o: { vue: Vue }): boolean;
  esprit(o?: { hasard?: () => number; eveil?: boolean }): Esprit;
  set secours(image: HTMLImageElement);
};
