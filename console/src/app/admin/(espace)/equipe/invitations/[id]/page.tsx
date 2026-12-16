import { gardePage } from "@/lib/admin/garde";
import { FicheInvitation } from "../../dossiers";

// La fiche d'une invitation, glissée à droite du tableau de l'Équipe.
export default async function PageInvitation({ params }: PageProps<"/admin/equipe/invitations/[id]">) {
  const a = await gardePage("equipe.gerer");
  return <FicheInvitation a={a} id={(await params).id} />;
}

export const instant = false;
