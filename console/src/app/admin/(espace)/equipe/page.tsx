import { gardePage } from "@/lib/admin/garde";
import { DossierMembre } from "./dossiers";

// L'arrivée dans l'Équipe : sur un grand cadre, son propre dossier s'ouvre à côté de la liste (titré h2, la liste porte le
// h1) ; sur un petit, la liste seule (cadre.tsx).
export default async function PageEquipe() {
  const a = await gardePage("equipe.gerer");
  return <DossierMembre a={a} id={a.utilisateur} niveau="h2" />;
}

export const instant = false;
