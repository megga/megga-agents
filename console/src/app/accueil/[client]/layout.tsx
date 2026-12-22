import { notFound } from "next/navigation";
import { RailEspace } from "@/components/console/rail-espace";
import { ficheDuRendu, gardeEspace } from "@/lib/accueil";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { imageDe } from "@/lib/admin/photo";
import { pret } from "@/lib/base";
import { cloneBranche } from "@/lib/clone";
import { aSonClone, REGLAGES_DU_CLONE } from "@/lib/deux-espaces";

// L'espace du client (lot E4.1) : le menu à gauche, autour de sa conversation avec l'agent d'accueil (l'Accueil), puis ses
// alertes et ses versions. La mise en page vérifie le membre pour dessiner le menu ; chaque page le revérifie elle-même (une
// mise en page ne se rejoue pas à la navigation). L'atelier injoignable : le menu se contente de l'identifiant du client.
export default async function EspaceClient({ children, params }: LayoutProps<"/accueil/[client]">) {
  const { client } = await params;
  const a = await gardeEspace(client);
  if (!atelierBranche()) notFound();
  const fiche = await ouRefus(ficheDuRendu(client));
  if (fiche instanceof RefusChamps && fiche.statut === 404) notFound();
  const sonClone = a.externe && (await aSonClone(a.utilisateur).catch(() => false));
  return (
    <div className="flex h-dvh">
      <RailEspace
        client={client}
        entreprise={(fiche instanceof RefusChamps ? null : fiche.entreprise) || client}
        nom={a.nom || a.courriel}
        image={await imageDe(await pret(), a.utilisateur)}
        megga={!a.externe}
        // « Votre clone » : pour un client qui a le sien, ou qui peut l'ouvrir depuis ce compte (le clone branché ici).
        clone={a.externe && (cloneBranche() || sonClone)}
        // Son compte se règle alors dans son clone (lib/deux-espaces.ts).
        monCompte={sonClone ? REGLAGES_DU_CLONE : undefined}
      />
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}

// Propre à chaque compte : rendue à la demande, après la vérification de la session.
export const instant = false;
