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
import sceneNilo2 from "./images/scene-nilo-2.webp";
import sceneNilo3 from "./images/scene-nilo-3.webp";
import sceneMimo2 from "./images/scene-mimo-2.webp";
import sceneMimo3 from "./images/scene-mimo-3.webp";
import sceneLumo2 from "./images/scene-lumo-2.webp";
import sceneLumo3 from "./images/scene-lumo-3.webp";
import sceneBrio2 from "./images/scene-brio-2.webp";
import sceneBrio3 from "./images/scene-brio-3.webp";
import sceneKumo2 from "./images/scene-kumo-2.webp";
import sceneKumo3 from "./images/scene-kumo-3.webp";
import sceneTilo2 from "./images/scene-tilo-2.webp";
import sceneTilo3 from "./images/scene-tilo-3.webp";
import sceneOuma2 from "./images/scene-ouma-2.webp";
import sceneOuma3 from "./images/scene-ouma-3.webp";
import sceneZephi2 from "./images/scene-zephi-2.webp";
import sceneZephi3 from "./images/scene-zephi-3.webp";

// Les mascottes de l'onboarding, telles que la toile les pose (« Logiciel du clone », page Onboarding, table MASCOTTES des
// écrans O2 à O8 et T2 à T8) : un visage par mascotte pour le choix de l'écran 1, puis, à chaque question, une scène propre à
// la mascotte choisie (jamais la même pose d'un écran à l'autre), posée sur la carte. Les mesures sont celles de la toile,
// sur ordinateur et sur téléphone (390 de large) : la largeur, le haut et le côté de l'image, la marge au-dessus de la carte
// (socle), et parfois le haut de la carte et de sa flèche de retour quand la scène descend dessus. Un avatar importé n'a pas
// de scène.

/** Où se pose une scène : largeur et haut en pixels, côté droit (et gauche, alors la droite est « auto ») en CSS. */
export type Pose = { l: number; t: number; d: string; g?: string; socle?: number; carte?: number; haut?: number };
export type Scene = { image: StaticImageData; ordi: Pose; tel: Pose };

/** Le visage de chaque mascotte, à l'écran 1. */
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

/** La scène de chaque mascotte, par numéro de question. */
export const SCENES: Record<Mascotte, Partial<Record<number, Scene>>> = {
  Nilo: {
    2: { image: sceneNilo2, ordi: { l: 356, t: -284, d: "-6px", socle: 292 }, tel: { l: 228, t: -182, d: "-4px", socle: 187 } },
    3: { image: sceneNilo3, ordi: { l: 356, t: -164, d: "-6px", socle: 180 }, tel: { l: 228, t: -105, d: "-4px", socle: 115 } },
  },
  Mimo: {
    2: { image: sceneMimo2, ordi: { l: 356, t: -275, d: "-6px", socle: 284 }, tel: { l: 228, t: -176, d: "-4px", socle: 182 } },
    3: { image: sceneMimo3, ordi: { l: 330, t: -227, d: "-6px", socle: 236 }, tel: { l: 211, t: -145, d: "-4px", socle: 151 } },
  },
  Lumo: {
    2: { image: sceneLumo2, ordi: { l: 356, t: -332, d: "-6px", socle: 340 }, tel: { l: 228, t: -212, d: "-4px", socle: 217 } },
    3: { image: sceneLumo3, ordi: { l: 300, t: -288, d: "-6px", socle: 280, carte: 72, haut: 71 }, tel: { l: 192, t: -184, d: "-4px", socle: 179, carte: 46, haut: 45 } },
  },
  Brio: {
    2: { image: sceneBrio2, ordi: { l: 330, t: -277, d: "-6px", socle: 285 }, tel: { l: 211, t: -177, d: "-4px", socle: 182 } },
    3: { image: sceneBrio3, ordi: { l: 310, t: -287, d: "-6px", socle: 295 }, tel: { l: 198, t: -183, d: "-4px", socle: 189 } },
  },
  Kumo: {
    2: { image: sceneKumo2, ordi: { l: 215, t: -299, d: "14px", socle: 307 }, tel: { l: 137, t: -191, d: "9px", socle: 196 } },
    3: { image: sceneKumo3, ordi: { l: 190, t: -240, d: "14px", socle: 248 }, tel: { l: 121, t: -153, d: "9px", socle: 159 } },
  },
  Tilo: {
    2: { image: sceneTilo2, ordi: { l: 220, t: -295, d: "14px", socle: 303 }, tel: { l: 141, t: -189, d: "9px", socle: 194 } },
    3: { image: sceneTilo3, ordi: { l: 320, t: -155, d: "auto", g: "calc(50% - 160px)", socle: 163 }, tel: { l: 205, t: -99, d: "auto", g: "calc(50% - 102px)", socle: 104 } },
  },
  Ouma: {
    2: { image: sceneOuma2, ordi: { l: 260, t: -164, d: "14px", socle: 172, carte: 84, haut: 83 }, tel: { l: 166, t: -105, d: "9px", socle: 110, carte: 54, haut: 53 } },
    3: { image: sceneOuma3, ordi: { l: 300, t: -220, d: "14px", socle: 228 }, tel: { l: 192, t: -141, d: "9px", socle: 146 } },
  },
  Zephi: {
    2: { image: sceneZephi2, ordi: { l: 480, t: -151, d: "auto", g: "-58px", socle: 159 }, tel: { l: 260, t: -82, d: "auto", g: "-26px", socle: 90 } },
    3: { image: sceneZephi3, ordi: { l: 600, t: -254, d: "auto", g: "13px", socle: 262 }, tel: { l: 384, t: -162, d: "auto", g: "8px", socle: 167 } },
  },
};
