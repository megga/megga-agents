import { Panne } from "@/components/clone/etats";
import { EnTeteConversation } from "@/components/clone/fil";
import { auClone } from "@/lib/clone";
import type { EtatAccueil } from "@/lib/clone-accueil";
import { gardeClone } from "@/lib/clone-garde";
import { profilDuClone } from "@/lib/clone-profil";
import { ID_OUTIL } from "@/lib/clone-outils";
import { TC } from "@/lib/textes-clone";
import { AccueilClone } from "./accueil";
import { Conversation } from "./conversation";

// L'espace du clone : l'accueil tant qu'il n'est pas terminé (lot C2.3), puis la conversation avec le clone (lot C1.5b), dans
// le même fil, sous la pastille du clone (toile, Main). ?compte= : le retour du branchement d'un compte Google ; ?outils= et
// ?service= : celui de la connexion d'une application, partie de sa carte dans la conversation.
export default async function EspaceClone({ searchParams }: PageProps<"/clone">) {
  const e = await gardeClone();
  const { compte, outils, service } = await searchParams;
  // La porte injoignable : un souci, jamais la conversation payante à la place de l'accueil gratuit.
  const accueil = await auClone<EtatAccueil>(e.lien.titulaire, "/accueil").catch(() => null);
  const retour = compte === "branche" || compte === "refuse" || compte === "erreur" ? compte : null;
  const retourOutils = outils === "branche" || outils === "refuse" || outils === "erreur" ? outils : null;
  const serviceRetour = typeof service === "string" && ID_OUTIL.test(service) ? service : null;
  return (
    <>
      <EnTeteConversation />
      {!accueil ? (
        <Panne texte={TC.conversationIndisponible} />
      ) : !accueil.termine ? (
        <AccueilClone etatInitial={accueil} retour={retour} />
      ) : (
        <Conversation retour={retourOutils} service={serviceRetour} />
      )}
    </>
  );
}

/** Le nom du clone dans l'onglet : celui choisi à l'onboarding. */
export async function generateMetadata() {
  const e = await gardeClone();
  return { title: (await profilDuClone(e.lien.titulaire)).nom };
}

export const instant = false;
