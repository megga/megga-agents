import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { auClone } from "@/lib/clone";
import { gardeClone } from "@/lib/clone-garde";
import { origineEspace } from "@/lib/hotes";
import { vueClone } from "@/lib/parrainage";
import { TC } from "@/lib/textes-clone";
import { EcranParrainage } from "./ecran";

// Le parrainage du titulaire (docs/parrainage.md) : ce que chacun gagne, son lien et son code, ses nombres, changer de code.
export default async function PageParrainage() {
  const e = await gardeClone();
  const lu = await auClone<unknown>(e.lien.titulaire, "/parrainage").catch(() => null);
  return (
    <main className="flex h-dvh flex-col bg-side">
      <EnTeteEcran titre={TC.parrainage} />
      <CorpsEcran>
        {lu ? <EcranParrainage key={e.utilisateur} initial={vueClone(lu)} origine={origineEspace()} utilisateur={e.utilisateur} /> : <p role="alert" className="text-[14px] text-muted-ink">{TC.erreurGenerale}</p>}
      </CorpsEcran>
    </main>
  );
}

export const instant = false;
