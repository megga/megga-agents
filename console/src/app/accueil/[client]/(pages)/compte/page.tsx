import { MonCompte } from "@/components/admin/mon-compte";
import { redirect } from "next/navigation";
import { gardeEspace } from "@/lib/accueil";
import { aSonClone, REGLAGES_DU_CLONE } from "@/lib/deux-espaces";

// Mon compte, dans l'espace du client : le même que dans l'admin (components/admin/mon-compte.tsx), sous la règle de l'espace.
export default async function CompteEspace({ params }: PageProps<"/accueil/[client]/compte">) {
  const { client } = await params;
  const a = await gardeEspace(client);
  // Un compte qui a son clone règle son compte dans son clone (lib/deux-espaces.ts) : ses routes le refusent ici.
  if (await aSonClone(a.utilisateur)) redirect(REGLAGES_DU_CLONE);
  return <MonCompte a={a} />;
}

// Propre à chaque membre : rendue à la demande, après la vérification de la session.
export const instant = false;
