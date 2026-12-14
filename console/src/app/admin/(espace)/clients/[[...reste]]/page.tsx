import { redirect } from "next/navigation";
import { adresseEntreprises } from "@/lib/admin/entreprises";

// Les adresses d'avant l'écran Entreprises (/admin/clients et le dossier d'un client) : chacune mène à sa place sous
// /admin/entreprises, avec sa période ou son « Nouvelle entreprise ». La garde est celle de la page d'arrivée.
export default async function AnciennesAdresses({ params, searchParams }: PageProps<"/admin/clients/[[...reste]]">) {
  const [{ reste }, recherche] = await Promise.all([params, searchParams]);
  redirect(adresseEntreprises(reste ?? [], recherche));
}

export const instant = false;
