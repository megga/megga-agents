/** Une erreur dite à l'écran, en rouge (le seul usage du rouge avec les gestes qui détruisent), lue aussitôt par les lecteurs d'écran. */
export function Erreur({ texte }: { texte: string | null }) {
  return texte ? (
    <p role="alert" className="m-0 text-[14px] leading-5 font-medium text-c-rouge">
      {texte}
    </p>
  ) : null;
}
