import { Poppins } from "next/font/google";

/**
 * La police du logiciel du clone, pour l'admin seule (l'espace des clients garde la sienne) : une seule définition pour la
 * coquille de la console et l'entrée de l'équipe, chargée une fois.
 */
export const poppins = Poppins({ variable: "--font-poppins", subsets: ["latin"], weight: ["400", "500", "600"] });
