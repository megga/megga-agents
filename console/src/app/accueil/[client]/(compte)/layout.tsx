import { FournirHabitsCompte } from "@/components/compte/habits";
import { HABITS_ESPACE } from "@/components/console/habits-espace";

// L'Aide, Mon compte et ses sous-pages, à l'allure du logiciel (maquette validée du 01.01.2027) : une colonne de 760 px sur le
// fond de la barre. Les autres écrans de l'espace gardent la leur, (pages)/layout.tsx.
export default function PagesCompte({ children }: LayoutProps<"/accueil/[client]">) {
  return (
    <FournirHabitsCompte habits={HABITS_ESPACE}>
      <main className="esp esp-main">
        <div className="esp-page">{children}</div>
      </main>
    </FournirHabitsCompte>
  );
}
