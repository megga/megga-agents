import type { Mascotte } from "@/lib/clone-premiers-pas";
import type { Moteur, Pose } from "../moteur.js";
import type { Gestes, Propres } from "../scenes";

export type Fiche = {
  nom: Mascotte;
  /** Sa taille, Nilo valant 1 : les proportions de la photo de famille. */
  taille: number;
  /** Ce que le bas du panneau coupe d'elle, la part commune valant 1 ; au-dessous de zéro, elle flotte au-dessus du bord. */
  coupe?: number;
  /** Ses mesures dans l'unité de son dessin : son axe, ses pieds, sa hauteur, et celle de ses yeux au-dessus des pieds. */
  axe: number;
  pied: number;
  hauteur: number;
  yeux: number;
  /** Ce qu'un doigt touche, à `u` de l'axe et à la hauteur `y`. */
  touche: (u: number, y: number) => "tige" | "oeil" | "queue" | "corps" | null;
  /** Sa pose quand elle paraît, son geste d'arrivée quand on vient de la choisir, puis son repos : là, elle regarde où elle veut. */
  depart: Pose;
  arrivee: Gestes;
  repos: Pose;
  /** Ce qu'elle joue à sa façon ; pour le reste, les scènes et les gestes communs (scenes.ts). */
  jeu?: Propres;
  /** Le moteur et l'image, demandés seulement quand elle vient. */
  moteur: () => Promise<Moteur>;
  atlas: string;
  secours: string;
};

/** Elle regarde la personne. */
export const NOUS: Pose = { rx: 0, ry: 0 };
