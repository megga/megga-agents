import { entreeArgent } from "./commun";
import { VueMois } from "./mois/dossier";

// L'arrivée dans Argent : le mois en cours (toile, état Mois), des entreprises ou des clones (?qui=clones).
export default async function PageArgent({ searchParams }: PageProps<"/admin/argent">) {
  const { a, qui, vues, bascule } = await entreeArgent("mois", searchParams);
  return <VueMois a={a} qui={qui} vues={vues} bascule={bascule} />;
}

export const instant = false;
