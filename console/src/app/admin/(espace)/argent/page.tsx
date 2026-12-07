import { DEVISE_LECTURE } from "@/lib/admin/argent-devises";
import { entreeArgent } from "./commun";
import { VueMois } from "./mois/dossier";

// L'arrivée dans Argent : le mois en cours (toile, état Mois), des entreprises ou des clones (?qui=clones), ses totaux lus
// dans la devise de l'adresse (?devise=EUR ; CHF sinon).
export default async function PageArgent({ searchParams }: PageProps<"/admin/argent">) {
  const { a, qui, vues, bascule, devise } = await entreeArgent("mois", searchParams);
  const lecture = devise ?? DEVISE_LECTURE;
  return <VueMois a={a} qui={qui} vues={vues} bascule={bascule} devise={devise} lecture={lecture} />;
}

export const instant = false;
