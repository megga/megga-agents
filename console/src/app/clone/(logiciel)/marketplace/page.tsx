import { auClone } from "@/lib/clone";
import type { Portrait } from "@/lib/clone-accueil";
import { gardeClone } from "@/lib/clone-garde";
import { professionDe } from "@/lib/clone-marketplace";
import { borne } from "@/lib/clone-profil";
import { TC } from "@/lib/textes-clone";
import { EcranMarketplace } from "./ecran";

// La Marketplace du titulaire (toile « Logiciel du clone », planche Marketplace) : le catalogue des spécialistes, servi par la
// console, et l'ajout d'un spécialiste à l'équipe par la route des agents. La page revérifie le titulaire (une mise en page ne
// se rejoue pas à la navigation) ; l'écran lit les agents de la coquille. « Pour vous » suit sa profession, lue dans son
// portrait : seule sa clé va au navigateur, jamais ce qu'il a écrit ; une porte lente ou en panne laisse le choix par défaut.
export default async function PageMarketplace() {
  const e = await gardeClone();
  const profession = await borne(2_000, async () => professionDe(await auClone<Portrait>(e.lien.titulaire, "/portrait", undefined, process.env, 2_000)), null);
  return <EcranMarketplace profession={profession} />;
}

export const metadata = { title: TC.marketplace.titre };

export const instant = false;
