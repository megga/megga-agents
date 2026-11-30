import { ContenuReglages } from "../contenu";

// Les Réglages ouverts par leur adresse : la fenêtre devant la coquille ; elle se ferme vers la conversation.
export default async function PageReglages({ params, searchParams }: PageProps<"/clone/reglages/[[...chemin]]">) {
  const { chemin = [] } = await params;
  return <ContenuReglages chemin={chemin} recherche={await searchParams} pleinePage />;
}

export const instant = false;
