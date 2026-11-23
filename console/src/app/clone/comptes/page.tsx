import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { auClone } from "@/lib/clone";
import type { EtatAccueil } from "@/lib/clone-accueil";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { serveur, type ServeurOutils } from "@/lib/clone-outils";
import { EcranComptes } from "./ecran";
import { SectionOutils } from "./outils";

// Mes comptes (lot C2.4) : ce qui est branché, avec le compte Google ; brancher un service, ou débrancher Google. ?compte= :
// le retour de l'écran de consentement de Google, quand on est parti d'ici. Les outils tiers (lot C4.6 du clone) suivent ;
// ?outils= : le retour de l'écran de connexion d'un éditeur.
export default async function PageComptes({ searchParams }: PageProps<"/clone/comptes">) {
  const e = await gardeClone();
  const { compte, outils } = await searchParams;
  const [etat, serveurs] = await Promise.all([
    auClone<EtatAccueil>(e.lien.titulaire, "/accueil").catch(() => null),
    // Les outils tiers (lots C4.6a et C4.6b du clone) : une panne les tait, les comptes restent.
    auClone<unknown[]>(e.lien.titulaire, "/outils")
      .then((l): ServeurOutils[] => (Array.isArray(l) ? l.map(serveur) : []))
      .catch((): ServeurOutils[] => []),
  ]);
  const retour = compte === "refuse" || compte === "erreur" ? compte : null;
  // Le souci général déjà dit en haut de l'écran : jamais une seconde fois.
  const retourOutils = outils === "branche" || outils === "refuse" || (outils === "erreur" && etat) ? outils : null;
  return (
    <main className="flex h-dvh flex-col bg-side">
      <EnTeteEcran titre={TC.mesComptes} />
      <CorpsEcran>
        {etat ? <EcranComptes initial={etat} retour={retour} /> : <p role="alert" className="text-[14px] text-muted-ink">{TC.erreurGenerale}</p>}
        <SectionOutils initial={serveurs} retour={retourOutils} />
      </CorpsEcran>
    </main>
  );
}

export const instant = false;
