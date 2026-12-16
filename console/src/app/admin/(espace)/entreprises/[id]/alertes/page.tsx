import { redirect } from "next/navigation";
import { adresseEntreprises } from "@/lib/admin/entreprises";

// L'onglet Alertes d'avant, fondu dans le Suivi (toile, Entreprises.dc.html) : son adresse mène au Suivi de l'entreprise. La
// garde est celle du Suivi.
export default async function AnciennesAlertes({ params, searchParams }: PageProps<"/admin/entreprises/[id]/alertes">) {
  const [{ id }, recherche] = await Promise.all([params, searchParams]);
  redirect(adresseEntreprises([id, "alertes"], recherche));
}

export const instant = false;
