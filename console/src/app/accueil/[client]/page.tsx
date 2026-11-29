import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Bandeau } from "@/components/admin/erreurs";
import { Accueil } from "@/components/console/accueil";
import { accueil, etatVu, ficheDuRendu, gardeEspace } from "@/lib/accueil";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { T } from "@/lib/textes";
import { AttenteEnLigne, EnLigne } from "./en-ligne";

// L'accueil d'un client (lots E2 et E4.1) : un membre qui voit ce client et peut préparer ses versions (un externe, le client
// lui-même ; ou l'équipe de MEGGA, pour l'essayer). La conversation avec l'agent d'accueil ; un agent en service a en tête son
// prénom, en ligne, et ses trois chiffres, qui arrivent sans retenir la conversation. L'atelier est lu au nom du client ;
// injoignable, une phrase simple sous le menu.
export default async function PageAccueil({ params }: PageProps<"/accueil/[client]">) {
  const { client } = await params;
  await gardeEspace(client);
  if (!atelierBranche()) notFound();
  const [fiche, etat] = await Promise.all([ouRefus(ficheDuRendu(client)), ouRefus(accueil.etat(client))]);
  if ((fiche instanceof RefusChamps && fiche.statut === 404) || (etat instanceof RefusChamps && etat.statut === 404)) notFound();
  if (fiche instanceof RefusChamps || etat instanceof RefusChamps) {
    return (
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[760px] px-6 pt-10 max-[760px]:px-3.5 max-[760px]:pt-5">
          <Bandeau>{T.serviceIndisponible}</Bandeau>
        </div>
      </main>
    );
  }
  const entreprise = fiche.entreprise || client;
  const prenom = fiche.nom_agent || entreprise;
  const enTete = fiche.version_en_service != null && (
    <Suspense fallback={<AttenteEnLigne prenom={prenom} />}>
      <EnLigne client={client} prenom={prenom} />
    </Suspense>
  );
  return <Accueil client={client} entreprise={entreprise} etatInitial={etatVu(etat)} enTete={enTete || null} />;
}

// Page propre à chaque compte : rendue à la demande, après la vérification de la session.
export const instant = false;
