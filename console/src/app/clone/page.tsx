import { Tete } from "@/components/console/tete";
import { gardeClone } from "@/lib/clone-garde";
import { Conversation } from "./conversation";
import { MenuClone } from "./menu";

// L'espace du clone : la conversation avec lui (lot C1.5b), et le menu (Mes données, C1.4c ; se déconnecter).
export default async function EspaceClone() {
  const e = await gardeClone();
  return (
    <main className="flex h-dvh flex-col bg-side">
      <header className="flex flex-none items-center gap-3 px-5 py-3 max-[760px]:px-3">
        <Tete couleur={0} yeux={0} className="w-9 flex-none" />
        <h1 className="m-0 min-w-0 flex-1 truncate text-[17px] font-extrabold tracking-[-0.01em]">{e.prenom}</h1>
        <MenuClone deuxFacteurs={e.deuxFacteurs} />
      </header>
      <Conversation />
    </main>
  );
}

export const instant = false;
