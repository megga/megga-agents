import { lectureParDefaut } from "@/lib/admin/argent-devises";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { entreeArgent } from "./commun";
import { VueMois } from "./mois/dossier";

// L'arrivée dans Argent : le mois en cours (toile, état Mois), des entreprises ou des clones (?qui=clones), ses totaux lus
// dans la devise de l'adresse (?devise=EUR) ; sans elle, dans celle du catalogue si on la vend (CHF, EUR, USD), sinon en CHF.
export default async function PageArgent({ searchParams }: PageProps<"/admin/argent">) {
  const { a, qui, vues, bascule, devise } = await entreeArgent("mois", searchParams);
  const catalogue = devise !== null || qui === "clones" ? null : await ouRefus(atelier.forfaits());
  const lecture = devise ?? lectureParDefaut(catalogue instanceof RefusChamps ? null : catalogue?.devise);
  return <VueMois a={a} qui={qui} vues={vues} bascule={bascule} devise={devise} lecture={lecture} />;
}

export const instant = false;
