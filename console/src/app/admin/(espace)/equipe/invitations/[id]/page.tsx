import { gardePage } from "@/lib/admin/garde";
import { DossierInvitation } from "../../dossiers";

// Le dossier d'une invitation en attente, choisi dans la liste de l'Équipe.
export default async function PageInvitation({ params }: PageProps<"/admin/equipe/invitations/[id]">) {
  const a = await gardePage("equipe.gerer");
  return <DossierInvitation a={a} id={(await params).id} />;
}

export const instant = false;
