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
import sceneNilo4 from "./images/scene-nilo-4.webp";
import sceneNilo5 from "./images/scene-nilo-5.webp";
import sceneNilo6 from "./images/scene-nilo-6.webp";
import sceneMimo2 from "./images/scene-mimo-2.webp";
import sceneMimo3 from "./images/scene-mimo-3.webp";
import sceneMimo4 from "./images/scene-mimo-4.webp";
import sceneMimo5 from "./images/scene-mimo-5.webp";
import sceneMimo6 from "./images/scene-mimo-6.webp";
import sceneLumo2 from "./images/scene-lumo-2.webp";
import sceneLumo3 from "./images/scene-lumo-3.webp";
import sceneLumo4 from "./images/scene-lumo-4.webp";
import sceneLumo5 from "./images/scene-lumo-5.webp";
import sceneLumo6 from "./images/scene-lumo-6.webp";
import sceneBrio2 from "./images/scene-brio-2.webp";
import sceneBrio3 from "./images/scene-brio-3.webp";
import sceneBrio4 from "./images/scene-brio-4.webp";
import sceneBrio5 from "./images/scene-brio-5.webp";
import sceneBrio6 from "./images/scene-brio-6.webp";
import sceneKumo2 from "./images/scene-kumo-2.webp";
import sceneKumo3 from "./images/scene-kumo-3.webp";
import sceneKumo4 from "./images/scene-kumo-4.webp";
import sceneKumo5 from "./images/scene-kumo-5.webp";
import sceneKumo6 from "./images/scene-kumo-6.webp";
import sceneTilo2 from "./images/scene-tilo-2.webp";
import sceneTilo3 from "./images/scene-tilo-3.webp";
import sceneTilo4 from "./images/scene-tilo-4.webp";
import sceneTilo5 from "./images/scene-tilo-5.webp";
import sceneTilo6 from "./images/scene-tilo-6.webp";
import sceneOuma2 from "./images/scene-ouma-2.webp";
import sceneOuma3 from "./images/scene-ouma-3.webp";
import sceneOuma4 from "./images/scene-ouma-4.webp";
import sceneOuma5 from "./images/scene-ouma-5.webp";
import sceneOuma6 from "./images/scene-ouma-6.webp";
import sceneZephi2 from "./images/scene-zephi-2.webp";
import sceneZephi3 from "./images/scene-zephi-3.webp";
import sceneZephi4 from "./images/scene-zephi-4.webp";
import sceneZephi5 from "./images/scene-zephi-5.webp";
import sceneZephi6 from "./images/scene-zephi-6.webp";
import sceneNilo7 from "./images/scene-nilo-7.webp";
import sceneNilo8 from "./images/scene-nilo-8.webp";
import sceneMimo7 from "./images/scene-mimo-7.webp";
import sceneMimo8 from "./images/scene-mimo-8.webp";
import sceneLumo7 from "./images/scene-lumo-7.webp";
import sceneLumo8 from "./images/scene-lumo-8.webp";
import sceneBrio7 from "./images/scene-brio-7.webp";
import sceneBrio8 from "./images/scene-brio-8.webp";
import sceneKumo7 from "./images/scene-kumo-7.webp";
import sceneKumo8 from "./images/scene-kumo-8.webp";
import sceneTilo7 from "./images/scene-tilo-7.webp";
import sceneTilo8 from "./images/scene-tilo-8.webp";
import sceneOuma7 from "./images/scene-ouma-7.webp";
import sceneOuma8 from "./images/scene-ouma-8.webp";
import sceneZephi7 from "./images/scene-zephi-7.webp";
import sceneZephi8 from "./images/scene-zephi-8.webp";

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
    4: { image: sceneNilo4, ordi: { l: 164, t: -190, d: "36px", socle: 196 }, tel: { l: 105, t: -121, d: "23px", socle: 125 } },
    5: { image: sceneNilo5, ordi: { l: 240, t: -174, d: "10px", socle: 182 }, tel: { l: 153, t: -111, d: "6px", socle: 116 } },
    6: { image: sceneNilo6, ordi: { l: 300, t: -266, d: "10px", socle: 274 }, tel: { l: 192, t: -170, d: "6px", socle: 175 } },
  },
  Mimo: {
    2: { image: sceneMimo2, ordi: { l: 356, t: -275, d: "-6px", socle: 284 }, tel: { l: 228, t: -176, d: "-4px", socle: 182 } },
    3: { image: sceneMimo3, ordi: { l: 330, t: -227, d: "-6px", socle: 236 }, tel: { l: 211, t: -145, d: "-4px", socle: 151 } },
    4: { image: sceneMimo4, ordi: { l: 260, t: -179, d: "36px", socle: 196 }, tel: { l: 166, t: -114, d: "23px", socle: 125 } },
    5: { image: sceneMimo5, ordi: { l: 280, t: -198, d: "10px", socle: 206 }, tel: { l: 179, t: -127, d: "6px", socle: 132 } },
    6: { image: sceneMimo6, ordi: { l: 300, t: -262, d: "10px", socle: 270 }, tel: { l: 192, t: -167, d: "6px", socle: 173 } },
  },
  Lumo: {
    2: { image: sceneLumo2, ordi: { l: 356, t: -332, d: "-6px", socle: 340 }, tel: { l: 228, t: -212, d: "-4px", socle: 217 } },
    3: { image: sceneLumo3, ordi: { l: 300, t: -288, d: "-6px", socle: 280, carte: 72, haut: 71 }, tel: { l: 192, t: -184, d: "-4px", socle: 179, carte: 46, haut: 45 } },
    4: { image: sceneLumo4, ordi: { l: 168, t: -200, d: "36px", socle: 206 }, tel: { l: 107, t: -128, d: "23px", socle: 132 } },
    5: { image: sceneLumo5, ordi: { l: 300, t: -173, d: "10px", socle: 182 }, tel: { l: 192, t: -111, d: "6px", socle: 116 } },
    6: { image: sceneLumo6, ordi: { l: 260, t: -292, d: "10px", socle: 300 }, tel: { l: 166, t: -187, d: "6px", socle: 192 } },
  },
  Brio: {
    2: { image: sceneBrio2, ordi: { l: 330, t: -277, d: "-6px", socle: 285 }, tel: { l: 211, t: -177, d: "-4px", socle: 182 } },
    3: { image: sceneBrio3, ordi: { l: 310, t: -287, d: "-6px", socle: 295 }, tel: { l: 198, t: -183, d: "-4px", socle: 189 } },
    4: { image: sceneBrio4, ordi: { l: 260, t: -187, d: "36px", socle: 196 }, tel: { l: 166, t: -120, d: "23px", socle: 125 } },
    5: { image: sceneBrio5, ordi: { l: 210, t: -208, d: "10px", socle: 216, carte: 56, haut: 55 }, tel: { l: 134, t: -133, d: "6px", socle: 138, carte: 36, haut: 35 } },
    6: { image: sceneBrio6, ordi: { l: 280, t: -249, d: "10px", socle: 257 }, tel: { l: 179, t: -159, d: "6px", socle: 164 } },
  },
  Kumo: {
    2: { image: sceneKumo2, ordi: { l: 215, t: -299, d: "14px", socle: 307 }, tel: { l: 137, t: -191, d: "9px", socle: 196 } },
    3: { image: sceneKumo3, ordi: { l: 190, t: -240, d: "14px", socle: 248 }, tel: { l: 121, t: -153, d: "9px", socle: 159 } },
    4: { image: sceneKumo4, ordi: { l: 185, t: -198, d: "36px", socle: 206 }, tel: { l: 118, t: -127, d: "23px", socle: 132 } },
    5: { image: sceneKumo5, ordi: { l: 230, t: -230, d: "10px", socle: 238 }, tel: { l: 147, t: -147, d: "6px", socle: 152 } },
    6: { image: sceneKumo6, ordi: { l: 280, t: -205, d: "auto", g: "calc(50% - 140px)", socle: 213 }, tel: { l: 179, t: -131, d: "auto", g: "calc(50% - 90px)", socle: 136 } },
  },
  Tilo: {
    2: { image: sceneTilo2, ordi: { l: 220, t: -295, d: "14px", socle: 303 }, tel: { l: 141, t: -189, d: "9px", socle: 194 } },
    3: { image: sceneTilo3, ordi: { l: 320, t: -155, d: "auto", g: "calc(50% - 160px)", socle: 163 }, tel: { l: 205, t: -99, d: "auto", g: "calc(50% - 102px)", socle: 104 } },
    4: { image: sceneTilo4, ordi: { l: 230, t: -222, d: "36px", socle: 230 }, tel: { l: 147, t: -142, d: "23px", socle: 147 } },
    5: { image: sceneTilo5, ordi: { l: 250, t: -258, d: "10px", socle: 266 }, tel: { l: 160, t: -165, d: "6px", socle: 170 } },
    6: { image: sceneTilo6, ordi: { l: 200, t: -288, d: "10px", socle: 296 }, tel: { l: 128, t: -184, d: "6px", socle: 189 } },
  },
  Ouma: {
    2: { image: sceneOuma2, ordi: { l: 260, t: -164, d: "14px", socle: 172, carte: 84, haut: 83 }, tel: { l: 166, t: -105, d: "9px", socle: 110, carte: 54, haut: 53 } },
    3: { image: sceneOuma3, ordi: { l: 300, t: -220, d: "14px", socle: 228 }, tel: { l: 192, t: -141, d: "9px", socle: 146 } },
    4: { image: sceneOuma4, ordi: { l: 240, t: -234, d: "36px", socle: 242 }, tel: { l: 153, t: -150, d: "23px", socle: 155 } },
    5: { image: sceneOuma5, ordi: { l: 260, t: -173, d: "10px", socle: 181, carte: 84, haut: 83 }, tel: { l: 166, t: -111, d: "6px", socle: 116, carte: 54, haut: 53 } },
    6: { image: sceneOuma6, ordi: { l: 180, t: -176, d: "30px", socle: 184, carte: 104, haut: 103 }, tel: { l: 115, t: -113, d: "19px", socle: 118, carte: 66, haut: 66 } },
  },
  Zephi: {
    2: { image: sceneZephi2, ordi: { l: 480, t: -151, d: "auto", g: "-58px", socle: 159 }, tel: { l: 260, t: -82, d: "auto", g: "-26px", socle: 90 } },
    3: { image: sceneZephi3, ordi: { l: 600, t: -254, d: "auto", g: "13px", socle: 262 }, tel: { l: 384, t: -162, d: "auto", g: "8px", socle: 167 } },
    4: { image: sceneZephi4, ordi: { l: 380, t: -215, d: "36px", socle: 223 }, tel: { l: 243, t: -137, d: "23px", socle: 143 } },
    5: { image: sceneZephi5, ordi: { l: 320, t: -221, d: "-12px", socle: 229 }, tel: { l: 205, t: -141, d: "-8px", socle: 146 } },
    6: { image: sceneZephi6, ordi: { l: 170, t: -293, d: "24px", socle: 301 }, tel: { l: 109, t: -187, d: "15px", socle: 192 } },
  },
};

/**
 * L'écran 7 (le clone se construit) : la scène au-dessus de la carte, centrée sur elle sauf exception (Zephi s'étire à côté
 * de la carte, à droite ; sur téléphone, au-dessus), et la marge qu'elle demande au-dessus de la carte.
 */
export type Pose7 = { l: number; t: number; g: string; d: string; centre: boolean; socle: number };
export const SCENES_7: Record<Mascotte, { image: StaticImageData; ordi: Pose7; tel: Pose7 }> = {
  Nilo: { image: sceneNilo7, ordi: { l: 320, t: -282, g: "50%", d: "auto", centre: true, socle: 290 }, tel: { l: 205, t: -180, g: "50%", d: "auto", centre: true, socle: 185 } },
  Mimo: { image: sceneMimo7, ordi: { l: 320, t: -316, g: "50%", d: "auto", centre: true, socle: 322 }, tel: { l: 205, t: -202, g: "50%", d: "auto", centre: true, socle: 206 } },
  Lumo: { image: sceneLumo7, ordi: { l: 230, t: -284, g: "50%", d: "auto", centre: true, socle: 292 }, tel: { l: 147, t: -182, g: "50%", d: "auto", centre: true, socle: 187 } },
  Brio: { image: sceneBrio7, ordi: { l: 330, t: -242, g: "50%", d: "auto", centre: true, socle: 292 }, tel: { l: 211, t: -155, g: "50%", d: "auto", centre: true, socle: 187 } },
  Kumo: { image: sceneKumo7, ordi: { l: 300, t: -290, g: "50%", d: "auto", centre: true, socle: 298 }, tel: { l: 192, t: -185, g: "50%", d: "auto", centre: true, socle: 191 } },
  Tilo: { image: sceneTilo7, ordi: { l: 190, t: -315, g: "50%", d: "auto", centre: true, socle: 322 }, tel: { l: 121, t: -201, g: "50%", d: "auto", centre: true, socle: 206 } },
  Ouma: { image: sceneOuma7, ordi: { l: 230, t: -154, g: "60%", d: "auto", centre: true, socle: 160 }, tel: { l: 147, t: -98, g: "60%", d: "auto", centre: true, socle: 102 } },
  Zephi: { image: sceneZephi7, ordi: { l: 180, t: -40, g: "calc(100% + 16px)", d: "auto", centre: false, socle: 0 }, tel: { l: 100, t: -222, g: "auto", d: "14px", centre: false, socle: 230 } },
};

/** L'écran 8 (votre clone est prêt) : la scène au-dessus du titre, de hauteur fixe, et son décalage à gauche. */
export const SCENES_8: Record<Mascotte, { image: StaticImageData; ordi: number; tel: number }> = {
  Nilo: { image: sceneNilo8, ordi: -18, tel: -12 },
  Mimo: { image: sceneMimo8, ordi: -18, tel: -12 },
  Lumo: { image: sceneLumo8, ordi: -18, tel: -12 },
  Brio: { image: sceneBrio8, ordi: -18, tel: -12 },
  Kumo: { image: sceneKumo8, ordi: -24, tel: -15 },
  Tilo: { image: sceneTilo8, ordi: -10, tel: -6 },
  Ouma: { image: sceneOuma8, ordi: -24, tel: -15 },
  Zephi: { image: sceneZephi8, ordi: -20, tel: -13 },
};
