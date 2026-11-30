import { Panne } from "@/components/clone/etats";
import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { auClone } from "@/lib/clone";
import type { LigneJournal } from "@/lib/clone-validation";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { EcranJournal } from "./ecran";

// Le journal du clone (lot C4.1) : chaque action, ce qui l'a provoquée et son résultat.
export default async function PageJournal() {
  const e = await gardeClone();
  const liste = await auClone<LigneJournal[]>(e.lien.titulaire, "/journal").catch(() => null);
  return (
    <>
      <EnTeteEcran titre={TC.journal} />
      <CorpsEcran>{liste ? <EcranJournal lignes={liste} /> : <Panne />}</CorpsEcran>
    </>
  );
}

export const metadata = { title: TC.journal };

export const instant = false;
