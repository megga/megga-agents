import { gardePage } from "@/lib/admin/garde";
import { DossierAlertes } from "../dossiers";

// Les règles des alertes envoyées (clients.voir sur un périmètre complet ; les régler, alertes.regler).
export default async function PageAlertes() {
  return <DossierAlertes a={await gardePage("clients.voir")} />;
}

export const instant = false;
