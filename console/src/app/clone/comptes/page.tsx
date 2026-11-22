import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { auClone } from "@/lib/clone";
import type { EtatAccueil } from "@/lib/clone-accueil";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { EcranComptes } from "./ecran";

// Mes comptes (lot C2.4) : ce qui est branché, avec le compte Google ; brancher un service, ou débrancher Google. ?compte= :
// le retour de l'écran de consentement de Google, quand on est parti d'ici.
export default async function PageComptes({ searchParams }: PageProps<"/clone/comptes">) {
  const e = await gardeClone();
  const { compte } = await searchParams;
  const etat = await auClone<EtatAccueil>(e.lien.titulaire, "/accueil").catch(() => null);
  const retour = compte === "refuse" || compte === "erreur" ? compte : null;
  return (
    <main className="flex h-dvh flex-col bg-side">
      <EnTeteEcran titre={TC.mesComptes} />
      <CorpsEcran>{etat ? <EcranComptes initial={etat} retour={retour} /> : <p role="alert" className="text-[14px] text-muted-ink">{TC.erreurGenerale}</p>}</CorpsEcran>
    </main>
  );
}

export const instant = false;
