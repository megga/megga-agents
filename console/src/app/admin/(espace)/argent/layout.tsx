import { moisCourant } from "@/lib/admin/argent";
import type { Acces } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";
import { bornerPayants } from "@/lib/admin/payants";
import { TA } from "@/lib/admin/textes";
import { jourZurich } from "@/lib/admin/usage";
import { CadreArgent, type ElementArgent, type ListeArgentLue } from "./cadre";

// Argent en Dossiers (toile Console MEGGA, C-Argent, lot D3), couts.voir : la liste (le mois en cours ; le catalogue,
// Forfaits et Tarifs) et le dossier choisi. L'atelier ne garde que le mois en cours : les mois passés viendront avec son
// historique. Bornés au périmètre du membre. La liste se lit en même temps que le dossier, non avant lui (cadre.tsx).

/** La liste, lue dans l'atelier. */
async function lireListe(a: Acces): Promise<ListeArgentLue> {
  const lu = await ouRefus(atelier.payants());
  const mois: ElementArgent[] = [];
  let forfaits = "";
  if (!(lu instanceof RefusChamps)) {
    const v = bornerPayants(a, lu);
    const m = moisCourant(jourZurich(new Date()));
    mois.push({ segment: "mois", icone: "calendrier", nom: m.court, sous: TA.enCoursJours(m.jour, m.jours), droite: `${TA.nombre(Math.round(v.totaux.revenu))} ${v.devise}` });
    forfaits = TA.nForfaits(v.catalogue.forfaits.length);
  }
  return {
    mois,
    catalogue: [
      { segment: "forfaits", icone: "forfait", nom: TA.forfaits, sous: forfaits },
      { segment: "tarifs", icone: "barres", nom: TA.tarifs, sous: TA.parMillionCourt },
    ],
    erreur: lu instanceof RefusChamps ? lu.message : null,
  };
}

export default async function ListeArgent({ children }: LayoutProps<"/admin/argent">) {
  const a = await gardePage("couts.voir");
  return <CadreArgent liste={lireListe(a)}>{children}</CadreArgent>;
}

export const instant = false;
