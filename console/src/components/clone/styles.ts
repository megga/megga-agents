// Les classes du logiciel du titulaire, prises de la toile « Logiciel du clone » (app.css, Reglages, Main) et lues par les
// pages serveur comme par les écrans du navigateur (un module sans « use client »). Les couleurs viennent de la palette
// .logiciel-clone (globals.css) : jamais de couleur en dur ici.

/** Le bouton plein, aux mesures communes (36 px, 12 px de côté, Poppins 500 en 14 px) : toujours au bleu de la toile (Q15). */
export const BOUTON =
  "inline-flex h-9 flex-none items-center justify-center gap-1.5 rounded-full border-0 bg-c-accent px-3 text-[14px] font-medium whitespace-nowrap text-white no-underline transition-colors hover:bg-[color-mix(in_srgb,var(--c-accent)_86%,#000)] disabled:opacity-40";
/** Le bouton second : le gris des champs, sans liseré. */
export const BOUTON2 =
  "inline-flex h-9 flex-none items-center justify-center gap-1.5 rounded-full border-0 bg-c-champ px-3 text-[14px] font-medium whitespace-nowrap text-c-texte no-underline transition-colors hover:bg-c-champ-survol disabled:opacity-40";
/** Le bouton second dans une fenêtre ou une carte (« Annuler », « Copier ») : un gris d'un ton plus clair que son fond. */
export const BOUTON2_FEN =
  "inline-flex h-9 flex-none items-center justify-center rounded-full border-0 bg-c-champ-5 px-3 text-[14px] font-medium whitespace-nowrap text-c-texte no-underline transition-colors hover:bg-c-trait disabled:opacity-40";

/** Une carte d'écran (la toile, .r-carte : un aplat, sans liseré). */
export const CARTE = "flex flex-col gap-3 rounded-[18px] bg-c-carte p-4 text-c-texte @max-[700px]:p-3.5";
/** Le titre d'une carte. */
export const TITRE_BLOC = "m-0 text-[16px] leading-[22px] font-medium text-c-texte";
/** Un champ dans une carte (la toile, .r-champ) : le fond de la page, sans liseré ; un léger trait au clavier seulement. */
export const CHAMP =
  "h-11 rounded-[10px] border-0 bg-c-fond px-3.5 text-[14.5px] text-c-texte shadow-none placeholder:text-c-texte-3 focus-visible:ring-0 focus-visible:shadow-[inset_0_0_0_1px_var(--c-texte-3)]";
/** L'étiquette d'un champ. */
export const ETIQUETTE = "text-[13px] leading-[18px] font-medium text-c-texte-2";

/** Le fil de la conversation qui défile, sa colonne, et une carte posée dans le fil, alignée sur le texte du clone. */
export const FIL =
  "min-h-0 flex-1 overflow-y-auto px-6 pt-10 pb-4 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] @max-[700px]:px-4 @max-[700px]:pt-2 @max-[700px]:pb-3";
export const COLONNE = "mx-auto flex max-w-[720px] flex-col gap-[22px] @max-[700px]:gap-[18px]";
export const CARTE_FIL = "ml-[42px] flex flex-col gap-3 rounded-[18px] bg-c-carte p-4 text-c-texte @max-[700px]:ml-0 @max-[700px]:p-3.5";
