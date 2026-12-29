// Les classes du logiciel du titulaire, prises de la toile « Logiciel du clone » (app.css, Reglages, Main) et lues par les
// pages serveur comme par les écrans du navigateur (un module sans « use client »). Les couleurs viennent de la palette
// .logiciel-clone (globals.css) : jamais de couleur en dur ici.

import type { HabitsCompte } from "@/components/compte/habits";

/** Le bouton plein, aux mesures communes (36 px, 12 px de côté, 10 px d'arrondi, Poppins 500 en 14 px) : toujours bleu (Q15). */
export const BOUTON =
  "inline-flex h-9 flex-none items-center justify-center gap-1.5 rounded-[10px] border-0 bg-c-accent px-3 text-[14px] font-medium whitespace-nowrap text-white no-underline transition-colors hover:bg-c-accent-survol disabled:bg-eteint-fond disabled:text-eteint-texte";
/** Le bouton second (la toile, .btn2) : blanc au trait fin en clair, le gris des champs en Graphite. */
export const BOUTON2 =
  "inline-flex h-9 flex-none items-center justify-center gap-1.5 rounded-[10px] border-0 bg-c-btn2 px-3 text-[14px] font-medium whitespace-nowrap text-c-texte no-underline shadow-[inset_0_0_0_var(--fin)_var(--c-btn2-trait)] transition-colors hover:bg-c-btn2-survol disabled:bg-eteint-fond disabled:text-eteint-texte disabled:shadow-none aria-disabled:shadow-none";
/** Le bouton second dans une fenêtre ou une carte (« Annuler », « Copier ») : le même (la toile, .fen .btn2). */
export const BOUTON2_FEN = BOUTON2;
/** Un bloc creux où se pose un bouton second : il y prend le fond des cartes, le sien s'y perdrait en Graphite. */
export const CREUX = "bg-c-creux [--c-btn2:var(--c-carte)]";

/** Des choix qui glissent (la toile, .glisse) : le cadre gris de 36 px, la pastille qui glisse sous le choix, un choix. */
export const BASCULE = "relative grid auto-cols-fr grid-flow-col rounded-[12px] bg-c-bascule p-[3px]";
export const BASCULE_PASTILLE =
  "absolute inset-y-[3px] left-[3px] rounded-[9px] bg-c-bascule-pastille transition-transform duration-[350ms] ease-[cubic-bezier(.34,1.3,.64,1)] motion-reduce:transition-none";
export const basculeChoix = (choisi: boolean) =>
  `relative z-[1] inline-flex h-[30px] items-center justify-center gap-2 rounded-[9px] border-0 bg-transparent px-3 text-[14px] whitespace-nowrap transition-colors duration-[250ms] ${choisi ? "font-medium text-c-texte" : "font-normal text-c-texte-2 hover:text-c-texte"}`;

/** Une carte d'écran (la toile, .r-carte : un aplat, sans liseré). */
export const CARTE = "flex flex-col gap-3 rounded-[18px] bg-c-carte p-4 text-c-texte @max-[700px]:p-3.5";
/** Le titre d'une carte. */
export const TITRE_BLOC = "m-0 text-[16px] leading-[22px] font-medium text-c-texte";
/** Un champ dans une carte (la toile, .r-champ) : creux, sans liseré ; un léger trait au clavier seulement. */
export const CHAMP =
  "h-11 rounded-[10px] border-0 bg-c-creux px-3.5 text-[14.5px] text-c-texte shadow-none placeholder:text-c-texte-3 focus-visible:ring-0 focus-visible:shadow-[inset_0_0_0_var(--fin)_var(--c-texte-3)]";
/** L'étiquette d'un champ. */
export const ETIQUETTE = "text-[13px] leading-[18px] font-medium text-c-texte-2";

/**
 * La pastille d'une carte posée dans une bulle du clone (la toile, .cx-carte et .ro-carte) : pleine, son encre mêlée à la bulle
 * pleine sous elle (`--c-bulle`, posée par MessageClone). `--c-pastille-pleine` reste lisible dans la carte, pour ses survols.
 */
export const PASTILLE =
  "[--c-pastille-pleine:color-mix(in_srgb,var(--c-pastille)_var(--c-mix-pastille),var(--c-bulle,var(--c-fond)))] bg-[var(--c-pastille-pleine)]";

/** Le fil de la conversation qui défile, et sa colonne. */
export const FIL =
  "min-h-0 flex-1 overflow-y-auto px-6 pt-10 pb-4 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] @max-[700px]:px-4 @max-[700px]:pt-2 @max-[700px]:pb-3";
export const COLONNE = "mx-auto flex max-w-[720px] flex-col gap-[22px] @max-[700px]:gap-[18px]";

/**
 * Les Réglages (la toile, Reglages : .r-groupe, .r-carte, .r-ligne, .r-txt, .r-petit) : un groupe et son titre, sa carte, une
 * ligne. « r-ligne » et « r-txt », sans style, sont les noms de la planche : la recherche y trouve la ligne qu'elle fait ressortir.
 */
export const GROUPE = "flex w-full flex-col gap-2";
export const GROUPE_TITRE = "m-0 ml-3.5 text-[13px] leading-[18px] font-medium text-c-texte-3";
export const R_CARTE = "flex flex-col gap-0.5 rounded-[18px] bg-c-carte p-1.5 text-c-texte";
export const R_LIGNE = "r-ligne flex min-h-14 flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-xl py-2 pr-2.5 pl-3";
export const R_TXT = "r-txt flex min-w-0 flex-1 flex-col text-[14.5px] leading-[21px] text-c-texte";
export const R_VAL = "text-[13px] leading-[19px] text-c-texte-2";
/** Le petit bouton d'une ligne : gris ; plein (le bleu) ; rouge (le texte d'un geste qui détruit). */
const PETIT = "inline-flex h-9 flex-none items-center justify-center gap-1.5 rounded-[10px] border-0 bg-c-creux px-3 text-[14px] font-medium whitespace-nowrap no-underline hover:bg-c-survol disabled:bg-eteint-fond disabled:text-eteint-texte";
export const R_PETIT = `${PETIT} text-c-texte`;
export const R_PETIT_ROUGE = `${PETIT} text-c-rouge`;

/** Une fenêtre (la toile, .fen : 400 px, sans liseré), son titre, la rangée de ses actions (Annuler et le geste à droite). */
export const FENETRE_BASE = "flex w-[calc(100%-32px)] flex-col gap-[22px] rounded-2xl p-7 text-[15px] leading-6";
export const TITRE_FENETRE = "m-0 pr-0 text-[22px] leading-7 font-medium tracking-[-0.6px] text-balance text-c-texte";
export const ACTIONS_FENETRE = "flex flex-wrap-reverse items-center justify-end gap-2.5";

/** L'habit, dans le logiciel, des gestes du compte qu'il partage avec la console (clés d'accès, double authentification, preuve). */
export const HABITS_COMPTE: HabitsCompte = {
  cadre: `${CARTE} min-w-0`,
  titre: TITRE_BLOC,
  etiquette: ETIQUETTE,
  champ: CHAMP,
  bouton: BOUTON,
  bouton2: BOUTON2_FEN,
  petit: R_PETIT,
  lien: "font-medium text-c-texte hover:underline",
  // Sans fond, comme les appareils : ses boutons et son champ sont creux.
  ligne: "flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-2.5",
  codes: "m-0 grid max-w-[360px] list-none grid-cols-2 gap-x-4 gap-y-1.5 rounded-xl bg-c-creux p-4 font-mono text-[14px] text-c-texte select-all",
  fenetre: `${FENETRE_BASE} max-w-[400px] sm:max-w-[400px]`,
  titreFenetre: TITRE_FENETRE,
  bas: ACTIONS_FENETRE,
  // La fenêtre de la preuve, d'après la toile (.c-bento, .c-bento-sous, .c-otp, .c-meth, .c-autre).
  // Plus haute que l'écran (un téléphone couché), elle défile, en hauteur seulement (l'étape glisse depuis la droite).
  fenetrePreuve: "flex max-h-[calc(100dvh-2rem)] w-[calc(100%-32px)] max-w-[440px] flex-col gap-3 overflow-x-hidden overflow-y-auto rounded-[26px] p-[26px] text-[15px] leading-6 sm:max-w-[440px]",
  sous: "m-0 -mt-1.5 mb-0.5 min-h-5 text-[14px] leading-5 text-c-texte-2 [overflow-wrap:anywhere]",
  champCode:
    "h-[58px] w-full rounded-[10px] border-0 bg-c-creux pl-[0.5em] text-center text-[26px] leading-none font-medium tracking-[0.5em] text-c-texte outline-none aria-invalid:shadow-[inset_0_0_0_var(--fin)_var(--color-c-rouge)]",
  // La ligne qui attend la clé (aria-busy) garde le fond du survol.
  methode:
    "flex min-h-[68px] w-full items-center gap-3.5 rounded-[18px] border-0 bg-c-creux px-3.5 py-3 text-left text-c-texte transition-[background-color,scale] duration-200 hover:bg-c-survol active:scale-[0.985] aria-busy:cursor-default aria-busy:bg-c-survol",
  methodeSous: "min-h-[18px] text-[13px] leading-[18px] font-normal text-c-texte-2 [overflow-wrap:anywhere]",
  chevron: "text-c-texte-3",
  autre: "mr-auto h-9 border-0 bg-transparent px-0.5 text-[14px] font-medium whitespace-nowrap text-c-texte-2 hover:text-c-texte",
  erreur: "m-0 text-[14px] leading-5 text-c-rouge",
};
