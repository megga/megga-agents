// Les écrans de l'espace du client hors de la conversation (alertes, versions) : la même colonne que les pages de l'admin,
// qui défile à droite du menu.
export default function PagesEspace({ children }: LayoutProps<"/accueil/[client]">) {
  return (
    <main className="min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-5 px-8 pt-7 pb-14 max-[760px]:px-4 max-[760px]:pt-5">{children}</div>
    </main>
  );
}
