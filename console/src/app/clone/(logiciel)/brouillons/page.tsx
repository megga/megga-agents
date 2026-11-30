import { Panne } from "@/components/clone/etats";
import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { auClone } from "@/lib/clone";
import type { Brouillon } from "@/lib/clone-accueil";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { EcranBrouillons } from "./ecran";

// Les brouillons du premier service (lot C3.4) : préparés dans l'app, jamais envoyés.
export default async function PageBrouillons() {
  const e = await gardeClone();
  const liste = await auClone<Brouillon[]>(e.lien.titulaire, "/brouillons").catch(() => null);
  return (
    <>
      <EnTeteEcran titre={TC.brouillons} />
      <CorpsEcran>{liste ? <EcranBrouillons initial={liste} /> : <Panne />}</CorpsEcran>
    </>
  );
}

export const metadata = { title: TC.brouillons };

export const instant = false;
