import { notFound } from "next/navigation";
import { Accueil } from "@/components/console/accueil";
import { accueil, DROIT_ACCUEIL } from "@/lib/accueil";
import { atelierBranche, RefusChamps } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";

// L'accueil d'un client (lot E2) : un membre qui voit ce client et peut préparer ses versions (un externe, le client
// lui-même ; ou l'équipe de MEGGA, pour l'essayer). L'atelier est lu au nom du client.
export default async function PageAccueil({ params }: PageProps<"/accueil/[client]">) {
  const { client } = await params;
  await gardePage(DROIT_ACCUEIL, client);
  if (!atelierBranche()) notFound();
  const [fiche, etat] = await Promise.all([accueil.client(client), accueil.etat(client)]).catch((e: unknown) => {
    if (e instanceof RefusChamps && e.statut === 404) notFound();
    throw e;
  });
  return <Accueil client={client} entreprise={fiche.entreprise || client} etatInitial={etat} />;
}

// Page propre à chaque compte : rendue à la demande, après la vérification de la session.
export const instant = false;
