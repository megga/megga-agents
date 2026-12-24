import type { Metadata } from "next";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";

// La création du compte d'une entreprise (l'inscription ouverte, hors de l'espace des clones) : la même page que /connexion, à
// son adresse (connexion.tsx y montre son écran).
export { default } from "../page";

export const metadata: Metadata = { title: { absolute: TC.onboarding.titreOnglet(T.inscriptionTitre) } };
export const instant = false;
