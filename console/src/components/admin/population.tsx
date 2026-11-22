import { Onglets } from "@/components/admin/onglets";
import { TCA } from "@/lib/admin/textes-clones";

// Le choix des deux populations, en tête de la vue d'ensemble (décision de Julien du 21.11.2026) : les entreprises gardent
// leur affichage ; les clones ont le leur (/admin/clones). Seulement pour qui voit les clones.
export function ChoixPopulation({ actif }: { actif: "/admin" | "/admin/clones" }) {
  return <Onglets onglets={[{ href: "/admin", texte: TCA.entreprises }, { href: "/admin/clones", texte: TCA.clones }]} actif={actif} nom={TCA.population} />;
}
