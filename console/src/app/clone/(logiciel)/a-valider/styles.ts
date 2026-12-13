// Les mesures de la planche À valider de la toile (app.css : .titre, .btn, .btn2, et la règle « Boutons aux mesures du site ») qui servent à
// plus d'un endroit de l'écran, la page serveur comprise.

/** Le titre de l'écran (.titre) : 28 px, 12 px de retrait ; au téléphone 24 px, 4 px. */
export const TITRE_A_VALIDER =
  "m-0 mb-4 ml-3 text-[28px] leading-[35px] font-medium tracking-[-0.84px] text-c-texte @max-[700px]:mt-1 @max-[700px]:mb-3 @max-[700px]:ml-1 @max-[700px]:text-[24px] @max-[700px]:leading-[30px]";

/** Le bouton du geste (.btn, aux mesures du site : 36 px, 12 px de côté) : le bleu, sans survol ; au téléphone, les boutons se partagent la largeur. */
export const BTN =
  "inline-flex h-9 flex-none items-center justify-center rounded-[40px] border-0 bg-c-accent px-3 text-[14px] font-medium whitespace-nowrap text-white @max-[700px]:flex-1";

/** Le bouton second (.btn2, 36 px) : le gris des champs, plus marqué au survol. */
export const BTN2 =
  "inline-flex h-9 flex-none items-center justify-center rounded-[40px] border-0 bg-c-champ px-3 text-[14px] font-medium whitespace-nowrap text-c-texte transition-colors hover:bg-c-champ-survol @max-[700px]:flex-1";
