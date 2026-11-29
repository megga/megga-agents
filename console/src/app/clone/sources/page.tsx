import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { auClone } from "@/lib/clone";
import type { Ingestion } from "@/lib/clone-accueil";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { EcranSources } from "./ecran";

// Mes sources (lot C3.4) : ce que le clone lit chez Google, choisi par le titulaire.
export default async function PageSources() {
  const e = await gardeClone();
  const etat = await auClone<Ingestion>(e.lien.titulaire, "/ingestion").catch(() => null);
  return (
    <main className="flex h-dvh flex-col bg-side">
      <EnTeteEcran titre={TC.mesSources} />
      <CorpsEcran>{etat ? <EcranSources initial={etat} /> : <p role="alert" className="text-[14px] text-muted-ink">{TC.erreurGenerale}</p>}</CorpsEcran>
    </main>
  );
}

export const instant = false;
