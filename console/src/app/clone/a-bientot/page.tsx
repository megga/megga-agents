import type { Metadata } from "next";
import { TC } from "@/lib/textes-clone";
import { EcranABientot } from "./ecran";

// « À bientôt » (la toile, Pièces : Deconnexion) : après la déconnexion ou la suppression du compte, hors de la coquille du
// logiciel et sans session. Le prénom est gardé dans l'onglet (components/clone/a-bientot.ts), jamais dans l'adresse.
export const metadata: Metadata = { title: TC.aBientotTitre, robots: { index: false, follow: false } };

export default function PageABientot() {
  return <EcranABientot />;
}
