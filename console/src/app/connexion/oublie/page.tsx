import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { adresseDeLEquipe } from "@/lib/admin/entree";
import { session } from "@/lib/auth";
import { entetes } from "@/lib/hotes";
import { TC } from "@/lib/textes-clone";
import { Oubli } from "./oubli";

export const metadata: Metadata = { title: { absolute: TC.onboarding.titreOnglet(TC.oubliTitre) } };

// Le mot de passe oublié de l'espace client (docs/clone-agent/24, étape 4), avec ou sans la porte du clone : la route sert aussi
// un client d'entreprise. Sur l'adresse de l'équipe, son entrée, comme /connexion. Une session ouverte n'en a pas besoin : chez
// elle, ou dans Sécurité depuis une alerte (?alerte, lib/clone-activite.ts).
export default async function PageOubli({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  if (await session()) redirect((await searchParams)?.alerte ? "/clone/securite" : "/");
  if (adresseDeLEquipe(await entetes())) redirect("/connexion");
  return <Oubli />;
}

export const instant = false;
