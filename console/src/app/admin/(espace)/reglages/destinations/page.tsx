import { gardePage } from "@/lib/admin/garde";
import { DossierDestinations } from "../dossiers";

// Les destinations des alertes envoyées (clients.voir sur un périmètre complet ; les régler, alertes.regler).
export default async function PageDestinations() {
  return <DossierDestinations a={await gardePage("clients.voir")} />;
}

export const instant = false;
