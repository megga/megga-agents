import { redirect } from "next/navigation";
import { maisonDuCompte } from "@/lib/admin/comptes";
import { gardePage } from "@/lib/admin/garde";
import { pret } from "@/lib/base";

// L'adresse d'avant le lot D5 : un compte vit dans le dossier qui le tient (l'onglet Accès de son client, son dossier Équipe, la
// fiche de son clone) ; comptes.voir, comme la fiche d'avant.
export default async function AvantD5({ params }: PageProps<"/admin/comptes/[id]">) {
  const a = await gardePage("comptes.voir");
  redirect(await maisonDuCompte(await pret(), a, (await params).id));
}

export const instant = false;
