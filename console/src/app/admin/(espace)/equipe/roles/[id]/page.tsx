import { gardePage } from "@/lib/admin/garde";
import { FicheRole } from "../../dossiers";

// La fiche d'un rôle, glissée à droite du tableau de l'Équipe : ses droits en cases.
export default async function PageRole({ params }: PageProps<"/admin/equipe/roles/[id]">) {
  const a = await gardePage("equipe.gerer");
  return <FicheRole a={a} id={(await params).id} />;
}

export const instant = false;
