import { gardePage } from "@/lib/admin/garde";
import { FicheMembre } from "../../dossiers";

// La fiche d'un membre, glissée à droite du tableau de l'Équipe.
export default async function PageMembre({ params }: PageProps<"/admin/equipe/membres/[id]">) {
  const a = await gardePage("equipe.gerer");
  return <FicheMembre a={a} id={(await params).id} />;
}

export const instant = false;
