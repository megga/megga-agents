import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { Reglages } from "@/components/console/reglages";
import { accueil, gardeEspace, type EtatAccueil } from "@/lib/accueil";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { T } from "@/lib/textes";

// Les réglages du client (lot E4.2) : tout ce que l'agent d'accueil a noté reste visible et se corrige d'un geste, rien n'est
// caché derrière la conversation ; puis on prépare l'agent, on l'essaie et on le met en service. Lus au nom du client.
// Le modèle, la voix et les outils se lisent ici aussi ; ils se changent en parlant, dans l'Accueil.

/** Ce que l'accueil a choisi : le modèle, la voix, les outils ; rien d'un atelier qui ne les donne pas encore. */
function Choix({ noms }: { noms: EtatAccueil["noms"] }) {
  if (!noms) return null;
  const lignes: [string, string][] = [
    [T.modele, noms.modele ?? T.pasEncoreChoisi],
    [T.voix, noms.voix ?? T.pasEncoreChoisi],
    [T.outils, noms.outils.length ? noms.outils.join(", ") : T.aucunOutil],
  ];
  return (
    <div className="flex flex-col gap-3">
      {lignes.map(([titre, valeur]) => (
        <div key={titre} className="trait flex flex-col gap-1.5 rounded-[16px] bg-bg px-4 py-3">
          <span className="text-[13px] font-semibold text-muted-ink">{titre}</span>
          <span>{valeur}</span>
        </div>
      ))}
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
        <Reglages client={client} etatInitial={etat} />
      </div>
    </>
  );
}

export const instant = false;
