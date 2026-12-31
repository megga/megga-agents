import type { Metadata } from "next";
import { headers } from "next/headers";
import { offreVoulue } from "@/lib/clone-paiement";
import { ecranDemande } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { GarderOffreVoulue } from "../inscription/offre-voulue";

// Une adresse par écran de l'onboarding (/clone/premiers-pas, /clone/premiers-pas/metier, /clone/premiers-pas/clone/avatar…),
// que le proxy ramène toutes à cette page (proxy.ts) : le parcours vit dans la mise en page (layout.tsx), qui garde son état
// d'un écran à l'autre ; la page ne dessine rien. Elle donne à l'onglet le nom de l'étape (le parcours le tient ensuite, d'un
// écran à l'autre). L'offre venue du site (?offre=pro&rythme=an, que « Votre essai » passe à un onboarding pas fini, lot O6)
// est gardée dans ce navigateur jusqu'à l'écran 8 ; le parcours retire ensuite la recherche de l'adresse.

/** L'étape de chaque écran, dans la liste (K et le repli ont les mêmes noms après l'inscription) ; la présentation n'y est pas. */
const PLACES = { metier: 2, outils: 3, clone: 4, avatar: 4, limites: 5, portrait: 6 } as const;

export async function generateMetadata(): Promise<Metadata> {
  const { etape: e } = ecranDemande(await headers());
  if (!e) return {};
  const nom = e === "presentation" ? TC.premiersPas.presentation.onglet : TC.onboarding.listeK[PLACES[e]];
  return { title: { absolute: TC.onboarding.titreOnglet(nom) } };
}

export default async function PagePremiersPas() {
  const v = offreVoulue(ecranDemande(await headers()).recherche);
  return v ? <GarderOffreVoulue offre={v.offre} rythme={v.rythme} /> : null;
}

// Propre à chaque titulaire : rendue à la demande, après la vérification de la session.
export const instant = false;
