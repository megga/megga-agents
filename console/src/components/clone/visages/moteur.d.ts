import type { Mascotte } from "@/lib/clone-premiers-pas";

// Le contrat de moteur.js : ce que la console en utilise.

type Point = readonly [number, number];

/** Les mesures d'une mascotte. Le dessin les lit toutes ; le reste du logiciel, celles-ci, dans l'unité du dessin. */
export type Mesures = {
  /** Le carré que montre l'image fixe : son coin et son côté. */
  readonly carre: readonly [number, number, number];
  /** Le centre des yeux, à gauche et à droite de l'image. */
  readonly centres: { readonly G: Point; readonly D: Point };
  /** Où on la touche : l'axe du visage, le bas de ce qui se dresse sur la tête, le rayon d'un œil. */
  readonly touche: { readonly axe: number; readonly haut: number; readonly oeil: number };
  /** L'œil qu'elle ferme d'un clin d'œil ; le droit à défaut. */
  readonly clin?: "G" | "D";
};

/** Un visage à un instant : la tête en radians, le regard, et les parts du visage de 0 à 1 (les yeux : 0 fermés, 1 ouverts). */
export type Etat = {
  lacet: number;
  tangage: number;
  roulis: number;
  bougeX: number;
  bougeY: number;
  regardX: number;
  regardY: number;
  ouvG: number;
  ouvD: number;
  basG: number;
  basD: number;
  sourire: number;
  coin: number;
  rond: number;
  grand: number;
  pli: number;
  iris: number;
  pupille: number;
  conv: number;
  tigeG: number;
  tigeD: number;
};

export type Humeur = "neutre" | "dort" | "pense";
/** Une réaction, quand on le touche. */
export type Geste = "rire" | "clin" | "curieux" | "timide" | "surpris" | "coucou" | "malin";
/** Ce que l'écran lui fait vivre. */
export type Scene = "bonjour" | "repond" | "eblouit" | "nuit";

/** L'esprit d'un visage : à chaque pas de temps, l'état à dessiner. Tout part de la position du moment, à tout instant. */
export type Esprit = {
  humeur: Humeur;
  /** Vrai quand rien ne bouge : rien n'est à redessiner. */
  readonly calme: boolean;
  /** Dans combien de secondes il bougera de lui-même. */
  readonly reveil: number;
  /** Une réaction : celle demandée, sinon une autre que les trois dernières. */
  reagir(geste?: Geste): Geste;
  jouer(scene: Scene): void;
  /** On le touche : ce qui se dresse recule, l'œil se ferme, sinon il réagit ; `cote` : -1 à gauche de l'image, 1 à droite. */
  toucher(ou?: "tige" | "oeil", cote?: -1 | 1): void;
  /** Regarder un point, en parts de la distance où le regard porte ; `force` de 0 à 1. */
  regarder(x: number, y: number, force?: number): void;
  oublier(): void;
  clignoter(): void;
  /** Un regard de quelques instants, en secondes. */
  regardVers(x: number, y: number, duree: number): void;
  /** Le temps passé sans rien dessiner, en secondes. */
  saute(secondes: number): void;
  /** `vif` : il vit pleinement, sinon il ne fait que ce qu'on lui demande ; `lent` : personne n'est là depuis un moment. */
  avance(secondes: number, vif: boolean, lent?: boolean): Etat;
};

export const Visage: {
  /** Les mesures d'une mascotte et l'adresse de son image, chargée au premier visage qui en a besoin. */
  ajouter(nom: Mascotte, mesures: Mesures, image: string): void;
  /** Prête à dessiner ? Sinon, et sauf `lancer` faux, ce qui manque se prépare sans faire attendre la page. */
  prete(nom: Mascotte, lancer?: boolean): boolean;
  /** Vrai quand elle ne pourra pas être dessinée : l'image fixe reste. */
  echec(nom: Mascotte): boolean;
  mesures(nom: Mascotte): Mesures | undefined;
  /** Le débord du dessin autour d'une image de cette largeur, en points entiers. */
  bord(largeur: number): number;
  /** Une image sur sa toile de `cote` points d'écran ; `debord` : la part de l'image de chaque côté. Faux : rien n'est dessiné. */
  dessiner(ctx: CanvasRenderingContext2D, nom: Mascotte, etat: Etat, cote: number, debord?: number): boolean;
  /** Rendre la carte graphique. */
  fermer(): void;
  esprit(o?: { hasard?: () => number; portee?: number; clin?: "G" | "D" }): Esprit;
  readonly NEUTRE: Readonly<Etat>;
};
