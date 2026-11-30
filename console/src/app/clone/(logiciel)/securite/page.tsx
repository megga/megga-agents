import { redirect } from "next/navigation";
import { requete } from "@/lib/clone-garde";

// Sécurité est la section Compte et sécurité des Réglages (lot 5 de l'audit) : l'adresse d'avant y mène, avec le retour de
// la page d'un fournisseur (Comptes liés : ?lie=, ?lien=, ?error=), que Better Auth y envoie toujours.
export default async function PageSecuriteClone({ searchParams }: PageProps<"/clone/securite">) {
  redirect(`/clone/reglages/compte${requete(await searchParams)}`);
}

export const instant = false;
