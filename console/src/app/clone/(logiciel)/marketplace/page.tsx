import { gardeClone } from "@/lib/clone-garde";
import { TC } from "@/lib/textes-clone";
import { EcranMarketplace } from "./ecran";

// La Marketplace du titulaire (toile « Logiciel du clone », planche Marketplace) : le catalogue des spécialistes, servi par la
// console, et l'ajout d'un spécialiste à l'équipe par la route des agents. La page revérifie le titulaire (une mise en page ne
// se rejoue pas à la navigation) ; l'écran lit les agents de la coquille.
export default async function PageMarketplace() {
  await gardeClone();
  return <EcranMarketplace />;
}

export const metadata = { title: TC.marketplace.titre };

export const instant = false;
