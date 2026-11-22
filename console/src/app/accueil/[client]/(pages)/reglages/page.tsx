import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { Reglages } from "@/components/console/reglages";
import { accueil, etatVu, gardeEspace, type EtatAccueil } from "@/lib/accueil";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { T } from "@/lib/textes";

// Les réglages du client (lot E4.2) : tout ce que l'agent d'accueil a noté reste visible et se corrige d'un geste, rien n'est
// caché derrière la conversation ; puis on prépare l'agent, on l'essaie et on le met en service. Lus au nom du client.
// Le modèle, la voix et les outils se lisent ici aussi ; ils se changent en parlant, dans l'Accueil.

/**
 * Ce que l'accueil a choisi, en une carte : le modèle, la voix, les outils, seulement ce qui l'est (une voix jamais choisie, ou
 * retirée de l'offre, ne se dit pas « pas encore choisie » : l'agent parle peut-être déjà). Rien d'un atelier qui ne les donne pas.
 */
function Choix({ noms }: { noms: EtatAccueil["noms"] }) {
  const toutes: [string, string | null | undefined][] = [[T.modele, noms?.modele], [T.voix, noms?.voix], [T.outils, noms?.outils.join(", ")]];
  const lignes = toutes.filter((l): l is [string, string] => !!l[1]);
  if (!lignes.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="trait flex flex-col gap-2.5 rounded-[16px] bg-bg px-4 py-3">
        {lignes.map(([titre, valeur]) => (
          <div key={titre} className="flex flex-col gap-0.5">
            <span className="text-[13px] font-semibold text-muted-ink">{titre}</span>
            <span>{valeur}</span>
          </div>
        ))}
      </div>
      <p className="m-0 text-[14px] text-muted-ink">{T.choixDansAccueil}</p>
    </div>
  );
}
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
      <div className="flex max-w-[760px] flex-col gap-3">
        <Choix noms={etat.noms} />
        <Reglages client={client} etatInitial={etatVu(etat)} />
      </div>
    </>
  );
}

export const instant = false;
