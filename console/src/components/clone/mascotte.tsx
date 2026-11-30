import visageZephi from "./mascottes/visage-zephi.webp";

// Le clone du titulaire, tel que la toile le montre : sa mascotte, son nom et sa couleur. Tant que l'onboarding (lot 6) ne
// laisse pas choisir sa mascotte ou son avatar, c'est Zephi, celle que la toile prend à défaut, avec la couleur des bulles du
// clone (#3B82F6). Le visage (192 px, détouré) remplace la tête GG de l'ancienne DA, dans la barre, l'en-tête de la conversation
// et chaque bulle du clone. Une image décorative : le nom est toujours écrit à côté.

export const CLONE = { nom: "Zephi", couleur: "#3B82F6" } as const;

/** Le visage du clone, carré, à la taille donnée par sa classe. */
export function VisageClone({ className = "size-8" }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- une image fixe, petite, déjà à sa taille
    <img src={visageZephi.src} alt="" aria-hidden width={visageZephi.width} height={visageZephi.height} draggable={false} className={`block flex-none object-contain select-none ${className}`} />
  );
}
