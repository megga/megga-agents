// Le contrat de moteur.js : ce que la console en utilise. Un seul moteur pour les huit ; mascottes/donnees/ lui donne chacune.

/**
 * Les bras dessinés ; « presente » et « menton » : le bras à droite de l'écran seulement, « coucou » : celui de gauche. Les
 * autres sont à une mascotte ; BRAS_DE (tests/nilo.test.ts) dit lesquels, et de quel côté.
 */
export type NomBras =
  | "ventre" | "long" | "paumes" | "coucou" | "presente" | "menton" | "T"
  | "ouvert" | "serre" | "sousmenton" | "paumesbas" | "ouverte"
  | "mi" | "pouce" | "salut" | "poing" | "poitrine" | "frottehaut" | "frottebas"
  | "leves" | "doigt" | "coeur" | "croise" | "hanches" | "applaudit"
  | "gros" | "gratte" | "voix" | "reverence"
  | "oreille" | "joues" | "jointes" | "conque" | "tenues" | "couvre" | "porte"
  | "demi" | "dos" | "joint" | "hanche" | "balaie" | "meche" | "vague"
  | "approche" | "poings" | "nuque" | "ballants";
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
  /** La bouche ronde de la surprise. */
  readonly rond?: number;
  readonly basG?: number;
  readonly basD?: number;
  readonly ouvG?: number;
  readonly ouvD?: number;
  readonly tigeG?: number;
  readonly tigeD?: number;
  readonly etend?: number;
  /** Le buste qui penche (radians), le bassin qui glisse (unités du dessin) : le corps suit la tête. */
  readonly torse?: number;
  readonly bassin?: number;
  /** Le front : 1 sévère, -1 désolé (Brio, Lumo, Ouma). */
  readonly fronce?: number;
  /** Les mains jointes se frottent ou se pressent, tant de fois par seconde (Brio, Tilo) ; elles tambourinent, ou grattent (Ouma). */
  readonly bat?: number | "tambour" | "gratte";
  /** La boucle ou la mèche : dressée au-dessous de zéro, retombée au-dessus (Lumo, Tilo) ; les yeux qui rient, plus ou moins. */
  readonly boucle?: number;
  readonly joie?: number;
  /** La queue (Zephi) : son côté, vers la gauche de l'écran au-dessous de zéro ; sa pointe, qui se referme ; la force de son ondulation. */
  readonly queue?: number;
  readonly enroule?: number;
  readonly onde?: number;
  /** Une expression entière ; `net` : aucun clignement pendant ce temps. */
  readonly e?: "contente" | "clin" | "rire";
  readonly net?: 1;
  /** Un clignement, un hochement (sa force), au début du temps. */
  readonly cligne?: 1;
  readonly oui?: number;
};
/** Des poses datées en secondes ; le dernier instant, seul, est la fin. */
export type Jeu = readonly (readonly [number, Pose] | readonly [number])[];

/** Une posture de tout le corps : penchée, en retrait, affaissée… « flotte » est à Zephi. */
export type NomPosture = "penche" | "recule" | "affaisse" | "hausse" | "incline" | "flotte";
/** Des postures datées en secondes : le nom, le côté (1 : la droite de l'écran), la force ; la seconde seule, elle se redresse. */
export type Corps = readonly (readonly [number, NomPosture, -1 | 1, number] | readonly [number])[];

/** Le visage et le corps à un instant ; les yeux de 0 (fermés) à 1. */
export type Etat = { ouvG: number; ouvD: number; lacet: number; tangage: number; roulis: number; brasG: readonly number[]; brasD: readonly number[] };
/** Le cadre dans l'unité du dessin : son coin et sa largeur. */
export type Vue = { x: number; y: number; l: number };

export type Esprit = {
  /** Jouer des gestes, depuis la position du moment. */
  jouer(o: { jeu: Jeu; corps?: Corps; avant?: number }): void;
  /** On le touche : l'antenne recule, l'œil se ferme, la queue s'enroule (Zephi), sinon il hoche la tête ; `cote` : -1 à gauche de l'écran, 1 à droite. */
  toucher(ou?: "tige" | "oeil" | "queue", cote?: -1 | 1): void;
  /** Plus rien ne bouge que le souffle : trente images par seconde suffisent. */
  readonly calme?: boolean;
  avance(dt: number): Etat;
};

export type Moteur = {
  /** Rejette si l'image n'arrive pas ; `fermer` l'arrête en chemin. */
  charger(src: string): Promise<void>;
  /** Vrai quand la carte graphique peut la dessiner ; faux : l'image fixe (`secours`). Rejette si le navigateur la reprend en chemin. */
  preparer(): Promise<boolean>;
  fermer(): void;
  /** Elle peut dessiner : préparée, et le navigateur ne lui a pas repris la carte graphique. */
  ouvert(): boolean;
  dessiner(ctx: CanvasRenderingContext2D, etat: Etat, l: number, h: number, o: { vue: Vue }): boolean;
  esprit(o?: { hasard?: () => number; eveil?: boolean }): Esprit;
  set secours(image: HTMLImageElement);
};

/** Une mascotte, d'après ses mesures et sa fiche (mascottes/donnees/). */
export const Mascotte: (donnees: object) => Moteur;
