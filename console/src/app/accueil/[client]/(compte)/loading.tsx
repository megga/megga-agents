// La forme de l'écran pendant qu'il se prépare : la place du titre et deux cartes, sans texte ni mouvement.
export default function Attente() {
  return (
    <div aria-busy="true" className="esp-attente">
      <div className="esp-carte" />
      <div className="esp-carte" />
    </div>
  );
}
