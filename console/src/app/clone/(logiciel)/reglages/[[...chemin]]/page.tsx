import { sectionDe } from "@/components/clone/sections-reglages";
import { TC } from "@/lib/textes-clone";
import { ContenuReglages } from "../contenu";

// Les Réglages ouverts par leur adresse : la fenêtre devant la coquille ; elle se ferme vers la conversation.
export default async function PageReglages({ params, searchParams }: PageProps<"/clone/reglages/[[...chemin]]">) {
  const { chemin = [] } = await params;
  return <ContenuReglages chemin={chemin} recherche={await searchParams} pleinePage />;
}

export async function generateMetadata({ params }: PageProps<"/clone/reglages/[[...chemin]]">) {
  const section = sectionDe((await params).chemin ?? []);
  return { title: section ? TC.sectionsReglages[section] : TC.reglages };
}

export const instant = false;
