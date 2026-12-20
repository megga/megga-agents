import type { Metadata } from "next";
import { offreVoulue } from "@/lib/clone-paiement";
import { etapeDeLAdresse } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { GarderOffreVoulue } from "../../inscription/offre-voulue";

// Une adresse par écran de l'onboarding (/clone/premiers-pas, /clone/premiers-pas/metier, /clone/premiers-pas/clone/avatar…) :
// le parcours vit dans la mise en page (layout.tsx), qui garde son état d'un écran à l'autre ; la page ne dessine rien. Elle
// donne à l'onglet le nom de l'étape (le parcours le tient ensuite, d'un écran à l'autre). L'offre venue du site
// (?offre=pro&rythme=an, que « Votre essai » passe à un onboarding pas fini, lot O6) est gardée dans ce navigateur jusqu'à
// l'écran 8 ; le parcours retire ensuite la recherche de l'adresse.

/** L'étape de chaque écran, dans la liste (K et le repli ont les mêmes noms après l'inscription). */
const PLACES = { metier: 2, outils: 3, clone: 4, avatar: 4, limites: 5, portrait: 6, pret: 6 } as const;

export async function generateMetadata({ params }: PageProps<"/clone/premiers-pas/[[...etape]]">): Promise<Metadata> {
  const { etape } = await params;
  const e = etapeDeLAdresse(`/clone/premiers-pas/${(etape ?? []).join("/")}`);
  return e ? { title: { absolute: TC.onboarding.titreOnglet(TC.onboarding.listeK[PLACES[e]]) } } : {};
}

export default async function PagePremiersPas({ searchParams }: PageProps<"/clone/premiers-pas/[[...etape]]">) {
  const v = offreVoulue(await searchParams);
  return v ? <GarderOffreVoulue offre={v.offre} rythme={v.rythme} /> : null;
}

// Propre à chaque titulaire : rendue à la demande, après la vérification de la session.
export const instant = false;
