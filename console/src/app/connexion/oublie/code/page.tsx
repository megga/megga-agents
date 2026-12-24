import type { Metadata } from "next";
import { TC } from "@/lib/textes-clone";

// Le code reçu et le nouveau mot de passe : la même page que /connexion/oublie, à son adresse (oubli.tsx y montre son écran ;
// ouverte sans avoir demandé de code, elle revient à l'e-mail).
export { default } from "../page";

export const metadata: Metadata = { title: { absolute: TC.onboarding.titreOnglet(TC.oubliTitre) } };
export const instant = false;
