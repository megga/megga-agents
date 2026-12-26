// Une ligne des écrans de l'espace du client (Applications, Clés d'API, Aide), à l'habit des cartes de l'accueil : son nom, sa
// précision, et ses gestes à droite ; sur un téléphone, les gestes passent dessous quand la place manque.

/** Le bouton d'une ligne, celui des cartes de l'accueil. */
export const BOUTON_LIGNE = "flex-none rounded-full bg-side px-4 py-2 text-[14px] font-bold hover:bg-hover disabled:bg-eteint-fond disabled:text-eteint-texte";

export function LigneEspace({ nom, sous, children }: { nom: string; sous?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="trait flex flex-wrap items-center gap-3 rounded-[18px] bg-bg px-4 py-3">
      <div className="flex min-w-[150px] flex-1 flex-col gap-0.5">
        <b className="wrap-break-word">{nom}</b>
        {sous && <span className="text-[14px] wrap-break-word text-muted-ink">{sous}</span>}
      </div>
      {children}
    </div>
  );
}
