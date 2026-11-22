import { Tete } from "@/components/console/tete";
import { auClone } from "@/lib/clone";
import type { EtatAccueil } from "@/lib/clone-accueil";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { AccueilClone } from "./accueil";
import { Conversation } from "./conversation";
import { MenuClone } from "./menu";

// L'espace du clone : l'accueil tant qu'il n'est pas terminé (lot C2.3), puis la conversation avec le clone (lot C1.5b), dans
// le même fil ; et le menu (Mes données, C1.4c ; se déconnecter). ?compte= : le retour du branchement d'un compte Google.
export default async function EspaceClone({ searchParams }: PageProps<"/clone">) {
  const e = await gardeClone();
  const { compte } = await searchParams;
  // La porte injoignable : un souci, jamais la conversation payante à la place de l'accueil gratuit.
  const accueil = await auClone<EtatAccueil>(e.lien.titulaire, "/accueil").catch(() => null);
  const retour = compte === "branche" || compte === "refuse" || compte === "erreur" ? compte : null;
  return (
    <main className="flex h-dvh flex-col bg-side">
      <header className="flex flex-none items-center gap-3 px-5 py-3 max-[760px]:px-3">
        <Tete couleur={0} yeux={0} className="w-9 flex-none" />
        <h1 className="m-0 min-w-0 flex-1 truncate text-[17px] font-extrabold tracking-[-0.01em]">{e.prenom}</h1>
        <MenuClone deuxFacteurs={e.deuxFacteurs} />
      </header>
      {!accueil ? (
        <p role="alert" className="m-auto text-[14px] text-muted-ink">{TC.erreurGenerale}</p>
      ) : !accueil.termine ? (
        <AccueilClone etatInitial={accueil} retour={retour} />
      ) : (
        <Conversation />
      )}
    </main>
  );
}

export const instant = false;
