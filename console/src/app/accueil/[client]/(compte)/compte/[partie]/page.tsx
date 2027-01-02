import Link from "next/link";
import { notFound } from "next/navigation";
import { PartieDuCompte, titrePartie } from "@/components/admin/mon-compte";
import { IconeEspace } from "@/components/console/icones-espace";
import { gardeEspace } from "@/lib/accueil";
import { cheminEspace } from "@/lib/espace";
import { T } from "@/lib/textes";

// Une sous-page de Mon compte : le retour (le .c-retour du logiciel), son titre, son formulaire. Au client seul : l'équipe de MEGGA change
// son compte dans l'administration (/admin/reglages/compte).
export default async function PartieCompteEspace({ params }: PageProps<"/accueil/[client]/compte/[partie]">) {
  const { client, partie } = await params;
  const a = await gardeEspace(client);
  const titre = titrePartie(partie);
  if (!titre || !a.externe) notFound();
  return (
    <>
      <div>
        <Link href={`${cheminEspace(client)}/compte`} className="esp-retour">
          <IconeEspace nom="gauche" taille={18} />
          {T.monCompte}
        </Link>
        <h1 className="esp-h1">{titre.texte}</h1>
      </div>
      <PartieDuCompte a={a} partie={titre.partie} />
    </>
  );
}

export const instant = false;
