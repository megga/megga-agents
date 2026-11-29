import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { auClone } from "@/lib/clone";
import type { EtatAccueil } from "@/lib/clone-accueil";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { EcranAutonomie } from "./ecran";

// L'autonomie (lot C2.4, docs/clone-agent/03, « Régler l'autonomie ») : un curseur par domaine, réglé par le titulaire.
export default async function PageAutonomie() {
  const e = await gardeClone();
  const etat = await auClone<EtatAccueil>(e.lien.titulaire, "/accueil").catch(() => null);
  return (
    <main className="flex h-dvh flex-col bg-side">
      <EnTeteEcran titre={TC.autonomie} />
      <CorpsEcran>{etat ? <EcranAutonomie initial={etat} /> : <p role="alert" className="text-[14px] text-muted-ink">{TC.erreurGenerale}</p>}</CorpsEcran>
    </main>
  );
}

export const instant = false;
