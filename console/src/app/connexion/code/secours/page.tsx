import type { Metadata } from "next";
import { TC } from "@/lib/textes-clone";

// Le code de secours : la même page que /connexion/code, à son adresse (code.tsx y montre son champ).
export { default } from "../page";

export const metadata: Metadata = { title: { absolute: TC.onboarding.titreOnglet(TC.codeTitre) } };
export const instant = false;
