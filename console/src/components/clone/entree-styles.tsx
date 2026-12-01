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
/** Le champ d'un code : grands chiffres espacés, au milieu. */
export const CODE =
  "h-[52px] w-full rounded-xl border-0 bg-champ pl-[.5em] text-center text-[22px] font-medium tracking-[.5em] text-ink shadow-none outline-none focus-visible:ring-0 focus-visible:shadow-[inset_0_0_0_var(--fin)_var(--muted)]";
/** Le bouton plein : le bleu ; aux mesures communes (36 px, 12 px de côté, Poppins 500 en 14 px). */
export const BOUTON = "h-9 rounded-full bg-bleu px-3 text-[14px] font-medium text-on-bleu hover:bg-bleu/90 disabled:opacity-60";
/** Le bouton second : le gris des champs. */
export const BOUTON2 = "h-9 rounded-full bg-champ px-3 text-[14px] font-medium text-ink hover:bg-hover disabled:opacity-60";
/** Le bouton second dans une fenêtre (« Annuler ») : un gris d'un ton plus clair que la fenêtre. */
export const BOUTON2_FEN = "h-9 rounded-full bg-hover px-3 text-[14px] font-medium text-ink hover:bg-line disabled:opacity-60";
/** Un lien discret, à gauche des boutons. */
export const LIEN = "text-[14px] font-medium text-ink no-underline hover:underline disabled:opacity-60";

/** La rangée des actions : le lien discret à gauche, le bouton à droite (règle de Julien du 27.11.2026). */
export function Actions({ lien, children }: { lien?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap-reverse items-center gap-3">
      {lien && <span className="mr-auto">{lien}</span>}
      <span className="ml-auto flex items-center gap-2.5">{children}</span>
    </div>
  );
}

export function Erreur({ texte }: { texte: string | null }) {
  return texte ? (
    <p role="alert" className="m-0 text-[14px] leading-5 font-medium text-marque">
      {texte}
    </p>
  ) : null;
}
