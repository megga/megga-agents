import { redirect } from "next/navigation";
import { requete } from "@/lib/clone-garde";

// Mes comptes est la section Applications des Réglages (lot 5 de l'audit) : l'adresse d'avant y mène, avec le retour de
// Google, de Microsoft ou d'un éditeur (?compte=, ?outils=), que les routes y envoient toujours.
export default async function PageComptes({ searchParams }: PageProps<"/clone/comptes">) {
  redirect(`/clone/reglages/applications${requete(await searchParams)}`);
}

export const instant = false;
