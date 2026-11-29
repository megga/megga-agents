import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { auClone } from "@/lib/clone";
import type { Portrait } from "@/lib/clone-accueil";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { EcranPortrait } from "./ecran";

// Mon portrait (lot C2.4, docs/clone-agent/04) : ce que le clone sait du titulaire, par section, avec d'où vient chaque
// ligne ; le titulaire corrige, retire, accepte ou refuse une mission. Lu à la porte, au nom du titulaire.
export default async function PagePortrait() {
  const e = await gardeClone();
  const portrait = await auClone<Portrait>(e.lien.titulaire, "/portrait").catch(() => null);
  return (
    <main className="flex h-dvh flex-col bg-side">
      <EnTeteEcran titre={TC.monPortrait} />
      <CorpsEcran>{portrait ? <EcranPortrait initial={portrait} /> : <p role="alert" className="text-[14px] text-muted-ink">{TC.erreurGenerale}</p>}</CorpsEcran>
    </main>
  );
}

export const instant = false;
