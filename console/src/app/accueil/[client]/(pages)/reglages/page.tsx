import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { Reglages } from "@/components/console/reglages";
import { accueil, gardeEspace } from "@/lib/accueil";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { T } from "@/lib/textes";

// Les réglages du client (lot E4.2) : tout ce que l'agent d'accueil a noté reste visible et se corrige d'un geste, rien n'est
// caché derrière la conversation ; puis on prépare l'agent, on l'essaie et on le met en service. Lus au nom du client.
export default async function ReglagesEspace({ params }: PageProps<"/accueil/[client]/reglages">) {
  const { client } = await params;
  await gardeEspace(client);
  if (!atelierBranche()) notFound();
  const titre = <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{T.menuReglages}</h1>;
  const etat = await ouRefus(accueil.etat(client));
  if (etat instanceof RefusChamps) {
    if (etat.statut === 404) notFound();
    return (
      <>
        {titre}
        <Bandeau>{T.serviceIndisponible}</Bandeau>
      </>
    );
  }
  return (
    <>
      {titre}
      <div className="max-w-[760px]">
        <Reglages client={client} etatInitial={etat} />
      </div>
    </>
  );
}

export const instant = false;
