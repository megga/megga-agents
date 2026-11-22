import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Accueil } from "@/components/console/accueil";
import { accueil, DROIT_ACCUEIL, ficheDuRendu } from "@/lib/accueil";
import { atelierBranche, RefusChamps } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";
import { AttenteEnLigne, EnLigne } from "./en-ligne";

// L'accueil d'un client (lots E2 et E4.1) : un membre qui voit ce client et peut préparer ses versions (un externe, le client
// lui-même ; ou l'équipe de MEGGA, pour l'essayer). La conversation avec l'agent d'accueil ; un agent en service a en tête son
// prénom, en ligne, et ses trois chiffres, qui arrivent sans retenir la conversation. L'atelier est lu au nom du client.
export default async function PageAccueil({ params }: PageProps<"/accueil/[client]">) {
  const { client } = await params;
  await gardePage(DROIT_ACCUEIL, client);
  if (!atelierBranche()) notFound();
  const [fiche, etat] = await Promise.all([ficheDuRendu(client), accueil.etat(client)]).catch((e: unknown) => {
    if (e instanceof RefusChamps && e.statut === 404) notFound();
    throw e;
  });
  const entreprise = fiche.entreprise || client;
  const prenom = fiche.nom_agent || entreprise;
  const enTete = fiche.version_en_service != null && (
    <Suspense fallback={<AttenteEnLigne prenom={prenom} />}>
      <EnLigne client={client} prenom={prenom} />
    </Suspense>
  );
  return <Accueil client={client} entreprise={entreprise} etatInitial={etat} enTete={enTete || null} />;
}

// Page propre à chaque compte : rendue à la demande, après la vérification de la session.
export const instant = false;
