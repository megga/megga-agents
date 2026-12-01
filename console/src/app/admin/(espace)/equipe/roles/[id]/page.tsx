import { gardePage } from "@/lib/admin/garde";
import { DossierRole } from "../../dossiers";

// Le dossier d'un rôle, choisi dans la liste de l'Équipe : ses droits en cases.
export default async function PageRole({ params }: PageProps<"/admin/equipe/roles/[id]">) {
  const a = await gardePage("equipe.gerer");
  return <DossierRole a={a} id={(await params).id} />;
}

export const instant = false;
