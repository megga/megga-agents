import { gardePage } from "@/lib/admin/garde";
import { DossierPropositions } from "../dossiers";

// Les voix et les applications proposées à tous les clients : la garde, puis le dossier (dossiers.tsx).
export default async function PagePropositions() {
  return <DossierPropositions a={await gardePage("clients.voir")} />;
}

export const instant = false;
