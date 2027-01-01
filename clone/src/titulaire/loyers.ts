// Le loyer de référence d'un logement en France, là où les loyers sont encadrés : lu par un agent de l'immobilier, à côté des
// règles par pays (regles-pays.ts). Les montants viennent des arrêtés des préfets, relevés par MEGGA
// (atelier/gabarits/catalogue/_loyers ; noyau/loyers.py les contrôle et les exporte dans commun/loyers.json).
//
// Le calcul est dans commun/loyers.ts, sans modèle : un fait qui manque est redemandé, jamais deviné. Comme une règle lue, le
// résultat est de MEGGA et ne fait pas attendre l'accord du titulaire (`lu` et `maison` restent faux).

import { contenuLoyer } from "../../commun/loyers";
import type { Magasin } from "./magasin";
import type { ActionMenee, Propre } from "./moteur";
import type { DefOutil } from "./outils";

export const LOYER_REFERENCE = "loyer_reference";

const OUTIL: DefOutil = {
  nom: LOYER_REFERENCE,
  description:
    "Look up the capped rent of a home in France: the reference rent (loyer de référence), its majoré and minoré, in euros per m², and the highest monthly base rent when you give the living area. " +
    "MEGGA read these amounts in the official orders. Never state one from memory. " +
    "Pass only what the person or an official document told you, and leave out the rest: what is missing comes back as a list to ask for, without an amount. " +
    "Give an amount with its territory, arrondissement when the result has one, sector, row, order number, source and the date it was read, and pass on any caveat or limit. You may point out that a base rent is above the majoré, and by how much, with the same references; never conclude that a rent is legal or not.",
  schema: {
    type: "object",
    properties: {
      commune: { type: "string", description: "Commune where the home is, by its official name, with its postal code if you have it, and in Paris with its arrondissement, only as the person gave it" },
      code_postal: { type: "string", description: "Postal code of the home or its department number, if the commune comes without it" },
      quartier: { type: "string", description: "Administrative quarter, by its official name, when the result asks for it" },
      secteur: { type: "string", description: "Only if the official map or simulator gave it, or the person knows it" },
      location: { type: "string", enum: ["vide", "meublé"], description: "Let unfurnished (vide) or furnished (meublé)" },
      type: { type: "string", enum: ["appartement", "maison"] },
      pieces: { type: "integer", description: "Number of main rooms" },
      construction: { type: "string", description: 'Year the building was built, or a period as "avant 1946", "1946-1970", "1971-1990", "après 1990"' },
      date_bail: { type: "string", description: "Day the lease is signed, YYYY-MM-DD" },
      surface: { type: "number", description: "Living area in m²" },
    },
    required: ["commune"],
    additionalProperties: false,
  },
  domaine: "administratif",
  genre: "lire",
};

/** L'outil d'un agent, selon les métiers de son spécialiste ; undefined hors de l'immobilier. */
export function outilLoyers(m: Magasin, metiers: readonly string[]): Propre | undefined {
  if (!metiers.includes("immobilier")) return undefined;
  return {
    outil: OUTIL,
    executer: async (appel) => {
      m.compter("loyers_lus");
      return { contenu: contenuLoyer(appel.entree), action: { outil: LOYER_REFERENCE, decision: "lu" } satisfies ActionMenee };
    },
  };
}
