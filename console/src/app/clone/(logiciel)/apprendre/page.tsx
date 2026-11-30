import { Panne } from "@/components/clone/etats";
import { CorpsEcran, EnTeteEcran } from "@/components/clone/en-tete";
import { auClone } from "@/lib/clone";
import { etatApprentissage } from "@/lib/clone-apprentissage";
import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { EcranApprendre } from "./ecran";

// Apprendre : le mode Learning et le learning score du clone (docs/clone-agent/20-learning.md), d'après la maquette de Thomas
// reprise dans la toile du logiciel. Le jeu « Qui a écrit ça ? » s'y joue.
export default async function PageApprendre() {
  const e = await gardeClone();
  const etat = await auClone<unknown>(e.lien.titulaire, "/apprentissage")
    .then(etatApprentissage)
    .catch(() => null);
  return (
    <>
      <EnTeteEcran titre={TC.apprendre.titre} large />
      <CorpsEcran large>{etat ? <EcranApprendre initial={etat} /> : <Panne />}</CorpsEcran>
    </>
  );
}

export const metadata = { title: TC.apprendre.titre };

export const instant = false;
