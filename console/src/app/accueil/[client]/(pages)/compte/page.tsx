import { MonCompte } from "@/components/admin/mon-compte";
import { gardeEspace } from "@/lib/accueil";

// Mon compte, dans l'espace du client : le même que dans l'admin (components/admin/mon-compte.tsx), sous la règle de l'espace.
export default async function CompteEspace({ params }: PageProps<"/accueil/[client]/compte">) {
  const { client } = await params;
  return <MonCompte a={await gardeEspace(client)} />;
}

// Propre à chaque membre : rendue à la demande, après la vérification de la session.
export const instant = false;
