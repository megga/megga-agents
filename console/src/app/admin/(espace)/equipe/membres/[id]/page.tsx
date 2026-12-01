import { gardePage } from "@/lib/admin/garde";
import { DossierMembre } from "../../dossiers";

// Le dossier d'un membre, choisi dans la liste de l'Équipe.
export default async function PageMembre({ params }: PageProps<"/admin/equipe/membres/[id]">) {
  const a = await gardePage("equipe.gerer");
  return <DossierMembre a={a} id={(await params).id} niveau="h1" />;
}

export const instant = false;
