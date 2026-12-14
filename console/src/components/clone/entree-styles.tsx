// Les mesures et les couleurs des écrans d'entrée des clients (nouvelle DA, toile « Logiciel du clone », page Connexion) :
// les champs, les boutons et la rangée des actions, communs à la connexion, à la création du clone et aux codes. Les couleurs
// viennent de la palette .entree-clone (globals.css).

/** Le titre de la carte (la toile : Poppins 500, 28 px). */
export const TITRE = "m-0 text-[28px] leading-[35px] font-medium tracking-[-0.84px] text-ink text-balance";
/** L'étiquette d'un champ. */
export const ETIQUETTE = "text-[15px] leading-5 font-medium text-ink";
/** Un champ : la pilule grise de la toile, sans contour ; un léger trait au clavier seulement. */
export const CHAMP =
  "h-[46px] w-full rounded-full border-0 bg-champ px-4 text-[15px] text-ink shadow-none outline-none placeholder:text-faint focus-visible:ring-0 focus-visible:shadow-[inset_0_0_0_var(--fin)_var(--muted)] autofill:shadow-[inset_0_0_0_40px_var(--champ)]";
/**
 * Le champ aux mesures de la toile (.champ) : 15 px à toutes les largeurs (le champ commun passe à 14 px sur un ordinateur), et
 * aucun liseré (la classe « trait » du composant Input l'emportait sur le border-0 du champ commun).
 */
export const CHAMP_15 = `${CHAMP} border-0! md:text-[15px]`;
/** L'étiquette à l'interligne de la toile (.lbl : celui de la police, 22,5 px). */
export const ETIQUETTE_TOILE = `${ETIQUETTE} leading-[22.5px]`;
/** Le champ d'un code : grands chiffres espacés, au milieu. */
export const CODE =
  "h-[52px] w-full rounded-xl border-0 bg-champ pl-[.5em] text-center text-[22px] font-medium tracking-[.5em] text-ink shadow-none outline-none focus-visible:ring-0 focus-visible:shadow-[inset_0_0_0_var(--fin)_var(--muted)]";
/**
 * Le champ d'un code aux mesures de la toile (.code input) : 22 px à toutes les largeurs (le champ commun passe à 14 px sur un
 * ordinateur), 12 px de rayon, et aucun liseré (la classe « trait » du composant Input l'emportait sur le border-0 commun).
 */
export const CODE_TOILE = `${CODE} rounded-[12px] border-0! md:text-[22px]`;
/** Le bouton plein : le bleu ; aux mesures communes (36 px, 12 px de côté, Poppins 500 en 14 px). Au survol, un bleu plein un ton plus sombre (comme le bouton du logiciel), jamais le bleu transparent. */
export const BOUTON = "h-9 rounded-full bg-bleu px-3 text-[14px] font-medium text-on-bleu hover:bg-[color-mix(in_srgb,var(--color-bleu)_86%,#000)] disabled:bg-eteint-fond disabled:text-eteint-texte";
/** Le bouton plein tant qu'il attend (la toile, .btn.off) : le gris des champs, le texte discret. */
export const BOUTON_ETEINT = "h-9 cursor-default rounded-full bg-champ px-3 text-[14px] font-medium text-faint hover:bg-champ active:not-aria-[haspopup]:translate-y-0";
/** Le contour au clavier d'un bouton de la toile (.btn:focus-visible) : clair, là où la règle commune le met en bleu (bleu sur bleu pour « Continuer »). */
export const CONTOUR = "focus-visible:outline-ink";
/**
 * Le contour au clavier d'un bouton fait du composant Button (la toile, .btn:focus-visible : 1 px, clair, à 2 px). Button retire
 * tout contour (outline-none) : sans cette classe, il n'en a aucun au clavier.
 */
export const CONTOUR_BOUTON = `focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-solid ${CONTOUR}`;
/** Le bouton second : le gris des champs. */
export const BOUTON2 = "h-9 rounded-full bg-champ px-3 text-[14px] font-medium text-ink hover:bg-hover disabled:bg-eteint-fond disabled:text-eteint-texte";
/** Le bouton second dans une fenêtre (« Annuler ») : un gris d'un ton plus clair que la fenêtre. */
export const BOUTON2_FEN = "h-9 rounded-full bg-hover px-3 text-[14px] font-medium text-ink hover:bg-line disabled:bg-eteint-fond disabled:text-eteint-texte";
/** Un lien discret, à gauche des boutons. */
export const LIEN = "text-[14px] font-medium text-ink no-underline hover:underline disabled:text-eteint-texte";

/** La rangée des actions : le lien discret à gauche, le bouton à droite (règle de Julien du 27.11.2026). */
export function Actions({ lien, children }: { lien?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap-reverse items-center gap-3">
      {lien && <span className="mr-auto">{lien}</span>}
      <span className="ml-auto flex items-center gap-2.5">{children}</span>
    </div>
  );
}

/**
 * Une erreur sous le formulaire. lien : un mot de la phrase devient un lien (« le support » d'un compte suspendu, vers
 * l'adresse du support ; la toile, O1-Etats), souligné, de la couleur de l'erreur.
 */
export function Erreur({ texte, lien = null }: { texte: string | null; lien?: { mot: string; href: string } | null }) {
  if (!texte) return null;
  const i = lien ? texte.lastIndexOf(lien.mot) : -1;
  return (
    <p role="alert" className="m-0 text-[14px] leading-5 font-medium text-marque">
      {lien && i >= 0 ? (
        <>
          {texte.slice(0, i)}
          <a href={lien.href} className="text-inherit underline underline-offset-[3px]">
            {lien.mot}
          </a>
          {texte.slice(i + lien.mot.length)}
        </>
      ) : (
        texte
      )}
    </p>
  );
}
