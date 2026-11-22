import { Onglets } from "@/components/admin/onglets";
import { TCA } from "@/lib/admin/textes-clones";

// Le choix des deux populations, en tête de la vue d'ensemble (décision de Julien du 21.11.2026) : les entreprises gardent
// leur affichage ; les clones ont le leur (/admin/clones). Seulement pour qui voit les clones.
export function ChoixPopulation({ actif, entreprises = true }: { actif: "/admin" | "/admin/clones"; entreprises?: boolean }) {
  // Sans rien à voir côté entreprises, pas de choix : l'écran Clones seul.
  if (!entreprises) return null;
  return <Onglets onglets={[{ href: "/admin", texte: TCA.entreprises }, { href: "/admin/clones", texte: TCA.clones }]} actif={actif} nom={TCA.population} />;
}
