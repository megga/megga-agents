import { redirect } from "next/navigation";
import { joursDe } from "@/lib/admin/suivi";

// Analyses est fondue (lot D2, modèle Dossiers) : l'activité dans la Vue d'ensemble, les coûts dans Argent (page Coûts).
// Une ancienne adresse mène à la Vue d'ensemble, à la même période ; la Vue d'ensemble garde chacun dans ses droits.
export default async function PageAnalyses({ searchParams }: PageProps<"/admin/analyses">) {
  redirect(`/admin?jours=${joursDe((await searchParams).jours)}`);
}
