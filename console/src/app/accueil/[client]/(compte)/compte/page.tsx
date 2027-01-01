import { MonCompte } from "@/components/admin/mon-compte";
import { gardeEspace } from "@/lib/accueil";

// Mon compte, ouvert par le nom, en bas de la barre ; ses formulaires sont dans ses sous-pages ([partie]).
export default async function CompteEspace({ params }: PageProps<"/accueil/[client]/compte">) {
  const { client } = await params;
  return <MonCompte a={await gardeEspace(client)} client={client} />;
}

export const instant = false;
