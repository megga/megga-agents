import type { StaticImageData } from "next/image";
import type { Mascotte } from "@/lib/clone-premiers-pas";
import choixBrio from "./images/choix-brio.webp";
import choixKumo from "./images/choix-kumo.webp";
import choixLumo from "./images/choix-lumo.webp";
import choixMimo from "./images/choix-mimo.webp";
import choixNilo from "./images/choix-nilo.webp";
import choixOuma from "./images/choix-ouma.webp";
import choixTilo from "./images/choix-tilo.webp";
import choixZephi from "./images/choix-zephi.webp";

// Les mascottes de l'onboarding, telles que la toile les pose : un visage par mascotte, à l'écran « Votre clone » et dans la
// vignette de la construction. Un avatar importé n'en a pas.

/** Le visage de chaque mascotte. */
export const CHOIX: Record<Mascotte, StaticImageData> = {
  Nilo: choixNilo,
  Mimo: choixMimo,
  Lumo: choixLumo,
  Brio: choixBrio,
  Kumo: choixKumo,
  Tilo: choixTilo,
  Ouma: choixOuma,
  Zephi: choixZephi,
};
