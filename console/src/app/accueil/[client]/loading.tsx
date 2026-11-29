// Un clic sur Accueil dans le menu : les trois points de l'attente, le temps que la conversation se prépare, sous le menu
// qui reste en place.
export default function Attente() {
  return (
    <div aria-busy="true" className="flex min-h-0 flex-1 items-center justify-center">
      <div className="points">
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}
