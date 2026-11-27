import { Tete } from "@/components/console/tete";
import { facteursDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { auClone } from "@/lib/clone";
import type { EtatAccueil } from "@/lib/clone-accueil";
import { gardeClone } from "@/lib/clone-garde";
import { ID_OUTIL } from "@/lib/clone-outils";
import { TC } from "@/lib/textes-clone";
import { AccueilClone } from "./accueil";
import { Conversation } from "./conversation";
import { MenuClone } from "./menu";

// L'espace du clone : l'accueil tant qu'il n'est pas terminé (lot C2.3), puis la conversation avec le clone (lot C1.5b), dans
// le même fil ; et le menu (Mes données, C1.4c ; se déconnecter). ?compte= : le retour du branchement d'un compte Google ;
// ?outils= et ?service= : celui de la connexion d'une application, partie de sa carte dans la conversation.
export default async function EspaceClone({ searchParams }: PageProps<"/clone">) {
  const e = await gardeClone();
  const { compte, outils, service } = await searchParams;
  // La porte injoignable : un souci, jamais la conversation payante à la place de l'accueil gratuit.
  const [accueil, facteurs] = await Promise.all([auClone<EtatAccueil>(e.lien.titulaire, "/accueil").catch(() => null), pret().then((b) => facteursDe(b, e.utilisateur))]);
  const retour = compte === "branche" || compte === "refuse" || compte === "erreur" ? compte : null;
  const retourOutils = outils === "branche" || outils === "refuse" || outils === "erreur" ? outils : null;
  const serviceRetour = typeof service === "string" && ID_OUTIL.test(service) ? service : null;
  return (
    <main className="flex h-dvh flex-col bg-side">
      <header className="flex flex-none items-center gap-3 px-5 py-3 max-[760px]:px-3">
        <Tete couleur={0} yeux={0} className="w-9 flex-none" />
        <h1 className="m-0 min-w-0 flex-1 truncate text-[17px] font-extrabold tracking-[-0.01em]">{e.prenom}</h1>
        <MenuClone facteurs={facteurs} />
      </header>
      {!accueil ? (
        <p role="alert" className="m-auto text-[14px] text-muted-ink">{TC.erreurGenerale}</p>
      ) : !accueil.termine ? (
        <AccueilClone etatInitial={accueil} retour={retour} />
      ) : (
        <Conversation retour={retourOutils} service={serviceRetour} />
      )}
    </main>
  );
}

export const instant = false;
