import { redirect } from "next/navigation";
import { requete } from "@/lib/clone-garde";

// Mes comptes est la section Applications des Réglages (lot 5 de l'audit) : l'adresse d'avant y mène, avec ce qu'elle porte
// (?compte=, ?outils=). Les retours de Google, de Microsoft et des éditeurs mènent, eux, droit aux Applications (lot 6).
export default async function PageComptes({ searchParams }: PageProps<"/clone/comptes">) {
  redirect(`/clone/reglages/applications${requete(await searchParams)}`);
}

export const instant = false;
