import type { Metadata } from "next";
import { etapeDeLAdresse } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";

// Une adresse par écran de l'onboarding (/clone/premiers-pas, /clone/premiers-pas/metier, /clone/premiers-pas/clone/avatar…) :
// le parcours vit dans la mise en page (layout.tsx), qui garde son état d'un écran à l'autre ; la page ne dessine rien. Elle
// donne à l'onglet le nom de l'étape (le parcours le tient ensuite, d'un écran à l'autre).

/** L'étape de chaque écran, dans la liste (K et le repli ont les mêmes noms après l'inscription). */
const PLACES = { metier: 2, outils: 3, clone: 4, avatar: 4, limites: 5, portrait: 6, pret: 6 } as const;

export async function generateMetadata({ params }: PageProps<"/clone/premiers-pas/[[...etape]]">): Promise<Metadata> {
  const { etape } = await params;
  const e = etapeDeLAdresse(`/clone/premiers-pas/${(etape ?? []).join("/")}`);
  return e ? { title: { absolute: TC.onboarding.titreOnglet(TC.onboarding.listeK[PLACES[e]]) } } : {};
}

export default function PagePremiersPas() {
  return null;
}

// Propre à chaque titulaire : rendue à la demande, après la vérification de la session.
export const instant = false;
