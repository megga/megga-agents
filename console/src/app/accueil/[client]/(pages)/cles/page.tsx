import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Bandeau } from "@/components/admin/erreurs";
import { ficheDuRendu, gardeEspace } from "@/lib/accueil";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { T } from "@/lib/textes";
import { ListeCles } from "./liste";

// Les clés d'API du client (docs/api.md) : une par logiciel qui écrit à son agent. Au client seul ; l'équipe de MEGGA a les
// siennes dans l'admin (Entreprises, Accès). Les clés vivent dans la base de l'agent : sans version en service, ou pour un agent
// installé chez le client, aucune ne se crée ici, et l'écran dit pourquoi. Un agent endormi se réveille pour les donner : l'écran
// le dit en attendant.
export default async function ClesEspace({ params }: PageProps<"/accueil/[client]/cles">) {
  const { client } = await params;
  const a = await gardeEspace(client);
  if (!a.externe) notFound();
  if (!atelierBranche()) notFound();
  const fiche = await ouRefus(ficheDuRendu(client));
  if (fiche instanceof RefusChamps && fiche.statut === 404) notFound();
  return (
    <>
      <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{T.menuCles}</h1>
      {fiche instanceof RefusChamps ? (
        <Bandeau>{T.serviceIndisponible}</Bandeau>
      ) : fiche.version_en_service === null ? (
        <p className="m-0 text-[14.5px] text-muted-ink">{T.clesSansAgent}</p>
      ) : (
        <Suspense fallback={<p role="status" className="m-0 text-[14.5px] text-muted-ink">{T.agentSeReveille}</p>}>
          <ListeCles client={client} />
        </Suspense>
      )}
    </>
  );
}

export const instant = false;
