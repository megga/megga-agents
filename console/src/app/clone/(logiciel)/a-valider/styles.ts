// Les mesures de la planche À valider de la toile (app.css : .titre, .btn, .btn2, et la règle « Boutons aux mesures du site ») qui servent à
// plus d'un endroit de l'écran, la page serveur comprise.

import { BOUTON, BOUTON2 } from "@/components/clone/styles";

/** Le titre de l'écran (.titre) : 28 px, 12 px de retrait ; au téléphone 24 px, 4 px. */
export const TITRE_A_VALIDER =
  "m-0 mb-4 ml-3 text-[28px] leading-[35px] font-medium tracking-[-0.84px] text-c-texte @max-[700px]:mt-1 @max-[700px]:mb-3 @max-[700px]:ml-1 @max-[700px]:text-[24px] @max-[700px]:leading-[30px]";

/** Le bouton du geste (.btn) et le bouton second (.btn2) : ceux du logiciel ; au téléphone, ils se partagent la largeur. */
export const BTN = `${BOUTON} @max-[700px]:flex-1`;
export const BTN2 = `${BOUTON2} @max-[700px]:flex-1`;
