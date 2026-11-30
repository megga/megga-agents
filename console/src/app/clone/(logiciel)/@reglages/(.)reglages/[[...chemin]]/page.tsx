import { ContenuReglages } from "../../../reglages/contenu";

// Les Réglages ouverts depuis le logiciel (route interceptée) : la fenêtre passe devant l'écran en cours, qui reste ouvert
// derrière ; elle se ferme en revenant en arrière.
export default async function ReglagesParDessus({ params, searchParams }: PageProps<"/clone/reglages/[[...chemin]]">) {
  const { chemin = [] } = await params;
  return <ContenuReglages chemin={chemin} recherche={await searchParams} pleinePage={false} />;
}

export const instant = false;
